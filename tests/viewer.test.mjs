import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import * as THREE from "../frontend/vendor/three/three.module.js";
import { validateModelBytes } from "../frontend/lib/model-safety.js";
import { exportSculptureGlb } from "../frontend/lib/sculpture.js";

const validBytes = exportSculptureGlb(model(1, 1, 1));

// Exercise the actual viewer transforms and lifecycle. Only WebGL drawing and
// asynchronous parsing are replaced; geometry, camera and projections are real.
function harness() {
  const frames = new Map();
  const renderings = [];
  const pending = [];
  let nextFrame = 1, renderDisposed = 0;
  const initial = model(1, 3, 1);
  let loads = 0;
  class Loader {
    parseAsync() {
      if (loads++ === 0) return Promise.resolve({ scene: initial });
      return new Promise(resolve => pending.push(scene => resolve({ scene })));
    }
  }
  class Renderer {
    setPixelRatio() {}
    setClearColor() {}
    setSize() {}
    render(scene, camera) {
      scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
      renderings.push({ scene, camera });
    }
    dispose() { renderDisposed++; }
  }
  const button = new EventTarget();
  button.getBoundingClientRect = () => ({ width: 400, height: 400 });
  button.classList = { add() {}, remove() {} };
  const source = fs.readFileSync(new URL("../frontend/lib/viewer.js", import.meta.url), "utf8")
    .replace(/^import .*;\n/gm, "")
    .replace("export async function createClayViewer", "async function createClayViewer")
    .replace(/const \[THREE, \{ GLTFLoader \}\] = await Promise\.all\(\[[\s\S]*?\]\);/, "const THREE = injectedThree, GLTFLoader = injectedLoader;");
  const context = {
    injectedThree: { ...THREE, WebGLRenderer: Renderer }, injectedLoader: Loader,
    validateModelBytes,
    window: { devicePixelRatio: 1 }, AbortController,
    ResizeObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: callback => { const id = nextFrame++; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
  };
  const create = vm.runInNewContext(`${source}\ncreateClayViewer;`, context);
  return {
    async start(bytes = validBytes) { return create({ button, canvas: {}, poster: {}, bytes }); },
    finishNext(scene) { assert(pending.length, "a GLTF parse is pending"); pending.shift()(scene); },
    flush() { const ready = [...frames.values()]; frames.clear(); ready.forEach(callback => callback()); },
    get rendering() { return renderings.at(-1); },
    get rendererDisposals() { return renderDisposed; },
    get parses() { return loads; },
    initial,
  };
}
function model(width, height, depth) {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), new THREE.MeshStandardMaterial());
  group.add(mesh);
  return group;
}
function observeDisposal(object) {
  let geometry = 0, material = 0;
  object.traverse(node => {
    node.geometry?.addEventListener("dispose", () => geometry++);
    node.material?.addEventListener("dispose", () => material++);
  });
  return () => ({ geometry, material });
}

test("replacement footprints fit throughout a complete spin at the map viewing angle", async () => {
  const state = harness(), viewer = await state.start();
  state.flush();
  const park = model(2, 0.04, 2);
  const replacement = viewer.replace(validBytes);
  state.finishNext(park);
  await replacement;
  for (let step = 0; step < 32; step++) {
    viewer.setView(step * Math.PI / 16, 0.55, false);
    state.flush();
    const { camera } = state.rendering;
    park.traverse(node => {
      if (!node.isMesh) return;
      const positions = node.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld).project(camera);
        assert(Math.abs(point.x) < 1, `horizontal edge clipped at yaw ${step * Math.PI / 16}`);
        assert(Math.abs(point.y) < 1, `vertical edge clipped at yaw ${step * Math.PI / 16}`);
      }
    });
  }
  viewer.dispose();
});

test("an aborted parse releases the new model and preserves the visible scene", async () => {
  const state = harness(), viewer = await state.start();
  const originalDisposals = observeDisposal(state.initial);
  const next = model(2, 0.1, 2), nextDisposals = observeDisposal(next);
  const controller = new AbortController();
  const replacement = viewer.replace(validBytes, { signal: controller.signal });
  controller.abort();
  state.finishNext(next);
  await assert.rejects(replacement, { name: "AbortError" });
  assert.deepEqual(nextDisposals(), { geometry: 1, material: 1 });
  assert.deepEqual(originalDisposals(), { geometry: 0, material: 0 });
  assert(state.initial.parent, "the original model remains attached");
  viewer.dispose();
  assert.deepEqual(originalDisposals(), { geometry: 1, material: 1 });
});

test("disposing while a replacement parses releases both models and the renderer once", async () => {
  const state = harness(), viewer = await state.start();
  const originalDisposals = observeDisposal(state.initial);
  const next = model(2, 0.1, 2), nextDisposals = observeDisposal(next);
  const replacement = viewer.replace(validBytes);
  viewer.dispose();
  state.finishNext(next);
  await assert.rejects(replacement, /Viewer closed/);
  viewer.dispose();
  assert.deepEqual(originalDisposals(), { geometry: 1, material: 1 });
  assert.deepEqual(nextDisposals(), { geometry: 1, material: 1 });
  assert.equal(state.rendererDisposals, 1);
});

test("invalid initial and replacement models never reach the loader", async () => {
  const initial = harness();
  await assert.rejects(initial.start(new ArrayBuffer(4)), /Unsupported or unsafe GLB/);
  assert.equal(initial.parses, 0);
  const replacement = harness(), viewer = await replacement.start();
  await assert.rejects(viewer.replace(new Uint8Array([1, 2, 3, 4])), /Unsupported or unsafe GLB/);
  assert.equal(replacement.parses, 1);
  assert(replacement.initial.parent);
  viewer.dispose();
});
