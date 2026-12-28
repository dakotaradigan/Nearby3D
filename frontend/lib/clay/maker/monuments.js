// Landmarks in clay, each one shaped by hand: statues, a big wheel, an arch, a ring of stones. The list with their places is in sights.js.
import { capsule, clamp, extrude, hyp, lumps, mesh, mix, noise, rbox, smax, smin, smooth, sphere } from './sdf.js';

const turn = (x, z, a) => [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)],
  STONE = '#cdbfa8';

/**
 * @param kit the tools of build.js. `M` takes a shape in the landmark's own space: x to the right, y up, z to the person who looks at it.
 */
const MONUMENTS = {
  /** The Statue of Liberty on its star-shaped fort. */
  liberty({ M, G, color, guess }) {
    M('wall', (x, y, z) => {
      const k = (Math.atan2(z, x) * 11) / (2 * Math.PI),
        point = Math.abs((((k % 1) + 1) % 1) - 0.5) * 2;
      return extrude((hyp(x, z) - 0.31 - 0.1 * point) * 0.62, y - G - 0.03, 0.045, 0.01) + lumps(x, y, z);
    }, [-0.44, 0, -0.44, 0.44, 0.13, 0.44], 0.0105, STONE, { stage: 5, order: 0 });
    M('wall', (x, y, z) => {
      const half = mix(0.12, 0.098, clamp((y - 0.17) / 0.25, 0, 1)),
        [a, b] = [Math.max(Math.abs(x), Math.abs(z)), Math.min(Math.abs(x), Math.abs(z))];
      let q = Math.min(rbox(x, y - 0.12, z, 0.21, 0.03, 0.21, 0.008), rbox(x, y - 0.16, z, 0.15, 0.03, 0.15, 0.008));
      q = Math.min(q, smax(a - half, Math.abs(y - 0.3) - 0.135, 0.006));
      // the open gallery with its columns
      q = smax(q, -Math.max(Math.abs(b) - 0.058, Math.abs(y - 0.335) - 0.036, half - 0.02 - a), 0.004);
      if (a > half - 0.022) q = Math.min(q, Math.max(Math.abs(Math.abs(b) - 0.02) - 0.007, Math.abs(y - 0.335) - 0.04, a - half + 0.003));
      return Math.min(q, rbox(x, y - 0.427, z, 0.12, 0.012, 0.12, 0.004), rbox(x, y - 0.39, z, 0.111, 0.006, 0.111, 0.003)) + lumps(x, y, z) * 0.6;
    }, [-0.23, 0.08, -0.23, 0.23, 0.46, 0.23], 0.0078, '#dccbaa', { stage: 5, order: 1 });
    const F = 0.437;
    M('statue', (x, Y, z) => {
      const y = Y - F,
        t = clamp(y / 0.3, 0, 1) ** 0.7,
        [rx, rz] = [mix(0.092, 0.05, t), mix(0.084, 0.042, t)],
        fold = 0.085 * Math.sin(Math.atan2(z, x) * 10 + y * 7) * (1 - 0.6 * t);
      let q = smax((hyp(x / rx, z / rz) - 1 - fold) * rz * 0.8, Math.abs(y - 0.15) - 0.155, 0.02);
      q = smin(q, capsule(x, y, z, [-0.034, 0.3, 0], [0.034, 0.3, 0], 0.031), 0.03);
      // the cloth over the left shoulder, down to the right hip
      q = smin(q, capsule(x, y, z, [0.04, 0.312, 0.012], [-0.055, 0.14, 0.05], 0.019), 0.014);
      q = smin(q, capsule(x, y, z, [0.05, 0.27, 0.02], [0.062, 0.1, 0.035], 0.02), 0.016);
      q = smin(q, capsule(x, y, z, [0, 0.32, 0], [0, 0.36, 0.002], 0.0155), 0.012);
      q = smin(q, smin(capsule(x, y, z, [-0.042, 0.305, 0], [-0.07, 0.392, 0.008], 0.0215), capsule(x, y, z, [-0.07, 0.392, 0.008], [-0.064, 0.482, 0.012], 0.0145), 0.02), 0.02);
      return smin(q, smin(capsule(x, y, z, [0.046, 0.298, 0], [0.08, 0.222, 0.012], 0.0195), capsule(x, y, z, [0.08, 0.222, 0.012], [0.062, 0.226, 0.06], 0.0135), 0.016), 0.014) + lumps(x, Y, z) * 0.35;
    }, [-0.13, F - 0.01, -0.12, 0.13, F + 0.51, 0.12], 0.0058, color, { stage: 6, order: 0 });
    M('statue', (x, Y, z) => {
      const y = Y - F - 0.374;
      let q = sphere(x, y * 0.84, z - 0.004, 0.029);
      q = smin(q, sphere(x, y - 0.002, z + 0.013, 0.03), 0.01);
      q = smin(q, capsule(x, y, z, [0, 0.006, 0.031], [0, -0.006, 0.0365], 0.0044), 0.006);
      q = smax(q, -sphere(Math.abs(x) - 0.0115, y - 0.004, z - 0.0345, 0.0052), 0.004);
      return Math.min(q, hyp(hyp(x, z - 0.001) - 0.0305, y - 0.017 - z * 0.12) - 0.0062) + lumps(x, Y, z) * 0.2;
    }, [-0.05, F + 0.325, -0.06, 0.05, F + 0.42, 0.055], 0.0046, color, { stage: 6, order: 0.6 });
    for (let i = 0; i < 7; i++) {
      const a = ((8 + i * 27.33) * Math.PI) / 180,
        d = [Math.cos(a), 0.22 + 0.78 * Math.sin(a), 0.1 - 0.35 * Math.sin(a)],
        [p, q] = [0.026, 0.078].map((r) => [d[0] * r, F + 0.386 + d[1] * r, d[2] * r]);
      M('statue', (x, y, z) => {
        const t = clamp(((y - p[1]) * d[1] + (x - p[0]) * d[0]) / (0.052 * (d[0] ** 2 + d[1] ** 2)), 0, 1);
        return capsule(x, y, z, p, q, mix(0.0056, 0.0022, t));
      }, [0, 1, 2].map((k) => Math.min(p[k], q[k]) - 0.012).concat([0, 1, 2].map((k) => Math.max(p[k], q[k]) + 0.012)), 0.0036, color, { stage: 7, order: i * 0.05 });
    }
    M('statue', (x, Y, z) => {
      const y = Y - F;
      return Math.min(capsule(x + 0.064, y, z - 0.012, [0, 0.46, 0], [0, 0.522, 0], 0.0078), extrude(hyp(x + 0.064, z - 0.012) - mix(0.012, 0.0225, clamp((y - 0.515) / 0.02, 0, 1)), y - 0.53, 0.0115, 0.003));
    }, [-0.1, F + 0.44, -0.025, -0.03, F + 0.555, 0.05], 0.0044, color, { stage: 7, order: 0.5 });
    M('flame', (x, Y, z) => {
      const y = Y - F - 0.562;
      return (hyp(x + 0.064, z - 0.012) - 0.0185 * Math.sqrt(clamp(1 - Math.max(y, 0) / 0.042, 0, 1)) + 0.002 * Math.sin(Math.atan2(z - 0.012, x + 0.064) * 5 + y * 90) + (y < 0 ? (y * y) / 0.022 : 0)) * 0.6;
    }, [-0.095, F + 0.535, -0.02, -0.034, F + 0.612, 0.045], 0.0042, '#f0b437', { stage: 7, order: 0.7, gloss: 0.7 });
    M('statue', (x, y, z) => {
      const [a, c] = turn(x - 0.072, z - 0.062, 0.5);
      return rbox(a, y - F - 0.262 - c * 0.3, c, 0.026, 0.043, 0.0075, 0.003) + lumps(x, y, z) * 0.2;
    }, [0.03, F + 0.2, 0.01, 0.12, F + 0.325, 0.115], 0.0046, color, { stage: 7, order: 0.3 });
    guess.push('Her face and the folds of her robe');
  },

  /** Christ the Redeemer on the top of its mountain. */
  redeemer({ M, G, rand, bush, color, guess }) {
    // a steep rock, green at its foot
    const top = (x, z) => {
      const k = hyp(x, z * 1.05);
      return G - 0.03 + 0.24 * smooth(0.95, 0.3, k) + 0.2 * smooth(0.42, 0.1, k) + noise(x * 5 + 3, 0.5, z * 5) * 0.06 * smooth(0.9, 0.5, k) * smooth(0.1, 0.25, k);
    };
    // bare rock at the top, and a forest below it
    const bare = (x, z) => (hyp(x, z) - 0.33 - noise(x * 7, 2.5, z * 7) * 0.13) * 0.7,
      hill = (x, y, z) => smax(Math.max((y - top(x, z)) * 0.7, -y), hyp(x, z) - 0.92, 0.03) + lumps(x, y, z) * 1.6;
    M('ground', (x, y, z) => Math.max(hill(x, y, z), -bare(x, z)), [-0.95, 0, -0.95, 0.95, 0.5, 0.95], 0.0145, '#87a354', { stage: 5, order: 0 });
    M('rock', (x, y, z) => Math.max(hill(x, y - 0.006, z) + noise(x * 15, y * 4, z * 15) * 0.012, bare(x, z) - 0.006, 0.05 - y), [-0.48, 0.04, -0.48, 0.48, 0.5, 0.48], 0.0105, '#a99d88', { stage: 5, order: 0.6 });
    for (let i = 0; i < 90; i++) {
      const a = i * 2.4,
        r = 0.34 + 0.52 * Math.sqrt(rand()),
        [x, z] = [r * Math.cos(a), r * Math.sin(a)];
      bush([x, top(x, z) - 0.006, z], rand.range(1, 2.5), { stage: 8, order: 1 + i * 0.02 }, rand.pick(['#6f8f4a', '#7d9a50', '#5f8248', '#8fa85a']));
    }
    const P = 0.13; // the terrace lies on the top
    M('wall', (x, Y, z) => {
      const y = Y - P,
        k = hyp(x, z);
      return Math.min(extrude(k - 0.115, y - 0.265, 0.035, 0.006), extrude(Math.abs(k - 0.106) - 0.0045, y - 0.305, 0.017, 0.003), rbox(x, y - 0.32, z, 0.05, 0.045, 0.05, 0.005), rbox(x, y - 0.365, z, 0.042, 0.012, 0.042, 0.004)) + lumps(x, Y, z) * 0.5;
    }, [-0.14, P + 0.21, -0.14, 0.14, P + 0.39, 0.14], 0.0072, '#c9bda6', { stage: 5, order: 1 });
    const F = P + 0.372,
      k = 1.28, // the statue is larger than life
      B1 = (x0, y0, z0, x1, y1, z1) => [x0 * k, F + y0 * k, z0 * k, x1 * k, F + y1 * k, z1 * k];
    M('statue', (X, Y, Z) => {
      const [x, y, z] = [X / k, (Y - F) / k, Z / k],
        w = Math.abs(x),
        t = clamp(y / 0.42, 0, 1),
        [rx, rz] = [mix(0.05, 0.047, t) + 0.012 * smooth(0.06, 0, y), mix(0.045, 0.034, t) + 0.01 * smooth(0.06, 0, y)],
        fold = 0.05 * Math.sin(Math.atan2(z, x) * 12) * (1 - 0.7 * t);
      let q = smax((hyp(x / rx, z / rz) - 1 - fold) * rz * 0.85, Math.abs(y - 0.215) - 0.215, 0.022);
      const u = clamp(w / 0.28, 0, 1),
        arm = rbox(x, y - 0.405, z, 0.268, mix(0.03, 0.0165, u), mix(0.027, 0.015, u), 0.01) * 0.92,
        // the wide sleeves hang down
        sleeve = Math.max(Math.abs(z) - 0.011, w - 0.215, 0.405 - y - mix(0.15, 0.026, smooth(0.03, 0.2, w)), y - 0.41) * 0.8;
      q = smin(q, smin(arm, sleeve, 0.014), 0.02);
      q = smin(q, rbox(w - 0.285, y - 0.405, z, 0.026, 0.012, 0.0065, 0.005), 0.006);
      q = smin(q, capsule(x, y, z, [0, 0.42, 0], [0, 0.46, 0.004], 0.015), 0.012);
      return q * k + lumps(X, Y, Z) * 0.35;
    }, B1(-0.33, -0.012, -0.08, 0.33, 0.475, 0.08), 0.0072, color, { stage: 6, order: 0 });
    M('statue', (X, Y, Z) => {
      const [x, y, z] = [X / k, (Y - F) / k - 0.488, Z / k];
      let q = sphere(x, y * 0.82, z - 0.006, 0.0255);
      q = smin(q, sphere(x * 0.92, (y + 0.002) * 0.72, z + 0.008, 0.0275), 0.01); // long hair
      q = smin(q, sphere(x, y + 0.021, z - 0.02, 0.012), 0.012); // the beard
      q = smin(q, capsule(x, y, z, [0, 0.005, 0.029], [0, -0.007, 0.034], 0.004), 0.005);
      return smax(q, -sphere(Math.abs(x) - 0.0105, y - 0.003, z - 0.033, 0.005), 0.004) * k + lumps(X, Y, Z) * 0.2;
    }, B1(-0.045, 0.43, -0.05, 0.045, 0.54, 0.055), 0.0052, color, { stage: 6, order: 0.8 });
    guess.push('The rock and the plants around it');
  },

  /** The Hollywood Sign on its hill. */
  hollywood({ M, G, rand, bush, color, guess }) {
    const top = (x, z) => {
      const ridge = mix(0.52, 0.4, smooth(0.1, 0.8, Math.abs(x - 0.1)));
      return G - 0.03 + ridge * smooth(0.5, -0.52, z) + noise(x * 3.1 + 5, 0.5, z * 3.1) * 0.05 * smooth(0.5, 0.1, z) + noise(x * 8, 3.5, z * 8) * 0.018 * smooth(0.5, 0.2, z);
    };
    M('rock', (x, y, z) => smax(Math.max((y - top(x, z)) * 0.78, -y), hyp(x, z) - 0.94, 0.03) + lumps(x, y, z) * 1.5, [-0.97, 0, -0.97, 0.97, 0.62, 0.55], 0.0145, '#99965a', { stage: 5, order: 0 });
    // the letters as strokes in a box one unit high: [from, to]
    const [U, V] = [0.42, 0.52],
      O = [[0.14, 0], [U - 0.14, 0], [U, 0.2], [U, 0.8], [U - 0.14, 1], [0.14, 1], [0, 0.8], [0, 0.2]],
      ring = (p) => p.map((q, i) => [q, p[(i + 1) % p.length]]),
      ALPHABET = {
        H: [U, [[0, 0], [0, 1]], [[U, 0], [U, 1]], [[0, 0.5], [U, 0.5]]],
        O: [U, ...ring(O)],
        L: [0.34, [[0, 1], [0, 0]], [[0, 0], [0.34, 0]]],
        Y: [0.46, [[0, 1], [0.23, 0.46]], [[0.46, 1], [0.23, 0.46]], [[0.23, 0.46], [0.23, 0]]],
        W: [V + 0.12, [[0, 1], [0.16, 0]], [[0.16, 0], [0.32, 0.8]], [[0.32, 0.8], [0.48, 0]], [[0.48, 0], [0.64, 1]]],
        D: [U, [[0, 0], [0, 1]], [[0, 1], [0.24, 1]], [[0.24, 1], [U, 0.78]], [[U, 0.78], [U, 0.22]], [[U, 0.22], [0.24, 0]], [[0.24, 0], [0, 0]]],
      },
      size = 0.205,
      gap = 0.06,
      text = [...'HOLLYWOOD'],
      wide = text.reduce((s, c) => s + ALPHABET[c][0] * size + gap, -gap);
    let from = -wide / 2;
    text.forEach((c, i) => {
      const [w, ...strokes] = ALPHABET[c],
        x0 = from,
        mid = x0 + (w * size) / 2,
        z0 = 0.02 - 0.1 * mid * mid - 0.05 * Math.abs(mid) + [0, 0.012, -0.012, 0.01, -0.008, 0.012, -0.012, 0.006, -0.004][i],
        y0 = Math.min(top(x0, z0), top(x0 + w * size, z0)) + 0.024,
        o = { stage: 6, order: i * 0.18 };
      from += w * size + gap;
      M('letters', (x, y, z) => {
        let q = 9;
        for (const [a, b] of strokes) q = Math.min(q, capsule(x, y, 0, [x0 + a[0] * size, y0 + a[1] * size, 0], [x0 + b[0] * size, y0 + b[1] * size, 0], 0.0165));
        return extrude(q, z - z0, 0.0105, 0.005) + lumps(x + i, y, z) * 0.4;
      }, [x0 - 0.025, y0 - 0.025, z0 - 0.022, x0 + w * size + 0.025, y0 + size + 0.025, z0 + 0.022], 0.0056, color, o);
      for (const k of [0.16, 0.84]) {
        const x1 = x0 + k * w * size;
        M('post', (x, y, z) => Math.min(capsule(x, y, z, [x1, y0 - 0.06, z0 - 0.012], [x1, y0 + size * 0.7, z0 - 0.012], 0.0048), capsule(x, y, z, [x1, y0 + size * 0.6, z0 - 0.014], [x1, top(x1, z0 - 0.07) - 0.01, z0 - 0.07], 0.0045)), [x1 - 0.01, y0 - 0.08, z0 - 0.085, x1 + 0.01, y0 + size, z0], 0.0056, '#8d8478', { stage: 5, order: 2 + i * 0.1 });
      }
    });
    for (let i = 0, n = 0; i < 400 && n < 54; i++) {
      const [x, z] = [rand.range(-0.85, 0.85), rand.range(-0.6, 0.5)];
      if (hyp(x, z) > 0.86 || (Math.abs(x) < wide / 2 + 0.05 && z > -0.12 && z < 0.12)) continue;
      bush([x, top(x, z) - 0.006, z], rand.range(0.7, 1.7), { stage: 8, order: 1 + n++ * 0.03 }, ['#6f8545', '#7f8f4c', '#5f7a44'][n % 3]);
    }
    // the radio tower on the top of the mountain
    const [tx, tz] = [0.44, -0.5],
      ty = top(tx, tz);
    M('tower', (x, y, z) => {
      const r = mix(0.028, 0.004, clamp((y - ty) / 0.3, 0, 1)),
        leg = hyp(Math.abs(x - tx) - r, Math.abs(z - tz) - r) - 0.0042,
        bar = Math.max(Math.abs((((y / 0.05) % 1) + 1) % 1 - 0.5) * 0.05 - 0.0035, Math.max(Math.abs(x - tx), Math.abs(z - tz)) - r - 0.004, r - 0.006 - Math.max(Math.abs(x - tx), Math.abs(z - tz)));
      return Math.max(Math.min(leg, bar), y - ty - 0.31) * 0.85;
    }, [tx - 0.045, ty - 0.02, tz - 0.045, tx + 0.045, ty + 0.33, tz + 0.045], 0.0052, '#c9503f', { stage: 7, order: 2 });
    guess.push('The shape of the hill, and the plants on it');
  },

  /** The four presidents of Mount Rushmore. */
  rushmore({ M, G, rand, bush, pine, color, guess }) {
    const rock = (x, y, z) => noise(x * 4 + 9, y * 4, z * 4) * 0.05 + Math.abs(noise(x * 9, y * 3 + 4, z * 9)) * 0.045 + noise(x * 21, y * 7, z * 21) * 0.008,
      back = (x) => -0.16 - 0.1 * x * x;
    M('rock', (x, y, z) => {
      const crest = 0.85 - 0.34 * Math.abs(x) ** 2.4 + 0.045 * Math.sin(x * 9 + 1);
      let q = smax(z - back(x) - 0.12 * smooth(0.45, 0.05, y), y - crest, 0.09);
      q = smax(q, hyp(x, z) - 0.93, 0.05);
      return Math.max(q * 0.7 + rock(x, y, z), -y);
    }, [-0.97, 0, -0.97, 0.97, 0.96, 0.14], 0.0155, color, { stage: 5, order: 0 });
    // what fell off while they were carved
    M('rock', (x, y, z) => {
      const h = 0.2 * smooth(0.26, -0.24, z) * smooth(0.8, 0.35, Math.abs(x)) + noise(x * 11, 1.5, z * 11) * 0.028;
      return Math.max((y - G + 0.02 - h) * 0.7, -y, hyp(x, z) - 0.9) + lumps(x, y, z) * 2.2;
    }, [-0.8, 0, -0.45, 0.8, 0.28, 0.34], 0.0125, '#bdb1a0', { stage: 5, order: 0.6 });
    const heads = [
      { at: [-0.41, 0.6, -0.075], yaw: 0.16, nod: 0.02, s: 1.42, hair: 1, chin: 1 },
      { at: [-0.135, 0.585, -0.135], yaw: 0.06, nod: 0.12, s: 1.32, hair: 0.95, chin: 0.9 },
      { at: [0.125, 0.53, -0.17], yaw: -0.04, nod: -0.02, s: 1.26, hair: 0.6, chin: 0.95, moustache: true, glasses: true },
      { at: [0.395, 0.535, -0.085], yaw: -0.24, nod: -0.02, s: 1.36, hair: 0.8, chin: 1.05, beard: true },
    ];
    heads.forEach((k, i) => {
      const [cx, cy, cz] = k.at,
        head = (X, Y, Z) => {
          let [x, z] = turn((X - cx) / k.s, (Z - cz) / k.s, -k.yaw),
            y = (Y - cy) / k.s;
          [y, z] = [y * Math.cos(k.nod) - z * Math.sin(k.nod), y * Math.sin(k.nod) + z * Math.cos(k.nod)];
          const w = Math.abs(x);
          let q = (hyp(x / 0.086, (y - 0.018) / 0.112, z / 0.1) - 1) * 0.086; // the skull
          q = smin(q, (hyp(x / (0.066 * k.chin), (y + 0.055) / 0.085, (z - 0.018) / 0.078) - 1) * 0.066, 0.03); // the jaw
          q = smin(q, capsule(w, y, z, [0.012, 0.045, 0.094], [0.055, 0.04, 0.075], 0.0125), 0.014); // the brow
          q = smax(q, -(hyp((w - 0.034) / 1.25, y - 0.02, z - 0.1) - 0.0185), 0.012); // the eyes lie deep
          q = Math.min(q, hyp((w - 0.033) / 1.2, y - 0.018, z - 0.077) - 0.0125);
          q = smin(q, capsule(x, y, z, [0, 0.032, 0.094], [0, -0.018, 0.117], 0.0115), 0.009); // the nose
          q = smin(q, hyp(w - 0.0095, y + 0.02, z - 0.107) - 0.0095, 0.007);
          q = smin(q, hyp(w - 0.045, (y + 0.012) * 0.8, z - 0.07) - 0.021, 0.02); // the cheeks
          q = smin(q, capsule(w, y, z, [0, -0.052, 0.094], [0.02, -0.055, 0.087], 0.0068), 0.007); // the lips
          q = smin(q, capsule(w, y, z, [0, -0.064, 0.092], [0.015, -0.065, 0.087], 0.006), 0.005);
          q = smin(q, hyp(x, y + 0.092, z - 0.078) - 0.021 * k.chin, 0.02); // the chin
          // the hair, over the top and beside the face
          const swept = 0.0035 * Math.sin((y * 0.55 + z * 0.8) * 150 + w * 40),
            hair = Math.max((hyp(x / 0.104, (y - 0.028) / 0.138, (z + 0.02) / 0.112) - 1) * 0.1, z - 0.07 + 0.5 * Math.max(0, y - 0.07) + w * 0.6) + swept;
          q = smin(q, hair + (1 - k.hair) * 0.012, 0.016);
          // long hair over the ears, in rolls
          if (k.hair > 0.8) q = smin(q, hyp((w - 0.088) * 1.15, (y + 0.028) * 0.5, z + 0.006) - 0.029 * k.hair + swept, 0.01);
          else q = smin(q, hyp((w - 0.09) * 1.6, (y - 0.0) * 0.55, z - 0.012) - 0.016, 0.006); // an ear
          if (k.moustache) q = smin(q, capsule(w, y, z, [0.004, -0.038, 0.104], [0.04, -0.052, 0.088], 0.0125), 0.006);
          if (k.glasses) q = Math.min(q, hyp(hyp(w - 0.034, y - 0.02) - 0.023, z - 0.094 + w * 0.12) - 0.0045);
          if (k.beard) {
            q = smin(q, Math.max((hyp(x / 0.076, (y + 0.082) / 0.062, (z - 0.026) / 0.07) - 1) * 0.062, y + 0.068 - Math.max(0, w - 0.03) * 1.7), 0.01) + 0.0025 * Math.sin(x * 120) * smooth(-0.06, -0.09, y);
            q = smin(q, capsule(w, y, z, [0.074, 0.03, 0.03], [0.064, -0.08, 0.036], 0.015), 0.01);
          }
          return q * k.s;
        };
      // under the chin the rock was never finished: it slopes down to the rubble
      const chin = cy - 0.115 * k.s,
        apron = (x, y, z) => smax(smax((z - cz - 0.035 - 0.3 * Math.max(0, chin - y)) * 0.95, Math.abs(x - cx) - 0.2, 0.09), y - chin + 0.01, 0.07) + noise(x * 8, y * 3, z * 8) * 0.05;
      M('statue', (x, y, z) => smin(head(x, y, z), apron(x, y, z), 0.05) + lumps(x, y, z) * 0.6, [cx - 0.21, 0.1, cz - 0.16, cx + 0.21, cy + 0.23, cz + 0.24], 0.0082, color, { stage: 6, order: i * 0.5 });
    });
    for (let i = 0, n = 0; i < 300 && n < 20; i++) {
      const [x, z] = [rand.range(-0.8, 0.8), rand.range(0.12, 0.6)];
      if (hyp(x, z) > 0.84 || Math.abs(x) < 0.55 * smooth(0.62, 0.3, z)) continue;
      pine([x, G, z], rand.range(0.8, 1.25), { stage: 8, order: 1 + n++ * 0.05 });
    }
    for (let i = 0; i < 12; i++) bush([rand.range(-0.6, 0.6), G, rand.range(0.24, 0.42)], rand.range(0.6, 1.1), { stage: 8, order: 2 + i * 0.03 });
    guess.push('The faces are a small copy, not a measured one', 'The shape of the rock');
  },

  /** Stonehenge as it stands today, stone by stone. */
  henge({ M, G, B, rand, unit, guess }) {
    const stone = (x, z, a, hw, h, hd, i, { y = G - 0.01, order = 0, lean = 0 } = {}) => {
      const tone = ['#b9b2a4', '#c4bcab', '#aea798', '#bdb39c'][i % 4],
        r = hyp(hw, hd) + 0.03;
      M('rock', (X, Y, Z) => {
        const [p, q] = turn(X - x, Z - z, a),
          k = clamp((Y - y) / h, 0, 1);
        return rbox(p - lean * (Y - y), Y - y - h / 2, q, hw * mix(1, 0.84, k), h / 2, hd * mix(1, 0.86, k), 0.013) + noise(X * 13 + i * 3, Y * 13, Z * 13) * 0.008 + lumps(X, Y, Z, i) * 1.3;
      }, [x - r, y - 0.02, z - r, x + r, y + h + 0.02, z + r], 0.0088, tone, { stage: 5, order });
    };
    const R = 15.3 * unit,
      spot = (i) => 50 + (i - 0.5) * 12, // the first stone stands beside the line to the sunrise
      face = (b) => {
        const [x, z] = B(b, 1);
        return Math.atan2(x, z);
      };
    const H = 0.185;
    for (const i of [1, 2, 3, 4, 5, 6, 7, 10, 11, 16, 21, 22, 23, 27, 28, 29, 30]) stone(...B(spot(i), R), face(spot(i)), i === 11 ? 0.026 : 0.042, H * (i === 11 ? 0.6 : i === 16 ? 0.95 : 1), 0.026, i, { order: i * 0.08 });
    for (const i of [30, 31, 32, 35, 37, 52]) {
      const b = spot(i > 30 ? i - 30 : i) + 6;
      stone(...B(b, R), face(b), R * 0.106, 0.036, 0.029, i, { y: G + H - 0.012, order: 3 + (i % 30) * 0.05 });
    }
    // the horseshoe of taller pairs inside. Three pairs still carry their stone
    for (const [b, whole, h] of [[104, 1, 0.235], [163, 1, 0.25], [230, 0, 0.285], [297, 1, 0.25], [356, 0, 0.23]]) {
      const [x, z] = B(b, 6.9 * unit),
        a = face(b),
        side = [Math.cos(a), -Math.sin(a)];
      for (const k of whole ? [-1, 1] : [1]) stone(x + side[0] * k * 0.052, z + side[1] * k * 0.052, a, 0.041, h, 0.029, b + k, { order: 2 + b * 0.002 });
      if (whole) stone(x, z, a, 0.101, 0.042, 0.033, b, { y: G + h - 0.012, order: 3.6 + b * 0.001 });
      else stone(...B(b - 12, 4.6 * unit), a + 0.5, 0.09, 0.034, 0.036, b + 2, { order: 0.4 });
    }
    // the small bluestones, and some that fell
    for (let i = 0; i < 17; i++) stone(...B(i * 21.2 + 8, 11.4 * unit + rand.range(-0.01, 0.01)), rand() * 3, rand.range(0.014, 0.02), rand.range(0.035, 0.085), 0.013, i, { order: 1 + i * 0.05, lean: rand.range(-0.2, 0.2) });
    for (const [b, r] of [[176, 15], [196, 14.4], [222, 15.6], [262, 14.8]]) stone(...B(b, r * unit), face(b) + rand.range(-0.6, 0.6), 0.075, 0.03, 0.036, b, { order: 0.3 });
    guess.push('The exact shape of each stone');
  },

  /** The Gateway Arch: a hanging chain turned upside down, with three-cornered legs. */
  arch({ M, G, color }) {
    const [half, high, K, n] = [0.635, 1.3, 2.9, 64],
      y = (x) => G - 0.02 + high * (1 - (Math.cosh((K * x) / half) - 1) / (Math.cosh(K) - 1)),
      P = Array.from({ length: n + 1 }, (_, i) => {
        // even steps along the curve, not along the ground
        const u = (2 * i) / n - 1,
          x = half * Math.sign(u) * Math.log(1 + Math.abs(u) * (Math.exp(K) - 1)) / K;
        return [x, y(x)];
      }),
      f = (x, yy, z, from, to) => {
        let best = 9,
          off = 0,
          r = 0;
        for (let i = Math.max(1, from - 2); i <= Math.min(n, to + 2); i++) {
          const [a, b] = [P[i - 1], P[i]],
            d = [b[0] - a[0], b[1] - a[1]],
            l = hyp(...d),
            t = clamp(((x - a[0]) * d[0] + (yy - a[1]) * d[1]) / (l * l), 0, 1),
            e = [x - a[0] - t * d[0], yy - a[1] - t * d[1]],
            m = hyp(...e);
          if (m < best) {
            best = m;
            off = (e[1] * d[0] - e[0] * d[1]) / l; // away from the middle of the arch
            r = mix(0.024, 0.062, (Math.abs(i - 1 + t - n / 2) / (n / 2)) ** 1.6);
          }
        }
        const along = Math.sqrt(Math.max(0, best * best - off * off));
        // flat on the outside, an edge on the inside
        return Math.max(smax(off - r * 0.5, Math.abs(z) * 0.866 - (off + r) * 0.5, 0.004), along - 0.002);
      };
    const parts = 16;
    for (let k = 0; k < parts; k++) {
      const [i, j] = [(k * n) / parts, ((k + 1) * n) / parts],
        at = P.slice(i, j + 1),
        m = 0.075;
      M('wall', (x, yy, z) => {
        const a = P[i],
          b = P[j],
          da = [P[i + 1][0] - a[0], P[i + 1][1] - a[1]],
          db = [b[0] - P[j - 1][0], b[1] - P[j - 1][1]];
        return Math.max(f(x, yy, z, i, j), i ? -((x - a[0]) * da[0] + (yy - a[1]) * da[1]) / hyp(...da) - 0.004 : -9, j < n ? ((x - b[0]) * db[0] + (yy - b[1]) * db[1]) / hyp(...db) - 0.004 : -9, -yy) + lumps(x, yy, z) * 0.3;
      }, [Math.min(...at.map((p) => p[0])) - m, Math.min(...at.map((p) => p[1])) - m, -m, Math.max(...at.map((p) => p[0])) + m, Math.max(...at.map((p) => p[1])) + m, m], 0.0078, color, { stage: 5, order: Math.min(k, parts - 1 - k) * 0.35, gloss: 0.65 });
    }
  },

  /** The Washington Monument in its ring of flags. */
  obelisk({ M, G, color, guess }) {
    const H = 1.36,
      half = (y) => mix(0.072, 0.046, clamp((y - G) / H, 0, 1)),
      split = G + H * 0.28; // the work stopped here for more than twenty years
    const shaft = (a, b, paint, order) => M('wall', (x, y, z) => smax(Math.max(Math.abs(x), Math.abs(z)) - half(y), Math.abs(y - (a + b) / 2) - (b - a) / 2, 0.004) + lumps(x, y, z) * 0.4, [-0.09, a - 0.015, -0.09, 0.09, b + 0.015, 0.09], 0.0082, paint, { stage: 5, order });
    shaft(G - 0.02, split + 0.002, color, 0);
    shaft(split, G + (H * 2) / 3, '#dccdb4', 1);
    shaft(G + (H * 2) / 3 - 0.004, G + H, '#dccdb4', 2);
    M('roof', (x, y, z) => smax((Math.max(Math.abs(x), Math.abs(z)) - mix(0.047, 0.001, clamp((y - G - H) / 0.1, 0, 1))) * 0.9, G + H - 0.004 - y, 0.003) + lumps(x, y, z) * 0.2, [-0.06, G + H - 0.015, -0.06, 0.06, G + H + 0.115, 0.06], 0.0062, '#e6dac4', { stage: 6, order: 0 });
    for (const k of [-1, 1]) M('pane', (x, y, z) => rbox(Math.abs(x) - 0.014, y - G - H - 0.022, z - k * 0.037, 0.0045, 0.0042, 0.004, 0.0015), [-0.026, G + H + 0.012, k * 0.037 - 0.008, 0.026, G + H + 0.034, k * 0.037 + 0.008], 0.003, '#4b4a52', { stage: 7, order: 1 });
    M('ground', (x, y, z) => extrude(hyp(x, z) - 0.235, y - G - 0.004, 0.009, 0.004) + lumps(x, y, z) * 0.5, [-0.26, 0, -0.26, 0.26, 0.055, 0.26], 0.009, '#e3d6bd', { stage: 5, order: 0 });
    const n = 24;
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) * 2 * Math.PI) / n,
        [x0, z0] = [0.215 * Math.cos(a), 0.215 * Math.sin(a)],
        o = { stage: 7, order: 1 + i * 0.06 };
      M('pole', (x, y, z) => capsule(x, y, z, [x0, G, z0], [x0, G + 0.1, z0], 0.0032), [x0 - 0.009, G, z0 - 0.009, x0 + 0.009, G + 0.11, z0 + 0.009], 0.0042, '#e9e4d8', o);
      M('flag', (x, y, z) => Math.max(rbox(x - x0 - 0.021, y - G - 0.086, z - z0 - 0.003 * Math.sin((x - x0) * 150), 0.0185, 0.0125, 0.0028, 0.002), x0 + 0.014 - x), [x0 + 0.008, G + 0.066, z0 - 0.011, x0 + 0.046, G + 0.105, z0 + 0.011], 0.0036, '#d6594c', o);
      M('flag', (x, y, z) => rbox(x - x0 - 0.0095, y - G - 0.086, z - z0 - 0.003 * Math.sin((x - x0) * 150), 0.008, 0.0125, 0.0032, 0.002), [x0 - 0.003, G + 0.066, z0 - 0.011, x0 + 0.023, G + 0.105, z0 + 0.011], 0.0036, '#4d6fa5', o);
    }
    guess.push('How many flags there are. In life there are 50');
  },

  /** The Great Sphinx: the body of a lion and the head of a king. */
  sphinx({ M, B, G, color, guess }) {
    const [ex, ez] = B(90, 1), // it looks to the east
      // the body in its own direction: `s` to the front, `d` to its left and right
      own = (x, z) => [x * ex + z * ez, -x * ez + z * ex],
      layers = (y) => 0.0018 * Math.sin(y * 105) + 0.0012 * Math.sin(y * 247 + 1);
    const box = (s0, y0, s1, y1, d) => {
      const c = [[s0, -d], [s0, d], [s1, -d], [s1, d]].map(([s, e]) => [s * ex - e * ez, s * ez + e * ex]);
      return [Math.min(...c.map((p) => p[0])), y0, Math.min(...c.map((p) => p[1])), Math.max(...c.map((p) => p[0])), y1, Math.max(...c.map((p) => p[1]))];
    };
    M('rock', (x, y, z) => {
      const [s, d] = own(x, z);
      return rbox(s + 0.02, y - G, d, 0.74, 0.03, 0.24, 0.012) + lumps(x, y, z) * 1.4;
    }, box(-0.8, 0, 0.76, 0.08, 0.28), 0.0115, '#c9a56e', { stage: 5, order: 0 });
    M('statue', (x, y, z) => {
      const [s, d] = own(x, z),
        w = Math.abs(d),
        top = mix(0.3, 0.262, smooth(-0.5, 0.1, s));
      let q = rbox(s + 0.2, y - top / 2, d, 0.37, top / 2, 0.112 - 0.03 * smooth(0.1, 0.3, y), 0.06); // the body
      q = smin(q, (hyp((s + 0.43) / 0.17, (y - 0.12) / 0.16, (w - 0.09) / 0.085) - 1) * 0.085, 0.04); // the hind legs
      q = smin(q, capsule(s, y, w, [-0.42, 0.075, 0.155], [-0.2, 0.07, 0.165], 0.038), 0.02);
      q = smin(q, capsule(s, y, d, [0.1, 0.13, 0], [0.18, 0.33, 0], 0.092), 0.05); // the chest
      q = smin(q, rbox(s - 0.4, y - 0.085, w - 0.098, 0.27, 0.047, 0.042, 0.022), 0.03); // the front paws
      return q + layers(y) + lumps(x, y, z);
    }, box(-0.66, 0.02, 0.72, 0.42, 0.24), 0.0092, color, { stage: 5, order: 0.6 });
    M('statue', (x, y, z) => {
      const [s0, d] = own(x, z),
        s = s0 - 0.2,
        w = Math.abs(d),
        h = y - 0.47;
      let q = (hyp(s / 0.085, h / 0.108, d / 0.078) - 1) * 0.078; // the face
      // the cloth over the head, wide beside the neck
      const cloth = Math.max(w - mix(0.142, 0.088, smooth(-0.13, 0.1, h)), Math.abs(s + 0.04) - 0.062, h - 0.103 + w * 0.32, -0.145 - h);
      q = smin(q, cloth * 0.85 + 0.0011 * Math.sin(h * 210), 0.012);
      q = smin(q, capsule(s, h, d, [-0.03, -0.12, 0], [0, -0.06, 0], 0.062), 0.03); // the neck
      q = smin(q, capsule(s, h, w, [0.08, 0.034, 0.008], [0.062, 0.03, 0.044], 0.0095), 0.01);
      q = smax(q, -(hyp(s - 0.088, h - 0.012, (w - 0.03) / 1.3) - 0.0135), 0.008); // the eyes
      q = Math.min(q, hyp(s - 0.071, h - 0.011, (w - 0.03) / 1.2) - 0.0105);
      q = smin(q, capsule(s, h, d, [0.084, 0.012, 0], [0.09, -0.012, 0], 0.0085), 0.01); // what is left of the nose
      q = smin(q, capsule(s, h, w, [0.08, -0.045, 0], [0.073, -0.044, 0.025], 0.0075), 0.008);
      return q + lumps(x, y, z) * 0.6;
    }, box(0.02, 0.29, 0.33, 0.6, 0.17), 0.0068, mixed(color), { stage: 6, order: 0 });
    guess.push('How worn the stone is');
  },

  /** A big wheel, with as many cabins as the real one. */
  wheel({ M, G, put, shape, place, color, form, guess }) {
    const r = 0.52,
      n = form.cabins || 28,
      far = form.round,
      yH = G + r + (far ? 0.11 : 0.1),
      gap = far ? 0.017 : 0.03,
      out = far ? 0.034 : 0.026,
      steel = '#e4e6e8';
    // the ring, in quarters
    for (let k = 0; k < 8; k++) {
      const [a, b] = [(k * Math.PI) / 4, ((k + 1) * Math.PI) / 4],
        at = [0, 0.5, 1].map((t) => [Math.cos(mix(a, b, t)), Math.sin(mix(a, b, t))]),
        inner = far ? 0.93 : 0.86;
      M('ring', (x, y, z) => {
        const [p, q] = [x, y - yH],
          d = hyp(p, q),
          v = Math.max(-(p * -Math.sin(a) + q * Math.cos(a)), p * -Math.sin(b) + q * Math.cos(b)) - 0.003;
        return Math.max(Math.min(hyp(d - r, Math.abs(z) - gap) - 0.0088, hyp(d - r * inner, Math.abs(z) - gap * 0.7) - 0.0055), v);
      }, [Math.min(...at.map((p) => Math.min(p[0], p[0] * inner))) * r - 0.02, yH + Math.min(...at.map((p) => Math.min(p[1], p[1] * inner))) * r - 0.02, -gap - 0.018, Math.max(...at.map((p) => Math.max(p[0], p[0] * inner))) * r + 0.02, yH + Math.max(...at.map((p) => Math.max(p[1], p[1] * inner))) * r + 0.02, gap + 0.018], 0.0062, color, { stage: 6, order: k * 0.2 });
    }
    const spokes = far ? n : n / 2,
      spoke = shape(`spoke${far ? 1 : 0}`, (x, y, z) => capsule(x, y, Math.abs(z), [0, 0.03, 0.028], [0, r, gap * 0.6], far ? 0.0028 : 0.0042), [-0.012, 0.02, -0.045, 0.012, r + 0.01, 0.045], far ? 0.0042 : 0.005),
      rung = shape(`rung${far ? 1 : 0}`, (x, y, z) => Math.min(capsule(x, y, z, [0, r, -gap], [0, r, gap], 0.0045), capsule(x, y, Math.abs(z), [0, r * (far ? 0.93 : 0.86), gap * 0.7], [0, r + out * 0.5, gap], 0.004)), [-0.012, r * 0.84, -gap - 0.012, 0.012, r + out, gap + 0.012], 0.005);
    for (let i = 0; i < spokes; i++) place('spoke', put(spoke, [0, yH, 0], 0, 1, (i * 2 * Math.PI) / spokes), steel, { stage: 6, order: 1.2 + i * 0.03 });
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) * 2 * Math.PI) / n,
        o = { stage: 7, order: i * 0.05 },
        p = [-Math.sin(a) * (r + out), yH + Math.cos(a) * (r + out), 0];
      place('spoke', put(rung, [0, yH, 0], 0, 1, a), steel, { stage: 6, order: 2 + i * 0.03 });
      if (far) {
        place('cabin', put(shape('capsule', (x, y, z) => (hyp(x / 0.021, y / 0.021, z / 0.034) - 1) * 0.02, [-0.03, -0.03, -0.044, 0.03, 0.03, 0.044], 0.0054), p), '#6f93a8', { ...o, gloss: 0.8 });
        place('cabin', put(shape('capsule-ring', (x, y, z) => hyp(hyp(x, y) - 0.0195, Math.abs(z) - 0.011) - 0.0042, [-0.03, -0.03, -0.024, 0.03, 0.03, 0.024], 0.0048), p), steel, o);
      } else {
        place('cabin', put(shape('cabin', (x, y, z) => Math.min(rbox(x, y + 0.012, z, 0.0195, 0.0085, 0.026, 0.004), rbox(x, y - 0.0185, z, 0.0205, 0.0052, 0.028, 0.004)), [-0.03, -0.03, -0.036, 0.03, 0.032, 0.036], 0.0052), p), color, o);
        place('cabin', put(shape('cabin-glass', (x, y, z) => rbox(x, y - 0.004, z, 0.0165, 0.0125, 0.023, 0.003), [-0.026, -0.02, -0.032, 0.026, 0.026, 0.032], 0.005), p), '#3f6f86', { ...o, gloss: 0.7 });
      }
    }
    M('hub', (x, y, z) => Math.min(extrude(hyp(x, y - yH) - 0.03, z, 0.085, 0.008), extrude(hyp(x, y - yH) - 0.044, Math.abs(z) - 0.03, 0.009, 0.004)), [-0.06, yH - 0.06, -0.1, 0.06, yH + 0.06, 0.1], 0.0068, steel, { stage: 5, order: 2 });
    const legs = far && n === 32 ? [-1] : [-1, 1]; // the London Eye leans on one side only
    for (const k of legs) {
      const z0 = k * (legs.length > 1 ? 0.15 : 0.24);
      M('leg', (x, y, z) => capsule(Math.abs(x), y, z, [0.012, yH, k * 0.082], [far ? 0.2 : 0.23, G - 0.01, z0], 0.0175) + lumps(x, y, z) * 0.3, [-0.27, G - 0.02, Math.min(z0, k * 0.082) - 0.03, 0.27, yH + 0.03, Math.max(z0, k * 0.082) + 0.03], 0.0074, color, { stage: 5, order: 1 });
      M('pier', (x, y, z) => rbox(Math.abs(x) - (far ? 0.2 : 0.23), y - G - 0.01, z - z0, 0.04, 0.03, 0.036, 0.008) + lumps(x, y, z), [-0.29, 0, z0 - 0.06, 0.29, 0.09, z0 + 0.06], 0.0088, STONE, { stage: 5, order: 0.5 });
    }
    if (legs.length < 2)
      M('leg', (x, y, z) => capsule(Math.abs(x), y, z, [0.012, yH, -0.08], [0.1, G, -0.52], 0.0052), [-0.12, G - 0.01, -0.54, 0.12, yH + 0.01, -0.07], 0.0062, steel, { stage: 6, order: 0.6 });
    // the platform where people get in
    M('deck', (x, y, z) => Math.min(rbox(x, y - G - 0.02, z, 0.31, 0.022, 0.1, 0.006), rbox(Math.abs(x) - 0.17, y - G - 0.085, z, 0.075, 0.008, 0.07, 0.004), Math.max(hyp(Math.abs(Math.abs(x) - 0.17) - 0.062, Math.abs(z) - 0.055) - 0.0055, y - G - 0.085)) + lumps(x, y, z) * 0.6, [-0.34, 0, -0.13, 0.34, 0.15, 0.13], 0.0082, '#b98f62', { stage: 5, order: 0.8 });
    guess.push('The platform under the wheel', 'Which way the wheel faces');
  },
};
/** The king's face was painted once. A little of that color is left. */
const mixed = (c) => '#' + [1, 3, 5].map((i, k) => Math.round(mix(parseInt(c.slice(i, i + 2), 16), [201, 130, 88][k], 0.18)).toString(16).padStart(2, '0')).join('');

/** Makes one landmark. `form` comes from sights.js, `facing` is the way it looks on the base, as a vector. */
export function monument(kit, form) {
  const { add, put, shape, T, G, R, rand, clayify } = kit,
    [fx, fz] = T([kit.front[0] * R, kit.front[1] * R]),
    A = Math.atan2(fx, fz), // from the landmark's own space to the base
    size = form.scale || 1,
    F = Math.atan2(kit.front[0], kit.front[1]), // the compass direction of the person who looks at it
    place = (kind, g, color, o) => add(kind, put(g, [0, G * (1 - size), 0], A, size), color, o),
    M = (kind, f, box, h, color, o) => place(kind, mesh(f, box, h / size ** 0.5), color, o),
    /** A point at a compass direction (in degrees) and a distance from the middle. */
    B = (deg, r) => [r * Math.sin(F - (deg * Math.PI) / 180), r * Math.cos(F - (deg * Math.PI) / 180)],
    bush = (p, s, o, color = rand.pick(['#7f9a52', '#6f8c4c', '#93a85c'])) =>
      place('tree', put(shape('bush', (x, y, z) => smin(sphere(x, y - 0.012, z, 0.017), Math.min(sphere(x - 0.013, y - 0.008, z - 0.004, 0.012), sphere(x + 0.012, y - 0.009, z + 0.006, 0.0125)), 0.008) + noise(x * 90, y * 90, z * 90) * 0.0022, [-0.034, -0.014, -0.03, 0.034, 0.038, 0.03], 0.0062), p, rand() * 6, s), color, o),
    pine = (p, s, o) =>
      place('tree', put(shape('little-pine', (x, y, z) => {
        let q = capsule(x, y, z, [0, 0, 0], [0, 0.05, 0], 0.007);
        for (let i = 0; i < 3; i++) q = Math.min(q, smax((hyp(x, z) - mix(0.044 - i * 0.009, 0.003, clamp((y - 0.03 - i * 0.032) / 0.055, 0, 1))) * 0.8, 0.03 + i * 0.032 - y, 0.006));
        return q + lumps(x, y, z) * 0.5;
      }, [-0.055, -0.01, -0.055, 0.055, 0.165, 0.055], 0.0075), p, rand() * 6, s), rand.pick(['#4f7a4a', '#5b8650', '#476f4a']), o);
  MONUMENTS[form.sight]({ ...kit, M, B, place, bush, pine, form, foot: form.foot / R, unit: 1 / R, color: clayify(form.color) || form.color });
}
