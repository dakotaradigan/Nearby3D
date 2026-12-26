// Real places as little clay mementos. See docs/clay.md.
import { address, ask } from './client.js';
export { createClayMap, findTowns } from './map.js';
export { findPlaces } from './search.js';
export { SIGNS } from './signs.js';

/** The version of this package. Show it where a person can see it, so a bug report tells which code ran. */
export const VERSION = '0.13.0';

/** Turn what a developer passes in into an order for the maker. */
function order({ place, latitude, longitude, accuracy, heading, building, name, look, paper, base, tiles }) {
  if (!place && latitude === undefined)
    throw new TypeError('Nearby3D needs a place: pass latitude and longitude, or a ready-made place from "nearby3d/places".');
  return { place, latitude, longitude, accuracy, heading, building, name, look, paper, base, tiles: address(tiles) };
}

/** Add the map data that an order still needs. */
const gather = async (order, signal) => (order.place ? order : { ...order, place: await ask({ collect: order }, signal) });

/** Mold in the background. `shape` resolves first, `light` a little later. `prepare` can add to the order when its map data is there. */
function mold(options, signal, prepare = (all) => all) {
  let stands;
  const shape = new Promise((ok) => (stands = ok)),
    light = gather(order(options), signal)
      .then(prepare)
      .then((all) => ask({ mold: all }, signal, stands));
  const made = { options, lit: false, shape: Promise.race([shape, light.then(() => shape)]), light };
  light.then(
    () => (made.lit = true),
    () => {},
  );
  return made;
}

/** What an app gets to see of a molded place. */
const clay = (info, extra) => ({
  name: info.name,
  place: info.place,
  credit: info.credit,
  facts: info.facts,
  look: info.look,
  shops: info.place.shops || [],
  mapped: info.mapped,
  paper: info.paper,
  base: info.base,
  ...extra,
});
async function glb(made) {
  const [shape, light, { clayGlb }] = await Promise.all([made.shape, made.light, import('./glb.js')]);
  return clayGlb({ ...shape, light });
}

/**
 * The buildings around a position, best guess first, so a person can tap the right one.
 * `sure` is false when the position is too rough to tell the first two apart.
 * With `shops: true` each building also has the shops and other places inside it. This takes a second or more in a city center.
 * With `addresses: true` each building also has its house number and street, where the map knows them.
 */
export async function findBuildings({ latitude, longitude, accuracy, heading, limit, shops, addresses, tiles, signal } = {}) {
  return ask({ find: { latitude, longitude, accuracy, heading, limit, shops, addresses, tiles: address(tiles) } }, signal);
}

/** Mold a place without showing it: for a game, a 3D scene of your own, or a server. */
export async function moldClay(options = {}) {
  const made = mold(options, options.signal),
    { info } = await made.shape;
  await made.light;
  return clay(info, { toGLB: () => glb(made) });
}

const style = (node, rules) => Object.assign(node.style, rules);

// Why a place keeps the shape of the map, in words for a person. See `readScan` and `unfit` in scan.js
const UNMEASURED = {
  detailed: 'The map draws this building in detail, so no laser scan was read.',
  saver: 'This browser saves data, so no laser scan was read.',
  'no-survey': 'No public laser scan covers this place.',
  'no-points': 'The public laser scans have too few points here.',
  differs: 'The laser scan does not match the map here, so the shape of the map stays.',
  large: 'This place is too large for a laser scan.',
  unbuilt: 'The clay maker could not build this laser scan, so the shape of the map stays.',
  store: 'The laser scan did not load.',
};
const DAY = 864e5;
/** What the reader of scans did, in a line for a bug report. Nothing when no survey was asked. */
const surveyed = (tried, bytes) =>
  tried.length || bytes
    ? [
        ...tried.map(
          ({ store, name, year, why, ok, cover, height, mapHeight }) =>
            `${store} ${name}${year ? `, ${year}` : ''}: ${ok ? 'read' : why}${cover == null ? '' : `, covers ${Math.round(cover * 100)}% of the outline, ${height} m high${mapHeight ? ` against ${+mapHeight.toFixed(1)} m on the map` : ''}`}.`,
        ),
        `${(bytes / 1e6).toFixed(1)} MB.`,
      ].join(' ')
    : '';

/** Put a clay place in an element. */
export async function createClayPlace({
  container,
  label,
  animate = true,
  zoom = false,
  margin,
  credit = true,
  scan = false,
  onState = () => {},
  signal,
  ...first
} = {}) {
  const host = typeof container === 'string' ? document.querySelector(container) : container;
  if (!host?.ownerDocument || typeof host.appendChild !== 'function')
    throw new TypeError(
      `Nearby3D needs a container${typeof container === 'string' ? `, and nothing on the page matches "${container}"` : ': an element or a CSS selector'}.`,
    );
  order(first); // say what is missing before anything is drawn
  signal?.throwIfAborted();
  const [{ createTable }, { makeMemento }] = await Promise.all([import('./table.js'), import('./stage.js')]);
  signal?.throwIfAborted();

  const doc = host.ownerDocument,
    root = doc.createElement('div'),
    credits = doc.createElement('small');
  root.className = 'nearby3d-clay';
  // fills a container that has a height, and is a square in one that has none
  style(root, { position: 'relative', width: '100%', height: '100%', aspectRatio: '1', overflow: 'hidden' });
  style(credits, {
    position: 'absolute',
    right: '8px',
    bottom: '6px',
    font: '11px/1.3 system-ui, sans-serif',
    color: '#1c1014',
    opacity: '.75',
  });
  root.append(credits);
  host.appendChild(root);

  let canvas,
    table,
    words = label || 'A ball of clay',
    ball = null, // the paper and the clay of a place that is still being molded
    tries = 0,
    again = 0,
    turn = 0,
    job = null,
    current = null,
    made = null,
    seen = null,
    wanted = null, // the options of the place on the table
    watch = null, // the laser scan of the place on the table: { stop, scan }
    real = false, // does the clay on the table have a measured shape?
    broke = '', // why the maker could not build the last scan
    over = false;
  const keep = scan && typeof scan.get === 'function' && typeof scan.set === 'function' ? scan : null,
    reader = scan && typeof scan.read === 'function' ? scan.read : null,
    gone = () => new DOMException('Another place came first.', 'AbortError');
  const say = (status, message, error, more) => onState({ status, message, ...(error && { error }), ...more });
  /** A table on a canvas of its own. */
  function lay() {
    const next = doc.createElement('canvas');
    style(next, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', cursor: 'grab' });
    next.tabIndex = 0;
    next.setAttribute('role', 'img');
    next.setAttribute('aria-label', words);
    root.insertBefore(next, credits);
    try {
      table = createTable(next, {
        animate,
        zoom,
        margin,
        coarse: Math.max(0, tries - 1), // too little memory can be the reason, so a second try takes less
        onSettled() {
          tries = 0;
          say('ready', `${current.name || 'The place'} is ready.`);
        },
        onLost: rescue,
      });
    } catch (e) {
      next.remove();
      throw e;
    }
    const focus = canvas && doc.activeElement === canvas;
    canvas?.remove();
    canvas = next;
    if (focus) next.focus({ preventScroll: true });
  }
  const stopped = (cause) => Object.assign(new Error('The browser stopped the 3D graphics. Load the page again.', { cause }), { code: 'webgl' });
  /**
   * A browser can take the 3D graphics away, most of all on a phone while another app or another part of the page is in front.
   * The old canvas then keeps its last picture, or none, whatever is put on the table. So go on with a new one.
   * @returns can the table draw again?
   */
  function rescue(cause) {
    if (over) return false;
    clearTimeout(again);
    const old = table;
    if (tries++ < 4)
      try {
        lay();
        try {
          old.dispose();
        } catch {} // it has lost everything already
        if (ball) table.scoop(ball);
        else if (seen) {
          table.show(seen);
          warm(seen, made);
        }
        return true;
      } catch (e) {
        cause = e;
      }
    canvas.style.visibility = 'hidden'; // never the old place under the name of a new one
    if (tries < 4) again = setTimeout(() => requestAnimationFrame(() => table.lost && rescue(cause)), tries * 600); // a page in the background gets no frames, and no new canvas
    else {
      const e = stopped(cause);
      say('error', e.message, e);
    }
    return false;
  }
  try {
    lay();
  } catch (e) {
    root.remove();
    throw Object.assign(new Error('This browser did not start 3D graphics.', { cause: e }), { code: 'webgl' });
  }

  function dispose() {
    if (over) return;
    over = true;
    clearTimeout(again);
    job?.abort(new DOMException('The clay place was removed.', 'AbortError'));
    watch?.stop.abort(new DOMException('The clay place was removed.', 'AbortError'));
    signal?.removeEventListener('abort', dispose);
    table.dispose();
    root.remove();
  }
  signal?.addEventListener('abort', dispose, { once: true });

  /** Let the soft light sink in when it arrives, unless another place has taken over. */
  const warm = (memento, making) => {
    made = making;
    making.light.then((light) => made === making && !over && table.warm(memento, light)).catch(() => {});
  };

  /** A place that was measured on this device before gets its real shape at once. `held` learns why a place was not measured the last time. */
  const recall = (held) => async (all) => {
    if (!keep || all.place.scan) return all;
    try {
      const { unfit, SCAN_VERSION } = await import('./scan.js');
      if (unfit(all.place)) return all;
      const kept = await keep.get(all.place.id);
      if (kept?.version !== SCAN_VERSION) return all;
      if (kept.scan?.parts?.length) return { ...all, place: { ...all.place, scan: kept.scan } };
      if (kept.none && Date.now() - kept.at < 30 * DAY) held.none = kept.none; // new surveys come a few times a year
    } catch {
      // a store that does not answer is an empty store
    }
    return all;
  };
  /**
   * Read the real shape of the place on the table, away from the page. When it is there, the building is worked again.
   * A person can change the look meanwhile: the scan belongs to the place, not to one look of it.
   */
  async function measure(place, held) {
    const stop = new AbortController(),
      mine = (watch = { stop, scan: place.scan || null, detail: '' }),
      on = () => mine === watch && !over,
      leave = (reason = 'store', detail = '') => on() && say('not-measured', UNMEASURED[reason] || UNMEASURED.store, null, { reason, detail });
    if (place.scan) return; // the app kept it with the place, or it was measured on an earlier visit
    try {
      const { readScan, unfit, SCAN_VERSION } = await import('./scan.js'),
        fit = unfit(place),
        // what a new try would only find again is kept, so a building is read once
        put = async (value) => {
          try {
            await keep?.set(place.id, { version: SCAN_VERSION, at: Date.now(), ...value });
          } catch {
            // no room, or private browsing: the next visit reads it again
          }
        };
      if (fit === 'ready-made' || !on()) return;
      if (held.none === 'unbuilt') await put({ none: 'unbuilt' }); // the kept shape is one that the maker cannot build
      if (fit || held.none) return leave(fit || held.none, held.detail);
      if (typeof navigator !== 'undefined' && navigator.connection?.saveData) return leave('saver');
      say('measuring', 'Looking for a laser scan of this building.', null, { bytes: 0 });
      const { scan: found, why, tried = [], bytes = 0 } = await (reader || readScan)(place, {
          signal: stop.signal,
          onProgress: ({ bytes }) => on() && say('measuring', `Reading a laser scan of this building${bytes < 5e4 ? '' : `: ${(bytes / 1e6).toFixed(1)} MB`}.`, null, { bytes }),
        }),
        detail = surveyed(tried, bytes);
      if (found || /^(no-survey|no-points|differs|large)$/.test(why)) await put(found ? { scan: found } : { none: why });
      if (!found) return leave(why, detail);
      if (!on()) return;
      mine.scan = found;
      mine.detail = detail;
      await show({ ...wanted, place: { ...current.place, scan: found } }, true);
      if (real || !on()) return;
      mine.scan = null;
      await put({ none: 'unbuilt' });
      leave('unbuilt', `${detail} ${broke}`);
    } catch (e) {
      if (e.name !== 'AbortError') leave(e.code, String(e.message || e));
    }
  }

  /** @param again the place on the table with its measured shape */
  async function show(options, again = false) {
    if (over) throw new Error('This clay place was removed.');
    order(options);
    job?.abort(gone());
    if (table.lost) tries = 0; // the table asks for a new canvas in its next frame
    const same = again || (!!current && options.place === current.place && table.shown === seen),
      mine = ++turn,
      stop = (job = new AbortController()),
      held = {};
    if (!same) {
      watch?.stop.abort(gone());
      watch = null;
    } else if (watch?.scan && !options.place.scan) options = { ...options, place: { ...options.place, scan: watch.scan } }; // its measured shape stays, whatever look comes
    const making = mold(options, stop.signal, scan && !same ? recall(held) : undefined);
    say('molding', options.place ? 'Molding the clay.' : 'Reading the map and molding the clay.');
    ball = same ? null : { paper: options.paper || options.place?.paper, base: options.base || options.place?.base };
    if (ball) table.scoop(ball);
    let shape;
    try {
      shape = await making.shape;
    } catch (e) {
      if (mine === turn && !over && e.name !== 'AbortError') {
        ball = null;
        if (seen && !same) {
          table.show(seen); // put the last place back. If its soft light was cut off, work on that again
          if (!made.lit) warm(seen, mold(made.options, (job = new AbortController()).signal));
        }
        if (!again) say('error', e.message, e); // without its measured shape, the place on the table is still right
      }
      throw e;
    }
    if (mine !== turn || over) throw gone();
    if (table.lost && tries > 3) throw stopped();
    const memento = makeMemento(shape.info, shape.mesh),
      was = same && real;
    ball = null;
    current = clay(shape.info);
    wanted = options;
    real = !!current.facts.measured?.length;
    broke = shape.info.unbuilt || '';
    if (broke) Object.assign(held, { none: 'unbuilt', detail: broke });
    say('sculpting', `Sculpting ${current.name || 'the place'}.`);
    table.show(memento, same);
    seen = memento;
    warm(memento, making);
    if (real && !was) {
      const { store = '', name = '', year } = current.place.scan.from || {};
      say('measured', 'A laser from an airplane measured this shape.', null, { detail: watch?.detail || `${store} ${name}${year ? `, ${year}` : ''}.`.trim() });
    }
    if (scan && !same) measure(current.place, held);
    words = options.label || label || `A clay model of ${current.name || 'a building'} that you can spin`;
    canvas.setAttribute('aria-label', words);
    credits.replaceChildren(
      ...(credit
        ? current.credit.flatMap(({ text, url }, i) => {
            const a = Object.assign(doc.createElement('a'), { textContent: text, href: url, target: '_blank', rel: 'noopener' });
            style(a, { color: 'inherit' });
            return i ? [', ', a] : [a];
          })
        : []),
    );
    return current;
  }

  const view = {
    element: root,
    /** The place on the table: its name, credit, and what is real and what is guessed. */
    get current() {
      return current;
    },
    /** Swap in another place. Takes the same place options as createClayPlace. */
    show: (options) => show(options),
    /** Turn the model, in radians. */
    turn: (yaw, pitch = 0) => table.turn(yaw, pitch),
    /** Keep this much room free, in pixels, for words and buttons that lie over the clay. */
    setMargin(next) {
      margin = { ...margin, ...next };
      table.setMargin(margin);
    },
    /** A picture to share, as a Blob. */
    async toImage(options) {
      await made?.light;
      if (table.lost) {
        tries = 0;
        if (!rescue()) throw stopped();
      }
      return table.image(options);
    },
    /** The model as GLB bytes, for a game engine or another app. */
    toGLB: () => (made ? glb(made) : Promise.reject(new Error('There is no clay yet.'))),
    dispose,
  };
  try {
    await show(first);
  } catch (e) {
    dispose();
    throw e;
  }
  return view;
}
