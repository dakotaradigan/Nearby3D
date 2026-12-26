// Clay from measured pieces: walls, tops and windows for what `relief.js` cut out of a laser scan.
import { clamp, hyp, lumps, mix, rbox, smax, smooth } from './sdf.js';
import { heightAt } from './relief.js';

const stair = (t) => Math.floor(t) + smooth(0.62, 1, t - Math.floor(t));

/** Give a volume its heights, in clay units, on a fine grid. `metres(x, z)` turns clay units back into metres. */
export function measured(v, { Field, G, S, metres, seats }) {
  const s = v.scan,
    f = (v.f = new Field(v.polys, 0.007, 0.12, 0.01)),
    [a, b, c, d] = f.box,
    q = 0.0095,
    nx = Math.ceil((c - a) / q) + 2,
    nz = Math.ceil((d - b) / q) + 2,
    h = new Float32Array(nx * nz),
    steep = new Float32Array(nx * nz);
  // seats of a stadium climb in rows
  const row = seats ? clamp((s.hi - s.lo) / 7, 0.9, 2.4) : 0;
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      let m = heightAt(s.grid, ...metres(a + i * q, b + j * q));
      if (row) m = s.lo + stair((m - s.lo) / row) * row;
      h[j * nx + i] = G + m * S;
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const at = (p, r) => h[clamp(r, 0, nz - 1) * nx + clamp(p, 0, nx - 1)],
        u = (at(i + 1, j) - at(i - 1, j)) / (2 * q),
        w = (at(i, j + 1) - at(i, j - 1)) / (2 * q);
      steep[j * nx + i] = 1 / hyp(1, u, w);
    }
  const on = (g) => (x, z) => {
    const X = clamp((x - a) / q, 0, nx - 1.001),
      Z = clamp((z - b) / q, 0, nz - 1.001),
      i = X | 0,
      j = Z | 0,
      s = X - i,
      t = Z - j,
      k = j * nx + i;
    return (g[k] * (1 - s) + g[k + 1] * s) * (1 - t) + (g[k + nx] * (1 - s) + g[k + nx + 1] * s) * t;
  };
  v.high = on(h);
  v.lean = on(steep);
  v.lo = G + s.lo * S;
  v.hi = G + s.hi * S;
  v.thick = clamp(0.055 * (s.hi - (s.bed || 0)) * S, 0.026, 0.07);
  v.y0 = s.from ? G + s.from * S : s.floats ? v.lo - v.thick : G - 0.01;
  v.y1 = v.lo;
  v.rise = v.hi - v.lo;
  v.prof = (x, z) => v.high(x, z) - v.lo;
  v.top = (x, z) => (f.at(x, z) < 0 ? v.high(x, z) : -1);
  v.roof = 'scan';
  if (s.core) {
    const core = (v.core = new Field([v.coreRings], 0.007, 0.12, 0.012));
    v.under = (x, z) => {
      const t = core.at(x, z);
      if (t <= 0) return [v.y0 - 1, 1];
      const e = Math.max(0, -f.at(x, z)),
        w = Math.max(t + e, 0.012),
        rise = Math.max(0.02, v.high(x, z) - v.thick - G);
      return [G + (t / w) * rise, 1 / hyp(1, rise / w)];
    };
  }
  // how much of its top is steeper than about 14 degrees
  let all = 0,
    tilted = 0;
  for (let j = 0; j < nz; j += 2)
    for (let i = 0; i < nx; i += 2)
      if (f.at(a + i * q, b + j * q) < -0.012) {
        all++;
        if (steep[j * nx + i] < 0.97) tilted++;
      }
  v.pitched = all ? tilted / all : 0;
}

/** The clay of one measured piece. `coat` says how it looks: { wall, top, seats, over } */
export function sculpt(v, i, coat, { add, mesh, put, shape, trim, st, T, S, G, turn }) {
  const [a, b, c, d] = v.f.box,
    o = 0.05,
    box = [a - o, v.y0 - 0.03, b - o, c + o, v.hi + 0.05, d + o],
    body = (x, y, z) => {
      const p = v.f.at(x, z),
        h = v.high(x, z),
        q = smax(p, (y - h) * v.lean(x, z), 0.02);
      if (v.scan.floats) return smax(q, (h - v.thick - y) * v.lean(x, z), 0.012);
      if (v.core) {
        // the laser saw the ground under the edge, so the wall leans: it stands on the core and reaches out to the edge at the top
        const [low, k] = v.under(x, z);
        return smax(smax(q, (low - y) * k, 0.012), v.y0 - y, 0.004);
      }
      return smax(q, v.y0 - y, 0.004);
    };
  add('wall', mesh((x, y, z) => body(x, y, z) + lumps(x, y, z, i), box, 0.0108), coat.wall, st);
  if (coat.top) {
    const over = coat.over ?? 0;
    add(
      coat.seats ? 'seats' : 'roof',
      mesh(
        (x, y, z) => {
          const k = v.lean(x, z),
            t = (y - v.high(x, z)) * k;
          // no roof on a cliff: there the wall shows
          return smax(smax(v.f.at(x, z) - over + (over ? 0 : 0.012), Math.abs(t - 0.002) - 0.0105, 0.012), (0.36 - k) * 0.08, 0.008) + lumps(x, y, z, i);
        },
        [a - o, v.lo - 0.06, b - o, c + o, v.hi + 0.06, d + o],
        0.0095,
      ),
      coat.top,
      { ...st, stage: 6 },
    );
  }
  for (const b of v.scan.bumps || []) {
    const [x, z] = T(b.at),
      hx = clamp((b.size[0] / 2) * S, 0.014, 0.05),
      hz = clamp((b.size[1] / 2) * S, 0.014, 0.05),
      y1 = Math.max(G + b.top * S, v.high(x, z) + 0.03),
      y0 = v.high(x, z) - 0.03;
    if (v.f.at(x, z) > -0.012) continue;
    add('chimney', put(shape(`bump${hx.toFixed(3)}${hz.toFixed(3)}${(y1 - y0).toFixed(3)}`, (X, Y, Z) => rbox(X, Y, Z, hx, (y1 - y0) / 2, hz, 0.007) + lumps(X, Y, Z) * 0.6, [-hx - 0.02, (y0 - y1) / 2 - 0.02, -hz - 0.02, hx + 0.02, (y1 - y0) / 2 + 0.02, hz + 0.02], 0.007), [x, (y0 + y1) / 2, z], turn), coat.over && v.scan.bumps.length < 5 && v.scan.size < 900 ? '#b5674c' : coat.top || coat.wall, { ...st, stage: 6, order: st.order + 1.4 });
  }
  // a flat roof gets a rim
  if (v.pitched < 0.3 && !coat.over && !coat.seats && -v.f.min > 0.03)
    add(
      'trim',
      mesh(
        (x, y, z) => hyp(v.f.at(x, z) - 0.004, (y - v.high(x, z) - 0.002) * v.lean(x, z)) - 0.0125 + lumps(x, y, z, i) * 0.5,
        [a - o, v.lo - 0.05, b - o, c + o, v.hi + 0.05, d + o],
        0.0085,
      ),
      trim,
      { ...st, stage: 6, order: st.order + 1.2 },
    );
}

/** Posts under a piece that hangs in the air. */
export function props(v, { add, mesh, topAt, trim, st }) {
  if (!v.scan.floats) return;
  const r = v.polys[0][0],
    c = v.mid,
    spots = [];
  // the corners that lie farthest apart
  for (let k = 0; k < 6; k++) {
    const far = r
      .map((p) => ({ p, d: Math.min(hyp(p[0] - c[0], p[1] - c[1]) * (k ? 9 : 1), ...spots.map((q) => hyp(q[0] - p[0], q[1] - p[1]))) }))
      .sort((a, b) => b.d - a.d)[0];
    if (!far || far.d < 0.2) break;
    const l = hyp(far.p[0] - c[0], far.p[1] - c[1]) || 1;
    spots.push(far.p.map((q, i) => q - ((q - c[i]) / l) * 0.035));
  }
  spots.forEach(([x, z], k) => {
    if (hyp(x, z) > 0.93 || v.f.at(x, z) > -0.006) return;
    const y1 = v.high(x, z) - v.thick * 0.6,
      y0 = topAt(x, z, v) - 0.02;
    if (y1 - y0 < 0.06) return;
    add('post', mesh((X, Y, Z) => Math.max(hyp(X - x, Z - z) - 0.0115, y0 - Y, Y - y1) + lumps(X, Y, Z, k) * 0.4, [x - 0.03, y0 - 0.02, z - 0.03, x + 0.03, y1 + 0.02, z + 0.03], 0.0065), trim, { ...st, stage: 5, order: st.order + 0.5 });
  });
}

/** The windows of one measured piece, in rows along its walls. A laser from above does not see them, so they are a guess. @returns how many */
export function dress(v, coat, { G, S, trim, windowAt, topAt, blocked, doors = [] }) {
  if (v.scan.floats || !coat.windows) return 0;
  let panes = 0;
  const ring = v.polys[0][0],
    n = ring.length,
    sg = ring.reduce((s, p, k) => s + p[0] * ring[(k + 1) % n][1] - ring[(k + 1) % n][0] * p[1], 0) > 0 ? 1 : -1,
    // real sizes where the building is small enough: a house window is about 1.1 m wide and 1.5 m high
    gap = clamp(2.8 * S, 0.085, 0.17);
  ring.forEach((a, k) => {
    const b = ring[(k + 1) % n],
      L = hyp(b[0] - a[0], b[1] - a[1]) || 1e-6,
      N = [(sg * (b[1] - a[1])) / L, (-sg * (b[0] - a[0])) / L],
      m = Math.floor((L - 0.02) / gap);
    if (L < 0.07) return;
    for (let k = 0; k < Math.max(1, m); k++) {
      const t = (0.01 + ((k + 0.5) * (L - 0.02)) / Math.max(1, m)) / L,
        x = mix(a[0], b[0], t),
        z = mix(a[1], b[1], t),
        ox = x + N[0] * 0.035,
        oz = z + N[1] * 0.035;
      if (hyp(x, z) > 0.95 || blocked(ox, oz)) continue;
      if (doors.some((d) => hyp(d.x - x, d.z - z) < d.w + gap * 0.42)) continue;
      // a wall that stands on a lower piece starts at the top of that piece
      const base = Math.max(v.core && v.core.at(x - N[0] * 0.02, z - N[1] * 0.02) > 0 ? v.high(x, z) - v.thick : G, topAt(ox, oz, v)),
        H = v.high(x - N[0] * 0.02, z - N[1] * 0.02) - base - 0.035;
      if (H < 0.05) continue;
      const F = clamp(Math.round(H / S / 3.5), 1, Math.max(1, Math.floor(H / 0.085))),
        fh = H / F;
      for (let q = 0; q < F; q++) {
        const h = clamp(Math.min(fh * 0.29, 0.85 * S * 1.3), 0.016, 0.056),
          w = clamp(Math.min(gap * 0.25, h * 0.8), 0.012, 0.036),
          y = base + 0.014 + (q + 0.5) * fh;
        windowAt([x, y, z], N, w, h, false, trim, { stage: 7, lit: 0.14, order: 0.3 + y * 3 + Math.atan2(x, z) * 0.12 });
        panes++;
      }
    }
  });
  return panes;
}
