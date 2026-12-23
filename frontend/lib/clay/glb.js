// Clay -> one GLB file, for a game engine or a 3D scene of your own. Colors and soft light are stored in the mesh, so it needs no textures.
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

export function clayGlb({ mesh: { pos, nrm, id, idx, pieces }, light, info }) {
  const n = id.length,
    position = new Float32Array(pos),
    color = new Uint16Array(n * 4),
    paint = pieces.map((p) => [1, 3, 5].map((i) => linear(parseInt(p[0].slice(i, i + 2), 16) / 255))),
    min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < n; v++) {
    position[v * 3 + 1] += 0.205; // the base stands on the ground
    for (let c = 0; c < 3; c++) {
      min[c] = Math.min(min[c], position[v * 3 + c]);
      max[c] = Math.max(max[c], position[v * 3 + c]);
      // the light is kept as a square root. An engine adds its own lamps, so corners get darker but never black
      color[v * 4 + c] = Math.min(1, paint[id[v]][c] * (0.35 + 0.65 * (light[v * 4 + c] / 255) ** 2)) * 65535;
    }
    color[v * 4 + 3] = 65535;
  }
  const parts = [position, nrm, color, idx],
    views = [];
  let size = 0;
  for (const p of parts) {
    views.push({ buffer: 0, byteOffset: size, byteLength: p.byteLength, target: p === idx ? 34963 : 34962 });
    size += p.byteLength; // every part is a whole number of 4 bytes
  }
  const json = {
    asset: { version: '2.0', generator: 'nearby3d', copyright: info.credit.map((c) => c.text).join(', ') },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: info.name || 'Clay place', extras: { credit: info.credit, ...info.facts } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: 'Clay', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.8 } }],
    buffers: [{ byteLength: size }],
    bufferViews: views,
    accessors: [
      { bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: n, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, normalized: true, count: n, type: 'VEC4' },
      { bufferView: 3, componentType: 5125, count: idx.length, type: 'SCALAR' },
    ],
  };
  const text = new TextEncoder().encode(JSON.stringify(json));
  const padded = new Uint8Array(Math.ceil(text.length / 4) * 4).fill(32);
  padded.set(text);
  const out = new ArrayBuffer(12 + 8 + padded.length + 8 + size),
    head = new DataView(out),
    bytes = new Uint8Array(out);
  [0x46546c67, 2, out.byteLength, padded.length, 0x4e4f534a].forEach((v, i) => head.setUint32(i * 4, v, true));
  bytes.set(padded, 20);
  head.setUint32(20 + padded.length, size, true);
  head.setUint32(24 + padded.length, 0x004e4942, true);
  let at = 28 + padded.length;
  for (const p of parts) {
    bytes.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), at);
    at += p.byteLength;
  }
  return out;
}
