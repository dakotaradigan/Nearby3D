// The clay is worked by several workers and lit with WebAssembly. It must come out as if one hand had made it.
import test from "node:test";
import assert from "node:assert/strict";
import { moldClay, prepareClay } from "nearby3d/clay";
import * as maker from "../frontend/lib/clay/built/maker.js";
import code from "../frontend/lib/clay/built/worker.js";
import { goldenGateBridge } from "../frontend/lib/clay/places.js";
import { home } from "./fixtures/house.mjs";

/**
 * Run the built worker in a room of its own, as the page does. It hires helpers from the same code.
 * @param helper "good", "none" when the browser refuses a worker in a worker, "stops" when it starts and then fails, or "silent" when it never brings anything back
 */
function hire(helper) {
  const jobs = { helped: 0, hired: 0 };
  /** @returns what the worker does with a message */
  function room(name, answer) {
    const own = { self: { name, location: { href: "blob:https://app.example/0b3c" } }, navigator: { hardwareConcurrency: 4 }, postMessage: answer, onmessage: null,
      MessageChannel: class { constructor() { const [a, b] = [{}, {}]; for (const [from, to] of [[a, b], [b, a]]) from.postMessage = data => setImmediate(() => to.onmessage?.({ data })); return { port1: a, port2: b }; } },
      Worker: class {
        constructor(address, { name }) {
          if (helper === "none") throw new Error("no worker in a worker");
          assert.deepEqual([address, name], ["blob:https://app.example/0b3c", "helper"]);
          jobs.hired++;
          this.hear = room(name, data => {
            if (data.result) jobs.helped++;
            if (!data.here && helper === "silent") return;
            if (!data.here && helper === "stops") return void setTimeout(() => this.onerror({ preventDefault() {} }));
            setTimeout(() => this.onmessage({ data }));
          });
        }
        postMessage(data) { const copy = structuredClone(data); setTimeout(() => this.hear({ data: copy })); }
      } };
    return new Function(...Object.keys(own), `${code}\nreturn event => onmessage(event);`)(...Object.values(own));
  }
  let hear;
  const main = room("clay", data => hear?.(data));
  return { jobs, mold: order => new Promise((ok, no) => {
    let shape;
    hear = data => { if (data.shape) shape = data.shape; else if (data.error) no(new Error(data.error.message)); else if (data.done) ok({ mesh: shape.mesh, light: data.done }); };
    main({ data: { id: 1, mold: order } });
  }) };
}
const plain = list => Array.from(list), same = (a, b, what) => assert(a.length === b.length && plain(a).every((value, i) => value === b[i]), `${what} is not the same`);

test("helpers change nothing about the clay, also when they fail", async () => {
  const alone = await maker.mold({ place: home });
  for (const helper of ["good", "none", "stops", "silent"]) {
    const { jobs, mold } = hire(helper), made = await mold({ place: home });
    for (const list of ["pos", "nrm", "id", "idx"]) same(made.mesh[list], alone.mesh[list], `${list} with helpers: ${helper}`);
    assert.deepEqual(JSON.parse(JSON.stringify(made.mesh.pieces)), JSON.parse(JSON.stringify(alone.mesh.pieces)));
    // the sums of the light are added in parts, so the last digit can differ
    assert(plain(made.light).every((value, i) => Math.abs(value - alone.light[i]) <= 1), `the light with helpers: ${helper}`);
    assert.equal(jobs.hired, helper === "none" ? 0 : 2);
    if (helper === "good") assert(jobs.helped > 10, `helpers did ${jobs.helped} jobs`);
  }
});

test("the soft light is what a ray in each direction finds", async () => {
  // a heap of triangles, the same one each time
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), many = 150;
  const pos = new Float32Array(many * 9), nrm = new Float32Array(many * 9), id = new Float32Array(many * 3).map((_, i) => (i / 3) | 0), idx = new Uint32Array(many * 3).map((_, i) => i);
  for (let t = 0; t < many; t++) {
    const middle = [random() * 1.2, random() * 1.2, random() * 1.2], [a, b, c] = [0, 1, 2].map(() => middle.map(v => v + random() * .5 - .25));
    const e = b.map((v, i) => v - a[i]), f = c.map((v, i) => v - a[i]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], long = Math.hypot(...n);
    [a, b, c].forEach((p, k) => { pos.set(p, t * 9 + k * 3); nrm.set(n.map(v => v / long), t * 9 + k * 3); });
  }
  const colors = Array.from({ length: many }, () => [random(), random(), random()]), paper = [.8, .6, .2], far = .9;
  const directions = Array.from({ length: 22 }, (_, i) => { const y = 1 - (2 * (i + .5)) / 22, r = Math.sqrt(1 - y * y); return [Math.cos(i * 2.399963) * r, y, Math.sin(i * 2.399963) * r]; });
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], minus = (a, b) => a.map((v, i) => v - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const corner = i => plain(pos.subarray(i * 3, i * 3 + 3));
  const { shine } = await maker.lamp({ pos, nrm, id, idx, colors, paper }), { sum, tally } = shine(directions);
  let wrong = 0, inside = 0, clay = 0;
  for (let v = 0; v < many * 3; v++) {
    const n = plain(nrm.subarray(v * 3, v * 3 + 3)), eye = corner(v).map((p, i) => p + n[i] * .006), light = [0, 0, 0, 0];
    let looks = 0, back = 0;
    for (const d of directions) {
      const c = dot(d, n);
      if (c <= .02) continue;
      looks++;
      let near = far, hit = -1, behind = false;
      for (let t = 0; t < many; t++) {
        const a = corner(t * 3), e = minus(corner(t * 3 + 1), a), f = minus(corner(t * 3 + 2), a), p = cross(d, f), det = dot(e, p), s = minus(eye, a), u = dot(s, p) / det, q = cross(s, e), w = dot(d, q) / det, z = dot(f, q) / det;
        if (u >= 0 && w >= 0 && u + w <= 1 && z >= 0 && z < near) [near, hit, behind] = [z, t, det < 0];
      }
      if (behind) { back++; continue; }
      const color = hit >= 0 ? colors[hit].map(k => k * (.32 + .38 * near / far)) : d[1] < -.04 && corner(v)[1] < .9 ? paper.map(k => k * .5) : [1, .985, .965].map(k => k * (.62 + .38 * d[1]));
      color.forEach((k, i) => { light[i] += c * k; });
      light[3] += c;
      if (hit >= 0) clay++;
    }
    inside += back;
    if (tally[v] !== looks + back * 65536 || light.some((k, i) => Math.abs(k - sum[v * 4 + i]) > 1e-3)) wrong++;
  }
  assert(inside > 300 && clay > 300, `the heap has both sides of clay in view: ${inside} and ${clay}`);
  // a ray that grazes an edge may go either way
  assert(wrong <= 2, `${wrong} of ${many * 3} points get another light`);
});

test("a place that is molded ahead is not molded again", async () => {
  const counted = () => { let asked = 0; const place = { ...home, get radius() { asked++; return home.radius; } }; return { place, get asked() { return asked; } }; };
  const alone = counted();
  await moldClay({ place: alone.place, name: "One" });
  const ahead = counted();
  prepareClay({ place: ahead.place, name: "One" });
  prepareClay({ place: ahead.place, name: "One" }); // the same card again
  const made = await moldClay({ place: ahead.place, name: "One" });
  assert.equal(made.name, "One");
  assert.equal(ahead.asked, alone.asked, "molded one time");
  // another name is another place, and what is ready is given once
  prepareClay({ place: ahead.place, name: "One" });
  assert.equal((await moldClay({ place: ahead.place, name: "Two" })).name, "Two");
  assert.equal((await moldClay({ place: ahead.place, name: "One" })).name, "One");
});

test("a bridge is bent along its way, also when it is worked in pieces", async () => {
  const { mesh } = await maker.mold({ place: goldenGateBridge }, undefined, { light: () => [] });
  assert(mesh.pos.length > 100000 && mesh.pos.every(Number.isFinite) && mesh.nrm.every(Number.isFinite) && mesh.idx.every(i => i < mesh.id.length));
});
