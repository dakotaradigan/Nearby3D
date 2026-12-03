import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createPlacesHandler } from "../server/handler.mjs";
import { PlaceError } from "../server/places.mjs";

function response() {
  const value = new EventEmitter();
  value.headers = {};
  value.setHeader = (key, data) => { value.headers[key] = data; };
  value.writeHead = status => { value.status = status; };
  value.end = body => { value.body = JSON.parse(body); value.writableEnded = true; };
  return value;
}
function request(url, extra = {}) { return { url, method: "GET", headers: {}, ...extra }; }

test("malformed request targets return 400 before routing without calling providers", async () => {
  const handle = createPlacesHandler({ service: { search() { assert.fail("provider must not be called"); } } });
  for (const target of ["//", "http://[", "//["]) {
    const result = response();
    assert.equal(await handle(request(target), result), true);
    assert.equal(result.status, 400);
    assert.equal(result.body.code, "invalid_request_target");
    assert.equal(result.headers["Cache-Control"], "no-store");
  }
});

test("API handles only its route and supplies JSON no-store results", async () => {
  let input;
  const handle = createPlacesHandler({ service: { async search(value) { input = value; return { places: [] }; } } });
  assert.equal(await handle(request("/"), response()), false);
  const result = response();
  assert.equal(await handle(request("/api/places?latitude=47.6&longitude=-122.3"), result), true);
  assert.equal(input.latitude, 47.6);
  assert.equal(input.longitude, -122.3);
  assert.equal(result.headers["Cache-Control"], "no-store");
  assert.equal(result.status, 200);
});

test("API rejects unsupported methods, unknown/duplicate query keys and cross-site requests", async () => {
  const handle = createPlacesHandler({ service: { search() { throw new Error("must not call"); } } });
  for (const [req, expected] of [
    [request("/api/places", { method: "POST" }), 405],
    [request("/api/places?query=Paris&query=Seattle"), 400],
    [request("/api/places?endpoint=https://example.com"), 400],
    [request("/api/places?query=Paris", { headers: { "sec-fetch-site": "cross-site" } }), 403],
  ]) {
    const result = response(); await handle(req, result); assert.equal(result.status, expected);
  }
});

test("API exposes useful typed errors but does not leak internal details", async () => {
  for (const [error, expected] of [[new PlaceError("Wait", 429, "rate_limited"), 429], [new Error("secret detail"), 500]]) {
    const result = response();
    await createPlacesHandler({ service: { async search() { throw error; } } })(request("/api/places?query=Paris"), result);
    assert.equal(result.status, expected);
    assert(!JSON.stringify(result.body).includes("secret"));
    if (expected === 429) assert.equal(result.headers["Retry-After"], "2");
  }
});

test("disconnected response aborts upstream work without writing a late result", async () => {
  let signal;
  const result = response();
  const handled = createPlacesHandler({ service: { search(input) {
    signal = input.signal;
    return new Promise((resolve, reject) => input.signal.addEventListener("abort", () => reject(input.signal.reason)));
  } } })(request("/api/places?query=Paris"), result);
  result.emit("close");
  await handled;
  assert.equal(signal.aborted, true);
  assert.equal(result.status, undefined);
  assert.equal(result.listenerCount("close"), 0);
});
