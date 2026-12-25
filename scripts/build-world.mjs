/**
 * Builds frontend/lib/clay/world.js: the land and the towns that createClayMap shows from far away.
 * Also builds towns.js: smaller towns, which findTowns reads only when it needs them.
 * Run `npm run build:world` to renew it. Both sources are npm packages for development only.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { feature } from "topojson-client";

const require = createRequire(import.meta.url);
const LARGE = 30000, SMALL = 5000; // people
const GRID = 50; // steps per degree, about 2 km
const LOOSE = 0.04; // degrees that the outline may be off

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

const atlas = JSON.parse(fs.readFileSync(require.resolve("world-atlas/land-50m.json"), "utf8"));
const land = feature(atlas, atlas.objects.land).features
  .flatMap(({ geometry: { type, coordinates } }) => type === "Polygon" ? [coordinates] : coordinates).flat()
  .filter(ring => ring.some(([, lat]) => lat > -60)) // no towns in Antarctica
  .map(ring => { // a piece that crosses the date line goes on past 180 degrees
    let turn = 0;
    return ring.map(([lon, lat], i) => {
      if (i && Math.abs(lon - ring[i - 1][0]) > 180) turn += lon < 0 ? 360 : -360;
      return [lon + turn, lat];
    });
  })
  .map(simplify).filter(ring => ring.length > 3)
  .map(ring => {
    let px = 0, py = 0;
    return ring.slice(0, -1).map(([lon, lat]) => {
      const x = Math.round(lon * GRID), y = Math.round(lat * GRID), step = `${x - px} ${y - py}`;
      [px, py] = [x, y];
      return step;
    }).join(" ");
  });

// PPLX is a part of a town. A state helps where many towns share a name
const townsFrom = (least, most) => require("all-the-cities")
  .filter(town => town.population >= least && town.population < most && town.featureCode !== "PPLX")
  .sort((a, b) => b.population - a.population)
  .map(({ name, country, adminCode, loc: { coordinates: [lon, lat] } }) =>
    [name, country + (/^(US|CA|AU)$/.test(country) && /^[A-Z]{2,3}$/.test(adminCode) ? `-${adminCode}` : ""), lat.toFixed(2), lon.toFixed(2)].join("|"));

const towns = townsFrom(LARGE, Infinity), smaller = townsFrom(SMALL, LARGE);
const write = (name, text) => fs.writeFileSync(fileURLToPath(new URL(`../frontend/lib/clay/${name}`, import.meta.url)), `// Built by scripts/build-world.mjs. Do not edit.\n${text}`);
const people = count => count.toLocaleString("en"), source = "GeoNames, CC BY 4.0, https://www.geonames.org/";
write("world.js", `// Land: Natural Earth, public domain. Towns with ${people(LARGE)} people or more, largest first: ${source}
export const GRID = ${GRID};
export const land = ${JSON.stringify(land.join("\n"))};
export const towns = ${JSON.stringify(towns.join("\n"))};
`);
write("towns.js", `// Towns with ${people(SMALL)} to ${people(LARGE)} people, largest first: ${source}
export default ${JSON.stringify(smaller.join("\n"))};
`);
console.log(`${land.length} pieces of land, ${towns.length} towns, ${smaller.length} smaller ones`);
