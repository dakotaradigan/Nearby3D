import * as THREE from "../vendor/three/three.module.js";

const EARTH_RADIUS = 6371008.8;
const RADIANS = Math.PI / 180;
const MAX_POINTS = 4096;
const ATTRIBUTION = "© OpenStreetMap contributors · ODbL 1.0";

/** Make real 3D geometry from an OSM polygon; no model API or keys. */
export function createPlaceSculpture(place) {
  const { rings, scale, origin } = projectedPolygon(place?.geometry);
  if (!["building", "park", "water"].includes(place.kind)) {
    throw new TypeError("A sculpture needs a building, park, or water outline.");
  }
  const group = new THREE.Group();
  group.name = String(place.name || "Nearby place");
  const heightMapped = place.kind === "building" && Number.isFinite(place.heightM) && place.heightM > 0 && place.heightM <= 1000;
  const heightM = heightMapped ? place.heightM : 9;
  const heightSource = heightMapped && place.heightSource !== "estimated" ? "mapped" : "estimated";
  const shape = new THREE.Shape(rings[0].map(([x, y]) => new THREE.Vector2(x, y)));
  for (const ring of rings.slice(1)) shape.holes.push(new THREE.Path(ring.map(([x, y]) => new THREE.Vector2(x, y))));
  const shortestEdge = Math.min(...rings.flatMap(ring => ring.map((point, i) => {
    const next = ring[(i + 1) % ring.length];
    return Math.hypot(point[0] - next[0], point[1] - next[1]);
  })));
  // A tiny bevel softens the edge without replacing the mapped footprint.
  const bevel = Math.min(0.006, shortestEdge * 0.025);
  const depth = place.kind === "building" ? heightM * scale : 0.035;
  const palette = place.kind === "building" ? [0xe1a08b, 0xb97968] : place.kind === "water" ? [0x6ba8c1, 0x4a809a] : [0x8eae86, 0x6f8e67];
  const material = color => new THREE.MeshStandardMaterial({ color, roughness: 0.97, metalness: 0 });
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    bevelEnabled: bevel > 0,
    bevelSegments: 3,
    bevelSize: bevel,
    bevelThickness: Math.min(bevel, depth * 0.08),
    curveSegments: 1,
  });
  geometry.rotateX(-Math.PI / 2);
  const body = new THREE.Mesh(geometry, palette.map(material));
  body.name = place.kind === "building" ? "Mapped building footprint" : "Mapped land outline";
  group.add(body);

  let decorationCount = 0;
  if (place.kind === "park") {
    const rng = seededRandom(`${place.id || group.name}:${JSON.stringify(rings[0])}`);
    const bounds = ringBounds(rings[0]);
    const target = Math.min(8, Math.max(2, Math.round(polygonArea(rings[0]) * 4)));
    for (let tries = 0; tries < 160 && decorationCount < target; tries += 1) {
      const x = bounds.minX + rng() * (bounds.maxX - bounds.minX);
      const y = bounds.minY + rng() * (bounds.maxY - bounds.minY);
      const radius = 0.065 + rng() * 0.025;
      if (!diskInside([x, y], radius * 1.2, rings)) continue;
      const tree = makeTree(radius, rng, material);
      tree.position.set(x, depth, -y);
      tree.name = "Illustrative tree (not a surveyed tree)";
      group.add(tree);
      decorationCount += 1;
    }
  }
  group.userData = {
    nearby3d: {
      version: 1,
      placeId: String(place.id || ""),
      name: group.name,
      kind: place.kind,
      sourceUrl: typeof place.sourceUrl === "string" ? place.sourceUrl : "https://www.openstreetmap.org/copyright",
      ...(typeof place.buildingSourceUrl === "string" ? { buildingSourceUrl: place.buildingSourceUrl } : {}),
      ...(typeof place.note === "string" ? { note: place.note } : {}),
      attribution: ATTRIBUTION,
      licenseUrl: "https://opendatacommons.org/licenses/odbl/1-0/",
      outline: "Mapped polygon, including interior holes; a small clay-style bevel softens the edge.",
      origin,
      unitsPerMeter: scale,
      ...(place.kind === "building" ? { heightM, heightSource } : {}),
      appearance: "Illustrative clay colors and materials; not a photo reconstruction.",
      decoration: decorationCount ? `${decorationCount} illustrative trees; their positions and sizes are not surveyed.` : "None",
    },
  };
  return group;
}

function projectedPolygon(geometry) {
  if (geometry?.type !== "Polygon" || !Array.isArray(geometry.coordinates) || !geometry.coordinates.length) {
    throw new TypeError("A mapped Polygon outline is required to build this place.");
  }
  let count = 0;
  const sourceRings = geometry.coordinates.map(ring => {
    if (!Array.isArray(ring) || ring.length < 4) throw new TypeError("Each polygon ring needs at least three vertices and a closing point.");
    count += ring.length;
    if (count > MAX_POINTS) throw new RangeError(`A sculpture supports at most ${MAX_POINTS} polygon points.`);
    for (const point of ring) {
      if (!Array.isArray(point) || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) {
        throw new TypeError("Polygon coordinates must be finite WGS84 longitude/latitude pairs.");
      }
    }
    const first = ring[0], last = ring.at(-1);
    if (first[0] !== last[0] || first[1] !== last[1]) throw new TypeError("Polygon rings must be closed.");
    const unique = ring.slice(0, -1).filter((point, i) => i === 0 || point[0] !== ring[i - 1][0] || point[1] !== ring[i - 1][1]);
    if (unique.length < 3) throw new TypeError("A polygon needs at least three distinct vertices.");
    return unique;
  });
  const anchor = sourceRings[0][0][0];
  const longitudeDelta = longitude => ((longitude - anchor + 540) % 360) - 180;
  const longitude = anchor + sourceRings[0].reduce((sum, point) => sum + longitudeDelta(point[0]), 0) / sourceRings[0].length;
  const latitude = sourceRings[0].reduce((sum, point) => sum + point[1], 0) / sourceRings[0].length;
  const cosLatitude = Math.cos(latitude * RADIANS);
  const meterRings = sourceRings.map(ring => ring.map(point => [
    (anchor + longitudeDelta(point[0]) - longitude) * RADIANS * EARTH_RADIUS * cosLatitude,
    (point[1] - latitude) * RADIANS * EARTH_RADIUS,
  ]));
  const bounds = ringBounds(meterRings[0]);
  const extent = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  if (!Number.isFinite(extent) || extent < 0.1 || extent > 200000 || polygonArea(meterRings[0]) < 0.01) {
    throw new RangeError("The mapped outline is empty, too small, or too large for a local sculpture.");
  }
  for (const ring of meterRings.slice(1)) {
    if (polygonArea(ring) < 0.01 || !ring.every(point => pointInRing(point, meterRings[0]))) {
      throw new TypeError("Polygon holes must have area and stay inside the outer outline.");
    }
  }
  const scale = 2 / extent;
  return { rings: meterRings.map(ring => ring.map(([x, y]) => [x * scale, y * scale])), scale, origin: { longitude: ((longitude + 540) % 360) - 180, latitude } };
}

function ringBounds(ring) {
  return ring.reduce((b, [x, y]) => ({ minX: Math.min(b.minX, x), maxX: Math.max(b.maxX, x), minY: Math.min(b.minY, y), maxY: Math.max(b.maxY, y) }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
}
function polygonArea(ring) {
  return Math.abs(ring.reduce((area, [x, y], i) => {
    const next = ring[(i + 1) % ring.length];
    return area + x * next[1] - next[0] * y;
  }, 0)) / 2;
}
function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function diskInside([x, y], radius, rings) {
  for (let i = 0; i < 12; i += 1) {
    const point = [x + Math.cos(i * Math.PI / 6) * radius, y + Math.sin(i * Math.PI / 6) * radius];
    if (!pointInRing(point, rings[0]) || rings.slice(1).some(ring => pointInRing(point, ring))) return false;
  }
  return pointInRing([x, y], rings[0]) && !rings.slice(1).some(ring => pointInRing([x, y], ring));
}
function seededRandom(value) {
  let state = 2166136261;
  for (let i = 0; i < value.length; i += 1) state = Math.imul(state ^ value.charCodeAt(i), 16777619) >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}
function makeTree(radius, random, material) {
  const tree = new THREE.Group();
  const height = radius * (2.6 + random() * 0.8);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.18, radius * 0.24, height * 0.5, 7), material(0x907763));
  trunk.position.y = height * 0.25;
  tree.add(trunk);
  const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, 2), material(random() > 0.5 ? 0x557b67 : 0x67947b));
  const positions = canopy.geometry.attributes.position;
  for (let i = 0; i < positions.count; i += 1) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const wobble = 1 + 0.04 * Math.sin(x * 48 + y * 31) * Math.cos(z * 37);
    positions.setXYZ(i, x * wobble, y * wobble, z * wobble);
  }
  canopy.geometry.computeVertexNormals();
  canopy.scale.y = 1.2;
  canopy.position.y = height * 0.65;
  tree.add(canopy);
  return tree;
}

/** Export our untextured sculpture meshes as a self-contained binary glTF 2.0. */
export function exportSculptureGlb(object) {
  if (!object?.isObject3D) throw new TypeError("Export needs a Three.js sculpture object.");
  const document = {
    asset: { version: "2.0", generator: "Nearby3D map sculpture", copyright: ATTRIBUTION },
    scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }],
    extras: object.userData,
  };
  const chunks = [];
  let byteLength = 0;
  const materialIds = new Map();
  function addAccessor(array, type, target, min, max) {
    const data = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    const viewId = document.bufferViews.length;
    document.bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: data.byteLength, target });
    chunks.push({ offset: byteLength, data });
    byteLength += Math.ceil(data.byteLength / 4) * 4;
    const accessor = { bufferView: viewId, componentType: array instanceof Float32Array ? 5126 : 5125, count: array.length / (type === "VEC3" ? 3 : 1), type };
    if (min) accessor.min = min;
    if (max) accessor.max = max;
    return document.accessors.push(accessor) - 1;
  }
  function addMaterial(material) {
    if (materialIds.has(material)) return materialIds.get(material);
    if (material?.map || material?.normalMap) throw new TypeError("This exporter supports untextured map sculptures only.");
    const color = material?.color || new THREE.Color(0xffffff);
    const id = document.materials.push({
      name: material?.name || "Matte clay",
      pbrMetallicRoughness: { baseColorFactor: [color.r, color.g, color.b, material?.opacity ?? 1], metallicFactor: 0, roughnessFactor: material?.roughness ?? 0.97 },
      doubleSided: material?.side === THREE.DoubleSide,
    }) - 1;
    materialIds.set(material, id);
    return id;
  }
  object.updateWorldMatrix(true, true);
  const rootInverse = new THREE.Matrix4().copy(object.matrixWorld).invert();
  object.traverse(mesh => {
    if (!mesh.isMesh || !mesh.visible) return;
    if (mesh.isSkinnedMesh || mesh.isInstancedMesh) throw new TypeError("This exporter supports ordinary sculpture meshes only.");
    let geometry = mesh.geometry.clone();
    if (geometry.index) { const expanded = geometry.toNonIndexed(); geometry.dispose(); geometry = expanded; }
    // Export the original sculpture, independent of a viewer's normalization.
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld));
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    const position = geometry.attributes.position, normal = geometry.attributes.normal;
    if (!position?.count || position.count % 3) { geometry.dispose(); throw new TypeError("A sculpture mesh needs triangles."); }
    const primitives = [];
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: position.count, materialIndex: 0 }];
    for (const group of groups) {
      if (!group.count) continue;
      const count = Math.min(group.count, position.count - group.start);
      const points = new Float32Array(count * 3), normals = new Float32Array(count * 3);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < count; i += 1) for (let axis = 0; axis < 3; axis += 1) {
        const value = position.array[(group.start + i) * 3 + axis];
        if (!Number.isFinite(value)) { geometry.dispose(); throw new TypeError("Sculpture vertices must be finite."); }
        points[i * 3 + axis] = value;
        normals[i * 3 + axis] = normal.array[(group.start + i) * 3 + axis];
        min[axis] = Math.min(min[axis], value); max[axis] = Math.max(max[axis], value);
      }
      const material = Array.isArray(mesh.material) ? mesh.material[group.materialIndex] : mesh.material;
      primitives.push({ attributes: { POSITION: addAccessor(points, "VEC3", 34962, min, max), NORMAL: addAccessor(normals, "VEC3", 34962) }, material: addMaterial(material), mode: 4 });
    }
    geometry.dispose();
    const meshId = document.meshes.push({ name: mesh.name, primitives }) - 1;
    document.scenes[0].nodes.push(document.nodes.push({ name: mesh.name, mesh: meshId }) - 1);
  });
  if (!document.meshes.length) throw new TypeError("There are no sculpture meshes to export.");
  document.buffers[0].byteLength = byteLength;
  const json = new TextEncoder().encode(JSON.stringify(document));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const output = new ArrayBuffer(12 + 8 + jsonLength + 8 + byteLength);
  const view = new DataView(output), bytes = new Uint8Array(output);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, output.byteLength, true);
  view.setUint32(12, jsonLength, true); view.setUint32(16, 0x4e4f534a, true);
  bytes.fill(32, 20, 20 + jsonLength); bytes.set(json, 20);
  view.setUint32(20 + jsonLength, byteLength, true); view.setUint32(24 + jsonLength, 0x004e4942, true);
  for (const chunk of chunks) bytes.set(chunk.data, 28 + jsonLength + chunk.offset);
  return output;
}
