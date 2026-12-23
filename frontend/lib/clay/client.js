// Talks to the maker. In a browser it runs in one shared worker, which stops when it has had nothing to do for a while.
let desk = null;

function open(code) {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })),
    worker = new Worker(url),
    jobs = new Map();
  let ids = 0,
    running = false,
    idle;
  const close = () => {
    worker.terminate();
    URL.revokeObjectURL(url);
    if (running) desk = null; // a worker that never started stays marked, so nobody tries it again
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
  async ask({ find, mold }, signal, onShape = () => {}) {
    const maker = await import('./built/maker.js');
    signal?.throwIfAborted();
    const result = find ? await maker.find(find) : await maker.mold(mold, (shape) => signal?.aborted || onShape(shape));
    signal?.throwIfAborted();
    return mold ? result.light : result;
  },
};

async function maker() {
  if (typeof Worker !== 'function' || typeof document === 'undefined') return here;
  desk ||= import('./built/worker.js').then(({ default: code }) => {
    try {
      const it = open(code);
      return it.up.then(
        () => it,
        () => here,
      );
    } catch {
      return here;
    }
  });
  return desk;
}

/** @returns a promise of the result. For a mold it is the soft light, and `onShape` gets the clay before that. */
export async function ask(request, signal, onShape) {
  signal?.throwIfAborted();
  const m = await maker();
  signal?.throwIfAborted();
  return m.ask(request, signal, onShape);
}
