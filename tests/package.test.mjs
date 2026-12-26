import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createNearby3D } from "../frontend/lib/index.js";
import { MODEL_LIMITS } from "../frontend/lib/model-safety.js";

test("package imports without a browser, and every export is a published file", () => {
  assert.equal(typeof createNearby3D, "function");
  const { exports, files } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  for (const path of Object.values(exports).flatMap(entry => typeof entry === "string" ? [entry] : Object.values(entry))) {
    assert(fs.existsSync(new URL(`../${path}`, import.meta.url)), `${path} is missing`);
    assert(path === "./package.json" || files.some(file => path.slice(2).startsWith(file)), `${path} is not published`);
  }
});

test("the clay package tells its version, the same one as the package file", async () => {
  const { VERSION } = await import("nearby3d/clay");
  assert.equal(VERSION, JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version);
});

test("a viewer without a model explains what to pass, and draws nothing", async () => {
  const { container, existing } = host();
  await assert.rejects(createNearby3D({ container }), /needs a model.*createClayPlace/);
  assert.deepEqual(container.children, [existing]);
});

test("mount rejects a missing container without accessing browser globals", async () => {
  await assert.rejects(createNearby3D(), /DOM container/);
});

// Exercise failed mount cleanup using the real parser before WebGL is created.
function host() {
  const doc = { createElement: () => node() };
  function node() {
    return {
      ownerDocument: doc, children: [],
      setAttribute() {},
      appendChild(child) { child.parent = this; this.children.push(child); return child; },
      append(...children) { children.forEach(child => this.appendChild(child)); },
      remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); },
    };
  }
  const container = node();
  const existing = node();
  container.appendChild(existing);
  return { container, existing };
}

test("invalid model removes only the failed viewer, preserving host content", async () => {
  const { container, existing } = host();
  await assert.rejects(createNearby3D({ container, model: new Uint8Array([1, 2, 3, 4]) }));
  assert.deepEqual(container.children, [existing]);
});

test("aborted initial load cleans up its owned elements", async () => {
  const { container, existing } = host();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(createNearby3D({ container, model: new ArrayBuffer(4), signal: controller.signal }), { name: "AbortError" });
  assert.deepEqual(container.children, [existing]);
});

test("oversized typed arrays are rejected before copying or allocating a viewer", async () => {
  const { container, existing } = host();
  const model = new Uint8Array(MODEL_LIMITS.bytes + 1);
  model.buffer.slice = () => { throw new Error("Copied before enforcing the byte cap"); };
  await assert.rejects(createNearby3D({ container, model }), /20 MiB/);
  assert.deepEqual(container.children, [existing]);
});

test("URL model downloads enforce the streaming cap and preserve host content on failure", async () => {
  const { container, existing } = host();
  const previous = globalThis.fetch;
  let cancelled = 0;
  globalThis.fetch = async () => ({ ok: true, headers: new Headers({"content-length":String(MODEL_LIMITS.bytes + 1)}), body: { cancel() { cancelled++; return new Promise(() => {}); } }, arrayBuffer() { throw new Error("Unbounded body read"); } });
  try { await assert.rejects(createNearby3D({ container, model: "https://example.invalid/large.glb" }), /20 MiB/); }
  finally { globalThis.fetch = previous; }
  assert.equal(cancelled, 1);
  assert.deepEqual(container.children, [existing]);
});
