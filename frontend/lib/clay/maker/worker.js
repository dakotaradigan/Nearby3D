// Runs the maker away from the page, so the page stays smooth. Built into one string (see scripts/build-clay.mjs).
import { collect, find, locate, mold, nearby, shade, signs, street } from './engine.js';

const MAP = { find, collect, locate, nearby, signs, street };

// Two more copies of this worker share the light. If a browser refuses them, this worker does all of it.
let helpers;
function helper() {
  const w = new Worker(self.location.href);
  return (job) =>
    new Promise((ok, no) => {
      const late = setTimeout(() => no(Error('slow')), 20000);
      w.onmessage = ({ data }) => data.shaded && (clearTimeout(late), ok(data.shaded));
      w.onerror = (e) => (e.preventDefault(), clearTimeout(late), no(Error('helper')));
      w.postMessage(job);
    });
}
async function light(mesh, paper, rays) {
  const n = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
  if (n > 1 && helpers !== null)
    try {
      helpers ||= [helper(), helper()];
      const { pos, nrm, id, idx, pieces } = mesh,
        others = helpers
          .slice(0, n - 1)
          .map((run, k) => run({ shade: { mesh: { pos, nrm, id, idx, pieces }, paper, from: k + 1, step: n, rays } })),
        rest = Promise.all(others);
      rest.catch(() => {});
      return [shade(mesh, paper, { from: 0, step: n, rays }), ...(await rest)];
    } catch {
      helpers = null;
    }
  return [shade(mesh, paper, { rays })];
}

const dropped = new Set();
let line = Promise.resolve();
async function run({ id, mold: order, ...map }) {
  if (dropped.delete(id)) return;
  try {
    const [job] = Object.keys(map);
    if (job) postMessage({ id, done: await MAP[job](map[job]) });
    else {
      const made = await mold(order, (shape) => postMessage({ id, shape }), light);
      postMessage({ id, done: made.light }, [made.light.buffer]);
    }
  } catch (e) {
    postMessage({ id, error: { message: String(e?.message || e), code: e?.code } });
  }
}
onmessage = ({ data }) => {
  if (data.shade) {
    const { mesh, paper, ...part } = data.shade,
      r = shade(mesh, paper, part);
    postMessage({ shaded: r }, [r.light.buffer, r.flag.buffer]);
  } else if (data.drop) dropped.add(data.drop);
  else if (data.mold) line = line.then(() => run(data));
  else run(data);
};
postMessage({ up: true });
