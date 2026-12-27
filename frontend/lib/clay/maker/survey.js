// One public laser survey: which of its files hold the points of a place, and the points in them.
// A survey is stored as a tree of boxes (Entwine Point Tiles, https://entwine.io). Each box keeps a thin sample of its points
// and hands the rest down to eight smaller boxes, so a reader takes as many levels as it needs and never the whole survey.
import { cellOf } from './relief.js';

export const fault = (code, message) => Object.assign(new Error(message), { code });
const M = 20037508.342789244,
  RAD = Math.PI / 180,
  clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const mercator = (lat, lon) => [(lon * M) / 180, (Math.log(Math.tan((90 + lat) * (Math.PI / 360))) * M) / Math.PI],
  unmercator = (x, y) => [(Math.atan(Math.sinh((y * Math.PI) / M)) * 180) / Math.PI, (x * 180) / M];
/** Transverse Mercator on the GRS80 ellipsoid: the projection of every UTM zone. */
function transverse(lat, lon, { meridian, scale, east, north }) {
  const a = 6378137,
    f = 1 / 298.257222101,
    n = f / (2 - f),
    A = (a / (1 + n)) * (1 + (n * n) / 4 + n ** 4 / 64),
    e = (2 * Math.sqrt(n)) / (1 + n),
    series = [n / 2 - (2 * n * n) / 3 + (5 * n ** 3) / 16, (13 * n * n) / 48 - (3 * n ** 3) / 5, (61 * n ** 3) / 240],
    p = lat * RAD,
    l = (lon - meridian) * RAD,
    t = Math.sinh(Math.atanh(Math.sin(p)) - e * Math.atanh(e * Math.sin(p))),
    xi = Math.atan2(t, Math.cos(l)),
    eta = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
  let x = eta,
    y = xi;
  series.forEach((q, j) => {
    const m = 2 * (j + 1);
    x += q * Math.cos(m * xi) * Math.sinh(m * eta);
    y += q * Math.sin(m * xi) * Math.cosh(m * eta);
  });
  return [east + scale * A * x, north + scale * A * y];
}
/**
 * How a survey writes a position. The stores use two projections: Web Mercator, and the UTM zone of the survey.
 * @param srs the `srs` of the survey's ept.json
 * @returns (lat, lon) => [x, y]
 */
export function projection(srs = {}) {
  const wkt = String(srs.wkt || ''),
    number = (name) => parseFloat(wkt.match(new RegExp(`PARAMETER\\["${name}",\\s*([-\\d.eE+]+)`))?.[1]);
  if (String(srs.horizontal) === '3857' || /PROJECTION\["Mercator_1SP"\]/.test(wkt)) return mercator;
  if (/PROJECTION\["Transverse_Mercator"\]/.test(wkt) && /UNIT\["metre",1[\],]/.test(wkt.slice(wkt.indexOf('PROJECTION'))) && number('latitude_of_origin') === 0) {
    const zone = { meridian: number('central_meridian'), scale: number('scale_factor'), east: number('false_easting'), north: number('false_northing') };
    if (Object.values(zone).every(Number.isFinite)) return (lat, lon) => transverse(lat, lon, zone);
  }
  throw fault('projection', 'This survey writes its positions in a way that the reader does not know.');
}
/**
 * A place in the numbers of a survey. The clay maker counts metres east and north of the middle of a place, on the map's own projection.
 * @returns { x, y, rx, ry, per, turn } the middle, half the size of the box around the place, how many survey units one metre is,
 *   and four numbers that turn a step in the survey into metres: east = turn[0] * dX + turn[1] * dY, north = turn[2] * dX + turn[3] * dY
 */
export function frame(project, lat, lon, reach) {
  const [mx, my] = mercator(lat, lon),
    step = 100 / Math.cos(lat * RAD),
    [x, y] = project(lat, lon),
    e = project(...unmercator(mx + step, my)),
    n = project(...unmercator(mx, my + step)),
    // survey units for one metre east, and for one metre north
    [a, c, b, d] = [(e[0] - x) / 100, (e[1] - y) / 100, (n[0] - x) / 100, (n[1] - y) / 100],
    det = a * d - b * c;
  return {
    x,
    y,
    rx: reach * (Math.abs(a) + Math.abs(b)),
    ry: reach * (Math.abs(c) + Math.abs(d)),
    per: Math.sqrt(Math.abs(det)),
    turn: [d / det, -b / det, -c / det, a / det],
  };
}

/**
 * Which files of a survey to read for a place.
 * @param ept the survey's ept.json
 * @param page (key) => one page of the survey's list of boxes: { key: how many points, or -1 for "see the page of this key" }
 * @param per how many laser points each cell of the clay grid should get
 * @returns { files: [{ key, points, share }], here, read, box, frame } `here` is how many points lie on the place, by the survey's own count.
 *   `read` is how many points the files hold together
 */
export async function chart(ept, page, place, { per = 6 } = {}) {
  const b = ept.bounds,
    size = b[3] - b[0],
    reach = Math.ceil(place.radius * 1.05),
    at = frame(projection(ept.srs), place.lat, place.lon, reach),
    box = [at.x - at.rx, at.y - at.ry, at.x + at.rx, at.y + at.ry],
    // boxes with points closer together than this are finer than the clay can show
    fine = clamp(reach * 0.0045, 0.3, 1.2),
    seen = [],
    list = { ...(await page('0-0-0-0')) },
    stack = ['0-0-0-0'],
    paged = new Set(stack);
  while (stack.length) {
    const key = stack.pop(),
      [depth, x, y, z] = key.split('-').map(Number),
      s = size / 2 ** depth,
      x0 = b[0] + x * s,
      y0 = b[1] + y * s;
    if (x0 > box[2] || y0 > box[3] || x0 + s < box[0] || y0 + s < box[1]) continue;
    const points = list[key];
    if (!points) continue;
    if (points === -1) {
      if (!paged.has(key)) {
        paged.add(key);
        Object.assign(list, await page(key));
        stack.push(key);
      }
      continue;
    }
    // How much of this box's ground lies on the place. The boxes near the root cover the whole survey, so nearly all of their points are far away
    const share = ((Math.min(box[2], x0 + s) - Math.max(box[0], x0)) * (Math.min(box[3], y0 + s) - Math.max(box[1], y0))) / (s * s);
    seen.push({ key, points, share });
    if (s / ept.span / at.per > fine) for (let i = 0; i < 8; i++) stack.push(`${depth + 1}-${2 * x + (i & 1)}-${2 * y + ((i >> 1) & 1)}-${2 * z + (i >> 2)}`);
  }
  // A box holds the finest points there are for the ground that no smaller box covers, so such boxes come first. Most of them have
  // nothing below them at all: the top of a tall tower is such a box high in the air, at a level above the crowded boxes on the ground.
  // Where a survey is thinner, a box has smaller boxes under only some of its four quarters, and its own points are all there is for
  // the others. Without it, a square of the place has no points. Then one level of parents at a time, until each cell of the clay
  // grid has enough points. A box with next to none of its ground on the place is not worth its download
  let files = seen.filter((n) => n.share >= 0.005);
  const by = new Map(files.map((n) => [n.key, n])),
    below = (n, quarter) => {
      const [depth, x, y, z] = n.key.split('-').map(Number);
      return [0, 1].map((up) => by.get(`${depth + 1}-${2 * x + (quarter & 1)}-${2 * y + (quarter >> 1)}-${2 * z + up}`)).filter(Boolean);
    },
    bare = (n) => {
      const [depth, x, y] = n.key.split('-').map(Number),
        s = size / 2 ** (depth + 1);
      for (let q = 0; q < 4; q++) {
        const x0 = b[0] + (2 * x + (q & 1)) * s,
          y0 = b[1] + (2 * y + (q >> 1)) * s,
          on = Math.max(0, Math.min(box[2], x0 + s) - Math.max(box[0], x0)) * Math.max(0, Math.min(box[3], y0 + s) - Math.max(box[1], y0));
        if (on >= 0.005 * s * s && !below(n, q).length) return true;
      }
      return false;
    },
    rank = (n) => {
      if (n.rank == null) {
        n.rank = 0;
        if (!bare(n)) for (let q = 0; q < 4; q++) for (const child of below(n, q)) n.rank = Math.max(n.rank, 1 + rank(child));
      }
      return n.rank;
    };
  files.forEach(rank);
  const need = per * ((2 * reach) / cellOf(place.radius)) ** 2;
  let have = 0,
    last = 0;
  for (; ; last++) {
    const row = files.filter((n) => n.rank === last);
    if (!row.length) break;
    have += row.reduce((s, n) => s + n.points * n.share, 0);
    if (have >= need) break;
  }
  files = files.filter((n) => n.rank <= last).map(({ key, points, share }) => ({ key, points, share: +share.toFixed(4) }));
  return {
    files,
    here: Math.round(seen.reduce((s, n) => s + n.points * n.share, 0)),
    read: files.reduce((s, n) => s + n.points, 0),
    box,
    frame: at,
  };
}

// A survey with fewer points than this on each square metre gives lumps and not roofs. The thinnest survey that was tried had 3.6
export const THIN = 2;
// More points than this take too long to unpack on a phone, and too much of a data plan: about 15 MB
export const MOST = 3e6;

/**
 * The points of one survey around a place.
 * @param address the folder of the survey, the one that holds ept.json
 * @param get (address) => promise of an ArrayBuffer
 * @param unpack (file, each) => calls `each(X, Y, Z, kind, echo, echoes)` for every point in a LAZ file
 * @param note ({ files, of }) is called after each file
 * @returns { points, files, read, here } `points` holds six numbers for each point, as `relief` reads them
 */
export async function readSurvey(place, address, { get, unpack, per, note = () => {}, signal } = {}) {
  const json = async (name) => JSON.parse(new TextDecoder().decode(await get(`${address}/${name}`))),
    ept = await json('ept.json');
  if (!Array.isArray(ept.bounds) || !(ept.span > 0)) throw fault('survey', 'This survey has no list of its boxes.');
  const { files, here, read, box, frame: at } = await chart(ept, (key) => json(`ept-hierarchy/${key}.json`), place, { per }),
    ground = (2 * Math.ceil(place.radius * 1.05)) ** 2;
  if (!files.length) throw fault('outside', 'This survey has no points here.');
  if (here < THIN * ground) throw fault('thin', 'This survey has too few points here.');
  if (read > MOST) throw fault('large', 'This place is too large to read on a phone.');
  let points = new Float32Array(6 * Math.ceil(Math.min(here, read) * 1.2 + 1000)),
    n = 0,
    done = 0;
  const [p, q, r, s] = at.turn,
    each = (X, Y, Z, kind, echo, echoes) => {
    if (X < box[0] || X > box[2] || Y < box[1] || Y > box[3]) return;
    if (n + 6 > points.length) {
      const more = new Float32Array(points.length * 2);
      more.set(points);
      points = more;
    }
    points[n++] = p * (X - at.x) + q * (Y - at.y);
    points[n++] = r * (X - at.x) + s * (Y - at.y);
    points[n++] = Z;
    points[n++] = kind;
    points[n++] = echo;
    points[n++] = echoes;
  };
  const jobs = [...files];
  // six at a time: more does not help, because one unpacker works through them one by one
  await Promise.all(
    [...Array(6)].map(async () => {
      while (jobs.length) {
        const file = await get(`${address}/ept-data/${jobs.pop().key}.laz`);
        signal?.throwIfAborted();
        unpack(file, each);
        note({ files: ++done, of: files.length });
      }
    }),
  );
  return { points: points.subarray(0, n), files: files.length, read, here };
}
