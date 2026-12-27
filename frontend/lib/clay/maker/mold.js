// Molds the main building from a look card: a short description that a person, a photo reader or a map can write.
// The map gives the outline. The look card gives the roof, the openings, the colours and the special features.
import { clamp, mix, hyp, smooth, smin, smax, lumps, sphere, capsule, rbox, extrude, mesh, Field, inside, segDist, area } from './sdf.js';

const PITCH = { low: 0.3, medium: 0.55, steep: 0.95 };
const FLOOR = { house: 2.9, apartments: 3.1, shop: 3.8, office: 3.7, church: 4.2, public: 4, industrial: 4.2, other: 3.3 };
const WEIGHT = { G: 3.6, w: 1, s: 0.9, a: 1, ww: 1.7, aa: 1.7, www: 2.4, W: 2.1, WW: 3.2, d: 1.15, D: 1.7, g: 2.2, o: 0.8, '-': 1 };

/** "2w d 2w" -> ['w','w','d','w','w'] */
export const tokens = (row) =>
  String(row || '')
    .trim()
    .split(/\s+/)
    .flatMap((t) => {
      const m = t.match(/^(\d*)(www|ww|aa|WW|[wsaWdDgGo-])$/);
      return m ? Array(Math.min(+m[1] || 1, 24)).fill(m[2]) : [];
    });

/** Rows pressed into a wall with a tool: siding, shingles or bricks. @returns (y) => how deep the tool went in at that height */
export const pressed = (material) => {
  const rows = { siding: 0.034, shingle: 0.042, brick: 0.03 }[material] || 0;
  return (y) => {
    if (!rows) return 0;
    const k = (((y / rows) % 1) + 1) % 1;
    return material === 'brick' ? (k < 0.16 ? 0.0028 : 0) : (k - 0.5) * 0.0062;
  };
};

/** A flag on a pole, at a place on the ground. It flies a little to the side of the direction A. */
export function flagAt({ add, put, shape, PAL, G }, x, z, A) {
  const o = { stage: 8, order: 5 };
  add(
    'flag',
    put(
      shape(
        'pole',
        (X, Y, Z) =>
          Math.min(capsule(X, Y, Z, [0, -0.02, 0], [0, 0.4, 0], 0.0085), sphere(X, Y - 0.41, Z, 0.016), rbox(X, Y, Z, 0.03, 0.012, 0.03, 0.006)) +
          lumps(X, Y, Z) * 0.4,
        [-0.05, -0.04, -0.05, 0.05, 0.44, 0.05],
        0.0072,
      ),
      [x, G, z],
    ),
    PAL.trim,
    o,
  );
  add(
    'flag',
    put(
      shape(
        'cloth',
        (X, Y, Z) => rbox(X - 0.07, Y - 0.345, Z - Math.sin(X * 42) * 0.011 * (X / 0.14), 0.066, 0.042, 0.0055, 0.005) * 0.8,
        [-0.01, 0.28, -0.03, 0.16, 0.41, 0.03],
        0.0062,
      ),
      [x, G, z],
      A - 0.35,
    ),
    '#d8574a',
    { ...o, order: 5.3 },
  );
}

export function mold(look, kit) {
  const { add, put, shape, PAL, tone, rand, G, S, R, ring, front, neighbours, heightM, windowAt, font } = kit;
  const col = (c, d) => tone(c) || d;
  // ---------- a frame that faces the street: u to the right, v towards you ----------
  const f = front,
    r = [f[1], -f[0]],
    A = Math.atan2(f[0], f[1]);
  const U = (x, z) => x * r[0] + z * r[1],
    V = (x, z) => x * f[0] + z * f[1],
    W = (u, v) => [u * r[0] + v * f[0], u * r[1] + v * f[1]];
  const us = ring.map((p) => U(...p)),
    vs = ring.map((p) => V(...p)),
    u0 = Math.min(...us),
    u1 = Math.max(...us),
    v0 = Math.min(...vs),
    v1 = Math.max(...vs);
  const house = look.type === 'house',
    type = FLOOR[look.type] ? look.type : 'other',
    floors = clamp(Math.round(look.floors || 2), 1, 60);
  const porch = look.porch && look.porch.kind !== 'none' ? look.porch : null,
    deep = clamp((2.3 / R) * 1.1, 0.1, (v1 - v0) * 0.28),
    full = porch?.kind === 'full';
  const cutHalf = (poly, a, b, c) => {
    const o = [];
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length],
        d = a * p[0] + b * p[1] - c,
        e = a * q[0] + b * q[1] - c;
      if (d <= 0) o.push(p);
      if ((d < 0 && e > 0) || (d > 0 && e < 0)) o.push([mix(p[0], q[0], d / (d - e)), mix(p[1], q[1], d / (d - e))]);
    });
    return o;
  };
  // a full porch stands on the front strip of the outline, so the walls start behind it
  // map outlines include porches and steps. The longest stretch of front wall tells where the house itself starts
  let wallV = v1;
  {
    const run = [];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length],
        du = Math.abs(U(...q) - U(...p)),
        dv = Math.abs(V(...q) - V(...p));
      if (du > dv * 3 && (V(...p) + V(...q)) / 2 > (v0 + v1) / 2) run.push([(V(...p) + V(...q)) / 2, du]);
    });
    const sum = (v) => run.reduce((s, q) => s + (Math.abs(q[0] - v) < 0.035 ? q[1] : 0), 0);
    for (const [v] of run) if (sum(v) > sum(wallV) * 1.15) wallV = v;
  }
  const vf = full ? (v1 - wallV > 0.06 && v1 - wallV < 0.32 ? wallV : v1 - deep) : house && porch ? wallV : v1,
    body = vf < v1 - 1e-4 ? cutHalf(ring, f[0], f[1], vf) : ring,
    F = new Field([[body]], 0.007, 0.16, 0.009);
  const bu = body.map((p) => U(...p)),
    a0 = Math.min(...bu),
    a1 = Math.max(...bu),
    cu = (a0 + a1) / 2,
    cv = (v0 + vf) / 2,
    hw = (a1 - a0) / 2,
    hd = (vf - v0) / 2;
  // the front wall at any u: the outline is rarely a straight line
  const frontV = (u, lim = -9) => {
    let best = null;
    body.forEach((p, i) => {
      const q = body[(i + 1) % body.length],
        a = U(...p),
        b = U(...q);
      if ((a <= u && b > u) || (b <= u && a > u)) {
        const v = mix(V(...p), V(...q), (u - a) / (b - a));
        if (v > lim && (best == null || v > best)) best = v;
      }
    });
    return best ?? vf;
  };

  // ---------- heights ----------
  const flat = !look.roof || look.roof.form === 'flat',
    rf = look.roof || {},
    raise = clamp((look.steps ?? (house ? 3 : 0)) * 0.17, 0, 1.6) * S;
  const guess = floors * FLOOR[type],
    wallM = flat && heightM && heightM > guess * 0.55 && heightM < guess * 1.9 ? heightM : guess;
  const y0 = G + raise,
    H = clamp(wallM * S, 0.16, 1.5),
    y1 = y0 + H,
    crown = flat && rf.cornice ? (rf.cornice.size === 'heavy' ? 0.075 : 0.03) : 0,
    fh = (H - crown) / floors,
    st = { stage: 5, order: 0 };
  const wallC = col(look.wall?.color, '#e7c7a0'),
    trimC = col(look.trim, PAL.trim),
    roofC = col(rf.color, '#7c4a4a'),
    baseN = look.wall?.base ? clamp(look.wall.base.floors || 1, 0.3, floors) : 0;

  // ---------- roof: one height for every point, then walls and tiles both follow it ----------
  const eave = flat ? 0 : ({ none: 0.008, normal: 0.028, wide: 0.055 }[rf.eaves] ?? 0.028),
    side = rf.faces !== 'front',
    across = side ? hd : hw;
  const D = flat
      ? 0
      : Math.min(clamp(PITCH[rf.pitch] ?? 0.55, 0.2, 1) * across * (rf.form === 'gambrel' ? 1.15 : 1), (house ? 4.4 : 9) * S),
    g = (look.gables || []).slice(0, 4).map((q) => {
      const w = clamp((q.width ?? 0.35) * hw, 0.07, hw);
      return { u: cu + (clamp(q.at ?? 0.5, 0, 1) * 2 - 1) * Math.max(0, hw - w * 0.9), w, h: w * Math.max(0.72, PITCH[rf.pitch] ?? 0.55) };
    });
  const main = (u, v) => {
    const x = Math.abs(u - cu),
      z = Math.abs(v - cv),
      t = clamp(side ? 1 - z / hd : 1 - x / hw, -0.4, 1);
    switch (rf.form) {
      case 'gable':
        return D * t;
      case 'hip':
        return Math.min(D, D * Math.min((hw - x) / across, (hd - z) / across, 1));
      case 'pyramid':
        return D * Math.min((hw - x) / hw, (hd - z) / hd);
      case 'gambrel':
        return D * (t < 0.36 ? (t / 0.36) * 0.66 : 0.66 + ((t - 0.36) / 0.64) * 0.34);
      case 'mansard': {
        const e = Math.min(hw - x, hd - z) / Math.min(hw, hd);
        return D * (e < 0.25 ? (e / 0.25) * 0.85 : 0.85 + (e - 0.25) * 0.2);
      }
      case 'shed':
        return D * clamp(side ? (vf - v) / (2 * hd) : (u - a0) / (2 * hw), -0.1, 1.1);
      case 'butterfly':
        return D * 0.6 * (x / hw);
      case 'dome':
        return Math.min(hw, hd) * Math.sqrt(Math.max(0, 1 - (x / hw) ** 2 - (z / hd) ** 2));
      default:
        return 0;
    }
  };
  const P = (u, v) => {
    let h = main(u, v);
    for (const q of g) if (v > cv - hd * 0.2) h = Math.max(h, q.h * (1 - Math.abs(u - q.u) / q.w));
    return h;
  };
  const K = (u, v) => {
    const e = 0.012,
      a = P(u + e, v) - P(u - e, v),
      b = P(u, v + e) - P(u, v - e);
    return 1 / Math.sqrt(1 + (a * a + b * b) / (4 * e * e));
  };
  const box = (F_, y, Y, o) => [F_.box[0] - o, y, F_.box[1] - o, F_.box[2] + o, Y, F_.box[3] + o],
    topD = Math.max(D, rf.form === 'dome' ? Math.min(hw, hd) : 0, ...g.map((q) => q.h), 0);
  // siding, shingles and bricks: rows pressed in with a tool
  const press = pressed(look.wall?.material),
    // flat stones in rows, each one a little thicker or thinner than the next
    stones = (x, y, z) => {
      const i = Math.floor(y / 0.026),
        k = y / 0.026 - i,
        q = (x + z * 0.93) / 0.062 + i * 0.41,
        j = Math.floor(q),
        t = Math.abs(Math.sin(i * 12.9 + j * 78.2) * 43758.5) % 1;
      return (Math.min(k, 1 - k) * 0.026 < 0.0032 || Math.min(q - j, 1 - q + j) * 0.062 < 0.0032 ? 0.0052 : 0) - t * 0.0055;
    };
  const wallAt = (yA, yB, top, stone) => (x, y, z) => {
    const p = F.at(x, z),
      u = U(x, z),
      v = V(x, z),
      cap = top ? y - (y1 + (flat ? 0 : P(u, v) - 0.012)) : y - yB;
    return smax(smax(p, cap * (flat || !top ? 1 : Math.abs(cap) < 0.14 ? K(u, v) : 0.5), 0.016), yA - y, 0.006) + (stone ? stones(x, y, z) : press(y)) + lumps(x, y, z);
  };
  const split = y0 + fh * baseN;
  if (baseN && baseN < floors) {
    add(
      'wall',
      mesh(wallAt(G - 0.01, split, false, look.wall.base.material === 'stone'), box(F, G - 0.03, split + 0.03, 0.04), 0.0105),
      col(look.wall.base.color, PAL.stone),
      st,
    );
    add('wall', mesh(wallAt(split, 0, true), box(F, split - 0.03, y1 + topD + 0.04, 0.04), 0.0105, flat ? 1.35 : 2.6), wallC, {
      ...st,
      order: 0.6,
    });
  } else
    add(
      'wall',
      mesh(wallAt(raise > 0.02 ? y0 - 0.004 : G - 0.01, 0, true), box(F, G - 0.03, y1 + topD + 0.04, 0.04), 0.0105, flat ? 1.35 : 2.6),
      baseN ? col(look.wall.base.color, wallC) : wallC,
      st,
    );
  if (raise > 0.02 || !house)
    add(
      'plinth',
      mesh(
        (x, y, z) => extrude(F.at(x, z) - 0.012, y - (G + y0 + 0.006) / 2, Math.max(0.012, (y0 - G) / 2 + 0.006), 0.008) + lumps(x, y, z),
        box(F, G - 0.02, y0 + 0.03, 0.05),
        0.0095,
      ),
      PAL.stone,
      { ...st, order: -1 },
    );
  const ringBand = (kind, y, half, out, c, o = {}) =>
    add(
      kind,
      mesh(
        (x, Y, z) => {
          const p = F.at(x, z) - out;
          return smax(extrude(p, Y - y, half, Math.min(half, 0.009) * 0.9), -(p + 0.05), 0.006) + lumps(x, Y, z) * 0.6;
        },
        box(F, y - half - 0.02, y + half + 0.02, out + 0.04),
        0.0088,
      ),
      c,
      { stage: 6, order: 1, ...o },
    );
  for (const b of (look.wall?.bands || []).slice(0, 4))
    ringBand('trim', y0 + H * clamp(b.at ?? 0.5, 0.02, 0.98), clamp(b.size ?? 0.05, 0.02, 0.12) * H * 0.5, 0.005, col(b.color, trimC));
  if (flat) {
    const big = rf.cornice?.size === 'heavy',
      cc = col(rf.cornice?.color, trimC);
    if (rf.cornice) {
      ringBand('trim', y1 - (big ? 0.028 : 0.01), big ? 0.03 : 0.015, big ? 0.03 : 0.012, cc);
      if (big) ringBand('trim', y1 - 0.078, 0.012, 0.012, cc, { order: 0.8 });
    } else ringBand('trim', y1, 0.013, 0.004, trimC);
    add(
      'roof',
      mesh(
        (x, y, z) => extrude(F.at(x, z) + 0.03, y - y1 + 0.004, 0.014, 0.008) + lumps(x, y, z),
        box(F, y1 - 0.03, y1 + 0.03, 0.02),
        0.011,
      ),
      col(rf.color, '#a79f98'),
      { stage: 6, order: 0 },
    );
  } else {
    const T = 0.017;
    add(
      'roof',
      mesh(
        (x, y, z) => {
          const u = U(x, z),
            v = V(x, z),
            p = F.at(x, z) - eave,
            top = y - y1 - P(u, v) - 0.004,
            k = Math.abs(top) < 0.12 ? K(u, v) : 0.5,
            w = ((((y - y1) / 0.04) % 1) + 1) % 1;
          return smax(smax((Math.abs(top) - T) * k + (w - 0.5) * 0.007, p, 0.012), -9, 0.01) + lumps(x, y, z);
        },
        box(F, y1 - 0.12 - eave * 1.4, y1 + topD + 0.06, eave + 0.03),
        0.0095,
        2.6,
      ),
      roofC,
      { stage: 6, order: 1 },
    );
    // a coil of trim under the edge of the roof
    add(
      'trim',
      mesh(
        (x, y, z) => {
          const p = F.at(x, z) - eave - 0.002,
            u = U(x, z),
            v = V(x, z),
            t = y - y1 - P(u, v) + 0.02;
          return hyp(p, t * (Math.abs(p) < 0.06 ? K(u, v) : 0.5)) - 0.0105 + lumps(x, y, z) * 0.4;
        },
        box(F, y1 - 0.16 - eave * 1.4, y1 + topD + 0.03, eave + 0.03),
        0.0085,
        2.6,
      ),
      trimC,
      { stage: 6, order: 1.4 },
    );
  }

  // ---------- openings ----------
  const o7 = (o) => ({ stage: 7, order: o }),
    frameC = col(look.window?.frame, trimC) === wallC ? PAL.trim : col(look.window?.frame, trimC),
    doorC = col(look.door?.color, PAL.door[0]),
    lit = 0.14;
  const doorAt = (u, v, y, h, w, dbl, o) => {
    const [x, z] = W(u, v),
      b = [-w - 0.04, -h - 0.03, -0.035, w + 0.04, h + 0.04, 0.05],
      key = `${w.toFixed(3)}${h.toFixed(3)}`;
    add(
      'frame',
      put(
        shape(
          'mf' + key,
          (X, Y, Z) => extrude(Math.max(Math.abs(X) - w - 0.012, Math.abs(Y) - h - 0.012), Z, 0.016, 0.007) + lumps(X, Y, Z) * 0.5,
          b,
          0.0065,
        ),
        [x, y, z],
        A,
      ),
      frameC,
      o,
    );
    add(
      'door',
      put(
        shape(
          'md' + key + dbl,
          (X, Y, Z) => {
            let d = extrude(Math.max(Math.abs(X) - w, Math.abs(Y) - h), Z - 0.008, 0.016, 0.008);
            if (dbl) d = smax(d, -(hyp(X, Z - 0.026) - 0.004), 0.003);
            return d + lumps(X, Y, Z) * 0.5;
          },
          b,
          0.0058,
        ),
        [x, y, z],
        A,
      ),
      doorC,
      o,
    );
    const [kx, kz] = W(u + w * 0.6, v + 0.028);
    add(
      'knob',
      put(
        shape('k', (X, Y, Z) => sphere(X, Y, Z, 0.006), [-0.01, -0.01, -0.01, 0.01, 0.01, 0.01], 0.0035),
        [kx, y - h * 0.1, kz],
        A,
      ),
      PAL.gold,
      { ...o, gloss: 1 },
    );
  };
  const garage = (u, v, y, h, w, o) => {
    const [x, z] = W(u, v),
      b = [-w - 0.03, -h - 0.03, -0.03, w + 0.03, h + 0.03, 0.04];
    add(
      'frame',
      put(
        mesh((X, Y, Z) => extrude(Math.max(Math.abs(X) - w - 0.01, Math.abs(Y) - h - 0.01), Z, 0.013, 0.006), b, 0.007),
        [x, y, z],
        A,
      ),
      frameC,
      o,
    );
    add(
      'door',
      put(
        mesh(
          (X, Y, Z) => {
            const q = (((Y / (h * 0.5)) % 1) + 1) % 1;
            return (
              extrude(Math.max(Math.abs(X) - w, Math.abs(Y) - h), Z - 0.006, 0.014, 0.006) + (q < 0.12 ? 0.004 : 0) + lumps(X, Y, Z) * 0.5
            );
          },
          b,
          0.006,
        ),
        [x, y, z],
        A,
      ),
      col(look.door?.garage, trimC),
      o,
    );
    if (!look.door?.panes) return;
    // a row of small windows in the top panel
    const n = w > h * 1.4 ? 4 : 2,
      pw = w / n - 0.007,
      ph = h * 0.19 - 0.003;
    for (let i = 0; i < n; i++) {
      const [px, pz] = W(u + ((i + 0.5) / n - 0.5) * 2 * (w - 0.004), v);
      add(
        'pane',
        put(
          shape(
            `gp${pw.toFixed(3)}${ph.toFixed(3)}`,
            (X, Y, Z) => rbox(X, Y, Z - 0.014, pw, ph, 0.011, 0.005) + lumps(X, Y, Z) * 0.4,
            [-pw - 0.02, -ph - 0.02, -0.01, pw + 0.02, ph + 0.02, 0.04],
            0.0055,
          ),
          [px, y + h * 0.76, pz],
          A,
        ),
        PAL.glass,
        { ...o, gloss: 0.55 },
      );
    }
  };
  const wh = (big) => clamp(fh * (big ? 0.33 : 0.29), 0.018, 0.092),
    archTop = /arch/.test(look.window?.shape || '');
  let doorU = null;
  const drives = []; // the garage doors: [u, half width]
  const open = (t, u, v, N, y, slot, k, o) => {
    // one token on a wall
    const at = (du) => {
        const [x, z] = N ? [u[0] + N[1] * du, u[1] - N[0] * du] : W(u + du, v);
        return [x, y, z];
      },
      n = N || f,
      single = clamp(Math.min(slot * 0.36, wh() * 0.78), 0.012, 0.05),
      put1 = (du, w, h, a) => windowAt(at(du), n, w, h, a, frameC, { ...o, lit });
    if (t === '-') return;
    if (t === 'd' || t === 'D') {
      if (N) return;
      const h = clamp(fh * 0.37, 0.05, 0.115),
        w = Math.min(h * (t === 'D' ? 0.78 : 0.48), slot * 0.42);
      doorU ??= u;
      return doorAt(u, v, y - wh() + 0 * h - (y - wh()) + (y0 + fh * k) + h + 0.008, h, w, t === 'D', o);
    }
    if (t === 'g' || t === 'G') {
      if (N) return;
      const w = Math.min(slot * 0.44, fh * (t === 'G' ? 1.05 : 0.55));
      drives.push([u, w]);
      return garage(u, v, (house && k === 0 ? G : y0 + fh * k) + fh * 0.36, fh * 0.35, w, o);
    }
    if (t === 'W' || t === 'WW') return put1(0, slot * 0.43, wh(true), false);
    if (t === 'o') return put1(0, wh() * 0.42, wh() * 0.42, true);
    if (t === 's') return put1(0, Math.min(wh() * 0.46, slot * 0.36), wh() * 0.6, false);
    const m = t.length,
      arch = t[0] === 'a' || archTop,
      w = clamp(Math.min((slot * 0.84) / m / 2 - 0.006, wh() * 0.78), 0.0115, 0.055);
    for (let i = 0; i < m; i++) put1((i - (m - 1) / 2) * (w * 2 + 0.017), w, wh(), arch);
  };
  const rowsF = (look.front || []).map(tokens),
    bays = (look.bays || []).slice(0, 3).map((b) => {
      const box = b.form === 'box',
        rad = box ? clamp(hw * (b.width ?? 0.36), 0.08, hw) : clamp(hw * 0.26, 0.075, 0.13),
        from = box ? clamp(Math.round(b.from || 1), 1, floors) - 1 : 0;
      return {
        ...b,
        box,
        u: cu + (clamp(b.at ?? 0.25, 0, 1) * 2 - 1) * (box ? hw - rad : hw - 0.11),
        rad,
        from,
        n: clamp(from + (b.floors || 1), from + 1, floors),
      };
    }),
    // stone or brick at both ends of the front wall
    piers = look.piers && { w: clamp((look.piers.width ?? 0.12) * hw, 0.022, hw * 0.3), n: clamp(look.piers.floors || 1, 0.3, floors) },
    tur = look.turret && { u: cu + (look.turret.at === 'left' ? -1 : 1) * (hw - 0.05), rad: clamp(hw * 0.25, 0.085, 0.15) };
  const blocked = (u, k) => bays.some((b) => k >= b.from && k < b.n && Math.abs(u - b.u) < b.rad + 0.02) || (tur && Math.abs(u - tur.u) < tur.rad + 0.03);
  for (let k = 0; k < floors; k++) {
    const row = rowsF[k] || rowsF[Math.min(k, rowsF.length - 1)] || ['w', 'w', 'w'],
      tot = row.reduce((s, t) => s + WEIGHT[t], 0),
      mrg = Math.min(0.03, hw * 0.08) + (piers && k < piers.n ? piers.w * 1.6 : 0);
    let c = a0 + mrg;
    const per = (2 * hw - 2 * mrg) / (tot || 1),
      y = y0 + (k + 0.53) * fh;
    row.forEach((t, i) => {
      const slot = per * WEIGHT[t],
        u = c + slot / 2;
      c += slot;
      if (blocked(u, k) && !/[dD]/.test(t)) return;
      open(t, u, frontV(u), null, y, slot, k, o7(k * 1.2 + i * 0.05));
    });
  }
  // the photo rarely shows the sides: give them fewer windows of the same kind
  const n = body.length,
    sgn = area(body) > 0 ? 1 : -1,
    touch = (x, z) => neighbours.some((q) => inside(q.polys, x, z)),
    sideRows = (look.side || []).map(tokens),
    wide = look.from === 'map' && type === 'public' && rowsF[0]?.includes('W'),
    typical = clamp(
      (2 * hw) /
        Math.max(
          1.5,
          (rowsF[Math.min(1, rowsF.length - 1)] || ['w', 'w', 'w']).filter((t) => t !== '-').reduce((s, t) => s + WEIGHT[t], 0),
        ),
      0.095,
      0.3,
    );
  body.forEach((p, i) => {
    const q = body[(i + 1) % n],
      L = hyp(q[0] - p[0], q[1] - p[1]);
    if (L < 0.12) return;
    const N = [(sgn * (q[1] - p[1])) / L, (-sgn * (q[0] - p[0])) / L];
    if (N[0] * f[0] + N[1] * f[1] > 0.6) return;
    if (touch((p[0] + q[0]) / 2 + N[0] * 0.04, (p[1] + q[1]) / 2 + N[1] * 0.04)) return;
    for (let k = 0; k < floors; k++) {
      const row = sideRows.length
        ? sideRows[Math.min(k, sideRows.length - 1)]
        : Array(Math.max(1, Math.floor(L / (typical * (house ? 1.8 : 1.05))))).fill(archTop && k === floors - 1 ? 'a' : wide ? 'W' : 'w');
      if (L < 0.2 && row.length > 1) continue;
      const slot = L / row.length;
      row.forEach((t, j) => {
        const m = (j + 0.5) * slot,
          pt = [mix(p[0], q[0], m / L), mix(p[1], q[1], m / L)];
        if (tur && hyp(...[0, 1].map((c) => pt[c] - W(tur.u, frontV(tur.u) - 0.04)[c])) < tur.rad + 0.04) return;
        open(
          /[dgG]/.test(t) ? 'w' : t,
          pt,
          0,
          N,
          y0 + (k + 0.53) * fh,
          Math.min(slot, typical * 1.3),
          k,
          o7(2 + k * 0.4 + j * 0.05),
        );
      });
    }
  });
  // windows in a gable end that faces the street
  const attic = tokens(look.attic || '');
  if (attic.length && !flat) {
    const peak = g.length ? { u: g[0].u, h: g[0].h } : !side ? { u: cu, h: D } : null;
    if (peak && peak.h > 0.09) {
      const h = clamp(peak.h * 0.2, 0.018, 0.05);
      let m = attic.join('').replace(/-/g, '').length;
      m = clamp(m, 1, 4);
      const w = clamp(h * 0.72, 0.012, 0.03);
      for (let i = 0; i < m; i++) {
        const u = peak.u + (i - (m - 1) / 2) * (w * 2 + 0.016),
          [x, z] = W(u, frontV(u));
        windowAt([x, y1 + peak.h * 0.36, z], f, w, h, attic[0][0] === 'a', frameC, { ...o7(4), lit });
      }
    }
  }

  // ---------- features ----------
  const awn = look.awnings;
  if (awn) {
    const row = rowsF[0] || [],
      tot = row.reduce((s, t) => s + WEIGHT[t], 0),
      per = (2 * hw - 0.05) / (tot || 1);
    let c = a0 + 0.025;
    row.forEach((t, i) => {
      const slot = per * WEIGHT[t],
        u = c + slot / 2;
      c += slot;
      if (!/W/.test(t) && !(awn.all && /[dD]/.test(t))) return;
      kit.awningAt(W(u, frontV(u)), A, slot * 0.94, y0 + fh * 0.93, col(awn.color, '#4d5f94'), awn.striped === true, {
        stage: 8,
        order: i * 0.2,
      });
    });
  }
  // a sign without a name. The ones with a name come from boards.js
  if (look.sign && !house && !kit.named) {
    const w = Math.min(hw * 0.5, 0.26),
      [x, z] = W(doorU ?? cu, frontV(doorU ?? cu) + 0.014);
    add(
      'sign',
      put(
        mesh(
          (X, Y, Z) => rbox(X, Y, Z, w, 0.026, 0.013, 0.009) + lumps(X, Y, Z) * 0.6,
          [-w - 0.02, -0.05, -0.03, w + 0.02, 0.05, 0.03],
          0.008,
        ),
        [x, y0 + fh * 1.02, z],
        A,
      ),
      col(look.sign.color, '#c0392b'),
      { stage: 8, order: 1 },
    );
  }
  const post = (u, v, ya, yb, round, c, o) => {
    const h = yb - ya,
      rad = clamp(h * 0.055, 0.011, 0.021),
      [x, z] = W(u, v);
    add(
      'column',
      put(
        shape(
          `po${h.toFixed(3)}${round}`,
          (X, Y, Z) => {
            let d = round ? Math.max(hyp(X, Z) - rad, Math.abs(Y) - h / 2) : rbox(X, Y, Z, rad, h / 2, rad, 0.005);
            d = smin(d, rbox(X, Y + h / 2 - 0.008, Z, rad + 0.006, 0.01, rad + 0.006, 0.004), 0.005);
            d = smin(d, rbox(X, Y - h / 2 + 0.008, Z, rad + 0.006, 0.01, rad + 0.006, 0.004), 0.005);
            return d + lumps(X, Y, Z) * 0.5;
          },
          [-rad - 0.03, -h / 2 - 0.02, -rad - 0.03, rad + 0.03, h / 2 + 0.02, rad + 0.03],
          0.0068,
        ),
        [x, (ya + yb) / 2, z],
        A,
      ),
      c,
      o,
    );
  };
  const slabBox = (kind, ua, ub, va, vb, ya, yb, c, o, soft = 0.009) => {
    const m = [(ua + ub) / 2, (va + vb) / 2],
      [x, z] = W(...m),
      a = (ub - ua) / 2,
      b = (vb - va) / 2,
      h = (yb - ya) / 2;
    add(
      kind,
      put(
        mesh(
          (X, Y, Z) => rbox(X, Y, Z, a, h, b, Math.min(soft, h * 0.8)) + lumps(X + m[0], Y, Z) * 0.7,
          [-a - 0.02, -h - 0.02, -b - 0.02, a + 0.02, h + 0.02, b + 0.02],
          0.0088,
        ),
        [x, (ya + yb) / 2, z],
        A,
      ),
      c,
      o,
    );
  };
  const rail = (ua, ub, v, y, c, o, h = 0.05) => {
    const L = ub - ua,
      k = Math.max(2, Math.round(L / 0.036)),
      [x, z] = W((ua + ub) / 2, v);
    if (L < 0.05) return;
    add(
      'frame',
      put(
        mesh(
          (X, Y, Z) => {
            const t = clamp(Math.round((X / L + 0.5) * k), 0, k),
              px = (t / k - 0.5) * L;
            return Math.min(capsule(X, Y, Z, [-L / 2, h, 0], [L / 2, h, 0], 0.0078), capsule(X, Y, Z, [px, 0, 0], [px, h, 0], 0.0052));
          },
          [-L / 2 - 0.02, -0.015, -0.02, L / 2 + 0.02, h + 0.02, 0.02],
          0.0062,
        ),
        [x, y, z],
        A,
      ),
      c,
      o,
    );
  };
  const steps = (u, v, half, top) => {
    const k = clamp(Math.round((top - G) / 0.026), 0, 7),
      dz = 0.03;
    if (!k) return 0;
    const [x, z] = W(u, v);
    add(
      'step',
      put(
        mesh(
          (X, Y, Z) => {
            let d = 9;
            for (let i = 0; i < k; i++) {
              const h = ((top - G) * (k - i)) / (k + 0.4) / 2;
              d = Math.min(d, rbox(X, Y - h, Z - (i * dz) / 1 - dz / 2, half, h, dz / 2 + 0.004, 0.005));
            }
            return d + lumps(X, Y, Z) * 0.6;
          },
          [-half - 0.02, -0.02, -0.02, half + 0.02, top - G + 0.03, k * dz + 0.03],
          0.0088,
        ),
        [x, G, z],
        A,
      ),
      PAL.stone,
      { stage: 7, order: 0.4 },
    );
    return k * dz;
  };
  const du = doorU ?? cu;
  let walk = frontV(du);
  if (porch) {
    const tall = porch.tall && floors > 1,
      half = full ? hw - 0.012 : clamp(hw * (porch.width ?? 0.36), 0.085, hw),
      pu = full ? cu : clamp(du, a0 + half, a1 - half),
      base = full ? vf : frontV(pu),
      dp = full ? deep : clamp(deep * 0.85, 0.09, 0.15),
      pv = base + dp,
      yt = tall ? y1 - 0.02 : y0 + fh * 0.93,
      pc = col(porch.color, trimC),
      k = clamp(porch.columns || (full ? 4 : 2), 2, 8),
      o = { stage: 7, order: 1.6 };
    slabBox(
      'plinth',
      pu - half,
      pu + half,
      base - 0.02,
      pv,
      G - 0.005,
      Math.max(y0, G + 0.02),
      full ? col(porch.base, PAL.stone) : PAL.stone,
      { stage: 5, order: 0.8 },
    );
    for (let i = 0; i < k; i++) {
      let q = pu - half + 0.022 + ((2 * half - 0.044) * i) / (k - 1);
      if (Math.abs(q - du) < 0.05) q += q < du ? -0.045 : 0.045;
      post(q, pv - 0.022, Math.max(y0, G + 0.02), yt, porch.style !== 'square', pc, { ...o, order: 1.6 + i * 0.1 });
    }
    if (porch.rail !== false && full) {
      rail(pu - half + 0.02, du - 0.065, pv - 0.022, y0, pc, { ...o, order: 2.2 });
      rail(du + 0.065, pu + half - 0.02, pv - 0.022, y0, pc, { ...o, order: 2.3 });
    }
    slabBox('trim', pu - half - 0.012, pu + half + 0.012, base - 0.03, pv + 0.008, yt - 0.006, yt + 0.028, pc, { stage: 7, order: 2.6 });
    if (porch.top === 'balcony' || porch.top === 'flat') {
      if (porch.top === 'balcony') rail(pu - half + 0.01, pu + half - 0.01, pv - 0.012, yt + 0.028, pc, { ...o, order: 3 });
    } else {
      // its own little roof
      const gab = porch.top === 'gable',
        rise = gab ? half * 0.6 : clamp(dp * 0.42, 0.035, 0.075),
        e = 0.028,
        [x, z] = W(pu, base),
        kk = gab ? 0.84 : 0.9;
      add(
        'roof',
        put(
          mesh(
            (X, Y, Z) => {
              const t = gab
                  ? rise * (1 - Math.abs(X) / (half + e))
                  : rise * clamp(Math.min(1 - Z / (dp + e), (half + e - Math.abs(X)) / (dp + e)), -0.1, 1),
                q = Math.max(Math.abs(X) - half - e, Z - dp - e, -Z - 0.02);
              return smax(smax((Y - t - 0.016) * kk, q, 0.012), -Y, 0.008) + lumps(X, Y, Z);
            },
            [-half - e - 0.03, -0.02, -0.05, half + e + 0.03, rise + 0.05, dp + e + 0.03],
            0.0092,
          ),
          [x, yt + 0.022, z],
          A,
        ),
        roofC,
        { stage: 8, order: 0.4 },
      );
      if (gab)
        slabBox('trim', pu - 0.02, pu + 0.02, pv - 0.005, pv + 0.012, yt + 0.03, yt + 0.03 + rise * 0.4, pc, { stage: 8, order: 0.6 });
    }
    walk = pv;
  }
  // the door is at the side: only the garage meets the street
  const hidden = !porch && doorU == null && drives.length > 0;
  if (!hidden) walk += steps(du, walk - 0.004, porch ? 0.055 : 0.045, porch ? Math.max(y0, G + 0.02) : y0 + 0.004);
  if (piers)
    for (const s of [-1, 1]) {
      const u = s < 0 ? a0 + piers.w - 0.01 : a1 - piers.w + 0.01,
        v = frontV(u - s * 0.012),
        top = y0 + fh * piers.n - (look.skirt?.floor === piers.n ? 0.03 : 0.008),
        m = (top - G) / 2 + 0.005,
        [x, z] = W(u, v);
      add(
        'wall',
        put(
          mesh(
            (X, Y, Z) => rbox(X, Y, Z + 0.012, piers.w, m, 0.026, 0.006) + stones(X + s, Y, Z) + lumps(X, Y, Z),
            [-piers.w - 0.02, -m - 0.02, -0.05, piers.w + 0.02, m + 0.02, 0.035],
            0.0072,
          ),
          [x, G - 0.005 + m, z],
          A,
        ),
        col(look.piers.color, PAL.stone),
        { stage: 5, order: 1.2 },
      );
    }
  const strip = look.skirt && clamp(Math.round(look.skirt.floor || 1), 1, floors - 1);
  if (strip && strip < floors) {
    // a narrow strip of roof along the front, between two floors
    const out = clamp(0.95 * S, 0.055, 0.085),
      rise = out * 0.62,
      y = y0 + fh * strip,
      near = (x, z) => vf - 0.05 - V(x, z),
      bb = [W(a0 - out, vf - 0.08), W(a1 + out, vf - 0.08), W(a0 - out, vf + out + 0.03), W(a1 + out, vf + out + 0.03)],
      sb = [Math.min(...bb.map((q) => q[0])) - 0.02, 0, Math.min(...bb.map((q) => q[1])) - 0.02, Math.max(...bb.map((q) => q[0])) + 0.02, 0, Math.max(...bb.map((q) => q[1])) + 0.02],
      at = (ya, yb) => sb.map((q, i) => (i === 1 ? ya : i === 4 ? yb : q));
    add(
      'roof',
      mesh(
        (x, Y, z) => {
          const p = F.at(x, z),
            w = ((((Y - y) / 0.026) % 1) + 1) % 1,
            top = (Y - y - rise * (1 - p / out)) * 0.85 + (w - 0.5) * 0.005;
          return smax(smax(smax(top, p - out, 0.01), y - 0.012 - Y, 0.008), near(x, z), 0.012) + lumps(x, Y, z);
        },
        at(y - 0.03, y + rise + 0.04),
        0.009,
      ),
      col(look.skirt.color, roofC),
      { stage: 6, order: 0.4 },
    );
    add(
      'trim',
      mesh(
        (x, Y, z) => smax(hyp(F.at(x, z) - out - 0.002, Y - y + 0.002) - 0.0105, near(x, z), 0.006) + lumps(x, Y, z) * 0.4,
        at(y - 0.03, y + 0.03),
        0.0085,
      ),
      trimC,
      { stage: 6, order: 0.7 },
    );
  }
  for (const b of bays.filter((q) => q.box)) {
    // a box that stands out from the wall, with its own small roof
    const v = Math.max(...[-0.9, 0, 0.9].map((k) => frontV(b.u + b.rad * k))),
      last = b.n === floors,
      out = Math.max(clamp(0.8 * S, 0.05, 0.085), last ? eave + 0.03 : 0, strip && b.from >= strip ? 0.06 : 0),
      ya = b.from ? y0 + fh * b.from + (strip === b.from ? 0.012 : -0.004) : G - 0.01,
      yb = last ? y1 + (flat ? 0.02 : 0.024) : y0 + fh * b.n,
      m = (yb - ya) / 2,
      [x, z] = W(b.u, v),
      deepIn = last && !flat ? 0.1 : 0.02,
      over = 0.036,
      rise = last ? Math.min(0.045, b.rad * 0.24) : 0.035;
    add(
      'wall',
      put(
        mesh(
          (X, Y, Z) => rbox(X, Y, Z - (out - deepIn) / 2, b.rad, m, (out + deepIn) / 2, 0.008) + press(Y + ya + m) + lumps(X, Y, Z),
          [-b.rad - 0.02, -m - 0.02, -deepIn - 0.02, b.rad + 0.02, m + 0.02, out + 0.02],
          0.009,
        ),
        [x, ya + m, z],
        A,
      ),
      col(b.color, wallC),
      { stage: 5, order: 1.5 },
    );
    add(
      'roof',
      put(
        mesh(
          (X, Y, Z) => {
            const e = Math.min(b.rad + over - Math.abs(X), out + over - Z),
              top = Y - 0.012 - Math.min(rise, e * 0.42);
            return smax(smax(top * 0.92, Math.max(-e, -Z - deepIn - 0.03), 0.012), -Y - 0.006, 0.008) + lumps(X, Y, Z);
          },
          [-b.rad - over - 0.02, -0.03, -deepIn - 0.05, b.rad + over + 0.02, rise + 0.04, out + over + 0.02],
          0.009,
        ),
        [x, yb, z],
        A,
      ),
      roofC,
      { stage: 6, order: 1.8 },
    );
    if (b.brackets)
      for (let i = 0, n = Math.max(3, Math.round(b.rad / 0.034)); i < n; i++) {
        const [px, pz] = W(b.u + ((i + 0.5) / n - 0.5) * 2 * (b.rad - 0.004), v + out + 0.01);
        add(
          'trim',
          put(
            shape('bk', (X, Y, Z) => rbox(X, Y, Z, 0.0085, 0.0105, 0.018, 0.004), [-0.02, -0.02, -0.03, 0.02, 0.02, 0.03], 0.0055),
            [px, yb - 0.014, pz],
            A,
          ),
          trimC,
          { stage: 6, order: 2 + i * 0.03 },
        );
      }
    const list = tokens(b.windows || 'W').filter((t) => /^[wsWao]/.test(t)),
      each = (2 * b.rad - 0.02) / (list.length || 1);
    for (let k = b.from; k < b.n; k++)
      list.forEach((t, i) => {
        const u = b.u - b.rad + 0.01 + each * (i + 0.5);
        open(t, u, v + out, null, y0 + (k + (b.from ? 0.56 : 0.53)) * fh, each, k, o7(1.2 + k * 0.4 + i * 0.05));
      });
  }
  for (const b of bays.filter((q) => !q.box)) {
    // a rounded bay with windows, one storey or more
    const v = frontV(b.u),
      y2 = y0 + fh * b.n - (b.n === floors ? 0.02 : 0),
      [x, z] = W(b.u, v),
      w3 = b.rad * 0.3,
      bc = col(look.bays[0]?.color, wallC);
    add(
      'wall',
      put(
        mesh(
          (X, Y, Z) => {
            const a = Math.max(Math.abs(X) * 0.5 + Z * 0.866 - b.rad * 0.72, Math.abs(X) - b.rad, Z - b.rad * 0.62);
            return extrude(a, Y - (y2 + G) / 2, (y2 - G) / 2, 0.01) + press(Y) + lumps(X, Y, Z);
          },
          [-b.rad - 0.03, G - 0.02, -0.04, b.rad + 0.03, y2 + 0.03, b.rad + 0.02],
          0.0092,
        ),
        [x, 0, z],
        A,
      ),
      bc,
      { stage: 5, order: 1 },
    );
    for (let k = 0; k < b.n; k++) {
      const y = y0 + (k + 0.53) * fh;
      windowAt(
        [...W(b.u, v + b.rad * 0.62)].reduce((s, q, i) => (i ? [s[0], y, q] : [q]), []),
        f,
        w3 * 1.05,
        wh(),
        false,
        frameC,
        { ...o7(1 + k), lit },
      );
      for (const s of [-1, 1]) {
        const N = W(s * 0.6, 0.8),
          l = hyp(...N),
          [px, pz] = W(b.u + s * b.rad * 0.78, v + b.rad * 0.4);
        windowAt([px, y, pz], [N[0] / l, N[1] / l], w3 * 0.72, wh(), false, frameC, { ...o7(1.1 + k), lit });
      }
    }
    if (b.n < floors || flat)
      add(
        'trim',
        put(
          mesh(
            (X, Y, Z) => {
              const a = Math.max(Math.abs(X) * 0.5 + Z * 0.866 - b.rad * 0.72, Math.abs(X) - b.rad, Z - b.rad * 0.62) - 0.014;
              return extrude(a, Y, 0.014, 0.009) + lumps(X, Y, Z);
            },
            [-b.rad - 0.04, -0.03, -0.04, b.rad + 0.04, 0.03, b.rad + 0.04],
            0.009,
          ),
          [x, y2, z],
          A,
        ),
        trimC,
        { stage: 6, order: 2 },
      );
  }
  if (tur) {
    const v = frontV(clamp(tur.u, a0 + 0.02, a1 - 0.02)) - 0.03,
      [x, z] = W(tur.u, v),
      t2 = y1 + (flat ? 0.06 : Math.max(0.07, D * 0.52)),
      cone = tur.rad * ({ low: 1, medium: 1.7, steep: 2.4 }[look.turret.pitch] ?? 1.9),
      k = 3;
    add(
      'wall',
      put(
        mesh(
          (X, Y, Z) => extrude(hyp(X, Z) - tur.rad, Y - (t2 + G) / 2, (t2 - G) / 2, 0.01) + press(Y) + lumps(X, Y, Z),
          [-tur.rad - 0.03, G - 0.02, -tur.rad - 0.03, tur.rad + 0.03, t2 + 0.03, tur.rad + 0.03],
          0.0098,
        ),
        [x, 0, z],
        A,
      ),
      col(look.turret.color, wallC),
      { stage: 5, order: 1.4 },
    );
    add(
      'roof',
      put(
        mesh(
          (X, Y, Z) => {
            const q = hyp(X, Z),
              e = tur.rad + 0.03,
              h = Y / cone,
              w = (((Y / 0.038) % 1) + 1) % 1,
              curve = look.turret.roof === 'bell' ? e * (1 - h) ** 1.9 : e * (1 - h);
            return smax((q - Math.max(curve, 0)) * 0.82 + (w - 0.5) * 0.006, -Y, 0.012) + lumps(X, Y, Z);
          },
          [-tur.rad - 0.06, -0.02, -tur.rad - 0.06, tur.rad + 0.06, cone + 0.03, tur.rad + 0.06],
          0.0095,
        ),
        [x, t2 - 0.008, z],
        A,
      ),
      col(look.turret.roofColor, roofC),
      { stage: 6, order: 2 },
    );
    add(
      'finial',
      put(
        shape(
          'tf',
          (X, Y, Z) => smin(capsule(X, Y, Z, [0, -0.03, 0], [0, 0.05, 0], 0.0062), sphere(X, Y - 0.02, Z, 0.0125), 0.006),
          [-0.03, -0.05, -0.03, 0.03, 0.07, 0.03],
          0.0055,
        ),
        [x, t2 + cone, z],
      ),
      PAL.gold,
      { stage: 8, order: 3, gloss: 0.8 },
    );
    for (let y = y0 + 0.53 * fh; y < t2 - 0.05; y += fh)
      for (let i = -1; i <= 1; i++) {
        const a = A + i * 0.85 + (look.turret.at === 'left' ? -0.35 : 0.35),
          N = [Math.sin(a), Math.cos(a)];
        windowAt([x + N[0] * tur.rad, Math.min(y, t2 - wh() - 0.03), z + N[1] * tur.rad], N, tur.rad * 0.26, wh(), false, frameC, {
          ...o7(2.5),
          lit,
        });
      }
  }
  if (!flat)
    for (const q of (look.dormers || []).slice(0, 4)) {
      // little houses on the slope that faces you
      const w = clamp(hw * (q.width ?? 0.24), 0.05, hw * 0.75),
        u = cu + (clamp(q.at ?? 0.5, 0, 1) * 2 - 1) * (hw - w),
        h = clamp(D * 0.5, 0.075, 0.15),
        vv = rf.form === 'gable' && !side ? null : cv + hd * 0.62;
      if (vv == null) continue;
      const yb = y1 + main(u, vv) - 0.03,
        back = hd * 0.62,
        [x, z] = W(u, vv),
        form = q.form || 'gable',
        rr = form === 'gable' ? w * 0.7 : form === 'hip' ? w * 0.42 : 0.02;
      add(
        'wall',
        put(
          mesh(
            (X, Y, Z) => {
              const t = form === 'gable' ? Math.max(0, rr * (1 - Math.abs(X) / w) - 0.008) : 0;
              return (
                smax(smax(Math.max(Math.abs(X) - w, Z, -Z - back), (Y - h - t) * 0.82, 0.01), -Y - 0.04, 0.005) + press(Y) + lumps(X, Y, Z)
              );
            },
            [-w - 0.02, -0.06, -back - 0.02, w + 0.02, h + rr + 0.03, 0.03],
            0.0095,
          ),
          [x, yb, z],
          A,
        ),
        col(q.color, wallC),
        { stage: 6, order: 2.2 },
      );
      add(
        'roof',
        put(
          mesh(
            (X, Y, Z) => {
              const e = 0.026,
                a = w + e,
                t =
                  form === 'gable'
                    ? rr * (1 - Math.abs(X) / a)
                    : form === 'hip'
                      ? rr * Math.min(1, (a - Math.abs(X)) / a, (e - Z) / a)
                      : rr * (1 - (Z + back) / back) * -1 + 0.02;
              return smax((Math.abs(Y - t - 0.004) - 0.012) * 0.82, Math.max(Math.abs(X) - a, Z - e, -Z - back), 0.01) + lumps(X, Y, Z);
            },
            [-w - 0.06, -0.05, -back - 0.02, w + 0.06, rr + 0.05, 0.06],
            0.009,
          ),
          [x, yb + h, z],
          A,
        ),
        roofC,
        { stage: 6, order: 2.6 },
      );
      const tk = tokens(q.windows || 'w'),
        m = clamp(tk.join('').replace(/-/g, '').length, 1, 4),
        ww = clamp((w * 1.5) / m / 2 - 0.007, 0.011, 0.032);
      for (let i = 0; i < m; i++) {
        const [px, pz] = W(u + (i - (m - 1) / 2) * (ww * 2 + 0.014), vv);
        windowAt([px, yb + h * 0.56, pz], f, ww, clamp(h * 0.3, 0.02, 0.042), tk[0]?.[0] === 'a', frameC, { ...o7(4.5), lit });
      }
    }
  if (look.balcony) {
    const b = look.balcony,
      k = clamp((b.floor || 2) - 1, 1, floors - 1),
      half = clamp(hw * (b.width ?? 0.3), 0.07, hw),
      u = cu + (clamp(b.at ?? 0.5, 0, 1) * 2 - 1) * (hw - half),
      v = frontV(u),
      y = y0 + fh * k + 0.012,
      c = col(b.color, trimC),
      d = 0.062;
    slabBox('trim', u - half, u + half, v - 0.01, v + d, y - 0.014, y + 0.006, c, { stage: 7, order: 5 });
    rail(u - half + 0.006, u + half - 0.006, v + d - 0.008, y, c, { stage: 7, order: 5.2 }, 0.056);
  }
  for (const c of (look.chimneys || []).slice(0, 3)) {
    const u = cu + (clamp(c.at ?? 0.7, 0.04, 0.96) * 2 - 1) * hw * 0.9,
      v = cv + (c.front ? hd * 0.4 : -hd * 0.15),
      [x, z] = W(u, v),
      y = y1 + (flat ? 0 : P(u, v));
    add(
      'chimney',
      put(
        shape(
          'chim',
          (X, Y, Z) =>
            Math.min(rbox(X, Y, Z, 0.026, 0.085, 0.024, 0.007), rbox(X, Y - 0.08, Z, 0.032, 0.012, 0.03, 0.006)) + lumps(X, Y, Z) * 0.6,
          [-0.05, -0.1, -0.05, 0.05, 0.11, 0.05],
          0.0075,
        ),
        [x, y + 0.045, z],
        A,
      ),
      col(c.color, '#b5533c'),
      { stage: 7, order: 6 },
    );
  }

  // ---------- the garden, as far as the photo shows it ----------
  const garden = new Set(look.garden || []),
    green = ['#5f8f48', '#79a34d', '#4d7f50'],
    bush = (u, v, s, c) => {
      const [x, z] = W(u, v);
      if (hyp(x, z) > 0.9 || F.at(x, z) < 0.03 || kit.busy(x, z)) return;
      const q = (rand() * 3) | 0;
      add(
        'leaves',
        put(
          shape(
            'bush' + q,
            (X, Y, Z) => {
              let d = 9;
              for (let i = 0; i < 9; i++) {
                const a = i * 2.4 + q,
                  k = i ? 0.55 : 0;
                d = smin(d, sphere(X - Math.cos(a) * k * 0.6, Y - 0.42 - Math.sin(i * 1.7) * 0.2, Z - Math.sin(a) * k * 0.6, 0.42), 0.12);
              }
              return d + lumps(X * 0.4, Y * 0.4, Z * 0.4) * 3;
            },
            [-1, -0.2, -1, 1, 1.2, 1],
            0.058,
          ),
          [x, G, z],
          rand() * 6,
          s,
        ),
        c || rand.pick(green),
        { stage: 8, order: 3 + rand() },
      );
    };
  const line = Math.max(vf, walk - 0.03) + 0.045;
  // from the door or the garage to the street in front, or else to the edge of the base
  const street = (u) => {
    let v = line;
    while (v < 0.93 && !(kit.road && kit.road(...W(u, v)) < 0.03)) v += 0.01;
    return Math.min(v, 0.93);
  };
  if (house)
    for (const [u, w] of drives) {
      const end = street(u);
      if (end - vf > 0.05)
        add(
          'path',
          kit.flat(
            {
              box: [-1, -1, 1, 1],
              at: (X, Z) => Math.max(Math.abs(U(X, Z) - u) - w * 1.02, vf - 0.02 - V(X, Z), V(X, Z) - end),
            },
            0.012,
            0.047,
            0.013,
            0.006,
          ),
          PAL.stone,
          { stage: 3, order: 2.8, pivot: [0, 0.01, 0] },
        );
    }
  const parked = (u) => drives.some(([d, w]) => Math.abs(u - d) < w + 0.05);
  if ((garden.has('path') || house) && !hidden) {
    const end = street(du);
    add(
      'path',
      kit.flat(
        { box: [-1, -1, 1, 1], at: (X, Z) => Math.max(segDist(X, Z, W(du, walk - 0.02), W(end < 0.93 ? du : du * 0.9, end)) - 0.045) },
        0.012,
        0.05,
        0.013,
        0.006,
      ),
      PAL.path,
      { stage: 3, order: 3, pivot: [0, 0.01, 0] },
    );
  }
  if (garden.has('bushes'))
    for (let i = 0; i < 9; i++) {
      const u = mix(a0, a1, (i + 0.5) / 9);
      if (Math.abs(u - du) > 0.1 && !parked(u)) bush(u + (rand() - 0.5) * 0.03, line + rand() * 0.02, 0.05 + rand() * 0.022);
    }
  if (garden.has('flowers'))
    for (let i = 0; i < 6; i++) {
      const u = mix(a0, a1, (i + 0.5) / 6);
      if (Math.abs(u - du) > 0.09 && !parked(u)) bush(u, line + 0.075, 0.03, ['#d8574a', '#e4a0c0', '#e9b44c'][i % 3]);
    }
  if (garden.has('hedge'))
    for (const s of [-1, 1]) {
      const a = s < 0 ? Math.max(u0 - 0.1, -0.8) : du + 0.075,
        b = s < 0 ? du - 0.075 : Math.min(u1 + 0.1, 0.8),
        v = Math.min(0.8, line + 0.13);
      if (b - a > 0.08 && hyp(...W(s < 0 ? a : b, v)) < 0.92)
        slabBox('leaves', a, b, v - 0.028, v + 0.028, G - 0.005, G + 0.075, '#4d7f50', { stage: 8, order: 2 }, 0.022);
    }
  const spread = [u0, u1].flatMap((u) => [line, 2 * cv - line].map((v) => W(u, v)[0])),
    // people first see the clay from +z: a tree there hides the house
    hides = (x, v) => v > line && x > Math.min(...spread) - 0.04 && x < Math.max(...spread) + 0.04;
  if (garden.has('trees'))
    for (const s of [-1, 1])
      for (const v of [line + 0.1, cv - 0.1]) {
        const [x, z] = W(s < 0 ? a0 - 0.13 : a1 + 0.13, v);
        if (hyp(x, z) < 0.86 && !kit.busy(x, z) && !hides(x, v) && !(drives.length && v > line) && !(kit.road && kit.road(x, z) < 0.04))
          kit.tree(x, z, kit.treeSize * (0.85 + rand() * 0.25), garden.has('conifers') && rand() < 0.6, { stage: 8, order: 3.4 });
      }
  if (garden.has('flag')) {
    const free = (x, z) => hyp(x, z) < 0.88 && F.at(x, z) > 0.05 && !kit.busy(x, z) && !(kit.road && kit.road(x, z) < 0.03) && !(kit.path && kit.path(x, z) < 0.03),
      spots = [];
    for (let u = -0.7; u <= 0.7; u += 0.07)
      for (let v = -0.4; v <= 0.3; v += 0.07) if (Math.abs(u) > 0.13) spots.push([Math.hypot(u, v - 0.13) + (u > 0 ? 0.05 : 0), du + u, line + v]);
    const [, u, v] = spots.sort((p, q) => p[0] - q[0]).find((p) => free(...W(p[1], p[2]))) || [];
    if (u !== undefined) flagAt(kit, ...W(u, v), A);
  }
  return { height: y1 + topD, F, door: W(du, walk), wall: { ring: body, top: () => y1, flat, storey: fh, floor: y0 } };
}
