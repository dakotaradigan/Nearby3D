import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { mountLocationDemo } from "../frontend/location-demo.js";
import { createNearbyExperience } from "../frontend/lib/experience.js";
import { createLocationTracker } from "../frontend/lib/location.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const tick = () => new Promise(resolve => setImmediate(resolve));
const model = id => ({ id: `way/${id}`, name: `Local park ${id}`, kind: "park", distanceM: id * 20,
  sourceUrl: `https://www.openstreetmap.org/way/${id}`,
  geometry: { type: "Polygon", coordinates: [[[0,0],[0.001 * id,0],[0.001,0.001],[0,0.001],[0,0]]] },
});
async function setup() {
  class Element extends EventTarget {
    constructor() { super(); this.hidden = false; this.disabled = false; this.textContent = ""; this.value = ""; this.attributes = {}; this.dataset = {}; this.children = []; this.classList = { toggle() {}, remove() {} }; }
    setAttribute(name, value) { this.attributes[name] = value; }
    removeAttribute(name) { delete this.attributes[name]; }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(node) { this.children.push(node); return node; }
    replaceChildren(...nodes) { this.children = nodes; }
    querySelectorAll(name) { return this.children.flatMap(node => [...(node.tagName === name ? [node] : []), ...node.querySelectorAll(name)]); }
    click() { this.dispatchEvent(new Event("click")); }
  }
  const nodes = new Map();
  const html = fs.readFileSync(new URL("../frontend/map.html", import.meta.url), "utf8");
  for (const match of html.matchAll(/id="([^"]+)"/g)) nodes.set(match[1], new Element());
  const document = new EventTarget(), window = new EventTarget();
  document.visibilityState = "visible";
  document.getElementById = id => nodes.get(id);
  document.createElement = tag => { const node = new Element(); node.tagName = tag; return node; };
  document.querySelectorAll = () => [];
  const fixes = [], watchers = [], cleared = [], requests = [], rendered = [], gifts = [];
  let failLookup = false;
  const environment = { document, window, isSecureContext: true, navigator: { geolocation: {
    getCurrentPosition(ok, bad) { fixes.push({ ok, bad }); },
    watchPosition(ok) { watchers.push(ok); return 0; },
    clearWatch(id) { cleared.push(id); },
  } } };
  const app = mountLocationDemo({ document, window,
    createTracker: options => createLocationTracker(options, environment),
    createExperience: options => createNearbyExperience({ ...options, fetch: async (url, init) => {
      requests.push({ url, init });
      return new Response(JSON.stringify(failLookup ? { error: "Map service unavailable" } : {
        places: [model(1), model(2)], attribution: { text: "OpenStreetMap contributors" }, center: { latitude: 0, longitude: 0 },
      }), { status: failLookup ? 503 : 200 });
    } }, {
      createViewer: async ({ model }) => {
        const replace = async (bytes, { signal } = {}) => {
          signal?.throwIfAborted();
          rendered.push(await new GLTFLoader().parseAsync(bytes, ""));
        };
        await replace(model);
        return { replace, dispose() {} };
      },
    }),
    save: (bytes, name) => gifts.push({ bytes, name }),
  });
  await app.ready;
  return { app, document, nodes, fixes, watchers, cleared, requests, rendered, gifts,
    setFailure: () => { failLookup = true; },
    async search(text) { nodes.get("place-query").value = text; nodes.get("place-form").dispatchEvent(new Event("submit", { cancelable: true })); await tick(); },
  };
}

test("the frontend search, candidate choice and gift use real SDK geometry rather than a static sample", async () => {
  const c = await setup();
  assert.equal(c.requests.length + c.fixes.length + c.watchers.length + c.rendered.length, 0);
  assert.equal(c.nodes.get("model-stage").hidden, true, "nothing is shown before a place is picked");
  await c.search("Kyoto");
  assert.match(c.requests[0].url, /query=Kyoto/);
  assert.equal(c.nodes.get("place-name").textContent, "Local park 1");
  assert.equal(c.nodes.get("place-list").children.length, 2);
  const second = c.nodes.get("place-list").children[1].children[0];
  second.click(); await tick();
  assert.equal(c.nodes.get("place-name").textContent, "Local park 2");
  assert.equal(second.attributes["aria-pressed"], "true");
  assert.equal(c.rendered.length, 2);
  c.nodes.get("download-model").click();
  assert.equal(c.gifts[0].name, "Local park 2");
  assert.equal(new DataView(c.gifts[0].bytes).getUint32(0, true), 0x46546c67);
  c.nodes.get("stop-location").click(); await tick();
  assert.equal(c.nodes.get("place-name").textContent, "Pick a place");
  assert.equal(c.nodes.get("model-stage").hidden, true);
  assert.equal(c.nodes.get("place-list").children.length, 0);
  assert.equal(c.nodes.get("download-model").disabled, true);
  c.app.dispose();
});

test("location flows into lookup; coarse GPS is held; hiding stops tracking and clears the result", async () => {
  const c = await setup();
  c.nodes.get("locate-once").click();
  c.fixes[0].ok({ coords: { latitude: 47.6, longitude: -122.3, accuracy: 500 }, timestamp: 1 });
  await tick();
  assert.equal(c.requests.length, 0);
  assert.match(c.nodes.get("location-status").textContent, /too approximate/);
  c.nodes.get("follow-walk").click();
  c.watchers[0]({ coords: { latitude: 47.6, longitude: -122.3, accuracy: 500 }, timestamp: 2 });
  await tick();
  assert.equal(c.requests.length, 0, "a coarse first watch fix is held before throttling");
  c.watchers[0]({ coords: { latitude: 47.6, longitude: -122.3, accuracy: 12 }, timestamp: 2 });
  await tick();
  assert.match(c.requests[0].url, /latitude=47.6&longitude=-122.3/);
  assert.equal(c.nodes.get("place-name").textContent, "Local park 1");
  c.document.visibilityState = "hidden";
  c.document.dispatchEvent(new Event("visibilitychange"));
  await tick();
  assert.deepEqual(c.cleared, [0]);
  assert.equal(c.nodes.get("place-list").children.length, 0);
  assert.equal(c.nodes.get("follow-walk").attributes["aria-pressed"], "false");
  assert.equal(c.nodes.get("accuracy-note").textContent, "");
  c.app.dispose();
});

test("a lookup failure never labels the previous model as a successful new place", async () => {
  const c = await setup();
  await c.search("first");
  c.setFailure();
  await c.search("unavailable");
  assert.equal(c.nodes.get("place-name").textContent, "No sculpture yet");
  assert.equal(c.nodes.get("demo-viewer").hidden, true);
  assert.equal(c.nodes.get("download-model").disabled, true);
  assert.match(c.nodes.get("location-status").textContent, /Map service unavailable/);
  c.app.dispose();
});
