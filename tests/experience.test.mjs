import test from "node:test";
import assert from "node:assert/strict";
import { createNearbyExperience } from "../frontend/lib/experience.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const bytes = value => new Uint8Array([value, 0, 0, 0]).buffer;
const marker = value => new Uint8Array(value)[0];
const place = (id, name = `Place ${id}`) => ({
  id, name, kind: "building", latitude: 47.6, longitude: -122.3,
  geometry: { type: "Polygon", coordinates: [[[-122.3, 47.6], [-122.299, 47.6], [-122.299, 47.601], [-122.3, 47.6]]] },
  sourceUrl: `https://www.openstreetmap.org/way/${id}`,
});
const result = (...places) => ({ places, center: { latitude: 47.6, longitude: -122.3 }, attribution: { text: "© OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright", license: "ODbL" } });
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const tick = () => new Promise(resolve => setImmediate(resolve));

async function setup(overrides = {}) {
  const states = [], outputs = [], results = [], requests = [], rendered = [], builds = [], views = [];
  let disposed = 0;
  const viewer = {
    replace: async (data, options) => {
      await overrides.beforeRender?.(data, options);
      options?.signal?.throwIfAborted();
      rendered.push(marker(data));
    },
    setView: (...args) => views.push(args),
    dispose: () => { disposed++; },
  };
  const experience = await createNearbyExperience({
    container: {},
    endpoint: "/api/places",
    fetch: async (url, options) => {
      requests.push({ url, options });
      return overrides.fetch ? overrides.fetch(url, options) : response(result(place("1"), place("2")));
    },
    onState: state => { states.push(state); overrides.onState?.(state); },
    onPlace: value => outputs.push(value),
    onResults: value => results.push(value),
    signal: overrides.signal,
  }, {
    loadInitialModel: async () => bytes(0),
    createViewer: async options => { assert.equal(marker(options.model), 0); return viewer; },
    buildPlace: async candidate => {
      builds.push(candidate.id);
      return overrides.build ? overrides.build(candidate) : bytes(Number(candidate.id));
    },
  });
  return { experience, states, outputs, results, requests, rendered, builds, views, get disposed() { return disposed; } };
}

test("typed search resolves places, builds a mesh, updates viewer and supplies a downloadable result", async () => {
  const context = await setup();
  assert.equal(context.requests.length, 0, "initializing must not ask a place provider for location");
  const selected = await context.experience.search("  San Francisco  ");
  assert.equal(context.requests[0].url, "/api/places?query=San+Francisco");
  assert(context.requests[0].options.signal instanceof AbortSignal);
  assert.equal(context.results.at(-1).places.length, 2);
  assert.deepEqual(context.rendered, [1]);
  assert.deepEqual(context.views, [[-0.25, 0.55, false]], "map geometry starts at an angle that reveals its outline");
  assert.equal(selected.place.id, "1");
  assert.equal(selected.bytes, context.experience.current.bytes);
  assert.equal(selected.attribution.license, "ODbL");
  assert.equal(context.states.at(-1).status, "ready");
  context.experience.dispose();
});

test("the default builder produces a real rotatable GLB from the resolved map geometry", async () => {
  let rendered;
  const experience = await createNearbyExperience({
    container: {},
    fetch: async () => response(result(place("real-outline", "Mapped test building"))),
  }, {
    loadInitialModel: async () => bytes(0),
    createViewer: async () => ({ replace: async data => { rendered = data; }, dispose() {} }),
  });
  const selected = await experience.search("Mapped test building");
  assert.equal(rendered, selected.bytes);
  assert.equal(new TextDecoder().decode(new Uint8Array(rendered, 0, 4)), "glTF");
  const gltf = await new GLTFLoader().parseAsync(rendered, "");
  let vertices = 0;
  gltf.scene.traverse(node => { vertices += node.geometry?.attributes.position.count || 0; });
  assert(vertices > 20, "a 3D mesh, rather than a still image, must reach the viewer");
  assert.equal(selected.place.name, "Mapped test building");
  experience.dispose();
});

test("coordinates use the same real pipeline and candidate selection changes the geometry", async () => {
  const context = await setup();
  await context.experience.search({ latitude: 47.6205, longitude: -122.3493, accuracy: 12 });
  assert.equal(context.requests[0].url, "/api/places?latitude=47.6205&longitude=-122.3493");
  await context.experience.select("2");
  assert.deepEqual(context.rendered, [1, 2]);
  assert.equal(context.experience.current.place.id, "2");
  assert.equal(marker(context.experience.current.bytes), 2);
  await context.experience.select("2");
  assert.deepEqual(context.builds, ["1", "2"], "selecting the current candidate does not rebuild");
  context.experience.dispose();
});

test("a stale fetch cannot overwrite a newer location even if the upstream ignores abort", async () => {
  const first = deferred();
  const context = await setup({ fetch: url => url.includes("query=old") ? first.promise : response(result(place("2"))) });
  const old = context.experience.search("old");
  const latest = await context.experience.search("new");
  assert.equal(context.requests[0].options.signal.aborted, true);
  first.resolve(response(result(place("1"))));
  assert.equal(await old, null);
  assert.equal(latest.place.id, "2");
  assert.deepEqual(context.rendered, [2]);
  assert.equal(context.experience.current.place.id, "2");
  context.experience.dispose();
});

test("a stale asynchronous model build cannot replace the newer model", async () => {
  const first = deferred();
  const context = await setup({
    fetch: url => response(result(place(url.includes("query=old") ? "1" : "2"))),
    build: candidate => candidate.id === "1" ? first.promise : bytes(2),
  });
  const old = context.experience.search("old");
  await tick();
  assert.deepEqual(context.builds, ["1"]);
  await context.experience.search("new");
  first.resolve(bytes(1));
  assert.equal(await old, null);
  assert.deepEqual(context.rendered, [2]);
  context.experience.dispose();
});

test("pending GLTF replacement is aborted before its scene commit when a new search starts", async () => {
  const oldParse = deferred();
  const context = await setup({
    fetch: url => response(result(place(url.includes("query=old") ? "1" : "2"))),
    beforeRender: data => marker(data) === 1 ? oldParse.promise : undefined,
  });
  const old = context.experience.search("old");
  await tick();
  const latest = context.experience.search("new");
  oldParse.resolve();
  assert.equal(await old, null);
  await latest;
  assert.deepEqual(context.rendered, [2]);
  assert.equal(context.experience.current.place.id, "2");
  context.experience.dispose();
});

test("service errors and empty coverage produce an error without a fake successful sculpture", async () => {
  for (const reply of [response({ error: "The map service is busy." }, 503), response(result())]) {
    const context = await setup({ fetch: () => reply });
    assert.equal(await context.experience.search("somewhere"), null);
    assert.equal(context.experience.current, null);
    assert.equal(context.states.at(-1).status, "error");
    assert.deepEqual(context.rendered, []);
    assert.deepEqual(context.builds, []);
    context.experience.dispose();
  }
});

test("invalid coordinates and missing geometry cannot trigger model generation", async () => {
  const context = await setup({ fetch: () => response(result({ id: "1", name: "Point only" })) });
  assert.equal(await context.experience.search({ latitude: Infinity, longitude: 2 }), null);
  assert.equal(context.requests.length, 0);
  assert.equal(context.states.at(-1).status, "error");
  assert.equal(await context.experience.search("Point only"), null);
  assert.deepEqual(context.builds, []);
  assert.match(context.states.at(-1).message, /outline/);
  context.experience.dispose();
});

test("reset clears location-derived results, restores the sample and ignores late requests", async () => {
  const pending = deferred();
  const context = await setup({ fetch: url => url.includes("query=pending") ? pending.promise : response(result(place("1"))) });
  await context.experience.search("first");
  const request = context.experience.search("pending");
  assert.equal(await context.experience.reset(), true);
  pending.resolve(response(result(place("2"))));
  await request;
  assert.equal(context.experience.current, null);
  assert.deepEqual(context.experience.results.places, []);
  assert.deepEqual(context.rendered, [1, 0]);
  assert.equal(context.outputs.at(-1), null);
  assert.equal(context.states.at(-1).status, "idle");
  context.experience.dispose();
});

test("dispose aborts pending work, releases the viewer once and clears retained place data", async () => {
  const pending = deferred();
  const controller = new AbortController();
  const context = await setup({ signal: controller.signal, fetch: () => pending.promise });
  const request = context.experience.search("pending");
  controller.abort();
  pending.resolve(response(result(place("1"))));
  assert.equal(await request, null);
  context.experience.dispose();
  assert.equal(context.disposed, 1);
  assert.equal(context.experience.current, null);
  assert.deepEqual(context.experience.results.places, []);
  assert.deepEqual(context.rendered, []);
  assert.equal(await context.experience.search("after dispose"), null);
});

test("an HTML or empty error page reports a readable message instead of a JSON syntax error", async () => {
  const context = await setup({ fetch: async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError("Unexpected token <"); } }) });
  assert.equal(await context.experience.search("Kyoto"), null);
  assert.equal(context.states.at(-1).status, "error");
  assert.match(context.states.at(-1).message, /place service is unavailable/);
  const nullBody = await setup({ fetch: async () => response(null, 500) });
  assert.equal(await nullBody.experience.search("Kyoto"), null);
  assert.match(nullBody.states.at(-1).message, /place service is unavailable/);
});

test("without an initial model the viewer opens with the first place, and reset empties the container", async () => {
  const states = [], opened = [], replaced = [];
  let disposed = 0;
  const experience = await createNearbyExperience({
    container: {},
    fetch: async () => response(result(place("1"), place("2"))),
    onState: state => states.push(state.status),
  }, {
    createViewer: async options => { opened.push(marker(options.model)); return { replace: async data => replaced.push(marker(data)), setView() {}, dispose() { disposed++; } }; },
    buildPlace: async candidate => bytes(Number(candidate.id)),
  });
  assert.deepEqual([states, opened], [["idle"], []]);
  await experience.search("first");
  await experience.select("2");
  assert.deepEqual([opened, replaced], [[1], [2]]);
  assert.equal(await experience.reset(), true);
  assert.equal(disposed, 1);
  assert.equal(states.at(-1), "idle");
  await experience.search("again");
  assert.deepEqual(opened, [1, 1]);
  experience.dispose();
  assert.equal(disposed, 2);
});

test("a viewer that opens after dispose is closed at once", async () => {
  const opening = deferred();
  let disposed = 0;
  const experience = await createNearbyExperience({ container: {}, fetch: async () => response(result(place("1"))) },
    { createViewer: () => opening.promise, buildPlace: async () => bytes(1) });
  const request = experience.search("first");
  await tick();
  experience.dispose();
  opening.resolve({ replace: async () => {}, setView() {}, dispose() { disposed++; } });
  assert.equal(await request, null);
  assert.equal(disposed, 1);
});

test("a missing container is reported before any search", async () => {
  await assert.rejects(createNearbyExperience({}), /DOM container/);
});

test("a custom initial model comes with its own wording", async () => {
  const states = [];
  let seen;
  const viewer = { replace: async () => {}, setView() {}, dispose() {} };
  const experience = await createNearbyExperience({
    container: {},
    fetch: async () => { throw new Error("must not fetch byte models"); },
    initialModel: bytes(7),
    initialLabel: "Campus model",
    onState: state => states.push(state),
  }, { createViewer: async options => { seen = options; return viewer; } });
  assert.equal(marker(seen.model), 7);
  assert.equal(seen.poster, undefined);
  assert.match(states.at(-1).message, /^Campus model\./);
  experience.dispose();
});
