// The soft light of the clay. This is AssemblyScript, which becomes WebAssembly (see scripts/build-clay.mjs), because it does one small sum
// many millions of times, for four points at a time. light.js calls it.
//
// All points look in one direction at the same time. That is like one picture from far away: the points go into the squares of a grid across
// that direction, then each triangle tells the points behind it how far they can see.

const FAR: f32 = 0.9, // how far a point sees
  ABOVE: f32 = 0.006, // it looks from a little above the clay
  FINE: f32 = 4, // squares are this much finer along a row, because a row is read in one go
  NONE: u32 = 0xffffffff;

let points: u32 = 0,
  corners: u32 = 0,
  squares: u32 = 0,
  end: usize = 0,
  // four numbers for each point
  pos: usize = 0, // where it is
  nrm: usize = 0, // where it faces
  sum: usize = 0, // the light that it gets: red, green, blue, and the weight of it
  next: usize = 0, // where it is, seen in the direction: across, up, and how far. Later the light after one more step
  // one number for each point
  piece: usize = 0,
  tally: usize = 0, // in how many directions it looked, and 65536 for each one where it saw the inside of other clay
  who: usize = 0, // the points that look in this direction
  spot: usize = 0, // and where each one is in the grid
  // the points that look, in the order of the grid
  across: usize = 0,
  up: usize = 0,
  depth: usize = 0,
  near: usize = 0, // how far each one sees
  hit: usize = 0, // the first corner of the triangle that it sees
  start: usize = 0, // the first point of each square
  idx: usize = 0,
  paint: usize = 0; // four numbers for each piece: red, green, blue

function take(bytes: usize): usize {
  const at = end;
  end = (end + bytes + 31) & ~15; // a last step of four may go over the end
  return at;
}
/** Make room for a mesh. */
export function room(nv: u32, ni: u32, pieces: u32): void {
  points = nv;
  corners = ni;
  squares = nv * 8 + 1024;
  end = (__heap_base + 15) & ~15;
  pos = take(nv * 16);
  nrm = take(nv * 16);
  sum = take(nv * 16);
  next = take(nv * 16);
  piece = take(nv * 4);
  tally = take(nv * 4);
  who = take(nv * 4);
  spot = take(nv * 4);
  across = take(nv * 4);
  up = take(nv * 4);
  depth = take(nv * 4);
  near = take(nv * 4);
  hit = take(nv * 4);
  start = take((squares + 2) * 4);
  idx = take(ni * 4);
  paint = take(pieces * 16);
  const more = <i32>((end + 0xffff) >>> 16) - memory.size();
  if (more > 0) memory.grow(more);
}
export function atPos(): usize { return pos; }
export function atNrm(): usize { return nrm; }
export function atSum(): usize { return sum; }
export function atPiece(): usize { return piece; }
export function atTally(): usize { return tally; }
export function atIdx(): usize { return idx; }
export function atPaint(): usize { return paint; }

/** Forget the light so far. */
export function dark(): void {
  memory.fill(sum, 0, points * 16);
  memory.fill(tally, 0, points * 4);
}

// @ts-ignore: decorator
@inline function f(list: usize, i: usize): f32 { return load<f32>(list + (i << 2)); }
// @ts-ignore: decorator
@inline function n(list: usize, i: usize): u32 { return load<u32>(list + (i << 2)); }

/** Add the light from one direction. The paper has the color pr, pg, pb. */
export function look(dx: f32, dy: f32, dz: f32, pr: f32, pg: f32, pb: f32): void {
  // two directions across this one. a, b and the direction itself make a right-handed corner
  const flat = abs(dy) < 0.9,
    k: f32 = <f32>1 / (flat ? sqrt<f32>(dx * dx + dz * dz) : sqrt<f32>(dy * dy + dz * dz)),
    ax: f32 = flat ? dz * k : 0,
    ay: f32 = flat ? 0 : dz * k,
    az: f32 = flat ? -dx * k : -dy * k,
    bx: f32 = dy * az - dz * ay,
    by: f32 = dz * ax - dx * az,
    bz: f32 = dx * ay - dy * ax;
  let u0: f32 = Infinity, u1: f32 = -Infinity, v0: f32 = Infinity, v1: f32 = -Infinity, count: u32 = 0;
  for (let i: u32 = 0; i < points; i++) {
    const p = pos + (i << 4), m = nrm + (i << 4), q = next + (i << 4),
      x = f(p, 0), y = f(p, 1), z = f(p, 2),
      u = x * ax + y * ay + z * az,
      v = x * bx + y * by + z * bz;
    store<f32>(q, u);
    store<f32>(q, v, 4);
    store<f32>(q, x * dx + y * dy + z * dz, 8);
    u0 = min(u0, u);
    u1 = max(u1, u);
    v0 = min(v0, v);
    v1 = max(v1, v);
    if (dx * f(m, 0) + dy * f(m, 1) + dz * f(m, 2) > 0.02) store<u32>(who + (count++ << 2), i);
  }
  if (!count) return;
  // the grid: about one point in FINE squares
  u0 -= 0.01;
  u1 += 0.01;
  v0 -= 0.01;
  v1 += 0.01;
  const gv: f32 = sqrt<f32>(<f32>count / ((u1 - u0) * (v1 - v0))),
    gu: f32 = gv * FINE,
    wide = <u32>((u1 - u0) * gu) + 2,
    high = <u32>((v1 - v0) * gv) + 2;
  if (wide * high > squares) return; // a mesh with a broken point. It never comes here
  for (let i: u32 = 0; i < points; i++) {
    const q = next + (i << 4);
    store<f32>(q, (f(q, 0) - u0) * gu);
    store<f32>(q, (f(q, 1) - v0) * gv, 4);
  }
  // count the points of each square, then give each one its place. `near` and `hit` hold them in the old order for a moment
  memory.fill(start, 0, (wide * high + 2) << 2);
  for (let j: u32 = 0; j < count; j++) {
    const i = n(who, j), q = next + (i << 4), m = nrm + (i << 4),
      x = f(m, 0), y = f(m, 1), z = f(m, 2),
      u = f(q, 0) + (x * ax + y * ay + z * az) * ABOVE * gu,
      v = f(q, 1) + (x * bx + y * by + z * bz) * ABOVE * gv,
      s = <u32>v * wide + <u32>u;
    store<u32>(spot + (j << 2), s);
    store<f32>(near + (j << 2), u);
    store<f32>(hit + (j << 2), v);
    store<u32>(start + ((s + 2) << 2), n(start, s + 2) + 1);
  }
  for (let s: u32 = 2, all: u32 = 0; s < wide * high + 2; s++) store<u32>(start + (s << 2), (all += n(start, s)));
  for (let j: u32 = 0; j < count; j++) {
    const s = n(spot, j) + 1, to = n(start, s), i = n(who, j), m = nrm + (i << 4);
    store<u32>(start + (s << 2), to + 1);
    store<u32>(spot + (j << 2), to);
    store<f32>(across + (to << 2), f(near, j));
    store<f32>(up + (to << 2), f(hit, j));
    store<f32>(depth + (to << 2), f(next + (i << 4), 2) + (f(m, 0) * dx + f(m, 1) * dy + f(m, 2) * dz) * ABOVE);
  }
  for (let j: u32 = 0; j < count; j++) {
    store<f32>(near + (j << 2), FAR);
    store<u32>(hit + (j << 2), NONE);
  }

  const zero = f32x4.splat(0), one = f32x4.splat(1);
  for (let t: u32 = 0; t < corners; t += 3) {
    const q = idx + (t << 2),
      a = v128.load(next + (load<u32>(q) << 4)),
      b = v128.load(next + (load<u32>(q, 4) << 4)),
      c = v128.load(next + (load<u32>(q, 8) << 4)),
      e = f32x4.sub(b, a), // two edges
      g = f32x4.sub(c, a),
      x = f32x4.mul(e, v128.shuffle<f32>(g, g, 1, 0, 2, 3)),
      area = f32x4.extract_lane(x, 0) - f32x4.extract_lane(x, 1);
    if (area == 0) continue;
    const low = i32x4.trunc_sat_f32x4_s(f32x4.pmin(f32x4.pmin(a, b), c)),
      top = i32x4.trunc_sat_f32x4_s(f32x4.pmax(f32x4.pmax(a, b), c)),
      x0 = <u32>i32x4.extract_lane(low, 0),
      x1 = <u32>i32x4.extract_lane(top, 0),
      y1 = <u32>i32x4.extract_lane(top, 1),
      w = f32x4.splat(<f32>1 / area),
      ew = f32x4.mul(e, w),
      gw = f32x4.mul(g, w),
      // for four points at a time
      au = v128.shuffle<f32>(a, a, 0, 0, 0, 0),
      av = v128.shuffle<f32>(a, a, 1, 1, 1, 1),
      as = v128.shuffle<f32>(a, a, 2, 2, 2, 2),
      es = v128.shuffle<f32>(e, e, 2, 2, 2, 2),
      gs = v128.shuffle<f32>(g, g, 2, 2, 2, 2),
      eu = v128.shuffle<f32>(ew, ew, 0, 0, 0, 0),
      ev = v128.shuffle<f32>(ew, ew, 1, 1, 1, 1),
      gu4 = v128.shuffle<f32>(gw, gw, 0, 0, 0, 0),
      gv4 = v128.shuffle<f32>(gw, gw, 1, 1, 1, 1),
      name = i32x4.splat(area > 0 ? t | 0x80000000 : t); // the top bit: seen from the inside
    for (let y = <u32>i32x4.extract_lane(low, 1); y <= y1; y++) {
      const row = y * wide, last: usize = n(start, row + x1 + 1) << 2;
      // the last step may take some points of the next square along. What is found for them is true as well
      for (let i: usize = n(start, row + x0) << 2; i < last; i += 16) {
        const u = f32x4.sub(v128.load(across + i), au),
          v = f32x4.sub(v128.load(up + i), av),
          r = f32x4.sub(f32x4.mul(u, gv4), f32x4.mul(v, gu4)), // how far along the two edges
          s = f32x4.sub(f32x4.mul(v, eu), f32x4.mul(u, ev)),
          d = f32x4.sub(f32x4.add(as, f32x4.add(f32x4.mul(r, es), f32x4.mul(s, gs))), v128.load(depth + i)),
          had = v128.load(near + i),
          on = v128.and(v128.and(f32x4.ge(r, zero), f32x4.ge(s, zero)), f32x4.le(f32x4.add(r, s), one)),
          sees = v128.and(on, v128.and(f32x4.ge(d, zero), f32x4.lt(d, had)));
        v128.store(near + i, v128.bitselect(d, had, sees));
        v128.store(hit + i, v128.bitselect(name, v128.load(hit + i), sees));
      }
    }
  }

  const sky: f32 = <f32>0.62 + <f32>0.38 * dy;
  for (let j: u32 = 0; j < count; j++) {
    const i = n(who, j), to = n(spot, j), t = n(hit, to), m = nrm + (i << 4), o = sum + (i << 4);
    if (t != NONE && t >> 31) {
      store<u32>(tally + (i << 2), n(tally, i) + 65537);
      continue;
    }
    store<u32>(tally + (i << 2), n(tally, i) + 1);
    const c = dx * f(m, 0) + dy * f(m, 1) + dz * f(m, 2);
    let light: v128;
    if (t != NONE) light = f32x4.mul(v128.load(paint + (n(piece, n(idx, t)) << 4)), f32x4.splat(c * (<f32>0.32 + (<f32>0.38 / FAR) * f(near, to))));
    else if (dy < -0.04 && f(pos + (i << 4), 1) < 0.9) light = f32x4.mul(f32x4(pr, pg, pb, 0), f32x4.splat(c * <f32>0.5));
    else light = f32x4.mul(f32x4(1, 0.985, 0.965, 0), f32x4.splat(c * sky));
    v128.store(o, f32x4.add(v128.load(o), f32x4.replace_lane(light, 3, c)));
  }
}

/** When the light of all directions is in `sum`: fill in covered spots from their neighbours, and smooth out the noise. Four bytes for each point come in `sum`. */
export function settle(): void {
  const mark = who; // 1: buried in other clay. 2: its own light can't be trusted
  for (let i: u32 = 0; i < points; i++) {
    const at = sum + (i << 4), w = f(at, 3), all = <f32>(n(tally, i) & 0xffff), inside = <f32>(n(tally, i) >> 16);
    store<u32>(mark + (i << 2), (inside > all * 0.72 ? 1 : 0) | (inside > all * 0.3 || w == 0 ? 2 : 0));
    v128.store(at, w > 0 ? f32x4.replace_lane(f32x4.div(v128.load(at), f32x4.splat(w)), 3, 1) : f32x4(0, 0, 0, 1));
  }
  for (let k = 0; k < 6; k++) {
    let some = false;
    memory.fill(next, 0, points * 16);
    for (let t: u32 = 0; t < corners; t += 3)
      for (let e: u32 = 0; e < 3; e++) {
        const p = n(idx, t + e), q = n(idx, t + (e == 2 ? 0 : e + 1)), mp = n(mark, p) & 2, mq = n(mark, q) & 2;
        if (mp == mq) continue;
        const to = next + ((mp ? p : q) << 4);
        v128.store(to, f32x4.add(v128.load(to), v128.load(sum + ((mp ? q : p) << 4))));
        some = true;
      }
    if (!some) break;
    for (let i: u32 = 0; i < points; i++) {
      const s = v128.load(next + (i << 4)), many = f32x4.extract_lane(s, 3);
      if (many == 0) continue;
      store<u32>(mark + (i << 2), n(mark, i) & 1);
      v128.store(sum + (i << 4), f32x4.div(s, f32x4.splat(many)));
    }
  }
  const part = f32x4.splat(0.35);
  for (let k = 0; k < 2; k++) {
    memory.copy(next, sum, points * 16);
    for (let t: u32 = 0; t < corners; t += 3)
      for (let e: u32 = 0; e < 3; e++) {
        const p = n(idx, t + e), q = n(idx, t + (e == 2 ? 0 : e + 1));
        if ((n(mark, p) ^ n(mark, q)) & 1) continue;
        v128.store(next + (p << 4), f32x4.add(v128.load(next + (p << 4)), f32x4.mul(v128.load(sum + (q << 4)), part)));
        v128.store(next + (q << 4), f32x4.add(v128.load(next + (q << 4)), f32x4.mul(v128.load(sum + (p << 4)), part)));
      }
    for (let i: u32 = 0; i < points; i++) {
      const s = v128.load(next + (i << 4));
      v128.store(sum + (i << 4), f32x4.div(s, f32x4.splat(f32x4.extract_lane(s, 3))));
    }
  }
  for (let i: u32 = 0; i < points; i++) {
    const c = i32x4.trunc_sat_f32x4_u(f32x4.mul(f32x4.sqrt(f32x4.pmin(v128.load(sum + (i << 4)), f32x4.splat(1))), f32x4(255, 255, 255, 0)));
    store<u32>(sum + (i << 2), i32x4.extract_lane(c, 0) | (i32x4.extract_lane(c, 1) << 8) | (i32x4.extract_lane(c, 2) << 16));
  }
}
