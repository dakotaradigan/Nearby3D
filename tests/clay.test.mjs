import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as nearby3d from "nearby3d";
import * as places from "nearby3d/places";
import { createClayMap, createClayPlace, findBuildings, findTowns, moldClay } from "nearby3d/clay";
import { buildClay } from "../scripts/build-clay.mjs";

const file = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the package exports the clay functions from its main entry", () => {
  for (const [name, value] of Object.entries({ createClayMap, createClayPlace, findBuildings, findTowns, moldClay })) assert.equal(nearby3d[name], value);
});

test("the built clay maker matches its source", async () => {
  for (const [name, code] of Object.entries(await buildClay())) {
    assert.equal(file(`frontend/lib/clay/built/${name}`), code, `${name} is out of date. Run: npm run build:clay`);
  }
});

test("a Git install does not trigger a build", () => {
  // npm installs every development dependency for a Git dependency that has one of these scripts
  const { scripts } = JSON.parse(file("package.json"));
  for (const name of ["build", "prepare", "prepack", "preinstall", "install", "postinstall"]) assert.equal(scripts[name], undefined, name);
});

test("a molded place becomes a GLB that Three.js can load", async () => {
  const clay = await moldClay({ place: places.helsinginPystygrilli, name: "Lunch" });
  assert.equal(clay.name, "Lunch");
  assert.match(clay.credit[0].text, /OpenStreetMap/);
  assert(clay.facts.fromMap.length && clay.facts.guessed.length);
  const bytes = await clay.toGLB();
  const { scene } = await new GLTFLoader().parseAsync(bytes, "");
  const meshes = [];
  scene.traverse(node => { if (node.isMesh) meshes.push(node); });
  assert.equal(meshes.length, 1);
  const { index, attributes } = meshes[0].geometry;
  assert(index.count > 30000);
  assert.equal(attributes.color.count, attributes.position.count);
  assert(attributes.position.array.every(Number.isFinite));
  meshes[0].geometry.computeBoundingBox();
  const { min, max } = meshes[0].geometry.boundingBox;
  assert(Math.abs(min.y) < 0.05, "the base stands on the ground");
  assert(max.y > 0.3 && max.x - min.x > 1);
});

test("nothing floats: a tall sloped map part reaches the part above it", async () => {
  const box = (r) => [[[-r, -r], [r, -r], [r, r], [-r, r]]];
  const part = (r, tags) => ({ id: "", tags: { building: "yes", ...tags }, rings: box(r) });
  for (const slope of [{ "roof:shape": "skillion", "roof:direction": "90" }, { "roof:shape": "pyramidal" }]) {
    const { toGLB } = await moldClay({ name: "", place: {
      id: "tower", tags: { building: "yes", height: "120" }, lat: 0, lon: 0, radius: 40, front: [0, -1], ground: "green", target: [box(15)],
      buildings: [], areas: [], roads: [], points: [],
      parts: [part(15, { height: "10" }), part(14, { min_height: "10", height: "100", "roof:height": "88", ...slope }), part(5, { min_height: "100", height: "120" })],
    } });
    const { scene } = await new GLTFLoader().parseAsync(await toGLB(), "");
    let y;
    scene.traverse(node => { if (node.isMesh) y = node.geometry.attributes.position; });
    const heights = Array.from({ length: y.count }, (_, i) => y.getY(i)).sort((a, b) => a - b);
    const gap = heights.reduce((most, h, i) => Math.max(most, i ? h - heights[i - 1] : 0), 0);
    assert(gap < 0.15, `${slope["roof:shape"]}: a gap of ${gap.toFixed(2)} in the clay`);
  }
});

test("a new color keeps the shape of a building that is mapped in parts", async () => {
  const box = (r) => [[[-r, -r], [r, -r], [r, r], [-r, r]]];
  const part = (r, tags) => ({ id: "", tags: { building: "yes", ...tags }, rings: box(r) });
  const place = {
    id: "hall", tags: { building: "yes", height: "60" }, lat: 0, lon: 0, radius: 40, front: [0, -1], ground: "green", target: [box(15)],
    buildings: [], areas: [], roads: [], points: [],
    parts: [part(15, { height: "20" }), part(6, { min_height: "20", height: "60" })],
  };
  const tall = async look => {
    const clay = await moldClay({ name: "", place, look });
    const { scene } = await new GLTFLoader().parseAsync(await clay.toGLB(), "");
    let top = 0;
    scene.traverse(node => { if (node.isMesh) { node.geometry.computeBoundingBox(); top = node.geometry.boundingBox.max.y; } });
    return { clay, top };
  };
  const plain = await tall(), red = await tall({ wall: { color: "#a34a3a" } });
  assert(red.clay.mapped && plain.clay.mapped);
  assert.equal(red.clay.look.wall.color, "#a34a3a");
  assert.equal(red.clay.look.floors, plain.clay.look.floors, "the look keeps what the map says about the floors");
  assert(Math.abs(red.top - plain.top) < 0.05, `${plain.top} high from the map, ${red.top} high with a red wall`);
});

test("every ready-made place carries its colors and its map credit", () => {
  assert.equal(Object.keys(places).length, 7);
  for (const place of Object.values(places)) {
    assert.match(place.paper, /^#[0-9a-f]{6}$/);
    assert.match(place.base, /^#[0-9a-f]{6}$/);
    assert(place.name && place.target.length && place.credit.some(({ text }) => /OpenStreetMap/.test(text)));
  }
});

test("mistakes are explained before any map request", async () => {
  await assert.rejects(moldClay({}), /latitude and longitude, or a ready-made place/);
  await assert.rejects(moldClay({ latitude: 91, longitude: 0 }), { code: "position" });
  await assert.rejects(findBuildings({ latitude: "north", longitude: 0 }), { code: "position" });
  await assert.rejects(moldClay({ place: { id: "empty" } }), { code: "place" });
  await assert.rejects(createClayPlace({ place: places.smithTower }), /container/);
  await assert.rejects(moldClay({ place: places.smithTower, signal: AbortSignal.abort() }), { name: "AbortError" });
});

test("a town is found by the start of its name, without its accents, the largest first", async () => {
  const names = async (text, options) => (await findTowns(text, options)).map(({ name, state, country }) => [name, state, country].filter(Boolean).join(", "));
  assert.deepEqual((await names("milw"))[0], "Milwaukee, WI, United States");
  assert.deepEqual((await names("Portland, OR")), ["Portland, OR, United States"]);
  assert.match((await names("krako"))[0], /Kraków, Poland/);
  assert.equal((await names("san", { limit: 3 })).length, 3);
  assert.deepEqual(await names("  "), []);
  const [{ latitude, longitude }] = await findTowns("Nairobi");
  assert(Math.abs(latitude + 1.28) < 0.1 && Math.abs(longitude - 36.82) < 0.1);
});

test("the example pages share one import map, and both servers allow exactly that one", () => {
  const maps = ["index", "map", "studio"].map(name => file(`frontend/${name}.html`).match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  assert.equal(new Set(maps).size, 1);
  const hash = `'sha256-${createHash("sha256").update(maps[0]).digest("base64")}'`;
  for (const server of ["scripts/serve-demo.mjs", "app/security.py"]) assert(file(server).includes(hash), `${server} needs ${hash}`);
});

test("the home page carries the demo server's policy, for hosts that send no headers", () => {
  // a page cannot set frame-ancestors for itself
  const server = file("scripts/serve-demo.mjs").match(/const policy = "([^"]+)"/)[1].replace("; frame-ancestors 'none'", "");
  assert.equal(file("frontend/index.html").match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1], server);
});

test("the site has every file that its home page asks for", () => {
  const list = file(".github/workflows/site.yml").match(/for part in ([^;]+);/)[1].split(" ");
  const parts = new Set(["index.html", "clay-places.css", "clay-places.js"].flatMap(name =>
    [...file(`frontend/${name}`).matchAll(/["'`(](?:url\()?"?\.\/([\w-]+(?:\.\w+)?)/g)].map(([, part]) => part)).concat("index.html"));
  for (const part of parts) assert(list.includes(part), `${part} is not in the site`);
  for (const part of list) assert(fs.existsSync(new URL(`../frontend/${part}`, import.meta.url)), part);
});
