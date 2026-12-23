const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'clay-showcase.js'), 'utf8');
const newBytes = new Uint8Array([4, 5, 6]).buffer;
const id = 'a'.repeat(32);

function setup({ enabled = true, failure = false, brokenModel = false } = {}) {
  const nodes = new Map(), requests = [], replacements = [], storage = new Map();
  let blob, copied, views = 0;
  function element() {
    const classes = new Set();
    return { value: '', textContent: '', hidden: true, open: false, children: [],
      addEventListener(name, fn) { this[name] = fn; }, setAttribute() {},
      classList: { add: c => classes.add(c), remove: c => classes.delete(c) },
      focus() {}, select() { this.selected = true; }, remove() {}, click() {},
      appendChild(child) { this.children.push(child); }, replaceChildren() { this.children = []; } };
  }
  for (const match of source.matchAll(/getElementById\("([^"]+)"\)/g)) nodes.set(match[1], element());
  const job = { id, state: failure ? 'failed' : 'ready', message: 'Could not make this sculpture.',
    label: 'Belém Tower', place_id: 'real-place-id', prompt: 'A handmade clay Belém Tower.',
    model_url: `/api/clay/jobs/${id}/model` };
  const context = {
    window: { addEventListener() {}, ClayViewer: { create: async ({ bytes }) => {
      if (brokenModel) throw Error('Bad model');
      views++; replacements.push(bytes);
      return { setView() {}, dispose() {}, async replace(next) { replacements.push(next); } };
    } } },
    document: { getElementById: key => nodes.get(key), createElement: element, body: element() },
    fetch: async (url, options) => {
      requests.push([url, options]);
      if (url === '/api/clay/capabilities') return { ok: true, json: async () => ({ generation_available: enabled, message: 'Generation is not switched on.' }) };
      if (url === '/api/clay/jobs') return { ok: true, json: async () => ({ id, state: 'queued' }) };
      if (url === `/api/clay/jobs/${id}`) return { ok: true, json: async () => job };
      if (url === job.model_url) return { ok: true, arrayBuffer: async () => newBytes };
      throw Error(`Unexpected request: ${url}`);
    },
    sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    navigator: { clipboard: { writeText: async text => { copied = text; } } },
    URL: { createObjectURL(value) { blob = value; return 'blob:test'; }, revokeObjectURL() {} },
    Blob, TextEncoder, Uint8Array, Uint32Array, DataView, AbortSignal: { timeout() {} },
    setTimeout: fn => { queueMicrotask(fn); return 1; }, requestAnimationFrame: fn => fn()
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, 'clay-gift.js'), 'utf8'), context);
  vm.runInContext(source, context);
  return { n: suffix => nodes.get(`home-clay-${suffix}`), requests, replacements, storage, context,
    read: () => ({ blob, copied, views }) };
}
async function ready() { await new Promise(setImmediate); }
async function submit(t, text) { t.n('input').value = text; await t.n('form').submit({ preventDefault() {} }); }

(async () => {
  const offline = setup({ enabled: false }); await ready();
  await submit(offline, 'Lisbon');
  assert.match(offline.n('status').textContent, /not switched on/);
  assert.equal(offline.requests.filter(([url]) => url === '/api/clay/jobs').length, 0);
  assert.equal(offline.replacements.length, 0);

  const live = setup(); await ready();
  assert.equal(live.n('place').open, false);
  await submit(live, 'Lisbon');
  assert.equal(JSON.parse(live.requests.find(([url]) => url === '/api/clay/jobs')[1].body).location, 'Lisbon');
  assert.equal(live.replacements[0], newBytes);
  assert.equal(live.n('label').textContent, 'Belém Tower');
  assert.equal(live.n('submit').disabled, false);
  assert.equal(live.storage.size, 0);
  live.n('download').click();
  const zip = Buffer.from(await live.read().blob.arrayBuffer());
  assert(zip.includes(Buffer.from('A handmade clay Belém Tower.')));
  assert(zip.includes(Buffer.from(new Uint8Array(newBytes))));
  await live.n('copy-prompt').click();
  assert.equal(live.read().copied, 'A handmade clay Belém Tower.');
  await submit(live, 'Seattle');
  assert.equal(live.replacements.length, 2);
  assert.equal(live.read().views, 1, 'one viewer shows every sculpture');

  for (const scenario of [{ failure: true }, { brokenModel: true }]) {
    const failed = setup(scenario); await ready();
    await submit(failed, 'Lisbon');
    assert.equal(failed.replacements.length, 0);
    assert.equal(failed.n('submit').disabled, false);
    assert.equal(failed.n('stage').hidden, true);
    failed.n('download').click();
    assert.equal(failed.read().blob, undefined, 'there is nothing to save after a failure');
  }
  console.log('PASS: arbitrary location request, polling, replacement, matching gift, disabled service, and failures.');
})().catch(error => { console.error(error); process.exitCode = 1; });
