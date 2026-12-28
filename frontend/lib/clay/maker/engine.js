// The maker's front door: a position or a place goes in, clay comes out. The same code runs in a browser worker, on the page, and in Node.
import letters from 'nearby3d:letters';
import { addresses, locate as locateIn, nearby as nearbyIn } from './addresses.js';
import { BRIDGE, bridges, gatherBridge } from './bridges.js';
import { build } from './build.js';
import { backdrop, clean, fromMap, merge } from './look.js';
import { allRoof, arena } from './forms.js';
import { jobsOf, join, shapeJob } from './pack.js';
import { shade } from './light.js';
import { closest, gather, inPoly, mapTags } from './place.js';
import { gatherSight, sights as landmarks, under } from './sights.js';
import { boards as boardsOf, inside, known, signs as signsOf, written } from './shops.js';
import { draw } from './street.js';
import { around, newest, overture } from './tiles.js';

const MAP_CREDIT = [
  { text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
  { text: 'Overture Maps', url: 'https://docs.overturemaps.org/attribution/' },
];
// who flew the laser surveys (see ../scan.js)
const SCAN_CREDIT = {
  USGS: { text: 'USGS 3D Elevation Program', url: 'https://www.usgs.gov/3d-elevation-program' },
  NOAA: { text: 'NOAA Digital Coast', url: 'https://coast.noaa.gov/digitalcoast/' },
};
export const fault = (code, message) => Object.assign(new Error(message), { code });

// the letters on the base, in the form that build.js reads
const drawn = new Map(),
  strokes = (letter, path) => {
    if (!drawn.has(letter))
      drawn.set(
        letter,
        [...path.matchAll(/([MLQCZ])([^MLQCZ]*)/g)].map(([, type, at]) => {
          const n = at.split(' ').map(Number),
            [x, y] = n.slice(-2);
          return n.length > 2 ? { type, x1: n[0], y1: n[1], x2: n[2], y2: n[3], x, y } : { type, x, y };
        }),
      );
    return drawn.get(letter);
  };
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
          get commands() {
            return strokes(letter, path);
          },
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
    marks = landmarks(lat, lon, where.name, where.building),
    crossing = bridges(map, lat, lon).catch(() => []),
    { list: homes, sure } = await closest(map, lat, lon, { accuracy, heading });
  // to rule out a bridge takes a large piece of the map. Next to an ordinary building, a quick answer does not wait for it
  if (where.quick && !marks.length && homes[0]?.distance < 25 && homes[0].props.class !== 'bridge_structure' && !BRIDGE.test(where.name || '')) return { map, lat, lon, list: homes, homes, sure };
  const sights = [...marks, ...(await crossing)],
    // the steel towers of a bridge are a part of it, and so is the outline that the map draws for a landmark
    own = (b) =>
      sights.some((s) =>
        s.sight === 'bridge' ? (b.props.class === 'bridge_structure' || /\b(tower|pylons?|pier|anchorage)\b/i.test(b.name || '')) && s.polys.some((p) => inPoly(p, ...b.middle)) : under(s, b.polys),
      ),
    list = sights.length ? [...homes.filter((b) => b.distance < 250 && !own(b)), ...sights].sort((a, b) => a.score - b.score) : homes;
  return { map, lat, lon, list, homes: list.filter((b) => !b.sight), sure: sights.length ? sure && list[0] === homes[0] : sure };
};

/** The signs on a building from the map, and what people call it. `picked` is the name that a person came for. */
function named(b, shops = [], picked) {
  const tags = mapTags(b.props),
    list = boardsOf({ use: tags.building, name: b.name, size: b.size, height: parseFloat(tags.height) }, shops, picked);
  return { boards: list, name: b.name || known(tags.building, shops) || list.find((s) => s.main)?.text || null };
}

/** The buildings around a position, best guess first. With `shops`, also the shops and other places inside each one. With `addresses`, also its house number and street. */
export const find = (where) =>
  onMap(async () => {
    // ask for the list of addresses now, and read it when the buildings are known. It stays in memory
    if (where.addresses) {
      const at = spot(where);
      source(where.tiles)
        .then((map) => around(map, ...at, 130, { addresses: ['address'] }))
        .catch(() => {});
    }
    const { map, lat, lon, list, homes: buildings, sure } = await lookup(where),
      [shops, homes] = await Promise.all([
        where.shops && inside(map, lat, lon, 130, buildings),
        where.addresses && addresses(map, lat, lon, 130, buildings).catch(() => new Map()), // the list of addresses has gaps
      ]);
    return {
      sure,
      buildings: list.slice(0, where.limit || 12).map((b) => ({
        id: b.id,
        name: shops && !b.sight ? named(b, shops.get(b.id)).name : b.name || null,
        ...(b.sight && { sight: b.sight }),
        distance: Math.round(b.distance),
        height: parseFloat(b.props.height) || null,
        area: Math.round(b.size),
        outline: b.polys.map((p) => p.map((r) => r.map(([x, y]) => [+x.toFixed(1), +y.toFixed(1)]))),
        ...(homes && { address: homes.get(b.id)?.text || null }),
        ...(shops && { shops: (shops.get(b.id) || []).map(({ id, name, sign, kind, at }) => ({ id, name, sign, kind, at })) }),
      })),
    };
  });

/** Map data for one building and its surroundings. This is all the maker needs, so an app can keep it and mold the place again without the map. */
export const collect = (where) =>
  onMap(async () => {
    const { map, lat, lon, list, homes: buildings } = await lookup(where),
      hit = where.building ? list.find((b) => b.id === where.building) : list[0];
    if (!hit)
      throw fault(
        'no-building',
        where.building ? 'That building is not near this position.' : 'The map shows no building within 120 metres of this position.',
      );
    if (hit.sight) return { ...(await (hit.sight === 'bridge' ? gatherBridge : gatherSight)(map, lat, lon, hit)), name: where.name || hit.name, shops: [], boards: [], credit: MAP_CREDIT };
    const reach = 15 + Math.max(...hit.polys.flatMap((p) => p[0].map((q) => Math.hypot(...q)))),
      nothing = () => new Map(),
      [place, shops, homes] = await Promise.all([
        // a person outside sees the side that they face. A spot on the map, with accuracy 0, sees nothing: then the street decides
        gather(map, lat, lon, hit, { seenFrom: hit.distance < 1 || where.accuracy === 0 ? null : [0, 0] }),
        inside(map, lat, lon, reach, buildings).catch(nothing),
        addresses(map, lat, lon, reach, buildings).catch(nothing),
      ]),
      mine = shops.get(hit.id) || [],
      { name, boards } = named(hit, mine, where.name),
      address = homes.get(hit.id);
    return {
      ...place,
      name: name || address?.text || place.street || '',
      ...(address && { address: address.text, number: address.number, country: address.country }),
      shops: mine.map(({ name, sign, kind }) => ({ name, sign, kind })),
      boards,
      credit: MAP_CREDIT,
    };
  });

/** Find the map and read its tables of contents, so that the first question gets a quick answer. */
export const ready = ({ tiles } = {}) => onMap(async () => (await source(tiles)).ready?.());

/** Where a house number is on a street, near a position. */
export const locate = (where) =>
  onMap(async () => {
    spot(where);
    return locateIn(await source(where.tiles), where);
  });

/** The addresses near a position that a half-typed one can become. */
export const nearby = (where) =>
  onMap(async () => {
    spot(where);
    return nearbyIn(await source(where.tiles), where);
  });

/** The shops and other places in one tile of the street map, the best known first. */
export const signs = ({ x, y, tiles }) => onMap(async () => signsOf(await source(tiles), x, y));

/** One tile of the street map, ready to draw. */
export const street = ({ x, y, z, tiles }) => onMap(async () => draw(await source(tiles), x, y, z));

/** Words for the base. A long name becomes small letters, so stop at a whole word. */
export function short(words = '') {
  const t = written(words);
  if (t.length <= 28) return t;
  let o = '';
  for (const w of t.split(/ [-–|,(] ?|, /)[0].split(' ')) {
    if ((o + ' ' + w).length > 28) break;
    o += (o && ' ') + w;
  }
  return (o || t.slice(0, 28)).replace(/ (of|de|the|la|and|der|van|du)$/i, '');
}
const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : undefined);

/** More floors repeat the top row of windows, fewer floors drop rows from the top. */
const rows = (front, floors) => Array.from({ length: Math.min(60, Math.max(1, Math.round(floors) || 1)) }, (_, i) => front[Math.min(i, front.length - 1)]);
/**
 * Does a building that the map draws in parts keep them? Colors alone never change a shape.
 * A tower, or a building in many parts, always keeps its shape, because a look describes houses and blocks.
 */
const keepsShape = ({ parts, tags }, look) =>
  parts.length > 7 ||
  Math.max(...[tags, ...parts.map((p) => p.tags)].map((t) => parseFloat(t.height) || 0)) > 45 ||
  Object.entries(look).every(([k, v]) => k === 'door' || k === 'trim' || k === 'sign' || (/^(wall|roof)$/.test(k) && Object.keys(v || {}).every((c) => c === 'color')));

/**
 * Mold one place. `onShape` gets the clay as soon as it stands. The promise resolves a little later with its soft light.
 * @param crew the helpers of a worker, see worker.js. `share(order)` lets them shape some of the clay, and `light` some of the light
 */
export async function mold(order, onShape = () => {}, crew = {}) {
  const place = order.place || (await collect(order));
  if (!Array.isArray(place.target?.[0]?.[0]) || !(place.radius > 0)) throw fault('place', 'This place has no building outline.');
  if (!place.scan) return work({ ...order, place }, onShape, crew);
  // A laser scan is new ground for the maker. A scan that it cannot build must never cost a person their place: then the map gives the shape, as before
  let stands = false;
  try {
    return await work(
      { ...order, place },
      (shape) => {
        stands = true;
        onShape(shape);
      },
      crew,
    );
  } catch (e) {
    if (stands || e.code) throw e;
    const { scan, ...plain } = place,
      told = (made) => ({ ...made, info: { ...made.info, unbuilt: String(e?.message || e) } });
    return told(await work({ ...order, place: plain }, (shape) => onShape(told(shape)), crew));
  }
}
async function work(order, onShape, { share, light }) {
  const helped = share?.(order), // the helpers start with the same draft
    { pieces, info } = draft(order),
    mesh = await join(pieces, helped).catch((e) => {
      if (/WebAssembly/.test(e.message))
        throw fault('blocked', "The page's security policy blocks WebAssembly. Add 'wasm-unsafe-eval' to its script-src.");
      throw e;
    });
  onShape({ mesh, info });
  return { mesh, info, light: await shade(mesh, info.paper, { rays: order.rays, share: light }) };
}
/** What stands where, in which color: the pieces of a place, with clay that nobody has shaped yet, and what an app gets to know about it. The same order gives the same draft. */
export function draft(order) {
  const { place } = order,
    own = order.look && typeof order.look === 'object' ? order.look : null,
    guess = fromMap(place, own?.type),
    // what is not in `look` stays as the map has it
    look = own ? clean({ ...merge(guess, own, (own.floors || own.front) && { front: rows(Array.isArray(own.front) && own.front.length ? own.front : guess.front, own.floors || guess.floors) }), from: 'person' }) : guess,
    // a landmark that the map draws piece by piece needs no guess: the maker builds its parts as they are
    // nor does a shape that no look card can describe: a stadium bowl, or a building that is all roof
    // nor does a shape that a laser measured from the air (see ../scan.js)
    scanned = !place.crafted && place.scan?.parts?.length > 0,
    // and so is a bridge, which is no building at all (see bridges.js)
    unusual = !place.crafted && (!!place.form || arena(place) || allRoof(place.tags)),
    free = scanned || unusual,
    asMapped = !!(place.crafted || place.parts.length > 1 || free) && (!own || free || keepsShape(place, own)),
    // A measured building keeps the look that it has without the scan: its colors, its walls of brick or siding, its kind of windows.
    // So only the shape changes when the scan arrives. A building that the map draws piece by piece has no look card to keep
    style = scanned && !unusual && place.parts.length < 2 ? look : null,
    picked = backdrop(place.form ? { wall: { color: place.form.color || place.form.stone || '#cbb592' } } : look, place.id),
    paper = hex(order.paper) || hex(place.paper) || picked.paper,
    base = hex(order.base) || hex(place.base) || picked.slab,
    // the base of a home shows only the number, like the plate at the door. A picture of it does not tell the street
    plate = look.type === 'house' && place.address && place.name === place.address ? place.number : undefined,
    name = short(order.name ?? plate ?? place.name ?? place.tags.name ?? '');
  const made = build(place, { name, font: bagel(), slab: base, look: asMapped ? null : look, paint: asMapped ? own : null, style });
  return {
    pieces: made.pieces,
    info: {
      name,
      paper,
      base,
      place,
      look,
      mapped: asMapped,
      credit: [...(place.credit || MAP_CREDIT), ...(scanned ? [SCAN_CREDIT[place.scan.from?.store]].filter(Boolean) : [])],
      facts: { fromMap: made.real, guessed: made.guess, byHand: made.hand, published: place.form?.typed || [], measured: made.laser },
    },
  };
}
export { jobsOf, shapeJob };
export { lamp } from './light.js';
