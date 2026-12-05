import test from "node:test";
import assert from "node:assert/strict";
import { createLocationTracker, getLocationPermission, isLocationSupported } from "../frontend/lib/location.js";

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

test("a coarse first watch reading does not block an immediate precise reading at the same coordinates", () => {
  const s = setup({ maxAccuracy: 100, minDistance: 100, minInterval: 60000 });
  s.tracker.start();
  s.watches[0].success(s.fix(47.6205, -122.3493, 800));
  assert.equal(s.fixes.length, 0);
  assert.equal(s.tracker.mode, "watch");
  assert.equal(s.states.at(-1).status, "waiting");
  assert.match(s.states.at(-1).message, /too approximate/);
  assert.deepEqual(s.cleared, []);
  s.watches[0].success(s.fix(47.6205, -122.3493, 12));
  assert.equal(s.fixes.length, 1);
  assert.equal(s.fixes[0].accuracy, 12);
  assert.equal(s.states.at(-1).status, "following");
  assert.equal(s.watches.length, 1);
  s.tracker.dispose();
});

test("a coarse later watch reading does not consume or reset the valid movement/time throttle", () => {
  const s = setup({ maxAccuracy: 100, minDistance: 100, minInterval: 60000 });
  s.tracker.start();
  s.watches[0].success(s.fix());
  s.tick(60000);
  s.watches[0].success(s.fix(47.6225, -122.3493, 500));
  assert.equal(s.fixes.length, 1);
  s.tick(60001);
  s.watches[0].success(s.fix(47.6225, -122.3493, 10));
  assert.equal(s.fixes.length, 2, "the valid fix compares against the previous accepted reading");
  s.tick(60002);
  s.watches[0].success(s.fix(47.6245, -122.3493, 10));
  assert.equal(s.fixes.length, 2, "accepted readings still enforce the normal interval");
  s.tracker.dispose();
});

test("accuracy recovery clears the waiting status without bypassing movement/time filtering", () => {
  const s = setup({ maxAccuracy: 100, minDistance: 100, minInterval: 60000 });
  s.tracker.start();
  s.watches[0].success(s.fix());
  s.tick(1000);
  s.watches[0].success(s.fix(47.6205, -122.3493, 500));
  assert.equal(s.states.at(-1).status, "waiting");
  s.tick(2000);
  s.watches[0].success(s.fix());
  assert.equal(s.states.at(-1).status, "following");
  assert.match(s.states.at(-1).message, /accuracy recovered/);
  assert.equal(s.fixes.length, 1, "status recovery must not trigger a place lookup");
  const stateCount = s.states.length;
  s.tick(3000);
  s.watches[0].success(s.fix());
  assert.equal(s.states.length, stateCount, "recovery is announced only once");
  s.tick(60000);
  s.watches[0].success(s.fix(47.6225));
  assert.equal(s.fixes.length, 2, "normal updates remain anchored to the last emitted fix");
  s.tracker.dispose();
});

test("an approximate one-shot reading fails cleanly and permits an explicit retry", () => {
  const s = setup({ maxAccuracy: 100 });
  s.tracker.locate();
  s.once[0].success(s.fix(47.6205, -122.3493, 2000));
  assert.equal(s.tracker.mode, "idle");
  assert.equal(s.fixes.length, 0);
  assert.equal(s.states.at(-1).status, "error");
  assert.equal(s.errors[0].code, "low-accuracy");
  assert.match(s.errors[0].message, /too approximate.*Try again.*search/);
  s.once[0].success(s.fix());
  assert.equal(s.fixes.length, 0, "late results from the rejected request are ignored");
  s.tracker.locate();
  s.once[1].success(s.fix(47.6205, -122.3493, 100));
  assert.equal(s.fixes.length, 1, "the configured accuracy boundary is accepted");
  s.tracker.dispose();
});

test("accuracy filtering is opt-in and rejects invalid configuration", () => {
  const s = setup();
  s.tracker.locate();
  s.once[0].success(s.fix(47.6205, -122.3493, 10000));
  assert.equal(s.fixes.length, 1, "the Infinity default preserves existing behavior");
  s.tracker.dispose();
  for (const maxAccuracy of [-1, -Infinity, NaN, "100", null]) {
    assert.throws(() => setup({ maxAccuracy }), /maxAccuracy/);
  }
  for (const maxAccuracy of [0, 100, Infinity]) setup({ maxAccuracy }).tracker.dispose();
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

for (const cancelMethod of ["stop", "dispose"]) {
  for (const requestMethod of ["locate", "start"]) {
    test(`${cancelMethod} during requesting prevents ${requestMethod} from invoking browser location`, () => {
      let tracker;
      const s = setup({ onState(state) {
        if (state.status === "requesting") tracker[cancelMethod]();
      } });
      tracker = s.tracker;
      assert.equal(tracker[requestMethod](), false);
      assert.equal(tracker.mode, "idle");
      assert.equal(s.once.length, 0, "no one-shot request or permission prompt may start");
      assert.equal(s.watches.length, 0, "no watcher may start after cancellation");
      assert.equal(s.fixes.length, 0);
      tracker.dispose();
    });
  }
}

test("a reentrant watch replaces a pending one-shot without the old request starting or clearing it", () => {
  let tracker;
  const s = setup({ onState(state) {
    if (state.status === "requesting" && state.mode === "once") tracker.start();
  } });
  tracker = s.tracker;
  assert.equal(tracker.locate(), false, "the superseded request did not start");
  assert.equal(tracker.mode, "watch");
  assert.equal(s.once.length, 0);
  assert.equal(s.watches.length, 1);
  assert.deepEqual(s.cleared, []);
  s.watches[0].success(s.fix());
  assert.equal(s.fixes.length, 1, "the newer watcher remains usable");
  tracker.stop();
  assert.deepEqual(s.cleared, [0], "the newer watch ID remains tracked for cleanup");
  tracker.dispose();
});

test("stop and restart during requesting preserves only the newer watcher", () => {
  let tracker, restarted = false;
  const s = setup({ onState(state) {
    if (state.status === "requesting" && !restarted) {
      restarted = true;
      tracker.stop();
      tracker.start();
    }
  } });
  tracker = s.tracker;
  assert.equal(tracker.start(), false, "the original watch request was cancelled");
  assert.equal(tracker.mode, "watch");
  assert.equal(s.watches.length, 1);
  assert.deepEqual(s.cleared, []);
  s.watches[0].success(s.fix());
  assert.equal(s.fixes.length, 1);
  tracker.dispose();
  assert.deepEqual(s.cleared, [0]);
});

test("a fallback position is delivered, clearly marked, after a denied one-shot request", () => {
  const s = setup({ fallback: { latitude: 40.7128, longitude: -74.006, label: "New York" } });
  s.tracker.locate();
  s.once[0].error({ code: 1 });
  assert.equal(s.errors[0].code, 1);
  assert.equal(s.fixes.length, 1);
  assert.equal(s.fixes[0].fallback, true);
  assert.equal(s.fixes[0].reason, 1);
  assert.equal(s.fixes[0].accuracy, null);
  assert.deepEqual([s.fixes[0].latitude, s.fixes[0].longitude, s.fixes[0].label], [40.7128, -74.006, "New York"]);
  assert.equal(s.states.at(-1).status, "fallback");
  s.tracker.dispose();
});

test("fallback also covers unsupported browsers but never fires after stop or dispose", () => {
  const unsupported = setup({ fallback: { latitude: 1, longitude: 2 } }, { navigator: {} });
  assert.equal(unsupported.tracker.locate(), false);
  assert.equal(unsupported.fixes[0].fallback, true);
  assert.equal(unsupported.fixes[0].reason, "unsupported");
  const s = setup({ fallback: { latitude: 1, longitude: 2 } });
  s.tracker.locate();
  s.tracker.stop();
  s.once[0].error({ code: 1 });
  assert.equal(s.fixes.length, 0);
  assert.throws(() => setup({ fallback: { latitude: 99, longitude: 0 } }), /fallback/);
});

test("without a fallback, failures still only report errors", () => {
  const s = setup();
  s.tracker.locate();
  s.once[0].error({ code: 1 });
  assert.equal(s.fixes.length, 0);
});

test("enableHighAccuracy can be turned off for faster, coarser readings", () => {
  const s = setup({ enableHighAccuracy: false });
  s.tracker.locate();
  assert.equal(s.once[0].config.enableHighAccuracy, false);
  assert.throws(() => setup({ enableHighAccuracy: "yes" }), /enableHighAccuracy/);
});

test("permission helpers never prompt and degrade where the Permissions API is missing", async () => {
  const status = Object.assign(new EventTarget(), { state: "prompt" });
  const permissions = { query: async ({ name }) => { assert.equal(name, "geolocation"); return status; } };
  const s = setup({}, {});
  s.environment.navigator.permissions = permissions;
  assert.equal(await getLocationPermission(s.environment), "prompt");
  assert.equal(await s.tracker.permission(), "prompt");
  assert.equal(s.once.length + s.watches.length, 0, "reading permission must not request location");
  assert.equal(await getLocationPermission({ navigator: { geolocation: s.environment.navigator.geolocation } }), "unknown");
  assert.equal(await getLocationPermission({ navigator: {} }), "unsupported");
  assert.equal(await getLocationPermission({ isSecureContext: false, navigator: s.environment.navigator }), "unsupported");
  assert.equal(isLocationSupported(s.environment), true);
  assert.equal(isLocationSupported({ navigator: {} }), false);
  s.tracker.dispose();
});

test("onPermissionChange reports changes and a revoked permission stops an active watch", async () => {
  const status = Object.assign(new EventTarget(), { state: "granted" });
  const changes = [];
  const s = setup({ onPermissionChange: state => changes.push(state) });
  // setup() built the tracker before permissions existed; build another with them.
  s.tracker.dispose();
  s.environment.navigator.permissions = { query: async () => status };
  const fixes = [], errors = [];
  const tracker = createLocationTracker({ onPermissionChange: state => changes.push(state), onLocation: p => fixes.push(p), onError: e => errors.push(e) }, s.environment);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(changes, ["granted"]);
  tracker.start();
  status.state = "denied";
  status.dispatchEvent(new Event("change"));
  assert.deepEqual(changes, ["granted", "denied"]);
  assert.equal(tracker.mode, "idle");
  assert.equal(errors.at(-1).code, 1);
  assert.equal(s.cleared.length, 1);
  tracker.dispose();
  status.state = "granted";
  status.dispatchEvent(new Event("change"));
  assert.deepEqual(changes, ["granted", "denied"], "disposed trackers stop listening");
});
