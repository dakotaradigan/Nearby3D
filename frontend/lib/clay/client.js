// Talks to the maker. In a browser it runs in workers, which stop when they have had nothing to do for a while.
// One molds and one reads the map, so the map still answers while the clay is being worked.
const desks = {};

function open(code, desk) {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })),
    worker = new Worker(url),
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
    if (!jobs.size) idle = setTimeout(close, 30000);
  };
  return {
    up: new Promise((ok, no) => {
      worker.onmessage = ({ data }) => {
        if (data.up) return ok((running = true));
        const job = jobs.get(data.id);
        if (!job) return;
        if (data.shape) return job.onShape(data.shape);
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
    ask(request, signal, onShape = () => {}) {
      const id = ++ids;
      clearTimeout(idle);
      return new Promise((ok, no) => {
        jobs.set(id, { ok, no, onShape });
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

async function maker(desk) {
  if (typeof Worker !== 'function' || typeof document === 'undefined') return here;
  desks[desk] ||= import('./built/worker.js').then(({ default: code }) => {
    try {
      const it = open(code, desk);
      return it.up.then(
        () => it,
        () => here,
      );
    } catch {
      return here;
    }
  });
  return desks[desk];
}

/** The maker runs in a worker that has no address of its own, so a path must become a full address first. */
export const address = (tiles) => tiles && (typeof document === 'undefined' ? String(tiles) : new URL(tiles, document.baseURI).href);

/** @param request { mold }, { find }, { collect }, { locate }, { signs } or { street }. @returns a promise of the result. For a mold it is the soft light, and `onShape` gets the clay before that. */
export async function ask(request, signal, onShape) {
  signal?.throwIfAborted();
  const m = await maker(request.mold ? 'clay' : 'map');
  signal?.throwIfAborted();
  return m.ask(request, signal, onShape);
}
