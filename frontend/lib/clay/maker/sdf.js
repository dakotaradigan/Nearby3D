// Small clay toolkit: distance fields, a surface mesher, and 2D footprint fields.
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v),
  mix = (a, b, t) => a + (b - a) * t,
  hyp = Math.hypot;
export const smooth = (a, b, x) => {
  x = clamp((x - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};
export const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a, b, k) => -smin(-a, -b, k);
export function rng(s) {
  let a = typeof s === 'string' ? [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) : s >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.pick = (l) => l[Math.floor(f() * l.length)];
  f.range = (a, b) => a + (b - a) * f();
  return f;
}
const H = new Float32Array(65536);
{
  const r = rng(77);
  for (let i = 0; i < 65536; i++) H[i] = r() * 2 - 1;
}
const h3 = (x, y, z) => H[((Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177)) >>> 7) & 65535];
export function noise(x, y, z) {
  const X = Math.floor(x),
    Y = Math.floor(y),
    Z = Math.floor(z);
  x -= X;
  y -= Y;
  z -= Z;
  const u = x * x * (3 - 2 * x),
    v = y * y * (3 - 2 * y),
    w = z * z * (3 - 2 * z),
    L = (a, b, t) => a + (b - a) * t;
  return L(
    L(L(h3(X, Y, Z), h3(X + 1, Y, Z), u), L(h3(X, Y + 1, Z), h3(X + 1, Y + 1, Z), u), v),
    L(L(h3(X, Y, Z + 1), h3(X + 1, Y, Z + 1), u), L(h3(X, Y + 1, Z + 1), h3(X + 1, Y + 1, Z + 1), u), v),
    w,
  );
}
// Hand-worked lumpiness: every surface gets a little of this.
export const lumps = (x, y, z, s = 0) => noise(x * 7 + s, y * 7, z * 7 + s) * 0.0045 + noise(x * 17, y * 17 + s, z * 17) * 0.0022;
export const sphere = (x, y, z, r) => hyp(x, y, z) - r;
export function capsule(x, y, z, a, b, r) {
  const bx = b[0] - a[0],
    by = b[1] - a[1],
    bz = b[2] - a[2],
    px = x - a[0],
    py = y - a[1],
    pz = z - a[2],
    t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1), 0, 1);
  return hyp(px - bx * t, py - by * t, pz - bz * t) - r;
}
export function rbox(x, y, z, a, b, c, r) {
  const X = Math.abs(x) - a + r,
    Y = Math.abs(y) - b + r,
    Z = Math.abs(z) - c + r;
  return hyp(Math.max(X, 0), Math.max(Y, 0), Math.max(Z, 0)) + Math.min(Math.max(X, Y, Z), 0) - r;
}
export const extrude = (d, y, hy, r) => {
  const a = d + r,
    b = Math.abs(y) - hy + r;
  return Math.min(Math.max(a, b), 0) + hyp(Math.max(a, 0), Math.max(b, 0)) - r;
};

/** Surface nets over a sparse grid. f must be close to a true distance. */
export function mesh(f, [x0, y0, z0, x1, y1, z1], h, lip = 1.35) {
  const nx = Math.ceil((x1 - x0) / h) + 2,
    ny = Math.ceil((y1 - y0) / h) + 2,
    nz = Math.ceil((z1 - z0) / h) + 2,
    B = 5,
    N = nx * ny * nz;
  if (N > 6e7) throw Error('grid too big ' + [nx, ny, nz]);
  const D = new Float32Array(N).fill(NaN),
    V = new Int32Array(N).fill(-1),
    act = [],
    lim = B * h * 0.5 * 1.74 * lip + h,
    at = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz - 1; k += B)
    for (let j = 0; j < ny - 1; j += B)
      for (let i = 0; i < nx - 1; i += B) {
        if (Math.abs(f(x0 + (i + B / 2) * h, y0 + (j + B / 2) * h, z0 + (k + B / 2) * h)) > lim) continue;
        act.push(i, j, k);
        for (let c = k; c <= Math.min(k + B, nz - 1); c++)
          for (let b = j; b <= Math.min(j + B, ny - 1); b++)
            for (let a = i; a <= Math.min(i + B, nx - 1); a++) {
              const q = at(a, b, c);
              if (D[q] !== D[q]) D[q] = f(x0 + a * h, y0 + b * h, z0 + c * h);
            }
      }
  const pos = [],
    idx = [],
    cells = [],
    E = [
      [0, 1],
      [2, 3],
      [4, 5],
      [6, 7],
      [0, 2],
      [1, 3],
      [4, 6],
      [5, 7],
      [0, 4],
      [1, 5],
      [2, 6],
      [3, 7],
    ],
    v = new Float32Array(8);
  for (let n = 0; n < act.length; n += 3)
    for (let c = act[n + 2]; c < Math.min(act[n + 2] + B, nz - 1); c++)
      for (let b = act[n + 1]; b < Math.min(act[n + 1] + B, ny - 1); b++)
        for (let a = act[n]; a < Math.min(act[n] + B, nx - 1); a++) {
          let m = 0;
          for (let q = 0; q < 8; q++) {
            v[q] = D[at(a + (q & 1), b + ((q >> 1) & 1), c + (q >> 2))];
            if (v[q] < 0) m |= 1 << q;
          }
          if (!m || m === 255) continue;
          let X = 0,
            Y = 0,
            Z = 0,
            t = 0;
          for (const [p, q] of E)
            if (v[p] < 0 !== v[q] < 0) {
              const s = v[p] / (v[p] - v[q]);
              X += mix(p & 1, q & 1, s);
              Y += mix((p >> 1) & 1, (q >> 1) & 1, s);
              Z += mix(p >> 2, q >> 2, s);
              t++;
            }
          V[at(a, b, c)] = pos.length / 3;
          cells.push(a, b, c);
          pos.push(x0 + (a + X / t) * h, y0 + (b + Y / t) * h, z0 + (c + Z / t) * h);
        }
  const quad = (p, q, r, s, flip) => {
    if (p < 0 || q < 0 || r < 0 || s < 0) return;
    flip ? idx.push(p, q, r, p, r, s) : idx.push(p, r, q, p, s, r);
  };
  for (let n = 0; n < cells.length; n += 3) {
    const a = cells[n],
      b = cells[n + 1],
      c = cells[n + 2],
      o = D[at(a, b, c)] < 0;
    if (b && c && D[at(a + 1, b, c)] < 0 !== o) quad(V[at(a, b, c)], V[at(a, b - 1, c)], V[at(a, b - 1, c - 1)], V[at(a, b, c - 1)], o);
    if (a && c && D[at(a, b + 1, c)] < 0 !== o) quad(V[at(a, b, c)], V[at(a, b, c - 1)], V[at(a - 1, b, c - 1)], V[at(a - 1, b, c)], o);
    if (a && b && D[at(a, b, c + 1)] < 0 !== o) quad(V[at(a, b, c)], V[at(a - 1, b, c)], V[at(a - 1, b - 1, c)], V[at(a, b - 1, c)], o);
  }
  const nrm = new Float32Array(pos.length),
    e = h * 0.6;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i],
      y = pos[i + 1],
      z = pos[i + 2],
      a = f(x + e, y, z) - f(x - e, y, z),
      b = f(x, y + e, z) - f(x, y - e, z),
      c = f(x, y, z + e) - f(x, y, z - e),
      l = hyp(a, b, c) || 1;
    nrm[i] = a / l;
    nrm[i + 1] = b / l;
    nrm[i + 2] = c / l;
  }
  return { pos: new Float32Array(pos), nrm, idx: new Uint32Array(idx) };
}

/** Signed distance to a set of rings (even-odd), sampled on a grid and softened so corners look pressed, not cut. */
export class Field {
  constructor(polys, h = 0.008, pad = 0.1, blur = 0.012, only = null) {
    const rings = polys.flat();
    let a = 1e9,
      b = 1e9,
      c = -1e9,
      d = -1e9;
    for (const r of rings)
      for (const [x, z] of r) {
        a = Math.min(a, x);
        b = Math.min(b, z);
        c = Math.max(c, x);
        d = Math.max(d, z);
      }
    Object.assign(this, { x0: a - pad, z0: b - pad, h, box: [a, b, c, d] });
    const nx = (this.nx = Math.ceil((c - a + 2 * pad) / h) + 1),
      nz = (this.nz = Math.ceil((d - b + 2 * pad) / h) + 1);
    const segs = [];
    for (const r of rings)
      r.forEach((p, i) => {
        const q = r[(i + 1) % r.length];
        segs.push(p[0], p[1], q[0], q[1]);
      });
    let ds = segs;
    if (only) ds = only.flatMap(([p, q]) => [...p, ...q]);
    let g = (this.g = new Float32Array(nx * nz));
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const x = this.x0 + i * h,
          z = this.z0 + j * h;
        let m = 1e9,
          ins = false;
        for (let s = 0; s < ds.length; s += 4) {
          const ax = ds[s],
            az = ds[s + 1],
            ex = ds[s + 2] - ax,
            ez = ds[s + 3] - az,
            t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1),
            u = x - ax - ex * t,
            v = z - az - ez * t,
            q = u * u + v * v;
          if (q < m) m = q;
        }
        for (let s = 0; s < segs.length; s += 4) {
          const az = segs[s + 1],
            bz = segs[s + 3];
          if (az > z !== bz > z && x < ((segs[s + 2] - segs[s]) * (z - az)) / (bz - az) + segs[s]) ins = !ins;
        }
        g[j * nx + i] = only ? Math.sqrt(m) : ins ? -Math.sqrt(m) : Math.sqrt(m);
      }
    const w = Math.round(blur / h);
    if (w > 0)
      for (let n = 0; n < 2; n++) {
        for (const [sx, sz] of [
          [1, 0],
          [0, 1],
        ]) {
          const o = new Float32Array(g.length);
          for (let j = 0; j < nz; j++)
            for (let i = 0; i < nx; i++) {
              let s = 0;
              for (let k = -w; k <= w; k++) s += g[clamp(j + k * sz, 0, nz - 1) * nx + clamp(i + k * sx, 0, nx - 1)];
              o[j * nx + i] = s / (2 * w + 1);
            }
          g = o;
        }
      }
    this.g = g;
    let m = 1e9;
    for (const v of g) if (v < m) m = v;
    this.min = m;
  }
  at(x, z) {
    let u = (x - this.x0) / this.h,
      v = (z - this.z0) / this.h,
      o = 0;
    const U = clamp(u, 0, this.nx - 1.001),
      W = clamp(v, 0, this.nz - 1.001);
    if (U !== u || W !== v) o = hyp(u - U, v - W) * this.h;
    const i = U | 0,
      j = W | 0,
      a = U - i,
      b = W - j,
      n = j * this.nx + i,
      g = this.g;
    return (g[n] * (1 - a) + g[n + 1] * a) * (1 - b) + (g[n + this.nx] * (1 - a) + g[n + this.nx + 1] * a) * b + o;
  }
  grad(x, z, e = 0.012) {
    const a = this.at(x + e, z) - this.at(x - e, z),
      b = this.at(x, z + e) - this.at(x, z - e),
      l = hyp(a, b) || 1;
    return [a / l, b / l];
  }
}
export const inside = (rings, x, z) => {
  let s = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i],
        b = r[j];
      if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) s = !s;
    }
  return s;
};
export const segDist = (x, z, a, b) => {
  const ex = b[0] - a[0],
    ez = b[1] - a[1],
    t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1);
  return hyp(x - a[0] - ex * t, z - a[1] - ez * t);
};
export const area = (r) =>
  r.reduce((s, p, i) => {
    const q = r[(i + 1) % r.length];
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0) / 2;

/**
 * Which way a building faces: the wall direction closest to `front`, and how wide the building is that way. On a corner, the longer side wins.
 * @returns {{ dir: [number, number], width: number, depth: number }}
 */
export function facing(ring, front) {
  let x = 0,
    y = 0;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length],
      a = Math.atan2(q[1] - p[1], q[0] - p[0]) * 4, // walls stand at right angles, so count quarter turns
      l = hyp(q[0] - p[0], q[1] - p[1]);
    x += Math.cos(a) * l;
    y += Math.sin(a) * l;
  });
  const wall = Math.atan2(y, x) / 4,
    span = ([ux, uy]) => {
      const at = ring.map((p) => p[0] * ux + p[1] * uy);
      return Math.max(...at) - Math.min(...at);
    };
  let best;
  for (let k = 0; k < 4; k++) {
    const dir = [Math.cos(wall + (k * Math.PI) / 2), Math.sin(wall + (k * Math.PI) / 2)],
      width = span([-dir[1], dir[0]]),
      depth = span(dir),
      score = dir[0] * front[0] + dir[1] * front[1] + (0.25 * width) / (width + depth || 1);
    if (!best || score > best.score) best = { dir, width, depth, score };
  }
  return best;
}
