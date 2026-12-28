// The real shape of a building, measured by a laser from an airplane. Experimental: see docs/clay.md.
// The USA has flown such surveys of nearly all of its land, and two public stores give them away: the US Geological Survey's
// 3D Elevation Program, and NOAA's Digital Coast. This finds the surveys for a position, and has a worker read the points of one building.
// The list of surveys and the reader are loaded only when a place asks for a scan.
// Privacy: the files that the reader asks a store for can cover as little as 50 m, so the store's host can tell which building it is.
import { ask } from './client.js';

const STORES = [
  ['usgs', 'USGS', 'https://usgs-lidar-public.s3.us-west-2.amazonaws.com/'],
  ['noaa', 'NOAA', 'https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/entwine/'],
];
/**
 * Where the stores have surveys at all, as boxes of west, south, east and north. A place outside them loads nothing.
 * scripts/build-scans.mjs leaves out what lies outside, so widen these when a store grows.
 */
export const REGIONS = [
  [-125.5, 24, -66, 50], // the 48 states
  [-172.5, 53.5, -129.9, 72], // Alaska
  [-179, 18.5, -154, 29], // Hawaii and its far islands
  [-68.5, 17.2, -64, 19], // Puerto Rico and the Virgin Islands
  [144, 12.8, 146.5, 18.6], // Guam and the Northern Marianas
  [-171.5, -15, -167.8, -10.8], // American Samoa
];
export const inRegions = (west, south, east = west, north = south) => REGIONS.some((r) => west >= r[0] && east <= r[2] && south >= r[1] && north <= r[3]);

/** The list as numbers: every outline as a ring of corners on the grid, and the box around them. */
export function unpackSurveys({ GRID, LOOSE, ...lists }) {
  const all = [];
  for (const [key, store, root] of STORES)
    for (const line of (lists[key] || '').split('\n')) {
      const [name, year, outlines] = line.split('|');
      if (!outlines) continue;
      const box = [Infinity, Infinity, -Infinity, -Infinity],
        rings = outlines.split(';').map((text) => {
          const steps = text.split(' '),
            ring = new Int32Array(steps.length);
          for (let i = 0, x = 0, y = 0; i < steps.length; i += 2) {
            ring[i] = x += +steps[i];
            ring[i + 1] = y += +steps[i + 1];
            box[0] = Math.min(box[0], x);
            box[1] = Math.min(box[1], y);
            box[2] = Math.max(box[2], x);
            box[3] = Math.max(box[3], y);
          }
          return ring;
        });
      all.push({ store, name, year: +year, address: root + name, rings, box });
    }
  // An outline was made coarser by up to LOOSE degrees and then put on the grid, so a position this far outside can still be in the survey
  return { GRID, slack: LOOSE * GRID + 0.75, all };
}

/** How far a point is outside a ring, in steps of the grid. 0 when it is inside. */
function outside(ring, x, y) {
  let inside = false,
    near = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ax = ring[i],
      ay = ring[i + 1],
      dx = ring[j] - ax,
      dy = ring[j + 1] - ay;
    if (ay > y !== ay + dy > y && x < ax + ((y - ay) * dx) / dy) inside = !inside;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    near = Math.min(near, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return inside ? 0 : near;
}

/**
 * The surveys that may have points at a position, the best guess first: those whose outline holds the position before those
 * that only come close to it, and in each group the newest first. A survey with no known year comes last in its group.
 * @param list what `unpackSurveys` gave
 * @returns [{ store, name, year, address }] `address` is the folder of the survey in its store
 */
export function rankSurveys({ GRID, slack, all }, latitude, longitude) {
  const x = longitude * GRID,
    y = latitude * GRID,
    found = [];
  for (const survey of all) {
    const [west, south, east, north] = survey.box;
    if (x < west - slack || x > east + slack || y < south - slack || y > north + slack) continue;
    const off = Math.min(...survey.rings.map((ring) => outside(ring, x, y)));
    if (off <= slack) found.push({ survey, off });
  }
  return found
    .sort((a, b) => (a.off > 0) - (b.off > 0) || b.survey.year - a.survey.year || (a.survey.name < b.survey.name ? -1 : 1))
    .map(({ survey: { store, name, year, address } }) => ({ store, name, year, address }));
}

/** Raise this when the reader cuts a scan into other pieces. A shape that a device kept from an older reader is then measured again. */
export const SCAN_VERSION = 2;

let list;
/** The surveys that may have points at a position, the best guess first. Outside the USA this loads nothing and finds nothing. */
export async function surveysAt(latitude, longitude) {
  if (!inRegions(longitude, latitude)) return [];
  list ||= import('./surveys.js').then(unpackSurveys);
  list.catch(() => (list = null)); // the next place asks again
  return rankSurveys(await list, latitude, longitude);
}

const span = (ring) => Math.abs(ring.reduce((sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y, 0)) / 2;
/** The ground that the outline of a place covers, in square metres. */
const ground = (place) => (place.target || []).reduce((sum, [outer, ...holes]) => holes.reduce((left, hole) => left - span(hole), sum + span(outer)), 0);
/** How high the map says a place is, in metres. 0 when it does not say. A floor counts as 3 m. */
const mapTop = (place) =>
  Math.max(
    0,
    parseFloat(place.tags?.height) || 0,
    3 * (parseFloat(place.tags?.['building:levels']) || 0),
    ...(place.parts || []).map((part) => parseFloat(part.tags?.height) || 0),
  );
/**
 * Is a place of this height a tower? A tower is at least 50 m high, and at least twice as high as its ground is wide.
 * A laser from the air sees the roof of a tower and not its walls, and a building that is molded as it was measured has windows
 * at the size of life: on a tower they are dots. So a tower keeps the shape of the map, and the large windows that the maker gives it.
 * A station with a clock tower or a church with its steeple is no tower: its ground is wide.
 */
export const isTower = (place, top) => top >= 50 && top >= 2 * Math.sqrt(ground(place));

/**
 * Why a place gets no scan before anything is downloaded, or null.
 * A scan is for a building of which the map has an outline and no more: there the maker can only guess the shape, and the scan
 * tells it. Where the map tells the shape, or the maker has a shape of its own, the scan gave the worse model in most tests:
 * - ready-made: checked by eye, and partly made by hand. Also a bridge or a statue, which has a maker of its own.
 * - stadium: the maker builds a bowl of seats around a field. A laser sees the seats as one slope, and a roof on posts as loose bars.
 * - tower: see `isTower`. Where the map has no height, the scan tells.
 * - detailed: the map draws it in three or more parts. Someone drew its shape by hand: the dome of a villa, the shells of a museum,
 *   the steps of a tower. A scan loses the colors and roofs of those parts, and a laser passes through walls of glass.
 */
export const unfit = (place) =>
  place.crafted || place.form
    ? 'ready-made'
    : place.tags?.leisure === 'stadium'
      ? 'stadium'
      : isTower(place, mapTop(place))
        ? 'tower'
        : (place.parts || []).length > 2
          ? 'detailed'
          : null;

/**
 * Get ready to read a scan, while the map is still being read: load the list of surveys and the reader.
 * @param at a place, or { latitude, longitude }
 */
export function warm(at) {
  const latitude = at.lat ?? at.latitude,
    longitude = at.lon ?? at.longitude;
  if (!(Math.abs(latitude) <= 90) || !inRegions(longitude, latitude) || (at.target && unfit(at))) return;
  surveysAt(latitude, longitude).catch(() => {});
  import('./built/scan.js').catch(() => {});
}

/**
 * Read the scan of one place. The newest survey that has enough points on the place is read, and its shape is checked against the map.
 * @param place map data for one building, as `current.place` of a clay place has it
 * @param onProgress ({ bytes }) is called while the files come in
 * @returns { scan, why, tried, bytes } `scan` goes into the place as `place.scan`. Without one, `why` says what was in the way:
 *   no-survey (none is flown here), no-points (the surveys are too thin here, or not open to read), differs (the scan speaks against the map:
 *   the building is newer than the flight, or trees hide it), large (too many points for a phone), tower (the scan shows a tower, and the
 *   map had no height that told so), store (a store did not answer)
 */
export async function readScan(place, { signal, onProgress } = {}) {
  signal?.throwIfAborted();
  const surveys = await surveysAt(place.lat, place.lon);
  signal?.throwIfAborted();
  if (!surveys.length) return { scan: null, why: 'no-survey', tried: [], bytes: 0 };
  const { lat, lon, radius, tags, target, parts } = place,
    { scan, tried, bytes } = await ask({ scan: { place: { lat, lon, radius, tags, target, parts }, surveys } }, signal, undefined, onProgress);
  // a piece of less than about 100 square metres can be a mast or a crane
  if (scan && isTower(place, Math.max(0, ...scan.parts.filter((part) => part.size >= 100).map((part) => part.hi)))) return { scan: null, why: 'tower', tried, bytes };
  if (scan) return { scan, tried, bytes };
  const why = tried.some((t) => t.ok === false) ? 'differs' : ['large', 'store'].find((code) => tried.some((t) => t.why === code)) || 'no-points';
  return { scan: null, why, tried, bytes };
}
