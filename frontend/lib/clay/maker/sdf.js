// Small clay toolkit: distance fields, a surface mesher, and 2D footprint fields.
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v),
  mix = (a, b, t) => a + (b - a) * t,
  hyp = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z); // Math.hypot guards against numbers that clay never has, and is many times slower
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
    // a random number for each corner of the cell: its place, mixed up
    x0 = Math.imul(X, 374761393),
    x1 = (x0 + 374761393) | 0,
    y0 = Math.imul(Y, 668265263),
    y1 = (y0 + 668265263) | 0,
    z0 = Math.imul(Z, 1274126177),
    z1 = (z0 + 1274126177) | 0,
    a = y0 ^ z0,
    b = y1 ^ z0,
    c = y0 ^ z1,
    d = y1 ^ z1,
    p = H[((x0 ^ a) >>> 7) & 65535],
    q = H[((x0 ^ b) >>> 7) & 65535],
    r = H[((x0 ^ c) >>> 7) & 65535],
    s = H[((x0 ^ d) >>> 7) & 65535],
    pq = p + (H[((x1 ^ a) >>> 7) & 65535] - p) * u,
    rs = r + (H[((x1 ^ c) >>> 7) & 65535] - r) * u,
    near = pq + (q + (H[((x1 ^ b) >>> 7) & 65535] - q) * u - pq) * v,
    far = rs + (s + (H[((x1 ^ d) >>> 7) & 65535] - s) * u - rs) * v;
  return near + (far - near) * w;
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

/**
 * A lump of clay that is shaped when somebody looks at it, so that several workers can share the lumps of one place (see pack.js).
 * It has points `pos`, triangles `idx` and, for each point, the way it faces: `normal(v, out, o)` writes the one of point `v`, and `nrm`
 * has them all. Most points go away when a lump is simplified, so that a normal is worked out only when somebody asks for it.
 */
export class Lump {
  #how;
  #made;
  #pos;
  #have;
  #nrm;
  constructor(f, box, h, lip) {
    this.#how = { f, box, h, lip };
    const [x, y, z] = [0, 1, 2].map((i) => box[i + 3] - box[i]);
    /** About how much work it is. */
    this.size = (x * y + y * z + z * x) / (h * h);
    this.root = this;
  }
  get #clay() {
    const { f, box, h, lip } = this.#how;
    return (this.#made ||= net(f, box, h, lip));
  }
  get idx() {
    return this.#clay.idx;
  }
  get pos() {
    return (this.#pos ||= new Float32Array(this.#clay.at));
  }
  normal(v, out, o) {
    const { at } = this.#clay,
      i = v * 3,
      nrm = (this.#nrm ||= new Float32Array(at.length)),
      have = (this.#have ||= new Uint8Array(at.length / 3));
    if (!have[v]) {
      const { f, h } = this.#how,
        e = h * 0.6,
        x = at[i],
        y = at[i + 1],
        z = at[i + 2],
        a = f(x + e, y, z) - f(x - e, y, z),
        b = f(x, y + e, z) - f(x, y - e, z),
        c = f(x, y, z + e) - f(x, y, z - e),
        l = hyp(a, b, c) || 1;
      nrm[i] = a / l;
      nrm[i + 1] = b / l;
      nrm[i + 2] = c / l;
      have[v] = 1;
    }
    out[o] = nrm[i];
    out[o + 1] = nrm[i + 1];
    out[o + 2] = nrm[i + 2];
  }
  get nrm() {
    return normals(this);
  }
  /** The same lump in another place. `point(p, i)` moves the point that starts at `p[i]`, and `turn(n, i, x, y)` turns its normal, for the point that was at `x` and `y`. */
  moved(point, turn = () => {}) {
    return new Moved(this, point, turn);
  }
}
class Moved {
  #from;
  #point;
  #turn;
  #pos;
  constructor(from, point, turn) {
    this.#from = from;
    this.#point = point;
    this.#turn = turn;
    this.size = from.size;
    this.root = from.root;
  }
  get idx() {
    return this.root.idx;
  }
  get pos() {
    if (!this.#pos) {
      const pos = (this.#pos = this.#from.pos.slice()),
        point = this.#point;
      for (let i = 0; i < pos.length; i += 3) point(pos, i);
    }
    return this.#pos;
  }
  normal(v, out, o) {
    const { pos } = this.#from;
    this.#from.normal(v, out, o);
    this.#turn(out, o, pos[v * 3], pos[v * 3 + 1]);
  }
  get nrm() {
    return normals(this);
  }
  moved(point, turn = () => {}) {
    return new Moved(this, point, turn);
  }
}
const normals = (lump) => {
  const all = new Float32Array(lump.pos.length);
  for (let v = 0; v < all.length / 3; v++) lump.normal(v, all, v * 3);
  return all;
};
/** Clay where `f` is below 0, in cells of size `h`. `f` must be close to a true distance: `lip` is how much faster than a true distance it may change. */
export const mesh = (f, box, h, lip = 1.35) => new Lump(f, box, h, lip);

// Room for the samples of one grid, used again by the next one. A grid is mostly empty, so only the blocks that were used are wiped.
const ROOM = 1 << 22,
  room = (N) => ({
    N,
    dist: new Float32Array(N), // the distance at each sample. Of a cleared sample: at least this far, with the right sign
    seen: new Uint8Array(N), // 0: not looked at. MEASURED, or CLEARED by a sample next to it
    point: new Int32Array(N), // the point in each cell, counted from 1
  }),
  MEASURED = 1,
  CLEARED = 2,
  SLACK = 1; // how much farther than needed a sample must be to clear the next one, in cells
let grid = room(0),
  list = { at: new Float64Array(3 << 12), cells: new Int32Array(3 << 12) };
const longer = (old) => {
  const next = new old.constructor(old.length * 2);
  next.set(old);
  return next;
};
/** For each set of corners that lie inside, 25 numbers: how many edges of the cell the surface cuts, and the two corners of each. */
const CUTS = new Uint8Array(256 * 25);
for (let m = 0; m < 256; m++)
  for (const [p, q] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]])
    if (((m >> p) & 1) !== ((m >> q) & 1)) CUTS.set([p, q], m * 25 + 1 + 2 * CUTS[m * 25]++);

/** Surface nets over a sparse grid. A sample far from the surface clears the samples around it, so most of the grid is never measured. */
function net(f, [x0, y0, z0, x1, y1, z1], h, lip) {
  const nx = Math.ceil((x1 - x0) / h) + 2,
    ny = Math.ceil((y1 - y0) / h) + 2,
    nz = Math.ceil((z1 - z0) / h) + 2,
    nxy = nx * ny,
    N = nxy * nz;
  if (N > 6e7) throw Error('grid too big ' + [nx, ny, nz]);
  if (grid.N < N) grid = room(N);
  const { dist, seen, point } = grid,
    blocks = [],
    B = 5,
    lim = B * h * 0.5 * 1.74 * lip + h;
  for (let k = 0; k < nz - 1; k += B)
    for (let j = 0; j < ny - 1; j += B)
      for (let i = 0; i < nx - 1; i += B)
        if (!(Math.abs(f(x0 + (i + B / 2) * h, y0 + (j + B / 2) * h, z0 + (k + B / 2) * h)) > lim))
          blocks.push([i, j, k, Math.min(i + B, nx - 1), Math.min(j + B, ny - 1), Math.min(k + B, nz - 1)]);
  /** Look at every sample of the blocks. @returns false when the distance changes faster than `lip` allows: then no sample may clear another */
  function look(trust) {
    const step = lip * h,
      enough = step + SLACK * h;
    for (const [i, j, k, I, J, K] of blocks)
      for (let c = k; c <= K; c++)
        for (let b = j; b <= J; b++) {
          const y = y0 + b * h,
            z = z0 + c * h;
          for (let a = i, q = a + nx * b + nxy * c; a <= I; a++, q++) {
            const was = seen[q];
            if (was && (trust || was === MEASURED)) continue;
            if (!trust) {
              dist[q] = f(x0 + a * h, y, z);
              seen[q] = MEASURED;
              continue;
            }
            // of the neighbours, the one farthest from the surface says how far this sample is at least
            const l = a ? seen[q - 1] : 0,
              u = b ? seen[q - nx] : 0,
              w = c ? seen[q - nxy] : 0,
              dl = l ? dist[q - 1] : 0,
              du = u ? dist[q - nx] : 0,
              dw = w ? dist[q - nxy] : 0;
            if (dl > enough || du > enough || dw > enough) {
              dist[q] = Math.max(dl, du, dw) - step;
              seen[q] = CLEARED;
            } else if (dl < -enough || du < -enough || dw < -enough) {
              dist[q] = Math.min(dl, du, dw) + step;
              seen[q] = CLEARED;
            } else {
              const d = (dist[q] = f(x0 + a * h, y, z));
              seen[q] = MEASURED;
              if ((l === MEASURED && Math.abs(d - dl) > step) || (u === MEASURED && Math.abs(d - du) > step) || (w === MEASURED && Math.abs(d - dw) > step)) return false;
            }
          }
        }
    return true;
  }
  if (!look(true)) look(false);

  // a point in each cell that the surface goes through
  const corner = [0, 1, nx, nx + 1, nxy, nxy + 1, nxy + nx, nxy + nx + 1];
  let { at, cells } = list,
    points = 0;
  for (const [i, j, k, I, J, K] of blocks)
    for (let c = k; c < K; c++)
      for (let b = j; b < J; b++) {
        let q = i + nx * b + nxy * c;
        // which corners lie inside the clay. With each step, the four on the right become the four on the left
        let m = (dist[q] < 0 ? 2 : 0) | (dist[q + nx] < 0 ? 8 : 0) | (dist[q + nxy] < 0 ? 32 : 0) | (dist[q + nxy + nx] < 0 ? 128 : 0);
        for (let a = i; a < I; a++, q++) {
          m =
            ((m >> 1) & 0x55) |
            (dist[q + 1] < 0 ? 2 : 0) |
            (dist[q + 1 + nx] < 0 ? 8 : 0) |
            (dist[q + 1 + nxy] < 0 ? 32 : 0) |
            (dist[q + 1 + nxy + nx] < 0 ? 128 : 0);
          if (m === 0 || m === 255) continue;
          const cuts = CUTS[m * 25];
          let X = 0,
            Y = 0,
            Z = 0;
          for (let e = m * 25 + 1, end = e + cuts * 2; e < end; e += 2) {
            const u = CUTS[e],
              w = CUTS[e + 1],
              p = q + corner[u],
              r = q + corner[w],
              px = u & 1,
              py = (u >> 1) & 1,
              pz = u >> 2;
            if (seen[p] === CLEARED) measure(p, a + px, b + py, c + pz);
            if (seen[r] === CLEARED) measure(r, a + (w & 1), b + ((w >> 1) & 1), c + (w >> 2));
            const s = dist[p] / (dist[p] - dist[r]);
            X += px + ((w & 1) - px) * s;
            Y += py + (((w >> 1) & 1) - py) * s;
            Z += pz + ((w >> 2) - pz) * s;
          }
          const o = points * 3;
          if (o + 3 > at.length) list = { at: (at = longer(at)), cells: (cells = longer(cells)) };
          cells[o] = a;
          cells[o + 1] = b;
          cells[o + 2] = c;
          at[o] = x0 + (a + X / cuts) * h;
          at[o + 1] = y0 + (b + Y / cuts) * h;
          at[o + 2] = z0 + (c + Z / cuts) * h;
          point[q] = ++points;
        }
      }
  function measure(q, a, b, c) {
    dist[q] = f(x0 + a * h, y0 + b * h, z0 + c * h);
    seen[q] = MEASURED;
  }

  // four cells around an edge that goes through the surface make two triangles
  const idx = new Uint32Array(points * 18);
  let n = 0;
  const quad = (p, q, r, s, flip) => {
    if (!p || !q || !r || !s) return;
    idx[n] = idx[n + 3] = p - 1;
    idx[n + 1] = (flip ? q : r) - 1;
    idx[n + 2] = (flip ? r : q) - 1;
    idx[n + 4] = (flip ? r : s) - 1;
    idx[n + 5] = (flip ? s : r) - 1;
    n += 6;
  };
  for (let g = 0; g < points * 3; g += 3) {
    const a = cells[g],
      b = cells[g + 1],
      c = cells[g + 2],
      q = a + nx * b + nxy * c,
      o = dist[q] < 0;
    if (b && c && dist[q + 1] < 0 !== o) quad(point[q], point[q - nx], point[q - nx - nxy], point[q - nxy], o);
    if (a && c && dist[q + nx] < 0 !== o) quad(point[q], point[q - nxy], point[q - nxy - 1], point[q - 1], o);
    if (a && b && dist[q + nxy] < 0 !== o) quad(point[q], point[q - 1], point[q - 1 - nx], point[q - nx], o);
  }

  if (N > ROOM) grid = room(0);
  else {
    for (const [i, j, k, I, J, K] of blocks)
      for (let c = k; c <= K; c++) for (let b = j, q = i + nx * (j + ny * c); b <= J; b++, q += nx) for (let r = q; r <= q + I - i; r++) seen[r] = 0;
    for (let g = 0; g < points * 3; g += 3) point[cells[g] + nx * cells[g + 1] + nxy * cells[g + 2]] = 0;
  }
  return { at: at.slice(0, points * 3), idx: idx.slice(0, n) }; // the points in full precision, for their normals
}

/** Signed distance to a set of rings (even-odd), sampled on a grid and softened so corners look pressed, not cut. */
export class Field {
  #g = null;
  #min = null;
  #how;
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
    this.#how = { segs, ds, blur, signed: !only };
  }
  /** The samples. A field that nobody asks costs nothing: a helper shapes only a part of the clay. */
  get g() {
    return this.#g || this.#sample();
  }
  /** The lowest sample: how deep inside the outline a point can lie. */
  get min() {
    if (this.#min === null) {
      this.#min = 1e9;
      for (const v of this.g) if (v < this.#min) this.#min = v;
    }
    return this.#min;
  }
  set min(m) {
    this.#min = m;
  }
  #sample() {
    const { nx, nz, h } = this,
      { segs, ds, blur, signed } = this.#how;
    let g = new Float32Array(nx * nz);
    /** The square of the distance to edge `s`. */
    const far = (s, x, z) => {
      const dx = x - ds[s],
        dz = z - ds[s + 1],
        ex = ds[s + 2] - ds[s],
        ez = ds[s + 3] - ds[s + 1],
        t = clamp((dx * ex + dz * ez) / (ex * ex + ez * ez || 1), 0, 1),
        u = dx - ex * t,
        v = dz - ez * t;
      return u * u + v * v;
    };
    const T = 12, // samples along the side of a tile
      reach = T * h * 1.415, // from the middle of a tile to a corner and back
      near = new Int32Array(ds.length / 4), // the edges that can be the nearest one somewhere in the tile
      way = new Float64Array(ds.length / 4);
    for (let J = 0; J < nz; J += T)
      for (let I = 0; I < nx; I += T) {
        let least = 1e9,
          n = 0;
        for (let s = 0; s < way.length; s++) {
          way[s] = Math.sqrt(far(s * 4, this.x0 + (I + T / 2) * h, this.z0 + (J + T / 2) * h));
          if (way[s] < least) least = way[s];
        }
        for (let s = 0; s < way.length; s++) if (way[s] <= least + reach) near[n++] = s * 4;
        for (let j = J; j < Math.min(J + T, nz); j++)
          for (let i = I; i < Math.min(I + T, nx); i++) {
            const x = this.x0 + i * h,
              z = this.z0 + j * h;
            let m = 1e9;
            for (let s = 0; s < n; s++) {
              const q = far(near[s], x, z);
              if (q < m) m = q;
            }
            g[j * nx + i] = Math.sqrt(m);
          }
      }
    if (signed) {
      const cross = new Float64Array(segs.length / 4);
      for (let j = 0; j < nz; j++) {
        // where the row crosses the outline. A sample with an odd number of crossings to its right is inside
        const z = this.z0 + j * h;
        let n = 0;
        for (let s = 0; s < segs.length; s += 4) {
          const az = segs[s + 1],
            bz = segs[s + 3];
          if (az > z !== bz > z) cross[n++] = ((segs[s + 2] - segs[s]) * (z - az)) / (bz - az) + segs[s];
        }
        if (n)
          for (let i = 0; i < nx; i++) {
            const x = this.x0 + i * h;
            let ins = false;
            for (let s = 0; s < n; s++) if (x < cross[s]) ins = !ins;
            if (ins) g[j * nx + i] = -g[j * nx + i];
          }
      }
    }
    const w = Math.round(blur / h);
    if (w > 0)
      for (let n = 0; n < 2; n++)
        for (const [along, lines, step, next] of [
          [nx, nz, 1, nx],
          [nz, nx, nx, 1],
        ]) {
          const o = new Float32Array(g.length);
          for (let j = 0; j < lines; j++)
            for (let i = 0, q = j * next; i < along; i++, q += step) {
              let s = 0;
              if (i >= w && i < along - w) for (let k = -w; k <= w; k++) s += g[q + k * step];
              else for (let k = -w; k <= w; k++) s += g[q + (clamp(i + k, 0, along - 1) - i) * step];
              o[q] = s / (2 * w + 1);
            }
          g = o;
        }
    return (this.#g = g);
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
      g = this.#g || this.#sample();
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
