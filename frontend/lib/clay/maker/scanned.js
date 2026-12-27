// Clay from measured pieces: walls, tops and windows for what `relief.js` cut out of a laser scan.
import { area, clamp, Field, hyp, lumps, mix, rbox, smax, smooth } from './sdf.js';
import { topOf } from './relief.js';
import { pressed } from './mold.js';

const stair = (t) => Math.floor(t) + smooth(0.62, 1, t - Math.floor(t)),
  // how far a roof and its trim reach past the walls of their piece, with room to spare
  EAVES = 0.09,
  // half the width of the wall that stands where the roof of a piece steps up
  STEP = 0.007;

/** A piece whose widest part is less than twice this wide, in clay units, has no room for a roof of its own: two cells of the mesh. */
export const NARROW = 0.018;

/**
 * Give a volume its heights, in clay units, on a fine grid. `metres(x, z)` turns clay units back into metres, and R is the radius of the
 * slab in metres.
 * `lift` stands every piece on walls that are taller by that much: the roofs keep their shape and only move up.
 * Where the roof steps up inside a piece, `v.high` climbs a steep wall, and `v.roofs(x, z)` tells about the two roofs at that step.
 */
export function measured(v, { Field, G, S, R, lift = 0, metres, seats }) {
  const s = v.scan,
    f = (v.f = new Field(v.polys, 0.007, 0.12, 0.01)),
    // the grid of heights reaches past the outline: the eaves hang over the walls there
    [a, b, c, d] = [f.box[0] - EAVES, f.box[1] - EAVES, f.box[2] + EAVES, f.box[3] + EAVES],
    q = 0.0095,
    nx = Math.ceil((c - a) / q) + 2,
    nz = Math.ceil((d - b) / q) + 2,
    h = new Float32Array(nx * nz),
    stepped = new Uint8Array(nx * nz),
    steep = new Float32Array(nx * nz),
    top = topOf(s, true);
  // seats of a stadium climb in rows
  const row = seats ? clamp((s.hi - s.lo) / 7, 0.9, 2.4) : 0;
  const brims = top.fall && !row ? eaves(v, f, top, metres, R) : null;
  // The two roofs at a step inside the piece: [the higher one, the lower one, how far the step is, ..., how tall the wall at that step is
  // where it is tallest]. The third is above zero at the side of the higher roof. A wall that is nowhere taller than a roof is thick is
  // no wall: there the roof bends, and both roofs are that one bent roof
  const roofs = (x, z) => {
    // Outside the walls, the roof is the one that lies behind the nearest wall, carried on. So an eave runs along its wall in one line,
    // also beside a corner where a higher or a lower roof begins
    const out = f.at(x, z),
      n = out > 0 ? f.grad(x, z) : null;
    // An eave is a level line. A face ends where it has come down to the height of its eave: from there on it runs level, as far as
    // a wall stands out under it. The roof finder cuts the faces with those heights: at a hip, the face beside a face that runs level
    // goes on under it, and no cliff stands between the two
    const [mx, my] = metres(x, z),
      [fx, fy] = n ? metres(x - n[0] * (out + 0.006), z - n[1] * (out + 0.006)) : [mx, my];
    let [m, other, far, face, tall = 0, own = m] = top(mx, my, fx, fy, brims ? (k) => (brims[k] ? brims[k].level(x, z) : -Infinity) : null);
    if (row) m = s.lo + stair((m - s.lo) / row) * row;
    // [how far past the level line of its eave this spot is, how much the nearest wall faces down the roof]
    let gap = -1,
      along = 0;
    const brim = brims && brims[face];
    if (brim) {
      gap = (brim.level(x, z) - own) / brim.steep;
      along = n ? n[0] * brim.down[0] + n[1] * brim.down[1] : 1;
    }
    if (row || !(Math.abs(other - m) > 0)) return [G + lift + m * S, G + lift + m * S, 0.2, gap, along, 0];
    const up = G + lift + Math.max(m, other) * S,
      down = G + lift + Math.min(m, other) * S,
      // heights are in clay units by S, and distances along the ground by the radius of the slab
      side = (m < other ? -1 : 1) * Math.min(far / R, 0.2),
      // A wall is as tall as its tallest stretch, all along. Where the lower roof climbs to the eave of the higher one, the wall comes
      // down to nothing, and the eave above it stays one straight line to its end
      wall = smooth(0.02, 0.04, tall * S),
      bent = mix(down, up, smooth(-0.012, 0.012, side));
    return [mix(bent, up, wall), mix(bent, down, wall), side, gap, along, tall * S];
  };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i,
        [up, down, side] = roofs(a + i * q, b + j * q);
      h[k] = mix(down, up, smooth(-STEP, STEP, side));
      if (up > down) for (const e of [k, k - 1, k - nx, k - nx - 1]) if (e >= 0) stepped[e] = 1;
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
  // Far from a step, the height on the grid will do. Close to one, each roof is asked for by itself: two roofs have no height between
  // them, and the wall between them is too narrow for the grid
  const level = on(h),
    close = (x, z) => stepped[(clamp((z - b) / q, 0, nz - 1.001) | 0) * nx + (clamp((x - a) / q, 0, nx - 1.001) | 0)];
  v.high = (x, z) => {
    if (!close(x, z)) return level(x, z);
    const [up, down, side] = roofs(x, z);
    return mix(down, up, smooth(-STEP, STEP, side));
  };
  v.roofs = (x, z) => {
    if (close(x, z)) return roofs(x, z);
    const y = level(x, z);
    return [y, y, 0.2];
  };
  v.lean = on(steep);
  // [how far a spot lies past the level line of its eave, in clay units, how much the nearest wall faces down the roof there]
  if (brims) v.eave = (x, z) => roofs(x, z).slice(3);
  v.lo = G + lift + s.lo * S;
  v.hi = G + lift + s.hi * S;
  v.lift = lift;
  v.thick = clamp(0.055 * (s.hi - (s.bed || 0)) * S, 0.026, 0.07);
  v.y0 = s.floats ? v.lo - v.thick : G - 0.01;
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
  // how much of its top is steeper than about 10 degrees
  let all = 0,
    tilted = 0;
  for (let j = 0; j < nz; j += 2)
    for (let i = 0; i < nx; i += 2)
      if (f.at(a + i * q, b + j * q) < -0.012) {
        all++;
        if (steep[j * nx + i] < 0.985) tilted++;
      }
  v.pitched = all ? tilted / all : 0;
}

/**
 * The level lines of the eaves of a piece with flat faces. A wall is seldom one straight line: it has a bay, a step, a corner cut off.
 * A face that ended at its wall would end higher or lower at each of them, and its eave would be a wave. A real roof ends in a level
 * line, and the walls stand under it where they will. So each face gets the height at which most of its wall meets it. A long stretch
 * of wall at another height keeps that height: there the roof does go on down, over a porch.
 * @returns for each face with an eave { level(x, z): that height in metres at a spot, steep: metres of height per clay unit along the
 *   ground, down: the direction in which the face falls }
 */
function eaves(v, f, top, metres, R) {
  const o = metres(0, 0),
    [ex, ez] = [metres(1, 0), metres(0, 1)].map((p) => [p[0] - o[0], p[1] - o[1]]),
    found = new Map(),
    of = (k) => {
      if (!found.has(k)) {
        const [hx, hy] = top.fall(k),
          g = [hx * ex[0] + hy * ex[1], hx * ez[0] + hy * ez[1]],
          steep = hyp(g[0], g[1]);
        // a roof that falls less than 4 degrees has no eave line: its edge is its wall
        found.set(k, steep / R > 0.07 ? { steep, down: [-g[0] / steep, -g[1] / steep], runs: [], spots: [] } : null);
      }
      return found.get(k);
    };
  for (const rings of v.polys)
    for (const r of rings)
      r.forEach((p, i) => {
        const q = r[(i + 1) % r.length],
          L = hyp(q[0] - p[0], q[1] - p[1]);
        if (L < 1e-5) return;
        let n = [(q[1] - p[1]) / L, (p[0] - q[0]) / L];
        if (f.at((p[0] + q[0]) / 2 + n[0] * 0.004, (p[1] + q[1]) / 2 + n[1] * 0.004) < 0) n = [-n[0], -n[1]];
        const count = Math.max(1, Math.round(L / 0.008));
        for (let s = 0; s < count; s++) {
          const t = (s + 0.5) / count,
            [x, z] = [mix(p[0], q[0], t), mix(p[1], q[1], t)],
            [m, , , k] = top(...metres(x, z), ...metres(x - n[0] * 0.006, z - n[1] * 0.006)),
            it = k >= 0 && m === m ? of(k) : null;
          if (it && n[0] * it.down[0] + n[1] * it.down[1] > 0.8) it.spots.push([x * -it.down[1] + z * it.down[0], m, L / count]);
        }
      });
  // stretches of wall at one height, along the eave
  const main = [];
  for (const it of found.values()) {
    if (!it) continue;
    it.spots.sort((p, q) => p[0] - q[0]);
    for (const [t, m, w] of it.spots) {
      const run = it.runs[it.runs.length - 1];
      if (run && Math.abs(m - run.sum / run.w) < 0.3) (run.sum += m * w), (run.w += w), (run.to = t);
      else it.runs.push({ from: t, to: t, sum: m * w, w });
    }
    const all = it.runs.reduce((s, r) => s + r.w, 0),
      long = Math.max(4 / R, 0.3 * all),
      most = Math.max(...it.runs.map((r) => r.w));
    for (const r of it.runs) {
      r.level = r.sum / r.w;
      r.main = r.w >= Math.min(long, most);
      if (r.main) main.push(r);
    }
  }
  // the eaves of one building mostly lie at one height
  main.sort((p, q) => p.level - q.level);
  for (let i = 0; i < main.length; ) {
    let j = i,
      [sum, w] = [0, 0];
    while (j < main.length && main[j].level < main[i].level + 0.35) (sum += main[j].level * main[j].w), (w += main[j].w), j++;
    for (let k = i; k < j; k++) main[k].level = sum / w;
    i = j;
  }
  const out = [];
  for (const [k, it] of found) {
    if (!it || it.runs.reduce((s, r) => s + r.w, 0) < 0.03) continue;
    // a short stretch takes the height of the long one beside it
    const runs = it.runs.filter((r) => r.main),
      [cx, cz] = [-it.down[1], it.down[0]];
    out[k] = {
      steep: it.steep,
      down: it.down,
      level: (x, z) => {
        const t = x * cx + z * cz;
        let best = runs[0];
        for (const r of runs) if (Math.max(r.from - t, t - r.to) < Math.max(best.from - t, t - best.to)) best = r;
        return best.level;
      },
    };
  }
  return out;
}

/**
 * The edge of a roof. Over a wall with a small step or a dent in it, a roof runs straight on from corner to corner, as one slab of clay
 * does. So the eave is one line, and not a wave that follows every step of the wall.
 * @param deep how deep a dent may be, in clay units
 * @param free (x, z) => true where no other piece of the building stands
 */
export function roofline(ring, deep, free) {
  let r = ring.slice();
  const sign = area(r) > 0 ? 1 : -1;
  for (let pass = 0; pass < 60 && r.length > 4; pass++) {
    const n = r.length;
    let best = null;
    for (let i = 0; i < n; i++)
      for (let s = 2; s <= Math.min(7, n - 3); s++) {
        const A = r[i],
          B = r[(i + s) % n],
          L = hyp(B[0] - A[0], B[1] - A[1]);
        if (L > 4.5 * deep || L < 1e-6 || (best && L <= best.L)) continue;
        let most = 0,
          cx = A[0] + B[0],
          cz = A[1] + B[1],
          k = 1;
        for (; k < s; k++) {
          const P = r[(i + k) % n],
            d = (sign * ((B[0] - A[0]) * (P[1] - A[1]) - (B[1] - A[1]) * (P[0] - A[0]))) / L;
          if (d < -1e-4 || d > deep) break;
          most = Math.max(most, d);
          cx += P[0];
          cz += P[1];
        }
        if (k < s || most < 0.004 || !free(cx / (s + 1), cz / (s + 1))) continue;
        best = { i, s, L };
      }
    if (!best) break;
    const gone = new Set(Array.from({ length: best.s - 1 }, (_, k) => (best.i + 1 + k) % n));
    r = r.filter((_, k) => !gone.has(k));
  }
  return r;
}

/**
 * The edge of a roof with level eaves. A wall is seldom one straight line under its eave: it stands back by a metre here and there, and
 * the eave runs on straight over it. So a wall that stands back from the level line of its eave, by `further` at most, is moved out to
 * that line. A wall that stands back by more stays where it is: there the roof is cut back with its wall, and its eave lies higher.
 * The moved walls meet in new corners, so the edge of the roof is straight lines and nothing else.
 * @param eave (x, z) => [how far a spot lies past the level line of its eave, how much the nearest wall faces down the roof there]
 * @param hole true for the ring of a yard inside the walls
 */
export function eaveline(ring, eave, further, hole = false) {
  const n = ring.length,
    sign = (area(ring) > 0 ? 1 : -1) * (hole ? -1 : 1);
  let lines = ring
    .map((a, i) => {
      const b = ring[(i + 1) % n],
        L = hyp(b[0] - a[0], b[1] - a[1]);
      if (L < 1e-5) return null;
      const N = [(sign * (b[1] - a[1])) / L, (sign * (a[0] - b[0])) / L];
      // how far the level line lies outside this wall at its two ends: one straight line through what nine spots along it tell
      let [m, st, stt, sd, std] = [0, 0, 0, 0, 0];
      for (let k = 0; k < 9; k++) {
        const t = (k + 0.5) / 9,
          [gap, along] = eave(mix(a[0], b[0], t) + N[0] * 0.003, mix(a[1], b[1], t) + N[1] * 0.003);
        if (!(along > 0.9) || !(gap === gap)) continue;
        (m += 1), (st += t), (stt += t * t), (sd -= gap), (std -= gap * t);
      }
      let d = [0, 0];
      if (m >= 6) {
        const den = m * stt - st * st,
          slope = (m * std - st * sd) / den,
          first = (sd - slope * st) / m;
        d = [first, first + slope];
        d = Math.max(...d) > further + 0.004 || Math.max(...d) < 0.002 ? [0, 0] : d.map((t) => clamp(t, 0, further));
      }
      const [p, q] = [
          [a[0] + N[0] * d[0], a[1] + N[1] * d[0]],
          [b[0] + N[0] * d[1], b[1] + N[1] * d[1]],
        ],
        l = hyp(q[0] - p[0], q[1] - p[1]);
      return { a: p, b: q, way: [(q[0] - p[0]) / l, (q[1] - p[1]) / l] };
    })
    .filter(Boolean);
  for (let pass = 0; pass < 4 && lines.length > 2; pass++) {
    const m = lines.length,
      from = new Array(m),
      to = new Array(m);
    lines.forEach((q, i) => {
      const j = (i + m - 1) % m,
        p = lines[j],
        cross = p.way[0] * q.way[1] - p.way[1] * q.way[0];
      // two walls in nearly one line have no corner: a short step joins them
      if (Math.abs(cross) < 0.35) [to[j], from[i]] = [p.b, q.a];
      else {
        const s = ((q.a[0] - p.a[0]) * q.way[1] - (q.a[1] - p.a[1]) * q.way[0]) / cross;
        to[j] = from[i] = [p.a[0] + p.way[0] * s, p.a[1] + p.way[1] * s];
      }
    });
    // a short wall between two walls that moved can end up behind them: it is gone, and the two meet
    const kept = lines.filter((q, i) => (to[i][0] - from[i][0]) * q.way[0] + (to[i][1] - from[i][1]) * q.way[1] > -1e-4);
    if (kept.length === m) {
      const out = lines.flatMap((q, i) => [from[i], to[i]]);
      return out.filter((p, i) => hyp(p[0] - out[(i + 1) % out.length][0], p[1] - out[(i + 1) % out.length][1]) > 1e-5);
    }
    lines = kept;
  }
  return ring;
}

/**
 * The profile of rows of shingles, for a position `t` counted in rows from the lowest one: it rises evenly from -0.5 at the lower end of
 * a row to +0.5 at 0.62 of the row, and falls back to -0.5 at the upper end, where the next row begins. Add it to a distance: the clay
 * is thickest where the value is lowest, at the lower end of a row.
 */
const shingle = (t) => {
  const u = ((t % 1) + 1) % 1;
  return u < 0.62 ? u / 0.62 - 0.5 : 0.5 - (u - 0.62) / 0.38;
};

/**
 * The clay of one measured piece. `coat` says how it looks: { wall, top, seats, over, rows, rim, lid, under }.
 * With `over`, the top is a roof like the roofs of mapped buildings: a thick slab in rows of shingles that hangs over the walls by that
 * much, with a line of trim under its edge. Without it, the top is flat clay with a rim, and `top` lays a thin sheet in that color on it.
 * `rows` presses lines into the walls, as `pressed` in mold.js does: 'brick', 'siding' or 'shingle'.
 * `lid` is a narrow piece that stands on the roofs around it: it is all in one color, and `under` is the color of the walls below those roofs.
 * `beside(x, z)` tells how high the other pieces stand at a spot, and `near(x, z)` tells [how far the nearest other piece is, below
 * zero inside it, how high that piece stands there]: the trim of a roof runs only where its edge is in the open.
 */
export function sculpt(v, i, coat, { add, mesh, put, shape, trim, st, T, S, G, R, turn, beside = () => G, near = () => [1, G] }) {
  const [a, b, c, d] = v.f.box,
    o = EAVES,
    roofed = !!coat.top && !coat.seats && coat.over > 0,
    // a narrow piece gets a thinner roof, or the roof would be all that shows of it
    half = clamp(-v.f.min * 0.3, 0.008, 0.017),
    press = v.scan.floats || coat.seats ? () => 0 : pressed(coat.rows),
    // Where the roof steps up inside the piece, the higher roof hangs over the wall between the two just as it hangs over an outer
    // wall, so the eave of a roof is one line all the way around. A low step has no wall and no eave.
    // How far the roof hangs over a wall that is `tall` where it is tallest
    lip = (tall) => smooth(0.02, 0.045, tall) * (coat.over || 0),
    edge = Math.min(0.012, half * 0.7),
    body = (x, y, z) => {
      const p = v.f.at(x, z),
        // the walls end inside the slab of the roof
        h = v.high(x, z) - (roofed ? half - 0.005 : 0),
        q = smax(p, (y - h) * v.lean(x, z), roofed ? 0.012 : coat.lid ? 0.009 : 0.02);
      if (v.scan.floats) return smax(q, (h - v.thick - y) * v.lean(x, z), 0.012);
      if (v.core) {
        // the laser saw the ground under the edge, so the wall leans: it stands on the core and reaches out to the edge at the top
        const [low, k] = v.under(x, z);
        return smax(smax(q, (low - y) * k, 0.012), v.y0 - y, 0.004);
      }
      return smax(q, v.y0 - y, 0.004);
    },
    // an eave slopes on down past the wall, so the box of a roof starts below the lowest wall
    around = (y0, y1) => [a - o, y0, b - o, c + o, y1, d + o],
    // a narrow piece is molded with a finer tool, so that its edges stay sharp
    fine = clamp(-v.f.min / 3.2, 0.0068, 0.0108);
  // where the top steps down inside a piece, the height is no good measure of how far away the clay is. So the mesher looks wider
  if (coat.lid) {
    // A raised strip of roof: it is roof where it stands above the roofs beside it. Where it comes out at the side of the building, it is wall below them
    // At its end, where no roof lies beside it, it is wall up to the lowest of those roofs
    const ring = v.polys[0][0],
      eaves = ring
        .map((p, k) => {
          const q = ring[(k + 1) % ring.length],
            m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2],
            g = v.f.grad(...m);
          return beside(m[0] + g[0] * 0.012, m[1] + g[1] * 0.012);
        })
        .filter((h) => h > G + 0.01),
      base = eaves.length ? Math.min(...eaves) : G,
      level = (x, z) => Math.max(beside(x, z), base) - 0.006;
    add('wall', mesh((x, y, z) => smax(body(x, y, z), level(x, z) - y, 0.004) + lumps(x, y, z, i), around(v.y0 - 0.03, v.hi + 0.05), fine, 2.6), coat.wall, st);
    add('wall', mesh((x, y, z) => smax(body(x, y, z), y - level(x, z), 0.004) + pressed(coat.rows)(y) + lumps(x, y, z, i), around(v.y0 - 0.03, v.hi + 0.05), fine, 2.6), coat.under || coat.wall, st);
  } else add('wall', mesh((x, y, z) => body(x, y, z) + press(y) + lumps(x, y, z, i), around(v.y0 - 0.03, v.hi + 0.05), fine, 2.6), coat.wall, st);
  if (roofed) {
    const over = coat.over,
      // rows of shingles are for a house: on the wide roof of a hall they are out of scale
      rows = v.scan.size < 900,
      // the size of a cell of the mesh of the roof
      cell = Math.min(0.0095, fine),
      low = v.lo - 0.12 - over * 1.4,
      // the roof covers small steps and dents of the walls
      ring = roofline(v.polys[0][0], Math.min(0.5 * -v.f.min, 5.5 / R), (x, z) => v.f.at(x, z) > 0 && beside(x, z) <= G),
      // where a wall stands back from the level line of its eave, the roof goes on to that line, by two metres at most
      rings = [[ring, ...v.polys[0].slice(1)], ...v.polys.slice(1)].map((p) => (v.eave ? p.map((r, k) => eaveline(r, v.eave, Math.min(0.05, 2 / R), k > 0)) : p)),
      e = v.eave || ring.length < v.polys[0][0].length ? new Field(rings, 0.007, 0.12, 0.01) : v.f,
      // how far a spot lies outside the edge of the roof: it hangs over its walls by `over`
      rim = (x, z) => e.at(x, z) - over;
    // the same slab as on a mapped building: it lies on the walls, and its rows of shingles run level
    add(
      'roof',
      mesh(
        (x, y, z) => {
          const k = Math.max(0.5, v.lean(x, z)),
            // Rows of shingles: each row is thick at its lower end. The mesher cannot form anything smaller than a cell of its grid:
            // where a row ended in a sharp step, the thick end hung over the row below, the mesher found the gap under it at a few
            // spots only, and the roof had a line of small pits. So a row follows the height of the roof at the spot, not the height of
            // the spot of clay, and it ends in a slope that is about two cells long on the steepest roof. Rows of shingles lie on a
            // slope: where a roof runs level, it has none
            row = (h) => (rows ? shingle((h - v.lo) / 0.04) * 0.007 * (1 - smooth(0.965, 0.995, k)) : 0),
            bump = lumps(x, y, z, i),
            // How far the underside lies below the top. A cell of the mesher's grid must never hold both: its one point of the mesh
            // would lie between them, a pit in the roof. A cell reaches `k + sqrt(2 (1 - k k))` times its size across a slab that
            // leans by `k`, and the thin end of a row takes 0.0035 more. So a steep roof is thicker, measured straight up
            drop = Math.max(2 * half, (cell * (k + Math.sqrt(2 * (1 - k * k))) + 0.0065) / k),
            // Only the top has rows, and the lumps of the clay move the top and the underside the same way: both keep the slab as
            // thick as it is
            slab = (h) => Math.max((y - h - 0.004 - half) * k + row(h), (h + 0.004 + half - drop - y) * k - 2 * bump),
            [up, down, side, , , tall = 0] = v.roofs(x, z),
            // Where the roof steps up inside the piece, there are two roofs. Each ends in a clean edge: the higher one hangs over the
            // wall between them, and the lower one runs into that wall
            roof = side > 0.05 ? slab(up) : Math.min(smax(slab(up), -side - lip(tall), edge), smax(slab(down), side - 0.004, 0.006));
          return smax(roof, rim(x, z), edge) + bump;
        },
        around(low, v.hi + 0.06),
        cell,
        2.6,
      ),
      coat.top,
      { ...st, stage: 6 },
    );
    // A coil of trim under the outer edge of the roof. It climbs a gable with the roof. Before a step in the roof, and before another
    // piece that stands as high, it gets thin and ends: a coil that is cut off at such a place ends in a ragged stump
    if (-v.f.min > 0.03)
      add(
        'trim',
        mesh(
          (x, y, z) => {
            const [up, down, side] = v.roofs(x, z),
              h = side > 0 ? up : down,
              [far, tall] = near(x, z),
              full = 1 - Math.max(smooth(0.006, 0.02, up - down) * smooth(0.034, 0.012, Math.abs(side)), smooth(0.014, -0.004, far) * smooth(h - 0.065, h - 0.04, tall)),
              coil = hyp(rim(x, z) - 0.002, (y - h + 0.02) * Math.max(0.5, v.lean(x, z))) - half * 0.62 * full;
            return smax(coil, (0.45 - full) * 0.05, 0.004) + lumps(x, y, z, i) * 0.4;
          },
          around(low - 0.04, v.hi + 0.03),
          0.0085,
          2.6,
        ),
        trim,
        { ...st, stage: 6, order: st.order + 1.2 },
      );
  } else if (coat.top && (coat.seats || -v.f.min > NARROW)) {
    // The sheet on a flat top lies inside the rim, 0.008 from the edge. A narrow piece has no room for one: the mesher formed loose
    // flaps there. Such a piece is a pier or a ledge, and it is all wall
    add(
      coat.seats ? 'seats' : 'roof',
      mesh(
        (x, y, z) => {
          const k = v.lean(x, z),
            t = (y - v.high(x, z)) * k;
          // the sheet reaches under the rim of a flat roof, so no wall shows between the two. No sheet on a cliff: there the wall shows
          return smax(smax(v.f.at(x, z) + (coat.seats ? 0.012 : 0.008), Math.abs(t - 0.002) - 0.0105, 0.012), (0.36 - k) * 0.08, 0.008) + lumps(x, y, z, i);
        },
        around(v.lo - 0.06, v.hi + 0.06),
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
      y1 = Math.max(G + v.lift + b.top * S, v.high(x, z) + 0.03),
      y0 = v.high(x, z) - 0.03;
    // it stands on the roof, not at its edge and not at a step: there the laser saw the wall of the higher roof. A large pitched roof has
    // no chimneys and no machines: what stands out of it there is mostly the corner of a wall
    if (v.f.at(x, z) > -Math.max(hx, hz) - 0.008 || Math.abs(v.roofs(x, z)[2]) < Math.max(hx, hz) + 0.02 || (roofed && v.scan.size >= 900)) continue;
    add('chimney', put(shape(`bump${hx.toFixed(3)}${hz.toFixed(3)}${(y1 - y0).toFixed(3)}`, (X, Y, Z) => rbox(X, Y, Z, hx, (y1 - y0) / 2, hz, 0.007) + lumps(X, Y, Z) * 0.6, [-hx - 0.02, (y0 - y1) / 2 - 0.02, -hz - 0.02, hx + 0.02, (y1 - y0) / 2 + 0.02, hz + 0.02], 0.007), [x, (y0 + y1) / 2, z], turn), roofed && v.scan.bumps.length < 5 && v.scan.size < 900 ? '#b5674c' : coat.top || coat.wall, { ...st, stage: 6, order: st.order + 1.4 });
  }
  // a flat roof gets a rim, as the flat roofs of mapped buildings do
  if (!roofed && !coat.seats && v.pitched < 0.3 && -v.f.min > 0.035)
    add(
      'trim',
      mesh(
        (x, y, z) => hyp(v.f.at(x, z) - 0.007, (y - v.high(x, z) + 0.008) * v.lean(x, z)) - 0.0165 + lumps(x, y, z, i) * 0.5,
        around(v.lo - 0.05, v.hi + 0.05),
        0.0085,
      ),
      coat.rim || trim,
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

/**
 * The windows of one measured piece, in rows along its walls. A laser from above does not see them, so they are a guess, and they
 * have the sizes of the windows of a mapped building. With `coat.wide` they are the wide windows of a school. @returns how many
 */
export function dress(v, coat, { G, S, trim, windowAt, topAt, blocked, doors = [] }) {
  if (v.scan.floats || !coat.windows) return 0;
  let panes = 0;
  const ring = v.polys[0][0],
    n = ring.length,
    sg = ring.reduce((s, p, k) => s + p[0] * ring[(k + 1) % n][1] - ring[(k + 1) % n][0] * p[1], 0) > 0 ? 1 : -1,
    wide = !!coat.wide,
    // from one window to the next: about 2.8 m on a house, and never so close that they crowd a long wall
    gap = clamp((wide ? 3.6 : 2.8) * S, wide ? 0.11 : 0.085, 0.17);
  ring.forEach((a, k) => {
    const b = ring[(k + 1) % n],
      L = hyp(b[0] - a[0], b[1] - a[1]) || 1e-6,
      N = [(sg * (b[1] - a[1])) / L, (-sg * (b[0] - a[0])) / L],
      m = Math.floor((L - 0.02) / gap),
      slot = (L - 0.02) / Math.max(1, m);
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
      // floors count in metres of the real wall: the lift makes a wall taller, and gives it no more floors
      const F = clamp(Math.round((H + 0.035 - (v.lift || 0)) / S / 3.5), 1, Math.max(1, Math.floor(H / 0.085))),
        fh = H / F;
      for (let q = 0; q < F; q++) {
        const h = clamp(fh * (wide ? 0.33 : 0.29), 0.018, 0.092),
          w = wide ? clamp(slot * 0.36, 0.014, 0.062) : clamp(Math.min(slot * 0.36, h * 0.78), 0.012, 0.05),
          y = base + 0.014 + (q + 0.5) * fh;
        windowAt([x, y, z], N, w, h, false, trim, { stage: 7, lit: 0.14, order: 0.3 + y * 3 + Math.atan2(x, z) * 0.12 });
        panes++;
      }
    }
  });
  return panes;
}
