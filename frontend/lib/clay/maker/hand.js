// Shapes made by hand for one place each. Everything else on the page comes from the rules in clay.mjs.
import { clamp, mix, hyp, smooth, smin, smax, noise, lumps, sphere, capsule, rbox, extrude } from './sdf.js';
const curve = (pts) => (x) => {
  let i = 1;
  while (i < pts.length - 1 && x > pts[i][0]) i++;
  const p = pts[Math.max(0, i - 2)],
    a = pts[i - 1],
    b = pts[i],
    q = pts[Math.min(pts.length - 1, i + 1)],
    t = clamp((x - a[0]) / (b[0] - a[0]), 0, 1),
    h = b[0] - a[0],
    m0 = ((b[1] - p[1]) / (b[0] - p[0] || 1)) * h,
    m1 = ((q[1] - a[1]) / (q[0] - a[0] || 1)) * h,
    t2 = t * t,
    t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * m1;
};
const FT = 0.3048;
export const HAND = {
  // Space Needle, in feet. Real sizes: 605 ft tall, legs 102 ft apart at the ground, waist at 373 ft, halo 138 ft wide, deck at 520 ft, lower level at 100 ft.
  needle({ add, put, shape, mesh, main, S, G, R, PAL, real, guess }) {
    const Y = (f) =>
        G + (f + Math.max(0, f - 498) * 0.55 * (f < 560 ? 1 : 0) + (f >= 560 ? 34.1 : 0) - Math.max(0, f - 575) * 0.35) * FT * S,
      w = (f) => (f * FT) / R,
      WHITE = '#f7ecd8',
      OLIVE = '#7f8c4c',
      RED = '#dd5236',
      GOLD = '#eda232';
    const rr = curve([
        [-20, 55],
        [0, 51],
        [60, 40.5],
        [130, 31.5],
        [220, 23.5],
        [300, 18.6],
        [373, 17],
        [430, 19.5],
        [475, 27],
        [508, 37],
      ]),
      tt = curve([
        [-20, 8],
        [0, 7.6],
        [120, 6.2],
        [260, 4.6],
        [373, 4],
        [430, 5],
        [475, 9],
        [508, 14],
      ]);
    const feet = (y) => (y - G) / (FT * S),
      TH = 2.0944,
      A0 = 1.0472,
      fr = 0.0195;
    // fold space onto one leg pair
    const leg = (k) => (x, y, z) => {
      const a = k * TH + A0,
        rad = x * Math.sin(a) + z * Math.cos(a),
        tan = x * Math.cos(a) - z * Math.sin(a),
        f = clamp(feet(y), -20, 508),
        r = w(rr(f)),
        t = w(tt(f)),
        df = 6,
        sl = w(rr(f + df) - rr(f - df)) / (2 * df * FT * S),
        co = 1 / Math.sqrt(1 + sl * sl),
        fat = fr + 0.006 * smooth(150, 0, f);
      let d = hyp((rad - r) * co, Math.abs(tan) - t) - fat;
      const st = 52,
        n = clamp(Math.round((f - 20) / st), 0, 8),
        ry = Y(20 + n * st),
        q = rbox((rad - w(rr(20 + n * st))) * 1, tan, y - ry, 0.009, w(tt(20 + n * st)), 0.0085, 0.005);
      d = smin(d, q, 0.008);
      return smax(d, Math.max(y - Y(506), Y(-6) - y), 0.006) + lumps(x, y, z) * 0.45;
    };
    for (let k = 0; k < 3; k++) {
      const a = k * TH + A0,
        s = Math.sin(a),
        c = Math.cos(a),
        m = 0.36,
        xs = [0, s * m],
        zs = [0, c * m];
      add(
        'leg',
        mesh(leg(k), [Math.min(...xs) - 0.1, -0.01, Math.min(...zs) - 0.1, Math.max(...xs) + 0.1, Y(512), Math.max(...zs) + 0.1], 0.0088),
        WHITE,
        { stage: 5, order: k * 0.5 },
      );
    }
    // core with lifts
    add(
      'core',
      mesh(
        (x, y, z) => {
          const a = Math.atan2(x, z),
            h = Math.cos((((((a / 1.0472) % 1) + 1) % 1) - 0.5) * 1.0472) * hyp(x, z);
          return extrude(h - 0.05, y - Y(245), Y(245) - G, 0.01) + lumps(x, y, z) * 0.7;
        },
        [-0.09, 0, -0.09, 0.09, Y(495), 0.09],
        0.0092,
      ),
      OLIVE,
      { stage: 5, order: -0.6 },
    );
    [
      [0, 214],
      [1, 402],
      [2, 64],
    ].forEach(([k, f], i) => {
      const a = k * TH,
        x = Math.sin(a) * 0.064,
        z = Math.cos(a) * 0.064;
      add(
        'lift',
        mesh(
          (X, y, Z) => capsule(X, y, Z, [x, Y(f) - 0.02, z], [x, Y(f) + 0.02, z], 0.024) + lumps(X, y, Z) * 0.5,
          [x - 0.04, Y(f) - 0.06, z - 0.04, x + 0.04, Y(f) + 0.06, z + 0.04],
          0.0068,
        ),
        GOLD,
        { stage: 7, order: 0.2 + i * 0.1, gloss: 0.4 },
      );
      add(
        'lift',
        mesh(
          (X, y, Z) => smax(capsule(X, y, Z, [x, Y(f) - 0.02, z], [x, Y(f) + 0.02, z], 0.0262), Math.abs(y - Y(f) - 0.004) - 0.011, 0.003),
          [x - 0.04, Y(f) - 0.06, z - 0.04, x + 0.04, Y(f) + 0.06, z + 0.04],
          0.0058,
        ),
        PAL.glass,
        { stage: 7, order: 0.25 + i * 0.1, gloss: 0.55 },
      );
    });
    const disc = (kind, r, f0, f1, col, o, rn = 0.008, fn) => {
      const y0 = Y(f0),
        y1 = Y(f1),
        m = 0.03;
      add(
        kind,
        mesh(
          (x, y, z) => {
            const a = Math.atan2(x, z);
            let d = extrude(hyp(x, z) - (fn ? fn(a, r, y) : r), y - (y0 + y1) / 2, (y1 - y0) / 2, rn);
            return d + lumps(x, y, z) * 0.8;
          },
          [-r - m - 0.03, y0 - 0.015, -r - m - 0.03, r + m + 0.03, y1 + 0.015, r + m + 0.03],
          0.0092,
        ),
        col,
        o,
      );
    };
    // lower level at 100 ft: three wings that sit between the legs
    const wing = (a, r) => r + 0.032 * Math.cos(3 * (a - A0 + Math.PI / 3));
    disc('disc', 0.185, 92, 100, WHITE, { stage: 6, order: 0.1 }, 0.008, wing);
    disc('band', 0.168, 99, 117, PAL.glass, { stage: 6, order: 0.2, gloss: 0.5 }, 0.006, wing);
    disc('disc', 0.194, 116, 125, WHITE, { stage: 6, order: 0.3 }, 0.009, wing);
    // glass all round the real ground-floor ring
    {
      const f = main.f,
        y0 = G + 0.034,
        y1 = main.y1 - 0.03,
        [a, b, c, d] = f.box;
      add(
        'band',
        mesh(
          (x, y, z) => extrude(Math.abs(f.at(x, z) + 0.004) - 0.012, y - (y0 + y1) / 2, (y1 - y0) / 2, 0.005) + lumps(x, y, z) * 0.5,
          [a - 0.04, y0 - 0.02, b - 0.04, c + 0.04, y1 + 0.02, d + 0.04],
          0.0085,
        ),
        PAL.glass,
        { stage: 7, order: 0.1, gloss: 0.5 },
      );
      const N = 44;
      for (let i = 0; i < N; i++) {
        const t = (i * 6.28319) / N;
        let r = 0.3;
        for (let k = 0; k < 200 && f.at(Math.sin(t) * r, Math.cos(t) * r) < 0.009; k++) r += 0.002;
        add(
          'mullion',
          put(
            shape(
              'pm',
              (x, y, z) => capsule(x, y, z, [0, 0, 0], [0, y1 - y0, 0], 0.0068) + lumps(x, y, z) * 0.3,
              [-0.02, -0.02, -0.02, 0.02, y1 - y0 + 0.02, 0.02],
              0.0062,
            ),
            [Math.sin(t) * r, y0, Math.cos(t) * r],
          ),
          WHITE,
          { stage: 7, order: 0.4 + i * 0.012 },
        );
      }
    }
    // the saucer
    const rev = (kind, box, h, f, col, o) =>
      add(
        kind,
        mesh((x, y, z) => f(hyp(x, z), y, Math.atan2(x, z)) + lumps(x, y, z) * 0.7, [-box[0], box[1], -box[0], box[0], box[2], box[0]], h),
        col,
        o,
      );
    const Rh = w(74),
      Rd = w(55),
      Rc = w(17);
    rev(
      'dish',
      [Rd + 0.04, Y(476), Y(512)],
      0.0092,
      (r, y, a) => {
        const t = clamp((y - Y(482)) / (Y(504) - Y(482)), 0, 1),
          p = mix(0.085, Rd * 0.97, Math.pow(t, 0.62));
        return smax((r - p) * 0.62 - Math.cos(a * 24) * 0.0028 * smooth(0.1, 0.2, r), Math.max(y - Y(506), Y(480) - y), 0.012);
      },
      WHITE,
      { stage: 6, order: 1 },
    );
    rev('band', [Rd + 0.03, Y(500), Y(522)], 0.009, (r, y) => extrude(r - w(51.5), y - Y(512), Y(512) - Y(505.5), 0.008), PAL.glass, {
      stage: 6,
      order: 1.2,
      gloss: 0.5,
    });
    rev(
      'disc',
      [Rh + 0.04, Y(505), Y(532)],
      0.0092,
      (r, y, a) => {
        const c = smax(
          extrude(r - Rh + 0.012, y - Y(519), 0.0115, 0.008),
          -(Math.max(Math.abs((((((a / 6.2832) * 36) % 1) + 1) % 1) - 0.5) * r * 0.1745 - 0.0 + 0.0, 0) - 0.0 - 0.011),
          0.004,
        );
        return Math.min(
          extrude(r - Rd - 0.02, y - Y(519), 0.0125, 0.008),
          smax(
            extrude(r - Rh + 0.01, y - Y(519), 0.0105, 0.007),
            -(Math.max(Rd + 0.034 - r, r - Rh + 0.034, 0.0135 - Math.abs((((((a / 6.2832) * 36) % 1) + 1) % 1) - 0.5) * r * 0.1745) * -1) *
              -1,
            0.004,
          ),
        );
      },
      WHITE,
      { stage: 6, order: 1.5 },
    );
    rev('halo', [Rh + 0.05, Y(505), Y(535)], 0.0088, (r, y) => hyp(r - Rh, (y - Y(519)) * 0.82) - 0.0175, RED, {
      stage: 6,
      order: 1.8,
      gloss: 0.15,
    });
    rev('band', [Rd + 0.03, Y(516), Y(548)], 0.009, (r, y) => extrude(r - w(46.5), y - Y(530), Y(530) - Y(519), 0.008), PAL.glass, {
      stage: 6,
      order: 2,
      gloss: 0.5,
    });
    const posts = (n, r, f0, f1, t) => (x, y, z) => {
      const a = Math.atan2(x, z),
        q = 6.28319 / n,
        b = (((((a / q) % 1) + 1) % 1) - 0.5) * q,
        R0 = hyp(x, z);
      return capsule(R0 * Math.sin(b), y, R0 * Math.cos(b), [0, Y(f0), r], [0, Y(f1), r], t);
    };
    for (const [n, r, f0, f1, o] of [
      [24, w(51.5) + 0.001, 503, 519, 1.3],
      [20, w(46.5) + 0.001, 520, 541, 2.1],
    ])
      add(
        'mullion',
        mesh(posts(n, r, f0, f1, 0.0058), [-r - 0.03, Y(f0) - 0.02, -r - 0.03, r + 0.03, Y(f1) + 0.02, r + 0.03], 0.0056),
        WHITE,
        { stage: 7, order: o },
      );
    // rail round the open deck, and people on it
    {
      const r = w(63),
        y = Y(519) + 0.047;
      add(
        'rail',
        mesh(
          (x, Y_, z) => Math.min(hyp(hyp(x, z) - r, Y_ - y) - 0.0055, posts(30, r, 520, 520 + 9, 0.0036)(x, Y_, z)),
          [-r - 0.02, Y(517), -r - 0.02, r + 0.02, y + 0.02, r + 0.02],
          0.0056,
        ),
        WHITE,
        { stage: 7, order: 0.9 },
      );
      const c = ['#d8574a', '#4d79b5', '#e9b44c', '#5c9a6b', '#c9658a'];
      for (let i = 0; i < 9; i++) {
        const a = i * 0.698 + 0.3 + Math.sin(i * 5) * 0.16,
          q = w(55),
          x = Math.sin(a) * q,
          z = Math.cos(a) * q,
          b = Y(519) + 0.012;
        add(
          'person',
          mesh(
            (X, Y_, Z) => capsule(X, Y_, Z, [x, b + 0.01, z], [x, b + 0.036, z], 0.0125) + lumps(X, Y_, Z) * 0.4,
            [x - 0.025, b - 0.01, z - 0.025, x + 0.025, b + 0.06, z + 0.025],
            0.006,
          ),
          c[i % 5],
          { stage: 8, order: 7 + i * 0.12 },
        );
        add(
          'person',
          mesh(
            (X, Y_, Z) => sphere(X - x, Y_ - b - 0.058, Z - z, 0.0115),
            [x - 0.02, b + 0.04, z - 0.02, x + 0.02, b + 0.075, z + 0.02],
            0.005,
          ),
          ['#f1c6a0', '#a86f4a', '#e0a77c'][i % 3],
          { stage: 8, order: 7 + i * 0.12 },
        );
      }
    }
    // roof: low, swept, and Galaxy Gold as in 1962
    rev(
      'roof',
      [Rd + 0.07, Y(534), Y(572)],
      0.0092,
      (r, y, a) => {
        const t = clamp((Rd + 0.03 - r) / (Rd + 0.03 - Rc), 0, 1),
          top = Y(545) + (Y(562) - Y(545)) * Math.pow(t, 1.7) + 0.006;
        return smax(smax((y - top) * 0.86 + Math.cos(a * 20) * 0.0026 * smooth(0.07, 0.16, r), Y(539) - y, 0.012), r - Rd - 0.032, 0.014);
      },
      GOLD,
      { stage: 6, order: 2.6, gloss: 0.2 },
    );
    rev(
      'cap',
      [Rc + 0.05, Y(552), Y(585)],
      0.0085,
      (r, y) =>
        smin(
          extrude(r - Rc, y - Y(564), Y(564) - Y(557), 0.009),
          smax((r - mix(Rc * 0.8, 0.012, clamp((y - Y(570)) / (Y(580) - Y(570)), 0, 1))) * 0.7, Math.max(y - Y(581), Y(566) - y), 0.008),
          0.01,
        ),
      WHITE,
      { stage: 6, order: 3 },
    );
    add(
      'finial',
      mesh(
        (x, y, z) => {
          const t = clamp((y - Y(574)) / (Y(603) - Y(574)), 0, 1);
          return smax((hyp(x, z) - mix(0.0135, 0.0065, t)) * 0.95, Math.max(y - Y(603), Y(572) - y), 0.004);
        },
        [-0.03, Y(570), -0.03, 0.03, Y(607), 0.03],
        0.0052,
      ),
      WHITE,
      { stage: 8, order: 8.5 },
    );
    add(
      'finial',
      mesh((x, y, z) => sphere(x, y - Y(604), z, 0.0155), [-0.03, Y(604) - 0.03, -0.03, 0.03, Y(604) + 0.03, 0.03], 0.0052),
      RED,
      { stage: 8, order: 9, gloss: 0.5 },
    );
    real.splice(0, real.length, ...real.filter((t) => /tree|Streets|neighbour|year/i.test(t)));
    real.unshift('The ground-floor ring, 166 ft wide', 'The halo, 138 ft wide', 'The roof, 102 ft wide, and its 34 ft cap');
    const keep = guess.filter((t) => /Proportions/.test(t));
    guess.splice(0, guess.length, ...keep, 'The doors, windows and lawns');
    return [
      'The curved legs, the core and the lifts',
      'The saucer, the deck and the spire',
      'Heights, from published facts: legs meet at 373 ft, deck at 520 ft, top at 605 ft',
      'The 1962 colours: Galaxy Gold, Re-entry Red, Orbital Olive, Astronaut White',
    ];
  },
  // the big red letters and the clock at the end of Pike Street
  market({ add, put, mesh, words, main, G, S, T, PAL, real, guess }) {
    const e = [...main.ed]
      .filter((e) => Math.hypot(...e.m) < 0.5)
      .sort(
        (a, b) =>
          b.N[0] * 0.38 +
          b.N[1] * 0.92 -
          Math.hypot(b.m[0] - 0.12, b.m[1] - 0.1) * 0.6 -
          (a.N[0] * 0.38 + a.N[1] * 0.92 - Math.hypot(a.m[0] - 0.12, a.m[1] - 0.1) * 0.6),
      )[0];
    const A = Math.atan2(e.N[0], e.N[1]),
      x = e.m[0] - e.N[0] * 0.05,
      z = e.m[1] - e.N[1] * 0.05,
      y = main.y1,
      RED = '#d23a2c',
      r = [Math.cos(A), -Math.sin(A)],
      o = { stage: 8, order: 3 },
      tilt = (u, v, d = 0) => [x + r[0] * u + e.N[0] * d, v, z + r[1] * u + e.N[1] * d];
    const post = (u, h) => {
      const p = tilt(u, y, -0.022);
      add(
        'sign',
        mesh(
          (X, Y, Z) => capsule(X, Y, Z, [p[0], y - 0.02, p[2]], [p[0], y + h, p[2]], 0.0085) + lumps(X, Y, Z) * 0.4,
          [p[0] - 0.03, y - 0.04, p[2] - 0.03, p[0] + 0.03, y + h + 0.02, p[2] + 0.03],
          0.0068,
        ),
        PAL.tar,
        o,
      );
    };
    const wd = 0.74;
    for (const u of [-0.33, -0.11, 0.11, 0.33]) post(u, 0.33);
    for (const v of [0.07, 0.2]) {
      const a = tilt(-wd / 2, y + v, -0.018),
        b = tilt(wd / 2, y + v, -0.018);
      add(
        'sign',
        mesh(
          (X, Y, Z) => capsule(X, Y, Z, a, b, 0.0085) + lumps(X, Y, Z) * 0.4,
          [
            Math.min(a[0], b[0]) - 0.03,
            y + v - 0.03,
            Math.min(a[2], b[2]) - 0.03,
            Math.max(a[0], b[0]) + 0.03,
            y + v + 0.03,
            Math.max(a[2], b[2]) + 0.03,
          ],
          0.0068,
        ),
        PAL.tar,
        o,
      );
    }
    words('PUBLIC MARKET', 0.128, tilt(0, y + 0.2), A, RED, { stage: 8, order: 3.4, gloss: 0.35 }, 0.015);
    words('CENTER', 0.128, tilt(0.1, y + 0.07), A, RED, { stage: 8, order: 4.4, gloss: 0.35 }, 0.015);
    const c = tilt(-0.27, y + 0.115, 0.004),
      face = (f, col, k, g = 0) =>
        add(
          'sign',
          put(
            mesh((X, Y, Z) => f(X, Y, Z), [-0.1, -0.1, -0.05, 0.1, 0.1, 0.05], 0.0068),
            c,
            A,
          ),
          col,
          { stage: 8, order: k, gloss: g },
        );
    face((X, Y, Z) => extrude(hyp(X, Y) - 0.071, Z, 0.016, 0.008) + lumps(X, Y, Z) * 0.6, RED, 4.6, 0.3);
    face((X, Y, Z) => extrude(hyp(X, Y) - 0.057, Z - 0.009, 0.012, 0.005) + lumps(X, Y, Z) * 0.5, PAL.trim, 4.7);
    face(
      (X, Y, Z) =>
        Math.min(
          capsule(X, Y, Z, [0, 0, 0.023], [-0.021, 0.017, 0.023], 0.0052),
          capsule(X, Y, Z, [0, 0, 0.023], [0.006, 0.042, 0.023], 0.0044),
          ...Array.from({ length: 12 }, (_, i) =>
            sphere(X - Math.sin(i * 0.5236) * 0.047, Y - Math.cos(i * 0.5236) * 0.047, Z - 0.021, i % 3 ? 0.0032 : 0.0052),
          ),
        ),
      PAL.tar,
      4.8,
    );
    real.splice(0, real.length, 'The outline of the Main Arcade', ...real.filter((t) => !/outline|Height/i.test(t)));
    return ['The big red letters and the clock', 'Where the two streets run, between the real buildings'];
  },
};
