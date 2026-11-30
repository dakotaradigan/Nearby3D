import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createLocationTracker } from "../frontend/lib/location.js";

test("frontend buttons drive real tracker state without provider calls", async () => {
  const source = fs.readFileSync(new URL("../frontend/location-demo.js", import.meta.url), "utf8").replace(/^import .*;\n/gm, "");
  const elements = new Map();
  class Element extends EventTarget {
    constructor() { super(); this.hidden = false; this.textContent = ""; this.attributes = {}; }
    setAttribute(name, value) { this.attributes[name] = value; }
    click() { this.dispatchEvent(new Event("click")); }
  }
  for (const match of source.matchAll(/getElementById\("([^"]+)"\)/g)) elements.set(match[1], new Element());
  elements.get("location-readout").hidden = true;
  const document = new EventTarget();
  document.visibilityState = "visible";
  document.getElementById = id => elements.get(id);
  const window = new EventTarget();
  const readings = [], watches = [], cleared = [];
  const environment = { document, window, isSecureContext: true, navigator: { geolocation: {
    getCurrentPosition(ok) { readings.push(ok); },
    watchPosition(ok) { watches.push(ok); return 0; },
    clearWatch(id) { cleared.push(id); },
  } } };
  vm.runInNewContext(source, {
    document, window,
    createNearby3D: async () => ({ dispose() {} }),
    createLocationTracker: options => createLocationTracker(options, environment),
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(readings.length + watches.length, 0);
  elements.get("locate-once").click();
  assert.equal(readings.length, 1);
  readings[0]({ coords: { latitude: 47.6205, longitude: -122.3493, accuracy: 12 }, timestamp: 1 });
  assert.equal(elements.get("location-latitude").textContent, "47.62050");
  assert.equal(elements.get("location-accuracy").textContent, "± 12 m");
  elements.get("stop-location").click();
  assert.equal(elements.get("location-latitude").textContent, "");
  assert.equal(elements.get("location-readout").hidden, true);
  elements.get("follow-walk").click();
  assert.equal(elements.get("follow-walk").attributes['aria-pressed'], "true");
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(cleared, [0]);
  assert.equal(elements.get("follow-walk").attributes['aria-pressed'], "false");
  document.visibilityState = "visible";
  elements.get("try-location-example").click();
  assert.match(elements.get("location-kind").textContent, /Example/);
  assert.equal(readings.length + watches.length, 2);
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(elements.get("location-readout").hidden, true);
});
