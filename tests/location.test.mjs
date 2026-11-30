import test from "node:test";
import assert from "node:assert/strict";
import { createLocationTracker } from "../frontend/lib/location.js";

function setup(options = {}, overrides = {}) {
  let clock = 0;
  const once = [], watches = [], cleared = [], fixes = [], states = [], errors = [];
  const document = new EventTarget();
  document.visibilityState = "visible";
  const window = new EventTarget();
  const geo = {
    getCurrentPosition(success, error, config) { once.push({ success, error, config }); },
    watchPosition(success, error, config) { watches.push({ success, error, config }); return watches.length - 1; },
    clearWatch(id) { cleared.push(id); },
  };
  const environment = { document, window, navigator: { geolocation: geo }, isSecureContext: true, performance: { now: () => clock }, ...overrides };
  const tracker = createLocationTracker({ onLocation: p => fixes.push(p), onState: s => states.push(s), onError: e => errors.push(e), ...options }, environment);
  const fix = (latitude = 47.6205, longitude = -122.3493, accuracy = 12) => ({ coords: { latitude, longitude, accuracy }, timestamp: 123456 });
  return { tracker, once, watches, cleared, fixes, states, errors, environment, fix, tick: value => { clock = value; } };
}

test("creating the controller does not request permission or start tracking", () => {
  const s = setup();
  assert.equal(s.once.length + s.watches.length, 0);
  assert.equal(s.tracker.mode, "idle");
  s.tracker.dispose();
});

test("one-shot location exposes coordinates and accuracy then becomes idle", () => {
  const s = setup();
  s.tracker.locate();
  assert.equal(s.once.length, 1);
  assert.equal(s.watches.length, 0);
  s.once[0].success(s.fix());
  assert.deepEqual(s.fixes, [{ latitude: 47.6205, longitude: -122.3493, accuracy: 12, timestamp: 123456 }]);
  assert.equal(s.tracker.mode, "idle");
  s.tracker.dispose();
});

test("stop discards a pending one-shot result", () => {
  const s = setup();
  s.tracker.locate();
  s.tracker.stop();
  s.once[0].success(s.fix());
  assert.equal(s.fixes.length, 0);
  assert.equal(s.states.at(-1).status, "stopped");
  s.tracker.dispose();
});

test("watch ID zero is cleared and late callbacks are ignored", () => {
  const s = setup();
  s.tracker.start();
  s.tracker.start();
  assert.equal(s.watches.length, 1);
  s.tracker.stop();
  assert.deepEqual(s.cleared, [0]);
  s.watches[0].success(s.fix());
  s.watches[0].error({ code: 1 });
  assert.equal(s.fixes.length + s.errors.length, 0);
  s.tracker.dispose();
});

test("walking updates require both elapsed time and meaningful movement", () => {
  const s = setup();
  s.tracker.start();
  s.watches[0].success(s.fix());
  s.tick(5000);
  s.watches[0].success(s.fix(47.6215));
  s.tick(16000);
  s.watches[0].success(s.fix(47.62051));
  assert.equal(s.fixes.length, 1);
  s.watches[0].success(s.fix(47.6215));
  assert.equal(s.fixes.length, 2);
  s.tracker.dispose();
});

test("hidden page stops tracking and does not resume automatically", () => {
  const s = setup();
  s.tracker.start();
  s.environment.document.visibilityState = "hidden";
  s.environment.document.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(s.cleared, [0]);
  assert.equal(s.states.at(-1).status, "paused");
  s.watches[0].success(s.fix());
  s.environment.document.visibilityState = "visible";
  s.environment.document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(s.fixes.length, 0);
  assert.equal(s.watches.length, 1);
  s.tracker.dispose();
});

test("navigation drops late one-shot results", () => {
  const s = setup();
  s.tracker.locate();
  s.environment.window.dispatchEvent(new Event("pagehide"));
  s.once[0].success(s.fix());
  assert.equal(s.fixes.length, 0);
  s.tracker.dispose();
});

test("permission denial clears the watch without retries", () => {
  const s = setup();
  s.tracker.start();
  s.watches[0].error({ code: 1 });
  assert.deepEqual(s.cleared, [0]);
  assert.equal(s.tracker.mode, "idle");
  assert.match(s.errors[0].message, /permission was denied/);
  assert.equal(s.watches.length, 1);
  s.tracker.dispose();
});

test("transient watch timeout can recover without creating a second watcher", () => {
  const s = setup();
  s.tracker.start();
  s.watches[0].error({ code: 3 });
  assert.equal(s.tracker.mode, "watch");
  assert.equal(s.states.at(-1).status, "waiting");
  s.watches[0].success(s.fix());
  assert.equal(s.fixes.length, 1);
  s.tracker.dispose();
});

test("unsupported and insecure environments report errors without GPS calls", () => {
  for (const overrides of [{ navigator: {} }, { isSecureContext: false }]) {
    const s = setup({}, overrides);
    assert.equal(s.tracker.locate(), false);
    assert.equal(s.once.length + s.watches.length, 0);
    assert.equal(s.errors.length, 1);
    s.tracker.dispose();
  }
});

test("invalid positions and stale requests never reach the app", () => {
  const s = setup();
  s.tracker.locate();
  s.tracker.locate();
  s.once[0].success(s.fix());
  s.once[1].success(s.fix(120));
  assert.equal(s.fixes.length, 0);
  assert.equal(s.errors[0].code, "invalid-position");
  s.tracker.dispose();
});

test("dispose clears the watcher and releases lifecycle listeners", () => {
  const s = setup();
  s.tracker.start();
  s.tracker.dispose();
  const count = s.states.length;
  s.environment.document.visibilityState = "hidden";
  s.environment.document.dispatchEvent(new Event("visibilitychange"));
  s.environment.window.dispatchEvent(new Event("pagehide"));
  s.watches[0].success(s.fix());
  assert.equal(s.states.length, count);
  assert.equal(s.fixes.length, 0);
  assert.deepEqual(s.cleared, [0]);
  assert.equal(s.tracker.start(), false);
});

test("a state subscriber can stop before a location is delivered", () => {
  let tracker;
  const s = setup({ onState(state) { if (state.status === "following") tracker.stop(); } });
  tracker = s.tracker;
  tracker.start();
  s.watches[0].success(s.fix());
  assert.equal(s.fixes.length, 0);
  assert.deepEqual(s.cleared, [0]);
  tracker.dispose();
});
