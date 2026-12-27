// Roofs as flat faces. The roof of an ordinary building lies on a few planes. This finds them in the points of a laser scan,
// so that the clay gets straight eaves and ridges where the points alone would give a wavy sheet.
// Everything here counts in cells of the grid of `relief.js`: u to the right, v upward, and heights in metres.
const hyp = Math.hypot,
  // two faces meet in a ridge or a valley where this much of the edge that they share is level
  MEET = 0.4;

/** How far a point may lie from a face and still be on it, in metres. A steep face needs more, because a point is never exactly where the scan says. */
const slack = (B, C, c) => Math.min(0.42, 0.14 + (0.2 * hyp(B, C)) / c);

/**
 * Cut the cells of one piece into flat faces.
 * @param grid { nu, nv, c, at, PU, PV, PZ }: the points of cell i are at[i] to at[i + 1], as u, v and height
 * @param cells the cells of the piece
 * @param dirs the directions of the walls, as angles in the grid. A face that falls nearly toward one of them is turned to fall exactly that way
 * @param least the smallest face, in cells
 * @param guess a height for every cell of the grid, used where a cell has no points and no face can be trusted
 * @param walls the long walls that the map draws along the grid, in cells: { upright, at, from, to }
 * @returns null when the roof is not flat faces (a dome, a sail, seats), else { face, planes, bodies, share }:
 *   `face[i]` is the face of cell i, `planes[k]` is [A, B, C] with height = A + B u + C v, `bodies` are the faces that
 *   make one roof together, as lists of numbers of faces, and `share` is how much of the piece lies on its faces
 */
export function facets({ nu, nv, c, at, PU, PV, PZ }, cells, { dirs = [0], least = 12, guess = null, walls = [] } = {}) {
  const N = nu * nv,
    mine = new Uint8Array(N),
    face = new Int32Array(N).fill(-1),
    real = (i) => at[i + 1] > at[i];
  for (const i of cells) mine[i] = 1;
  const around = (i) => {
    const u = i % nu,
      o = [];
    if (u) o.push(i - 1);
    if (u < nu - 1) o.push(i + 1);
    if (i >= nu) o.push(i - nu);
    if (i < N - nu) o.push(i + nu);
    return o;
  };

  /** The plane through the points of some cells. Points far from the plane count less in each turn, so a chimney does not tilt a roof. */
  const fit = (list, start, turns = 3) => {
    let P = start || null;
    for (let turn = P ? 1 : 0; turn <= turns; turn++) {
      const tol = P ? slack(P[1], P[2], c) : 0;
      let [w, wu, wv, wz, uu, uv, vv, uz, vz] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (const i of list)
        for (let k = at[i]; k < at[i + 1]; k++) {
          const u = PU[k],
            v = PV[k],
            z = PZ[k];
          let g = 1;
          if (P) {
            const e = (z - P[0] - P[1] * u - P[2] * v) / tol;
            g = 1 / (1 + e * e) ** 2;
          }
          w += g;
          wu += g * u;
          wv += g * v;
          wz += g * z;
          uu += g * u * u;
          uv += g * u * v;
          vv += g * v * v;
          uz += g * u * z;
          vz += g * v * z;
        }
      if (w < 2.5) return P && turn > 1 ? P : null;
      const mu = wu / w,
        mv = wv / w,
        mz = wz / w,
        a = uu / w - mu * mu,
        b = uv / w - mu * mv,
        d = vv / w - mv * mv,
        e = uz / w - mu * mz,
        f = vz / w - mv * mz,
        det = a * d - b * b;
      // points on one line, or all in one spot: no slope can be told
      if (!(det > 1e-4 * (a + d) * (a + d)) || a + d < 0.08) P = [mz, 0, 0];
      else {
        const B = (e * d - f * b) / det,
          C = (a * f - b * e) / det;
        P = [mz - B * mu - C * mv, B, C];
      }
    }
    return P;
  };
  /** How well a plane holds the points of some cells: the usual distance of the points that are near it, and how many those are. */
  const held = (list, P) => {
    const tol = 2 * slack(P[1], P[2], c);
    let s = 0,
      n = 0;
    for (const i of list)
      for (let k = at[i]; k < at[i + 1]; k++) {
        const e = PZ[k] - P[0] - P[1] * PU[k] - P[2] * PV[k];
        if (Math.abs(e) > tol) continue;
        s += e * e;
        n++;
      }
    return [n ? Math.sqrt(s / n) : 9, n];
  };
  /** 1: the cell has points on the plane and is not under something higher. 0: it has no points. -1: it is not on the plane. */
  const lies = (i, P, tol) => {
    let on = 0,
      above = 0;
    for (let k = at[i]; k < at[i + 1]; k++) {
      const e = PZ[k] - P[0] - P[1] * PU[k] - P[2] * PV[k];
      if (e > tol) above++;
      else if (e >= -tol) on++;
    }
    return on && above <= on ? 1 : at[i + 1] > at[i] ? -1 : 0;
  };

  // ---------- where to start: the smoothest spots ----------
  let points = 0,
    full = 0;
  for (const i of cells) if (real(i)) (points += at[i + 1] - at[i]), full++;
  if (full < least) return null;
  // in a large building, a face of under a hundredth of its piece is mostly a tree at the wall or a corner that the laser cut short
  const small = Math.max(least, Math.round(0.01 * cells.length));
  const reach = points / full > 2.5 ? 1 : 2,
    seeds = [];
  for (const i of cells) {
    if (!real(i)) continue;
    const u = i % nu,
      v = (i / nu) | 0,
      list = [];
    for (let q = -reach; q <= reach; q++)
      for (let p = -reach; p <= reach; p++) {
        const j = (v + q) * nu + u + p;
        if (u + p >= 0 && u + p < nu && v + q >= 0 && v + q < nv && mine[j]) list.push(j);
      }
    const P = fit(list, null, 2);
    if (!P) continue;
    const [rms, n] = held(list, P);
    if (n >= 6 && rms < 0.16) seeds.push({ i, P, rms });
  }
  seeds.sort((p, q) => p.rms - q.rms);

  // ---------- each face grows from its start over the cells that lie on its plane ----------
  const stamp = new Int32Array(N),
    gap = new Uint8Array(N);
  let turnOf = 0;
  const grow = (seed, P) => {
    const tol = 1.15 * slack(P[1], P[2], c),
      list = [seed];
    stamp[seed] = ++turnOf;
    gap[seed] = 0;
    for (let q = 0; q < list.length; q++)
      for (const j of around(list[q])) {
        if (!mine[j] || face[j] >= 0 || stamp[j] === turnOf) continue;
        const l = lies(j, P, tol);
        if (l < 0) continue;
        // a face may cross two cells with no points, such as a strip that the laser missed
        const g = l ? 0 : gap[list[q]] + 1;
        if (g > 2) continue;
        stamp[j] = turnOf;
        gap[j] = g;
        list.push(j);
      }
    return list;
  };
  const planes = [],
    sizes = [];
  let onFaces = 0;
  for (const { i, P: first } of seeds) {
    if (face[i] >= 0) continue;
    let P = first,
      list = grow(i, P);
    for (let round = 0; round < 2 && list.length > 3; round++) {
      const better = fit(list, P);
      if (!better || lies(i, better, 1.15 * slack(better[1], better[2], c)) < 0) break;
      const wider = grow(i, better);
      if (wider.length < 0.6 * list.length) break;
      [P, list] = [better, wider];
    }
    const solid = list.filter(real);
    if (solid.length < Math.max(4, least / 3) || list.length < least) continue;
    P = fit(solid, P) || P;
    for (const j of list) face[j] = planes.length;
    planes.push(P);
    sizes.push(list.length);
    onFaces += solid.length;
  }
  if (!planes.length) return null;
  const share = onFaces / full;

  // ---------- faces that lie on one plane are one face ----------
  const alive = planes.map(() => true),
    touching = () => {
      const m = new Map();
      for (const i of cells) {
        const a = face[i];
        if (a < 0) continue;
        for (const j of [i + 1, i + nu]) {
          if (j >= N || (j === i + 1 && (i + 1) % nu === 0) || !mine[j]) continue;
          const b = face[j];
          if (b < 0 || b === a) continue;
          const k = a < b ? a * 65536 + b : b * 65536 + a;
          if (!m.has(k)) m.set(k, []);
          m.get(k).push(a < b ? [i, j] : [j, i]);
        }
      }
      return m;
    };
  const members = () => {
    const l = planes.map(() => []);
    for (const i of cells) if (face[i] >= 0) l[face[i]].push(i);
    return l;
  };
  for (let again = true, turn = 0; again && turn < 6; turn++) {
    again = false;
    const lists = members();
    for (const [k, pairs] of touching()) {
      const a = Math.floor(k / 65536),
        b = k % 65536;
      if (!alive[a] || !alive[b] || pairs.length < 2) continue;
      const [A, B] = [planes[a], planes[b]];
      if (hyp(A[1] - B[1], A[2] - B[2]) / c > 0.07) continue;
      // the same height where they meet, and one plane holds the points of both
      const off = pairs.reduce((s, [i, j]) => s + Math.abs(A[0] + A[1] * ((i % nu) + 0.5) + A[2] * (((i / nu) | 0) + 0.5) - (B[0] + B[1] * ((i % nu) + 0.5) + B[2] * (((i / nu) | 0) + 0.5))), 0) / pairs.length;
      if (off > 0.22) continue;
      const both = [...lists[a], ...lists[b]],
        P = fit(both.filter(real), sizes[a] > sizes[b] ? A : B);
      if (!P || held(both, P)[0] > 0.13 + 0.05 * c) continue;
      for (const i of lists[b]) face[i] = a;
      lists[a] = both;
      lists[b] = [];
      planes[a] = P;
      sizes[a] += sizes[b];
      alive[b] = false;
      again = true;
    }
  }

  // ---------- the cells that are left ----------
  // A cell with no points beside a wall lies in the shadow of that wall, so it belongs to the lower roof
  const at_ = (P, i) => P[0] + P[1] * ((i % nu) + 0.5) + P[2] * (((i / nu) | 0) + 0.5);
  for (const i of cells) {
    if (real(i) || face[i] < 0) continue;
    let low = face[i];
    for (const j of around(i)) for (const k of [j, ...around(j)]) if (mine[k] && real(k) && face[k] >= 0 && at_(planes[face[k]], i) < at_(planes[low], i) - 0.5) low = face[k];
    face[i] = low;
  }
  // a small face is not worth an edge: a vent, the top of a dormer, a branch
  const settle = () => {
    for (let edge = cells.filter((i) => face[i] < 0 && around(i).some((j) => mine[j] && face[j] >= 0)); edge.length; ) {
      const set = edge.map((i) => {
        const near = around(i).filter((j) => mine[j] && face[j] >= 0);
        // the neighbour whose plane passes closest to what the laser saw here
        let best = face[near[0]],
          err = 1e9;
        for (const j of near) {
          const P = planes[face[j]];
          let e = 0.5;
          if (real(i)) {
            e = 1e9;
            for (let k = at[i]; k < at[i + 1]; k++) e = Math.min(e, Math.abs(PZ[k] - P[0] - P[1] * PU[k] - P[2] * PV[k]));
          }
          if (e < err) [err, best] = [e, face[j]];
        }
        return best;
      });
      edge.forEach((i, k) => (face[i] = set[k]));
      const more = new Set();
      for (const i of edge) for (const j of around(i)) if (mine[j] && face[j] < 0) more.add(j);
      edge = [...more];
    }
  };
  settle();
  {
    const lists = members();
    lists.forEach((l, k) => {
      if (!alive[k] || l.length >= small) return;
      alive[k] = false;
      for (const i of l) face[i] = -1;
    });
    if (!alive.some(Boolean)) return null;
    settle();
  }
  // cells that touch no face at all: a part of the piece that hangs on by a corner
  for (const i of cells) if (face[i] < 0) face[i] = alive.indexOf(true);

  // ---------- tidy planes: level, toward a wall, and as steep as their neighbours ----------
  const lists = members(),
    turned = dirs.flatMap((d) => [0, 1, 2, 3].map((k) => d + (k * Math.PI) / 2));
  const along = (list, gu, gv, slope) => {
    // the height at the start of a slope whose direction is known. With no `slope`, that is found too
    const P0 = [0, gu, gv];
    let [w, wt, wz, tt, tz] = [0, 0, 0, 0, 0];
    for (const i of list)
      for (let k = at[i]; k < at[i + 1]; k++) {
        const t = PU[k] * gu + PV[k] * gv;
        w++;
        wt += t;
        wz += PZ[k];
        tt += t * t;
        tz += t * PZ[k];
      }
    if (!w) return null;
    let s = slope ?? (tz / w - (wt / w) * (wz / w)) / (tt / w - (wt / w) ** 2 || 1),
      A = wz / w - (s * wt) / w;
    for (let turn = 0; turn < 3; turn++) {
      const tol = slack(s * gu, s * gv, c);
      [w, wt, wz, tt, tz] = [0, 0, 0, 0, 0];
      for (const i of list)
        for (let k = at[i]; k < at[i + 1]; k++) {
          const t = PU[k] * gu + PV[k] * gv,
            e = (PZ[k] - A - s * t) / tol,
            g = 1 / (1 + e * e) ** 2;
          w += g;
          wt += g * t;
          wz += g * PZ[k];
          tt += g * t * t;
          tz += g * t * PZ[k];
        }
      if (slope == null) s = (tz / w - (wt / w) * (wz / w)) / (tt / w - (wt / w) ** 2 || 1);
      A = wz / w - (s * wt) / w;
    }
    return P0.map((q, k) => (k ? q * s : A));
  };
  // A tidy plane is only taken where it stays within half a metre of the plane that was found: on a long roof, a small turn is a large lift
  const close = (list, P, Q) => !!Q && list.every((i) => Math.abs(at_(P, i) - at_(Q, i)) < 0.5);
  const steep = planes.map(() => 0);
  planes.forEach((P, k) => {
    if (!alive[k]) return;
    const solid = lists[k].filter(real),
      s = hyp(P[1], P[2]) / c;
    steep[k] = s * c;
    if (s < 0.055) {
      // a roof that falls less than 3 degrees is a flat roof
      const level = along(solid, 0, 0, 0);
      if (close(solid, P, level)) (planes[k] = level), (steep[k] = 0);
      return;
    }
    const a = Math.atan2(P[2], P[1]);
    let best = null;
    for (const d of turned) {
      const off = Math.abs(((a - d + Math.PI * 3) % (2 * Math.PI)) - Math.PI);
      if (off < 0.23 && (!best || off < best.off)) best = { off, d };
    }
    const turnedTo = best && along(solid, Math.cos(best.d), Math.sin(best.d));
    if (close(solid, P, turnedTo)) planes[k] = turnedTo;
    steep[k] = hyp(planes[k][1], planes[k][2]);
  });
  // roofs of one building are mostly built at one pitch
  {
    const order = planes.map((_, k) => k).filter((k) => alive[k] && steep[k] > 0).sort((p, q) => steep[p] - steep[q]);
    for (let i = 0; i < order.length; ) {
      let j = i,
        sum = 0,
        weight = 0;
      while (j < order.length && steep[order[j]] < steep[order[i]] * 1.14) (sum += steep[order[j]] * lists[order[j]].length), (weight += lists[order[j]].length), j++;
      const mean = sum / weight;
      for (let k = i; k < j && j - i > 1; k++) {
        const f = order[k],
          P = planes[f],
          solid = lists[f].filter(real),
          even = along(solid, P[1] / steep[f], P[2] / steep[f], mean);
        if (close(solid, P, even)) planes[f] = even;
      }
      i = j;
    }
  }

  // Two passes of the plane seldom agree to the centimetre, so one roof plane can come out as two faces with a small step between them.
  // Now that both fall the same way at the same pitch, they are one face
  const weld = () => {
    for (let again = true, turn = 0; again && turn < 6; turn++) {
      again = false;
      for (const [k, pairs] of touching()) {
        const a = Math.floor(k / 65536),
          b = k % 65536,
          [A, B] = [planes[a], planes[b]];
        // a scan that lies a little to one side puts a steep roof a little too high, so a steep roof may step more
        if (!alive[a] || !alive[b] || pairs.length < 2 || hyp(A[1] - B[1], A[2] - B[2]) / c > 0.012 || Math.abs(at_(A, pairs[0][0]) - at_(B, pairs[0][0])) > 0.3 + (0.9 * hyp(A[1], A[2])) / c) continue;
        const [na, nb] = [lists[a].length, lists[b].length];
        planes[a] = [(A[0] * na + B[0] * nb) / (na + nb), A[1], A[2]];
        for (const i of lists[b]) face[i] = a;
        lists[a] = [...lists[a], ...lists[b]];
        lists[b] = [];
        alive[b] = false;
        again = true;
      }
    }
  };
  weld();

  // ---------- how far a face may run on over cells with no points ----------
  // A face that was found on a wide patch of roof can be trusted for some metres beyond it. A face that was found on a thin strip cannot:
  // a small error in its slope is a large error in height far away. Between two cells with points, a face may always run on.
  // Where it runs on too far, nothing is known about the roof, and it is level there, at the height that the cutter guessed
  if (guess) {
    const mineOf = members(),
      far = new Uint8Array(N),
      dist = new Int32Array(N).fill(-1);
    mineOf.forEach((list, k) => {
      const solid = list.filter(real);
      if (!alive[k] || solid.length === list.length) return;
      // how wide the patch of cells with points is, across its thinner side
      let [mu, mv, uu, uv, vv] = [0, 0, 0, 0, 0];
      for (const i of solid) (mu += i % nu), (mv += (i / nu) | 0);
      mu /= solid.length || 1;
      mv /= solid.length || 1;
      for (const i of solid) {
        const [u, v] = [(i % nu) - mu, ((i / nu) | 0) - mv];
        uu += u * u;
        uv += u * v;
        vv += v * v;
      }
      const thin = Math.sqrt(Math.max(0, (uu + vv) / 2 - hyp((uu - vv) / 2, uv)) / (solid.length || 1)),
        reach = Math.min(8, Math.max(2, 1.5 * thin)),
        rows = new Map(),
        cols = new Map(),
        span = (m, key, at) => {
          const r = m.get(key);
          if (!r) m.set(key, [at, at]);
          else (r[0] = Math.min(r[0], at)), (r[1] = Math.max(r[1], at));
        };
      let edge = solid;
      for (const i of solid) {
        dist[i] = 0;
        span(rows, (i / nu) | 0, i % nu);
        span(cols, i % nu, (i / nu) | 0);
      }
      for (let d = 1; edge.length; d++) {
        const next = [];
        for (const i of edge) for (const j of around(i)) if (face[j] === k && dist[j] < 0) (dist[j] = d), next.push(j);
        edge = next;
      }
      for (const i of list) {
        if (real(i) || (dist[i] >= 0 && dist[i] <= reach)) continue;
        const [u, v] = [i % nu, (i / nu) | 0],
          [r, q] = [rows.get(v), cols.get(u)];
        if (!((r && r[0] < u && u < r[1]) || (q && q[0] < v && v < q[1]))) far[i] = 1;
      }
    });
    const seen = new Uint8Array(N);
    for (const start of cells) {
      if (!far[start] || seen[start]) continue;
      const group = [start];
      seen[start] = 1;
      for (let q = 0; q < group.length; q++) for (const j of around(group[q])) if (mine[j] && far[j] && !seen[j]) (seen[j] = 1), group.push(j);
      if (group.length < Math.max(4, least / 2)) continue;
      const heights = group.map((i) => guess[i]).filter((h) => h === h).sort((p, q) => p - q);
      if (!heights.length) continue;
      for (const i of group) face[i] = planes.length;
      planes.push([heights[heights.length >> 1], 0, 0]);
      alive.push(true);
      steep.push(0);
    }
    // a face that lost all its cells is gone
    members().forEach((list, k) => {
      lists[k] = list;
      if (!list.length) alive[k] = false;
    });
  }

  // ---------- tidy edges ----------
  {
    // Tidy planes do not meet exactly where the faces were cut: a ridge can now lie a cell or two inside one of its two faces. So a cell
    // at the edge of a face goes to the face beside it when the plane of that face lies closer to its points
    const off = (i, P) => {
      let e = 0;
      for (let k = at[i]; k < at[i + 1]; k++) e += Math.min(1, Math.abs(PZ[k] - P[0] - P[1] * PU[k] - P[2] * PV[k]));
      return e / (at[i + 1] - at[i]);
    };
    for (let turn = 0; turn < 4; turn++) {
      const moves = [];
      for (const i of cells) {
        const a = face[i];
        if (a < 0 || !real(i)) continue;
        let best = a,
          least = off(i, planes[a]) - 0.1;
        for (const j of around(i)) {
          const b = face[j];
          if (!mine[j] || b < 0 || b === a || b === best) continue;
          const e = off(i, planes[b]);
          if (e < least) [best, least] = [b, e];
        }
        if (best !== a) moves.push([i, best]);
      }
      for (const [i, f] of moves) face[i] = f;
      if (!moves.length) break;
    }
    // A strip of one or two cells is no face of a roof. Mostly it is the line where two faces meet: the cells there lie on both planes,
    // and the face that grew first took them. They go to the faces beside them. The edge of the piece does not make a face thin
    const block = (i) => {
      const u = i % nu,
        v = (i / nu) | 0,
        o = [];
      for (let q = -1; q < 2; q++)
        for (let p = -1; p < 2; p++) {
          const j = (v + q) * nu + u + p;
          if (u + p >= 0 && u + p < nu && v + q >= 0 && v + q < nv && mine[j]) o.push(j);
        }
      return o;
    };
    // A cell whose points lie on the plane of its own face, and clearly not on the plane of any face beside it, is no slip of the cut:
    // the thin end of a face between a valley and the edge of the piece, or a face that goes on at the other side of a dormer
    const sure = (i) => {
      if (face[i] < 0 || !real(i)) return false;
      const own = off(i, planes[face[i]]);
      return own < 0.25 && block(i).every((j) => face[j] < 0 || face[j] === face[i] || off(i, planes[face[j]]) > own + 0.2);
    };
    const core = new Uint8Array(N);
    for (const i of cells) if (block(i).every((j) => face[j] === face[i])) core[i] = 1;
    const loose = cells.filter((i) => !block(i).some((j) => core[j] && face[j] === face[i]) && !sure(i));
    if (loose.length < 0.5 * cells.length) {
      for (const i of loose) face[i] = -1;
      settle();
      const left = cells.filter((i) => face[i] < 0);
      for (const i of left) face[i] = face[cells.find((j) => face[j] >= 0)];
    }
    // set below: gives a small patch of a face that lies past the ridge of that face to the face at the other side of the ridge
    let pastRidge = () => {};
    // Two faces that meet are cut off along the line where their planes cross: at a ridge the lower one counts, in a valley the higher
    // one. So a cell beside that line belongs to the face that counts there. A machine that stands on a ridge pulls cells to the wrong
    // side of it, and they would stand up as a box
    {
      const P = (k, u, v) => planes[k][0] + planes[k][1] * u + planes[k][2] * v,
        key = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a),
        // do the faces of two cells have one height in the middle of the side that the cells share?
        level = (i, j) => {
          const [a, b] = [face[i], face[j]],
            u = ((i % nu) + (j % nu)) / 2 + 0.5,
            v = (((i / nu) | 0) + ((j / nu) | 0)) / 2 + 0.5;
          return Math.abs(P(a, u, v) - P(b, u, v)) < 0.3 + 0.8 * hyp(planes[a][1] - planes[b][1], planes[a][2] - planes[b][2]);
        },
        // how much higher the face b lies than the face a in the middle of a cell
        above = (i, a, b) => P(b, (i % nu) + 0.5, ((i / nu) | 0) + 0.5) - P(a, (i % nu) + 0.5, ((i / nu) | 0) + 0.5),
        // How far its own ridges cut a face down in the middle of a cell: below zero where the cell lies past one of them. The plane of
        // one side of a gable rises on past the ridge, high above the roof that the gable runs into
        cut = (ridge, i, b) => {
          let low = 0;
          for (const [k, r] of ridge) {
            if (!(r > 0)) continue;
            const [p, q] = [Math.floor(k / 65536), k % 65536];
            if (p === b || q === b) low = Math.min(low, above(i, b, p === b ? q : p));
          }
          return low;
        },
        // Is the side between two cells the last stretch of a wall? A wall between two roofs comes down to nothing where the lower roof
        // climbs to the eave of the higher one. Its last cells are level, and they are wall all the same: an eave is one line to its end
        wallEnd = (i, j) => {
          const step = Math.abs(j - i) === 1 ? nu : 1;
          return [-step, step].some((s) => {
            for (let n = 1; n < 4; n++) {
              const [p, q] = [i + n * s, j + n * s];
              if (p < 0 || q < 0 || p >= N || q >= N || (step === 1 && ((p / nu) | 0) !== ((i / nu) | 0))) return false;
              if (!mine[p] || !mine[q] || face[p] < 0 || face[q] < 0 || face[p] === face[q]) return false;
              if (!level(p, q)) return true;
            }
            return false;
          });
        },
        // A ridge or a valley: at a ridge, each face is the lower one over its own cells. Two faces meet only where most of the edge
        // that they share is level. The ridge of a low wing ends at the wall of the house a little under its eave: there the two roofs
        // have nearly one height for a cell or two, and they are two roofs all the same
        kinds = () => {
          const ridge = new Map(),
            sides = new Map();
          for (const i of cells)
            for (const j of [(i + 1) % nu ? i + 1 : -1, i + nu]) {
              if (j < 0 || j >= N || !mine[j] || face[i] < 0 || face[j] < 0 || face[i] === face[j]) continue;
              const k = key(face[i], face[j]),
                n = sides.get(k) || sides.set(k, [0, 0]).get(k);
              n[1]++;
              if (!level(i, j)) continue;
              n[0]++;
              ridge.set(k, (ridge.get(k) || 0) + above(i, face[i], face[j]) + above(j, face[j], face[i]));
            }
          for (const [k, [even, all]] of sides) if (even < MEET * all) ridge.delete(k);
          return ridge;
        };
      for (let turn = 0; turn < 6; turn++) {
        const ridge = kinds(),
          moves = [];
        for (const i of cells) {
          const a = face[i];
          if (a < 0) continue;
          for (const j of around(i)) {
            const b = face[j];
            if (!mine[j] || b < 0 || b === a || !level(i, j)) continue;
            // only across the line. Beside the end of a gable wall, two roofs lie side by side along such a line, and both are right
            const [gu, gv] = [planes[b][1] - planes[a][1], planes[b][2] - planes[a][2]],
              across = Math.abs(gu * ((j % nu) - (i % nu)) + gv * (((j / nu) | 0) - ((i / nu) | 0)));
            if (across < 0.5 * hyp(gu, gv)) continue;
            const r = ridge.get(key(a, b)) || 0,
              d = above(i, a, b);
            if ((r > 0 && d < -0.05) || (r < 0 && d + cut(ridge, i, b) > 0.05 && !wallEnd(i, j))) {
              moves.push([i, b]);
              break;
            }
          }
        }
        if (!moves.length) break;
        for (const [i, f] of moves) face[i] = f;
      }
      // What is left of a face past its ridge stands up above the other face. A small patch of that is such a machine
      pastRidge = () => {
        const ridge = kinds(),
          seen = new Uint8Array(N);
        for (const [k, r] of ridge) {
          if (!(r > 0)) continue;
          for (const [a, b] of [
            [Math.floor(k / 65536), k % 65536],
            [k % 65536, Math.floor(k / 65536)],
          ]) {
            const past = (i) => mine[i] && face[i] === a && above(i, a, b) < -0.05;
            seen.fill(0);
            for (const i of cells) {
              if (seen[i] || !past(i)) continue;
              const patch = [i];
              let touches = false;
              seen[i] = 1;
              for (let q = 0; q < patch.length; q++)
                for (const j of around(patch[q])) {
                  if (mine[j] && face[j] === b) touches = true;
                  if (!seen[j] && past(j)) (seen[j] = 1), patch.push(j);
                }
              if (touches && patch.length < small) for (const j of patch) face[j] = b;
            }
          }
        }
      };
      pastRidge();
    }
    // A face is one area. A small patch of it that lies apart, in the middle of another face, is a slip of the cut
    {
      const seen = new Uint8Array(N),
        patches = new Map();
      for (const i of cells) {
        if (seen[i] || face[i] < 0) continue;
        const patch = [i];
        seen[i] = 1;
        for (let k = 0; k < patch.length; k++) for (const j of around(patch[k])) if (mine[j] && !seen[j] && face[j] === face[i]) (seen[j] = 1), patch.push(j);
        if (!patches.has(face[i])) patches.set(face[i], []);
        patches.get(face[i]).push(patch);
      }
      let gone = 0;
      for (const list of patches.values()) {
        const most = Math.max(...list.map((l) => l.length));
        for (const l of list) if (l.length < most && l.length < small && !(l.length > 5 && l.filter(sure).length > 0.5 * l.length)) for (const i of l) (face[i] = -1), gone++;
      }
      if (gone) {
        settle();
        for (const i of cells) if (face[i] < 0) face[i] = face[cells.find((j) => face[j] >= 0)];
      }
    }
    // A wall between two roofs is straight. The cells draw it with small steps to the side, so each stretch of it moves to where most of it lies.
    // Where the map draws a wall of the building along the same line, the wall between the roofs is that wall: the laser sees the edge
    // of a roof, which hangs over its wall. `upright` walls run along v, the others along u
    const straighten = (upright) => {
      const [S, T] = upright ? [nu, nv] : [nv, nu],
        id = (s, t) => (upright ? t * nu + s : s * nu + t),
        // is there a wall between the cells (s - 1, t) and (s, t)?
        wall = (s, t) => {
          const [i, j] = [id(s - 1, t), id(s, t)],
            [a, b] = [face[i], face[j]];
          if (!mine[i] || !mine[j] || a === b || a < 0 || b < 0) return false;
          const [A, B] = [planes[a], planes[b]],
            [u, v] = upright ? [s, t + 0.5] : [t + 0.5, s];
          return Math.abs(A[0] + A[1] * u + A[2] * v - B[0] - B[1] * u - B[2] * v) >= 0.3 + 0.8 * hyp(A[1] - B[1], A[2] - B[2]);
        };
      // a wall goes on from one row to the next where it stays, or moves by one cell
      const runs = [];
      let open = new Map();
      for (let t = 0; t < T; t++) {
        const now = new Map();
        for (let s = 1; s < S; s++) {
          if (!wall(s, t)) continue;
          let run = [0, -1, 1].map((d) => open.get(s + d)).find((r) => r && r.last < t);
          if (!run) runs.push((run = { rows: [], last: -1 }));
          run.rows.push([t, s]);
          run.last = t;
          now.set(s, run);
        }
        open = now;
      }
      const moves = [];
      for (const { rows } of runs)
        for (let from = 0; from < rows.length; ) {
          // the longest stretch that lies in two columns at most
          let to = from,
            [lo, hi] = [rows[from][1], rows[from][1]];
          while (to + 1 < rows.length && Math.max(hi, rows[to + 1][1]) - Math.min(lo, rows[to + 1][1]) < 2) (to++), (lo = Math.min(lo, rows[to][1])), (hi = Math.max(hi, rows[to][1]));
          if (to - from > 1) {
            const low = rows.slice(from, to + 1).filter((r) => r[1] === lo).length,
              [t0, t1] = [rows[from][0], rows[to][0]];
            let line = 2 * low >= to - from + 1 ? lo : hi;
            const drawn = walls
              .filter((w) => w.upright === upright && Math.abs(w.at - line) <= 2.2 && w.from <= t1 + 3 && w.to >= t0 - 3)
              .sort((p, q) => Math.abs(p.at - line) - Math.abs(q.at - line))[0];
            if (drawn) line = Math.min(S - 1, Math.max(1, Math.round(drawn.at)));
            for (let k = from; k <= to; k++) {
              const [t, s] = rows[k];
              // the cells between the wall and its line change sides
              for (let x = line; x < s; x++) moves.push([id(x, t), id(s, t)]);
              for (let x = s; x < line; x++) moves.push([id(x, t), id(s - 1, t)]);
            }
          }
          from = to + 1;
        }
      for (const [i, j] of moves) if (mine[i] && mine[j] && face[j] >= 0) face[i] = face[j];
    };
    for (const upright of [true, false, true, false]) straighten(upright);
    // A wall between two roofs comes down to nothing where the lower roof climbs to the eave of the higher one, and it is a wall to its
    // end. A single cell of the higher roof that sticks out past the line of the wall there belongs to the lower roof: the eave above
    // the wall is one straight line
    for (const i of cells) {
      const b = face[i];
      if (b < 0) continue;
      const same = around(i).filter((j) => mine[j] && face[j] === b);
      if (same.length !== 1) continue;
      const j = same[0],
        step = Math.abs(j - i) === 1 ? nu : 1;
      for (const s of [-step, step]) {
        const [p, q] = [i + s, j + s];
        if (p < 0 || q < 0 || p >= N || q >= N || (step === 1 && ((p / nu) | 0) !== ((i / nu) | 0))) continue;
        if (!mine[p] || !mine[q] || face[p] < 0 || face[p] === b || face[q] !== b) continue;
        const [A, B] = [planes[face[p]], planes[b]],
          [u, v] = [((p % nu) + (q % nu)) / 2 + 0.5, (((p / nu) | 0) + ((q / nu) | 0)) / 2 + 0.5];
        if (Math.abs(A[0] + A[1] * u + A[2] * v - B[0] - B[1] * u - B[2] * v) < 0.3 + 0.8 * hyp(A[1] - B[1], A[2] - B[2])) continue;
        face[i] = face[p];
        break;
      }
    }
    // a wall that moved to its line can leave a cell past the ridge of its face
    pastRidge();
    // A small face with a wall at its side is no roof of its own: the ridge of a small gable, the top of a dormer, a machine. In clay
    // it would be a box in the roof, with a wall, an eave and a coil of trim that are each too small to mold. The roof beside it runs on
    // under it, and the cutter finds what stands out of that roof as a small thing of its own
    for (let turn = 0; turn < 4; turn++) {
      const sides = planes.map(() => [0, 0]);
      for (const i of cells)
        for (const j of [(i + 1) % nu ? i + 1 : -1, i + nu]) {
          const [a, b] = [face[i], j >= 0 && j < N && mine[j] ? face[j] : -1];
          if (a < 0 || b < 0 || a === b) continue;
          const [A, B] = [planes[a], planes[b]],
            [u, v] = [((i % nu) + (j % nu)) / 2 + 0.5, (((i / nu) | 0) + ((j / nu) | 0)) / 2 + 0.5],
            wall = Math.abs(A[0] + A[1] * u + A[2] * v - B[0] - B[1] * u - B[2] * v) >= 0.3 + 0.8 * hyp(A[1] - B[1], A[2] - B[2]) ? 1 : 0;
          sides[a][wall]++;
          sides[b][wall]++;
        }
      const sizes = members().map((l) => l.length),
        gone = sides.map(([even, wall], k) => sizes[k] > 0 && sizes[k] < 3 * least && sizes[k] < 0.5 * cells.length && wall > 2 && wall > 0.25 * (even + wall));
      if (!gone.some(Boolean)) break;
      for (const i of cells) if (gone[face[i]]) face[i] = -1;
      if (!cells.some((i) => face[i] >= 0)) return null;
      // of the roofs beside it, the lowest one is the roof that it stands on
      for (let edge = cells.filter((i) => face[i] < 0 && around(i).some((j) => mine[j] && face[j] >= 0)); edge.length; ) {
        const set = edge.map((i) => {
          let [best, low] = [-1, 1e9];
          for (const j of around(i)) {
            if (!mine[j] || face[j] < 0) continue;
            const z = at_(planes[face[j]], i);
            if (z < low) [low, best] = [z, face[j]];
          }
          return best;
        });
        edge.forEach((i, k) => (face[i] = set[k]));
        const more = new Set();
        for (const i of edge) for (const j of around(i)) if (mine[j] && face[j] < 0) more.add(j);
        edge = [...more];
      }
      for (const i of cells) if (face[i] < 0) face[i] = face[cells.find((j) => face[j] >= 0)];
    }
    members().forEach((list, k) => {
      lists[k] = list;
      if (!list.length) alive[k] = false;
    });
    weld();
  }

  // ---------- which faces make one roof: those that meet in an edge. A step between two faces is a wall, so they are two roofs ----------
  const parent = planes.map((_, k) => k),
    root = (k) => (parent[k] === k ? k : (parent[k] = root(parent[k])));
  const joins = [];
  for (const [k, pairs] of touching()) {
    const a = Math.floor(k / 65536),
      b = k % 65536,
      [A, B] = [planes[a], planes[b]],
      turnOfSlope = hyp(A[1] - B[1], A[2] - B[2]);
    let meet = 0;
    for (const [i, j] of pairs) {
      // the middle of the side that the two cells share
      const u = ((i % nu) + (j % nu)) / 2 + 0.5,
        v = (((i / nu) | 0) + ((j / nu) | 0)) / 2 + 0.5;
      if (Math.abs(A[0] + A[1] * u + A[2] * v - B[0] - B[1] * u - B[2] * v) < 0.3 + 0.8 * turnOfSlope) meet++;
    }
    joins.push({ a, b, meet, all: pairs.length });
    if (meet >= 2 && meet >= 0.45 * pairs.length) parent[root(a)] = root(b);
  }
  // a roof too small to stand alone stays with the roof that it touches most
  for (let turn = 0; turn < 8; turn++) {
    const size = new Map();
    planes.forEach((_, k) => alive[k] && size.set(root(k), (size.get(root(k)) || 0) + lists[k].length));
    const small = [...size].filter(([, n]) => n < 3 * least).sort((p, q) => p[1] - q[1])[0];
    if (!small || size.size < 2) break;
    const touch = new Map();
    for (const { a, b, all } of joins) {
      const [ra, rb] = [root(a), root(b)];
      if (ra === rb) continue;
      if (ra === small[0]) touch.set(rb, (touch.get(rb) || 0) + all);
      if (rb === small[0]) touch.set(ra, (touch.get(ra) || 0) + all);
    }
    const to = [...touch].sort((p, q) => q[1] - p[1])[0];
    if (!to) break;
    parent[small[0]] = to[0];
  }
  const groups = new Map();
  planes.forEach((_, k) => {
    if (!alive[k]) return;
    if (!groups.has(root(k))) groups.set(root(k), []);
    groups.get(root(k)).push(k);
  });
  return { face, planes, bodies: [...groups.values()], share };
}

/**
 * The height of a roof of flat faces at any spot, with straight edges where two faces meet.
 * Two faces that meet in a ridge are cut off by each other: the lower one counts. In a valley, the higher one counts.
 * Where two faces lie side by side with a step between them, each is the top of a roof of its own, and a wall stands between them.
 * That wall runs along the sides of the cells, so it is as straight as the faces were cut.
 * @param roof { n, face, planes } `face` holds the face of each cell in rows of n cells, and `planes[k]` is [A, B, C] in cells
 * @returns (u, v) => [height, face, other, far, tall] `other` is the height of the roof at the other side of the nearest step, `far`
 *   is how many cells away that step is, and `tall` is the height of the wall at that step where it is tallest: a wall is one wall
 *   from end to end, also where it comes down to nothing. With no step close by, `other` is the height itself, `far` is 9 and `tall` is 0.
 *   (u, v, fu, fv) asks for the roof that lies at (fu, fv), carried on to (u, v): an eave is the roof behind its own wall, carried on
 *   past that wall, and not the roof that happens to be nearest.
 *   (u, v, fu, fv, floor) gives each face a least height at this spot, `floor(face)`: a face that has come down to its eave runs level
 *   from there. Two faces cut each other with those heights, so a face that runs level does not stand as a cliff above the face
 *   beside it. A sixth value is then the height of the face itself at the spot, without its floor
 */
export function surface({ n, face, planes }) {
  const m = face.length / n,
    // an eave hangs over a step by up to two and a half cells, with a coil of trim under its edge. So a step is seen from five cells away
    reach = 5,
    F = planes.length,
    P = (k, u, v) => planes[k][0] + planes[k][1] * u + planes[k][2] * v,
    bend = (a, b) => hyp(planes[a][1] - planes[b][1], planes[a][2] - planes[b][2]);
  // Each side that two cells of different faces share: 2 where the faces have one height there, 1 where a step lies between them.
  // `right` is the side between a cell and the next one in its row, `above` the side between a cell and the one in the next row.
  // For each two faces: at how many sides they meet, and whether that is a ridge (above zero) or a valley
  const right = new Uint8Array(n * m),
    above = new Uint8Array(n * m),
    met = new Int32Array(F * F),
    apart = new Int32Array(F * F),
    ridge = new Float32Array(F * F);
  for (let j = 0; j < m; j++)
    for (let i = 0; i < n; i++) {
      const a = face[j * n + i];
      if (a < 0) continue;
      for (const [p, q, sides] of [
        [i + 1, j, right],
        [i, j + 1, above],
      ]) {
        if (p >= n || q >= m) continue;
        const b = face[q * n + p];
        if (b === a || b < 0) continue;
        const u = (i + p) / 2 + 0.5,
          v = (j + q) / 2 + 0.5;
        if (Math.abs(P(a, u, v) - P(b, u, v)) < 0.3 + 0.8 * bend(a, b)) {
          sides[j * n + i] = 2;
          met[a * F + b]++;
          met[b * F + a]++;
          // at a ridge, each face is the lower one over its own cells
          const r = P(b, i + 0.5, j + 0.5) - P(a, i + 0.5, j + 0.5) + P(a, p + 0.5, q + 0.5) - P(b, p + 0.5, q + 0.5);
          ridge[a * F + b] += r;
          ridge[b * F + a] += r;
        } else {
          sides[j * n + i] = 1;
          apart[a * F + b]++;
          apart[b * F + a]++;
        }
      }
    }
  // A wall is the sides with a step that hang together, corner to corner. Each cell at a wall knows how tall that wall is where it is tallest
  const tall = new Float32Array(n * m);
  {
    const W = n + 1,
      knot = new Int32Array(W * (m + 1)).map((_, k) => k),
      root = (k) => {
        while (knot[k] !== k) k = knot[k] = knot[knot[k]];
        return k;
      },
      walls = [];
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++)
        for (const [sides, p, q, c0, c1] of [
          [right, i + 1, j, j * W + i + 1, (j + 1) * W + i + 1],
          [above, i, j + 1, (j + 1) * W + i, (j + 1) * W + i + 1],
        ]) {
          if (sides[j * n + i] !== 1) continue;
          const [a, b] = [face[j * n + i], face[q * n + p]];
          knot[root(c0)] = root(c1);
          walls.push([c0, j * n + i, q * n + p, Math.abs(P(a, (i + p) / 2 + 0.5, (j + q) / 2 + 0.5) - P(b, (i + p) / 2 + 0.5, (j + q) / 2 + 0.5))]);
        }
    const most = new Map();
    for (const [c, , , h] of walls) most.set(root(c), Math.max(most.get(root(c)) || 0, h));
    for (const [c, x, y] of walls) tall[x] = tall[y] = Math.max(tall[x], tall[y], most.get(root(c)));
  }
  // Two faces meet only where most of the edge that they share is level: the ridge of a low wing that ends at a wall under an eave
  // has nearly the height of that eave for a cell or two, and no valley lies there
  const joined = (a, b) => met[a * F + b] > 1 && met[a * F + b] >= MEET * (met[a * F + b] + apart[a * F + b]);
  // What a cell needs to know: the faces near it, and for each two of them whether they meet at the side nearest to the cell.
  // Two faces can meet in a valley at one end of their edge and stand apart with a wall between them at the other end
  const known = new Array(n * m);
  const about = (i, j) => {
    const k = j * n + i;
    if (known[k] !== undefined) return known[k];
    const [i0, i1, j0, j1] = [Math.max(0, i - reach), Math.min(n - 1, i + reach), Math.max(0, j - reach), Math.min(m - 1, j + reach)],
      all = [face[k]],
      cells = [];
    for (let q = j0; q <= j1; q++)
      for (let p = i0; p <= i1; p++) {
        const b = face[q * n + p];
        if (b < 0 || b === all[0]) continue;
        if (!all.includes(b)) all.push(b);
        cells.push(p, q, all.indexOf(b));
      }
    if (all.length < 2) return (known[k] = null);
    const L = all.length,
      near = new Float32Array(L * L).fill(1e9),
      meet = new Uint8Array(L * L);
    for (let q = j0; q <= j1; q++)
      for (let p = i0; p <= i1; p++)
        for (const [sides, e, du, dv] of [
          [right, q * n + p + 1, 0.5, 0],
          [above, (q + 1) * n + p, 0, 0.5],
        ]) {
          const s = sides[q * n + p];
          if (!s || (du ? p >= i1 : q >= j1)) continue;
          const [x, y] = [all.indexOf(face[q * n + p]), all.indexOf(face[e])],
            d = hyp(p + du - i, q + dv - j);
          if (d >= near[x * L + y]) continue;
          near[x * L + y] = near[y * L + x] = d;
          meet[x * L + y] = meet[y * L + x] = s === 2 && joined(all[x], all[y]) ? 1 : 0;
        }
    return (known[k] = { all, L, meet, cells, heights: new Float64Array(L) });
  };
  // the roof that face number x of a cell is part of: the face itself, cut off by the faces that it meets in a ridge or in a valley
  const roof = ({ all, L, meet }, x, u, v, P) => {
    const a = all[x],
      own = P(a, u, v),
      // two faces that meet cut each other as far as a cell can see: a face that is not cut where it should be looks like a roof of
      // its own, high above the other one
      band = (p, q) => 0.3 + (reach + 1) * bend(p, q);
    let h = own,
      f = a;
    for (let y = 0; y < L; y++) {
      const b = all[y];
      if (!meet[x * L + y] || ridge[a * F + b] < 0) continue;
      const z = P(b, u, v);
      if (z < h && own - z < band(a, b)) [h, f] = [z, b];
    }
    for (let y = 0; y < L; y++) {
      const b = all[y];
      if (!meet[x * L + y] || ridge[a * F + b] >= 0) continue;
      // the other side of a valley, with its own ridges
      let z = P(b, u, v),
        g = b;
      if (Math.abs(z - own) >= band(a, b)) continue;
      for (let w = 0; w < L; w++) {
        const e = all[w];
        if (w === x || !meet[y * L + w] || ridge[b * F + e] < 0) continue;
        const t = P(e, u, v);
        if (t < z && z - t < band(b, e)) [z, g] = [t, e];
      }
      if (z > h) [h, f] = [z, g];
    }
    return [h, f];
  };
  return (u, v, fu = u, fv = v, floor = null) => {
    const i = Math.min(n - 1, Math.max(0, Math.floor(fu))),
      j = Math.min(m - 1, Math.max(0, Math.floor(fv))),
      a = face[j * n + i];
    if (a < 0) return [NaN, -1, NaN, 9, 0, NaN];
    const it = about(i, j),
      Q = floor ? (k, p, q) => Math.max(P(k, p, q), floor(k)) : P;
    if (!it) {
      const h = Q(a, u, v);
      return [h, a, h, 9, 0, P(a, u, v)];
    }
    const [h, f] = roof(it, 0, u, v, Q),
      { cells, heights } = it;
    for (let y = 1; y < it.L; y++) heights[y] = roof(it, y, u, v, Q)[0];
    // the nearest cell whose roof stands at another height here: the step runs along the side of that cell
    let other = h,
      far = 9,
      wall = 0;
    for (let k = 0; k < cells.length; k += 3) {
      const z = heights[cells[k + 2]];
      if (Math.abs(z - h) <= 0.05) continue;
      const d = hyp(Math.max(cells[k] - fu, 0, fu - cells[k] - 1), Math.max(cells[k + 1] - fv, 0, fv - cells[k + 1] - 1));
      if (d < far) [other, far, wall] = [z, d, tall[cells[k + 1] * n + cells[k]]];
    }
    return [h, f, other, far, wall, P(f, u, v)];
  };
}
