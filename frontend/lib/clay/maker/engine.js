// The maker's front door: a position or a place goes in, clay comes out. The same code runs in a browser worker, on the page, and in Node.
import letters from 'nearby3d:letters';
import { build } from './build.js';
import { backdrop, clean, fromMap, merge } from './look.js';
import { join, shade, soften } from './pack.js';
import { closest, gather } from './place.js';
import { newest, overture } from './tiles.js';

const MAP_CREDIT = [
  { text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
  { text: 'Overture Maps', url: 'https://docs.overturemaps.org/attribution/' },
];
export const fault = (code, message) => Object.assign(new Error(message), { code });

// the letters on the base, in the form that build.js reads
let font;
const bagel = () =>
  (font ||= {
    unitsPerEm: letters.em,
    stringToGlyphs: (words) =>
      [...words].map((letter) => {
        const [advanceWidth, path] = letters.letters[letter] || [0, ''];
        return {
          letter,
          index: letter in letters.letters ? 1 : 0,
          advanceWidth,
          commands: [...path.matchAll(/([MLQCZ])([^MLQCZ]*)/g)].map(([, type, at]) => {
            const n = at.split(' ').map(Number),
              [x, y] = n.slice(-2);
            return n.length > 2 ? { type, x1: n[0], y1: n[1], x2: n[2], y2: n[3], x, y } : { type, x, y };
          }),
        };
      }),
    getKerningValue: (a, b) => letters.kern[a.letter + b.letter] || 0,
  });

// one map source per address, so its tiles stay in memory for the next place
const sources = new Map();
function source(tiles) {
  const key = tiles || '';
  if (!sources.has(key))
    sources.set(
      key,
      (tiles ? Promise.resolve(tiles.replace(/\/$/, '')) : newest()).then(overture).catch((e) => {
        sources.delete(key);
        throw e;
      }),
    );
  return sources.get(key);
}
async function onMap(work) {
  try {
    return await work();
  } catch (e) {
    if (e.code) throw e;
    throw fault('map', `The map did not answer: ${e.message || e}`);
  }
}

const spot = ({ latitude, longitude }) => {
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 85 || !Number.isFinite(longitude) || Math.abs(longitude) > 180)
    throw fault('position', 'Give a latitude and a longitude in degrees, or a ready-made place.');
  return [latitude, longitude];
};
const lookup = async (where) => {
  const [lat, lon] = spot(where),
    { accuracy = 10, heading = null, tiles } = where,
    map = await source(tiles),
    { list, sure } = await closest(map, lat, lon, { accuracy, heading });
  return { map, lat, lon, list, sure };
};

/** The buildings around a position, best guess first. */
export const find = (where) =>
  onMap(async () => {
    const { list, sure } = await lookup(where);
    return {
      sure,
      buildings: list.slice(0, where.limit || 12).map((b) => ({
        id: b.id,
        name: b.name,
        distance: Math.round(b.distance),
        height: parseFloat(b.props.height) || null,
        area: Math.round(b.size),
        outline: b.polys.map((p) => p.map((r) => r.map(([x, y]) => [+x.toFixed(1), +y.toFixed(1)]))),
      })),
    };
  });

/** Map data for one building and its surroundings. This is all the maker needs, so an app can keep it and mold the place again without the map. */
const collect = (where) =>
  onMap(async () => {
    const { map, lat, lon, list } = await lookup(where),
      hit = where.building ? list.find((b) => b.id === where.building) : list[0];
    if (!hit)
      throw fault(
        'no-building',
        where.building ? 'That building is not near this position.' : 'The map shows no building within 120 metres of this position.',
      );
    const place = await gather(map, lat, lon, hit, { seenFrom: hit.distance < 1 ? null : [0, 0] });
    return { ...place, name: hit.name || place.street || '', credit: MAP_CREDIT };
  });

/** Words for the base. A long name becomes small letters, so stop at a whole word. */
export function short(t = '') {
  if (t.length <= 28) return t;
  let o = '';
  for (const w of t.split(/ [-–|,(] ?|, /)[0].split(' ')) {
    if ((o + ' ' + w).length > 28) break;
    o += (o && ' ') + w;
  }
  return (o || t.slice(0, 28)).replace(/ (of|de|the|la|and|der|van|du)$/i, '');
}
const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : undefined);

/**
 * Mold one place. `onShape` gets the clay as soon as it stands. The promise resolves a little later with its soft light.
 * @param light (mesh, paper, rays) -> results for `soften`. A worker hands in its own, which shares the work.
 */
export async function mold(order, onShape = () => {}, light = (mesh, paper, rays) => [shade(mesh, paper, { rays })]) {
  const place = order.place || (await collect(order));
  if (!Array.isArray(place.target?.[0]?.[0]) || !(place.radius > 0)) throw fault('place', 'This place has no building outline.');
  const card = order.look ? clean({ from: 'person', ...order.look }) : null,
    guess = fromMap(place),
    // a landmark that the map draws piece by piece needs no guess: the maker builds its parts as they are
    asMapped = !card && (place.crafted || place.parts.length > 1),
    look = asMapped ? null : merge(guess, card || {}),
    picked = backdrop(look || guess, place.id),
    paper = hex(order.paper) || hex(place.paper) || picked.paper,
    base = hex(order.base) || hex(place.base) || picked.slab,
    name = short(order.name ?? place.name ?? place.tags.name ?? '');
  const made = build(place, { name, font: bagel(), slab: base, look }),
    mesh = await join(made).catch((e) => {
      if (/WebAssembly/.test(e.message))
        throw fault('blocked', "The page's security policy blocks WebAssembly. Add 'wasm-unsafe-eval' to its script-src.");
      throw e;
    }),
    info = {
      name,
      paper,
      base,
      place,
      credit: place.credit || MAP_CREDIT,
      facts: { fromMap: made.real, guessed: made.guess, byHand: made.hand },
    };
  onShape({ mesh, info });
  return { mesh, info, light: soften(mesh, await light(mesh, paper, order.rays || 22)) };
}
export { shade, soften };
