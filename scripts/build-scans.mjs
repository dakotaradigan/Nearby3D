/**
 * Builds frontend/lib/clay/surveys.js: where the public laser surveys of the USA are, so that the reader of scans knows which ones to ask.
 * Run `npm run build:scans` to renew it. It needs the network, because it reads the two lists themselves:
 * the US Geological Survey's 3D Elevation Program, as Hobu keeps it for the public store on Amazon, and NOAA's Digital Coast.
 * New surveys are added to both stores a few times a year. An old list still works, it only misses the new ones.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { inRegions } from "../frontend/lib/clay/scan.js";

const USGS = "https://raw.githubusercontent.com/hobuinc/usgs-lidar/master/boundaries/resources.geojson";
const NOAA = "https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/entwine/stac/";
const GRID = 50; // steps per degree, about 2 km
const LOOSE = 0.03; // degrees that an outline may be off. A position this close to an outline still counts, and the survey itself has the last word

async function read(address) {
  for (let turn = 0; ; turn++) {
    try {
      const answer = await fetch(address, { signal: AbortSignal.timeout(60000) });
      if (!answer.ok) throw new Error(`${answer.status} ${address}`);
      return await answer.json();
    } catch (error) {
      if (turn === 3) throw error;
      await new Promise(ok => setTimeout(ok, 1500 * (turn + 1)));
    }
  }
}

/** Drop every point that lies on the line between its neighbors, within `LOOSE`. */
function simplify(ring) {
  const keep = new Set([0, ring.length - 1]);
  const spans = [[0, ring.length - 1]];
  while (spans.length) {
    const [a, b] = spans.pop();
    const [ax, ay] = ring[a], dx = ring[b][0] - ax, dy = ring[b][1] - ay, length = Math.hypot(dx, dy);
    let most = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const x = ring[i][0] - ax, y = ring[i][1] - ay;
      const off = length ? Math.abs(x * dy - y * dx) / length : Math.hypot(x, y);
      if (off > most) { most = off; at = i; }
    }
    if (most > LOOSE) { keep.add(at); spans.push([a, at], [at, b]); }
  }
  return ring.filter((_, i) => keep.has(i));
}
const area = ring => Math.abs(ring.reduce((sum, [x, y], i) => { const [nx, ny] = ring[(i + 1) % ring.length]; return sum + x * ny - nx * y; }, 0)) / 2;

/** The outer rings of a GeoJSON shape, on the grid. Holes are left out: a survey's own files say where it has no points. */
function outlines(geometry) {
  const rings = !geometry ? [] : geometry.type === "Polygon" ? [geometry.coordinates[0]] : geometry.type === "MultiPolygon" ? geometry.coordinates.map(polygon => polygon[0]) : [];
  // one outline of the list lies in the Indian Ocean. The reader looks only where the stores have surveys, so such an outline is left out
  const here = ring => { const lons = ring.map(([lon]) => lon), lats = ring.map(([, lat]) => lat); return inRegions(Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)); };
  return rings.filter(ring => ring?.length > 3 && here(ring)).map(ring => {
    let steps = simplify(ring).slice(0, -1).map(([lon, lat]) => [Math.round(lon * GRID), Math.round(lat * GRID)]).filter(([x, y], i, all) => !i || x !== all[i - 1][0] || y !== all[i - 1][1]);
    if (steps.length > 1 && steps[0][0] === steps.at(-1)[0] && steps[0][1] === steps.at(-1)[1]) steps.pop();
    if (steps.length < 3 || area(steps) < 1) {
      // smaller than one step of the grid: the box around it
      const xs = ring.map(([lon]) => lon * GRID), ys = ring.map(([, lat]) => lat * GRID);
      const west = Math.floor(Math.min(...xs)), south = Math.floor(Math.min(...ys)), east = Math.max(west + 1, Math.ceil(Math.max(...xs))), north = Math.max(south + 1, Math.ceil(Math.max(...ys)));
      steps = [[west, south], [east, south], [east, north], [west, north]];
    }
    let px = 0, py = 0;
    return steps.map(([x, y]) => { const step = `${x - px} ${y - py}`; [px, py] = [x, y]; return step; }).join(" ");
  });
}

/** The year when a USGS survey was flown: the first year in its name, or the code at its end (B23 is 2023). */
export function yearOf(name) {
  const years = [...name.matchAll(/(?<!\d)(19[89]\d|20[0-4]\d)(?!\d)/g)].map(([year]) => +year);
  if (years.length) return Math.min(...years);
  const code = name.match(/_[A-Z](\d\d)$/);
  return code ? 2000 + +code[1] : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { features } = await read(USGS);
  const usgs = features.map(({ properties: { name }, geometry }) => [name, yearOf(name), outlines(geometry)]);
  // The catalog names each survey twice in an address that does not exist. The files lie beside the catalog, under the survey's number
  const ids = (await read(`${NOAA}catalog.json`)).links.filter(link => link.rel === "item").map(link => link.href.match(/id_(\d+)\.json$/)?.[1]).filter(Boolean);
  const noaa = [], waiting = [...ids];
  await Promise.all(Array.from({ length: 24 }, async () => {
    while (waiting.length) {
      const id = waiting.pop(), { geometry, properties, assets } = await read(`${NOAA}DigitalCoast_mission_${id}.json`);
      // a survey's name in the store is the folder of its files: how its heights are counted, and its number
      const folder = Object.values(assets || {}).map(asset => asset.href?.match(/\/entwine\/(\w+\/\d+)\/ept\.json$/)?.[1]).find(Boolean);
      if (folder) noaa.push([folder, +String(properties.end_datetime || properties.datetime || properties.start_datetime || "").slice(0, 4) || 0, outlines(geometry)]);
    }
  }));
  for (const [store, list] of [["USGS", usgs], ["NOAA", noaa]]) if (list.filter(([, , rings]) => rings.length).length < 900) throw new Error(`${store} lists only ${list.length} surveys. Its list has changed, or it did not load.`);
  const lines = list => list.filter(([, , rings]) => rings.length).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([name, year, rings]) => `${name}|${year}|${rings.join(";")}`).join("\n");
  const today = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(fileURLToPath(new URL("../frontend/lib/clay/surveys.js", import.meta.url)), `// Built by scripts/build-scans.mjs on ${today}. Do not edit.
// Where the public laser surveys of the USA are, as rough outlines. One line for each survey: its name in the store, the year it was flown,
// and its outlines. An outline is a ring of corners, and each corner is written as steps east and north from the corner before it.
export const GRID = ${GRID};
export const LOOSE = ${LOOSE};
// US Geological Survey, 3D Elevation Program: public domain. Outlines: https://github.com/hobuinc/usgs-lidar
export const usgs = ${JSON.stringify(lines(usgs))};
// NOAA Office for Coastal Management, Digital Coast: https://coast.noaa.gov/digitalcoast/
export const noaa = ${JSON.stringify(lines(noaa))};
`);
  const written = list => list.filter(([, , rings]) => rings.length).length;
  console.log(`${written(usgs)} surveys of the USGS, ${written(noaa)} of NOAA`);
}
