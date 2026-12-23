// The nearest piece of clay along a ray. A small tree of boxes over the triangles, kept in flat arrays because it answers millions of rays.
const LEAF = 4,
  BINS = 12;

/** @returns {(ox, oy, oz, dx, dy, dz, far) => number} the hit triangle, or -1. Its distance is in `cast.distance`, and `cast.behind` says it was hit from the back. */
export function tracer(pos, idx) {
  const n = idx.length / 3,
    order = new Uint32Array(n).map((_, i) => i),
    box = new Float32Array(n * 6),
    mid = new Float32Array(n * 3);
  for (let t = 0; t < n; t++)
    for (let c = 0; c < 3; c++) {
      const a = pos[idx[t * 3] * 3 + c],
        b = pos[idx[t * 3 + 1] * 3 + c],
        d = pos[idx[t * 3 + 2] * 3 + c];
      box[t * 6 + c] = Math.min(a, b, d);
      box[t * 6 + 3 + c] = Math.max(a, b, d);
      mid[t * 3 + c] = (box[t * 6 + c] + box[t * 6 + 3 + c]) / 2;
    }

  // node: bounds[6], then either its first child (the second one follows it) or its first triangle and how many
  const bounds = new Float32Array(n * 12 + 6),
    link = new Uint32Array(n * 2 + 1),
    count = new Uint8Array(n * 2 + 1);
  let nodes = 1;
  const grow = (b, at, t) => {
    for (let c = 0; c < 3; c++) {
      b[at + c] = Math.min(b[at + c], box[t * 6 + c]);
      b[at + 3 + c] = Math.max(b[at + 3 + c], box[t * 6 + 3 + c]);
    }
  };
  const clear = (b, at) => (b.fill(Infinity, at, at + 3), b.fill(-Infinity, at + 3, at + 6));
  const face = (b, at) => {
    const x = b[at + 3] - b[at],
      y = b[at + 4] - b[at + 1],
      z = b[at + 5] - b[at + 2];
    return x < 0 ? 0 : x * y + y * z + z * x;
  };
  const bins = new Float32Array(BINS * 6),
    held = new Uint32Array(BINS),
    left = new Float32Array(BINS),
    run = new Float32Array(6);
  const todo = [[0, 0, n]];
  while (todo.length) {
    const [node, from, to] = todo.pop(),
      at = node * 6;
    clear(bounds, at);
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) {
      grow(bounds, at, order[i]);
      for (let c = 0; c < 3; c++) {
        const m = mid[order[i] * 3 + c];
        if (m < lo[c]) lo[c] = m;
        if (m > hi[c]) hi[c] = m;
      }
    }
    const axis = hi[0] - lo[0] > hi[1] - lo[1] ? (hi[0] - lo[0] > hi[2] - lo[2] ? 0 : 2) : hi[1] - lo[1] > hi[2] - lo[2] ? 1 : 2,
      wide = hi[axis] - lo[axis];
    if (to - from <= LEAF) {
      link[node] = from;
      count[node] = to - from;
      continue;
    }
    // split where the two halves have the least surface for rays to hit
    let cut = (from + to) >> 1;
    if (wide > 0) {
      const k = (BINS / wide) * 0.9999,
        bin = (t) => ((mid[t * 3 + axis] - lo[axis]) * k) | 0;
      for (let b = 0; b < BINS; b++) clear(bins, b * 6);
      held.fill(0);
      for (let i = from; i < to; i++) {
        const b = bin(order[i]);
        held[b]++;
        grow(bins, b * 6, order[i]);
      }
      const add = (b) => {
        for (let c = 0; c < 3; c++) {
          run[c] = Math.min(run[c], bins[b * 6 + c]);
          run[3 + c] = Math.max(run[3 + c], bins[b * 6 + 3 + c]);
        }
      };
      clear(run, 0);
      for (let b = 0, m = 0; b < BINS - 1; b++) {
        add(b);
        m += held[b];
        left[b] = face(run, 0) * m;
      }
      clear(run, 0);
      let best = Infinity,
        split = -1;
      for (let b = BINS - 1, m = 0; b > 0; b--) {
        add(b);
        m += held[b];
        const cost = left[b - 1] + face(run, 0) * m;
        if (m && m < to - from && cost < best) {
          best = cost;
          split = b;
        }
      }
      if (split > 0) {
        let i = from,
          j = to - 1;
        while (i <= j) {
          if (bin(order[i]) < split) i++;
          else {
            const t = order[i];
            order[i] = order[j];
            order[j--] = t;
          }
        }
        cut = i;
      }
    }
    link[node] = nodes;
    todo.push([nodes, from, cut], [nodes + 1, cut, to]);
    nodes += 2;
  }

  // triangles in tree order: one corner and two edges
  const tri = new Float32Array(n * 9);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) {
      const t = order[i] * 3,
        a = pos[idx[t] * 3 + c];
      tri[i * 9 + c] = a;
      tri[i * 9 + 3 + c] = pos[idx[t + 1] * 3 + c] - a;
      tri[i * 9 + 6 + c] = pos[idx[t + 2] * 3 + c] - a;
    }

  const stack = new Uint32Array(128),
    starts = new Float32Array(128);
  function cast(ox, oy, oz, dx, dy, dz, far) {
    const ix = 1 / dx,
      iy = 1 / dy,
      iz = 1 / dz;
    let near = far,
      hit = -1,
      behind = false,
      top = 0;
    // how far away a box starts, or Infinity for a miss
    const enter = (at) => {
      const a = (bounds[at] - ox) * ix,
        b = (bounds[at + 3] - ox) * ix,
        c = (bounds[at + 1] - oy) * iy,
        d = (bounds[at + 4] - oy) * iy,
        e = (bounds[at + 2] - oz) * iz,
        f = (bounds[at + 5] - oz) * iz,
        first = Math.max(Math.min(a, b), Math.min(c, d), Math.min(e, f), 0),
        last = Math.min(Math.max(a, b), Math.max(c, d), Math.max(e, f), near);
      return first <= last * 1.0000004 ? first : Infinity;
    };
    if (enter(0) === Infinity) top = -1;
    stack[0] = starts[0] = 0;
    for (; top >= 0; top--) {
      if (starts[top] > near) continue; // something nearer turned up since
      let node = stack[top];
      // walk down the nearer side, and keep the other one for later
      while (!count[node]) {
        const a = link[node],
          da = enter(a * 6),
          db = enter(a * 6 + 6);
        if (da === Infinity && db === Infinity) break;
        node = da <= db ? a : a + 1;
        if (da < Infinity && db < Infinity) {
          stack[top] = da <= db ? a + 1 : a;
          starts[top++] = Math.max(da, db);
        }
      }
      if (count[node]) {
        for (let i = link[node], end = i + count[node]; i < end; i++) {
          const k = i * 9,
            ax = tri[k + 3],
            ay = tri[k + 4],
            az = tri[k + 5],
            bx = tri[k + 6],
            by = tri[k + 7],
            bz = tri[k + 8],
            px = dy * bz - dz * by,
            py = dz * bx - dx * bz,
            pz = dx * by - dy * bx,
            det = ax * px + ay * py + az * pz;
          if (det === 0) continue;
          const f = 1 / det,
            sx = ox - tri[k],
            sy = oy - tri[k + 1],
            sz = oz - tri[k + 2],
            u = (sx * px + sy * py + sz * pz) * f;
          if (u < 0 || u > 1) continue;
          const qx = sy * az - sz * ay,
            qy = sz * ax - sx * az,
            qz = sx * ay - sy * ax,
            v = (dx * qx + dy * qy + dz * qz) * f;
          if (v < 0 || u + v > 1) continue;
          const t = (bx * qx + by * qy + bz * qz) * f;
          if (t >= 0 && t < near) {
            near = t;
            hit = i;
            behind = det < 0;
          }
        }
      }
    }
    cast.distance = near;
    cast.behind = behind;
    return hit < 0 ? -1 : order[hit];
  }
  return cast;
}
