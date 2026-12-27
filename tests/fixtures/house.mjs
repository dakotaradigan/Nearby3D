// A made-up laser survey for tests: one house on flat ground, and a tree at its corner. No real place is in it, and no test asks a real store.
// make-house-laz.py wrote house.laz: the house is 14 m by 8 m, its walls are 5 m high, and its ridge is 8 m high.
import assert from "node:assert/strict";
import fs from "node:fs";
import { relief } from "../../frontend/lib/clay/maker/relief.js";
import { readSurvey } from "../../frontend/lib/clay/maker/survey.js";
import { unpacker } from "../../frontend/lib/clay/maker/unpack.js";

export const bytes = buffer => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
export const laz = bytes(fs.readFileSync(new URL("./house.laz", import.meta.url)));

// the survey counts in Web Mercator numbers, as most public ones do
const HALF = 20037508.342789244;
export const MX = -13000000, MY = 6000000, STORE = "https://store.example/made-up";
export const lat = Math.atan(Math.sinh(MY * Math.PI / HALF)) * 180 / Math.PI, lon = MX * 180 / HALF;
export const box = (w, d) => [[[-w, -d], [w, -d], [w, d], [-w, d]]];
/** What the map knows of the house. */
export const home = { id: "home", tags: { building: "house", height: "8" }, lat, lon, radius: 16, front: [0, -1], ground: "green", target: [box(7, 4)], buildings: [], parts: [], areas: [], roads: [], points: [] };
export const ept = { bounds: [MX - 32, MY - 32, 68, MX + 32, MY + 32, 132], span: 128, srs: { authority: "EPSG", horizontal: "3857" }, points: 10061 };

/** A store with one survey. `asked` gets the name of every file that is read. */
export function store(pages = { "0-0-0-0": { "0-0-0-0": 10061 } }, head = ept, asked = []) {
  const get = async address => {
    assert(address.startsWith(`${STORE}/`), address);
    const name = address.slice(STORE.length + 1), page = name.match(/^ept-hierarchy\/([\d-]+)\.json$/)?.[1];
    asked.push(name);
    const list = page && pages[page];
    if (name === "ept.json") return bytes(Buffer.from(JSON.stringify(head)));
    if (list) return bytes(Buffer.from(JSON.stringify(list)));
    if (/^ept-data\/[\d-]+\.laz$/.test(name)) return laz;
    throw Object.assign(new Error(`404 ${name}`), { code: "store" });
  };
  return { get, asked };
}

export const unpack = await unpacker();
/** The shape that the reader cuts out of the survey for a place. */
export const measured = async (place = home) => relief((await readSurvey(place, STORE, { get: store().get, unpack })).points, place);
