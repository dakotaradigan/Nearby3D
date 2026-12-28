// Bridges in clay. A bridge is worked as if it were straight, along `s`, up `y` and across `d`, and then bent along its real line.
import { capsule, clamp, extrude, hyp, lumps, mesh, mix, rbox, smax, smin, smooth } from './sdf.js';

const STONE = '#cbb592',
  ASPHALT = '#857f8c',
  RIM = 0.957; // where the clay of a long bridge is cut, just inside the rim of the base

/** The paint of a bridge is a pure color on the map. In clay it is a little earthier. */
const warm = (c) => c && '#' + [1, 3, 5].map((i, k) => Math.round(mix(parseInt(c.slice(i, i + 2), 16), [176, 120, 92][k], 0.22)).toString(16).padStart(2, '0')).join('');

/** How the towers and the road of a bridge stand on a base of radius 1: `up` for the top of its towers, `deck` for its road. */
export function heights(b, R) {
  if (b.sight !== 'bridge') return { up: 0, S: 1 / R, deck: 0.1 };
  const up = b.top ? clamp((b.top / R) * 2.3, 0.46, 0.84) : 0,
    S = up ? up / b.top : (b.form === 'float' ? 0.052 : clamp((b.deck / R) * 1.7, 0.1, 0.36)) / b.deck;
  return { up, S, deck: up ? clamp(b.deck * S, 0.12, 0.42 * up) : b.deck * S };
}

/**
 * @param kit the tools of build.js, `b` the bridge as the map tells it (see bridges.js), `T` from metres to clay units
 */
export function span({ add, put, shape, T, G, R, PAL, water, rand, paint, clayify, person, real, guess }, b) {
  const { up, deck: full } = heights(b, R),
    // an old bridge with one arch climbs to its middle
    hump = b.masonry && b.arches === 1 ? 0.5 * full : 0,
    deck = full - hump,
    yD = G + deck,
    w = b.half / R; // half the width of the road
  // ---------- the middle line, from left to right ----------
  let P = b.line.map(T),
    turned = P[0][0] > P[P.length - 1][0];
  if (turned) P = P.reverse();
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + hyp(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const Ls = cum[cum.length - 1],
    raw = (s) => {
      let i = 1;
      while (i < P.length - 1 && s > cum[i]) i++;
      const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return [mix(P[i - 1][0], P[i][0], t), mix(P[i - 1][1], P[i][1], t)];
    },
    // a soft curve instead of corners
    N = 160,
    reach = Math.max(0.05, 0.05 * Ls),
    path = Array.from({ length: N + 1 }, (_, i) => {
      const s = (Ls * i) / N,
        o = [0, 0];
      for (let k = -3; k <= 3; k++) {
        const p = raw(s + (k * reach) / 3);
        o[0] += p[0] / 7;
        o[1] += p[1] / 7;
      }
      return o;
    }),
    at = (s) => {
      const u = clamp((s / Ls) * N, 0, N - 1e-6),
        i = u | 0,
        [p, q] = [path[i], path[i + 1]],
        l = hyp(q[0] - p[0], q[1] - p[1]) || 1,
        t = [(q[0] - p[0]) / l, (q[1] - p[1]) / l],
        k = ((s / Ls) * N - i) * l;
      return { x: p[0] + t[0] * k, z: p[1] + t[1] * k, t };
    },
    place = (s, d) => {
      const { x, z, t } = at(s);
      return [x - t[1] * d, z + t[0] * d];
    };
  let s0 = 0,
    s1 = Ls;
  while (s0 < Ls && Math.max(hyp(...place(s0, w)), hyp(...place(s0, -w))) > RIM) s0 += 0.002;
  while (s1 > s0 && Math.max(hyp(...place(s1, w)), hyp(...place(s1, -w))) > RIM) s1 -= 0.002;
  const S = (m) => (turned ? Ls - m / R : m / R),
    towers = b.towers.map((t) => ({ ...t, s: S(t.at), y: G + up * (b.top ? t.h / b.top : 1) })).sort((p, q) => p.s - q.s).filter((t) => t.s > s0 + 0.02 && t.s < s1 - 0.02);
  const lift = (s) => (hump ? hump * (1 - clamp((2 * (s - s0)) / (s1 - s0) - 1, -1, 1) ** 2) : 0),
    top = (s) => yD + lift(s),
    /** How much of the hump a point at height `y` takes. */
    part = (y) => (hump ? clamp((y - G) / deck, 0, 1) : 0),
    /** A lump made along a straight line, now along the way. */
    bend = (lump) =>
      lump.moved(
        (p, i) => {
          const [s, y, d] = [p[i], p[i + 1], p[i + 2]],
            { x, z, t } = at(s);
          p[i] = x - t[1] * d;
          p[i + 1] = y + part(y) * lift(s);
          p[i + 2] = z + t[0] * d;
        },
        (n, i, s, y) => {
          const { t } = at(s),
            k = part(y);
          let [ns, ny, nd] = [n[i], n[i + 1], n[i + 2]];
          if (k) {
            ns -= ny * k * ((lift(s + 0.01) - lift(s - 0.01)) / 0.02);
            const l = hyp(ns, ny, nd) || 1;
            [ns, ny, nd] = [ns / l, ny / l, nd / l];
          }
          n[i] = ns * t[0] - nd * t[1];
          n[i + 1] = ny;
          n[i + 2] = ns * t[1] + nd * t[0];
        },
      ),
    M = (kind, f, box, h, color, o) => add(kind, bend(mesh(f, box, h)), color, o),
    /** A long piece is made in lengths, so that it grows from one end to the other. */
    lengths = (a, z, n, make) => {
      for (let i = 0; i < n; i++) make(mix(a, z, i / n), mix(a, z, (i + 1) / n), i);
    },
    many = Math.max(1, Math.round((s1 - s0) / 0.45));

  // ---------- colors ----------
  const stone = clayify(b.stone) || STONE,
    solid = b.masonry,
    steel = clayify(paint?.wall?.color) || warm(clayify(b.color)) || (solid ? stone : '#8a8f98'),
    dark = clayify(paint?.roof?.color) || steel,
    cable = b.rope ? clayify(b.rope) : b.form === 'castle' ? steel : towers.some((t) => t.stone) || b.kind === 'cable' ? '#e6dccb' : steel;

  // ---------- the road ----------
  const T_ = 0.0135; // half its thickness
  lengths(s0, s1, many, (a, z, i) => {
    const last = i === many - 1,
      first = !i;
    M(
      'deck',
      (s, y, d) => extrude(Math.max(Math.abs(d) - w, first ? a - s : -1, last ? s - z : -1), y - yD + T_, T_, 0.006) + lumps(s, y, d) * 0.6,
      [first ? a - 0.02 : a, yD - 0.045, -w - 0.02, last ? z + 0.02 : z + 0.009, yD + 0.015, w + 0.02],
      0.0085,
      solid ? stone : steel,
      { stage: 5, order: 2 + i * 0.25 },
    );
    M(
      'road',
      (s, y, d) => extrude(Math.max(Math.abs(d) - w + 0.013, first ? a - s + 0.004 : -1, last ? s - z + 0.004 : -1), y - yD - 0.0005, 0.006, 0.004) + lumps(s, y, d) * 0.4,
      [first ? a - 0.01 : a, yD - 0.02, -w, last ? z + 0.01 : z + 0.008, yD + 0.02, w],
      0.0078,
      b.foot ? '#d9c8a8' : b.rail ? '#a3907c' : ASPHALT,
      { stage: 5, order: 3 + i * 0.25 },
    );
    for (const k of [-1, 1])
      M(
        'rail',
        (s, y, d) => Math.max(hyp(d - k * (w - 0.004), y - yD - 0.013) - 0.0062, first ? a - s : -1, last ? s - z : -1) + lumps(s, y, d) * 0.3,
        [first ? a - 0.01 : a, yD - 0.004, k * (w - 0.004) - 0.015, last ? z + 0.01 : z + 0.007, yD + 0.03, k * (w - 0.004) + 0.015],
        0.0058,
        solid ? stone : steel,
        { stage: 6, order: 0.2 + i * 0.2 },
      );
  });
  if (b.rail) {
    for (const k of [-1, 1]) lengths(s0 + 0.01, s1 - 0.01, many, (a, z, i) => M('rail', (s, y, d) => hyp(d - k * 0.0125, y - yD - 0.007) - 0.0042, [a, yD - 0.004, k * 0.0125 - 0.01, z + 0.005, yD + 0.018, k * 0.0125 + 0.01], 0.0046, '#6b6470', { stage: 6, order: 1 + i * 0.2 }));
    guess.push('The number of tracks');
  }
  for (let s = s0 + 0.05; s < s1 - 0.03 && !b.foot && !b.rail; s += 0.085) {
    const [x, z] = place(s, 0),
      { t } = at(s);
    add(
      'dash',
      put(shape('bridge-dash', (x, y, z) => rbox(x, y, z, 0.0055, 0.005, 0.018, 0.004), [-0.015, -0.012, -0.028, 0.015, 0.012, 0.028], 0.0042), [x, top(s) + 0.0055, z], Math.atan2(t[0], t[1])),
      PAL.trim,
      { stage: 7, order: 2 + s },
    );
  }

  // ---------- what carries it ----------
  /** A leg or a chord as a round bar between two points, for a list of bars on both sides of the road. */
  const bars = (kind, list, r, side, color, o, h = 0.0062) => {
      if (!list.length) return;
      const box = [1e9, 1e9, -Math.max(...side) - r - 0.012, -1e9, -1e9, Math.max(...side) + r + 0.012];
      for (const [p, q] of list)
        for (const [s, y] of [p, q]) {
          box[0] = Math.min(box[0], s - r - 0.012);
          box[1] = Math.min(box[1], y - r - 0.012);
          box[3] = Math.max(box[3], s + r + 0.012);
          box[4] = Math.max(box[4], y + r + 0.012);
        }
      M(
        kind,
        (s, y, d) => {
          let m = 9;
          for (const [p, q] of list) {
            const v = capsule(s, y, 0, [p[0], p[1], 0], [q[0], q[1], 0], 0);
            if (v < m) m = v;
          }
          let e = 9;
          for (const k of side) e = Math.min(e, Math.abs(k ? Math.abs(d) - k : d));
          return hyp(m, e) - r + lumps(s, y, d) * 0.3;
        },
        box,
        h,
        color,
        o,
      );
    },
    /** A block of stone from the ground up to `y`. */
    block = (s, y, hs, hd, color, o, r = 0.012) =>
      M('pier', (a, b_, d) => rbox(a - s, b_ - (y + G - 0.03) / 2, d, hs, (y - G + 0.03) / 2, hd, r) + lumps(a, b_, d), [s - hs - 0.02, G - 0.04, -hd - 0.02, s + hs + 0.02, y + 0.02, hd + 0.02], 0.0092, color, o),
    pier = (s, k = 0) => {
      block(s, G + 0.045, 0.034, w + 0.012, PAL.stone, { stage: 5, order: 0.2 + k * 0.1 });
      M(
        'pier',
        (a, y, d) => Math.min(rbox(a - s, y - (yD + G) / 2, Math.abs(d) - w * 0.55, 0.013, deck / 2, 0.015, 0.007), rbox(a - s, y - yD + 0.034, d, 0.016, 0.012, w - 0.004, 0.007)) + lumps(a, y, d) * 0.7,
        [s - 0.03, G, -w - 0.01, s + 0.03, yD, w + 0.01],
        0.0085,
        solid ? stone : b.stone ? stone : PAL.stone,
        { stage: 5, order: 0.5 + k * 0.1 },
      );
    };
  const legs = w + 0.004,
    carried = /suspension|cable/.test(b.kind),
    single = b.form === 'masts' || (b.kind === 'cable' && towers.length > 2);

  /** The steel tower of a hanging bridge: two legs that step in on their way up, with beams between them. */
  const steelTower = (t, i) => {
    const o = (k) => ({ stage: 5, order: 0.6 + i * 0.3 + k }),
      H = t.y - G,
      color = clayify(paint?.wall?.color) || clayify(t.color) || steel;
    block(t.s, G + 0.06, 0.05, legs + 0.035, PAL.stone, o(-0.3));
    const steps = [yD + 0.02, yD + (t.y - yD) * 0.42, yD + (t.y - yD) * 0.74, 9];
    M(
      'tower',
      (s, y, d) => {
        const n = steps.findIndex((v) => y < v),
          k = 1 - n * 0.13;
        let q = rbox(s - t.s, y - (t.y + G) / 2, Math.abs(d) - legs, 0.0255 * k, H / 2, 0.0185 * k, 0.006);
        for (const f of [0.02, 0.36, 0.68, 0.965]) {
          const by = yD + (t.y - yD) * f - (f < 0.1 ? 0.045 : 0.012);
          q = Math.min(q, rbox(s - t.s, y - by, d, 0.017, f > 0.9 ? 0.02 : 0.016, legs, 0.006));
        }
        return q + lumps(s, y, d) * 0.6;
      },
      [t.s - 0.045, G, -legs - 0.04, t.s + 0.045, t.y + 0.02, legs + 0.04],
      0.0085,
      color,
      o(0),
    );
    for (const k of [-1, 1])
      M('tower', (s, y, d) => rbox(s - t.s, y - t.y - 0.004, d - k * legs, 0.021, 0.0085, 0.018, 0.006), [t.s - 0.035, t.y - 0.02, k * legs - 0.03, t.s + 0.035, t.y + 0.02, k * legs + 0.03], 0.0065, color, o(0.1));
  };
  /** A tower of stone with two pointed openings for the road, like those of the Brooklyn Bridge. */
  const stoneTower = (t, i) => {
    const o = (k) => ({ stage: 5, order: 0.6 + i * 0.3 + k }),
      hd = w + 0.036,
      gate = (w - 0.012) / 2,
      spring = yD + (t.y - yD) * 0.42;
    block(t.s, G + 0.05, 0.055, hd + 0.022, PAL.stone, o(-0.3));
    M(
      'tower',
      (s, y, d) => {
        const e = Math.abs(d) - gate - 0.008,
          // two circles that meet in a point
          arch = y < spring ? Math.max(Math.abs(e) - gate, yD - 0.004 - y) : hyp(Math.abs(e) + gate * 0.9, y - spring) - gate * 1.9;
        let q = rbox(s - t.s, y - (t.y + G) / 2, d, 0.034 - 0.004 * smooth(yD, yD + 0.02, y), (t.y - G) / 2, hd - 0.006 * smooth(yD, yD + 0.02, y), 0.008);
        q = smax(q, -arch, 0.007);
        q = Math.min(q, rbox(s - t.s, y - t.y + 0.012, d, 0.041, 0.0125, hd + 0.006, 0.006), rbox(s - t.s, y - spring - (t.y - spring) * 0.78, d, 0.0365, 0.006, hd + 0.001, 0.004));
        return q + lumps(s, y, d) * 0.8;
      },
      [t.s - 0.06, G, -hd - 0.025, t.s + 0.06, t.y + 0.025, hd + 0.025],
      0.0088,
      clayify(t.color) || stone,
      o(0),
    );
  };
  /** A castle tower with a pointed roof and four corner turrets, as on Tower Bridge. */
  const castle = (t, i) => {
    const o = (k, stage = 5) => ({ stage, order: 0.6 + i * 0.3 + k }),
      hd = w + 0.012,
      hs = 0.062,
      wall = yD + (t.y - yD) * 0.66;
    block(t.s, G + 0.07, hs + 0.045, hd + 0.05, PAL.stone, o(-0.3), 0.02);
    M(
      'tower',
      (s, y, d) => {
        const gate = y < yD + 0.075 ? Math.abs(d) - 0.034 : hyp(d, y - yD - 0.075) - 0.034;
        let q = smax(rbox(s - t.s, y - (wall + G) / 2, d, hs, (wall - G) / 2, hd, 0.008), -Math.max(gate, yD - 0.002 - y), 0.006);
        for (const f of [0.36, 0.68, 1]) q = Math.min(q, rbox(s - t.s, y - mix(yD, wall, f), d, hs + 0.006, 0.006, hd + 0.006, 0.004));
        q = Math.min(q, extrude(hyp(Math.abs(s - t.s) - hs + 0.004, Math.abs(d) - hd + 0.004) - 0.019, y - (wall + 0.03 + G) / 2, (wall + 0.03 - G) / 2, 0.005));
        return q + lumps(s, y, d) * 0.7;
      },
      [t.s - hs - 0.04, G, -hd - 0.04, t.s + hs + 0.04, wall + 0.055, hd + 0.04],
      0.0088,
      clayify(t.color) || stone,
      o(0),
    );
    const cone = (s, d, y, r, h, k) =>
      M('roof', (a, b_, e) => smax((hyp(a - s, e - d) - mix(r, 0.002, clamp((b_ - y) / h, 0, 1))) * 0.93, Math.max(y - 0.004 - b_, b_ - y - h), 0.004) + lumps(a, b_, e) * 0.4, [s - r - 0.02, y - 0.02, d - r - 0.02, s + r + 0.02, y + h + 0.02, d + r + 0.02], 0.0068, '#7d8794', o(k, 6));
    const top = t.y - wall;
    M(
      'roof',
      (s, y, d) => {
        const f = 1 - clamp((y - wall) / top, 0, 1);
        return smax(Math.max(Math.abs(s - t.s) - 0.052 * f, Math.abs(d) - (hd - 0.008) * f) * 0.86, wall - 0.004 - y, 0.005) + lumps(s, y, d) * 0.5;
      },
      [t.s - 0.08, wall - 0.02, -hd - 0.02, t.s + 0.08, t.y + 0.02, hd + 0.02],
      0.0078,
      '#7d8794',
      o(0.1, 6),
    );
    for (const k of [-1, 1]) for (const e of [-1, 1]) cone(t.s + k * (hs - 0.004), e * (hd - 0.004), wall + 0.028, 0.021, 0.075, 0.2);
    for (const k of [-1, 1])
      for (const f of [0.52, 0.84])
        for (const u of [-1, 1])
          add(
            'pane',
            put(shape('castle-pane', (x, y, z) => extrude(y > 0.012 ? hyp(x, y - 0.012) - 0.0105 : Math.max(Math.abs(x) - 0.0105, -0.02 - y), z, 0.006, 0.003), [-0.02, -0.03, -0.012, 0.02, 0.035, 0.012], 0.0045), (([x, z]) => [x, mix(yD, wall, f), z])(place(t.s + u * 0.022, k * (hd + 0.001))), Math.atan2(-at(t.s).t[1] * k, at(t.s).t[0] * k)),
            PAL.glass,
            { ...o(0.3, 7), gloss: 0.5 },
          );
  };
  const mast = (t, i) => {
    const o = (k) => ({ stage: 5, order: 0.6 + i * 0.3 + k }),
      color = clayify(t.color) || '#efe6d5';
    block(t.s, G + 0.045, 0.04, w + 0.004, PAL.stone, o(-0.3));
    M('pier', (s, y, d) => rbox(s - t.s, y - (yD + G) / 2, d, mix(0.024, 0.016, clamp((y - G) / deck, 0, 1)), deck / 2, w * 0.62, 0.009) + lumps(s, y, d) * 0.7, [t.s - 0.04, G, -w, t.s + 0.04, yD, w], 0.0088, color, o(-0.1));
    M(
      'tower',
      (s, y, d) => {
        // two legs that lean together over the road
        const f = clamp((y - yD) / (t.y - yD), 0, 1),
          q = capsule(Math.abs(s - t.s), y, d, [0.03, yD - 0.01, 0], [0, yD + (t.y - yD) * 0.55, 0], 0.0115);
        return Math.min(q, capsule(s - t.s, y, d, [0, yD + (t.y - yD) * 0.5, 0], [0, t.y, 0], mix(0.013, 0.0085, f))) + lumps(s, y, d) * 0.4;
      },
      [t.s - 0.06, yD - 0.03, -0.03, t.s + 0.06, t.y + 0.02, 0.03],
      0.0066,
      color,
      o(0),
    );
  };
  towers.forEach((t, i) => (b.form === 'castle' ? castle : single ? mast : t.stone ? stoneTower : b.kind === 'cantilever' || b.form === 'over' ? () => {} : steelTower)(t, i));

  const spans = towers.slice(1).map((t, i) => [towers[i], t]),
    longest = Math.max(0.3, ...spans.map(([p, q]) => q.s - p.s));
  if (b.kind === 'suspension' && towers.length) {
    // the main cables hang in a curve from tower to tower, and run down to the road on the land side
    const yT = (t) => (b.form === 'castle' ? yD + (t.y - yD) * 0.6 : t.y + 0.006),
      cables = spans.map(([p, q]) => {
        const low = yD + 0.034;
        return [p.s, q.s, (s) => { const u = (2 * (s - p.s)) / (q.s - p.s) - 1; return low + (mix(yT(p), yT(q), (u + 1) / 2) - low) * u * u; }];
      }),
      out = (t, to) => {
        const l = Math.min(Math.abs(to - t.s), 0.62 * longest),
          k = Math.sign(to - t.s);
        return [Math.min(t.s, t.s + k * l), Math.max(t.s, t.s + k * l), (s) => { const u = clamp(Math.abs(s - t.s) / l, 0, 1); return mix(yT(t), yD + 0.014, u) - 0.09 * (yT(t) - yD) * 4 * u * (1 - u); }];
      };
    if (b.form === 'castle') cables.length = 0;
    cables.push(out(towers[0], s0), out(towers[towers.length - 1], s1));
    cables.forEach(([a, z, y], i) => {
      if (z - a < 0.04) return;
      const n = Math.max(1, Math.round((z - a) / 0.35));
      lengths(a, z, n, (p, q, j) => {
        const ys = Array.from({ length: 9 }, (_, k) => y(mix(p, q, k / 8))),
          box = [p, Math.min(...ys) - 0.03, 0, q + 0.007, Math.max(...ys) + 0.03, 0];
        for (const k of [-1, 1])
          M(
            'cable',
            (s, v, d) => {
              const e = 0.004,
                c = clamp(s, a + e, z - e),
                slope = (y(c + e) - y(c - e)) / (2 * e);
              return hyp((v - y(c)) / Math.sqrt(1 + slope * slope), d - k * legs) - (b.form === 'castle' ? 0.0115 : 0.0098) + lumps(s, v, d) * 0.25;
            },
            [box[0], box[1], k * legs - 0.022, box[3], box[4], k * legs + 0.022],
            0.0064,
            cable,
            { stage: 6, order: 1 + i * 0.4 + j * 0.15 },
          );
      });
      const step = 0.05,
        count = Math.floor((z - a) / step),
        from = a + (z - a - (count - 1) * step) / 2,
        list = [];
      for (let k = 0; k < count; k++) {
        const s = from + k * step;
        if (y(s) - yD > 0.03 && towers.every((t) => Math.abs(t.s - s) > 0.032)) list.push([[s, yD], [s, y(s)]]);
      }
      for (let k = 0; k < list.length; k += 6) bars('hanger', list.slice(k, k + 6), 0.0042, [legs], cable, { stage: 7, order: 0.2 + i * 0.3 + k * 0.02 }, 0.0054);
    });
    if (b.form === 'castle')
      for (const [p, q] of spans)
        for (const k of [-1, 1])
          M('deck', (s, y, d) => rbox(s - (p.s + q.s) / 2, y - yD - (p.y - yD) * 0.5, d - k * w * 0.6, (q.s - p.s) / 2, 0.017, 0.015, 0.005) + lumps(s, y, d) * 0.5, [p.s, yD + (p.y - yD) * 0.5 - 0.03, k * w * 0.6 - 0.03, q.s, yD + (p.y - yD) * 0.5 + 0.03, k * w * 0.6 + 0.03], 0.0075, steel, { stage: 6, order: 2 });
    // the steel under the road of a long hanging bridge
    else if (!towers.some((t) => t.stone)) lattice(s0 + 0.01, s1 - 0.01, () => yD - 0.05, () => yD - 0.018, 0.062, 0.0056, 1.5);
  }
  if (b.kind === 'cable' && towers.length) {
    towers.forEach((t, i) => {
      for (const k of [-1, 1]) {
        const next = towers[i + k],
          room = next ? Math.abs(next.s - t.s) / 2 - 0.02 : Math.min(k < 0 ? t.s - s0 : s1 - t.s, longest * 0.9) - 0.015,
          n = clamp(Math.round(room / 0.055), 3, 9),
          list = [];
        if (room < 0.06) continue;
        for (let j = 1; j <= n; j++) list.push([[t.s + (k * room * j) / n, yD + 0.004], [t.s, yD + (t.y - yD) * mix(0.55, 0.96, j / n)]]);
        bars('stay', list, 0.0045, [single ? 0 : legs], cable, { stage: 6, order: 1 + i * 0.3 + (k > 0 ? 0.1 : 0) }, 0.0056);
      }
    });
  }

  /** Two bars with a zigzag between them, on both sides of the road. */
  function lattice(a, z, low, high, step, r, order, color = steel, side = [w - 0.006]) {
    const n = Math.max(2, Math.round((z - a) / step)),
      point = (i) => a + ((z - a) * i) / n,
      per = 5;
    for (let i = 0; i < n; i += per) {
      const list = [];
      for (let k = i; k < Math.min(n, i + per); k++) {
        const [p, q] = [point(k), point(k + 1)],
          m = (p + q) / 2;
        list.push([[p, low(p)], [q, low(q)]], [[p, high(p)], [q, high(q)]], [[p, low(p)], [m, high(m)]], [[m, high(m)], [q, low(q)]]);
      }
      bars('truss', list, r, side, color, { stage: 6, order: order + i * 0.03 }, Math.min(0.0062, r * 1.05));
    }
  }

  // ---------- arches ----------
  let arches = 0;
  if (b.kind === 'arch' && b.form === 'over') {
    // the arch climbs over the road, between towers of stone
    const wide = b.main ? Math.min(b.main / R / 2, 0.47 * (s1 - s0)) : 0.34 * (s1 - s0),
      [p, q] = towers.length > 1 ? [towers[0].s, towers[towers.length - 1].s] : [(s0 + s1) / 2 - wide, (s0 + s1) / 2 + wide],
      unit = towers.length ? up / b.top : deck / b.deck,
      crown = G + clamp((b.crown || b.deck + 0.17 * (q - p) * R) * unit, deck + 0.2, 0.86),
      half = (q - p) / 2 - (towers.length ? 0.03 : 0),
      m = (p + q) / 2,
      bow = (from, to) => (s) => mix(to, from, clamp(Math.abs(s - m) / half, 0, 1) ** 2),
      low = bow(G + 0.05, crown - 0.055),
      high = bow(yD + 0.1, crown);
    lattice(m - half, m + half, low, high, 0.085, 0.0068, 1, steel, [legs]);
    const list = [];
    for (let s = m - half + 0.05; s < m + half - 0.04; s += 0.056) if (low(s) > yD + 0.03) list.push([[s, yD], [s, low(s)]]);
    for (let k = 0; k < list.length; k += 6) bars('hanger', list.slice(k, k + 6), 0.0045, [legs], steel, { stage: 7, order: 0.3 + k * 0.02 }, 0.0056);
    towers.forEach((t, i) => {
      const hd = 0.027;
      for (const k of [-1, 1])
        M('tower', (s, y, d) => Math.min(rbox(s - t.s, y - (t.y + G) / 2, d - k * (legs + 0.03), 0.03, (t.y - G) / 2, hd, 0.007), rbox(s - t.s, y - t.y + 0.02, d - k * (legs + 0.03), 0.035, 0.008, hd + 0.005, 0.005)) + lumps(s, y, d) * 0.7, [t.s - 0.05, G, k * (legs + 0.03) - 0.05, t.s + 0.05, t.y + 0.02, k * (legs + 0.03) + 0.05], 0.0088, clayify(t.color) || STONE, { stage: 5, order: 0.6 + i * 0.3 });
    });
    if (!towers.length) {
      [p, q].forEach(pier);
      for (let s = q + 0.16; s < s1 - 0.05; s += 0.16) pier(s, 2);
      for (let s = p - 0.16; s > s0 + 0.05; s -= 0.16) pier(s, 2);
    }
    arches = 1;
  } else if (b.form === 'bows') {
    // shallow arches over the road, one after the other
    const m = (s0 + s1) / 2,
      n = b.arches,
      l = Math.min(b.main / R, (0.96 * (s1 - s0)) / n),
      crown = yD + (b.crown ? clamp((b.crown - b.deck) * (deck / b.deck) * 1.5, 0.14, 0.4) : clamp(0.36 * l, 0.12, 0.3));
    for (let k = 0; k < n; k++) {
      const c = m + (k - (n - 1) / 2) * l,
        bow = (y) => (s) => mix(y, yD + 0.012, clamp(Math.abs(s - c) / (l / 2), 0, 1) ** 2);
      lattice(c - l / 2 + 0.005, c + l / 2 - 0.005, bow(crown - 0.045), bow(crown), 0.07, 0.0062, 1 + k * 0.5, steel, [legs]);
      const list = [];
      for (let s = c - l / 2 + 0.05; s < c + l / 2 - 0.03; s += 0.056) list.push([[s, yD], [s, bow(crown - 0.045)(s)]]);
      bars('hanger', list, 0.0045, [legs], steel, { stage: 7, order: 0.3 }, 0.0056);
    }
    const end = (n * l) / 2;
    for (let k = 0; k <= n; k++) if (m - end + k * l > s0 + 0.03 && m - end + k * l < s1 - 0.03) pier(m - end + k * l, k);
    for (let s = m + end + 0.24; s < s1 - 0.08; s += 0.24) pier(s, 2);
    for (let s = m - end - 0.24; s > s0 + 0.08; s -= 0.24) pier(s, 2);
    arches = n;
  } else if (b.kind === 'arch' && !solid) {
    // one wide arch of steel under the road, with posts between the two
    const m = (s0 + s1) / 2,
      half = b.main ? clamp(b.main / R / 2, 0.24, (s1 - s0) * 0.42) : (s1 - s0) * 0.36,
      bow = (from, to) => (s) => mix(to, from, clamp(Math.abs(s - m) / half, 0, 1) ** 2),
      low = bow(G + 0.02, yD - 0.075),
      high = bow(G + 0.075, yD - 0.034);
    lattice(m - half, m + half, low, high, 0.08, 0.0068, 0.4, steel, [w - 0.008]);
    const list = [];
    for (let s = m - half; s <= m + half + 0.001; s += (2 * half) / 14) if (yD - high(s) > 0.05) list.push([[s, high(s)], [s, yD - 0.02]]);
    bars('hanger', list, 0.0062, [w - 0.008], steel, { stage: 5, order: 1.4 }, 0.0062);
    for (const k of [-1, 1]) {
      block(m + k * (half + 0.01), G + 0.07, 0.036, w + 0.02, PAL.stone, { stage: 5, order: 0.1 });
      for (let s = m + k * (half + 0.1), n = 0; k > 0 ? s < s1 - 0.05 : s > s0 + 0.05; s += k * 0.13, n++) pier(s, n);
    }
    arches = 1;
  } else if (solid) {
    // a wall of stone with round openings
    const known = b.piers.map(S).filter((s) => s > s0 + 0.03 && s < s1 - 0.03).sort((p, q) => p - q),
      ends = [s0, ...known, s1],
      steps = ends.slice(1).map((s, i) => s - ends[i]).sort((p, q) => p - q),
      even = !b.arches && known.length > 1 && steps[steps.length - 1] < 2.2 * steps[steps.length >> 1],
      n = even ? 0 : b.arches || clamp(Math.round(((s1 - s0) * R) / clamp(b.length / 9, 14, 40)), 1, 13),
      side = b.arches === 1 && b.main ? Math.max(0.045, (s1 - s0 - b.main / R) / 2) : 0.045,
      a = s0 + side,
      z = s1 - side,
      feet = even ? [a, ...known, z] : Array.from({ length: n + 1 }, (_, i) => mix(a, z, i / n)),
      open = feet.slice(1).map((f, i) => ({ s: (f + feet[i]) / 2, r: (f - feet[i]) / 2 - Math.min(0.02, (f - feet[i]) * 0.14) }));
    lengths(s0, s1, many, (p, q, i) => {
      const last = i === many - 1;
      M(
        'wall',
        (s, y, d) => {
          let v = extrude(Math.max(Math.abs(d) - w + 0.004, i ? -1 : p - s, last ? s - q : -1), y - (yD - 0.012 + G - 0.03) / 2, (yD - 0.012 - G + 0.03) / 2, 0.006);
          for (const o of open) {
            const h = Math.min(o.r * 1.02, deck - 0.03);
            v = smax(v, -(hyp((s - o.s) / o.r, (y - G + 0.012) / (h + 0.012)) - 1) * Math.min(o.r, h), 0.006);
          }
          return v + lumps(s, y, d) * 0.9;
        },
        [i ? p : p - 0.02, G - 0.04, -w - 0.015, last ? q + 0.02 : q + 0.0092, yD + 0.005, w + 0.015],
        0.0088,
        stone,
        { stage: 5, order: 0.6 + i * 0.3 },
      );
    });
    // the pointed foot of each pier turns the water aside
    feet.slice(1, -1).forEach((f, i) => {
      for (const k of [-1, 1])
        M('pier', (s, y, d) => extrude((Math.abs(s - f) + Math.max(0, k * d - w + 0.006) * 0.9 - 0.02) * 0.75, y - G - deck * 0.27, deck * 0.3, 0.006) + lumps(s, y, d) * 0.6 + (k * d < w - 0.03 ? 1 : 0), [f - 0.04, G - 0.03, k > 0 ? w - 0.03 : -w - 0.05, f + 0.04, G + deck * 0.6 + 0.01, k > 0 ? w + 0.05 : -w + 0.03], 0.0085, PAL.stone, { stage: 5, order: 1 + i * 0.1 });
    });
    arches = open.length;
  }
  if (b.form === 'float') {
    // a road on boxes that swim
    const n = Math.max(2, Math.round((s1 - s0) / 0.2));
    for (let i = 0; i < n; i++) {
      const c = mix(s0, s1, (i + 0.5) / n);
      M('pier', (s, y, d) => rbox(s - c, y - (yD + 0.012) / 2, d, 0.062, (yD - 0.012) / 2, w + 0.035, 0.01) + lumps(s, y, d), [c - 0.08, 0, -w - 0.055, c + 0.08, yD, w + 0.055], 0.0088, PAL.stone, { stage: 5, order: 0.4 + i * 0.1 });
    }
    arches = n;
  }
  // ---------- shops on the bridge ----------
  if (b.form === 'shops') {
    const h = clamp(6.5 / R, 0.085, 0.16),
      [a, z] = [mix(s0, s1, hump ? 0.13 : 0.06), mix(s0, s1, hump ? 0.87 : 0.94)],
      n = Math.max(4, 2 * Math.round((z - a) / 0.22) + (hump ? 1 : 0)),
      half = (z - a) / n / 2,
      [mid, deep] = [w * 0.62, Math.max(0.03, w * 0.32)],
      tints = hump ? [stone] : ['#e2b45f', '#d99a5b', '#ecd08e', '#c98a5e', '#e8c9a0'];
    for (let i = 0; i < n; i++)
      for (const k of [-1, 1]) {
        const c = a + (2 * i + 1) * half,
          gate = hump && i === n >> 1,
          high = h * (gate ? 1.35 : hump ? 0.8 : rand.range(0.82, 1.12)),
          o = { stage: 5, order: 2.5 + i * 0.12 },
          face = (stage) => ({ stage, order: 2 + i * 0.1 });
        M('wall', (s, y, d) => rbox(s - c, y - yD - high / 2, d - k * mid, half - 0.002, high / 2 + 0.012, deep, 0.006) + lumps(s, y, d) * 0.6, [c - half - 0.015, yD - 0.015, k * mid - deep - 0.02, c + half + 0.015, yD + high + 0.025, k * mid + deep + 0.02], 0.0078, rand.pick(tints), o);
        M(
          'roof',
          (s, y, d) => smax(Math.max((y - yD - high - 0.008) * 0.84 + (Math.abs(d - k * mid) - deep - 0.012) * 0.54 , yD + high - 0.004 - y), Math.abs(s - c) - half - 0.003, 0.005) + lumps(s, y, d) * 0.5,
          [c - half - 0.02, yD + high - 0.02, k * mid - deep - 0.04, c + half + 0.02, yD + high + 0.75 * deep + 0.04, k * mid + deep + 0.04],
          0.0076,
          hump ? '#cf8a5f' : '#c4704c',
          face(6),
        );
        // an arcade on the outside, and lit windows
        const [x, zz] = place(c, k * (mid + deep + 0.001)),
          { t } = at(c),
          turn = Math.atan2(-t[1] * k, t[0] * k),
          r = Math.min(half * 0.5, 0.02);
        add('pane', put(shape(`shop${r.toFixed(3)}`, (x, y, z) => extrude(y > 0.012 ? hyp(x, y - 0.012) - r : Math.max(Math.abs(x) - r, -0.022 - y), z, 0.006, 0.003), [-r - 0.01, -0.035, -0.012, r + 0.01, r + 0.025, 0.012], 0.0045), [x, top(c) + high * (hump ? 0.46 : 0.62), zz], turn), hump ? '#6d5b52' : PAL.glass, { ...face(7), gloss: hump ? 0 : 0.5 });
      }
    guess.push('The little shops on it');
  }
  // ---------- beams of steel ----------
  if (b.kind === 'truss') {
    lattice(s0 + 0.03, s1 - 0.03, () => yD + 0.004, () => yD + 0.115, 0.1, 0.0068, 1, steel, [legs]);
    const n = Math.max(2, Math.round((s1 - s0) / 0.2));
    for (let i = 0; i <= n; i++) {
      const s = mix(s0 + 0.035, s1 - 0.035, i / n);
      M('truss', (a, y, d) => rbox(a - s, y - yD - 0.115, d, 0.006, 0.0062, legs, 0.004), [s - 0.02, yD + 0.095, -legs - 0.02, s + 0.02, yD + 0.135, legs + 0.02], 0.006, steel, { stage: 6, order: 2 + i * 0.05 });
    }
  }
  if (b.kind === 'cantilever') {
    // each tower holds two arms that reach half way to the next one
    towers.forEach((t, i) => {
      const arm = (k) => (towers[i + k] ? Math.abs(towers[i + k].s - t.s) / 2 - 0.01 : Math.min(k < 0 ? t.s - s0 : s1 - t.s, longest / 2) - 0.02),
        [l, r] = [arm(-1), arm(1)],
        f = (s) => clamp(1 - Math.abs(s - t.s) / (s < t.s ? l : r), 0, 1),
        high = (s) => mix(yD + 0.02, t.y, f(s) ** 0.85),
        low = (s) => mix(yD - 0.035, G + 0.05, f(s) ** 0.8);
      for (const k of [-1, 1]) {
        const reach_ = k < 0 ? l : r;
        if (reach_ > 0.05) lattice(k < 0 ? t.s - reach_ : t.s, k < 0 ? t.s : t.s + reach_, low, high, 0.092, 0.0082, 1 + i * 0.4, steel, [w * 0.8]);
      }
      bars('tower', [[[t.s, G + 0.04], [t.s, t.y]]], 0.0145, [w * 0.8], steel, { stage: 5, order: 0.6 + i * 0.3 });
      block(t.s, G + 0.06, 0.05, w + 0.03, PAL.stone, { stage: 5, order: 0.1 + i * 0.3 });
    });
  }

  // ---------- piers and ends ----------
  let piers = 0;
  const free = (s) => towers.every((t) => Math.abs(t.s - s) > 0.11) && (!carried || s < towers[0]?.s || s > towers[towers.length - 1]?.s);
  if (!arches && (b.piers.length || !towers.length || carried)) {
    let list = b.piers.map(S).filter((s) => s > s0 + 0.05 && s < s1 - 0.05 && free(s));
    const close = [];
    for (const s of list.sort((p, q) => p - q)) if (!close.length || s - close[close.length - 1] > 0.09) close.push(s);
    list = close;
    if (!list.length && !carried) {
      const n = clamp(Math.round((s1 - s0) / 0.36), 1, 6);
      list = Array.from({ length: n }, (_, i) => mix(s0, s1, (i + 1) / (n + 1)));
    }
    list.forEach(pier);
    piers = list.length;
  }
  for (const [s, k] of [[s0, 1], [s1, -1]]) {
    const [x, z] = place(s, 0);
    // a bridge that ends on the base stands on a block of stone. One that goes on is cut at the rim, over water or on its last pier
    if (water && water.at(x, z) < -0.02 && (k > 0 ? s0 : Ls - s1) > 0.03) continue;
    if (b.form !== 'float') block(s + k * 0.03, yD - 0.02, 0.028, w + 0.004, solid ? stone : PAL.stone, { stage: 5, order: 0.1 }, 0.008);
  }

  // ---------- a little life ----------
  const afloat = [];
  const c = clamp(w * 1.15, 0.05, 0.105),
    n = clamp(Math.round((s1 - s0) * 3), 2, 6);
  if (b.rail) {
    // a short train, a little left of the middle
    const len = 0.105,
      from = mix(s0, s1, 0.32);
    for (let i = 0; i < 4 && from + (i + 1) * (len + 0.01) < s1 - 0.05; i++) {
      const m = from + i * (len + 0.01) + len / 2,
        o = { stage: 8, order: 8 + i * 0.15 },
        box = [m - len / 2 - 0.012, yD + 0.004, -0.035, m + len / 2 + 0.012, yD + 0.08, 0.035];
      M('tram', (s, y, d) => rbox(s - m, y - yD - 0.038, d, len / 2, 0.023, 0.0195, 0.009) + lumps(s, y, d) * 0.4, box, 0.006, i ? '#c9503f' : '#3f6f8f', o);
      M('tram', (s, y, d) => Math.max(rbox(s - m, y - yD - 0.044, d, len / 2 - 0.012, 0.0075, 0.0212, 0.003), 0.004 - Math.abs((((s - m) / 0.026) % 1 + 1.5) % 1 - 0.5) * 0.026), box, 0.0052, PAL.trim, o);
    }
    guess.push('The train');
  }
  if (b.foot)
    for (let i = 0; i < 7; i++) {
      const s = mix(s0 + 0.1, s1 - 0.1, (i + rand.range(0.2, 0.8)) / 7),
        [x, z] = place(s, w * rand.range(-0.5, 0.5) * (b.form === 'shops' ? 0.3 : 1));
      person([x, top(s) + 0.004, z], clamp(28 / R, 0.7, 1.1), i, { stage: 8, order: 8 + i * 0.15 });
    }
  for (let i = 0; i < n && !b.foot && !b.rail; i++) {
    const s = mix(s0 + 0.1, s1 - 0.1, (i + rand.range(0.25, 0.75)) / n);
    if (towers.some((t) => Math.abs(t.s - s) < 0.07)) continue;
    const k = i % 2 ? -1 : 1,
      [x, z] = place(s, k * w * 0.46),
      { t } = at(s),
      a = Math.atan2(t[0], t[1]) + (k > 0 ? 0 : Math.PI),
      o = { stage: 8, order: 8 + i * 0.15 };
    add('car', put(shape('cb', (x, y, z) => smin(rbox(x, y - 0.2, z, 0.2, 0.12, 0.46, 0.1), rbox(x, y - 0.33, z - 0.02, 0.17, 0.13, 0.24, 0.09), 0.06) + lumps(x * 0.2, y * 0.2, z * 0.2) * 5, [-0.3, 0, -0.55, 0.3, 0.55, 0.55], 0.034), [x, top(s) + 0.004, z], a, c), rand.pick(['#e9b44c', '#5b9bb5', '#f3e3c3', '#5c9a6b']), o);
    add('car', put(shape('cw', (x, y, z) => Math.max(hyp(y - 0.1, Math.abs(z) - 0.27) - 0.1, Math.abs(Math.abs(x) - 0.175) - 0.05) - 0.012, [-0.3, -0.05, -0.45, 0.3, 0.25, 0.45], 0.034), [x, top(s) + 0.004, z], a, c), '#3d3a40', o);
    add('car', put(shape('cg', (x, y, z) => rbox(x, y - 0.36, z - 0.02, 0.186, 0.055, 0.2, 0.03), [-0.25, 0.25, -0.3, 0.25, 0.48, 0.3], 0.03), [x, top(s) + 0.004, z], a, c), PAL.glass, { ...o, gloss: 0.5 });
  }

  if (water) {
    let boats = 0;
    for (let k = 0; k < 200 && boats < 3; k++) {
      const x = rand.range(-0.8, 0.8),
        z = rand.range(-0.5, 0.86),
        size = 0.8 + 0.25 * rand();
      if (hyp(x, z) > 0.86 || water.at(x, z) > -0.07 || Math.min(...path.map((p) => hyp(p[0] - x, p[1] - z))) < w + 0.13 || afloat.some((p) => hyp(p[0] - x, p[1] - z) < 0.4)) continue;
      afloat.push([x, z]);
      sailboat({ add, put, shape, PAL }, [x, 0.043, z], rand.range(-0.5, 0.5) + (boats % 2 ? Math.PI : 0), size, ['#d8574a', '#e9b44c', '#4d79b5'][boats++]);
    }
    if (boats) guess.push('The boats');
  }

  // ---------- what is real ----------
  const KIND = { suspension: 'A suspension bridge', cable: 'A bridge on straight cables', cantilever: 'A bridge on three-cornered arms', arch: 'An arch bridge', truss: 'A bridge of steel beams', beam: 'A plain bridge on piers' },
    { known } = b,
    m = (v) => `${Math.round(v).toLocaleString('en')} m`;
  (known.kind ? real : guess).push(known.kind ? KIND[b.kind] : `What kind of bridge it is: ${KIND[b.kind].replace(/^An? /, 'a ').toLowerCase()}`);
  if (b.towers.length) {
    if (known.stands) real.push(`Where its ${b.towers.length > 1 ? `${b.towers.length} towers stand` : 'tower stands'}`);
    else if (!b.typed.some((t) => /span/.test(t))) guess.push('Where the towers stand');
    if (known.top) real.push(`The height of the towers, ${m(known.top)}`);
    else if (!b.typed.some((t) => /towers/.test(t))) guess.push('How high the towers are, from the length of the bridge');
  }
  if (known.deck) real.push(`The height of the road, ${m(b.deck)}`);
  else if (!b.typed.some((t) => /road/.test(t))) guess.push('How high the road is');
  if (known.color) real.push('The color, softened a little');
  else if (!b.typed.includes('The color')) guess.push('The color');
  if (arches > 1 && solid) guess.push('How many arches it has');
  if (piers && !b.piers.length) guess.push('Where the piers stand');
  guess.push('The cars');
  real.unshift(`The line of the bridge, ${m(b.length)} long and ${m(b.width)} wide`);
  return { deck: yD, w, place, s0, s1, typed: b.typed.map((t) => `${t}, from published facts`) };
}

/** A small boat under sail. `size` 1 is about a tenth of the base long. */
export function sailboat({ add, put, shape, PAL }, at, turn, size, color) {
  const o = { stage: 8, order: 9 },
    piece = (key, f, box, h, c, more) => add('boat', put(shape(`boat-${key}`, f, box, h), at, turn, size), c, { ...o, ...more });
  piece(
    'hull',
    (x, y, z) => {
      const half = 0.021 * Math.sqrt(Math.max(0, 1 - (x / 0.062) ** 2)) + 0.002;
      return smax((Math.abs(z) - half * mix(0.55, 1, clamp((y + 0.01) / 0.03, 0, 1))) * 0.8, Math.max(y - 0.019, -0.012 - y), 0.006) + lumps(x, y, z) * 0.3;
    },
    [-0.075, -0.025, -0.035, 0.075, 0.03, 0.035],
    0.0055,
    color,
  );
  piece('mast', (x, y, z) => capsule(x, y, z, [0.006, 0.01, 0], [0.006, 0.128, 0], 0.0038), [-0.01, 0, -0.012, 0.022, 0.14, 0.012], 0.0045, PAL.trunk);
  piece(
    'sail',
    (x, y, z) => {
      // two sails, a large one behind the mast and a small one in front
      const v = clamp((y - 0.032) / 0.088, 0, 1),
        main = Math.max(-0.002 - x - 0.046 * (1 - v), x + 0.0) ,
        jib = Math.max(0.013 - x, x - 0.013 - 0.036 * (1 - v)),
        belly = 0.008 * Math.sin(Math.PI * clamp(v, 0, 1));
      return smax(Math.min(main, jib) * 0.85, Math.max(Math.abs(z - belly) - 0.0045, y - 0.12, 0.03 - y), 0.003);
    },
    [-0.06, 0.02, -0.015, 0.06, 0.13, 0.022],
    0.005,
    '#fbf1df',
  );
}
