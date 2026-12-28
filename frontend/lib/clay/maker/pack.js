// Clay pieces -> one light mesh. Runs in a browser worker or in Node.
import { MeshoptSimplifier as MS } from 'meshoptimizer/simplifier';
import { noise, smooth } from './sdf.js';

// how much each kind of piece may be simplified: [share of triangles to keep, largest error]
const KEEP = {
  slab: [0.2, 0.0012],
  ground: [0.5, 0.0005],
  plaza: [0.55, 0.0005],
  road: [0.45, 0.0006],
  green: [0.5, 0.0007],
  water: [0.6, 0.0006],
  path: [0.4, 0.0007],
  neighbour: [0.4, 0.0009],
  wall: [0.3, 0.0009],
  plinth: [0.2, 0.001],
  trim: [0.35, 0.0008],
  roof: [0.4, 0.0009],
  frame: [0.2, 0.0009],
  pane: [0.2, 0.0009],
  letter: [0.45, 0.0006],
  leaves: [0.5, 0.0014],
  sign: [0.5, 0.0009],
  logo: [0.6, 0.0004],
};

/** A gentle hand wobble over everything, so no line is ruler-straight. It moves the point at `i`. */
function wobble(pos, i) {
  const x = pos[i],
    y = pos[i + 1],
    z = pos[i + 2],
    k = smooth(0, 0.4, y);
  if (!k) return;
  pos[i] += noise(x * 2.1, y * 2.6, z * 2.1) * 0.017 * k;
  pos[i + 2] += noise(x * 2.1 + 9, y * 2.6, z * 2.1) * 0.017 * k;
  pos[i + 1] += noise(x * 2.4, 5, z * 2.4) * 0.012 * k;
}
const STEADY = /^(slab|letter)$/; // no wobble

/**
 * The work of a place, in jobs that do not need one another: a lump and every piece that is made of it, such as all windows of one size.
 * Every worker that builds the same place gets the same list, the largest job first.
 */
export function jobsOf(pieces) {
  const jobs = new Map();
  pieces.forEach(({ lump, fixed }, k) => {
    if (!jobs.has(lump.root)) jobs.set(lump.root, { size: lump.size, fixed, ks: [] });
    jobs.get(lump.root).ks.push(k);
  });
  return [...jobs.values()].sort((a, b) => b.size - a.size || a.ks[0] - b.ks[0]).map((job, at) => Object.assign(job, { at }));
}

/**
 * Shape one lump, leave out the points that nobody would miss, and put it where its pieces are.
 * @returns the triangles `idx`, the points of all pieces, one piece after another, and the `boxes` of the pieces before the points went: low corner and high corner
 */
export async function shapeJob(pieces, { ks }) {
  await MS.ready;
  MS.useExperimentalFeatures = true;
  const { kind, lump } = pieces[ks[0]],
    boxes = new Float64Array(ks.length * 6),
    none = { idx: new Uint32Array(0), pos: new Float32Array(0), nrm: new Float32Array(0), boxes };
  if (!lump.idx.length) return none;
  ks.forEach((k, n) => {
    const p = pieces[k].lump.pos,
      low = [1e9, 1e9, 1e9],
      high = [-1e9, -1e9, -1e9];
    for (let i = 0; i < p.length; i += 3)
      for (let c = 0; c < 3; c++) {
        const v = p[i + c];
        if (v < low[c]) low[c] = v;
        if (v > high[c]) high[c] = v;
      }
    boxes.set([...low, ...high], n * 6);
  });
  const times = new Map(), // how often the hand goes over the points: once for each piece that has the same ones
    over = (k) => times.get(pieces[k].lump) || 0;
  for (const k of ks) if (!STEADY.test(pieces[k].kind)) times.set(pieces[k].lump, over(k) + 1);
  const first = lump.pos.slice();
  for (let n = over(ks[0]); n > 0; n--) for (let i = 0; i < first.length; i += 3) wobble(first, i);
  // the pieces of a job share their triangles, so they are simplified once
  const [share, err] = KEEP[kind] || [0.35, 0.0009],
    kept = MS.simplify(lump.idx, first, 3, Math.max(36, Math.floor((lump.idx.length * share) / 3) * 3), err, ['ErrorAbsolute'])[0],
    map = new Int32Array(first.length / 3).fill(-1),
    used = [],
    idx = new Uint32Array(kept.length);
  for (let i = 0; i < kept.length; i++) {
    const v = kept[i];
    if (map[v] < 0) {
      map[v] = used.length;
      used.push(v);
    }
    idx[i] = map[v];
  }
  const pos = new Float32Array(ks.length * used.length * 3),
    nrm = new Float32Array(pos.length);
  ks.forEach((k, n) => {
    const piece = pieces[k].lump,
      p = piece.pos,
      left = over(k);
    for (let i = 0, o = n * used.length * 3; i < used.length; i++, o += 3) {
      const v = used[i] * 3;
      pos[o] = p[v];
      pos[o + 1] = p[v + 1];
      pos[o + 2] = p[v + 2];
      for (let t = left; t > 0; t--) wobble(pos, o);
      piece.normal(used[i], nrm, o);
    }
  });
  return { idx, pos, nrm, boxes };
}

const fixed = new Map(); // what is the same in every place, such as the base
/**
 * Shape all pieces and join them into one mesh.
 * @param pieces what `build` returns
 * @param share (jobs, run) -> the result of each job, in any way: a worker lets its helpers do some of them. `run(job)` does one here
 */
export async function join(pieces, share = async (jobs, run) => {
  const done = [];
  for (const job of jobs) done.push(await run(job));
  return done;
}) {
  const jobs = jobsOf(pieces),
    open = jobs.filter((job) => !fixed.has(job.fixed)),
    results = await share(open, (job) => shapeJob(pieces, job)),
    made = new Map(open.map((job, i) => [job, results[i]]));
  for (const [job, result] of made) if (job.fixed) fixed.set(job.fixed, result);
  while (fixed.size > 4) fixed.delete(fixed.keys().next().value);
  // where each piece is in the results. A piece with no clay in it is left out
  const parts = [];
  for (const job of jobs) {
    const result = made.get(job) || fixed.get(job.fixed);
    if (result.idx.length) job.ks.forEach((k, n) => (parts[k] = { ...result, n, size: result.pos.length / job.ks.length }));
  }
  let nv = 0,
    ni = 0;
  for (const part of parts) if (part) (nv += part.size / 3), (ni += part.idx.length);
  const pos = new Float32Array(nv * 3),
    nrm = new Float32Array(nv * 3),
    id = new Float32Array(nv),
    idx = new Uint32Array(ni),
    list = [];
  let v0 = 0,
    i0 = 0;
  parts.forEach((part, k) => {
    const from = part.n * part.size,
      to = from + part.size,
      { color, gloss, stage, order, pivot, kind } = pieces[k],
      [ax, ay, az, bx, by, bz] = part.boxes.subarray(part.n * 6, part.n * 6 + 6),
      middle = [(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2];
    pos.set(part.pos.subarray(from, to), v0 * 3);
    nrm.set(part.nrm.subarray(from, to), v0 * 3);
    id.fill(list.length, v0, v0 + part.size / 3);
    for (let i = 0; i < part.idx.length; i++) idx[i0 + i] = part.idx[i] + v0;
    v0 += part.size / 3;
    i0 += part.idx.length;
    list.push([color, gloss, stage, order, pivot || [middle[0], ay, middle[2]], middle, [(bx - ax) / 2, (by - ay) / 2, (bz - az) / 2], kind]);
  });
  return { pos, nrm, id, idx, pieces: list };
}
