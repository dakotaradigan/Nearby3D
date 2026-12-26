// Real places as little clay mementos. See docs/clay.md.
import { address, ask } from './client.js';
export { createClayMap, findTowns } from './map.js';
export { findPlaces } from './search.js';
export { SIGNS } from './signs.js';

/** The version of this package. Show it where a person can see it, so a bug report tells which code ran. */
export const VERSION = '0.11.0';

/** Turn what a developer passes in into an order for the maker. */
function order({ place, latitude, longitude, accuracy, heading, building, name, look, paper, base, tiles }) {
  if (!place && latitude === undefined)
    throw new TypeError('Nearby3D needs a place: pass latitude and longitude, or a ready-made place from "nearby3d/places".');
  return { place, latitude, longitude, accuracy, heading, building, name, look, paper, base, tiles: address(tiles) };
}

/** Add the map data that an order still needs. */
const gather = async (order, signal) => (order.place ? order : { ...order, place: await ask({ collect: order }, signal) });

/** Mold in the background. `shape` resolves first, `light` a little later. */
function mold(options, signal) {
  let stands;
  const shape = new Promise((ok) => (stands = ok)),
    light = gather(order(options), signal).then((all) => ask({ mold: all }, signal, stands));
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

/** Put a clay place in an element. */
export async function createClayPlace({
  container,
  label,
  animate = true,
  zoom = false,
  margin,
  credit = true,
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
    over = false;
  const say = (status, message, error) => onState({ status, message, ...(error && { error }) });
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

  async function show(options) {
    if (over) throw new Error('This clay place was removed.');
    order(options);
    job?.abort(new DOMException('Another place came first.', 'AbortError'));
    if (table.lost) tries = 0; // the table asks for a new canvas in its next frame
    const same = !!current && options.place === current.place && table.shown === seen,
      mine = ++turn,
      stop = (job = new AbortController()),
      making = mold(options, stop.signal);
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
        say('error', e.message, e);
      }
      throw e;
    }
    if (mine !== turn || over) throw new DOMException('Another place came first.', 'AbortError');
    if (table.lost && tries > 3) throw stopped();
    const memento = makeMemento(shape.info, shape.mesh);
    ball = null;
    current = clay(shape.info);
    say('sculpting', `Sculpting ${current.name || 'the place'}.`);
    table.show(memento, same);
    seen = memento;
    warm(memento, making);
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
    show,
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
