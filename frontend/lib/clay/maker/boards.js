// The names on a building: clay letters on a painted board. Our own letters and colors, never a copy of a logo.
import { clamp, hyp, capsule, extrude, lumps, mesh, rbox, area, inside, Field } from './sdf.js';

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
 * @param wall { ring, front, top(x, z), peak(x, z), flat, storey, floor } the building: its outline, how high its wall is, the highest thing on it, and its ground floor
 * @param hides (x, z, width) -> how many trees and lamps stand in front of a board there
 * @returns the boards that hang there: [{ text, x, y, z, w, N }], where y is the lower edge and N the direction that it faces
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

  const at = (w, u, d) => [w.a[0] + ((w.b[0] - w.a[0]) * u) / w.L + w.N[0] * d, w.a[1] + ((w.b[1] - w.a[1]) * u) / w.L + w.N[1] * d],
    facing = (w) => w.N[0] * wall.front[0] + w.N[1] * wall.front[1],
    G = wall.floor,
    peak = wall.peak || wall.top,
    taken = []; // [wall, from, to]

  // ---------- on posts, on the edge of a low flat roof: people see it from far away, and it may be longer than the wall under it ----------
  const roof = (b, maxW, maxH, maxSize, low, narrow) => {
    let best = null;
    if (!wall.flat) return null;
    for (const w of sides)
      for (const part of [1, 0.8, 0.6, 0.45]) {
        const f = rows(b.text, widthOf, maxW * part, maxH, maxSize),
          n = Math.max(2, 2 * Math.ceil(w.L / 0.05));
        if (f.size < 0.046) continue; // too small to read
        for (let i = 0; i <= n; i++) {
          const u = (w.L * i) / n,
            [x, z] = at(w, u, -0.04),
            under = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => at(w, u + (k * f.w) / 8, -0.04)).filter((p) => inside([wall.ring], ...p));
          if (under.length < (narrow ? 5 : 8) || (narrow && i !== n / 2) || made.some((o) => o.roof && Math.abs(o.x - x) < (o.w * o.N[1] + f.w * w.N[1]) / 2 + 0.03)) continue;
          // some buildings have a higher part in front of this wall
          const top = Math.max(...under.map((p) => peak(...p)), ...[-1, 0, 1].flatMap((k) => [0.04, 0.1].map((d) => peak(...at(w, u + (k * f.w) / 3, d))))),
            value = f.size * 4 + z * 0.35 + facing(w) * 0.3 - (b.at ? hyp(b.at[0] - x, b.at[1] - z) * 0.6 : Math.abs(u - w.L / 2) - Math.min(w.L, 0.7));
          if (top - G < low && (!best || value > best.value + 1e-6)) best = { value, w, f, u, x, z, top };
        }
      }
    return best;
  };
  const stand = (b, { w, f, u, x, z, top }, o) => {
    const y = top + 0.035 + f.h / 2,
      thick = b.main ? 0.0125 : 0.0095;
    for (const s of [-1, 1]) {
      const [px, pz] = at(w, clamp(u + s * f.w * 0.32, 0.04, w.L - 0.04), -0.04),
        end = y - f.h / 2 + 0.01;
      add(
        'sign',
        mesh(
          (X, Y, Z) => capsule(X, Y, Z, [px, top - 0.02, pz], [px, end, pz], thick) + lumps(X, Y, Z) * 0.4,
          [px - 0.03, top - 0.05, pz - 0.03, px + 0.03, end + 0.03, pz + 0.03],
          0.0078,
        ),
        metal,
        o,
      );
    }
    board(f, [x, y, z], Math.atan2(w.N[0], w.N[1]), paint(b), { ...o, order: o.order + 0.3 }, true);
    made.push({ text: b.text, x, y: y - f.h / 2, z, w: f.w, N: w.N, roof: true });
  };

  // ---------- on the wall, over the door or the shop window ----------
  const front = (b, maxW, maxH, maxSize) => {
    let best = null;
    for (const w of sides) {
      const f = rows(b.text, widthOf, Math.min(w.L * 0.9, maxW), Math.min(maxH, (wall.top(...at(w, w.L / 2, -0.04)) - G) * 0.55), maxSize);
      if (f.size < 0.046) continue; // too small to read, or it would cover the windows
      for (let u = f.w / 2 + 0.02; u <= w.L - f.w / 2 - 0.02; u += 0.02) {
        if (taken.some(([q, from, to]) => q === w && u + f.w / 2 + 0.03 > from && u - f.w / 2 - 0.03 < to)) continue;
        const [x, z] = at(w, u, 0),
          far = (b.at ? hyp(b.at[0] - x, b.at[1] - z) : Math.abs(u - w.L / 2)) + hides(x, z, f.w) * 0.2;
        if (!best || far < best.far) best = { far, w, f, u };
      }
    }
    return best;
  };
  const fix = (b, { w, f, u }, over, o) => {
    const top = wall.top(...at(w, u, -0.04)),
      y = Math.min(G + wall.storey + f.h * over, top - f.h * (0.35 + over * 0.1)),
      [x, z] = at(w, u, f.h > wall.storey * 0.6 ? 0.045 : 0.026); // on a small building the board is as high as the door, so it stands out more
    board(f, [x, y, z], Math.atan2(w.N[0], w.N[1]), paint(b), o);
    taken.push([w, u - f.w / 2, u + f.w / 2]);
    made.push({ text: b.text, x, y: y - f.h / 2, z, w: f.w, N: w.N });
  };

  // the big one: on the roof, or else over the door of a tall building
  const main = list.find((b) => b.main),
    many = !main || !!main.at, // a row of shops, where no shop has the building for itself
    low = Math.max(0.3, wall.storey * 2.6); // in a higher building the shops are at the street, and so are their signs
  if (main) {
    const o = { stage: 8, order: 5 },
      size = [1.05, 0.3, many ? 0.12 : 0.185, many ? low : 0.8],
      // the end of a long, narrow building carries a board that is wider than the wall
      spot = roof(main, ...size) || roof(main, ...size, true),
      w = [...sides].sort((p, q) => Math.min(q.L, 0.7) + q.m[1] * 0.35 - Math.min(p.L, 0.7) - p.m[1] * 0.35)[0];
    if (spot) stand(main, spot, o);
    else fix(main, (many && front(main, 0.8, 0.2, 0.12)) || { w, f: rows(main.text, widthOf, Math.min(w.L * 0.8, 0.8), 0.2, 0.12), u: w.L / 2 }, 0.5, o);
  }
  // the small ones, close to where the map puts the shop
  for (const b of list) {
    if (b === main) continue;
    const o = { stage: 8, order: 6 + made.length * 0.3 },
      ways = [
        () => {
          const spot = front(b, 0.5, 0.135, 0.07);
          return spot && (fix(b, spot, 0, o), true);
        },
        () => {
          const spot = roof(b, 0.6, 0.2, many ? 0.1 : 0.075, low);
          return spot && (stand(b, spot, o), true);
        },
      ];
    (many ? ways.reverse() : ways).some((way) => way());
  }
  return made;
}
