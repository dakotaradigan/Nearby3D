// Clay pieces -> one light mesh, then the soft light that bounces between them. Runs in a browser worker or in Node.
import { MeshoptSimplifier as MS } from 'meshoptimizer/simplifier';
import { tracer } from './rays.js';

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
  rgb = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
// how much each kind of piece may be simplified: [share of triangles to keep, largest error]
const KEEP = {
  slab: [0.2, 0.0012],
  ground: [0.5, 0.0005],
  plaza: [0.55, 0.0005],
  road: [0.45, 0.0006],
  green: [0.5, 0.0007],
  water: [0.6, 0.0006],
  path: [0.4, 0.0007],
  neighbour: [0.4, 0.0009],
  wall: [0.3, 0.0009],
  plinth: [0.2, 0.001],
  trim: [0.35, 0.0008],
  roof: [0.4, 0.0009],
  frame: [0.2, 0.0009],
  pane: [0.2, 0.0009],
  letter: [0.45, 0.0006],
  leaves: [0.5, 0.0014],
  sign: [0.5, 0.0009],
  logo: [0.6, 0.0004],
};

/** Simplify every piece and join them into one mesh. `made` is what `build` returns. */
export async function join(made) {
  await MS.ready;
  MS.useExperimentalFeatures = true;
  const seen = new Map(),
    parts = [];
  let nv = 0,
    ni = 0;
  for (const p of made.pieces) {
    const [share, err] = KEEP[p.kind] || [0.35, 0.0009];
    let small = seen.get(p.idx);
    if (!small) {
      // windows of one size share one shape, so they are simplified once
      const idx = MS.simplify(p.idx, p.pos, 3, Math.max(36, Math.floor((p.idx.length * share) / 3) * 3), err, ['ErrorAbsolute'])[0],
        map = new Int32Array(p.pos.length / 3).fill(-1),
        used = [],
        out = new Uint32Array(idx.length);
      for (let i = 0; i < idx.length; i++) {
        const v = idx[i];
        if (map[v] < 0) {
          map[v] = used.length;
          used.push(v);
        }
        out[i] = map[v];
      }
      seen.set(p.idx, (small = { used, idx: out }));
    }
    parts.push(small);
    nv += small.used.length;
    ni += small.idx.length;
  }
  const pos = new Float32Array(nv * 3),
    nrm = new Float32Array(nv * 3),
    id = new Float32Array(nv),
    idx = new Uint32Array(ni);
  let v0 = 0,
    i0 = 0;
  parts.forEach((s, k) => {
    const p = made.pieces[k];
    s.used.forEach((v, i) => {
      for (let c = 0; c < 3; c++) {
        pos[(v0 + i) * 3 + c] = p.pos[v * 3 + c];
        nrm[(v0 + i) * 3 + c] = p.nrm[v * 3 + c];
      }
      id[v0 + i] = k;
    });
    for (let i = 0; i < s.idx.length; i++) idx[i0 + i] = s.idx[i] + v0;
    v0 += s.used.length;
    i0 += s.idx.length;
  });
  const pieces = made.pieces.map((p) => [p.color, p.gloss, p.stage, p.order, p.pivot, p.c, p.half, p.kind]);
  return { pos, nrm, id, idx, pieces };
}

/**
 * Light that reaches each point from the sky, the paper and the clay around it.
 * Give each worker its own `from` (0, 1, 2 ...) with `step` workers in total, then hand all results to `soften`.
 */
export function shade({ pos, nrm, id, idx, pieces }, paper, { from = 0, step = 1, rays = 22, far = 0.9 } = {}) {
  const nv = id.length,
    light = new Float32Array(nv * 3),
    flag = new Uint8Array(nv),
    cast = tracer(pos, idx),
    dirs = [],
    pap = rgb(paper),
    col = pieces.map((p) => rgb(p[0]));
  for (let i = 0; i < rays; i++) {
    const y = 1 - (2 * (i + 0.5)) / rays,
      a = i * 2.399963,
      r = Math.sqrt(1 - y * y);
    dirs.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  for (let v = from; v < nv; v += step) {
    const nx = nrm[v * 3],
      ny = nrm[v * 3 + 1],
      nz = nrm[v * 3 + 2];
    const ox = pos[v * 3] + nx * 0.006,
      oy = pos[v * 3 + 1] + ny * 0.006,
      oz = pos[v * 3 + 2] + nz * 0.006;
    let r = 0,
      q = 0,
      b = 0,
      w = 0,
      back = 0,
      n = 0;
    for (const [dx, dy, dz] of dirs) {
      const c = dx * nx + dy * ny + dz * nz;
      if (c <= 0.02) continue;
      n++;
      const t = cast(ox, oy, oz, dx, dy, dz, far);
      if (t >= 0) {
        if (cast.behind) {
          back++;
          continue;
        }
        w += c;
        const k = 0.32 + 0.38 * (cast.distance / far),
          hit = col[id[idx[t * 3]]];
        r += c * hit[0] * k;
        q += c * hit[1] * k;
        b += c * hit[2] * k;
      } else {
        w += c;
        if (dy < -0.04 && pos[v * 3 + 1] < 0.9) {
          r += c * pap[0] * 0.5;
          q += c * pap[1] * 0.5;
          b += c * pap[2] * 0.5;
        } else {
          const s = 0.62 + 0.38 * dy;
          r += c * s;
          q += c * s * 0.985;
          b += c * s * 0.965;
        }
      }
    }
    if (w > 0) {
      light[v * 3] = r / w;
      light[v * 3 + 1] = q / w;
      light[v * 3 + 2] = b / w;
    }
    flag[v] = (back > n * 0.72 ? 1 : 0) | (back > n * 0.3 || w === 0 ? 2 : 0); // 1: buried in other clay. 2: its own light can't be trusted
  }
  return { light, flag };
}

/** Join the workers' results, fill in covered spots from their neighbours, and smooth out the ray noise. Returns 4 bytes per point. */
export function soften({ idx }, results) {
  const nv = results[0].flag.length,
    light = new Float32Array(nv * 3),
    flag = new Uint8Array(nv),
    out = new Uint8Array(nv * 4);
  results.forEach((r, k) => {
    for (let v = k; v < nv; v += results.length) {
      flag[v] = r.flag[v];
      for (let c = 0; c < 3; c++) light[v * 3 + c] = r.light[v * 3 + c];
    }
  });
  for (let k = 0; k < 6; k++) {
    const s = new Float32Array(nv * 3),
      n = new Float32Array(nv);
    for (let i = 0; i < idx.length; i += 3)
      for (let e = 0; e < 6; e++) {
        const p = idx[i + (e % 3)],
          q = idx[i + (((e % 3) + (e < 3 ? 1 : 2)) % 3)];
        if (flag[p] & 2 && !(flag[q] & 2)) {
          n[p]++;
          for (let c = 0; c < 3; c++) s[p * 3 + c] += light[q * 3 + c];
        }
      }
    for (let v = 0; v < nv; v++)
      if (n[v]) {
        flag[v] &= 1;
        for (let c = 0; c < 3; c++) light[v * 3 + c] = s[v * 3 + c] / n[v];
      }
  }
  for (let k = 0; k < 2; k++) {
    const s = light.slice(),
      n = new Float32Array(nv).fill(1),
      w = 0.35;
    for (let i = 0; i < idx.length; i += 3)
      for (let e = 0; e < 3; e++) {
        const p = idx[i + e],
          q = idx[i + ((e + 1) % 3)];
        if ((flag[p] ^ flag[q]) & 1) continue;
        for (let c = 0; c < 3; c++) {
          s[p * 3 + c] += light[q * 3 + c] * w;
          s[q * 3 + c] += light[p * 3 + c] * w;
        }
        n[p] += w;
        n[q] += w;
      }
    for (let v = 0; v < nv; v++) for (let c = 0; c < 3; c++) light[v * 3 + c] = s[v * 3 + c] / n[v];
  }
  for (let v = 0; v < nv; v++) for (let c = 0; c < 3; c++) out[v * 4 + c] = Math.sqrt(Math.min(1, light[v * 3 + c])) * 255;
  return out;
}
