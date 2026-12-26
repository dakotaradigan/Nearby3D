// A laser scan from the air -> clay pieces. The points measure the real roofs, so nobody has to guess the shape.
// `pts` holds six numbers for each point: x east, y north and z up in metres, the class (2 is ground), which echo it is, and how many echoes the pulse had.
import { intersection, union } from 'polyclip-ts';
const hyp = Math.hypot,
  clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const area = (r) =>
  r.reduce((s, p, i) => {
    const q = r[(i + 1) % r.length];
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0) / 2;
const inRing = (r, x, y) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
};
const segDist = (x, y, a, b) => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return hyp(x - a[0] - t * dx, y - a[1] - t * dy);
};
const pick = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];

/** The main direction of the walls, so the grid lies along them and straight walls stay straight. */
function bearing(rings) {
  let x = 0,
    y = 0;
  for (const r of rings)
    r.forEach((p, i) => {
      const q = r[(i + 1) % r.length],
        a = Math.atan2(q[1] - p[1], q[0] - p[0]) * 4,
        l = hyp(q[0] - p[0], q[1] - p[1]);
      x += Math.cos(a) * l * l;
      y += Math.sin(a) * l * l;
    });
  return Math.atan2(y, x) / 4;
}
/** Give every empty cell the value of the closest full one, up to `far` cells away. */
function spread(g, nu, nv, far = 1e9) {
  let edge = [];
  for (let i = 0; i < g.length; i++) if (g[i] === g[i]) edge.push(i);
  for (let d = 0; edge.length && d < far; d++) {
    const next = [];
    for (const i of edge) {
      const u = i % nu,
        v = (i / nu) | 0;
      for (const [a, b] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const p = u + a,
          q = v + b,
          k = q * nu + p;
        if (p < 0 || q < 0 || p >= nu || q >= nv || g[k] === g[k]) continue;
        g[k] = g[i];
        next.push(k);
      }
    }
    edge = next;
  }
  return g;
}
const boxed = (g, nu, nv, w, own = null) => {
  // a mean over neighbours. With `own`, only over cells for which own(i) is true
  let a = g;
  for (const [su, sv] of [
    [1, 0],
    [0, 1],
  ]) {
    const o = new Float32Array(g.length);
    for (let v = 0; v < nv; v++)
      for (let u = 0; u < nu; u++) {
        const i = v * nu + u;
        let s = 0,
          n = 0;
        for (let k = -w; k <= w; k++) {
          const p = u + k * su,
            q = v + k * sv,
            j = q * nu + p;
          if (p < 0 || q < 0 || p >= nu || q >= nv || (own && !own(j))) continue;
          s += a[j];
          n++;
        }
        o[i] = n ? s / n : a[i];
      }
    a = o;
  }
  return a;
};
/** The outlines of a mask as rings of grid corners. */
function trace(mask, nu, nv) {
  const at = (u, v) => u >= 0 && v >= 0 && u < nu && v < nv && mask[v * nu + u],
    next = new Map(),
    key = (u, v) => v * (nu + 1) + u,
    put = (a, b, c, d) => {
      const k = key(a, b);
      if (!next.has(k)) next.set(k, []);
      next.get(k).push([c, d]);
    };
  for (let v = 0; v < nv; v++)
    for (let u = 0; u < nu; u++) {
      if (!at(u, v)) continue;
      if (!at(u, v - 1)) put(u, v, u + 1, v);
      if (!at(u + 1, v)) put(u + 1, v, u + 1, v + 1);
      if (!at(u, v + 1)) put(u + 1, v + 1, u, v + 1);
      if (!at(u - 1, v)) put(u, v + 1, u, v);
    }
  const rings = [];
  for (const [k, list] of next)
    while (list.length) {
      const ring = [];
      let u = k % (nu + 1),
        v = Math.floor(k / (nu + 1)),
        du = 0,
        dv = 0;
      for (;;) {
        const l = next.get(key(u, v));
        if (!l?.length) break;
        // where two corners touch, turn left, so the rings stay apart
        let n = 0;
        if (l.length > 1) n = l.reduce((m, q, i) => (du * (q[1] - v) - dv * (q[0] - u) > du * (l[m][1] - v) - dv * (l[m][0] - u) ? i : m), 0);
        const [p, q] = l.splice(n, 1)[0];
        ring.push([u, v]);
        [du, dv, u, v] = [p - u, q - v, p, q];
      }
      if (ring.length > 3) rings.push(ring);
    }
  return rings;
}
/** The line where a soft mask passes one half, as smooth rings in cells. */
function contour(g, nu, nv) {
  const at = (u, v) => (u < 0 || v < 0 || u >= nu || v >= nv ? 0 : g[v * nu + u]),
    next = new Map(),
    W = nu + 3,
    // a point on the edge from (u, v) to its neighbour: k = 0 to the right, k = 1 upward
    id = (u, v, k) => ((v + 1) * W + u + 1) * 2 + k,
    spot = (e) => {
      const k = e & 1,
        n = e >> 1,
        u = (n % W) - 1,
        v = Math.floor(n / W) - 1,
        a = at(u, v),
        t = (0.5 - a) / (at(u + 1 - k, v + k) - a);
      return k ? [u + 0.5, v + 0.5 + t] : [u + 0.5 + t, v + 0.5];
    };
  for (let v = -1; v < nv; v++)
    for (let u = -1; u < nu; u++) {
      const a = at(u, v) > 0.5,
        b = at(u + 1, v) > 0.5,
        c = at(u + 1, v + 1) > 0.5,
        d = at(u, v + 1) > 0.5,
        n = a + b + c + d;
      if (!n || n === 4) continue;
      const B = id(u, v, 0),
        R = id(u + 1, v, 1),
        T = id(u, v + 1, 0),
        L = id(u, v, 1),
        go = (p, q) => next.set(p, q);
      // the full side stays on the left
      if (a && !b && !c && !d) go(B, L);
      else if (b && !a && !c && !d) go(R, B);
      else if (c && !a && !b && !d) go(T, R);
      else if (d && !a && !b && !c) go(L, T);
      else if (a && b && !c && !d) go(R, L);
      else if (b && c && !a && !d) go(T, B);
      else if (c && d && !a && !b) go(L, R);
      else if (d && a && !b && !c) go(B, T);
      else if (!a && b && c && d) go(L, B);
      else if (a && !b && c && d) go(B, R);
      else if (a && b && !c && d) go(R, T);
      else if (a && b && c && !d) go(T, L);
      else if (a && c) go(B, L), go(T, R);
      else go(R, B), go(L, T);
    }
  const rings = [];
  while (next.size) {
    const [s] = next.keys(),
      ring = [];
    for (let e = s; next.has(e); ) {
      const q = next.get(e);
      next.delete(e);
      ring.push(spot(e));
      e = q;
    }
    if (ring.length > 3) rings.push(ring);
  }
  return rings;
}
/** Fewer corners: a wall that runs across the grid in steps becomes one line. Lines close to the grid's own direction snap to it. */
function plain(ring, tol) {
  const cut = (r) => {
    if (r.length < 3) return r;
    let m = 0,
      k = 0;
    for (let i = 1; i < r.length - 1; i++) {
      const d = segDist(r[i][0], r[i][1], r[0], r[r.length - 1]);
      if (d > m) [m, k] = [d, i];
    }
    return m > tol ? [...cut(r.slice(0, k + 1)).slice(0, -1), ...cut(r.slice(k))] : [r[0], r[r.length - 1]];
  };
  // start at the corner that is farthest from the middle, because a start is never dropped
  const c = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]),
    s = ring.reduce((m, p, i) => (hyp(p[0] - c[0], p[1] - c[1]) > hyp(ring[m][0] - c[0], ring[m][1] - c[1]) ? i : m), 0),
    turned = [...ring.slice(s), ...ring.slice(0, s)],
    half = turned.reduce((m, p, i) => (hyp(p[0] - turned[0][0], p[1] - turned[0][1]) > hyp(turned[m][0] - turned[0][0], turned[m][1] - turned[0][1]) ? i : m), 0),
    out = [...cut(turned.slice(0, half + 1)).slice(0, -1), ...cut([...turned.slice(half), turned[0]]).slice(0, -1)].map((p) => [...p]);
  for (const k of [0, 1])
    out.forEach((p, i) => {
      const q = out[(i + 1) % out.length],
        l = Math.abs(q[1 - k] - p[1 - k]),
        d = Math.abs(q[k] - p[k]);
      if (l > 5 && d && d / l < 0.12) p[k] = q[k] = (p[k] + q[k]) / 2;
    });
  return out;
}

/** The size of one cell of the grid, in metres: a small house gets fine cells, a stadium coarse ones. */
export const cellOf = (radius) => clamp(radius * 0.0105, 0.42, 2.2);

/**
 * Cut the building of a place out of the points around it.
 * @param place what `gather` returns. Its outline says which points belong to the building
 * @returns { parts, trees, cell, level, points } `parts` are the clay pieces: rings, a grid of heights, and whether there is air under it.
 *   `trees` are the crowns around the building, `level` is the height of the street, and `points` is how many points were used.
 */
export function relief(pts, place, { most = 34, detail = 1 } = {}) {
  const R = place.radius,
    n = pts.length / 6,
    stadium = place.tags.leisure === 'stadium',
    outline = [...place.target.map((p) => p[0]), ...place.parts.map((p) => p.rings[0])],
    a = bearing(place.target.map((p) => p[0])),
    ca = Math.cos(a),
    sa = Math.sin(a),
    turn = ([x, y]) => [x * ca + y * sa, -x * sa + y * ca],
    back = ([u, v]) => [u * ca - v * sa, u * sa + v * ca],
    c = cellOf(R) / detail,
    own = outline.map((r) => r.map(turn)),
    all = own.flat(),
    roofs = place.parts.filter((p) => p.tags.building === 'roof' || parseFloat(p.tags.min_height) > 8).map((p) => p.rings[0].map(turn)),
    pad = Math.max(6, 0.09 * R),
    u0 = Math.min(...all.map((p) => p[0])) - pad,
    v0 = Math.min(...all.map((p) => p[1])) - pad,
    nu = Math.ceil((Math.max(...all.map((p) => p[0])) + pad - u0) / c),
    nv = Math.ceil((Math.max(...all.map((p) => p[1])) + pad - v0) / c),
    N = nu * nv;

  // ---------- points into cells ----------
  const cell = new Int32Array(n),
    count = new Int32Array(N + 1);
  for (let i = 0; i < n; i++) {
    const k = i * 6,
      u = Math.floor((pts[k] * ca + pts[k + 1] * sa - u0) / c),
      v = Math.floor((-pts[k] * sa + pts[k + 1] * ca - v0) / c),
      kind = pts[k + 3];
    cell[i] = u < 0 || v < 0 || u >= nu || v >= nv || kind === 7 || kind === 18 ? -1 : v * nu + u;
    if (cell[i] >= 0) count[cell[i] + 1]++;
  }
  for (let i = 0; i < N; i++) count[i + 1] += count[i];
  const order = new Int32Array(count[N]),
    fill = count.slice();
  for (let i = 0; i < n; i++) if (cell[i] >= 0) order[fill[cell[i]]++] = i;

  // ---------- the ground ----------
  let ground = new Float32Array(N).fill(NaN);
  for (let i = 0; i < N; i++) {
    let s = 0,
      m = 0;
    for (let j = count[i]; j < count[i + 1]; j++)
      if (pts[order[j] * 6 + 3] === 2) {
        s += pts[order[j] * 6 + 2];
        m++;
      }
    if (m) ground[i] = s / m;
  }
  ground = boxed(spread(ground, nu, nv), nu, nv, 2);

  // which cells the outline covers, and how far away from it the others are
  const inside = new Uint8Array(N),
    rim = [];
  for (let v = 0; v < nv; v++)
    for (let u = 0; u < nu; u++) {
      const x = u0 + (u + 0.5) * c,
        y = v0 + (v + 0.5) * c;
      let d = 1e9;
      if (own.some((r) => inRing(r, x, y))) d = 0;
      else for (const r of own) for (let i = 0; i < r.length; i++) d = Math.min(d, segDist(x, y, r[i], r[(i + 1) % r.length]));
      if (d < 0.8 * c) inside[v * nu + u] = 1;
      else if (d < 7) rim.push(ground[v * nu + u]);
    }
  // the clay stands on a flat base, so one level counts for the whole building: a low street beside it
  const level = pick(rim.sort((p, q) => p - q), 0.2) ?? 0;

  // ---------- the top of everything ----------
  let top = new Float32Array(N).fill(NaN);
  const low = new Float32Array(N).fill(NaN), // what the laser saw below the top of the same cell
    leafy = new Float32Array(N);
  const zs = [];
  for (let i = 0; i < N; i++) {
    zs.length = 0;
    let many = 0;
    for (let j = count[i]; j < count[i + 1]; j++) {
      const k = order[j] * 6;
      if (pts[k + 5] > 1) many++;
      if (pts[k + 4] >= pts[k + 5]) zs.push(pts[k + 2]);
    }
    const m = count[i + 1] - count[i];
    leafy[i] = m ? many / m : 0;
    if (!zs.length) continue;
    zs.sort((p, q) => p - q);
    top[i] = pick(zs, 0.75) - level;
    low[i] = pick(zs, 0.12) - level;
  }
  // leaves let some of the light through, and a roof does not
  const soft = boxed(leafy, nu, nv, 1),
    tree = new Uint8Array(N);
  for (let i = 0; i < N; i++) tree[i] = soft[i] > 0.3 && top[i] > 2 ? 1 : 0;
  // stands, sails and trusses are rough too, so only small buildings use this
  if (c < 0.6) {
    // how far the cells around a place lie from one plane
    const rough = new Uint8Array(N),
      shrunk = new Uint8Array(N);
    for (let v = 1; v < nv - 1; v++)
      for (let u = 1; u < nu - 1; u++) {
        const i = v * nu + u;
        let [s0, sx, sy, n_] = [0, 0, 0, 0];
        for (let q = -1; q < 2; q++)
          for (let p = -1; p < 2; p++) {
            const z = top[i + q * nu + p];
            if (z !== z) continue;
            s0 += z;
            sx += z * p;
            sy += z * q;
            n_++;
          }
        if (n_ < 9 || top[i] < 3) continue;
        let e = 0;
        for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) e += (top[i + q * nu + p] - s0 / 9 - (sx / 6) * p - (sy / 6) * q) ** 2;
        rough[i] = Math.sqrt(e / 9) > 0.55 + 0.35 * c ? 1 : 0;
      }
    // the edge of a wall is a thin line of rough cells, and a crown is a patch
    const wide = (i) => [-1, 0, 1].every((q) => [-1, 0, 1].every((p) => rough[i + q * nu + p]));
    for (let i = nu + 1; i < N - nu - 1; i++) if (wide(i)) for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) shrunk[i + q * nu + p] = 1;
    for (let i = 0; i < N; i++) if (shrunk[i]) tree[i] = 1;
    // the crown goes on over its rough and leafy rim
    for (let k = 0; k < 3; k++) {
      const more = [];
      for (let i = nu; i < N - nu; i++) if (!tree[i] && (rough[i] || soft[i] > 0.12) && (tree[i - 1] || tree[i + 1] || tree[i - nu] || tree[i + nu])) more.push(i);
      for (const i of more) tree[i] = 1;
    }
    // a crown that hangs over a low house: next to a tree, everything far above the roofs is the tree
    const roofs = pick([...top].filter((z, i) => inside[i] && !tree[i] && z === z).sort((p, q) => p - q), 0.8) ?? 0;
    for (let k = 0; k < 10 && roofs < 12; k++) {
      const more = [];
      for (let i = nu; i < N - nu; i++) if (inside[i] && !tree[i] && top[i] > roofs + 2.5 && (tree[i - 1] || tree[i + 1] || tree[i - nu] || tree[i + nu])) more.push(i);
      if (!more.length) break;
      for (const i of more) tree[i] = 1;
    }
  }
  const crowns = [];
  for (let i = 0; i < N; i++) {
    const g = ground[i] - level;
    if (!inside[i] && tree[i] && top[i] - g > 3.5) crowns.push([top[i] - g, i]);
    if (inside[i] && tree[i]) top[i] = low[i] < top[i] - 1.5 ? low[i] : NaN; // a branch over the roof
  }
  spread(top, nu, nv);
  {
    // one cell alone is a mast, a bird or a wire. The thin edge of a sail has cells like it on both sides, so it stays
    const o = top.slice(),
      l = [];
    for (let v = 1; v < nv - 1; v++)
      for (let u = 1; u < nu - 1; u++) {
        l.length = 0;
        const i = v * nu + u;
        let like = 0;
        for (let q = -1; q < 2; q++)
          for (let p = -1; p < 2; p++) {
            const h = o[(v + q) * nu + u + p];
            l.push(h);
            if ((p || q) && Math.abs(h - o[i]) < 0.9 + 0.5 * c) like++;
          }
        if (like < 3) top[i] = l.sort((p, q) => p - q)[4];
      }
  }

  // ---------- height steps cut the building into pieces ----------
  const lim = Math.max(0.95, 0.42 + 0.8 * c),
    floor = stadium ? 1.1 : 1.9,
    built = (i) => inside[i] && top[i] > floor;
  const step = (i, d) => top[i + d] - top[i],
    joined = (i, d) => {
      // d is the way to the neighbour: 1, -1, nu or -nu
      const s = step(i, d),
        l = Math.abs(s);
      if (l <= lim) return true;
      if (l > 5 * c) return false;
      const like = (k) => {
        const j = i + k * d;
        if (j < 2 * nu || j >= N - 2 * nu || !built(j) || !built(j + d)) return false;
        const t = step(j, d);
        return t * s > 0 && Math.abs(t - s) < 0.42 * l + 0.25;
      };
      const [a, b, e, f] = [like(-2), like(-1), like(1), like(2)];
      return (a && b) || (b && e) || (e && f);
    };
  let lab = new Int32Array(N).fill(-1),
    parts = [];
  for (let i = 0; i < N; i++) {
    if (!built(i) || lab[i] >= 0) continue;
    const id = parts.length,
      list = [i];
    lab[i] = id;
    for (let q = 0; q < list.length; q++) {
      const j = list[q],
        u = j % nu,
        v = (j / nu) | 0;
      for (const [p, r] of [
        [u + 1, v],
        [u - 1, v],
        [u, v + 1],
        [u, v - 1],
      ]) {
        const k = r * nu + p;
        if (p < 0 || r < 0 || p >= nu || r >= nv || lab[k] >= 0 || !built(k) || !joined(j, k - j)) continue;
        lab[k] = id;
        list.push(k);
      }
    }
    parts.push({ id, list });
  }
  const steps = (i) => {
    const u = i % nu,
      v = (i / nu) | 0,
      o = [];
    if (u) o.push(i - 1);
    if (u < nu - 1) o.push(i + 1);
    if (v) o.push(i - nu);
    if (v < nv - 1) o.push(i + nu);
    return o;
  };
  // a scrap joins the neighbour that it touches most. Clay wants few and bold pieces
  const least = Math.max(5, 0.0011 * Math.PI * R * R) / (c * c),
    live = new Set(parts.map((p) => p.id));
  const sweep = (small) => {
    for (;;) {
      const p = parts.filter((q) => live.has(q.id) && q.list.length < small).sort((x, y) => x.list.length - y.list.length)[0];
      if (!p) return;
      live.delete(p.id);
      const touch = new Map();
      for (const i of p.list) for (const j of steps(i)) if (lab[j] !== p.id) touch.set(lab[j], (touch.get(lab[j]) || 0) + 1);
      const mean = p.list.reduce((s, i) => s + top[i], 0) / p.list.length,
        to = [...touch].filter(([k]) => k >= 0).sort((x, y) => y[1] - x[1])[0];
      if (!to) {
        // alone on the ground: a kiosk stays, dust goes
        for (const i of p.list) lab[i] = -1;
        continue;
      }
      const q = parts[to[0]],
        side = p.list.flatMap((i) => steps(i).filter((j) => lab[j] === q.id)).map((j) => top[j]),
        // the edge of a sail, a chimney, a gable: it stands up from its neighbour and keeps its own height
        up = p.list.length > 2 && mean > side.reduce((s, h) => s + h, 0) / side.length + 1;
      for (const i of p.list) {
        lab[i] = q.id;
        if (!up) top[i] = NaN;
        q.list.push(i);
      }
      if (up) continue;
      // the scrap takes the height of its new piece
      let edge = p.list.filter((i) => steps(i).some((j) => lab[j] === q.id && top[j] === top[j]));
      while (edge.length) {
        const set = edge.map((i) => {
          const l = steps(i).filter((j) => lab[j] === q.id && top[j] === top[j]);
          return l.reduce((s, j) => s + top[j], 0) / l.length;
        });
        edge.forEach((i, k) => (top[i] = set[k]));
        const more = new Set();
        for (const i of edge) for (const j of steps(i)) if (lab[j] === q.id && top[j] !== top[j]) more.add(j);
        edge = [...more];
      }
    }
  };
  sweep(least);
  for (let k = 1.5; live.size > most && k < 60; k *= 1.4) sweep(least * k);
  parts = parts.filter((p) => live.has(p.id));

  // ---------- smooth roofs ----------
  // Each cell takes its height from the plane that fits the cells around it. The cells at the edge of a piece also hold points of the wall
  // and the ground, so their own height does not count: the roof runs on to its edge. What stands out of the roof is a chimney or a machine
  const even = (list, mine) => {
    const h = new Float32Array(N).fill(NaN),
      core = new Set(list.filter((i) => steps(i).length === 4 && steps(i).every(mine))),
      use = core.size > 0.25 * list.length ? core : new Set(list);
    for (const i of list) {
      const u = i % nu,
        v = (i / nu) | 0;
      let near = [];
      for (let w = 2; w < 5 && near.length < 7; w++) {
        near = [];
        for (let q = -w; q <= w; q++)
          for (let r = -w; r <= w; r++) {
            const j = (v + q) * nu + u + r;
            if (u + r < 0 || u + r >= nu || v + q < 0 || v + q >= nv || !use.has(j)) continue;
            near.push([r, q, top[j], 1 / (1 + 0.35 * (r * r + q * q))]);
          }
      }
      if (!near.length) {
        h[i] = top[i];
        continue;
      }
      const mid = pick(near.map((k) => k[2]).sort((x, y) => x - y), 0.5);
      let [A, B, C] = [mid, 0, 0];
      for (let turn = 0; turn < 3 && near.length > 5; turn++) {
        // weighted least squares, and cells far from the plane count less in the next turn
        let [w0, wx, wy, wxx, wxy, wyy, z0, zx, zy] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
        for (const [x, y, z, g] of near) {
          const e = (z - A - B * x - C * y) / (0.22 + 0.15 * c),
            w = turn ? g / (1 + e * e) : g / (1 + ((z - mid) / (1.2 + 1.5 * c)) ** 2);
          w0 += w;
          wx += w * x;
          wy += w * y;
          wxx += w * x * x;
          wxy += w * x * y;
          wyy += w * y * y;
          z0 += w * z;
          zx += w * x * z;
          zy += w * y * z;
        }
        const a = w0 * wxx - wx * wx + 1e-6,
          b = w0 * wxy - wx * wy,
          d = w0 * wyy - wy * wy + 1e-6,
          e = w0 * zx - wx * z0,
          f = w0 * zy - wy * z0,
          det = a * d - b * b || 1e-9;
        B = (e * d - f * b) / det;
        C = (a * f - b * e) / det;
        A = (z0 - B * wx - C * wy) / w0;
      }
      h[i] = clamp(A, mid - 2.5 - 2 * c, mid + 2.5 + 2 * c);
    }
    // small things that stand on the roof
    const bumps = [],
      seen = new Set();
    for (const i of list) {
      if (seen.has(i) || !(top[i] - h[i] > 0.8) || !core.has(i)) continue;
      const group = [i];
      seen.add(i);
      for (let q = 0; q < group.length && group.length < 60; q++) for (const j of steps(group[q])) if (!seen.has(j) && mine(j) && top[j] - h[j] > 0.5) seen.add(j), group.push(j);
      const size = group.length * c * c;
      if (size > 0.5 && size < 9 && group.length < 24) {
        const us = group.map((j) => j % nu),
          vs = group.map((j) => (j / nu) | 0),
          span = (g) => Math.max(...g) - Math.min(...g) + 1;
        if (Math.max(span(us), span(vs)) * c < 4.5)
          bumps.push({ at: back([u0 + (us.reduce((s, q) => s + q, 0) / us.length + 0.5) * c, v0 + (vs.reduce((s, q) => s + q, 0) / vs.length + 0.5) * c]).map((q) => +q.toFixed(1)), size: [span(us), span(vs)].map((q) => +(q * c * 0.85).toFixed(1)), top: +Math.max(...group.map((j) => top[j])).toFixed(1) });
      } else if (size >= 9) for (const j of group) h[j] = top[j]; // too big for a chimney: the edge of a sail, a wall on the roof
    }
    // a big roof can hold a hundred machines: the largest ones are enough
    return { h, bumps: bumps.sort((p, q) => q.size[0] * q.size[1] - p.size[0] * p.size[1]).slice(0, 12) };
  };

  // ---------- each piece: its outline, its heights, and what is under it ----------
  const out = [];
  for (const p of parts) {
    const mine = (i) => lab[i] === p.id,
      hs = p.list.map((i) => top[i]).sort((x, y) => x - y),
      lo = pick(hs, 0.03),
      hi = pick(hs, 0.985),
      mid = pick(hs, 0.5);
    // does the laser see something lower under this piece, with nothing in between? Then there is air
    let edge = 0,
      air = 0;
    const beds = [],
      sides = [],
      near = Math.max(2, Math.round(3 / c)),
      open = new Float32Array(N).fill(NaN); // 1 where there is air under the piece, 0 where it is solid
    for (const i of p.list) {
      const u = i % nu,
        v = (i / nu) | 0;
      let d = near + 1;
      for (let q = -near; q <= near; q++)
        for (let r = -near; r <= near; r++) {
          const s = v + q,
            t = u + r;
          if (s < 0 || t < 0 || s >= nv || t >= nu) continue;
          const k = s * nu + t;
          if (lab[k] !== p.id && (lab[k] < 0 || top[k] < top[i] - 3)) d = Math.min(d, Math.max(Math.abs(q), Math.abs(r)));
        }
      if (d < 2) continue; // the outermost cells also hold what is beside the piece
      zs.length = 0;
      for (let j = count[i]; j < count[i + 1]; j++) zs.push(pts[order[j] * 6 + 2] - level);
      if (!zs.length) continue;
      zs.sort((x, y) => x - y);
      // the widest empty stretch below the top
      let gap = 0,
        bed = 0,
        under = 0;
      for (let k = 1; k < zs.length && zs[k] < top[i] + 0.5; k++) if (zs[k] - zs[k - 1] > gap) [gap, bed, under] = [zs[k] - zs[k - 1], zs[k - 1], k];
      const yes = under > 0 && gap > Math.max(3, 0.22 * top[i]) && bed + gap > top[i] - 0.3 * gap - 1;
      open[i] = yes ? 1 : 0;
      if (d <= near) {
        edge++;
        if (yes) {
          air++;
          beds.push(bed);
          sides.push(top[i] - bed - gap);
        }
      }
    }
    beds.sort((x, y) => x - y);
    const share = edge ? air / edge : 0,
      drop = mid - (pick(beds, 0.5) ?? mid),
      // the map may also say that this is a roof with air under it
      told = p.list.filter((i) => roofs.some((r) => inRing(r, u0 + ((i % nu) + 0.5) * c, v0 + (((i / nu) | 0) + 0.5) * c))).length > 0.5 * p.list.length,
      deep = sides.length ? pick(sides.sort((x, y) => x - y), 0.85) : 0,
      floats = edge > 6 && (told ? share > 0.3 : share > 0.7 && deep < 1.6) && mid > 5 && drop > Math.max(4, 0.2 * mid);
    // where only some of its edge hangs over the air, the body steps back under it
    let core = null;
    if (!floats && air * c * c > 12 && share > 0.12) {
      const known = (i) => lab[i] === p.id && open[i] === open[i],
        some = boxed(open, nu, nv, Math.max(1, Math.round(1.6 / c)), known);
      core = new Uint8Array(N);
      let kept = 0;
      for (const i of p.list) {
        // the outermost cells do as the cells next to them
        let a = known(i) ? some[i] : NaN;
        if (a !== a) {
          let s = 0,
            m = 0;
          for (const j of steps(i)) if (known(j)) (s += some[j]), m++;
          a = m ? s / m : 0;
        }
        core[i] = a > 0.5 ? 0 : 1;
        kept += core[i];
      }
      if (kept > 0.97 * p.list.length || kept < 0.2 * p.list.length) core = null;
    }
    const { h, bumps } = even(p.list, mine);
    out.push({ p, h, lo, hi, mid, floats, core, bumps, bed: beds.length ? pick(beds, 0.5) : 0, deep, size: p.list.length * c * c, share });
  }
  const closed = (r) => [...r, r[0]],
    walls = union(...place.target.map((p) => [p.map(closed)]), ...place.parts.map((p) => [[closed(p.rings[0])]]));
  const by = new Map(out.map((o) => [o.p.id, o]));
  for (const o of out) {
    // a lower piece goes on under a taller one, so no gap opens between them. Under a floating one it goes on for a long way
    const mask = new Uint8Array(N);
    let edge = o.p.list;
    for (const i of edge) mask[i] = 1;
    const reach = Math.max(2, Math.round(26 / c));
    for (let d = 0; d < reach; d++) {
      const next = [];
      for (const i of edge)
        for (const j of steps(i)) {
          const t = by.get(lab[j]);
          if (mask[j] || !t || t === o || t.mid < o.mid + 0.5 || (d > 1 && !t.floats) || (o.floats && !t.floats && d > 1)) continue;
          mask[j] = 1;
          next.push(j);
        }
      edge = next;
    }
    spread(o.h, nu, nv, reach + 6);
    const metres = (rs) => rs.map((r) => r.map(([u, v]) => back([u0 + u * c, v0 + v * c]).map((q) => +q.toFixed(2)))),
      around = (m) => {
        // the map draws the outer walls straighter than the scan can. So the piece runs on a little, and the map cuts it off
        const g = Float32Array.from(m);
        let edge = [];
        for (let i = 0; i < N; i++) if (m[i]) edge.push(i);
        for (let d = 0; d < 3; d++) {
          const next = [];
          for (const i of edge) for (const j of steps(i)) if (!g[j] && !inside[j]) (g[j] = 1), next.push(j);
          edge = next;
        }
        const rs = contour(boxed(g, nu, nv, 1), nu, nv)
          .map((r) => plain(r, 0.42))
          .filter((r) => r.length > 2 && Math.abs(area(r)) * c * c > 3);
        if (!rs.length) return [];
        const outer = rs.filter((r) => area(r) > 0),
          polys = outer.map((r) => [r, ...rs.filter((h) => area(h) < 0 && inRing(r, ...h[0]))]).map((p) => metres(p).map(closed));
        let cut;
        try {
          cut = intersection(polys, walls);
        } catch {
          cut = polys;
        }
        return cut
          .flat()
          .map((r) => r.slice(0, -1).map((q) => q.map((w) => +w.toFixed(2))))
          .filter((r) => Math.abs(area(r)) > 3)
          .sort((x, y) => Math.abs(area(y)) - Math.abs(area(x)));
      },
      rings = around(mask);
    if (!rings.length) continue;
    if (o.core) for (let i = 0; i < N; i++) if (mask[i] && lab[i] !== o.p.id) o.core[i] = 1;
    const core = o.core && around(o.core);
    const uv = rings.flat().map(turn),
      us = uv.map((r) => (r[0] - u0) / c),
      vs = uv.map((r) => (r[1] - v0) / c),
      [a0, a1, b0, b1] = [Math.max(0, Math.min(...us) - 5), Math.min(nu, Math.max(...us) + 5), Math.max(0, Math.min(...vs) - 5), Math.min(nv, Math.max(...vs) + 5)].map(Math.round),
      heights = [];
    for (let v = b0; v < b1; v++) for (let u = a0; u < a1; u++) heights.push(+((o.h[v * nu + u] === o.h[v * nu + u] ? o.h[v * nu + u] : o.lo)).toFixed(2));
    const cu = o.p.list.reduce((s, i) => s + (i % nu), 0) / o.p.list.length,
      cv = o.p.list.reduce((s, i) => s + ((i / nu) | 0), 0) / o.p.list.length;
    o.part = {
      rings,
      at: back([u0 + (cu + 0.5) * c, v0 + (cv + 0.5) * c]).map((q) => +q.toFixed(1)),
      size: Math.round(o.size),
      lo: +o.lo.toFixed(1),
      hi: +o.hi.toFixed(1),
      ...(o.floats && { floats: true, bed: +o.bed.toFixed(1), deep: +o.deep.toFixed(1) }),
      ...(core?.length && { core, bed: +o.bed.toFixed(1), deep: +o.deep.toFixed(1) }),
      air: +o.share.toFixed(2),
      ...(o.bumps.length && { bumps: o.bumps }),
      grid: { turn: +a.toFixed(5), u: +(u0 + a0 * c).toFixed(2), v: +(v0 + b0 * c).toFixed(2), c: +c.toFixed(3), n: a1 - a0, h: heights },
    };
  }

  // ---------- the surroundings: real trees, and how high the neighbours are ----------
  const trees = [],
    apart = Math.max(5, 0.085 * R);
  for (const [h, i] of crowns.sort((x, y) => y[0] - x[0])) {
    const at = back([u0 + ((i % nu) + 0.5) * c, v0 + (((i / nu) | 0) + 0.5) * c]);
    if (hyp(...at) < R * 0.92 && !trees.some((t) => hyp(t.x - at[0], t.y - at[1]) < apart)) trees.push({ kind: 'tree', x: +at[0].toFixed(1), y: +at[1].toFixed(1), tags: {}, h: +h.toFixed(1) });
    if (trees.length > 40) break;
  }
  return {
    parts: out.filter((o) => o.part).map((o) => o.part).sort((x, y) => y.size - x.size),
    trees,
    cell: c,
    level: +level.toFixed(1),
    points: count[N],
  };
}
/** The height of a scanned piece at a place in metres, and how steep it is there. */
export function heightAt({ turn, u, v, c, n, h }, x, y) {
  const m = h.length / n,
    p = clamp((x * Math.cos(turn) + y * Math.sin(turn) - u) / c - 0.5, 0, n - 1.001),
    q = clamp((-x * Math.sin(turn) + y * Math.cos(turn) - v) / c - 0.5, 0, m - 1.001),
    i = p | 0,
    j = q | 0,
    s = p - i,
    t = q - j,
    k = j * n + i;
  return (h[k] * (1 - s) + h[k + 1] * s) * (1 - t) + (h[k + n] * (1 - s) + h[k + n + 1] * s) * t;
}

const ringArea = (r) => Math.abs(area(r)),
  decimals = (h) => (String(h).split('.')[1] || '').length;
/**
 * Does the scan show the building that the map draws? A scan can be older than the building, and a laser passes through glass,
 * so a scan that speaks against the map is left out and the map shape stays.
 * @returns { ok, why, cover, height, mapHeight } `cover` is how much of the outline stands up in the scan. `height` is what a twentieth of it reaches.
 */
export function agrees(place, scan) {
  const outline = place.target.reduce((s, p) => s + ringArea(p[0]) - p.slice(1).reduce((q, h) => q + ringArea(h), 0), 0),
    raised = scan.parts.filter((p) => p.hi > 2.5),
    all = raised.reduce((s, p) => s + p.size, 0),
    told = [place.tags.height, ...place.parts.map((p) => p.tags.height)].filter((h) => parseFloat(h) > 0).sort((a, b) => parseFloat(b) - parseFloat(a))[0],
    mapHeight = parseFloat(told) || null;
  let seen = 0,
    height = 0;
  for (const p of [...raised].sort((a, b) => b.hi - a.hi)) {
    seen += p.size;
    height = p.hi;
    if (seen >= 0.05 * all) break;
  }
  const cover = outline ? +(all / outline).toFixed(2) : 0,
    result = { ok: false, why: '', cover, height: +height.toFixed(1), mapHeight };
  // nothing stands where the map draws walls: the scan is older than the building, or the building is gone
  if (cover < 0.5) return { ...result, why: 'empty' };
  if (mapHeight && Math.abs(height - mapHeight) > 4) {
    // far lower than the map says: an earlier building, or a glass tower that the laser went through
    if (height < 0.4 * mapHeight) return { ...result, why: 'low' };
    // A height with many decimals is a machine's guess, and the guesses are about half of what the scan sees at the top of a roof.
    // A height that a person wrote is close, so more than two and a half times it is another building
    if (height > (decimals(told) > 2 ? 4 : 2.5) * mapHeight) return { ...result, why: 'high' };
  }
  return { ...result, ok: true };
}
