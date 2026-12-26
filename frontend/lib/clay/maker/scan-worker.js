// Reads laser scans away from the page. Built into one string (see scripts/build-clay.mjs) that a page loads only when it asks for a scan.
import wasm from 'nearby3d:laz';
import { agrees, relief } from './relief.js';
import { fault, readSurvey } from './survey.js';
import { unpacker } from './unpack.js';

let unpack;
const jobs = new Map();

/**
 * Try the surveys one by one, the best guess first, until one has enough points on the place.
 * @returns { scan, tried, bytes } `scan` is null when no survey has the place, or when the scan speaks against the map
 */
async function read({ place, surveys }, id, signal) {
  let bytes = 0;
  const tried = [],
    get = async (address) => {
      const answer = await fetch(address, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!answer.ok) throw fault('store', `The store of scans answered ${answer.status}.`);
      const file = await answer.arrayBuffer();
      bytes += file.byteLength;
      postMessage({ id, note: { bytes } });
      return file;
    };
  // The unpacker is WebAssembly. Where a page forbids that, no survey is asked at all
  let tool;
  try {
    tool = await (unpack ||= unpacker(wasm));
  } catch (e) {
    unpack = null;
    throw fault('blocked', `The unpacker of laser scans did not start: ${e?.message || e}`);
  }
  // a survey that turns out to have no points here costs up to 0.7 MB, so no more than four are asked
  for (const survey of surveys.slice(0, 4)) {
    const { address, ...from } = survey;
    let points, numbers;
    try {
      ({ points, ...numbers } = await readSurvey(place, address, { get, unpack: tool, signal }));
    } catch (e) {
      signal.throwIfAborted();
      tried.push({ ...from, why: e.code || 'store' });
      continue;
    }
    const scan = relief(points, place),
      check = agrees(place, scan);
    tried.push({ ...from, ...numbers, ...check });
    // A survey with points was read in full. An older one would cost as much again, and it would show the place as it was before
    return { scan: check.ok ? { ...scan, from } : null, tried, bytes };
  }
  return { scan: null, tried, bytes };
}

onmessage = ({ data }) => {
  if (data.drop) return jobs.get(data.drop)?.abort(fault('dropped', 'Nobody waits for this scan any more.'));
  if (!data.scan) return;
  const { id } = data,
    stop = new AbortController(),
    late = setTimeout(() => stop.abort(fault('slow', 'The scan took too long.')), 120000);
  jobs.set(id, stop);
  read(data.scan, id, stop.signal)
    .then(
      (done) => postMessage({ id, done }),
      (e) => postMessage({ id, error: { message: String(e?.message || e), code: e?.code } }),
    )
    .finally(() => {
      clearTimeout(late);
      jobs.delete(id);
    });
};
postMessage({ up: true });
