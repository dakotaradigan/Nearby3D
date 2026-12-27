// Talks to the maker. In a browser it runs in workers, which stop when they have had nothing to do for a while.
// One molds and one reads the map, so the map still answers while the clay is being worked. A third one reads laser scans, for a page that asks for them.
const desks = {};

function open(code, desk) {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })),
    worker = new Worker(url, { name: desk }),
    jobs = new Map();
  let ids = 0,
    running = false,
    idle;
  const close = () => {
    worker.terminate();
    URL.revokeObjectURL(url);
    if (running) desks[desk] = null; // a worker that never started stays marked, so nobody tries it again
  };
  const rest = () => {
    clearTimeout(idle);
    if (!jobs.size) idle = setTimeout(close, desk === 'map' ? 120000 : 30000); // the map has read its tables of contents, and the others hold more memory
  };
  return {
    up: new Promise((ok, no) => {
      worker.onmessage = ({ data }) => {
        if (data.up) return ok((running = true));
        const job = jobs.get(data.id);
        if (!job) return;
        if (data.shape) return job.onShape(data.shape);
        if (data.note) return job.onNote(data.note);
        jobs.delete(data.id);
        rest();
        if (data.error) job.no(Object.assign(new Error(data.error.message), { code: data.error.code }));
        else job.ok(data.done);
      };
      worker.onerror = (e) => {
        e.preventDefault?.();
        no(new Error('blocked'));
        for (const job of jobs.values()) job.no(Object.assign(new Error('The clay maker stopped.'), { code: 'maker' }));
        jobs.clear();
        close();
      };
    }),
    ask(request, signal, onShape = () => {}, onNote = () => {}) {
      const id = ++ids;
      clearTimeout(idle);
      return new Promise((ok, no) => {
        jobs.set(id, { ok, no, onShape, onNote });
        worker.postMessage({ id, ...request });
        signal?.addEventListener(
          'abort',
          () => {
            if (!jobs.delete(id)) return;
            worker.postMessage({ drop: id });
            rest();
            no(signal.reason);
          },
          { once: true },
        );
      });
    },
  };
}

/** Without a worker (in Node, or on a page whose security policy forbids `blob:` workers) the maker runs right here. */
const here = {
  async ask(request, signal, onShape = () => {}) {
    const maker = await import('./built/maker.js'),
      [job] = Object.keys(request);
    signal?.throwIfAborted();
    const result = await maker[job](request[job], (shape) => signal?.aborted || onShape(shape));
    signal?.throwIfAborted();
    return job === 'mold' ? result.light : result;
  },
};

/** The reader of laser scans unpacks millions of points. It runs in a worker or not at all: a page must never stand still for it. */
const nowhere = {
  ask: async () => {
    throw Object.assign(new Error('Laser scans need a browser that can start a worker on this page.'), { code: 'no-worker' });
  },
};

async function maker(desk) {
  const other = desk === 'scan' ? nowhere : here;
  if (typeof Worker !== 'function' || typeof document === 'undefined') return other;
  desks[desk] ||= (desk === 'scan' ? import('./built/scan.js') : import('./built/worker.js')).then(({ default: code }) => {
    try {
      const it = open(code, desk);
      return it.up.then(
        () => it,
        () => other,
      );
    } catch {
      return other;
    }
  });
  return desks[desk];
}

/** Start the worker that molds, so that it is ready when the first order comes. */
export const wake = () => void maker('clay');

/** The maker runs in a worker that has no address of its own, so a path must become a full address first. */
export const address = (tiles) => tiles && (typeof document === 'undefined' ? String(tiles) : new URL(tiles, document.baseURI).href);

/**
 * @param request { mold }, { find }, { collect }, { locate }, { nearby }, { ready }, { signs }, { street } or { scan }.
 * @returns a promise of the result. For a mold it is the soft light, and `onShape` gets the clay before that. A scan tells `onNote` how far it is.
 */
export async function ask(request, signal, onShape, onNote) {
  signal?.throwIfAborted();
  const m = await maker(request.mold ? 'clay' : request.scan ? 'scan' : 'map');
  signal?.throwIfAborted();
  return m.ask(request, signal, onShape, onNote);
}
