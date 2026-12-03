import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MODEL_LIMITS, validateModelBytes, readModelResponse } from "../frontend/lib/model-safety.js";
import { createPlaceSculpture, exportSculptureGlb } from "../frontend/lib/sculpture.js";
import { GLTFLoader } from "../frontend/vendor/three/GLTFLoader.js";

function fixture() {
  return {
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3" }],
  };
}
function glb(json = fixture(), binary = new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)) {
  const encoded = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = Math.ceil(encoded.length / 4) * 4, binLength = Math.ceil(binary.length / 4) * 4;
  const output = new ArrayBuffer(28 + jsonLength + binLength), view = new DataView(output), bytes = new Uint8Array(output);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, output.byteLength, true);
  view.setUint32(12, jsonLength, true); view.setUint32(16, 0x4e4f534a, true);
  bytes.fill(32, 20, 20 + jsonLength); bytes.set(encoded, 20);
  view.setUint32(20 + jsonLength, binLength, true); view.setUint32(24 + jsonLength, 0x004e4942, true);
  bytes.set(binary, 28 + jsonLength);
  return output;
}
function altered(change, binary) { const json = fixture(); change(json); return glb(json, binary); }
function dispose(object) { object.traverse(node => { node.geometry?.dispose(); for (const material of node.material ? Array.isArray(node.material) ? node.material : [node.material] : []) material.dispose(); }); }
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=", "base64");
function pngUri(width = 1, height = 1) { const bytes = Buffer.from(png); bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(height, 20); return `data:image/png;base64,${bytes.toString("base64")}`; }

test("bundled Seattle, PNG/WebP images, and typed-array subviews pass preflight", () => {
  assert.equal(validateModelBytes(fs.readFileSync(new URL("../frontend/clay/seattle.glb", import.meta.url))).byteLength, 542280);
  const original = new Uint8Array(glb()), padded = new Uint8Array(original.length + 10);
  padded.set(original, 5);
  assert.deepEqual(new Uint8Array(validateModelBytes(padded.subarray(5, 5 + original.length))), original);
  assert.doesNotThrow(() => validateModelBytes(altered(json => { json.images = [{ uri: pngUri() }]; })));
  const webp = fs.readFileSync(new URL("../frontend/clay/seattle.webp", import.meta.url));
  assert.doesNotThrow(() => validateModelBytes(altered(json => { json.images = [{ uri: `data:image/webp;base64,${webp.toString("base64")}` }]; })));
});

test("map sculptures including holes and the4096point limit round-trip through the real loader", async () => {
  const point = ([x, y]) => [-122.35 + x * 0.0003, 47.62 + y * 0.0003];
  const square = [[-1,-1],[1,-1],[1,1],[-1,1],[-1,-1]].map(point);
  const hole = [[-.3,-.3],[-.3,.3],[.3,.3],[.3,-.3],[-.3,-.3]].map(point);
  const ring = Array.from({ length: 4095 }, (_, i) => point([Math.cos(i / 4095 * Math.PI * 2), Math.sin(i / 4095 * Math.PI * 2)])); ring.push(ring[0]);
  for (const [kind, coordinates] of [["building", [square, hole]], ["park", [square, hole]], ["park", [ring]]]) {
    const sculpture = createPlaceSculpture({ id: "test", name: "Test", kind, geometry: { type: "Polygon", coordinates } });
    const bytes = validateModelBytes(exportSculptureGlb(sculpture));
    const loaded = await new GLTFLoader().parseAsync(bytes, "");
    assert(loaded.scene.children.length > 0);
    dispose(sculpture); dispose(loaded.scene);
  }
});

test("the tiny oversized-accessor payload is rejected before allocating any large typed array", () => {
  const json = { asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:0}],accessors:[{componentType:5126,count:1000000000,type:"VEC3",min:[0,0,0],max:[1,1,1]}] };
  const bytes = glb(json, new Uint8Array(0));
  assert.equal(bytes.byteLength, 296);
  const native = globalThis.Float32Array;
  let largeAllocations = 0;
  globalThis.Float32Array = new Proxy(native, { construct(Target, args) { if (typeof args[0] === "number" && args[0] > 100000) { largeAllocations++; throw new Error("Unexpected large allocation"); } return Reflect.construct(Target, args); } });
  try { assert.throws(() => validateModelBytes(bytes), /Accessor count/); }
  finally { globalThis.Float32Array = native; }
  assert.equal(largeAllocations, 0);
});

test("invalid headers, containment, accessor types, ranges, and non-finite attributes are rejected", () => {
  const header = glb(); new DataView(header).setUint32(8, 99, true);
  assert.throws(() => validateModelBytes(header), /header/);
  assert.throws(() => validateModelBytes(altered(json => { json.bufferViews[0].byteLength = 40; })), /outside/);
  assert.throws(() => validateModelBytes(altered(json => { json.accessors[0].byteOffset = 4; })), /range/);
  for (const [type, componentType] of [["constructor",5126],["VEC3","5126"],["VEC3","constructor"],["toString",5126]]) {
    assert.throws(() => validateModelBytes(altered(json => { Object.assign(json.accessors[0], {type, componentType}); })), /count or type/);
  }
  const binary = new Uint8Array(new Float32Array([Infinity,0,0,1,0,0,0,1,0]).buffer);
  assert.throws(() => validateModelBytes(glb(fixture(), binary)), /Non-finite/);
});

test("bounded sparse accessors pass, while sparse indices and triangle indices stay in range", () => {
  const json = fixture(), binary = new Uint8Array(52);
  binary.set(new Uint8Array(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer)); binary[36] = 2;
  new DataView(binary.buffer).setFloat32(40, 0.5, true);
  json.buffers[0].byteLength = 52;
  json.bufferViews.push({buffer:0,byteOffset:36,byteLength:1},{buffer:0,byteOffset:40,byteLength:12});
  json.accessors[0].sparse={count:1,indices:{bufferView:1,componentType:5121},values:{bufferView:2}};
  assert.doesNotThrow(() => validateModelBytes(glb(json,binary)));
  binary[36] = 3;
  assert.throws(() => validateModelBytes(glb(json,binary)), /Sparse indices/);
  delete json.accessors[0].sparse;
  json.bufferViews[1].byteLength=3; json.accessors.push({bufferView:1,componentType:5121,count:3,type:"SCALAR"});
  json.meshes[0].primitives[0].indices=1;
  binary.set([0,1,3],36);
  assert.throws(() => validateModelBytes(glb(json,binary)), /Triangle index/);
});

test("aggregate geometry and repeated mesh instances are budgeted", () => {
  assert.throws(() => validateModelBytes(altered(json => {
    json.accessors = Array.from({length:12},()=>({componentType:5126,count:500000,type:"VEC3"}));
  })), /64 MiB/);
  assert.throws(() => validateModelBytes(altered(json => {
    json.accessors[0]={componentType:5126,count:300000,type:"VEC3"};
    json.nodes=[{mesh:0},{mesh:0}]; json.scenes[0].nodes=[0,1];
  })), /Instanced triangle/);
});

test("cycles, deep graphs, large flat metadata, and unsupported loader extensions are rejected", () => {
  assert.throws(() => validateModelBytes(altered(json => { json.nodes[0].children=[0]; })), /cycle/);
  assert.throws(() => validateModelBytes(altered(json => {
    json.nodes=Array.from({length:65},(_,index)=>index===64?{mesh:0}:{children:[index+1]});
  })), /64 levels/);
  assert.throws(() => validateModelBytes(altered(json => { json.extras = { values: new Array(10000).fill(0) }; })), /structural limit/);
  assert.throws(() => validateModelBytes(altered(json => { json.extras = Object.fromEntries(Array.from({length:50001},(_,i)=>[`p${i}`,0])); })), /structural limit/);
  assert.throws(() => validateModelBytes(altered(json => { json.meshes[0].primitives[0].extensions={KHR_draco_mesh_compression:{}}; })), /Unsupported extension/);
  assert.throws(() => validateModelBytes(altered(json => { json.animations=[{}]; })), /static mesh/);
});

test("structural bombs are rejected before JSON.parse, while long quoted metadata remains supported", () => {
  const bomb=altered(json=>{json.extras={values:new Array(10000).fill({})};});
  const native=JSON.parse; let parsed=0;
  JSON.parse=(...arguments_)=>{parsed++;return native(...arguments_);};
  try { assert.throws(()=>validateModelBytes(bomb),/structural limit/); }
  finally { JSON.parse=native; }
  assert.equal(parsed,0);
  // Large quoted JSON is needed for normalized embedded image data. Escaped
  // quotes/braces are string content, never treated as nesting or separators.
  assert.doesNotThrow(()=>validateModelBytes(altered(json=>{json.extras={description:'\\"[{},:]'.repeat(300000)};})));
});

test("external resources, oversized images, repeated images and texture copies are rejected before decode", () => {
  for (const uri of ["https://example.invalid/image.png","/private/image.png","blob:https://example.invalid/id","data:image/svg+xml;base64,PHN2Zy8+"]) {
    assert.throws(() => validateModelBytes(altered(json => {json.images=[{uri}];})), /embedded PNG/);
  }
  assert.throws(() => validateModelBytes(altered(json => { json.buffers[0].uri="https://example.invalid/model.bin"; })), /embedded geometry/);
  assert.throws(() => validateModelBytes(altered(json => { json.images=[{uri:pngUri(4097,1)}]; })), /dimensions/);
  assert.throws(() => validateModelBytes(altered(json => { json.images=[{uri:pngUri(4096,4096)},{uri:pngUri(4096,4096)}]; })), /Decoded images/);
  assert.throws(() => validateModelBytes(altered(json => { json.images=[{uri:pngUri(2048,2048)}];json.textures=Array.from({length:5},()=>({source:0})); })), /Texture references/);
  assert.throws(() => validateModelBytes(altered(json => { json.images=Array.from({length:65},()=>({uri:pngUri()})); })), /images exceeds/);
});

test("repeated embedded image byte ranges cannot amplify encoded copies beyond the model budget", () => {
  // A PNG with a large ancillary chunk. Headers are enough for this preflight;
  // no image decoder runs and the second reference must fail the byte budget.
  const image = new Uint8Array(11*1024*1024), size=image.length-png.length-12;
  image.set(png.subarray(0,png.length-12));
  const start=png.length-12, view=new DataView(image.buffer);
  view.setUint32(start,size); view.setUint32(start+4,0x74455874);
  image.set(png.subarray(png.length-12),image.length-12);
  const binary=new Uint8Array(36+image.length); binary.set(image,36);
  const json=fixture(); json.buffers[0].byteLength=binary.length;
  json.bufferViews.push({buffer:0,byteOffset:36,byteLength:image.length});
  json.images=[{bufferView:1,mimeType:"image/png"},{bufferView:1,mimeType:"image/png"}];
  assert.throws(() => validateModelBytes(glb(json,binary)), /Repeated image sources/);
});

test("streaming model reads enforce the byte cap and cancel without waiting on provider cleanup", async () => {
  const bytes = new Uint8Array(glb());
  const result=await readModelResponse(new Response(new ReadableStream({start(controller){controller.enqueue(bytes.subarray(0,7));controller.enqueue(bytes.subarray(7));controller.close();}})));
  assert.deepEqual(new Uint8Array(result),bytes);
  let cancelled=0, released=0;
  const body={getReader(){return {async read(){return {done:false,value:new Uint8Array(MODEL_LIMITS.bytes+1)};},cancel(){cancelled++;return new Promise(()=>{});},releaseLock(){released++;}};}};
  await assert.rejects(readModelResponse({ok:true,headers:new Headers(),body}),/20 MiB/);
  assert.equal(cancelled,1);assert.equal(released,1);
  for(const options of [{ok:true,headers:new Headers({"content-length":String(MODEL_LIMITS.bytes+1)})},{ok:false,status:503,headers:new Headers()}]) {
    let cancelled=0;
    await assert.rejects(readModelResponse({...options,body:{cancel(){cancelled++;return new Promise(()=>{});}}}));
    assert.equal(cancelled,1);
  }
  const abort=new AbortController();abort.abort();let cancelledOnAbort=0;
  await assert.rejects(readModelResponse({body:{cancel(){cancelledOnAbort++;return new Promise(()=>{});}}},{signal:abort.signal}),{name:"AbortError"});
  assert.equal(cancelledOnAbort,1);
});
