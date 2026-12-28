import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as nearby3d from "nearby3d";
import * as places from "nearby3d/places";
import { PbfWriter } from "pbf";
import { createClayMap, createClayPlace, findBuildings, findLandmarks, findPlaces, findTowns, LANDMARKS, moldClay, SIGNS } from "nearby3d/clay";
import { addresses, becomes, locate, nearby, sameStreet } from "../frontend/lib/clay/maker/addresses.js";
import { bridges, gatherBridge } from "../frontend/lib/clay/maker/bridges.js";
import { build } from "../frontend/lib/clay/maker/build.js";
import { allRoof, arena, landmark } from "../frontend/lib/clay/maker/forms.js";
import { clean, fromMap } from "../frontend/lib/clay/maker/look.js";
import { landmarkIn } from "../frontend/lib/clay/landmarks.js";
import { closest, gather, mapTags } from "../frontend/lib/clay/maker/place.js";
import { LOGOS, logoOf } from "../frontend/lib/clay/maker/logos.js";
import { gatherSight, SIGHTS, sights, under } from "../frontend/lib/clay/maker/sights.js";
import { boards, inside, known, shop, signs } from "../frontend/lib/clay/maker/shops.js";
import { decodePlaces, toLatLon } from "../frontend/lib/clay/maker/tiles.js";
import { readAddress } from "../frontend/lib/clay/search.js";
import { drawFront, FRONTS, FRONT_PARTS } from "../frontend/clay-fronts.js";
import { mold } from "../frontend/lib/clay/built/maker.js";
import { buildClay } from "../scripts/build-clay.mjs";
import { pageOf, PARTS } from "../scripts/build-site.mjs";

const file = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the package exports the clay functions from its main entry", () => {
  for (const [name, value] of Object.entries({ createClayMap, createClayPlace, findBuildings, findPlaces, findTowns, moldClay })) assert.equal(nearby3d[name], value);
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
  assert.equal(Object.keys(places).length, 9);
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
  assert.equal((await names("Portland, OR"))[0], "Portland, OR, United States");
  assert.deepEqual(await names("Traverse City MI"), ["Traverse City, MI, United States"], "a small town, and a state without a comma");
  assert.match((await names("york"))[0], /^York, /);
  assert((await names("york")).some(name => /^New York/.test(name)), "small towns do not push out a large one");
  assert.match((await names("krako"))[0], /Kraków, Poland/);
  assert.equal((await names("san", { limit: 3 })).length, 3);
  assert.deepEqual(await names("  "), []);
  const [{ latitude, longitude }] = await findTowns("Nairobi");
  assert(Math.abs(latitude + 1.28) < 0.1 && Math.abs(longitude - 36.82) < 0.1);
});

const onMap = (name, basic_category, more = {}) => ({ id: name, "@name": name, basic_category, confidence: .9, ...more });

test("shops are places to walk into that are open, and each has a sign", () => {
  const { name, kind, sign } = shop({ props: onMap("Elliott Bay", "books_music_and_video_store", { taxonomy: '{"primary": "bookstore"}' }) });
  assert.deepEqual([name, kind, sign], ["Elliott Bay", "Bookstore", "books"]);
  assert.equal(shop({ props: onMap("Grace", "christian_place_of_worship", { taxonomy: '{"primary":"baptist_place_of_worship"}' }) }).kind, "Church");
  for (const props of [
    onMap("Closed", "coffee_shop", { operating_status: "permanently_closed" }), onMap("Doubtful", "coffee_shop", { confidence: .4 }), onMap("", "coffee_shop"),
    onMap("A lawyer", "attorney_or_law_firm"), onMap("A therapist", "wellness_service", { taxonomy: '{"primary": "massage_therapy"}' }), onMap("No kind", undefined),
  ]) assert.equal(shop({ props }), null, props.id);
  const source = fs.readFileSync(new URL("../frontend/lib/clay/maker/shops.js", import.meta.url), "utf8").match(/const SIGN = [^]*?\n\);/)[0];
  const used = [...source.matchAll(/^    (\w+): [`']/gm)].map(([, key]) => key);
  assert.deepEqual(used.sort(), Object.keys(SIGNS).sort());
  for (const [color, path] of Object.values(SIGNS)) assert(/^#[0-9a-f]{6}$/.test(color) && /^M[-\d.]/.test(path));
});

test("a shop belongs to the building around it, or to the one a few steps away", async () => {
  // one tile at 0°, 0°: a unit is about 0.6 m
  const at = (x, y, props) => ({ type: 1, props, geom: [[[x, y]]] }), square = x => [[[x, -10], [x + 20, -10], [x + 20, 10], [x, 10], [x, -10]]];
  const tile = { extent: 4096, features: [
    at(4090, 5, onMap("Starbucks Coffee Company", "coffee_shop")), at(4090, 6, onMap("Starbucks", "coffee_shop", { confidence: .95, brand: '{"names":{"primary":"Starbucks"}}' })),
    at(4090, 7, onMap("Regal", "movie_theater")), at(4040, 5, onMap("Far away", "bar")),
  ] };
  const source = { layer: async (theme, x, y) => (x === 8191 && y === 8192 ? tile : null) };
  const found = await inside(source, 0, 0, 100, [{ id: "a", polys: [square(-14)] }, { id: "b", polys: [square(40)] }]);
  assert.deepEqual([...found.keys()], ["a"]);
  assert.deepEqual(found.get("a").map(({ name }) => name), ["Starbucks", "Regal"], "one of the two names of the same shop is enough");
  assert.deepEqual((await signs(source, 8191, 8192)).map(([, name, sign]) => [name, sign])[0], ["Starbucks", "coffee"]);
});

test("a building without a name takes the one that people use, and a home never does", () => {
  const school = { name: "Lincoln Elementary", sign: "school" }, club = { name: "Chess Club", sign: "sport" };
  assert.equal(known("school", [club, school]), "Lincoln Elementary");
  assert.equal(known("retail", [club]), "Chess Club");
  assert.equal(known("retail", [club, club, club, club]), null, "one of many shops does not name the building");
  for (const use of ["house", "apartments", "residential"]) assert.equal(known(use, [club]), null);
});

test("a building carries the names that people know, and a home carries none", () => {
  const at = (name, sign, brand, sure = .95, kind = sign) => ({ name, sign, kind, sure, brand }), says = (...given) => boards(...given).map(({ text, main }) => (main ? text.toUpperCase() : text));
  const store = at("Quality Food Center", "groceries", "QFC"), coffee = at("Starbucks Coffee Company", "coffee"), bank = at("Corner Bank", "bank", undefined, .8);
  assert.deepEqual(says({ use: "retail", name: "QFC", size: 4000 }, [coffee, store, bank]), ["QFC", "Starbucks Coffee"], "one big name, and only the sure ones beside it");
  assert.deepEqual(says({ use: "yes", size: 4000, height: 7 }, [coffee, store, bank, bank, bank]), ["QFC", "Starbucks Coffee"], "the grocery store names a low, wide building");
  assert.deepEqual(says({ use: "apartments", name: "Park View", size: 4000, height: 30 }, [store, coffee]), ["QFC", "Starbucks Coffee"]);
  assert.equal(boards({ use: "apartments", size: 4000 }, [store, coffee]).some(({ main }) => main), false, "a store does not name the homes above it");
  assert.deepEqual(says({ use: "retail", name: "Broadway Market", size: 6000 }, [at("Broadway Market", "shop", "A Property Company"), store, coffee, bank]), ["BROADWAY MARKET", "QFC", "Starbucks Coffee"]);
  assert.deepEqual(says({ use: "retail", size: 200 }, [at("Shakespeare and Company", "books")]), ["SHAKESPEARE AND COMPANY"]);
  for (const use of ["house", "detached", "residential"]) assert.deepEqual(says({ use, size: 200 }, [store]), [], use);
  // a small building without a class is most often a home
  assert.deepEqual(says({ use: "yes", size: 140, height: 6 }, [at("Hair by a Neighbor", "care"), at("Somebody Foods LLC", "food"), at("Doubtful Pies", "food", undefined, .77)]), []);
  assert.deepEqual(says({ use: "yes", size: 140, height: 6 }, [at("Hot Dog Stand", "food")]), ["HOT DOG STAND"]);
  assert.deepEqual(says({ use: "retail", size: 400 }, [at("Regal Jewels Inc", "shop")]), ["REGAL JEWELS"]);
  assert.deepEqual(says({ use: "retail", size: 400 }, [at("Regal Holdings LLC", "shop")]), []);
});

test("the shop that a person picks gets the big sign, also when it is a small one of many", () => {
  const at = (name, sign, sure = .95, brand) => ({ name, sign, kind: sign, sure, brand, at: [name.length, 0] }), row = { use: "commercial", size: 2500, height: 7 };
  const shops = [at("Big Burger", "food", .99, "Big Burger"), at("Taco Corner", "food"), at("Joy Garden 樂園", "food"), at("Blue Bicycle", "shop", .8), at("Nails by Ann", "care", .7)];
  const main = picked => boards(row, shops, picked).filter(board => board.main).map(({ text, at }) => [text, at[0]]);
  assert.deepEqual(main(), [], "no shop has the building for itself");
  assert.equal(boards(row, shops).length, 3);
  assert.deepEqual(main("Blue Bicycle"), [["Blue Bicycle", 12]], "the sign hangs where the shop is");
  assert.deepEqual(main("Nails by Ann"), [["Nails by Ann", 12]]);
  assert.deepEqual(main("Joy Garden 樂園"), [["Joy Garden", 13]], "the clay letters write the part that they can");
  assert.deepEqual(boards(row, shops, "Blue Bicycle").map(({ text }) => text), ["Blue Bicycle", "Big Burger", "Taco Corner"]);
  assert.deepEqual(main("Somewhere else"), []);
  assert.deepEqual(boards({ use: "house", size: 200 }, shops, "Blue Bicycle"), [], "never on a home");
});

test("a company gets its own logo, and nobody else gets it", () => {
  const fuel = (name, brand, wikidata) => logoOf({ name, brand, wikidata, sign: "fuel" });
  assert.equal(fuel("76"), "76");
  assert.equal(fuel("Panjabi Corp", "76", "Q1658320"), "76", "the map knows the brand of a station with another name");
  assert.deepEqual([fuel("Mobil", "Exxon & Mobil Stations"), fuel("Exxon", "Exxon & Mobil Stations")], ["mobil", "exxon"]);
  assert.equal(logoOf({ name: "マクドナルド", brand: "マクドナルド", wikidata: "Q38076", sign: "food" }), "mcdonalds", "in every language");
  for (const [name, sign, key] of [["McDonald’s", "food", "mcdonalds"], ["7-ELEVEN", "groceries", "seveneleven"], ["AT&T", "shop", "att"], ["U.S. Bank", "bank", "usbank"], ["Chick-fil-A", "food", "chickfila"], ["Lowe's Home Improvement", "shop", "lowes"]])
    assert.equal(logoOf({ name, sign }), key);
  assert.equal(logoOf({ name: "Wells Fargo Bank", brand: "Wells Fargo Center", sign: "bank" }), "wellsfargo");
  for (const [name, sign, brand] of [["Shell Vacations Club", "hotel", "Shell"], ["Target Practice", "shop"], ["Apple Montessori", "school", "Apple"], ["Applebee's Grill", "food", "Applebee's"], ["Metro by T-Mobile", "shop", "Metro by T-Mobile"], ["Citizens Bank", "bank", "Citizens Bank"], ["Subway", "train"], ["", "food"]])
    assert.equal(logoOf({ name, brand, sign }), undefined, name);

  const station = shop({ props: onMap("Panjabi Corp", "gas_station", { confidence: .95, brand: '{"wikidata": "Q1658320", "names": {"primary": "76"}}' }) });
  const old = shop({ props: onMap("Chevron", "gas_station", { confidence: .9, brand: '{"names": {"primary": "Chevron"}}' }) });
  assert.deepEqual(boards({ use: "retail", size: 200 }, [station, old]), [{ text: "76", sign: "fuel", logo: "76", main: true }], "a gas station has one brand");
  assert.equal(known("retail", [station]), "76", "the base says the same as the sign");
});

test("a logo stands in clay in its own colors, and an app can do without", async () => {
  for (const [key, [width, ...layers]] of Object.entries(LOGOS)) for (const [color, rings] of layers) {
    assert.match(color, /^#[0-9a-f]{6}$/, key);
    for (const ring of rings.split(",")) {
      const at = ring.split(" ").map(Number);
      assert(at.length >= 6 && at.length % 2 === 0 && at.every((n, i) => Number.isInteger(n) && Math.abs(n) <= (i % 2 ? 100 : width / 2) + 1), key);
    }
  }
  const station = lot({ building: "retail", height: "5" }, 24, 14, { name: "76", boards: [{ text: "76", sign: "fuel", logo: "76", main: true }, { text: "Starbucks", sign: "coffee", logo: "starbucks", at: [6, -7] }] });
  const dark = { light: () => [] }; // no light: it changes no color
  const colors = async look => new Set((await mold({ place: station, look }, undefined, dark)).mesh.pieces.filter(piece => /sign|logo/.test(piece[7])).map(([color]) => color));
  const [real, letters, painted] = await Promise.all([undefined, { sign: { logo: false } }, { sign: { color: "#c96fa0" } }].map(colors));
  for (const [color] of [...LOGOS[76].slice(1), ...LOGOS.starbucks.slice(1)]) assert(real.has(color), `${color} is on the signs`);
  assert(!letters.has(LOGOS[76][1][0]) && !letters.has(LOGOS.starbucks[1][0]), "letters in place of both logos");
  assert(!painted.has(LOGOS[76][1][0]) && painted.has(LOGOS.starbucks[1][0]), "a color of your own is for the big sign");
  assert.deepEqual(clean({ sign: { logo: false } }).sign, { logo: false });
  assert.deepEqual(clean({ sign: { logo: "yes", text: "A" } }).sign, { text: "A" });
});

test("the name stands on the clay building, and a person can change it or take it down", async () => {
  const store = lot({ building: "retail", height: "6" }, 40, 25, { name: "QFC", boards: [{ text: "QFC", sign: "groceries", main: true }, { text: "Starbucks", sign: "coffee", at: [8, -12] }] });
  const made = async (look, place = store) => {
    const clay = await moldClay({ place, look }), { scene } = await new GLTFLoader().parseAsync(await clay.toGLB(), "");
    let top = 0;
    scene.traverse(node => { if (node.isMesh) { node.geometry.computeBoundingBox(); top = node.geometry.boundingBox.max.y; } });
    return { top, names: clay.facts.fromMap.find(fact => /names? on the building/.test(fact)), none: clay.facts.fromMap.find(fact => /no sign|No name sign/.test(fact)) };
  };
  const [plain, bare, own, foreign] = await Promise.all([made(), made({ sign: false }), made({ sign: { text: "Joe's" } }), made(undefined, { ...store, boards: [{ text: "書店", sign: "books", main: true }] })]);
  assert.equal(plain.names, "The names on the building: QFC, Starbucks");
  assert(plain.top > bare.top + .15, "the sign stands on the roof");
  assert.equal(bare.names, undefined);
  assert.equal(own.names, "The names on the building: Joe's, Starbucks");
  assert.equal(foreign.names, undefined, "no sign is better than an empty one");
  assert.equal(foreign.top, bare.top);
  // a sign that is not there is never a riddle
  assert.equal(foreign.none, "A name that got no sign: 書店");
  assert.deepEqual([plain.none, bare.none], [undefined, undefined], "nothing to say when the signs hang, or when a person took them down");
  const unsure = { ...store, boards: [], shops: [{ name: "Corner Cafe", sign: "coffee", kind: "Cafe" }] };
  assert.equal((await made(undefined, unsure)).none, "No name sign. The map does not say clearly whose building this is");
  assert.equal((await made(undefined, { ...unsure, shops: [{ name: "Saint Mary", sign: "church", kind: "Church" }] })).none, undefined);
  const home = await made(undefined, { ...store, tags: { building: "house" } });
  assert.deepEqual([home.names, home.none], [undefined, undefined], "a home has no sign, and no word about it");
  // a long, low row of shops whose front goes in and out, with a line of trees along the street
  const row = lot({ building: "commercial", height: "6" }, 90, 18, {
    target: [[[[-45, -9], [-22, -9], [-22, -4], [-4, -4], [-4, -9], [12, -9], [12, -5], [30, -5], [30, -9], [45, -9], [45, 9], [-45, 9]]]],
    points: [-40, -30, -20, -10, 0, 10, 20, 30, 40].map(x => ({ kind: "tree", x, y: -14, tags: {} })),
  });
  const trees = clay => Number(clay.facts.fromMap.find(fact => /tree/.test(fact))?.split(" ")[0] || 0), names = [{ text: "Taco Corner", sign: "food", main: true, at: [20, -5] }, { text: "Big Burger", sign: "food", at: [-30, -5] }];
  const [signed, bareRow] = await Promise.all([names, []].map(boards => moldClay({ place: { ...row, boards } })));
  assert(signed.facts.fromMap.includes("The names on the building: Taco Corner, Big Burger"), "names that are longer than the wall pieces stand on the roof");
  assert(trees(signed) < trees(bareRow), "no tree stands in front of a name");
  assert.deepEqual(clean({ sign: { text: " A ".padEnd(90, "b"), color: "red" } }).sign, { text: `A ${"b".repeat(38)}` });
  assert.equal(clean({ sign: false }).sign, false);
});

test("a house number belongs to its building, and a typed one is found on its street", async () => {
  // one tile at 0°, 0°: a unit is about 0.6 m
  const at = (x, number, street) => ({ type: 1, props: { number, street, country: "US" }, geom: [[[x, 5]]] }), square = x => [[[x, -10], [x + 20, -10], [x + 20, 10], [x, 10], [x, -10]]];
  const tile = { extent: 4096, features: [at(4090, "12", "5TH AVE NE"), at(4060, "14", "5TH AVE NE"), at(4060, "12", "Main St")] };
  const source = { layer: async (theme, x, y) => (x === 8191 && y === 8192 ? tile : null) };
  const homes = await addresses(source, 0, 0, 100, [{ id: "a", polys: [square(-14)], middle: [-4, 0] }]);
  assert.deepEqual([...homes], [["a", { number: "12", street: "5th Ave NE", text: "12 5th Ave NE", country: "US" }]]);
  const found = await locate(source, { latitude: 0, longitude: 0, number: "14", street: "5th Avenue Northeast" });
  assert.equal(found.name, "14 5th Ave NE");
  assert(found.longitude < 0 && found.longitude > -0.001);
  assert.equal(await locate(source, { latitude: 0, longitude: 0, number: "99", street: "Main Street" }), null);
  assert.equal(sameStreet("Rungestraße"), sameStreet("Rungestr."));
});

test("a half-typed address becomes the ones close by, and only those", async () => {
  for (const [typed, street] of [["4", "4th Ave"], ["4th av", "4th Avenue"], ["fourth", "4th Ave"], ["45", "NE 45th St"], ["ne 45th s", "Northeast 45th Street"], ["148th n", "148th Ave NE"], ["main st oak", "Main Street Oakland CA"], ["Rungestr", "Rungestraße"]]) assert(becomes(typed, street), `${typed} -> ${street}`);
  for (const [typed, street] of [["main", "Old Main St"], ["st main", "Main St"], ["ma st", "Main St"], ["main st port", "Main Street Oakland CA"]]) assert(!becomes(typed, street), `${typed} -> ${street}`);
  // one tile at 0°, 0°: a unit is about 0.6 m
  const at = (x, number, street, more) => ({ type: 1, props: { number, street, country: "US", address_levels: '[{"value":"CA"},{"value":"OAKLAND"}]', ...more }, geom: [[[x, 5]]] });
  const tile = { extent: 4096, features: [at(3000, "12", "MAPLE AVE"), at(4000, "12", "Main St"), at(3990, "12", "Main St", { unit: "B" }), at(3900, "12", "Main St", { postal_city: "Alameda" }), at(4090, "120", "Main St"), at(4090, "12", "Old Main St")] };
  const source = { layer: async (theme, x, y) => (x === 8191 && y === 8192 ? tile : null) }, names = async (street, more) => (await nearby(source, { latitude: 0, longitude: 0, number: "12", street, ...more })).map(({ name, area }) => `${name}, ${area}`);
  assert.deepEqual(await names("ma"), ["12 Main St, Oakland, CA", "12 Main St, Alameda, CA", "12 Maple Ave, Oakland, CA"], "the closest first, and the flats of a house once");
  assert.deepEqual(await names("ma", { limit: 1 }), ["12 Main St, Oakland, CA"]);
  assert.deepEqual(await names("main street ala"), ["12 Main St, Alameda, CA"]);
  assert.deepEqual(await names("elm"), []);
  assert.equal((await names("", { limit: 9 })).length, 4, "the number alone finds every street");
  const [{ longitude }] = await nearby(source, { latitude: 0, longitude: 0, number: "12", street: "main" });
  assert(longitude < 0 && longitude > -0.001);
});

test("a typed address is written the way the search service knows it", () => {
  // while a person types, "s" can still become "street", and "rd" can't become anything else
  assert.deepEqual(["12 Broad s", "12 Broad st", "12 Broad rd", "12 Broad ne", "12 ne 8"].map(text => readAddress(text, true).street), ["Broad s", "Broad st", "Broad road", "Broad northeast", "northeast 8"]);
  assert.equal(readAddress("12 Broad st, Sea", true).street, "Broad street");
  assert.deepEqual(readAddress("12 5th ave ne, Seattle"), { number: "12", street: "5th avenue northeast", rest: "Seattle" });
  assert.equal(readAddress("7 St Johns Rd").street, "St Johns road");
  for (const text of ["Lincoln Elementary", "Rungestraße 12", "98101"]) assert.equal(readAddress(text), null);
});

test("a search sends no more than the words and a rough area, and explains itself when the service is down", async t => {
  const asked = [], point = (properties, longitude = -122.3) => ({ properties, geometry: { coordinates: [longitude, 47.6] } });
  const home = { state: "Washington", country: "United States", countrycode: "US" };
  let features = [
    point({ osm_key: "amenity", type: "house", name: "Lincoln Elementary", housenumber: "5", street: "Elm Street", city: "Seattle", ...home }),
    point({ osm_key: "amenity", type: "house", name: "Lincoln Elementary", housenumber: "5", street: "Elm Street", city: "Seattle", ...home }),
    point({ osm_key: "place", type: "city", name: "Lincoln", ...home }), point({ name: "Broken" }, "east"),
  ];
  t.mock.method(globalThis, "fetch", async (url, options) => { asked.push([new URL(url), options]); return Response.json({ features }); });
  assert.deepEqual(await findPlaces("Lincoln", { latitude: 47.61234, longitude: -122.31234 }), [
    { name: "Lincoln Elementary", kind: "place", area: "5 Elm Street, Seattle, Washington, United States", latitude: 47.6, longitude: -122.3 },
    { name: "Lincoln", kind: "town", area: "Washington, United States", latitude: 47.6, longitude: -122.3 },
  ]);
  const [[url, options]] = asked;
  assert.equal(url.origin, "https://photon.komoot.io");
  assert.deepEqual([url.searchParams.get("q"), url.searchParams.get("lat"), url.searchParams.get("lon")], ["Lincoln", "47.61", "-122.31"]);
  assert.deepEqual([options.credentials, options.referrerPolicy], ["omit", "no-referrer"]);
  features = [point({ osm_key: "building", type: "house", housenumber: "12", street: "5th Avenue Northeast", city: "Seattle", ...home })];
  assert.deepEqual((await findPlaces("12 5th Ave NE", { url: "https://search.example/api/" })).map(({ name, kind }) => [name, kind]), [["12 5th Avenue Northeast", "address"]]);
  assert.equal(asked.at(-1)[0].host, "search.example");
  assert.deepEqual(await findPlaces(" "), []);
  // a text that is too short to mean something goes nowhere while a person types
  const before = asked.length;
  for (const text of ["Li", "400", "400 N", "400 NE", "98101"]) assert.deepEqual(await findPlaces(text, { typing: true }), [], text);
  assert.equal(asked.length, before);
  await assert.rejects(findPlaces("400 Broad s", { typing: true, signal: AbortSignal.timeout(20) }), { name: "TimeoutError" });
  assert.equal(asked.length, before, "the next key comes before the pause is over");
  await findPlaces("400 Broad s", { typing: true });
  assert.equal(asked[before][0].searchParams.get("q"), "400 Broad s");
  // a street without the house does not hide behind a house of the same number in another town
  features = [point({ osm_key: "highway", type: "street", name: "Broad Street", city: "Seattle", ...home }), point({ osm_key: "building", type: "house", housenumber: "400", street: "Broad Street", city: "Tacoma", ...home })];
  assert.deepEqual((await findPlaces("400 Broad St")).map(({ name, area }) => `${name}, ${area}`), ["400 Broad Street, Tacoma, Washington, United States", "Broad Street, Seattle, Washington, United States"]);
  // a bridge is a place to stand on, and no street to look along
  features = [point({ osm_key: "highway", type: "street", name: "Aurora Bridge", city: "Seattle", ...home }), point({ osm_key: "highway", type: "street", name: "Bridge Street", city: "Seattle", ...home })];
  assert.deepEqual((await findPlaces("bridge")).map(({ name, kind }) => [name, kind]), [["Aurora Bridge", "place"], ["Bridge Street", "street"]]);
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
  await assert.rejects(findPlaces("Lincoln"), { code: "search" });
  await assert.rejects(findPlaces("Lincoln", { signal: AbortSignal.abort() }), { name: "AbortError" });
});

test("with a Mapbox token, addresses come from Mapbox, and names and gaps from the other service", async t => {
  const asked = [], feature = (name, feature_type, coordinates = [-122.35, 47.62]) => ({ geometry: { type: "Point", coordinates }, properties: { name, feature_type, place_formatted: "Seattle, Washington 98109, United States" } });
  let answer = () => Response.json({ features: [feature("400 Broad Street", "address"), feature("400 Broad Street", "address"), feature("Broad Street", "street"), feature("Broken", "address", [])] });
  t.mock.method(globalThis, "fetch", async (url, options) => { asked.push([new URL(url), options]); return asked.at(-1)[0].host === "api.mapbox.com" ? answer() : Response.json({ features: [] }); });
  const hosts = () => asked.splice(0).map(([{ host }]) => host), found = { name: "400 Broad Street", kind: "address", area: "Seattle, Washington 98109, United States", latitude: 47.62, longitude: -122.35 };
  assert.deepEqual(await findPlaces("400 Broad; st", { mapbox: "pk.a.b", typing: true }), [found, { ...found, name: "Broad Street", kind: "street" }]);
  const [[url, options]] = asked, sent = name => url.searchParams.get(name);
  assert.deepEqual([sent("q"), sent("proximity"), sent("access_token"), sent("types")], ["400 Broad st", "ip", "pk.a.b", "address,street"]);
  assert.deepEqual([options.credentials, options.referrerPolicy], ["omit", "origin"], "a token that is tied to a site needs the name of the site");
  assert.deepEqual(hosts(), ["api.mapbox.com"]);
  // a house number alone is enough for Mapbox, and never goes to the other service while a person types
  await findPlaces("400", { mapbox: "pk.a.b", typing: true });
  assert.deepEqual(hosts(), ["api.mapbox.com"]);
  await findPlaces("40", { mapbox: "pk.a.b", typing: true });
  assert.deepEqual(hosts(), []);
  await findPlaces("400 Broad St", { mapbox: "pk.a.b", latitude: 47.61234, longitude: -122.31234 });
  assert.equal(asked[0][0].searchParams.get("proximity"), "-122.31,47.61", "a rough area, not where a person stands");
  assert.deepEqual(hosts(), ["api.mapbox.com"]);
  await findPlaces("Lincoln", { mapbox: "pk.a.b" });
  assert.deepEqual(hosts(), ["photon.komoot.io"]);
  for (const trouble of [() => new Response("", { status: 403 }), () => Response.json({ features: [] })]) {
    answer = trouble;
    await findPlaces("400", { mapbox: "pk.a.b", typing: true });
    assert.deepEqual(hosts(), ["api.mapbox.com"]);
    await findPlaces("400 Broad St", { mapbox: "pk.a.b" });
    assert.deepEqual([...new Set(hosts())], ["api.mapbox.com", "photon.komoot.io"]);
  }
});

/** Map data for one building of `w` by `d` meters, with a street in front. */
const lot = (tags, w, d, more = {}) => {
  const ring = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  return { id: "lot", tags, lat: 0, lon: 0, radius: Math.hypot(w, d) * .9, front: [0, -1], ground: "green", target: [[ring]], buildings: [], areas: [], points: [], parts: [], ...more,
    roads: [{ kind: "residential", width: 6, line: [[-60, -d / 2 - 12], [60, -d / 2 - 12]] }] };
};

test("a school looks like a school, and a home like a home", () => {
  const school = fromMap(lot({ building: "school" }, 60, 40)), home = fromMap(lot({ building: "house" }, 12, 16, { country: "US" }));
  assert.equal(school.type, "public");
  assert.match(school.front[0], /W.* D |D .*W/, "large windows and a double door");
  assert(school.garden.includes("flag"));
  assert.equal(home.type, "house");
  assert.notEqual(home.roof.form, "flat");
  assert.match(home.front[0], /G/, "a garage, where most homes have one");
  assert.doesNotMatch(fromMap(lot({ building: "house" }, 12, 16, { country: "DE" })).front[0], /g/i);
  assert.equal(fromMap(lot({ building: "yes", height: "5" }, 14, 16)).type, "house", "a small low building without a class is a home");
});

test("the base of a home shows its number and not its street", async () => {
  const home = lot({ building: "house" }, 12, 16, { name: "12 Elm Street", address: "12 Elm Street", number: "12", country: "US" });
  assert.equal((await moldClay({ place: home })).name, "12");
  assert.equal((await moldClay({ place: home, name: "Home" })).name, "Home");
  const { look } = await moldClay({ place: home, look: { front: ["d 3w", "3w"], door: { garage: "#4F6B57" } } });
  assert.deepEqual(look.front, ["d 3w", "3w"]);
  assert.equal(look.door.garage, "#4f6b57");
});

test("a map tile with places keeps only the facts that the maker needs", () => {
  const pbf = new PbfWriter(), keys = ["@name", "websites", "confidence"], words = ["Oriental Theatre", "https://example.com"];
  pbf.writeMessage(3, (_, layer) => {
    layer.writeVarintField(15, 2);
    layer.writeStringField(1, "place");
    layer.writeMessage(2, (_, feature) => { feature.writePackedVarint(2, [0, 0, 1, 1, 2, 2]); feature.writeVarintField(3, 1); feature.writePackedVarint(4, [9, 50, 34]); });
    for (const key of keys) layer.writeStringField(3, key);
    for (const word of words) layer.writeMessage(4, (_, value) => value.writeStringField(1, word));
    layer.writeMessage(4, (_, value) => value.writeDoubleField(3, .77));
    layer.writeVarintField(5, 4096);
  });
  assert.deepEqual(decodePlaces(pbf.finish()), { extent: 4096, features: [{ type: 1, props: { "@name": "Oriental Theatre", confidence: .77 }, geom: [[[25, 17]]] }] });
  assert.deepEqual(decodePlaces(null).features, []);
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
  const asked = new Set(["index.html", "clay-places.css", "clay-places.js"].flatMap(name =>
    [...file(`frontend/${name}`).matchAll(/["'`(](?:url\()?"?\.\/([\w-]+(?:\.\w+)?)/g)].map(([, part]) => part)));
  for (const part of asked) assert(PARTS.includes(part), `${part} is not in the site`);
  for (const part of PARTS) assert(fs.existsSync(new URL(`../frontend/${part}`, import.meta.url)), part);
});

test("a published page takes all its files from the folder of its own version", () => {
  const page = pageOf(file("frontend/index.html"), "abc123"), base = page.indexOf('<base href="./abc123/">');
  assert(base > 0 && base < page.indexOf("<link") && base < page.indexOf("<script"));
  for (const [, address] of page.matchAll(/(?:href|src)="([^"]+)"/g)) assert.match(address, /^(\.\/|https:\/\/)/, address);
  assert.match(page, /name="mapbox-token" content=""/);
  assert.match(pageOf(file("frontend/index.html"), "abc123", "pk.ab-1.c_2"), /name="mapbox-token" content="pk\.ab-1\.c_2"/);
  for (const token of ["sk.a.b", 'pk.a.b"><script>', "abc"]) assert.throws(() => pageOf(file("frontend/index.html"), "abc123", token), /public/);
  // an old page reads the newest version from the site with the same words
  const [, words] = file("frontend/clay-places.js").match(/page\.match\(\/(.+?)\/\)/);
  assert.equal(page.match(new RegExp(words))[1], "./abc123/");
});

test("a house front keeps every part that the page offers, and can be drawn", () => {
  for (const [name, front] of Object.entries(FRONTS)) {
    const look = clean({ type: "house", ...front });
    for (const part in front) {
      assert(part === "roof" || FRONT_PARTS.includes(part), part);
      assert.deepEqual(look[part], front[part], `${name}: ${part}`);
    }
    const kinds = drawFront(front).map(([kind, points]) => { assert(points.flat().every(Number.isFinite)); return kind; });
    assert(kinds.includes("roof") || kinds.includes("edge"));
    assert(kinds.includes("glass"));
    assert.equal(kinds.includes("garage"), /g/i.test(front.front[0]));
  }
});

test("a home can have two wall colors, stone, a narrow roof and a window that stands out", async () => {
  const box = (w, d) => [[[-w, -d], [w, -d], [w, d], [-w, d]]];
  const place = { id: "home", tags: { building: "house", height: "8" }, lat: 0, lon: 0, radius: 16, front: [0, -1], ground: "green", target: [box(4.6, 7)], buildings: [], parts: [], areas: [], roads: [], points: [] };
  const colors = { upper: "#ff0000", lower: "#00ff00", stone: "#0000ff", strip: "#ffff00", bay: "#ff00ff" };
  const seen = async look => {
    const { scene } = await new GLTFLoader().parseAsync(await (await moldClay({ place, name: "", look })).toGLB(), "");
    let geometry; scene.traverse(node => { geometry ||= node.geometry; });
    const { position, color } = geometry.attributes;
    return Object.fromEntries(Object.entries(colors).map(([name, hex]) => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) > 0), at = [];
      for (let i = 0; i < position.count; i++) {
        const c = [color.getX(i), color.getY(i), color.getZ(i)], top = Math.max(...c);
        if ([r, g, b].every((on, k) => on ? c[k] > top * .55 : c[k] < top * .3)) at.push([position.getX(i), position.getY(i), position.getZ(i)]);
      }
      return [name, at.length > 200 && { low: Math.min(...at.map(p => p[1])), high: Math.max(...at.map(p => p[1])), at }];
    }));
  };
  const all = await seen({ type: "house", floors: 2, front: ["G", "s - - s"], roof: { form: "hip", color: "#808080" }, wall: { color: colors.upper, base: { floors: 1, color: colors.lower } },
    piers: { color: colors.stone }, skirt: { floor: 1, color: colors.strip }, bays: [{ form: "box", at: .5, from: 2, width: .36, color: colors.bay }] });
  for (const name in colors) assert(all[name], `${name} is missing`);
  assert(all.lower.high < all.upper.high && all.lower.low < all.upper.low, "one color stands on the other");
  assert(all.stone.high <= all.strip.high, "the stone ends below the narrow roof");
  assert(all.bay.low > all.stone.low + .1, "the bay starts on the upper floor");
  // the stone stands only at the front, so it tells which way the front looks
  const [x, z] = [0, 2].map(k => all.stone.at.reduce((sum, p) => sum + p[k], 0) / all.stone.at.length), out = part => Math.max(...part.at.map(p => (p[0] * x + p[2] * z) / Math.hypot(x, z)));
  assert(out(all.bay) > out(all.upper) + .02, "the bay stands out from the wall");
});

// ---------- shapes that are not a box with a roof ----------
const kinds = (made, kind) => made.pieces.filter(piece => piece.kind === kind);
const topOf = pieces => pieces.reduce((top, { pos }) => { for (let i = 1; i < pos.length; i += 3) top = Math.max(top, pos[i]); return top; }, -Infinity);
const shaped = place => build({ areas: [], buildings: [], roads: [], points: [], parts: [], lat: 0, lon: 0, front: [0, -1], ground: "paved", ...place }, { name: "" });
const oval = (a, b, n = 28) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * 2 * Math.PI) * a, Math.sin(i / n * 2 * Math.PI) * b]);

test("curved roofs that the map draws without a height become shells that meet in a ridge", () => {
  // two shells on one base: each is two halves along a ridge, and the map says only "round" and which lies over which
  const half = (x0, x1, side, layer, more) => ({ id: "", tags: { building: "yes", "roof:shape": "round", layer: String(layer), ...more },
    rings: [[[x0, 0], [x1, 0], [x1 - 3, side * 8], [(x0 + x1) / 2, side * 11], [x0 + 3, side * 8]]] });
  const hall = more => ({ id: "hall", tags: { building: "public", "building:levels": "2" }, radius: 60, target: [[[[-45, -25], [45, -25], [45, 25], [-45, 25]]]],
    parts: [half(-30, 2, 1, 3, more), half(-30, 2, -1, 3, more), half(-2, 26, 1, 2, more), half(-2, 26, -1, 2, more)] });
  const made = shaped(hall()), roofs = kinds(made, "roof");
  assert.equal(roofs.length, 4);
  assert(roofs.every(roof => roof.color === "#f6ecdb"), "a shell with no color on the map is pale");
  const tops = roofs.map(roof => topOf([roof])).sort((a, b) => a - b), base = topOf(kinds(made, "wall"));
  assert(tops[0] > base + .15, "a shell is about as tall as it is wide");
  assert(tops[1] - tops[0] < .02 && tops[3] - tops[2] < .02, "the two halves of a shell meet at one height");
  assert(tops[3] > tops[1] + .03, "the shell that the map puts on top is the taller one");
  assert.equal(kinds(made, "frame").length, 0, "the base under the shells stays plain");
  assert(kinds(made, "pane").length > 0, "the open end of a shell is closed with glass");
  assert(made.guess.includes("How high the curved roofs are. The map has their outlines, but no heights"));
  // with heights on the map, they are ordinary roofs
  const sized = shaped(hall({ height: "20", "roof:height": "8" }));
  assert(!sized.guess.some(line => /curved roofs/.test(line)));
  assert(kinds(sized, "frame").length > 0);
});

test("parts with heights win over an outline that has none", () => {
  const box = (r, x = 0, y = 0) => [[[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]];
  const part = (rings, tags) => ({ id: "", tags: { building: "yes", ...tags }, rings });
  const tomb = { id: "tomb", tags: { building: "public" }, radius: 50, target: [box(30)],
    parts: [part(box(30), { height: "8" }), part(box(14), { height: "30" }), part(box(8), { min_height: "30", height: "55", "roof:shape": "dome", "roof:height": "20" }), part(box(3, 26, 26), { height: "40" })] };
  const made = shaped(tomb);
  assert(made.real.includes("Heights, from 8 m to 55 m"), made.real.join(" | "));
  assert(!made.guess.some(line => /^Height\./.test(line)));
  const outline = made.pieces.find(piece => piece.kind === "plinth"), walls = kinds(made, "wall").map(wall => topOf([wall])).sort((a, b) => a - b);
  assert(outline && walls[0] < walls[walls.length - 1] * .35, "the outline is only the floor under the parts");
  // a few small parts do not speak for the whole outline
  const yard = shaped({ ...tomb, parts: tomb.parts.slice(3) });
  assert(yard.guess.some(line => /^Height\./.test(line)));
});

test("a stadium that the map draws as one outline is a bowl with seats around a field", async () => {
  const ground = { id: "ground", tags: { building: "public", leisure: "stadium", height: "40" }, radius: 150, target: [[oval(130, 110), oval(70, 50)]] };
  assert(arena(ground));
  assert(!arena({ ...ground, tags: { ...ground.tags, "roof:shape": "dome" } }), "a dome is not an open bowl");
  assert(!arena({ ...ground, target: [[oval(30, 25)]] }), "a small hall is not");
  assert(arena({ ...ground, target: [[oval(130, 110)]] }), "a large round outline is, with or without the opening in its roof");
  assert(!arena({ ...ground, tags: { building: "public" } }));
  const made = shaped(ground), seats = kinds(made, "seats"), rim = topOf(kinds(made, "wall"));
  assert.equal(seats.length, 1);
  assert.equal(kinds(made, "field").length, 2, "the field is mown in two greens");
  assert.equal(kinds(made, "frame").length, 0, "a bowl has no house windows");
  assert(rim < .3, `the rim is ${rim.toFixed(2)} high, low enough to look into the bowl`);
  assert(topOf(seats) < rim && topOf(seats) > rim - .06 && topOf(kinds(made, "field")) < .08, "the seats step down from the rim to the field");
  assert(made.guess.includes("The seats and the field. The map has only the outline of the stadium"));
  // with no parts on the map, it is still built from the map, and a look card does not turn it into a block
  const clay = await moldClay({ place: { ...ground, areas: [], buildings: [], roads: [], points: [], parts: [], lat: 0, lon: 0 }, name: "", look: { type: "office", floors: 9 } });
  assert(clay.mapped);
  assert.equal(mapTags({ class: "stadium", subtype: "entertainment", level: 3 }).leisure, "stadium");
  assert.deepEqual([mapTags({ subtype: "entertainment", level: 3 }).layer, mapTags({ subtype: "entertainment" }).leisure], ["3", undefined]);
});

test("a monument has arched openings and no awnings, and a building that is all roof has no walls", () => {
  const ring = [[-30, -20], [30, -20], [30, 20], [-30, 20]];
  const poi = (x, tags) => ({ kind: "poi", x, y: 0, name: "", sure: .9, tags });
  const shops = [poi(-10, { shop: "yes" }), poi(10, { amenity: "restaurant" })], marks = [poi(-5, { office: "historic_site" }), poi(5, { office: "monument" })];
  const ruin = points => ({ id: "ruin", tags: { building: "public", height: "20" }, radius: 45, target: [[ring]], points,
    roads: [{ kind: "residential", width: 6, line: [[-60, -32], [60, -32]] }], parts: [{ id: "", tags: { building: "yes", height: "20" }, rings: [ring] }, { id: "", tags: { building: "yes", height: "12" }, rings: [[[-30, -20], [0, -20], [0, 20], [-30, 20]]] }] });
  assert(landmark(ruin([...shops, ...marks])));
  assert(!landmark(ruin([...shops, marks[0]])), "one entry is not enough");
  assert(!landmark(ruin([...shops, ...marks, poi(0, { shop: "yes" })])), "nor are fewer entries than shops");
  assert(!landmark(ruin([...shops, ...marks.map(mark => ({ ...mark, x: 200 }))])), "nor entries next door");
  const plain = shaped(ruin(shops)), famed = shaped(ruin([...shops, ...marks]));
  assert(kinds(plain, "awning").length > 0 && kinds(famed, "awning").length === 0);
  assert(kinds(famed, "frame").length > 0, "it keeps its openings");
  // a glass pyramid: the roof is as high as the building
  const pyramid = { building: "public", height: "21", "roof:shape": "pyramidal", "roof:height": "21", "roof:material": "glass" };
  assert(allRoof(pyramid) && !allRoof({ ...pyramid, "roof:height": "6" }) && !allRoof({ ...pyramid, "roof:shape": "flat" }));
  const made = shaped({ id: "pyramid", tags: pyramid, radius: 33, target: [[[[-17, -17], [17, -17], [17, 17], [-17, 17]]]] }), roof = kinds(made, "roof");
  assert.equal(roof[0].color, "#a5cfdc");
  const low = Math.min(...Array.from({ length: roof[0].pos.length / 3 }, (_, i) => roof[0].pos[i * 3 + 1]));
  assert(topOf(roof) > .6 && low < .1, `the roof goes from ${low.toFixed(2)} to ${topOf(roof).toFixed(2)}: it starts at the ground`);
  assert.equal(kinds(made, "frame").length + kinds(made, "door").length, 0);
});

test("a stadium owns its field, its stands and the roof over its seats", async () => {
  // one tile west of 0°, 0°: a unit is about 0.6 m. The person stands on the field, which is a hole in the outline
  const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  const shape = (id, props, ...rings) => ({ type: 3, props: { id, ...props }, geom: rings });
  const buildings = { extent: 4096, features: [
    shape("ground", { class: "stadium", subtype: "entertainment", height: 21 }, box(3600, 100, 4000, 500), box(3700, 200, 3900, 400).reverse()),
    shape("stand", { height: 18, roof_shape: "skillion", roof_height: 15, roof_direction: 180 }, box(3710, 210, 3890, 250)),
    shape("hut", {}, box(3720, 380, 3730, 390)),
    shape("cover", { class: "roof", height: 30 }, box(3960, 150, 4040, 450)),
    shape("shop", { height: 6 }, box(3300, 100, 3400, 200)),
  ] };
  const places = { extent: 4096, features: [{ type: 1, props: onMap("The Ballpark", "stadium_arena"), geom: [[[3790, 310]]] }] };
  const source = { layer: async (theme, x, y, name) => (x !== 8191 || y !== 8192 ? null : name === "building" ? buildings : name === "place" ? places : null) };
  const [lat, lon] = toLatLon((8191 + 3800 / 4096) / 16384, (8192 + 300 / 4096) / 16384);
  const { list } = await closest(source, lat, lon, { accuracy: 0, reach: 200 });
  assert.deepEqual(list.map(({ id }) => id), ["ground", "shop"], "the stands and the roof are not buildings of their own");
  assert.equal(list[0].distance, 0, "a person on the field is in the stadium");
  assert.deepEqual(list[0].stands.map(({ id }) => id).sort(), ["cover", "hut", "stand"]);
  assert.deepEqual((await inside(source, lat, lon, 200, list)).get("ground").map(({ name }) => name), ["The Ballpark"], "a place on the field belongs to the stadium");
  const place = await gather(source, lat, lon, list[0]);
  assert.deepEqual(place.parts.map(({ id, tags }) => [id, tags.building]), [["stand", "grandstand"], ["cover", "roof"]], "a hut with no height is left out");
  assert(!place.buildings.some(({ id }) => id !== "shop"));
});

test("a stadium with mapped stands gets rows of seats where the map has them", () => {
  const stand = (x0, y0, x1, y1, falls) => ({ id: "", tags: { building: "grandstand", height: "20", "roof:shape": "skillion", "roof:height": "17", "roof:direction": String(falls) },
    rings: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]] });
  const stands = [stand(-65, -48, 65, -22, 0), stand(-65, 22, 65, 48, 180), stand(-68, -22, -40, 22, 90), stand(40, -22, 68, 22, 270)];
  const ground = { id: "park", tags: { building: "public", leisure: "stadium", height: "21" }, radius: 150, target: [[oval(130, 110), oval(70, 50)]] };
  const made = shaped({ ...ground, parts: stands }), slopes = kinds(made, "roof");
  assert.equal(kinds(made, "seats").length, 0, "no ring of seats that the map does not have");
  assert.equal(slopes.length, 4);
  assert.equal(new Set(slopes.map(({ color }) => color)).size, 1, "all the seats have one color");
  assert.equal(kinds(made, "field").length, 2);
  assert.equal(kinds(made, "frame").length, 0);
  assert(made.real.includes("4 stands of seats, each with its slope") && made.guess.includes("The field, and the color of the seats"));
  // too few stands to be the seats of the stadium: the bowl is made as before
  assert.equal(kinds(shaped({ ...ground, parts: stands.slice(0, 2) }), "seats").length, 1);
  // a roof over the seats has air under it
  const bottom = piece => Math.min(...Array.from({ length: piece.pos.length / 3 }, (_, i) => piece.pos[i * 3 + 1]));
  const covered = shaped({ ...ground, parts: [...stands, { id: "", tags: { building: "roof", height: "50" }, rings: [[[40, -60], [110, -60], [110, 60], [40, 60]]] }] });
  const walls = kinds(covered, "wall"), cover = walls.sort((a, b) => bottom(b) - bottom(a))[0];
  assert.equal(walls.length, 6);
  assert(bottom(cover) > topOf(kinds(covered, "roof")), "the roof floats over the highest row of seats");
});

// ---------- big things that are not buildings ----------
/** A stand-in for the map around 0°, 0°. `layers`: lists of features by layer, in meters: x to the east, y to the north. */
const world = layers => {
  const zooms = { base: 13, buildings: 14, transportation: 14, places: 14 }, across = 40075016.7;
  return { layer: async (theme, x, y, name) => {
    const n = 2 ** zooms[theme], unit = across / n / 4096;
    const features = (layers[name] || []).map(({ type = 3, props, rings }) => ({ type, props, geom: rings.map(ring => ring.map(([e, u]) => [e / unit + (n / 2 - x) * 4096, -u / unit + (n / 2 - y) * 4096])) }));
    // like the real map: a tile holds only what touches it
    return { extent: 4096, features: features.filter(({ geom }) => [0, 1].every(k => geom.flat().some(p => p[k] >= 0) && geom.flat().some(p => p[k] <= 4096))) };
  } };
};
const flatBox = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const crossing = (id, name, kind, rings, more = {}) => ({ props: { id, subtype: "bridge", class: "bridge", "@name": name, source_tags: JSON.stringify({ man_made: "bridge", ...(kind && { "bridge:structure": kind }) }), ...more }, rings });

test("a bridge is found from its road and from the shore, and a footbridge without a name is not", async () => {
  const map = world({
    infrastructure: [
      crossing("long", "Harbor Bridge", "suspension", [flatBox(100, -10, 1300, 10)]),
      crossing("nameless", undefined, null, [flatBox(100, 60, 200, 64)]),
      crossing("short", "Duck Bridge", null, [flatBox(150, -60, 170, -56)]),
    ],
    building: [{ props: { id: "home", height: 6 }, rings: [flatBox(20, 20, 32, 30)] }],
  });
  const at = async (x, y) => bridges(map, ...toLatLon(.5 + x / 40075016.7, .5 - y / 40075016.7));
  assert.deepEqual((await at(700, 0)).map(({ id, name, sight, distance }) => [id, name, sight, distance]), [["long", "Harbor Bridge", "bridge", 0]]);
  const [shore, ...others] = await at(40, 0);
  assert(shore.id === "long" && Math.abs(shore.distance - 60) < 2 && !others.length, "60 meters from its end");
  assert.deepEqual(await at(-200, 0), [], "too far away");
});

test("a bridge is molded as a bridge: towers and ropes for one kind, an arch for another, and no walls or windows", async () => {
  const water = [{ props: { id: "bay", subtype: "ocean" }, rings: [flatBox(200, -3000, 1200, 3000)] }];
  const made = {};
  for (const [kind, y] of [["suspension", 0], ["arch", 40], ["beam", 80]]) {
    const map = world({ infrastructure: [crossing(kind, "Harbor Bridge", kind, [flatBox(100, y - 10, 1300, y + 10)])], water }), here = toLatLon(.5 + 700 / 40075016.7, .5 - y / 40075016.7);
    const [bridge] = await bridges(map, ...here), place = await gatherBridge(map, ...here, bridge);
    assert.equal(place.form.sight, "bridge");
    assert(Math.abs(place.form.length - 1200) < 15 && Math.abs(place.form.width - 20) < 3, `${kind}: ${place.form.length} by ${place.form.width}`);
    assert(place.areas.some(area => area.kind === "water"), "the water below it is on the base");
    // plain data: an app can store it and mold it again
    made[kind] = shaped(JSON.parse(JSON.stringify(place)));
    for (const piece of made[kind].pieces) assert(piece.pos.length && piece.pos.every(Number.isFinite), `${kind}: ${piece.kind}`);
    assert(!kinds(made[kind], "wall").length && !kinds(made[kind], "window").length && !kinds(made[kind], "roof").length, `${kind} has no parts of a house`);
    assert(made[kind].guess.length, "what the map does not say is a guess");
  }
  const reach = place => topOf(place.pieces.filter(({ kind }) => !/tree|leaf|trunk|boat|sail/.test(kind)));
  assert(reach(made.suspension) > reach(made.beam) + .1, "towers stand over the road");
  const shapes = place => new Set(place.pieces.map(({ kind }) => kind));
  assert(shapes(made.suspension).size && [...shapes(made.suspension)].join() !== [...shapes(made.beam)].join());
});

test("a landmark made by hand stands at its real place, and takes the outline of the map with it", async () => {
  assert.equal(new Set(SIGHTS.map(({ id }) => id)).size, SIGHTS.length);
  for (const { name, at: [lat, lon] } of SIGHTS) {
    assert.deepEqual(sights(lat, lon).map(sight => [sight.name, sight.distance]), [[name, 0]]);
    const star = LANDMARKS.find(place => place.name === name);
    assert(star && star.latitude === lat && star.longitude === lon, `${name} is a star on the map`);
  }
  const eye = SIGHTS.find(({ name }) => name === "London Eye"), [lat, lon] = eye.at;
  assert.deepEqual(sights(lat + .01, lon), [], "1.1 km away it is not what a person means");
  assert.equal(sights(lat + .01, lon, "The London Eye")[0].id, eye.id, "but it is for a person who typed its name");
  assert.equal(sights(lat + .01, lon, "", eye.id)[0].id, eye.id, "and for one who picked it");
  const [sight] = sights(lat, lon);
  assert(under(sight, [[flatBox(-10, -10, 10, 10)]]) && !under(sight, [[flatBox(60, 60, 90, 90)]]));
  const place = await gatherSight(world({}), lat, lon, sight), made = shaped(JSON.parse(JSON.stringify(place)));
  assert.equal(place.form.sight, "wheel");
  assert(!kinds(made, "wall").length && !kinds(made, "roof").length);
  assert(topOf(made.pieces) > 1, "it is taller than its base is wide");
  assert.deepEqual(made.hand, ["The shape"]);
});

test("the name of a landmark never goes to the house next to it", () => {
  const house = { id: "house", distance: 186 }, bridge = { id: "bridge", sight: "bridge", distance: 38 }, tower = { id: "tower", distance: 0 };
  assert.equal(landmarkIn([house, bridge]), bridge, "a bridge that a person picked comes before a closer building");
  assert.equal(landmarkIn([tower, house]), tower, "a landmark can be a building");
  assert.equal(landmarkIn([house]), undefined);
  assert.equal(landmarkIn([]), undefined);
});

test("the sea around a bridge is water, also where its pieces overlap and where it is a nature reserve", async () => {
  // the map gives the bay and the ocean as two shapes. Their edges run a hair apart, and the reserve covers all of it
  const map = world({
    infrastructure: [crossing("long", "Harbor Bridge", "suspension", [flatBox(100, -10, 1300, 10)])],
    water: [{ props: { id: "bay", class: "bay" }, rings: [flatBox(200, -900, 1200, 900)] }, { props: { id: "sea", class: "ocean" }, rings: [flatBox(200.0004, -900, 1200, 900.0003)] }],
    land_use: [{ props: { id: "reserve", class: "nature_reserve", subtype: "protected" }, rings: [flatBox(-400, -900, 1800, 900)] }],
  });
  const here = toLatLon(.5 + 700 / 40075016.7, .5), [bridge] = await bridges(map, ...here), { areas } = await gatherBridge(map, ...here, bridge);
  const covers = (kind, x, y) => areas.filter(area => area.kind === kind && area.rings.filter(ring => ring.reduce((odd, [ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    return ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !odd : odd;
  }, false)).length % 2).length;
  for (const spot of [[0, 100], [-300, -200], [300, 250]]) assert.deepEqual([covers("water", ...spot), covers("green", ...spot)], [1, 0], `sea at ${spot}`);
  assert.deepEqual([covers("water", 560, 0), covers("green", 560, 0)], [0, 1], "and the shore stays green");
});

test("a famous landmark is found by the start of its name, and nothing is sent", () => {
  const names = (text, options) => findLandmarks(text, options).map(({ name }) => name);
  assert.deepEqual(names("golden g"), ["Golden Gate Bridge"]);
  assert.deepEqual(names("the golden gate"), ["Golden Gate Bridge"]);
  assert.deepEqual(names("OPERA"), ["Sydney Opera House"]);
  assert.deepEqual(names("oresund"), ["Øresund Bridge"]);
  assert.deepEqual(names("i-90"), ["Lacey V. Murrow Memorial Bridge"]);
  assert.equal(names("bridge", { limit: 5 }).length, 5);
  for (const text of ["", "go", "olden gate", "400 broad st"]) assert.deepEqual(names(text), [], text);
  assert.equal(new Set(LANDMARKS.map(({ name }) => name)).size, LANDMARKS.length);
  for (const { name, kind, area, latitude, longitude } of LANDMARKS) assert(name && area && kind === "landmark" && Math.abs(latitude) < 85 && Math.abs(longitude) < 180, name);
});
