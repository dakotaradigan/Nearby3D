// The clay on a page, without a browser: a small stand-in for the page and its 3D graphics.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createClayPlace } from "nearby3d/clay";
import * as places from "nearby3d/places";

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
  const { view, count } = await start();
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
