// Real shapes from laser scans: the finder of surveys, the reader, the cutter, the check against the map, and the maker.
// The survey here is made up (see fixtures/house.mjs). No test asks a real store.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import * as places from "nearby3d/places";
import { build } from "../frontend/lib/clay/maker/build.js";
import { agrees, calm, topOf } from "../frontend/lib/clay/maker/relief.js";
import { chart, frame, MOST, projection, readSurvey, THIN } from "../frontend/lib/clay/maker/survey.js";
import { inRegions, isTower, rankSurveys, readScan, surveysAt, unfit, unpackSurveys } from "../frontend/lib/clay/scan.js";
import * as surveys from "../frontend/lib/clay/surveys.js";
import worker from "../frontend/lib/clay/built/scan.js";
import { mold } from "../frontend/lib/clay/built/maker.js";
import { yearOf } from "../scripts/build-scans.mjs";
import { box, bytes, ept, home, lat, laz, lon, measured, MX, MY, store, STORE, unpack } from "./fixtures/house.mjs";

const file = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const span = (ring, k) => [Math.min(...ring.map(p => p[k])), Math.max(...ring.map(p => p[k]))];

// ---------- which survey ----------
test("the newest survey that holds a position is asked first, and one that only comes close after it", () => {
  const square = (x, y, size) => `${x} ${y} ${size} 0 0 ${size} ${-size} 0`;
  const list = unpackSurveys({ GRID: 50, LOOSE: 0.03, usgs: [`Old_2009|2009|${square(-6100, 2350, 40)}`, `New_B23|2023|${square(-6100, 2350, 40)}`, `Far_2020|2020|${square(-5000, 2000, 40)}`, `Undated|0|${square(-6100, 2350, 40)}`].join("\n"),
    noaa: [`geoid18/77|2024|${square(-6126, 2350, 40)};${square(-6000, 2350, 5)}`, `geoid18/78|2016|${square(-6090, 2360, 10)}`].join("\n") });
  assert.equal(list.all.length, 6);
  const found = rankSurveys(list, 47.3, -121.7); // step 2365 north and -6085 east: in four of the squares, and one step east of survey 77
  assert.deepEqual(found.map(survey => survey.name), ["New_B23", "geoid18/78", "Old_2009", "Undated", "geoid18/77"], "inside before close, new before old, no year last");
  assert.deepEqual(found[0], { store: "USGS", name: "New_B23", year: 2023, address: "https://usgs-lidar-public.s3.us-west-2.amazonaws.com/New_B23" });
  assert.equal(found[1].address, "https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/entwine/geoid18/78");
  // an outline in the list is rough, so a survey still counts two steps outside it, and no more
  assert(rankSurveys(list, 47.3, -121.68).some(survey => survey.name === "geoid18/77"));
  assert(!rankSurveys(list, 47.3, -121.66).some(survey => survey.name === "geoid18/77"));
  assert.deepEqual(rankSurveys(list, 44, -121.7), [], "far from every outline");
  // the page may ask the stores, and nothing else
  const policy = file("frontend/index.html").match(/connect-src ([^;]+)/)[1].split(" ");
  for (const { address } of found) assert(policy.includes(new URL(address).origin), `${address} is not in the page's policy`);
});

test("the list of surveys covers the USA, and a place outside it loads nothing", async () => {
  const list = unpackSurveys(surveys);
  assert(list.all.filter(survey => survey.store === "USGS").length > 2000 && list.all.filter(survey => survey.store === "NOAA").length > 900);
  for (const { name, year, box: [west, south, east, north] } of list.all) {
    assert(inRegions(west / surveys.GRID, south / surveys.GRID, east / surveys.GRID, north / surveys.GRID), `${name} lies outside the boxes where the reader looks`);
    assert(year === 0 || (year > 1995 && year < 2040), `${name}: ${year}`);
  }
  assert(list.all.filter(survey => !survey.year).length < 10, "nearly every survey tells its year");
  const seattle = await surveysAt(47.6205, -122.3493), names = seattle.map(survey => survey.name);
  assert(names.includes("WA_KingCo_1_2021") && names.includes("geoid18/8588"), names.join(" "));
  assert.match(seattle[0].address, /^https:\/\/(usgs-lidar-public\.s3\.us-west-2|noaa-nos-coastal-lidar-pds\.s3)\.amazonaws\.com\//);
  assert((await surveysAt(39.0937, -94.4155)).length > 0, "Missouri");
  assert.deepEqual(await surveysAt(60.1699, 24.9384), [], "Helsinki");
  assert.deepEqual(await surveysAt(-33.8568, 151.2153), [], "Sydney");
  assert.deepEqual(await readScan(places.helsinkiCathedral), { scan: null, why: "no-survey", tried: [], bytes: 0 });
});

test("a tower keeps the shape of the map, and a station with a clock tower or a wide hall does not count as one", () => {
  // the ground of each is given by its outline, in metres
  const at = (w, d, tags, parts = []) => ({ id: "x", tags, target: [box(w / 2, d / 2)], parts });
  assert.equal(unfit(at(38, 38, { building: "office", height: "201" })), "tower", "an office tower of 201 m on 38 m");
  assert.equal(unfit(at(70, 68, { building: "office", "building:levels": "4" }, [{ tags: { height: "286" } }, { tags: { height: "160" } }, { tags: {} }])), "tower", "the height of its tallest part counts");
  assert.equal(unfit(at(25, 25, { building: "apartments", "building:levels": "20" })), "tower", "20 floors on 25 m, with no height on the map");
  assert.equal(unfit(at(45, 45, { building: "train_station", height: "60" }, [{ tags: { height: "74" } }])), null, "a clock tower of 74 m on a station that is 45 m wide");
  assert.equal(unfit(at(66, 66, { building: "public", height: "51.4" })), null, "a city hall that is wider than it is high");
  assert.equal(unfit(at(20, 20, { building: "apartments", height: "45" })), null, "under 50 m");
  assert.equal(unfit(at(14, 8, { building: "house", height: "8" })), null);
  assert.equal(unfit({ ...at(38, 38, { height: "201" }), crafted: true }), "ready-made");
  // a yard inside the outline is no ground
  const ring = { id: "x", tags: { height: "60" }, target: [[...box(20, 20), [[-17, -17], [17, -17], [17, 17], [-17, 17]]]], parts: [] };
  assert.equal(unfit(ring), "tower", "444 square metres of ground are 21 m wide");
  // where the map has no height, the scan tells
  assert.deepEqual([isTower(at(30, 30, {}), 120), isTower(at(30, 30, {}), 49), isTower(at(80, 80, {}), 120)], [true, false, false]);
});

test("a survey's name tells the year of its flight", () => {
  assert.equal(yearOf("WA_KingCo_1_2021"), 2021);
  assert.equal(yearOf("USGS_LPC_IL_4County_Cook_2017_LAS_2019"), 2017, "the flight, not the year when the files were made");
  assert.equal(yearOf("AL_11County_2_B23"), 2023);
  assert.equal(yearOf("IA_FullState"), 0);
  assert.equal(yearOf("ARRA-CA_GoldenGate_2010"), 2010);
});

test("a place that the map draws in three or more parts, a stadium, or a place that was made by hand gets no scan", () => {
  const part = height => ({ id: "", tags: height ? { height } : {}, rings: box(2, 2) });
  assert.equal(unfit(home), null);
  assert.equal(unfit(places.spaceNeedle), "ready-made");
  assert.equal(unfit({ ...home, parts: [part("30"), part("12"), part()] }), "detailed", "someone drew its shape by hand, in three parts");
  assert.equal(unfit({ ...home, parts: Array.from({ length: 20 }, () => part()) }), "detailed", "a villa in twenty parts, with no heights on the map");
  assert.equal(unfit({ ...home, parts: [part("30"), part()] }), null, "two parts tell little: a hospital tower that the map draws as two low blocks");
  assert.equal(unfit({ ...home, tags: { ...home.tags, leisure: "stadium" } }), "stadium", "the maker has a bowl of seats for it");
  assert.equal(unfit({ ...home, tags: { ...home.tags, leisure: "stadium" }, parts: Array.from({ length: 14 }, () => part("20")) }), "stadium");
});

// ---------- where a survey has its points ----------
test("a position becomes the numbers of a survey, in Web Mercator and in every UTM zone", () => {
  const utm = (zone, south) => ({ authority: "EPSG", horizontal: "0", wkt: `PROJCS["NAD83 / UTM zone ${zone}",GEOGCS["NAD83",DATUM["North_American_Datum_1983",SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",${zone * 6 - 183}],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",500000],PARAMETER["false_northing",${south ? 10000000 : 0}],UNIT["metre",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH]]` });
  // the right answers are from PROJ 9
  for (const [srs, at, right] of [
    [{ authority: "EPSG", horizontal: "3857" }, [47.6205, -122.3493], [-13619861.7749, 6043950.1839]],
    [utm(10), [47.6205, -122.3493], [548894.1127, 5274326.8736]],
    [utm(15), [39.0937, -94.4155], [377588.6212, 4328128.2769]],
    [utm(18), [40.783, -73.959], [587836.9196, 4515189.7063]],
    [utm(2, true), [-14.28, -170.7], [532357.7541, 8421285.8288]],
  ]) {
    const [x, y] = projection(srs)(...at);
    assert(Math.abs(x - right[0]) < 0.01 && Math.abs(y - right[1]) < 0.01, `${srs.wkt?.slice(8, 30) || "Web Mercator"}: ${x} ${y}`);
  }
  // NOAA writes a zone with its heights around it
  const noaa = { authority: "EPSG", horizontal: "3740", vertical: "5703", wkt: `COMPD_CS["NAD83(HARN) / UTM zone 10N + NAVD88 height",${utm(10).wkt},VERT_CS["NAVD88 height",VERT_DATUM["North American Vertical Datum 1988",2005],UNIT["metre",1],AXIS["Gravity-related height",UP]]]` };
  assert(Math.abs(projection(noaa)(47.6205, -122.3493)[0] - 548894.1127) < 0.01);
  for (const strange of [{}, { horizontal: "2926", wkt: 'PROJCS["NAD83 / Washington North (ftUS)",PROJECTION["Lambert_Conformal_Conic_2SP"],UNIT["US survey foot",0.3048006096012192]]' }, { wkt: utm(10).wkt.replace('UNIT["metre",1,', 'UNIT["US survey foot",0.3048006096012192,') }])
    assert.throws(() => projection(strange), { code: "projection" }, "a survey in feet, or in a projection that the reader does not know, is left alone");

  // the clay maker counts metres east and north. Web Mercator stretches them, and the grid of a UTM zone is turned a little against north
  const flat = frame(projection({ horizontal: "3857" }), 47.6205, -122.3493, 20), k = Math.cos(47.6205 * Math.PI / 180);
  assert(Math.abs(flat.per - 1 / k) < 1e-6 && Math.abs(flat.turn[0] - k) < 1e-6 && Math.abs(flat.turn[1]) < 1e-9 && Math.abs(flat.rx - 20 / k) < 1e-3);
  const zone = frame(projection(utm(10)), 47.6205, -122.3493, 20), [p, q, r, s] = zone.turn, angle = Math.atan2(q, p) * 180 / Math.PI;
  assert(Math.abs(zone.per - 1) < 0.001, `a metre is a metre: ${zone.per}`);
  assert(Math.abs(Math.abs(angle) - 0.4807) < 0.01 && Math.abs(p - s) < 0.005 && Math.abs(q + r) < 0.001, `east of the middle of its zone, the grid leans ${angle} degrees`);
  // 100 m east on the ground, in the numbers of the zone and back
  const [x0, y0] = projection(utm(10))(47.6205, -122.3493), [x1, y1] = projection(utm(10))(47.6205, -122.3493 + 100 / (111319.49 * k));
  assert(Math.abs(p * (x1 - x0) + q * (y1 - y0) - 100) < 0.1 && Math.abs(r * (x1 - x0) + s * (y1 - y0)) < 0.1);
});

test("the reader takes the finest boxes over a place first, and no box that lies somewhere else", async () => {
  // A survey of 1024 m. Its boxes hold 128 cells a side: the root has a point every 8 m, and each level below halves that
  const wide = { ...ept, bounds: [MX - 512, MY - 512, -412, MX + 512, MY + 512, 612] }, asked = [];
  // the house stands at the middle, where eight boxes of every level meet. Below the ground there are no points
  const under = (depth) => [0, 1].flatMap(dx => [0, 1].map(dy => `${depth}-${2 ** (depth - 1) - 1 + dx}-${2 ** (depth - 1) - 1 + dy}-${2 ** (depth - 1)}`));
  const pages = {
    "0-0-0-0": { "0-0-0-0": 16000, ...Object.fromEntries(under(1).map(key => [key, 16000])), ...Object.fromEntries(under(2).map(key => [key, 16000])), ...Object.fromEntries(under(3).map(key => [key, -1])), "3-0-0-4": 9000 },
    ...Object.fromEntries(under(3).map(key => [key, { [key]: 16000, ...Object.fromEntries(under(4).filter(child => child.split("-").slice(1, 3).every((v, i) => v >> 1 === +key.split("-")[i + 1])).map(child => [child, 12000])) }])),
  };
  const page = async key => { asked.push(key); return pages[key]; };
  const plan = await chart(wide, page, home), keys = plan.files.map(({ key }) => key).sort();
  assert.deepEqual(asked.sort(), ["0-0-0-0", ...under(3)].sort(), "only the pages over the place are read");
  assert(!keys.includes("3-0-0-4"), "a box at the far corner");
  assert(!keys.includes("0-0-0-0") && !keys.some(key => key[0] === "1"), "the wide boxes hold next to nothing of this place");
  assert.deepEqual(keys.filter(key => key[0] === "4"), under(4).sort(), "the boxes with no box below them come first");
  // 4 boxes of 64 m with 12000 points each: the place of 34 m gets a quarter of... its share of each
  const share = (17 * frame(projection(wide.srs), lat, lon, 17).per) ** 2 / 64 ** 2;
  assert(Math.abs(plan.files.find(({ key }) => key === under(4)[0]).share - share) < 0.001);
  assert(plan.here > 4 * 12000 * share && plan.read === plan.files.reduce((sum, { points }) => sum + points, 0));
  // with enough points in the finest boxes, their parents stay in the store
  const rich = await chart(wide, async key => Object.fromEntries(Object.entries(pages[key]).map(([k, v]) => [k, k[0] === "4" ? 200000 : v])), home);
  assert.deepEqual(rich.files.map(({ key }) => key).sort(), under(4).sort());
});

test("the reader takes a box that has smaller boxes under only a part of its ground", async () => {
  // The middle of this survey lies 64 m west and 32 m south of the house, so the house stands on the line between two boxes of 64 m
  const wide = { ...ept, bounds: [MX - 64 - 512, MY - 32 - 512, -412, MX - 64 + 512, MY - 32 + 512, 612] };
  // West of that line the survey has a box of 64 m, with points enough. East of it, the box of 128 m above holds all there is
  const pages = { "0-0-0-0": { "0-0-0-0": 16000, "1-1-1-1": 16000, "2-2-2-2": 16000, "3-4-4-4": -1 }, "3-4-4-4": { "3-4-4-4": 16000, "4-8-8-8": 200000 } };
  const plan = await chart(wide, async key => pages[key], home);
  assert.deepEqual(plan.files.map(({ key }) => key).sort(), ["3-4-4-4", "4-8-8-8"], "without the box of 128 m, the east half of the house has no points");
});

test("the points of a survey come out in metres east and north of the place", async () => {
  const { get, asked } = store(), seen = [];
  const { points, files, read, here } = await readSurvey(home, STORE, { get, unpack, note: step => seen.push(step) });
  assert.deepEqual(asked, ["ept.json", "ept-hierarchy/0-0-0-0.json", "ept-data/0-0-0-0.laz"]);
  assert.deepEqual([files, read, seen], [1, 10061, [{ files: 1, of: 1 }]]);
  assert(here > THIN * 34 * 34, "by the survey's own count");
  const rows = Array.from({ length: points.length / 6 }, (_, i) => [...points.subarray(i * 6, i * 6 + 6)]);
  assert(rows.length > 5500 && rows.length < 6500, `only the points on the place are kept: ${rows.length}`);
  assert(rows.every(([x, y]) => Math.abs(x) < 17.1 && Math.abs(y) < 17.1));
  assert(rows.every(([, , z]) => z < 110), "a point that the survey marked as not to be used is left out");
  // the house is 14 m by 8 m on the ground, though the survey counts in stretched numbers
  const roof = rows.filter(([, , , kind]) => kind === 6);
  assert(Math.abs(Math.max(...roof.map(([x]) => x)) - 7) < 0.4 && Math.abs(Math.min(...roof.map(([, y]) => y)) + 4) < 0.4);
  assert(Math.abs(Math.max(...roof.map(([, , z]) => z)) - 108) < 0.3);
  assert(rows.some(([, , , kind, echo, echoes]) => kind === 5 && echo === 3 && echoes === 3), "a tree gives many echoes");
  assert(rows.filter(([, , , kind]) => kind === 2).every(([, , z, , echo, echoes]) => Math.abs(z - 100) < 0.2 && echo === 1 && echoes === 1));
});

test("a survey with no points on the place, with too few, or with too many, says so before a file of points is read", async () => {
  const fails = async (code, pages, place = home, head = ept) => {
    const { get, asked } = store(pages, head);
    await assert.rejects(readSurvey(place, STORE, { get, unpack }), { code });
    assert(!asked.some(name => name.endsWith(".laz")), `${code}: ${asked}`);
  };
  await fails("outside", undefined, { ...home, lat: lat + 0.01 });
  await fails("thin", { "0-0-0-0": { "0-0-0-0": 3000 } });
  await fails("large", { "0-0-0-0": { "0-0-0-0": MOST + 1 } });
  await fails("survey", undefined, home, { points: 5 });
  await fails("projection", undefined, home, { ...ept, srs: { horizontal: "2926", wkt: 'PROJCS["feet",PROJECTION["Lambert_Conformal_Conic_2SP"]]' } });
  assert.throws(() => unpack(bytes(Buffer.from("not a survey file, and far too short to be one")), () => {}), /not a file of laser points/);
});

// ---------- the shape ----------
test("the points of a house become one piece with its roof, and the tree beside it", async () => {
  const scan = await measured(), [piece] = scan.parts;
  assert.equal(scan.parts.length, 1);
  const [west, east] = span(piece.rings[0], 0), [south, north] = span(piece.rings[0], 1);
  assert([west + 7, east - 7, south + 4, north - 4].every(off => Math.abs(off) < 0.3), `14 m by 8 m: ${[west, east, south, north]}`);
  assert(Math.abs(piece.hi - 8) < 0.3 && Math.abs(piece.lo - 5) < 0.5, `walls of 5 m and a ridge of 8 m: ${piece.lo} ${piece.hi}`);
  assert(Math.abs(scan.level - 100) < 0.2);
  assert.equal(scan.trees.length, 1);
  const [tree] = scan.trees;
  assert(Math.hypot(tree.x - 11, tree.y - 9) < 1.5 && tree.h > 6 && tree.h < 9.5, JSON.stringify(tree));
  assert(JSON.stringify(scan).length < 20000, "small enough to keep");
});

test("the eaves of a roof follow the main sides of a house, and such a roof runs level outside them", () => {
  // a house of 12 m by 8 m. A bay of 2 m stands 0.6 m out from its south wall
  const bay = [[-6, -4], [-1, -4], [-1, -4.6], [1, -4.6], [1, -4], [6, -4], [6, 4], [-6, 4]];
  const corners = (ring, tol) => calm(ring, tol).sort((a, b) => a - b).map(k => ring[k]);
  assert.deepEqual(corners(bay, 1), [[-6, -4], [6, -4], [6, 4], [-6, 4]], "a roof that climbs from each side of a bay has a bump at every bay");
  // a wing that stands 3 m out is a part of the house, with eaves of its own
  const wing = bay.map(([x, y]) => [x, y === -4.6 ? -7 : y]);
  assert.deepEqual(corners(wing, 1), wing);
  assert.deepEqual(corners(box(7, 4)[0], 1), box(7, 4)[0]);

  // the roof climbs from its four eaves at 1 in 2, from 3 m up to 4.5 m. The house lies at the left of each eave
  const lines = [[-6, -4, 6, -4], [6, -4, 6, 4], [6, 4, -6, 4], [-6, 4, -6, -4]], top = topOf({ grid: {}, roof: { eave: 3, pitch: 0.5, top: 4.5, lines } });
  assert.deepEqual([top(0, -4), top(0, -3), top(4, 0), top(0, 0)], [3, 3.5, 4, 4.5]);
  // an eave is a level line: over the bay, and where the roof hangs over its walls, the roof does not go on down
  assert.deepEqual([top(0, -4.6), top(7, 5), top(-6.4, 0)], [3, 3, 3]);
});

test("a scan that speaks against the map is not used", async () => {
  const scan = await measured(), right = agrees(home, scan);
  assert.deepEqual([right.ok, right.why, right.mapHeight], [true, "", 8]);
  assert(right.cover > 0.9 && right.cover < 1.05 && Math.abs(right.height - 8) < 0.4, JSON.stringify(right));
  assert.equal(agrees({ ...home, tags: { building: "house" } }, scan).ok, true, "the map often has no height");
  assert.equal(agrees({ ...home, tags: { building: "house", height: "11" } }, scan).ok, true, "a few metres never count");
  // the map says a tower, the laser saw a house: the tower came after the flight
  assert.equal(agrees({ ...home, tags: { building: "yes", height: "30" } }, scan).why, "low");
  // the map says a shed, the laser saw 8 m: trees over it, or another building
  assert.equal(agrees({ ...home, tags: { building: "yes", height: "2.5" } }, scan).why, "high");
  // a height with many decimals is a guess of a machine, and is often half of the real one
  assert.equal(agrees({ ...home, tags: { building: "yes", height: "2.4871" } }, scan).ok, true);
  // the outline is much larger than what stands there: the building is new
  const hall = { ...home, target: [box(16, 10)] };
  const wrong = agrees(hall, await measured(hall));
  assert.deepEqual([wrong.ok, wrong.why], [false, "empty"]);
  assert(wrong.cover > 0.1 && wrong.cover < 0.25, "a house of 112 square metres on an outline of 640");
});

test("the maker builds the measured shape, and says what the laser gave", async () => {
  const scan = { ...(await measured()), from: { store: "NOAA", name: "geoid18/1", year: 2019 } }, place = { ...home, points: [{ kind: "tree", x: -9, y: -8, tags: {} }] };
  const real = build({ ...place, scan }, { name: "" }), kinds = real.pieces.map(piece => piece.kind);
  const top = kind => Math.max(...real.pieces.filter(piece => piece.kind === kind).flatMap(piece => Array.from({ length: piece.pos.length / 3 }, (_, i) => piece.pos[i * 3 + 1])));
  assert.deepEqual(real.laser, ["The shape of the building, in 1 piece", "Heights, up to 8 m", "Proportions. It is as tall for its width as in life", "1 tree", "The year of the flight, 2019"]);
  assert.deepEqual(real.real, ["The building outline"], "the height and the tree of the map are not used");
  assert(!real.guess.some(fact => /Roof shape|Proportions/.test(fact)) && real.guess.includes("Windows: how many, and their style"), `${real.guess}`);
  assert(real.pieces.length > 10 && real.pieces.every(piece => piece.pos.every(Number.isFinite)));
  // The place is 16 m to its edge, and the clay is 1 to its edge. The ground lies at 0.03. The roof is a slab of clay that lies on the
  // measured roof, as on a mapped building: its top is at most 0.04 above the ridge
  const ridge = (top("roof") - 0.03) * 16;
  assert(ridge > 7.9 && ridge < 8.65, `a ridge at 8 m, under its slab: ${ridge}`);
  // the floor under the measured piece is a floor: it has no roof and no chimney of its own
  assert.deepEqual([kinds.filter(kind => kind === "roof").length, kinds.includes("chimney")], [1, false]);
  // The roof is one whole piece of clay, with no hole in it and no crumb beside it: its corners, edges and faces add up as on a ball
  const roof = real.pieces.find(piece => piece.kind === "roof"), count = roof.pos.length / 3, edges = new Set();
  for (let t = 0; t < roof.idx.length; t += 3) for (let k = 0; k < 3; k++) edges.add(Math.min(roof.idx[t + k], roof.idx[t + (k + 1) % 3]) * count + Math.max(roof.idx[t + k], roof.idx[t + (k + 1) % 3]));
  assert.equal(count - edges.size + roof.idx.length / 3, 2, "a roof with a hole gives 0, and one with a crumb gives 4");
  // a house fills the view at its size in life, so its door is as tall as a door
  const door = real.pieces.find(piece => piece.kind === "door"), heights = Array.from({ length: door.pos.length / 3 }, (_, i) => door.pos[i * 3 + 1]);
  const tall = (Math.max(...heights) - Math.min(...heights)) * 16;
  assert(tall > 2.3 && tall < 2.7, `a door of 2.5 m: ${tall}`);
  assert(kinds.includes("pane") && kinds.includes("door") && kinds.includes("trunk"));

  const { info } = await mold({ place: { ...place, scan }, look: { wall: { color: "#a34a3a" }, roof: { form: "flat" } }, rays: 2 });
  assert.deepEqual(info.credit.map(({ text }) => text), ["© OpenStreetMap contributors", "Overture Maps", "NOAA Digital Coast"]);
  assert.deepEqual(info.facts.measured, real.laser);
  assert.equal(info.mapped, true, "a look changes its colors and never its shape");
  assert(info.facts.fromMap.includes("The changes you made"));
  assert.deepEqual(info.place.scan.from, scan.from, "the shape stays with the place, so an app that keeps the place needs no second download");
  // a ready-made place keeps what was made by hand
  assert.deepEqual(build({ ...places.helsinginPystygrilli, scan }, { name: "" }).laser, []);
});

test("a scan that the maker cannot build never costs a person their place", async () => {
  const broken = { parts: [{ rings: null, hi: 5, lo: 5, size: 1 }], trees: [], from: { store: "USGS", name: "Made_Up_2021", year: 2021 } };
  const shapes = [], { info } = await mold({ place: { ...home, scan: broken }, rays: 2 }, shape => shapes.push(shape));
  assert.equal(shapes.length, 1);
  assert.equal(typeof info.unbuilt, "string");
  assert.equal(shapes[0].info.unbuilt, info.unbuilt);
  assert.deepEqual(info.facts.measured, []);
  assert.equal(info.place.scan, undefined, "the next look does not try it again");
  assert(info.facts.fromMap.includes("Height, 8 m") && info.credit.length === 2);
});

// ---------- the worker, as it is built ----------
/** Run the built worker in a room of its own, with a store that holds the made-up survey. */
function room(pages, head) {
  const said = [], { get, asked } = store(pages, head);
  const fetch = async (address, options) => {
    assert.deepEqual([options.credentials, options.referrerPolicy], ["omit", "no-referrer"], "the stores learn nothing about the page");
    options.signal.throwIfAborted();
    try { const body = await get(address); return { ok: true, status: 200, arrayBuffer: async () => body }; } catch { return { ok: false, status: 404 }; }
  };
  // what a worker of a browser has, and no more
  const context = vm.createContext({ postMessage: message => said.push(message), fetch, AbortController, AbortSignal, DOMException, setTimeout, clearTimeout, TextDecoder, TextEncoder, WebAssembly, URL, console, performance,
    importScripts() { throw new Error("The worker carries all that it needs."); }, location: { href: "blob:https://app.example/0b3c" } });
  context.self = context;
  vm.runInContext(worker, context);
  // what the worker says is made in its own room: copy it, so that it compares like any other object
  const plain = () => JSON.parse(JSON.stringify(said));
  const until = async id => { for (let i = 0; i < 1000 && !said.some(message => message.id === id && (message.done || message.error)); i++) await new Promise(ok => setTimeout(ok, 10)); return plain().find(message => message.id === id && (message.done || message.error)); };
  return { said: plain, asked, until, send: data => context.onmessage({ data }) };
}
const slim = ({ lat, lon, radius, tags, target, parts }) => ({ lat, lon, radius, tags, target, parts });
const survey = (name, more) => ({ store: "USGS", name, year: 2021, address: STORE, ...more });

test("the built worker reads a scan from its store, checks it, and hands back the shape", async () => {
  const { said, asked, until, send } = room();
  assert.deepEqual(said(), [{ up: true }]);
  send({ id: 7, scan: { place: slim(home), surveys: [survey("Made_Up_2021")] } });
  const { done } = await until(7);
  assert.deepEqual(asked, ["ept.json", "ept-hierarchy/0-0-0-0.json", "ept-data/0-0-0-0.laz"]);
  assert.equal(done.bytes, laz.byteLength + Buffer.byteLength(JSON.stringify(ept)) + Buffer.byteLength(JSON.stringify({ "0-0-0-0": 10061 })));
  assert.deepEqual(said().filter(message => message.note).at(-1), { id: 7, note: { bytes: done.bytes } }, "the page hears how much is read");
  assert.deepEqual(done.scan.from, { store: "USGS", name: "Made_Up_2021", year: 2021 });
  const [{ here, cover, height, ...tried }] = done.tried;
  assert.deepEqual(tried, { store: "USGS", name: "Made_Up_2021", year: 2021, files: 1, read: 10061, ok: true, why: "", mapHeight: 8 });
  assert(here > 5000 && cover > 0.9 && Math.abs(height - 8) < 0.4);
  // the same shape as the parts of the reader give one by one
  assert.deepEqual(JSON.parse(JSON.stringify(done.scan.parts)), JSON.parse(JSON.stringify((await measured()).parts)));
});

test("the built worker goes on to the next survey when one has no points, and stops at one that speaks against the map", async () => {
  // the first survey is too thin here, the second has the house
  let turn = 0;
  const { asked, until, send } = room(new Proxy({}, { get: (_, key) => key === "0-0-0-0" ? { "0-0-0-0": turn++ ? 10061 : 2000 } : undefined }));
  send({ id: 1, scan: { place: slim(home), surveys: [survey("Thin_2023", { year: 2023 }), survey("Made_Up_2021"), survey("Never_Asked_2001", { year: 2001 })] } });
  const { done } = await until(1);
  assert.deepEqual(done.tried.map(({ name, why, ok }) => [name, why, ok]), [["Thin_2023", "thin", undefined], ["Made_Up_2021", "", true]]);
  assert.equal(done.scan.from.name, "Made_Up_2021");
  assert.equal(asked.filter(name => name === "ept.json").length, 2, "an older survey would only show the place as it was before");

  // the map says a tower, the laser saw a house
  const tower = room();
  tower.send({ id: 2, scan: { place: slim({ ...home, tags: { building: "yes", height: "40" } }), surveys: [survey("Made_Up_2021"), survey("Older_2010", { year: 2010 })] } });
  const answer = (await tower.until(2)).done;
  assert.equal(answer.scan, null);
  assert.deepEqual(answer.tried.map(({ name, ok, why }) => [name, ok, why]), [["Made_Up_2021", false, "low"]]);

  // no more than four surveys are asked, and a store that does not answer is not the end
  const none = room({ "0-0-0-0": { "0-0-0-0": 100 } });
  none.send({ id: 3, scan: { place: slim(home), surveys: [1, 2, 3, 4, 5].map(n => survey(`Thin_${n}`, n === 2 ? { address: `${STORE}-gone` } : {})) } });
  const empty = (await none.until(3)).done;
  assert.equal(empty.scan, null);
  assert.deepEqual(empty.tried.map(({ why }) => why), ["thin", "store", "thin", "thin"]);
});

test("the built worker stops reading when nobody waits for the scan", async () => {
  const { said, until, send } = room();
  send({ id: 4, scan: { place: slim(home), surveys: [survey("Made_Up_2021")] } });
  send({ drop: 4 });
  const { error } = await until(4);
  assert.equal(error.code, "dropped");
  assert(!said().some(message => message.done));
});

test("without a worker, a scan is not read on the page itself", async () => {
  // Node has no worker of the browser's kind: the reader says so and unpacks nothing
  await assert.rejects(readScan({ ...home, lat: 47.6205, lon: -122.3493 }), { code: "no-worker" });
});
