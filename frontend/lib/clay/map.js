// The "Where are you?" map: the whole world in clay colors, down to the outline of each building. See docs/clay.md.
import { address, ask, wake } from './client.js';
import { landmarkIn, LANDMARKS } from './landmarks.js';
import { SIGNS } from './signs.js';

const COLOR = {
  sea: '#5aa7c2',
  shore: '#b98a58',
  ground: '#ecd9b0',
  green: '#a9c069',
  road: '#fff4e2',
  side: '#a8553d',
  top: '#dd7a52',
  near: '#e8a838',
  nearSide: '#9a6a14',
  pick: '#2d6f7c',
  pickSide: '#17434d',
  ink: '#1c1014',
  paper: '#fff4e2',
};
const FONT = '"DM Sans",system-ui,sans-serif';
const EARTH = 40075016.686; // metres around the equator
const SIZE = 4096; // units in a tile
// from how many pixels a metre each set of tiles is drawn
const LEVELS = [
  [11, 0.035],
  [12, 0.09],
  [13, 0.26],
  [14, 0.55],
];
const CLOSE = 0.45; // pixels a metre from which a tap means "I am here"
const SHOPS = 0.9; // and from which the map shows shops and other places
const HOME = 0.4; // the height on the map where most of the land is
const CREDIT = [
  ['© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'],
  ['Overture Maps', 'https://docs.overturemaps.org/attribution/'],
  ['GeoNames', 'https://www.geonames.org/'],
];

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
// a position on Earth <-> a point on the square world map, 0 to 1 each way
const toWorld = ({ latitude, longitude }) => [
  (longitude + 180) / 360,
  (1 - Math.asinh(Math.tan((clamp(latitude, -85, 85) * Math.PI) / 180)) / Math.PI) / 2,
];
const toEarth = (x, y) => ({
  latitude: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
  longitude: ((((x % 1) + 1) % 1) * 360 - 180),
});
// the famous landmarks on the square world map
const FAMOUS = LANDMARKS.map((place) => ({ place, at: toWorld(place) }));
const plain = (text) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** The land as one shape. */
function shapeLand({ GRID, land }) {
  const shape = new Path2D();
  for (const ring of land.split('\n')) {
    const steps = ring.split(' ');
    let lon = 0,
      lat = 0;
    for (let i = 0; i < steps.length; i += 2) {
      const [x, y] = toWorld({ longitude: (lon += +steps[i]) / GRID, latitude: (lat += +steps[i + 1]) / GRID });
      shape[i ? 'lineTo' : 'moveTo'](x, y);
    }
    shape.closePath();
  }
  return shape;
}
const countries = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const readTowns = (list) =>
  list.split('\n').map((line) => {
    const [name, code, latitude, longitude] = line.split('|'),
      [country, state] = code.split('-'),
      spot = { latitude: +latitude, longitude: +longitude };
    return { name, state, country: countries?.of(country) || country, key: plain(name), ...spot, at: toWorld(spot) };
  });
/** The land, and the towns, largest first. Read once, when the first map opens. */
let world;
const readWorld = () =>
  (world ||= import('./world.js').then(({ GRID, land, towns }) => {
    let shape;
    return {
      get shape() {
        return (shape ||= shapeLand({ GRID, land }));
      },
      towns: readTowns(towns),
    };
  }));
/** The smaller towns: a second list, for a search that the first one does not answer. */
let smaller;
const readSmaller = () =>
  (smaller ||= import('./towns.js').then(
    ({ default: towns }) => readTowns(towns),
    () => ((smaller = null), []),
  ));

/** Load what a map needs before a person opens one: the coasts and the towns, and where the newest streets are. */
export async function prepareClayMap({ tiles } = {}) {
  // a map that does not load says so when a person opens it
  await Promise.allSettled([readWorld(), ask({ ready: { tiles: address(tiles) } })]);
}

/** Towns whose name starts with `text`, or has a word that does, largest first. */
export async function findTowns(text, { limit = 6 } = {}) {
  // "Springfield, Illinois", "Traverse City, MI" or "Traverse City MI"
  const [name, ...area] = plain(text)
    .replace(/^([^,]*\S) +([a-z]{2})$/, (all, town, state) => (/^(al|ak|az|ar|ca|co|ct|dc|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy)$/.test(state) ? `${town},${state}` : all))
    .split(',')
    .map((part) => part.trim());
  if (!name) return [];
  const fits = (t) => area.every((a) => !a || plain(t.country).startsWith(a) || t.state?.toLowerCase() === a),
    found = [],
    look = (towns) => {
      const starts = [],
        inside = [];
      for (const t of towns) {
        if (!t.key.includes(name) || !fits(t)) continue;
        if (t.key.startsWith(name)) starts.push(t);
        else if (t.key.includes(` ${name}`) || t.key.includes(`-${name}`)) inside.push(t);
        if (starts.length >= limit) break;
      }
      found.push(...starts, ...inside);
    };
  look((await readWorld()).towns);
  if (found.length < limit && name.length > 2) look(await readSmaller());
  return found
    .slice(0, limit)
    .map(({ name, state, country, latitude, longitude }) => ({ name, state: state || null, country, latitude, longitude }));
}

const letters = (text) => plain(text || '').replace(/[^\p{L}\p{N}]/gu, '');
/** "St. Mark's Cathedral" and "St Marks Cathedral" are the same place, and so is "Lincoln Elementary" for the school. */
const sameName = (a, b) => {
  const [p, q] = [letters(a), letters(b)].sort((x, y) => x.length - y.length);
  return p.length > 3 && q.startsWith(p);
};

const shapeOf = ({ at, ends }, close) => {
  const path = new Path2D();
  let i = 0;
  for (const end of ends) {
    for (let first = i; i < end; i += 2) path[i === first ? 'moveTo' : 'lineTo'](at[i], at[i + 1]);
    if (close) path.closePath();
  }
  return path;
};

let shapes;
/** The sign of a kind of place: its color, and its lines. */
const signOf = (sign) => {
  shapes ||= Object.fromEntries(Object.entries(SIGNS).map(([key, [color, lines]]) => [key, [color, new Path2D(lines)]]));
  return shapes[sign] || shapes.shop;
};

/**
 * A map that a person taps to say where they are. It finds the closest buildings and lets the person pick the right one.
 * It opens on the whole world, or at `latitude` and `longitude`.
 */
export async function createClayMap({
  container,
  latitude,
  longitude,
  across = 700,
  margin,
  label = 'Street map. Arrow keys move it, plus and minus zoom, Enter picks the middle.',
  credit = true,
  tiles,
  onState = () => {},
  signal,
} = {}) {
  const host = typeof container === 'string' ? document.querySelector(container) : container;
  if (!host?.ownerDocument || typeof host.appendChild !== 'function')
    throw new TypeError('Nearby3D needs a container for the map: an element or a CSS selector.');
  signal?.throwIfAborted();
  const { shape: land, towns } = await readWorld();
  signal?.throwIfAborted();

  const doc = host.ownerDocument,
    root = doc.createElement('div'),
    canvas = doc.createElement('canvas'),
    credits = doc.createElement('small'),
    g = canvas.getContext('2d'),
    calm = matchMedia('(prefers-reduced-motion:reduce)'),
    listeners = new AbortController(),
    on = (node, type, run, options) => node.addEventListener(type, run, { signal: listeners.signal, ...options }),
    from = address(tiles);
  root.className = 'nearby3d-map';
  Object.assign(root.style, { position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: COLOR.sea });
  if (!host.clientHeight) root.style.aspectRatio = '1';
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: 'crosshair' });
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', label);
  Object.assign(credits.style, {
    position: 'absolute',
    right: '6px',
    bottom: '6px',
    padding: '2px 8px',
    borderRadius: '10px',
    font: '11px/1.3 system-ui, sans-serif',
    color: COLOR.ink,
    background: 'rgb(255 244 226 / .86)',
  });
  if (credit)
    credits.append(
      ...CREDIT.flatMap(([textContent, href], i) => {
        const link = Object.assign(doc.createElement('a'), { textContent, href, target: '_blank', rel: 'noopener' });
        link.style.color = 'inherit';
        return i ? [', ', link] : [link];
      }),
    );
  root.append(canvas, ...(credit ? [credits] : []));
  host.appendChild(root);

  // ---------- the view: the middle of the free part of the canvas, and pixels for the whole world ----------
  const cache = new Map();
  let w = 0,
    h = 0,
    d = 1,
    free = { top: 0, right: 0, bottom: 0, left: 0, ...margin },
    // the clock tells which side of the world to show first
    [cx, cy] = [0.5 - new Date().getTimezoneOffset() / 1440, HOME],
    k = 0,
    opened = false,
    frame = 0,
    flight = null,
    here = null, // where the person is: { latitude, longitude, accuracy }
    near = [],
    chosen = 0,
    shop = null, // the shop or other place that the person picked, inside the chosen building
    pins = [], // the shops that the map shows now: { shop, x, y }
    stars = [], // and the famous landmarks: { place, x, y }
    turn = 0,
    called = null, // the name of the landmark that a person picked
    over = false;
  const middle = () => [(w + free.left - free.right) / 2, (h + free.top - free.bottom) / 2],
    metres = (y = cy) => EARTH / Math.cosh(Math.PI * (1 - 2 * y)), // the length of the world map at this height
    zoomed = () => k / metres(), // pixels a metre
    least = () => Math.max(260, w - free.left - free.right, (h - free.top - free.bottom) * 1.15),
    kFor = (across, y) => (Math.min(w - free.left - free.right, h - free.top - free.bottom) / across) * metres(y),
    fit = () => {
      k = clamp(k, least(), metres() * 6);
      cx = ((cx % 1) + 1) % 1;
      cy = clamp(cy, 0.08, 0.92);
    },
    at = (px, py) => {
      const [mx, my] = middle();
      return [cx + (px - mx) / k, cy + (py - my) / k];
    };

  function pan(dx, dy) {
    halt();
    cx += dx / k;
    cy += dy / k;
    fit();
    draw();
  }
  /** Zoom around a point, so what is under the fingers stays there. */
  function zoom(by, px, py) {
    halt();
    const [mx, my] = middle(),
      [x, y] = px === undefined ? [mx, my] : [px, py],
      [wx, wy] = at(x, y);
    k *= by;
    fit();
    cx = wx - (x - mx) / k;
    cy = wy - (y - my) / k;
    fit();
    draw();
  }

  /** Stop where we are: `down` when the flight has landed, or else because a hand took over or the next flight starts. */
  const halt = (down = false) => {
    flight?.landed(down);
    flight = null;
  };
  /** Fly there: up, over, and down again (van Wijk and Nuij, "Smooth and efficient zooming and panning"). Resolves on landing, with false when something stopped it. */
  async function fly(x, y, to) {
    opened = true;
    halt();
    const size = Math.min(w, h) || 1,
      [w0, w1] = [size / k, size / to];
    x = cx + ((((x - cx) % 1) + 1.5) % 1) - 0.5; // the short way around the world
    const dx = x - cx,
      dy = y - cy,
      far = Math.hypot(dx, dy),
      R = 1.42,
      b = (sign, a) => (w1 * w1 - w0 * w0 + sign * R ** 4 * far * far) / (2 * a * R * R * far),
      straight = far < 1e-9,
      r0 = straight ? 0 : -Math.asinh(b(1, w0)),
      r1 = straight ? 0 : -Math.asinh(b(-1, w1)),
      length = straight ? Math.abs(Math.log(w1 / w0)) / R : (r1 - r0) / R;
    if (calm.matches || !w || !Number.isFinite(length) || length < 0.01) {
      [cx, cy, k] = [x, y, to];
      fit();
      draw();
      return true;
    }
    const [x0, y0] = [cx, cy];
    let landed;
    const landing = new Promise((ok) => (landed = ok));
    flight = {
      landed,
      start: performance.now(),
      time: clamp(length * 130, 250, 1100),
      goal: [x, y, to],
      at(t) {
        const s = t * length;
        if (straight) return [x, y, size / (w0 * Math.exp(Math.sign(w1 - w0) * R * s))];
        const u = (w0 * (Math.cosh(r0) * Math.tanh(R * s + r0) - Math.sinh(r0))) / (R * R * far);
        return [x0 + u * dx, y0 + u * dy, (size * Math.cosh(R * s + r0)) / (w0 * Math.cosh(r0))];
      },
    };
    draw();
    return landing;
  }
  /** The point and the scale of a flight. */
  function course({ latitude, longitude, across: wide = across }) {
    const [x, y] = toWorld({ latitude, longitude });
    return [x, y, clamp(kFor(wide, y), least(), metres(y) * 6)];
  }
  const go = (to) => fly(...course(to));
  const goHome = () => fly(cx, HOME, least());

  // ---------- tiles ----------
  const visible = (z, [x, y, scale] = [cx, cy, k]) => {
    const n = 2 ** z,
      [mx, my] = middle(),
      list = [];
    for (let i = Math.floor((x - mx / scale) * n); i <= Math.floor((x + (w - mx) / scale) * n); i++)
      for (let j = Math.max(0, Math.floor((y - my / scale) * n)); j <= Math.min(n - 1, Math.floor((y + (h - my) / scale) * n)); j++)
        list.push([i, j]);
    return list;
  };
  const levelFor = (scale, y) => LEVELS.findLast(([, least]) => scale / metres(y) >= least)?.[0];
  function load(z, i, j) {
    const n = 2 ** (z === 'shops' ? 14 : z),
      x = ((i % n) + n) % n,
      key = `${z}/${x}/${j}`,
      old = cache.get(key);
    if (old) {
      cache.delete(key);
      cache.set(key, old); // the last used one goes last
      return old;
    }
    const tile = { ready: false };
    cache.set(key, tile);
    if (cache.size > 48) cache.delete(cache.keys().next().value);
    if (z === 'shops') {
      // a map without shops is still a good map, so a piece that fails stays quiet, and the next move asks again
      ask({ signs: { x, y: j, tiles: from } }, listeners.signal).then(
        (list) => (Object.assign(tile, { ready: true, list }), draw()),
        () => setTimeout(() => cache.delete(key), 4000),
      );
      return tile;
    }
    ask({ street: { x, y: j, z, tiles: from } }, listeners.signal).then(
      (t) => {
        Object.assign(tile, {
          ready: true,
          build: shapeOf(t.build, true),
          water: shapeOf(t.water, true),
          green: shapeOf(t.green, true),
          roads: t.roads.map(([wide, lines]) => [wide, shapeOf(lines)]),
          names: t.names,
          towns: t.towns,
        });
        draw();
      },
      (error) => {
        if (over) return;
        setTimeout(() => cache.delete(key), 1500); // the next move of the map asks again
        onState({ status: 'error', message: 'A piece of the map did not load. Move the map to try again.', error, ...found() });
      },
    );
    return tile;
  }

  // ---------- drawing ----------
  function draw() {
    if (!frame && !over && w) frame = requestAnimationFrame(paint);
  }
  function paint(now) {
    frame = 0;
    if (over || !w) return;
    if (flight) {
      const t = clamp((now - flight.start) / flight.time, 0, 1),
        e = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
      [cx, cy, k] = flight.at(e);
      if (t < 1) draw();
      else {
        [cx, cy, k] = flight.goal;
        halt(true);
        fit();
      }
    }
    const [mx, my] = middle(),
      m = zoomed(),
      left = cx - mx / k,
      top = cy - my / k,
      flat = () => g.setTransform(d, 0, 0, d, 0, 0);
    flat();
    const low = m >= LEVELS[1][1]; // too close for the rough coast, so all is ground until the map tiles are here
    g.fillStyle = low ? COLOR.ground : COLOR.sea;
    g.fillRect(0, 0, w, h);
    // the land, as a slab of clay. The map repeats to the left and the right
    g.lineJoin = g.lineCap = 'round';
    const thick = clamp(1.5 + Math.log2(k / 400), 1.5, 6);
    for (let turnOf = low ? Infinity : Math.floor(left) - 1; turnOf <= Math.floor(left + w / k) + 1; turnOf++)
      for (const [color, down] of [
        [COLOR.shore, thick],
        [COLOR.ground, 0],
      ]) {
        g.setTransform(d * k, 0, 0, d * k, d * (turnOf - left) * k, d * (-top * k + down));
        g.fillStyle = color;
        g.fill(land);
      }

    // streets: the level for this zoom over the coarser ones, so something always shows
    const level = levelFor(k, cy),
      aim = flight && levelFor(flight.goal[2], flight.goal[1]);
    if (aim) for (const [i, j] of visible(aim, flight.goal)) load(aim, i, j);
    let last = null;
    for (const [z] of LEVELS) {
      const list = z === level || (z < level && cache.size) || (z > level && last?.missing) ? visible(z) : [];
      if (list.length > 40) continue;
      const seen = [];
      let missing = false;
      for (const [i, j] of list) {
        const n = 2 ** z,
          key = `${z}/${((i % n) + n) % n}/${j}`,
          tile = z === level && !flight ? load(z, i, j) : cache.get(key);
        if (tile?.ready) seen.push([tile, (i / n - left) * k, (j / n - top) * k, k / n]);
        else missing = true;
      }
      if (seen.length) paintTiles(seen, m, z);
      if (z === level || (seen.length && z < level)) last = { seen, z, missing };
    }
    flat();
    if (here) paintNear((toWorld(here)[0] - left) * k, (toWorld(here)[1] - top) * k, m);
    paintLabels(left, top, m, last);
  }
  function paintTiles(seen, m, z) {
    const each = (run, down = 0) => {
        for (const [tile, x, y, size] of seen) {
          const s = size / SIZE;
          g.setTransform(d * s, 0, 0, d * s, d * x, d * (y + down));
          run(tile, s);
        }
      },
      build = (color, down, edge) => {
        g.fillStyle = g.strokeStyle = color;
        each((t, s) => {
          g.lineWidth = edge / s;
          g.fill(t.build, 'evenodd');
          g.stroke(t.build);
        }, down);
      };
    g.fillStyle = COLOR.ground;
    each((t, s) => g.fillRect(-0.5 / s, -0.5 / s, SIZE + 1 / s, SIZE + 1 / s));
    g.fillStyle = COLOR.green;
    each((t) => g.fill(t.green));
    g.fillStyle = COLOR.sea;
    each((t) => g.fill(t.water));
    g.strokeStyle = COLOR.road;
    each((t, s) => {
      for (const [wide, lines] of t.roads) {
        g.lineWidth = Math.max(wide * m, z < 14 ? 0.6 + wide * 0.12 : 1.2) / s;
        g.stroke(lines);
      }
    });
    // blocks of clay: a dark side below a light top
    const up = Math.min(5, m < 0.3 ? m * 6 : 1.2 + m * 1.6);
    build(COLOR.side, 0, Math.min(1.2, m * 3));
    build(COLOR.top, -up, Math.min(1.2, m * 3));
  }
  function paintNear(X, Y, m) {
    const up = Math.min(5, 1.2 + m * 1.6),
      block = (b, down) => {
        g.beginPath();
        // the map has no outline for a landmark such as a statue: a large star says where it is
        if (b.sight && b.sight !== 'bridge') {
          const [x, y] = middleOf(b);
          star(X + x * m, Y - y * m + down, 24);
          g.fill();
          return g.stroke();
        }
        for (const polygon of b.outline)
          for (const ring of polygon) {
            ring.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](X + x * m, Y - y * m + down));
            g.closePath();
          }
        g.fill('evenodd');
        g.stroke();
      };
    for (let i = near.length - 1; i >= 0; i--)
      // a bridge is long, so it shows from farther away than a house
      if (m > (near[i].sight ? 0.02 : 0.3)) {
        const mine = i === chosen,
          lift = up + (mine ? 5 : 2),
          [x, y] = middleOf(near[i]);
        g.lineWidth = 2.5;
        g.fillStyle = g.strokeStyle = mine ? COLOR.pickSide : COLOR.nearSide;
        block(near[i], 1);
        g.fillStyle = g.strokeStyle = mine ? COLOR.pick : COLOR.near;
        block(near[i], -lift);
        g.font = `700 15px ${FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = mine ? COLOR.paper : COLOR.ink;
        g.fillText(i + 1, X + x * m, Y - y * m - lift);
      }
    const dot = (r, color) => {
      g.beginPath();
      g.arc(X, Y, r, 0, 7);
      g.fillStyle = color;
      g.fill();
    };
    if (here.accuracy) dot(here.accuracy * m, 'rgb(28 16 20 / .12)');
    dot(9, COLOR.paper);
    dot(6, COLOR.ink);
  }
  /** Names, the most important first. A name that would cover another one waits until there is room. */
  function paintLabels(left, top, m, last) {
    pins = [];
    stars = [];
    const taken = (free.avoid || []).map(([l, t, r, b]) => [l, t, r, b]),
      room = (x, y, wide, high) => {
        const box = [x - wide / 2 - 4, y - high / 2 - 3, x + wide / 2 + 4, y + high / 2 + 3];
        if (box[0] < 2 || box[2] > w - 2 || box[1] < free.top || box[3] > h - free.bottom) return false;
        if (taken.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) return false;
        return taken.push(box);
      },
      write = (text, x, y, color = COLOR.ink) => {
        g.lineWidth = 4;
        g.strokeStyle = COLOR.road;
        g.strokeText(text, x, y);
        g.fillStyle = color;
        g.fillText(text, x, y);
      };
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // between the coast and the streets a person looks for a town, so its name goes before a star
    const late = m > 0.0004 && m < LEVELS[0][1];
    if (!late) paintStars(left, top, m, room, write);
    if (m < LEVELS[0][1]) {
      g.font = `700 13px ${FONT}`;
      const many = 90 * (k / least()) ** 1.4; // from far away only the largest ones
      let count = 0;
      for (const t of towns.slice(0, many)) {
        for (let x = (t.at[0] - left - Math.floor(t.at[0] - left)) * k; x < w; x += k) {
          const y = (t.at[1] - top) * k;
          if (y < free.top || y > h - free.bottom || !room(x, y - 13, g.measureText(t.name).width, 30)) continue;
          g.beginPath();
          g.arc(x, y, 4, 0, 7);
          g.fillStyle = COLOR.paper;
          g.fill();
          g.lineWidth = 2;
          g.strokeStyle = COLOR.side;
          g.stroke();
          write(t.name, x, y - 13);
          count++;
        }
        if (count > 45) break;
      }
      if (late) paintStars(left, top, m, room, write);
      return;
    }
    if (!last) return;
    if (last.z < 14) {
      const all = last.seen.flatMap(([tile, x, y, size]) => tile.towns.map(([name, tx, ty, fame, town]) => [name, x + (tx * size) / SIZE, y + (ty * size) / SIZE, fame + (town ? 100 : 0)]));
      let count = 0;
      for (const [name, x, y, fame] of all.sort((a, b) => b[3] - a[3])) {
        const size = fame > 100 && last.z < 13 ? 15 : 13;
        g.font = `700 ${size}px ${FONT}`;
        if (name.length > 28 || !room(x, y, g.measureText(name).width + 14, size + 12)) continue;
        write(name, x, y);
        if (++count > 24) break;
      }
    }
    if (last.z < 13) return;
    if (m >= SHOPS) paintPins(left, top, m, room, write);
    // street names, along the longest straight piece
    g.font = `700 13px ${FONT}`;
    const times = new Map(),
      placed = [];
    for (const [tile, x, y, size] of last.seen)
      for (const [name, line] of tile.names) {
        if ((times.get(name) || 0) > 2) continue;
        const s = size / SIZE;
        let best = 0,
          i = 2;
        for (let j = 2; j < line.length; j += 2) {
          const l = Math.hypot(line[j] - line[j - 2], line[j + 1] - line[j - 1]);
          if (l > best) [best, i] = [l, j];
        }
        const px = x + ((line[i] + line[i - 2]) / 2) * s,
          py = y + ((line[i + 1] + line[i - 1]) / 2) * s;
        if (best * s < 34 || px < 40 || px > w - 40 || py < free.top || py > h - free.bottom) continue;
        if (placed.some((q) => Math.hypot(q[0] - px, q[1] - py) < (q[2] === name ? 260 : 74))) continue;
        const half = g.measureText(name).width / 2,
          [ux, uy] = [(line[i] - line[i - 2]) / best, (line[i + 1] - line[i - 1]) / best];
        if ([-half, -half / 2, 0, half / 2, half].some((t) => taken.some((b) => px + ux * t > b[0] - 8 && px + ux * t < b[2] + 8 && py + uy * t > b[1] - 8 && py + uy * t < b[3] + 8))) continue;
        placed.push([px, py, name]);
        times.set(name, (times.get(name) || 0) + 1);
        let a = Math.atan2(line[i + 1] - line[i - 1], line[i] - line[i - 2]);
        if (a > Math.PI / 2) a -= Math.PI;
        if (a <= -Math.PI / 2) a += Math.PI;
        g.save();
        g.translate(px, py);
        g.rotate(a);
        write(name, 0, 0);
        g.restore();
      }
  }

  function star(x, y, size) {
    for (let i = 0; i < 10; i++) {
      const [r, a] = [i % 2 ? 0.46 * size : size, (i * Math.PI) / 5];
      g.lineTo(x + r * Math.sin(a), y - r * Math.cos(a));
    }
    g.closePath();
  }
  /** Famous landmarks, as stars. Their names come when the map is close enough to tell them apart. */
  function paintStars(left, top, m, room, write) {
    const mine = here && toWorld(here);
    g.font = `700 13px ${FONT}`;
    for (const { place, at: spot } of FAMOUS) {
      // where a person stands, the numbers of the buildings say enough
      if (mine && Math.hypot(spot[0] - mine[0], spot[1] - mine[1]) * metres(mine[1]) < 700) continue;
      const y = (spot[1] - top) * k;
      // on a wide screen the world comes round again
      for (let x = (spot[0] - left - Math.floor(spot[0] - left)) * k; x < w; x += k) {
        if (!room(x, y, 16, 16)) continue;
        g.beginPath();
        star(x, y, 10);
        g.lineJoin = 'round';
        g.lineWidth = 4.5;
        g.strokeStyle = COLOR.paper;
        g.stroke();
        g.lineWidth = 1.5;
        g.strokeStyle = COLOR.nearSide;
        g.stroke();
        g.fillStyle = COLOR.near;
        g.fill();
        stars.push({ place, x, y });
        if (m < 0.0004) continue;
        const wide = g.measureText(place.name).width,
          label = [[x, y + 23], [x, y - 23], [x + wide / 2 + 18, y], [x - wide / 2 - 18, y]].find(([tx, ty]) => room(tx, ty, wide, 13));
        if (label) write(place.name, ...label);
      }
    }
  }

  /** Shops and other places: a round sign, and the name if there is room. The picked one first, then those in the chosen building, then the best known. */
  function paintPins(left, top, m, room, write) {
    const all = [],
      seen = new Set(),
      add = (shop, x, y) => {
        if (seen.has(shop.id) || x < 14 || x > w - 14 || y < free.top + 14 || y > h - free.bottom - 14) return;
        seen.add(shop.id);
        all.push({ shop, x, y });
      };
    if (here) {
      const [X, Y] = toWorld(here),
        inside = near[chosen]?.shops || [];
      for (const p of shop ? [shop, ...inside] : inside) if (p.at) add(p, (X - left) * k + p.at[0] * m, (Y - top) * k - p.at[1] * m);
      // the numbers of the buildings stay free
      if (near.length > 1) for (const b of near) room((X - left) * k + middleOf(b)[0] * m, (Y - top) * k - middleOf(b)[1] * m - 5, 12, 12);
    }
    for (const [i, j] of flight ? [] : visible(14)) {
      const tile = load('shops', i, j),
        s = k / 2 ** 14;
      for (const [id, name, sign, kind, x, y] of tile.list || [])
        add({ id, name, sign, kind }, (i / 2 ** 14 - left) * k + (x * s) / SIZE, (j / 2 ** 14 - top) * k + (y * s) / SIZE);
    }
    g.font = `700 12px ${FONT}`;
    for (const pin of all) {
      if (pins.length > 60) break;
      const { x, y } = pin,
        mine = pin.shop.id === shop?.id,
        r = mine ? 14 : 11;
      if (!room(x, y, r * 2, r * 2) && !mine) continue;
      const [color, lines] = signOf(pin.shop.sign);
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fillStyle = color;
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = COLOR.paper;
      g.stroke();
      const s = (r * 1.18) / 24;
      g.save();
      g.translate(x - 12 * s, y - 12 * s);
      g.scale(s, s);
      g.lineWidth = 2.6;
      g.stroke(lines);
      g.restore();
      const text = pin.shop.name.length > 24 ? `${pin.shop.name.slice(0, 22).trim()}…` : pin.shop.name;
      const wide = g.measureText(text).width,
        side = r + 9 + wide / 2,
        spots = [[x, y + r + 12], [x, y - r - 12], [x + side, y], [x - side, y]];
      const spot = spots.find(([tx, ty]) => room(tx, ty, wide, 10));
      if (spot) write(text, ...spot);
      pins.push(pin);
    }
  }

  // ---------- where the person stands ----------
  const middleOf = ({ outline }) => {
      const ring = outline[0][0];
      return [0, 1].map((a) => (Math.min(...ring.map((p) => p[a])) + Math.max(...ring.map((p) => p[a]))) / 2);
    },
    found = () => ({ position: here, buildings: near, chosen: near[chosen] || null, shop });
  /**
   * Find the buildings closest to a position, and show them. With the `name` of a place, the building with that name comes first.
   * `tapped` is the shop on the map that the person tapped.
   */
  async function stand({ latitude, longitude, accuracy = 0, heading, name, kind }, tapped = null) {
    const mine = ++turn,
      where = { latitude, longitude, accuracy: accuracy || 5, heading, name, tiles: from },
      famous = kind === 'landmark' && name;
    here = { latitude, longitude, accuracy };
    near = [];
    chosen = 0;
    shop = tapped && { ...tapped, at: [0, 0] };
    onState({ status: 'looking', message: 'Looking for what is closest.', ...found() });
    const flown = go({ latitude, longitude, across: 220 });
    let result,
      down = false;
    flown.then(() => (down = true));
    wake(); // the person may want this building in clay
    try {
      result = await ask({ find: { ...where, addresses: true, quick: !famous } }, listeners.signal);
    } catch (error) {
      if (mine === turn && !over) onState({ status: 'error', message: 'The map did not answer. Try again.', error, ...found() });
      return null;
    }
    if (mine !== turn || over) return null;
    // a person who picks a landmark knows it by the name on the map, also where the map data has it in another language
    const first = famous && landmarkIn(result.buildings);
    called = first && famous;
    near = likely(first ? [{ ...first, name: famous }, ...result.buildings.filter((b) => b !== first)] : famous ? [] : result.buildings);
    if (near.length) {
      const message = accuracy > 25 ? 'Your phone is not sure where you are. Check that it is the right one.' : 'Tap another one if this one is wrong.',
        closer = course({ latitude, longitude, across: around(near) });
      // no wait for the map: it lands behind the answer, and then it comes closer
      if (down) fly(...closer);
      else flown.then((landed) => landed && mine === turn && !over && fly(...closer));
      onState({ status: 'found', message, ...found() });
      lookInside(where, mine, message, famous ? null : name);
    } else {
      onState({
        status: 'empty',
        message: famous ? `The map did not show ${famous} this time. Try again, or tap a place near it.` : 'There is no building or bridge within 120 meters. Tap closer to one.',
        ...found(),
      });
    }
    return { sure: result.sure, buildings: near };
  }
  /** Which shops and other places are in these buildings, and is there a bridge? This takes longer, because a city center has thousands. */
  async function lookInside(where, mine, message, name) {
    const list = await ask({ find: { ...where, shops: true } }, listeners.signal).then(
      ({ buildings }) => buildings,
      () => [],
    );
    if (mine !== turn || over) return;
    const know = (b) => {
        const { name = b.name, shops = null } = list.find(({ id }) => id === b.id) || {};
        return { ...b, name: called && b === near[0] ? called : name, shops };
      },
      touched = chosen > 0 || shop,
      named = name && !touched && list.map((b) => [b, sameName(b.name, name) ? null : b.shops.find((s) => sameName(s.name, name))]).find(([b, s]) => s || sameName(b.name, name));
    // a bridge takes its place among the buildings, unless the person already picked one
    if (!touched && list.some((b) => b.sight && !near.some(({ id }) => id === b.id))) {
      near = likely(list).map((b) => near.find(({ id }) => id === b.id) || { address: null, ...b });
      if (!named) go({ ...where, across: around(near) });
    }
    near = near.map(know);
    if (named) {
      // the point of a school is often in the middle of its field, so go by the name
      const [building, inIt] = named,
        old = near.find(({ id }) => id === building.id);
      near = [old || { address: null, ...building }, ...near.filter((b) => b !== old)].slice(0, 3);
      shop = inIt || null;
      go({ ...where, across: around(near) });
    }
    draw();
    onState({ status: 'found', message, ...found() });
  }
  /** How much of the map to show: close enough to see all three buildings, and far enough to see the street. A bridge is seen from farther away. */
  function around(list) {
    const reach = Math.max(18, ...list.filter((b) => !b.sight).map((b) => b.distance + Math.sqrt(b.area))),
      long = list[0].sight ? Math.max(...list[0].outline.flatMap(([ring]) => ring.map((p) => Math.hypot(...p)))) : 0;
    return Math.max(clamp(reach * 2.8, 100, 260), Math.min(long * 3.4, 9000));
  }
  /** The closest three. Sheds only if there is nothing else, and one full-size building even if a few huts are closer. */
  function likely(list) {
    const real = list.filter((b) => b.area > 20),
      three = (real.length ? real : list).slice(0, 3);
    if (three.length === 3 && three.every((b) => b.area < 150)) three[2] = real.find((b) => b.area >= 150) || three[2];
    return three;
  }
  /** Pick another building. `shopId` is the id of a shop in it. */
  function choose(id, shopId) {
    const i = near.findIndex((b) => b.id === id);
    if (i < 0) return;
    chosen = i;
    shop = near[i].shops?.find((s) => s.id === shopId) || null;
    draw();
    onState({ status: 'found', message: 'Tap another one if this one is wrong.', ...found() });
  }
  function clear() {
    turn++;
    here = shop = null;
    chosen = 0;
    near = [];
    draw();
  }

  /** Far out, a tap comes closer. Near the ground, it says "I am here". */
  function tap(px, py) {
    const m = zoomed(),
      [x, y] = at(px, py),
      famous = stars.findLast((s) => Math.hypot(s.x - px, s.y - py) < 17);
    if (famous) return stand(famous.place);
    if (m >= CLOSE) {
      const pin = pins.findLast((p) => Math.hypot(p.x - px, p.y - py) < 20);
      if (pin) {
        const home = near.find((b) => b.shops?.some((s) => s.id === pin.shop.id));
        return home ? choose(home.id, pin.shop.id) : stand(toEarth(...at(pin.x, pin.y)), pin.shop);
      }
      if (here) {
        const [hx, hy] = toWorld(here),
          e = ((x - hx) * k) / m,
          n = ((hy - y) * k) / m,
          hit = near.find((b) => b.outline.some(([ring]) => inside(ring, e, n - 2 / m)));
        if (hit) return choose(hit.id);
      }
      return stand(toEarth(x, y));
    }
    if (m < LEVELS[0][1]) {
      // a town under the finger, else the largest one close by
      const town = towns.find((t) => Math.hypot((((t.at[0] - x) % 1) + 1.5) % 1 - 0.5, t.at[1] - y) * k < 26);
      if (town) return go({ ...town, across: 9000 });
      return fly(x, y, Math.max(least() * 2, k * 6));
    }
    fly(x, y, metres(y) * (m < 0.12 ? 0.3 : 1.1));
  }
  const inside = (ring, x, y) => {
    let is = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
      if (ring[i][1] > y !== ring[j][1] > y && x < ((ring[j][0] - ring[i][0]) * (y - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) is = !is;
    return is;
  };

  // ---------- hands ----------
  const down = new Map();
  let moved = 0,
    pinch = 0;
  on(canvas, 'pointerdown', (e) => {
    if (e.button) return;
    canvas.setPointerCapture(e.pointerId);
    if (!down.size) moved = 0;
    down.set(e.pointerId, [e.offsetX, e.offsetY]);
    pinch = 0;
    halt();
  });
  on(canvas, 'pointermove', (e) => {
    const was = down.get(e.pointerId);
    if (!was) return;
    down.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (down.size === 2) {
      const [p, q] = [...down.values()],
        apart = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (pinch) zoom(apart / pinch, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      pinch = apart;
      moved = 99;
      return;
    }
    moved += Math.abs(e.offsetX - was[0]) + Math.abs(e.offsetY - was[1]);
    if (moved > 6) pan(was[0] - e.offsetX, was[1] - e.offsetY);
  });
  on(canvas, 'pointerup', (e) => {
    const held = down.delete(e.pointerId);
    pinch = 0;
    if (held && moved <= 6) tap(e.offsetX, e.offsetY);
  });
  on(canvas, 'pointercancel', (e) => down.delete(e.pointerId));
  on(
    canvas,
    'wheel',
    (e) => {
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.offsetX, e.offsetY);
    },
    { passive: false },
  );
  on(canvas, 'keydown', (e) => {
    const step = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60] }[e.key];
    if (step) pan(...step);
    else if (e.key === '+' || e.key === '=') zoom(1.4);
    else if (e.key === '-') zoom(1 / 1.4);
    else if (e.key === 'Enter') tap(...middle());
    else return;
    e.preventDefault();
  });

  function resize() {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    d = Math.min(devicePixelRatio || 1, 2);
    canvas.width = w * d;
    canvas.height = h * d;
    if (!opened) {
      if (latitude === undefined) k = least();
      else {
        [cx, cy] = toWorld({ latitude, longitude });
        k = kFor(across, cy);
      }
    }
    fit();
    frame = 0;
    paint(performance.now()); // now, since a new size clears the canvas
  }
  const sizes = new ResizeObserver(resize);
  sizes.observe(canvas);
  resize();
  doc.fonts?.ready.then(draw);

  function dispose() {
    if (over) return;
    over = true;
    halt();
    cancelAnimationFrame(frame);
    sizes.disconnect();
    listeners.abort(new DOMException('The map was removed.', 'AbortError'));
    signal?.removeEventListener('abort', dispose);
    root.remove();
  }
  signal?.addEventListener('abort', dispose, { once: true });

  return {
    element: root,
    /** The middle of the map, and how many metres of ground its shorter side shows. */
    get view() {
      return { ...toEarth(cx, cy), across: Math.min(w - free.left - free.right, h - free.top - free.bottom) / zoomed() };
    },
    stand,
    choose,
    clear,
    /** Fly to a position. `across` is how many metres of ground the shorter side of the map shows. */
    go,
    /** Fly back out to the whole world. */
    goHome,
    zoom: (by) => zoom(by),
    /** Keep this much room free, in pixels, for words and buttons that lie over the map. */
    setMargin(next) {
      free = { ...free, ...next };
      if (!opened && latitude === undefined && w) k = least();
      if (w) fit();
      draw();
    },
    dispose,
  };
}
