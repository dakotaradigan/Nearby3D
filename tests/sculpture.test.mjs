import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../frontend/vendor/three/three.module.js";
import { GLTFLoader } from "../frontend/vendor/three/GLTFLoader.js";
import { createPlaceSculpture, exportSculptureGlb } from "../frontend/lib/sculpture.js";

const coordinates = ring => ring.map(([x, y]) => [-122.35 + x * 0.0001, 47.62 + y * 0.0001]);
const square = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]];
const concave = [[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4], [0, 0]];
const hole = [[1, 1], [1, 3], [3, 3], [3, 1], [1, 1]];
const place = (ring = square, options = {}) => ({ id: "test-building", name: "Test mapped building", kind: "building", geometry: { type: "Polygon", coordinates: [coordinates(ring)] }, ...options });
const dispose = object => object.traverse(node => {
  node.geometry?.dispose();
  const materials = node.material ? Array.isArray(node.material) ? node.material : [node.material] : [];
  materials.forEach(material => material.dispose());
});

test("different real outlines produce different finite geometry; height provenance is explicit", () => {
  const first = createPlaceSculpture(place(square, { heightM: 32, heightSource: "mapped" }));
  const second = createPlaceSculpture(place(concave));
  assert.notEqual(first.children[0].geometry.attributes.position.count, second.children[0].geometry.attributes.position.count);
  assert.equal(first.userData.nearby3d.heightM, 32);
  assert.equal(first.userData.nearby3d.heightSource, "mapped");
  assert.equal(second.userData.nearby3d.heightSource, "estimated");
  assert.equal(second.userData.nearby3d.heightM, 9);
  assert.match(first.userData.nearby3d.appearance, /not a photo reconstruction/);
  for (const object of [first, second]) {
    const bounds = new THREE.Box3().setFromObject(object);
    assert(bounds.getSize(new THREE.Vector3()).length() > 1);
    object.traverse(node => {
      if (!node.isMesh) return;
      assert([...node.geometry.attributes.position.array].every(Number.isFinite));
      assert([...node.geometry.attributes.normal.array].every(Number.isFinite));
      assert(node.geometry.attributes.position.count > 12);
    });
    dispose(object);
  }
});

test("a courtyard remains a real open hole through a building", () => {
  const object = createPlaceSculpture(place(square, { geometry: { type: "Polygon", coordinates: [coordinates(square), coordinates(hole)] } }));
  object.updateWorldMatrix(true, true);
  const centerRay = new THREE.Raycaster(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, -1, 0));
  assert.equal(centerRay.intersectObject(object, true).length, 0, "no roof is filled across the courtyard");
  const edgeRay = new THREE.Raycaster(new THREE.Vector3(0, 10, 0.8), new THREE.Vector3(0, -1, 0));
  assert(edgeRay.intersectObject(object, true).length > 0, "surrounding building is solid");
  dispose(object);
});

test("parks have actual outlined surfaces, deterministic illustrative trees, and no platform", () => {
  const first = createPlaceSculpture(place(square, { kind: "park" }));
  const second = createPlaceSculpture(place(square, { kind: "park" }));
  assert(first.children.length > 1);
  assert.match(first.userData.nearby3d.decoration, /not surveyed/);
  assert.deepEqual(first.children.map(child => child.position.toArray()), second.children.map(child => child.position.toArray()));
  assert.equal(first.children.filter(child => child.name === "Mapped land outline").length, 1);
  assert(!first.userData.nearby3d.heightM);
  dispose(first); dispose(second);
});

test("bad or missing map data is rejected instead of producing a made-up model", () => {
  for (const geometry of [null, { type: "Point", coordinates: [0, 0] }, { type: "Polygon", coordinates: [] }]) {
    assert.throws(() => createPlaceSculpture(place(square, { geometry })), /Polygon outline/);
  }
  assert.throws(() => createPlaceSculpture(place(square.slice(0, -1))), /closed/);
  assert.throws(() => createPlaceSculpture(place(square, { geometry: { type: "Polygon", coordinates: [[[0, 0], [Infinity, 1], [1, 1], [0, 0]]] } })), /finite WGS84/);
  assert.throws(() => createPlaceSculpture(place(square, { kind: "storefront-image" })), /outline/);
  const oversized = Array.from({ length: 4097 }, () => [0, 0]);
  assert.throws(() => createPlaceSculpture(place(square, { geometry: { type: "Polygon", coordinates: [oversized] } })), /4096/);
});

test("exported GLB round-trips through the real loader with geometry, clay materials and attribution", async () => {
  const original = createPlaceSculpture(place(concave, { kind: "park", sourceUrl: "https://www.openstreetmap.org/way/123" }));
  const originalBounds = new THREE.Box3().setFromObject(original);
  const bytes = exportSculptureGlb(original);
  const header = new DataView(bytes);
  assert.equal(header.getUint32(0, true), 0x46546c67);
  assert.equal(header.getUint32(8, true), bytes.byteLength);
  const result = await new GLTFLoader().parseAsync(bytes, "");
  const bounds = new THREE.Box3().setFromObject(result.scene);
  assert(bounds.min.distanceTo(originalBounds.min) < 0.00001);
  assert(bounds.max.distanceTo(originalBounds.max) < 0.00001);
  let triangles = 0;
  result.scene.traverse(node => {
    if (!node.isMesh) return;
    triangles += node.geometry.attributes.position.count / 3;
    assert.equal(node.material.metalness, 0);
    assert(node.material.roughness > 0.9);
  });
  assert(triangles > 100);
  const jsonLength = header.getUint32(12, true);
  const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)));
  assert.match(manifest.asset.copyright, /OpenStreetMap/);
  assert.equal(manifest.extras.nearby3d.sourceUrl, "https://www.openstreetmap.org/way/123");
  dispose(original); dispose(result.scene);
});

test("export is independent of the viewer's parent scale and model centering", async () => {
  const original = createPlaceSculpture(place());
  const before = exportSculptureGlb(original);
  const parent = new THREE.Group();
  parent.scale.setScalar(3); parent.add(original); original.position.set(7, 8, 9);
  const after = exportSculptureGlb(original);
  assert.deepEqual(new Uint8Array(after), new Uint8Array(before));
  dispose(original);
});
