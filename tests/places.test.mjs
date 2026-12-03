import test from "node:test";
import assert from "node:assert/strict";
import { createPlaceService, selectPlaces, elementPolygon, validateSearch, containsPoint, PlaceError } from "../server/places.mjs";

const center = { latitude: 47.6205131, longitude: -122.3493036 };
function square(id, x = -122.35, y = 47.62, tags = { building: "yes" }) {
  return { type: "way", id, tags, geometry: [[x, y], [x + .001, y], [x + .001, y + .001], [x, y + .001], [x, y]].map(([lon, lat]) => ({ lon, lat })) };
}
const response = object => new Response(JSON.stringify(object), { headers: { "Content-Type": "application/json" } });
const options = { overpassUrl: "https://maps.example/interpreter", minIntervalMs: 0 };

test("input contract rejects missing, mixed, invalid, and oversized requests", () => {
  for (const input of [{}, { query: "a" }, { query: "x".repeat(161) }, { latitude: 91, longitude: 1 }, { latitude: "1", longitude: 2 }, { query: "Seattle", ...center }]) {
    assert.throws(() => validateSearch(input), error => error instanceof PlaceError && error.status === 400);
  }
  assert.deepEqual(validateSearch({ query: "  Paris  " }), { query: "Paris" });
  assert.deepEqual(validateSearch(center), center);
});

test("real mapped polygons retain holes and estimate only missing height", () => {
  const outer = square(1).geometry;
  const inner = square(2, -122.3498, 47.6202).geometry.map(point => ({ lat: 47.6202 + (point.lat - 47.6202) / 5, lon: -122.3498 + (point.lon + 122.3498) / 5 }));
  const relation = { type: "relation", id: 3, tags: { building: "yes", height: "20 m" }, members: [
    { type: "way", role: "outer", geometry: outer.slice(0, 3) },
    { type: "way", role: "outer", geometry: outer.slice(2) },
    { type: "way", role: "inner", geometry: inner },
  ] };
  const geometry = elementPolygon(relation);
  assert.equal(geometry.coordinates.length, 2);
  assert.equal(containsPoint(geometry, [-122.3497, 47.6203]), false);
  const places = selectPlaces([relation, square(4, -122.3488, 47.62, { building: "yes", "building:levels": "2" })], center);
  assert.equal(places[0].heightSource, "mapped");
  assert.equal(places[0].heightM, 20);
  assert.equal(places[1].heightSource, "estimated");
  assert.equal(places[1].heightM, 6);
  assert.equal(elementPolygon({ ...relation, members: [...relation.members, { type: "way", role: "outer", geometry: square(5, -122.34).geometry }] }), null);
});

test("a shop uses only its containing building and keeps both source identities", () => {
  const shop = { type: "node", id: 10, lat: 47.6204, lon: -122.3495, tags: { name: "QFC", shop: "supermarket", "addr:street": "Example Street" } };
  const outside = { ...shop, id: 11, lon: -122.346, tags: { ...shop.tags, name: "Another QFC" } };
  const building = square(1);
  const places = selectPlaces([building, shop, outside, square(2, -122.345)], center);
  const qfc = places.find(place => place.name === "QFC");
  assert.equal(qfc.sourceUrl, "https://www.openstreetmap.org/node/10");
  assert.equal(qfc.buildingSourceUrl, "https://www.openstreetmap.org/way/1");
  assert.equal(qfc.address, "Example Street");
  assert.match(qfc.note, /shared/);
  assert(!places.some(place => place.name === "Another QFC"));
  assert(!selectPlaces([building, square(3), shop], center).some(place => place.id === "node/10"), "overlapping building match is ambiguous");
});

test("unclosed ways and remote polygons never become fake substitutes", () => {
  const broken = square(1); broken.geometry.pop();
  assert.deepEqual(selectPlaces([broken, square(2, -120)], center), []);
});

test("lookup filters US ZIP exactly, includes preferred OSM object, and emits attribution", async () => {
  const calls = [];
  const service = createPlaceService({ ...options, fetch: async (url, init) => {
    calls.push({ url: String(url), init });
    if (calls.length === 1) return response({ features: [
      { geometry: { type: "Point", coordinates: [-120, 45] }, properties: { postcode: "97000", name: "Wrong result" } },
      { geometry: { type: "Point", coordinates: [center.longitude, center.latitude] }, properties: { osm_key: "place", osm_value: "postcode", type: "other", countrycode: "US", name: "98038", city: "Maple Valley", osm_type: "R", osm_id: 10 } },
    ] });
    return response({ elements: [square(1, -122.35, 47.62, { name: "Local park", leisure: "park" })] });
  } });
  const result = await service.search({ query: "98038" });
  assert.equal(new URL(calls[0].url).searchParams.get("q"), "98038");
  assert.equal(new URL(calls[0].url).searchParams.get("countrycode"), "US");
  assert.deepEqual(result.center, center);
  const posted = new URLSearchParams(calls[1].init.body).get("data");
  assert.match(posted, /relation\(10\);out body geom;/);
  assert(!posted.includes(String(center.latitude)), "raw device/search latitude is not included");
  assert(!posted.includes("around:"));
  assert.equal(result.places[0].kind, "park");
  assert.equal(result.attribution.license, "ODbL 1.0");
  assert.match(calls[1].init.headers["User-Agent"], /Nearby3D/);
});

test("ZIP failure does not accept another postal area or request geometry", async () => {
  let count = 0;
  const service = createPlaceService({ ...options, fetch: async () => { count++; return response({ features: [{ geometry: { type: "Point", coordinates: [1, 2] }, properties: { postcode: "12345" } }] }); } });
  await assert.rejects(service.search({ query: "98074" }), { code: "place_not_found" });
  assert.equal(count, 1);
});

test("coordinates skip geocoding; public rounded map areas are cached, not GPS results", async () => {
  let count = 0, time = 0;
  const service = createPlaceService({ ...options, now: () => time, fetch: async () => { count++; return response({ elements: [square(1)] }); } });
  const first = await service.search(center);
  const changed = { latitude: center.latitude + .0001, longitude: center.longitude + .0001 };
  const second = await service.search(changed);
  assert.equal(count, 1, "same public map area reuses bounded map data");
  assert.deepEqual(second.center, changed, "GPS input is freshly used locally, not served from cache");
  assert.notDeepEqual(first.center, second.center);
  time += 300001;
  await service.search(changed);
  assert.equal(count, 2, "public tile cache expires");
});

test("rate limits, provider errors, response bounds and cancellation are surfaced", async () => {
  const limited = createPlaceService({ ...options, minIntervalMs: 2000, now: () => 0, fetch: async () => response({ elements: [] }) });
  const empty = await limited.search(center);
  assert.equal(empty.places.length, 0);
  await assert.rejects(limited.search(center), { status: 429 });
  const unavailable = createPlaceService({ ...options, fetch: async () => new Response("busy", { status: 429 }) });
  await assert.rejects(unavailable.search(center), { status: 503 });
  const huge = createPlaceService({ ...options, fetch: async () => new Response("{}", { headers: { "Content-Length": String(7 * 1024 * 1024) } }) });
  await assert.rejects(huge.search(center), { status: 422 });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(limited.search({ ...center, signal: controller.signal }), { name: "AbortError" });
});

test("regional defaults route using actual extract coverage and keep geometry output separate from POIs", async () => {
  const calls = [];
  const service = createPlaceService({ minIntervalMs: 0, fetch: async (url, init) => {
    calls.push({ url: String(url), query: new URLSearchParams(init.body).get("data") });
    return response({ elements: [] });
  } });
  await service.search(center);
  await service.search({ latitude: 48.8534951, longitude: 2.3483915 });
  await service.search({ latitude: 35.0116, longitude: 135.7681 });
  assert.match(calls[0].url, /\/api-na\/interpreter$/);
  assert.match(calls[1].url, /\/api\/interpreter$/);
  assert.match(calls[2].url, /\/api-as\/interpreter$/);
  assert.equal((calls[0].query.match(/out body geom/g) || []).length, 4, "POI node caps cannot crowd all polygons out of dense city output");
});

test("an artwork inside a building is not relabeled as the building or a storefront", () => {
  const artwork = { type: "node", id: 100, lat: 47.6204, lon: -122.3495, tags: { name: "Totem", tourism: "artwork" } };
  const result = selectPlaces([square(1), artwork], center);
  assert(!result.some(place => place.id === "node/100"));
});

async function promptly(promise) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Provider cleanup did not finish promptly")), 1000);
    })]);
  } finally { clearTimeout(timer); }
}

test("rejected HTTP and oversized-header responses abort and cancel unread bodies", async () => {
  for (const init of [{ status: 503 }, { headers: { "Content-Length": String(7 * 1024 * 1024) } }]) {
    let cancelled = 0, fetchSignal;
    const remote = new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array([123])); },
      cancel() { cancelled++; return new Promise(() => {}); },
    }), init);
    const service = createPlaceService({ ...options, fetch: async (_url, request) => {
      fetchSignal = request.signal; return remote;
    } });
    await promptly(assert.rejects(service.search(center), { status: init.status ? 503 : 422 }));
    assert.equal(fetchSignal.aborted, true);
    assert.equal(cancelled, 1, "cleanup starts even if the stream's cancel hook never settles");
    assert.equal(remote.body.locked, false);
  }
});

test("streamed response overflow aborts, cancels once and releases its reader", async () => {
  let cancelled = 0, fetchSignal;
  const remote = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(6 * 1024 * 1024 + 1)); },
    cancel() { cancelled++; return new Promise(() => {}); },
  }));
  const service = createPlaceService({ ...options, fetch: async (_url, request) => {
    fetchSignal = request.signal; return remote;
  } });
  await promptly(assert.rejects(service.search(center), { status: 422 }));
  assert.equal(fetchSignal.aborted, true);
  assert.equal(cancelled, 1);
  assert.equal(remote.body.locked, false);
});

test("read errors abort transport and release the failed reader", async () => {
  let fetchSignal;
  const remote = new Response(new ReadableStream({
    start(controller) { controller.error(new Error("provider stream failed")); },
  }));
  const service = createPlaceService({ ...options, fetch: async (_url, request) => {
    fetchSignal = request.signal; return remote;
  } });
  await promptly(assert.rejects(service.search(center), { status: 503 }));
  assert.equal(fetchSignal.aborted, true);
  assert.equal(remote.body.locked, false);
});

test("caller abort and deadline stop an in-progress body even if cancellation hangs", async () => {
  for (const callerAbort of [true, false]) {
    let cancelled = 0, fetchSignal;
    const controller = new AbortController();
    const remote = new Response(new ReadableStream({
      cancel() { cancelled++; return new Promise(() => {}); },
    }));
    const service = createPlaceService({ ...options, timeoutMs: callerAbort ? 1000 : 20, fetch: async (_url, request) => {
      fetchSignal = request.signal; return remote;
    } });
    const pending = service.search({ ...center, signal: controller.signal });
    const checked = assert.rejects(pending, callerAbort ? { name: "AbortError" } : { status: 503 });
    if (callerAbort) {
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(remote.body.locked, true, "abort while the reader is waiting for data");
      controller.abort();
    }
    await promptly(checked);
    assert.equal(fetchSignal.aborted, true);
    assert.equal(cancelled, 1);
    assert.equal(remote.body.locked, false);
  }
});

test("fully consumed successful responses do not abort reusable transports", async () => {
  let fetchSignal, cancelled = 0;
  const remote = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"elements":[]}')); controller.close(); },
    cancel() { cancelled++; },
  }));
  const service = createPlaceService({ ...options, timeoutMs: 20, fetch: async (_url, request) => {
    fetchSignal = request.signal; return remote;
  } });
  assert.deepEqual((await service.search(center)).places, []);
  await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(cancelled, 0);
  assert.equal(fetchSignal.aborted, false, "completed requests remove their deadline");
  assert.equal(remote.body.locked, false);
});
