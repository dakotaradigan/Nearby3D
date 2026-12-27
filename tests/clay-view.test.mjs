// The clay on a page, without a browser: a small stand-in for the page and its 3D graphics.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createClayPlace } from "nearby3d/clay";
import * as places from "nearby3d/places";
import { SCAN_VERSION } from "../frontend/lib/clay/scan.js";
import { home, measured } from "./fixtures/house.mjs";

let clock = 0, frames = new Map(), ids = 0, refuse = false;
const watchers = new Set(), contexts = [], globals = {};
const put = (name, value) => { globals[name] = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); };

/** Every constant is a number, and every call gives an answer that three.js can use. */
function graphics(canvas) {
  const names = new Map(), state = { lost: false, draws: 0 };
  const answers = {
    isContextLost: () => state.lost,
    getExtension: name => name === "WEBGL_lose_context" ? { loseContext() { state.lost = true; } } : null,
    getContextAttributes: () => ({}),
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getParameter: name => name === gl.VERSION ? "WebGL 2.0" : name === gl.VIEWPORT || name === gl.SCISSOR_BOX ? [0, 0, 1, 1] : 16,
    getProgramParameter: (program, name) => name === gl.LINK_STATUS ? true : 0,
    getShaderInfoLog: () => "", getProgramInfoLog: () => "",
    checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    drawElements() { state.draws++; }, drawArrays() { state.draws++; },
  };
  const gl = new Proxy({ canvas }, { get: (own, name) => {
    if (typeof name !== "string" || name in own) return own[name];
    if (/^[A-Z][A-Z0-9_]+$/.test(name)) return names.get(name) ?? names.set(name, 1000 + names.size).get(name);
    return answers[name] || (/^create/.test(name) ? () => ({}) : () => 0);
  } });
  return Object.assign(state, { gl, lose() { state.lost = true; canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true })); } });
}
class Node extends EventTarget {
  constructor(tag) { super(); Object.assign(this, { tag, style: { setProperty() {} }, dataset: {}, classList: { toggle() {} }, children: [], attributes: {}, parent: null, clientWidth: 300, clientHeight: 300 }); }
  get ownerDocument() { return page; }
  getRootNode() { return this; }
  setAttribute(name, value) { this.attributes[name] = value; }
  append(...nodes) { for (const node of nodes) this.insertBefore(node, null); }
  appendChild(node) { this.append(node); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  insertBefore(node, next) { const at = next ? this.children.indexOf(next) : this.children.length; this.children.splice(at, 0, node); if (node instanceof Node) node.parent = this; }
  get firstChild() { return this.children[0]; }
  click() { return this.onclick?.(); }
  focus() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  getBoundingClientRect() { return this.away ? { width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 } : { width: 300, height: 300, top: 0, right: 300, bottom: 300, left: 0 }; }
  getContext() { if (refuse) return null; if (!this.graphics) contexts.push(this.graphics = graphics(this)); return this.graphics.gl; }
}
const page = Object.assign(new EventTarget(), { hidden: false, baseURI: "http://127.0.0.1/", createElement: tag => new Node(tag), createElementNS: (_, tag) => new Node(tag) });
const nodes = new Map(), store = new Map(), byId = id => nodes.get(id) ?? nodes.set(id, new Node(id)).get(id);
// the site puts the folder of its version in <base>. `site` is the page that the site would give now
const base = { getAttribute: () => "./first/" }, site = { folder: "first", asked: 0 };
Object.assign(page, { body: new Node("body"), getElementById: byId, querySelector: selector => selector[0] === "#" ? byId(selector.slice(1)) : selector === "base" ? base : null,
  querySelectorAll: selector => selector === ".version" ? [byId("version")] : [] });
put("fetch", async () => { site.asked++; return { text: async () => `<head>\n  <base href="./${site.folder}/">` }; });
put("window", globalThis);
put("addEventListener", () => {});
put("sessionStorage", { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) });
put("document", page);
put("innerWidth", 300);
put("innerHeight", 300);
put("devicePixelRatio", 1);
put("self", globalThis);
put("matchMedia", () => ({ matches: false }));
put("requestAnimationFrame", run => (frames.set(++ids, run), ids));
put("cancelAnimationFrame", id => frames.delete(id));
put("ResizeObserver", class { observe() {} disconnect() {} });
put("IntersectionObserver", class { constructor(run) { this.run = run; } observe(node) { this.node = node; watchers.add(this); } disconnect() { watchers.delete(this); } });
const now = performance.now;
performance.now = () => clock;
after(() => { performance.now = now; for (const [name, was] of Object.entries(globals)) if (was) Object.defineProperty(globalThis, name, was); else delete globalThis[name]; });

/** Let `seconds` of the page's time pass. */
async function pass(seconds) {
  for (let i = 0; i < seconds * 20; i++) {
    clock += 50;
    const due = [...frames.values()];
    frames.clear();
    for (const run of due) run(clock);
    await null;
  }
}
const canvases = host => host.children.flatMap(root => root.children.filter(node => node.tag === "canvas"));
const watch = (...entries) => { for (const it of watchers) it.run(entries.map(isIntersecting => ({ isIntersecting }))); };
async function start(options) {
  contexts.length = 0;
  const host = new Node("div"), states = [];
  const view = await createClayPlace({ container: host, place: places.helsinginPystygrilli, onState: state => states.push(state), ...options });
  return { host, view, states, count: status => states.filter(state => state.status === status).length };
}

test("the clay is drawn again when it comes back from behind a map, however late the browser says so", async () => {
  const lasers = [], laser = step => (...told) => { lasers.push(step); return step === "read" ? { scan: null, why: "no-survey" } : undefined; };
  const { view, states, count } = await start({ scan: { get: laser("get"), set: laser("set"), read: laser("read") } });
  await pass(12);
  assert.equal(count("ready"), 1);
  const [canvas] = canvases(view.element.parent);
  canvas.away = true;
  watch(false);
  await pass(1);
  const drawn = contexts[0].draws;
  await pass(1);
  assert.equal(contexts[0].draws, drawn, "nothing is drawn while nobody looks");
  canvas.away = false; // and the browser does not say so
  await view.show({ place: places.dicksDriveIn });
  await pass(14);
  assert.equal(count("ready"), 2);
  watch(false, true); // two changes at once: the last one counts
  assert.equal(contexts.length, 1);
  assert.deepEqual([lasers, states.filter(state => /measur/.test(state.status))], [[], []], "a place that was checked by eye is never read from a laser scan");
  view.dispose();
});

test("a place goes on with a new canvas when the browser takes the 3D graphics away", async () => {
  const { host, view, count } = await start({ label: "Lunch" });
  await pass(12);
  const [first] = canvases(host);
  contexts[0].lose();
  await pass(14);
  assert.equal(contexts.length, 2);
  assert.equal(canvases(host).length, 1);
  const [second] = canvases(host);
  assert.notEqual(second, first);
  assert.equal(second.attributes["aria-label"], "Lunch");
  assert(contexts[1].draws > 0);
  assert.equal(count("ready"), 2, "the same place is sculpted again");
  assert.equal(count("error"), 0);

  // it is taken while the next place is being molded: the new one comes, not the old one
  const next = view.show({ place: places.dicksDriveIn });
  contexts[1].lose();
  await next;
  await pass(14);
  assert.equal(view.current.name, places.dicksDriveIn.name);
  assert.equal(count("ready"), 3);
  view.dispose();
});

test("a page hears when the 3D graphics do not come back, and the old clay is gone", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(console, "error", () => {}); // three.js reports each try
  const { host, view, states, count } = await start();
  await pass(12);
  refuse = true;
  contexts[0].lose();
  for (let i = 0; i < 4; i++) { await pass(.2); t.mock.timers.tick(3000); }
  await pass(.2);
  assert.equal(count("error"), 1);
  assert.equal(states.at(-1).error.code, "webgl");
  assert.equal(canvases(host)[0].style.visibility, "hidden");
  refuse = false;
  await view.show({ place: places.dicksDriveIn }); // a person tries again
  await pass(14);
  assert.equal(states.at(-1).status, "ready");
  assert.equal(canvases(host).length, 1);
  assert.notEqual(canvases(host)[0].style.visibility, "hidden");
  view.dispose();
});

test("a place that is stopped before it is ready leaves nothing on the page", async () => {
  const host = new Node("div"), stop = new AbortController();
  const first = createClayPlace({ container: host, place: places.dicksDriveIn, signal: stop.signal });
  stop.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(host.children.length, 0);
});

// ---------- real shapes from laser scans ----------
/** Go on until something is true. The clay maker works in real time, and the page in its own. */
async function until(done, what = "it") {
  for (let i = 0; i < 4000 && !done(); i++) { await pass(.05); await new Promise(turn => setTimeout(turn, 5)); }
  assert(done(), `${what} did not come`);
}
/** A reader of scans that answers when a test says so. */
function reader() {
  const reads = [];
  return { reads, read: (place, { signal, onProgress }) => new Promise((give, fail) => {
    reads.push({ place, signal, give, fail });
    signal.addEventListener("abort", () => fail(signal.reason), { once: true });
    onProgress({ bytes: 1500000 });
  }) };
}
const flown = { store: "USGS", name: "Made_Up_2021", year: 2021 }, numbers = { files: 1, read: 10061, here: 6187, cover: 0.96, height: 7.9 };

test("a building shows the shape of the map at once, and its measured shape when the laser scan is read", async () => {
  const scan = { ...(await measured()), from: flown }, kept = new Map(), { reads, read } = reader();
  const { host, view, states, count } = await start({ place: home, scan: { read, get: id => kept.get(id), set: (id, value) => kept.set(id, value) } });
  const said = from => states.slice(from).map(state => state.status).filter(status => status !== "ready");
  assert.deepEqual(view.current.facts.measured, [], "the clay stands before a scan is asked for");
  await until(() => reads.length, "the reader");
  assert.deepEqual(said(), ["molding", "sculpting", "measuring", "measuring"]);
  assert.deepEqual(states.filter(state => state.status === "measuring").map(state => [state.bytes, state.message]),
    [[0, "Looking for a laser scan of this building."], [1500000, "Reading a laser scan of this building: 1.5 MB."]]);
  assert.equal(reads[0].place, view.current.place);

  // another building comes first: nobody waits for the first scan any more
  await view.show({ place: { ...home, id: "next door" } });
  await until(() => reads.length === 2, "the second reader");
  assert.equal(reads[0].signal.aborted, true);
  assert.equal(count("not-measured"), 0, "and nothing more is said about the first building");

  // a person changes a color while the scan is read: the reader goes on, and the color stays when the real shape comes
  await view.show({ place: view.current.place, look: { wall: { color: "#a34a3a" } } });
  assert.deepEqual([reads.length, reads[1].signal.aborted, view.current.facts.measured.length], [2, false, 0]);
  const before = states.length;
  reads[1].give({ scan, tried: [{ ...flown, ...numbers, ok: true, why: "", mapHeight: 8 }], bytes: 1500000 });
  await until(() => count("measured"), "the measured shape");
  assert.deepEqual(said(before), ["molding", "sculpting", "measured"]);
  assert.equal(states.findLast(state => state.status === "measured").detail, "USGS Made_Up_2021, 2021: read, covers 96% of the outline, 7.9 m high against 8 m on the map. 1.5 MB.");
  assert.deepEqual(view.current.facts.measured.slice(0, 2), ["The shape of the building, in 1 piece", "Heights, up to 8 m"]);
  assert(view.current.facts.fromMap.includes("The changes you made"));
  assert.deepEqual(view.current.credit.map(({ text }) => text), ["© OpenStreetMap contributors", "Overture Maps", "USGS 3D Elevation Program"]);
  assert.deepEqual([view.current.place.id, view.current.place.scan.from], ["next door", flown]);
  await pass(12);
  assert.deepEqual([states.at(-1).status, canvases(host).length, count("error")], ["ready", 1, 0]);

  // the shape stays on the device, so the next visit has it at once and reads nothing
  assert.deepEqual([...kept.keys()], ["next door"], "the first building was never measured");
  const { version, at, scan: held } = kept.get("next door");
  assert.deepEqual([version, held], [SCAN_VERSION, scan]);
  assert(Date.now() - at < 120000);
  const again = states.length;
  await view.show({ place: { ...home, id: "next door" } });
  assert.deepEqual(view.current.facts.measured.slice(0, 1), ["The shape of the building, in 1 piece"]);
  await pass(12);
  assert.deepEqual(said(again), ["molding", "sculpting", "measured"]);
  assert.equal(states.at(-2).detail, "USGS Made_Up_2021, 2021.");
  assert.equal(reads.length, 2);
  view.dispose();
});

test("a building with no laser scan that fits keeps the shape of the map, and is asked for again only after a month", async () => {
  const kept = new Map(), { reads, read } = reader(), states = [], count = status => states.filter(state => state.status === status).length;
  let then = null; // what a person does in the very moment when the page says something
  const { view } = await start({ place: home, scan: { read, get: async id => kept.get(id), set: async (id, value) => { kept.set(id, value); } }, onState: state => { states.push(state); then?.(state); } });
  const last = () => states.findLast(state => state.status === "not-measured");
  await until(() => reads.length, "the reader");
  // the map says a tower of 30 m, and the laser saw a house: the tower came after the flight
  reads[0].give({ scan: null, why: "differs", tried: [{ ...flown, ...numbers, ok: false, why: "low", mapHeight: 30 }], bytes: 1400000 });
  await until(() => count("not-measured"), "the answer");
  assert.deepEqual(last(), { status: "not-measured", message: "The laser scan does not match the map here, so the shape of the map stays.", reason: "differs",
    detail: "USGS Made_Up_2021, 2021: low, covers 96% of the outline, 7.9 m high against 30 m on the map. 1.4 MB." });
  assert.deepEqual([count("molding"), view.current.facts.measured, view.current.place.scan], [1, [], undefined]);
  assert.deepEqual([kept.get("home").version, kept.get("home").none], [SCAN_VERSION, "differs"]);

  // the next visit asks no store, and still says why
  await view.show({ place: { ...home } });
  await until(() => count("not-measured") === 2, "the kept answer");
  assert.deepEqual([reads.length, last().reason], [1, "differs"]);

  // new surveys come a few times a year. A store that does not answer is no reason to wait a month
  kept.get("home").at -= 31 * 864e5;
  const old = { ...kept.get("home") };
  await view.show({ place: { ...home } });
  await until(() => reads.length === 2, "a new try");
  reads[1].fail(Object.assign(new Error("The store of scans answered 503."), { code: "store" }));
  await until(() => count("not-measured") === 3, "the fault");
  assert.deepEqual([last().reason, last().message, last().detail], ["store", "The laser scan did not load.", "The store of scans answered 503."]);
  assert.deepEqual(kept.get("home"), old);

  // a person changes a color in the very moment when the real shape is worked: the new color and the real shape both come
  const scan = { ...(await measured()), from: flown };
  await view.show({ place: { ...home, id: "other" } });
  await until(() => reads.length === 3, "the third reader");
  let changed, onTable;
  then = ({ status }) => {
    if (status !== "molding") return;
    then = null;
    onTable = view.current.place; // still the shape of the map
    changed = Promise.resolve().then(() => view.show({ place: onTable, look: { wall: { color: "#3a6ea3" } } }));
  };
  reads[2].give({ scan, tried: [{ ...flown, ...numbers, ok: true, why: "", mapHeight: 8 }], bytes: 1500000 });
  await until(() => changed, "the work on the real shape");
  await changed;
  assert.deepEqual([onTable.id, onTable.scan], ["other", undefined]);
  assert.deepEqual([view.current.facts.measured.length > 0, view.current.facts.fromMap.includes("The changes you made"), view.current.look.wall.color], [true, true, "#3a6ea3"]);
  assert.deepEqual([count("measured"), count("error"), kept.get("other").scan], [1, 0, scan]);

  // the place is taken off the page while a scan is read
  await view.show({ place: { ...home, id: "last" } });
  await until(() => reads.length === 4, "the last reader");
  view.dispose();
  assert.deepEqual([reads[3].signal.aborted, reads[3].signal.reason.name], [true, "AbortError"]);
  assert.equal(count("error"), 0);
});

const went = []; // where the home page sent the browser
test("the home page never shows one place under the name of another", async t => {
  t.mock.method(console, "error", () => {});
  let loads = 0;
  put("location", { href: "http://127.0.0.1/", reload() { loads++; }, replace(address) { went.push(address); } });
  byId("find").hidden = byId("fixer").hidden = true;
  await import("../frontend/clay-places.js");
  const pick = key => byId("picks").children.find(node => node.dataset.key === key).onclick();
  const shown = () => canvases(byId("view")).map(canvas => canvas.attributes["aria-label"]);
  await pick("dicks-drive-in"); // a quick person does not wait for the first place
  await pass(14);
  assert.equal(byId("name").textContent, places.dicksDriveIn.name);
  assert.deepEqual(shown(), [`A clay model of ${places.dicksDriveIn.name} that you can spin`]);
  assert.equal(byId("hint").className, "on");

  refuse = true;
  t.after(() => { refuse = false; });
  contexts.at(-1).lose();
  for (let i = 0; i < 80 && page.body.className !== "stopped"; i++) { await pass(.1); await new Promise(done => setTimeout(done, 50)); }
  assert.equal(byId("name").textContent, "The clay did not show");
  assert.match(byId("line").textContent, /Load the page again/);
  byId("reload").onclick();
  assert.equal(loads, 1);
  assert.equal(JSON.parse(store.get("clay-again"))[0].place.name, places.dicksDriveIn.name, "the same place comes back");
});

test("the home page tells its version, and goes to a newer page by itself when nobody is in the middle of something", async () => {
  const { version } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(byId("version").textContent, `v${version}`, "small, on the page: a picture of it tells which code ran");
  assert.equal(byId("built").textContent, `Version ${version}, site build first.`);
  const back = async () => { page.dispatchEvent(new Event("visibilitychange")); await new Promise(done => setTimeout(done, 20)); };
  const before = site.asked;
  await back();
  assert.equal(site.asked, before + 1, "it asks the site when a person comes back to the page");
  assert.deepEqual(went, [], "the same version stays");

  site.folder = "second";
  store.delete("clay-again");
  byId("find").hidden = false; // a person is on the map
  await back();
  assert.deepEqual(went, [], "a search is never cut off");
  byId("back").onclick();
  await new Promise(done => setTimeout(done, 20));
  assert.deepEqual(went, ["http://127.0.0.1/?v=second"], "a new address, so no cache can answer with the old page");
  assert.match(store.get("clay-version"), /^\.\/second\/ \d+$/);
  assert.equal(JSON.parse(store.get("clay-again"))[0].place.name, places.dicksDriveIn.name, "the newer page molds the same place");
});
