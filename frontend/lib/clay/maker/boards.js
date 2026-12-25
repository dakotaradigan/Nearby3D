// The names on a building: clay letters on a painted board. Our own letters and colors, never a copy of a logo.
import { clamp, hyp, capsule, extrude, lumps, mesh, rbox, area, Field } from './sdf.js';

// one color for each kind of place, so a cafe is always brown and a grocery store is always green
const PAINT = {
  coffee: '#7d4c31',
  food: '#cf4a2f',
  drinks: '#94405f',
  movies: '#43539a',
  books: '#2c7a75',
  stage: '#94405f',
  art: '#43539a',
  play: '#43539a',
  shop: '#e8702f',
  groceries: '#5a8a34',
  hotel: '#43539a',
  sport: '#2c7a75',
  care: '#b4527a',
  health: '#c0392f',
  bank: '#4f7340',
  school: '#2c7a75',
};
const EM = 0.115, // letters are shaped once at this size, then made smaller or larger
  ROW = 1.12, // from line to line
  PAD = 0.42;

/** The words in one line or two, whichever makes the letters larger. */
export function rows(text, widthOf, maxW, maxH, maxSize) {
  const parts = text.split(' '),
    ways = [[text], ...parts.slice(1).map((_, i) => [parts.slice(0, i + 1).join(' '), parts.slice(i + 1).join(' ')])];
  return ways
    .map((lines) => {
      const w = Math.max(...lines.map(widthOf)), // for letters of size 1
        size = Math.min(maxSize, maxW / (w + 2 * PAD), maxH / (lines.length * ROW + 0.2));
      return { lines, size, w: (w + 2 * PAD) * size, h: (lines.length * ROW + 0.2) * size, good: size * (lines.length > 1 ? 0.85 : 1) };
    })
    .sort((a, b) => b.good - a.good)[0];
}

/** Straight stretches of wall that look the same way as the front, the longest first: { a, b, L, N, m }. */
export function walls(ring, front) {
  const out = [],
    turn = area(ring) > 0 ? 1 : -1;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length],
      L = hyp(b[0] - a[0], b[1] - a[1]);
    if (L < 0.01) return;
    const N = [(turn * (b[1] - a[1])) / L, (-turn * (b[0] - a[0])) / L],
      p = out.at(-1);
    // small steps in the outline do not end a wall
    if (p && hyp(a[0] - p.b[0], a[1] - p.b[1]) < 0.035 && N[0] * p.N[0] + N[1] * p.N[1] > 0.985 && Math.abs((a[0] - p.a[0]) * p.N[0] + (a[1] - p.a[1]) * p.N[1]) < 0.03) p.b = b;
    else if (N[0] * front[0] + N[1] * front[1] > 0.6) out.push({ a, b, N });
  });
  return out
    .map((w) => ({ ...w, L: hyp(w.b[0] - w.a[0], w.b[1] - w.a[1]), m: [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2] }))
    .sort((p, q) => q.L - p.L);
}

/**
 * Put the boards on the building.
 * @param boards [{ text, sign, main, at }] from shops.js. `at` is where the map puts the shop, in clay units
 * @param wall { ring, front, top(x, z), flat, storey, floor } the building: its outline, how high its wall is, and its ground floor
 * @param hides (x, z, width) -> how many trees and lamps stand in front of a board there
 * @returns the names that hang there
 */
export function hang({ boards, wall, add, put, label, color, cream, metal, free, hides }) {
  const made = [],
    shapes = new Map(),
    once = (key, make) => shapes.get(key) || shapes.set(key, make()).get(key),
    widthOf = (t) => label(t, 1)[0]?.w || 0,
    list = boards.filter((b) => widthOf(b.text)),
    sides = walls(wall.ring, wall.front).filter((w) => w.L > 0.16 && free(w));
  if (!list.length || !sides.length) return made;

  const letters = (line, size, [x, y, z], A, o) =>
    label(line, EM).forEach((g, i) => {
      if (!g.rs.length) return;
      const m = once(`${line}|${i}`, () => {
        const F = new Field([g.rs], 0.0026, 0.02, 0),
          [a, b, c, d] = F.box,
          D = 0.014,
          k = mesh(
            (X, Y, Z) => extrude(F.at(X, -Y) + 0.0004, Z, D, 0.006) + lumps(X + i, Y, Z) * 0.3,
            [a - 0.02, -d - 0.02, -D - 0.01, c + 0.02, -b + 0.02, D + 0.01],
            0.0042,
          );
        k.pos = k.pos.slice();
        for (let q = 0; q < k.pos.length; q += 3) k.pos[q] += g.x;
        return k;
      });
      add('sign', put(m, [x, y, z], A, size / EM), cream, { ...o, order: o.order + 0.3 + i * 0.05 });
    });
  const board = ({ lines, size, w, h }, [x, y, z], A, paint, o, both) => {
    const t = clamp(size * 0.17, 0.011, 0.02);
    add(
      'sign',
      put(
        mesh(
          (X, Y, Z) => rbox(X, Y, Z, w / 2, h / 2, t, Math.min(0.024, h * 0.2, t * 0.9)) + lumps(X, Y, Z) * 0.7,
          [-w / 2 - 0.02, -h / 2 - 0.02, -t - 0.02, w / 2 + 0.02, h / 2 + 0.02, t + 0.02],
          0.0082,
        ),
        [x, y, z],
        A,
      ),
      paint,
      o,
    );
    const c = Math.cos(A),
      s = Math.sin(A);
    lines.forEach((line, i) => {
      const v = y + ((lines.length - 1) / 2 - i) * ROW * size - 0.33 * size;
      for (const k of both ? [1, -1] : [1]) letters(line, size, [x + s * t * 1.1 * k, v, z + c * t * 1.1 * k], k > 0 ? A : A + Math.PI, o);
    });
  };
  const paint = (b) => (b.main && color) || PAINT[b.sign] || '#5f6975';

  // the wall may have a step in it. A board stands on its highest part
  const highest = (w, half) =>
    Math.max(...[-1, -0.5, 0, 0.5, 1].map((k) => clamp(k * half, -w.L / 2 + 0.02, w.L / 2 - 0.02)).map((u) => wall.top(w.m[0] - w.N[0] * 0.04 + w.N[1] * u, w.m[1] - w.N[1] * 0.04 - w.N[0] * u)));

  // ---------- the big one: on the edge of a low flat roof, or else on the wall over the door ----------
  const main = list.find((b) => b.main),
    small = list.filter((b) => b !== main),
    G = wall.floor;
  const taken = []; // [wall, from, to]
  if (main) {
    const w = sides.map((s) => [Math.min(s.L, 0.7) + s.m[1] * 0.35, s]).sort((p, q) => q[0] - p[0])[0][1],
      top = highest(w, 0.3),
      A = Math.atan2(w.N[0], w.N[1]),
      o = { stage: 8, order: 5 };
    if (wall.flat && top - G < 0.8) {
      const f = rows(main.text, widthOf, Math.min(w.L * 0.92, 1.05), 0.3, 0.185),
        y = top + 0.035 + f.h / 2,
        at = (u, d) => [w.m[0] + w.N[0] * d + w.N[1] * u, w.m[1] + w.N[1] * d - w.N[0] * u];
      for (const s of [-1, 1]) {
        const [x, z] = at(s * f.w * 0.32, -0.04),
          end = y - f.h / 2 + 0.01;
        add(
          'sign',
          mesh(
            (X, Y, Z) => capsule(X, Y, Z, [x, top - 0.02, z], [x, end, z], 0.0125) + lumps(X, Y, Z) * 0.4,
            [x - 0.03, top - 0.05, z - 0.03, x + 0.03, end + 0.03, z + 0.03],
            0.0078,
          ),
          metal,
          o,
        );
      }
      const [x, z] = at(0, -0.04);
      board(f, [x, y, z], A, paint(main), { ...o, order: 5.3 }, true);
    } else {
      const f = rows(main.text, widthOf, Math.min(w.L * 0.8, 0.8), 0.2, 0.12),
        y = Math.min(G + wall.storey + f.h * 0.5, top - f.h * 0.4);
      board(f, [w.m[0] + w.N[0] * 0.026, y, w.m[1] + w.N[1] * 0.026], A, paint(main), o);
      taken.push([w, w.L / 2 - f.w / 2, w.L / 2 + f.w / 2]);
    }
    made.push(main.text);
  }

  // ---------- the small ones: over the shop windows, close to where the map puts the shop ----------
  for (const b of small) {
    let best = null;
    for (const w of sides) {
      const f = rows(b.text, widthOf, Math.min(w.L * 0.9, 0.5), 0.135, 0.07);
      if (f.size < 0.046) continue; // too small to read
      for (let u = f.w / 2 + 0.02; u <= w.L - f.w / 2 - 0.02; u += 0.02) {
        if (taken.some(([q, from, to]) => q === w && u + f.w / 2 + 0.03 > from && u - f.w / 2 - 0.03 < to)) continue;
        const x = w.a[0] + ((w.b[0] - w.a[0]) * u) / w.L,
          z = w.a[1] + ((w.b[1] - w.a[1]) * u) / w.L,
          far = (b.at ? hyp(b.at[0] - x, b.at[1] - z) : Math.abs(u - w.L / 2)) + hides(x, z, f.w) * 0.2;
        if (!best || far < best.far) best = { far, w, f, u, x, z };
      }
    }
    if (!best) continue;
    const { w, f, u, x, z } = best,
      top = wall.top(x - w.N[0] * 0.04, z - w.N[1] * 0.04),
      y = Math.min(G + wall.storey, top - f.h * 0.35);
    board(f, [x + w.N[0] * 0.026, y, z + w.N[1] * 0.026], Math.atan2(w.N[0], w.N[1]), paint(b), { stage: 8, order: 6 + made.length * 0.3 });
    taken.push([w, u - f.w / 2, u + f.w / 2]);
    made.push(b.text);
  }
  return made;
}
