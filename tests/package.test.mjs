import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createNearby3D, seattleModelUrl, seattlePreviewUrl, goldenGatePreviewUrl } from "../frontend/lib/index.js";

test("package imports without a browser and ships resolvable sample assets", () => {
  assert.equal(typeof createNearby3D, "function");
  assert.equal(fs.readFileSync(new URL(seattleModelUrl)).subarray(0, 4).toString(), "glTF");
  for (const url of [seattlePreviewUrl, goldenGatePreviewUrl]) {
    assert(fs.statSync(new URL(url)).size > 1000);
  }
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
