// Runs the maker away from the page, so the page stays smooth. Built into one string (see scripts/build-clay.mjs).
import { collect, draft, find, jobsOf, lamp, locate, mold, nearby, ready, shapeJob, signs, street } from './engine.js';

const MAP = { find, collect, locate, nearby, ready, signs, street };

// ---------- helpers ----------
// More copies of this worker share the work. If a browser refuses them, or one of them stops, this worker does all of it.
let helpers = null,
  drafts = 0;
function helper() {
  const it = { worker: new Worker(self.location.href, { name: 'helper' }), onAnswer: null, dead: false };
  it.up = new Promise((ok) => {
    it.worker.onmessage = ({ data }) => (data.here ? ok() : data.answer && it.onAnswer?.(data));
    it.worker.onerror = (e) => {
      e.preventDefault();
      it.dead = true;
      ok();
      it.onAnswer?.({ answer: 'none' });
    };
    it.worker.postMessage({ hello: true });
  });
  return it;
}
function hire() {
  // one for the page and one for this worker. The others can help
  const free = Math.min(3, (navigator.hardwareConcurrency || 2) - 1) - 1;
  if (!helpers)
    try {
      helpers = Array.from({ length: Math.max(0, free) }, helper);
    } catch {
      helpers = [];
    }
  return helpers.filter((it) => !it.dead);
}
/** Lets the answers in that have come meanwhile. */
const { port1, port2 } = new MessageChannel();
const breath = () =>
  new Promise((ok) => {
    port1.onmessage = ok;
    port2.postMessage(0);
  });
/**
 * Do a list of jobs together. Each helper has two at a time, so that it never waits for the next one. What a helper does not bring back in
 * time, or never, is done here.
 * @param message (job) -> what a helper has to know
 * @param run (job) -> the result, done here
 */
async function together(jobs, message, run) {
  const crew = hire(),
    results = new Array(jobs.length),
    out = new Map(crew.map((it) => [it, []])), // the jobs that a helper has now
    round = ++drafts;
  let next = 0,
    left = jobs.length,
    ring = () => {};
  const give = (it) => {
    if (it.dead || next >= jobs.length) return;
    out.get(it).push(next);
    it.worker.postMessage({ ...message(jobs[next]), round, n: next++ });
  };
  for (const it of crew)
    it.onAnswer = (data) => {
      if (data.round === round) {
        out.set(it, out.get(it).filter((n) => n !== data.n));
        if (data.result && !results[data.n]) {
          results[data.n] = data.result;
          left--;
        }
        if (data.result) give(it);
      }
      ring();
    };
  const mine = async (n) => {
    const result = await run(jobs[n]);
    if (results[n]) return;
    results[n] = result;
    left--;
  };
  const first = next++; // the largest one stays here
  for (let k = 0; k < 2; k++) crew.forEach(give);
  if (first < jobs.length) await mine(first);
  while (left) {
    await breath();
    if (next < jobs.length) {
      await mine(next++);
      continue;
    }
    // nothing is left to give away: take over a job that its helper has not started
    const waiting = [...out.values()].flatMap((held) => held.slice(1)).filter((n) => !results[n]);
    if (waiting.length) {
      await mine(waiting.at(-1));
      continue;
    }
    if (!left) break;
    const late = await new Promise((ok) => {
      const clock = setTimeout(() => ok(true), 400);
      ring = () => (clearTimeout(clock), ok(false));
    });
    ring = () => {};
    const lost = results.length - left ? jobs.findIndex((job, n) => !results[n]) : 0;
    if (left && (late || !crew.some((it) => !it.dead && out.get(it).length))) await mine(lost);
  }
  return results;
}
const crew = {
  share(order) {
    const id = ++drafts;
    for (const it of hire()) it.worker.postMessage({ draft: order, id });
    return (jobs, run) => together(jobs, ({ at }) => ({ shape: at, id }), run);
  },
  light(jobs, scene, run) {
    const id = ++drafts;
    for (const it of hire()) it.worker.postMessage({ scene, id });
    return together(jobs, (directions) => ({ shine: directions, id }), run);
  },
};

let plan = null, // the draft that this helper works on
  lit = null; // and the mesh that it lights
async function help({ draft: order, shape, scene, shine, id, round, n }) {
  if (scene) {
    lit = await lamp(scene).then(
      (it) => ({ id, ...it }),
      () => null,
    );
    return;
  }
  if (order) {
    try {
      const { pieces } = draft(order);
      plan = { id, pieces, jobs: jobsOf(pieces) };
    } catch {
      plan = null; // the worker that asked finds the same fault by itself
    }
    return;
  }
  let result;
  try {
    if (shine) result = lit?.id === id ? lit.shine(shine) : undefined;
    else if (plan?.id === id) result = await shapeJob(plan.pieces, plan.jobs[shape]);
  } catch {}
  postMessage({ answer: true, round, n, result }, result ? Object.values(result).map((list) => list.buffer) : []);
}

// ---------- orders from the page ----------
const dropped = new Set();
// A browser starts a helper with the help of the worker that hires it, so a busy worker would keep its helpers waiting. The first order waits until
// they answer, which takes a few hundredths of a second.
let line = self.name === 'clay' ? Promise.race([Promise.all(hire().map((it) => it.up)), new Promise((ok) => setTimeout(ok, 300))]) : Promise.resolve();
async function run({ id, mold: order, ...map }) {
  if (dropped.delete(id)) return;
  try {
    const [job] = Object.keys(map);
    if (job) postMessage({ id, done: await MAP[job](map[job]) });
    else {
      const made = await mold(order, (shape) => postMessage({ id, shape }), crew);
      postMessage({ id, done: made.light }, [made.light.buffer]);
    }
  } catch (e) {
    postMessage({ id, error: { message: String(e?.message || e), code: e?.code } });
  }
}
let helping = Promise.resolve();
onmessage = ({ data }) => {
  if (data.hello) postMessage({ here: true });
  else if (data.draft || data.scene || data.shine || 'shape' in data) helping = helping.then(() => help(data));
  else if (data.drop) dropped.add(data.drop);
  else if (data.mold) line = line.then(() => run(data));
  else run(data);
};
postMessage({ up: true });
