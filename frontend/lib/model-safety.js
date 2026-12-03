/** Resource limits for static, self-contained GLB sculptures. Validate before Three.js allocates or decodes. */
export const MODEL_LIMITS = Object.freeze({
  bytes: 20 * 1024 * 1024, jsonBytes: 20 * 1024 * 1024,
  geometryBytes: 64 * 1024 * 1024, vertices: 500000,
  nodes: 512, depth: 64, primitives: 256, images: 64,
  imageDimension: 4096, imagePixels: 16 * 1024 * 1024,
});
const allowedExtensions = new Set(["KHR_mesh_quantization", "KHR_materials_unlit", "KHR_texture_transform"]);
const componentBytes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const fail = message => { throw new Error(`Unsupported or unsafe GLB: ${message}`); };
const integer = (value, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= min && value <= max;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
function list(value, name, max) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) fail(`${name} exceeds its limit or is invalid.`);
  return value;
}
function reference(value, array, name) {
  if (!integer(value, 0, array.length - 1)) fail(`Invalid ${name} reference.`);
  return array[value];
}
function vector(value, length, name) {
  if (!Array.isArray(value) || value.length !== length || !value.every(Number.isFinite)) fail(`Invalid ${name}.`);
}

/** Read a Fetch response without first buffering an unbounded response body. */
export async function readModelResponse(response, { signal } = {}) {
  const cancelBody = () => { try { void Promise.resolve(response.body?.cancel()).catch(() => {}); } catch (_) {} };
  if (signal?.aborted) { cancelBody(); signal.throwIfAborted(); }
  if (!response.ok) { cancelBody(); throw new Error(`Nearby3D couldn't load the model (${response.status}).`); }
  const declared = Number(response.headers?.get("content-length"));
  if (declared > MODEL_LIMITS.bytes) {
    cancelBody();
    fail("The model exceeds the 20 MiB download limit.");
  }
  if (!response.body?.getReader) fail("A readable model response is required.");
  const reader = response.body.getReader();
  const cancel = () => { try { void Promise.resolve(reader.cancel(signal?.reason)).catch(() => {}); } catch (_) {} };
  signal?.addEventListener("abort", cancel, { once: true });
  let data = new Uint8Array(integer(declared, 1, MODEL_LIMITS.bytes) ? declared : 65536), size = 0;
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      if (!(value instanceof Uint8Array)) fail("Invalid model response chunk.");
      if (value.byteLength > MODEL_LIMITS.bytes - size) fail("The model exceeds the 20 MiB download limit.");
      if (size + value.byteLength > data.length) {
        const next = new Uint8Array(Math.min(MODEL_LIMITS.bytes, Math.max(data.length * 2, size + value.byteLength)));
        next.set(data.subarray(0, size)); data = next;
      }
      data.set(value, size); size += value.byteLength;
    }
    return size === data.byteLength ? data.buffer : data.buffer.slice(0, size);
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
    try { reader.releaseLock(); } catch (_) {}
  }
}

function normalize(input) {
  const length = input?.byteLength;
  if (!integer(length, 28, MODEL_LIMITS.bytes)) fail("The model must be a GLB of at most 20 MiB.");
  if (input instanceof ArrayBuffer) return input;
  if (ArrayBuffer.isView(input) && input.buffer instanceof ArrayBuffer) return input.buffer.slice(input.byteOffset, input.byteOffset + length);
  fail("Model bytes must be an ArrayBuffer or typed array.");
}

/** Returns normalized bytes, or rejects before any GLTFLoader work. */
export function validateModelBytes(input) {
  const bytes = normalize(input), view = new DataView(bytes);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.byteLength) fail("Invalid GLB header.");
  const jsonLength = view.getUint32(12, true), binHeader = 20 + jsonLength;
  if (!jsonLength || jsonLength % 4 || jsonLength > MODEL_LIMITS.jsonBytes || binHeader + 8 > bytes.byteLength || view.getUint32(16, true) !== 0x4e4f534a) fail("Invalid or oversized GLB JSON chunk.");
  const binLength = view.getUint32(binHeader, true);
  if (binLength % 4 || binHeader + 8 + binLength !== bytes.byteLength || view.getUint32(binHeader + 4, true) !== 0x004e4942) fail("Invalid GLB binary chunk.");
  let text, json;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes, 20, jsonLength)); }
  catch (_) { fail("Invalid GLB JSON encoding."); }
  checkJsonStructure(text);
  try { json = JSON.parse(text); }
  catch (_) { fail("Invalid GLB JSON."); }
  if (!record(json) || json.asset?.version !== "2.0" || json.asset.minVersion && json.asset.minVersion !== "2.0") fail("Only glTF 2.0 models are supported.");
  checkExtensions(json);
  for (const field of ["animations", "skins", "cameras"]) if (json[field] !== undefined && (!Array.isArray(json[field]) || json[field].length)) fail("Only static mesh sculptures are supported.");
  const buffers = list(json.buffers, "buffers", 1);
  if (buffers.length !== 1 || !record(buffers[0]) || buffers[0].uri !== undefined || !integer(buffers[0].byteLength, 0, binLength) || binLength - buffers[0].byteLength > 3) fail("The model must contain one embedded geometry buffer.");
  const binary = new DataView(bytes, binHeader + 8, buffers[0].byteLength);
  const views = list(json.bufferViews, "buffer views", 4096);
  for (const item of views) {
    if (!record(item) || item.buffer !== 0 || !integer(item.byteOffset ?? 0) || !integer(item.byteLength, 1) || (item.byteOffset ?? 0) + item.byteLength > binary.byteLength) fail("Buffer view lies outside the embedded buffer.");
    if (item.byteStride !== undefined && (!integer(item.byteStride, 4, 252) || item.byteStride % 4)) fail("Invalid buffer stride.");
  }
  const accessors = list(json.accessors, "accessors", 2048);
  let decodedBytes = 0;
  const infos = accessors.map(accessor => {
    if (!record(accessor) || typeof accessor.type !== "string" || !Object.hasOwn(components, accessor.type) || typeof accessor.componentType !== "number" || !Object.hasOwn(componentBytes, accessor.componentType) || !integer(accessor.count, 1, MODEL_LIMITS.vertices)) fail("Accessor count or type exceeds the model limits.");
    const width = components[accessor.type], unit = componentBytes[accessor.componentType], size = width * unit;
    const byteOffset = accessor.byteOffset ?? 0;
    if (!integer(byteOffset) || byteOffset % unit) fail("Invalid accessor offset.");
    if (accessor.normalized !== undefined && typeof accessor.normalized !== "boolean") fail("Invalid accessor normalization.");
    let source, stride = size;
    if (accessor.bufferView !== undefined) {
      source = reference(accessor.bufferView, views, "accessor buffer view");
      stride = source.byteStride ?? size;
      if (stride < size || stride % unit || ((source.byteOffset ?? 0) + byteOffset) % unit || byteOffset + (accessor.count - 1) * stride + size > source.byteLength) fail("Accessor range lies outside its buffer view.");
    } else if (byteOffset) fail("An accessor without a buffer view cannot have an offset.");
    decodedBytes += accessor.count * Math.max(size, stride);
    if (accessor.sparse !== undefined) decodedBytes += accessor.count * size;
    if (decodedBytes > MODEL_LIMITS.geometryBytes) fail("Decoded geometry exceeds 64 MiB.");
    for (const field of ["min", "max"]) if (accessor[field] !== undefined) vector(accessor[field], width, `accessor ${field}`);
    let sparse = null;
    if (accessor.sparse !== undefined) {
      const item = accessor.sparse;
      if (!record(item) || !integer(item.count, 1, accessor.count) || !record(item.indices) || !record(item.values) || ![5121, 5123, 5125].includes(item.indices.componentType)) fail("Invalid sparse accessor.");
      const indices = reference(item.indices.bufferView, views, "sparse index buffer"), values = reference(item.values.bufferView, views, "sparse value buffer");
      const indexBytes = componentBytes[item.indices.componentType], indexOffset = item.indices.byteOffset ?? 0, valueOffset = item.values.byteOffset ?? 0;
      if (indices.byteStride !== undefined || values.byteStride !== undefined || !integer(indexOffset) || !integer(valueOffset) || ((indices.byteOffset ?? 0) + indexOffset) % indexBytes || ((values.byteOffset ?? 0) + valueOffset) % unit || indexOffset + item.count * indexBytes > indices.byteLength || valueOffset + item.count * size > values.byteLength) fail("Sparse accessor range is invalid.");
      let previous = -1;
      for (let i = 0; i < item.count; i++) {
        const index = readComponent(binary, (indices.byteOffset ?? 0) + indexOffset + i * indexBytes, item.indices.componentType);
        if (index <= previous || index >= accessor.count) fail("Sparse indices must be ordered and inside the accessor.");
        previous = index;
      }
      sparse = { count: item.count, indexType: item.indices.componentType, indexStart: (indices.byteOffset ?? 0) + indexOffset, indexBytes, valueStart: (values.byteOffset ?? 0) + valueOffset };
    }
    const info = { ...accessor, width, unit, stride, start: source ? (source.byteOffset ?? 0) + byteOffset : null, sparse };
    // Prevent NaN/Infinity from reaching transforms, bounds, or GPU attributes.
    if (accessor.componentType === 5126) visitValues(info, binary, value => { if (!Number.isFinite(value)) fail("Non-finite vertex data."); });
    return info;
  });

  const images = list(json.images, "images", MODEL_LIMITS.images);
  let pixels = 0, encodedImageBytes = 0;
  const imagePixels = images.map(image => {
    if (!record(image) || (image.uri === undefined) === (image.bufferView === undefined)) fail("Images need exactly one embedded source.");
    let data, mime;
    if (image.uri !== undefined) {
      if (typeof image.uri !== "string") fail("Invalid embedded image URI.");
      const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]*={0,2})$/.exec(image.uri);
      if (!match || !match[2].length || match[2].length % 4) fail("Only embedded PNG, JPEG, and WebP image data is supported.");
      mime = match[1];
      encodedImageBytes += match[2].length / 4 * 3 - (match[2].endsWith("==") ? 2 : match[2].endsWith("=") ? 1 : 0);
      if (encodedImageBytes > MODEL_LIMITS.bytes) fail("Repeated image sources exceed 20 MiB.");
      let decoded;
      try { decoded = atob(match[2]); } catch (_) { fail("Invalid base64 image."); }
      data = Uint8Array.from(decoded, character => character.charCodeAt(0));
    } else {
      const item = reference(image.bufferView, views, "image buffer view");
      mime = image.mimeType;
      encodedImageBytes += item.byteLength;
      if (encodedImageBytes > MODEL_LIMITS.bytes) fail("Repeated image sources exceed 20 MiB.");
      data = new Uint8Array(bytes, binHeader + 8 + (item.byteOffset ?? 0), item.byteLength);
    }
    const [width, height] = imageDimensions(data, mime);
    if (!integer(width, 1, MODEL_LIMITS.imageDimension) || !integer(height, 1, MODEL_LIMITS.imageDimension)) fail("Image dimensions exceed 4096 pixels.");
    pixels += width * height;
    if (pixels > MODEL_LIMITS.imagePixels) fail("Decoded images exceed 16 Mi pixels.");
    return width * height;
  });
  const textures = list(json.textures, "textures", 256), samplers = list(json.samplers, "samplers", 256);
  let texturePixels = 0;
  for (const texture of textures) {
    if (!record(texture)) fail("Invalid texture.");
    texturePixels += reference(texture.source, imagePixels, "texture image");
    if (texturePixels > MODEL_LIMITS.imagePixels) fail("Texture references exceed 16 Mi pixels.");
    if (texture.sampler !== undefined) reference(texture.sampler, samplers, "texture sampler");
  }
  const materials = list(json.materials, "materials", 256);
  for (const material of materials) {
    if (!record(material)) fail("Invalid material.");
    for (const texture of [material.pbrMetallicRoughness?.baseColorTexture, material.pbrMetallicRoughness?.metallicRoughnessTexture, material.normalTexture, material.occlusionTexture, material.emissiveTexture]) if (texture !== undefined) {
      if (!record(texture)) fail("Invalid material texture.");
      reference(texture.index, textures, "material texture");
    }
  }
  const meshes = list(json.meshes, "meshes", MODEL_LIMITS.primitives);
  const indexMaximum = new Map();
  let primitives = 0;
  const meshVertices = meshes.map(mesh => {
    if (!record(mesh) || mesh.weights !== undefined) fail("Morph targets are not supported.");
    const entries = list(mesh.primitives, "primitives", MODEL_LIMITS.primitives);
    if (!entries.length) fail("A mesh needs primitives.");
    let vertices = 0;
    for (const primitive of entries) {
      if (++primitives > MODEL_LIMITS.primitives || !record(primitive) || !record(primitive.attributes) || primitive.targets !== undefined || (primitive.mode ?? 4) !== 4) fail("Only bounded static triangle primitives are supported.");
      const position = reference(primitive.attributes.POSITION, infos, "position accessor");
      if (position.type !== "VEC3") fail("Positions must be VEC3 values.");
      for (const [semantic, id] of Object.entries(primitive.attributes)) {
        if (!["POSITION", "NORMAL", "TANGENT", "TEXCOORD_0", "TEXCOORD_1", "COLOR_0"].includes(semantic)) fail("Unsupported mesh attribute.");
        if (reference(id, infos, "attribute accessor").count !== position.count) fail("Mesh attribute counts disagree.");
      }
      let count = position.count;
      if (primitive.indices !== undefined) {
        const indices = reference(primitive.indices, infos, "index accessor");
        if (indices.type !== "SCALAR" || ![5121, 5123, 5125].includes(indices.componentType) || indices.normalized) fail("Invalid triangle index type.");
        if (!indexMaximum.has(indices)) {
          let max = 0;
          visitValues(indices, binary, value => { max = Math.max(max, value); });
          indexMaximum.set(indices, max);
        }
        if (indexMaximum.get(indices) >= position.count) fail("Triangle index lies outside its vertex accessor.");
        count = indices.count;
      }
      if (count % 3) fail("Triangle vertex counts must be divisible by three.");
      vertices += count;
      if (vertices > MODEL_LIMITS.vertices) fail("Mesh triangle vertices exceed 500,000.");
      if (primitive.material !== undefined) reference(primitive.material, materials, "mesh material");
    }
    return vertices;
  });
  const nodes = list(json.nodes, "nodes", MODEL_LIMITS.nodes);
  const parents = new Array(nodes.length).fill(-1);
  let rendered = 0;
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    if (!record(node) || node.skin !== undefined || node.weights !== undefined || node.camera !== undefined) fail("Only static mesh nodes are supported.");
    if (node.mesh !== undefined) rendered += reference(node.mesh, meshVertices, "node mesh");
    if (rendered > MODEL_LIMITS.vertices) fail("Instanced triangle vertices exceed 500,000.");
    for (const [field, length] of [["matrix", 16], ["translation", 3], ["rotation", 4], ["scale", 3]]) if (node[field] !== undefined) vector(node[field], length, `node ${field}`);
    for (const child of list(node.children, "node children", MODEL_LIMITS.nodes)) {
      reference(child, nodes, "child node");
      if (parents[child] !== -1) fail("Nodes cannot have multiple parents.");
      parents[child] = index;
    }
  }
  for (let index = 0; index < nodes.length; index++) {
    const seen = new Set();
    let current = index;
    while (current !== -1) {
      if (seen.has(current)) fail("Scene graph contains a cycle.");
      seen.add(current);
      if (seen.size > MODEL_LIMITS.depth) fail("Scene graph exceeds 64 levels.");
      current = parents[current];
    }
  }
  const scenes = list(json.scenes, "scenes", 16);
  if (!scenes.length || !nodes.length || !rendered) fail("A sculpture needs a mesh scene.");
  reference(json.scene ?? 0, scenes, "default scene");
  for (const scene of scenes) {
    if (!record(scene)) fail("Invalid scene.");
    const roots = list(scene.nodes, "scene roots", MODEL_LIMITS.nodes);
    if (new Set(roots).size !== roots.length) fail("Repeated scene roots are not supported.");
    for (const root of roots) { reference(root, nodes, "scene root"); if (parents[root] !== -1) fail("Scene roots must be parentless."); }
  }
  return bytes;
}

// Reject structural expansion before JSON.parse creates arrays/objects. Long
// quoted base64 strings remain supported within the overall20MiB file limit.
function checkJsonStructure(text) {
  const stack = [];
  let quoted = false, escaped = false, tokens = 0;
  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
      continue;
    }
    if (character === '"') { quoted = true; continue; }
    if (character === "{" || character === "[") {
      stack.push({ kind: character, commas: 0 }); tokens++;
      if (stack.length > MODEL_LIMITS.depth) fail("Model JSON is too deeply nested.");
    } else if (character === "}" || character === "]") {
      const parent = stack.pop();
      if (!parent || parent.kind !== (character === "}" ? "{" : "[")) fail("Invalid GLB JSON structure.");
    } else if (character === "," || character === ":") {
      tokens++;
      const parent = stack.at(-1);
      if (character === "," && parent?.kind === "[" && ++parent.commas >= 4096) fail("Model JSON arrays exceed their structural limit.");
    }
    if (tokens > 100000) fail("Model JSON exceeds its structural limit.");
  }
  if (quoted || stack.length) fail("Invalid GLB JSON structure.");
}

function checkExtensions(json) {
  for (const field of ["extensionsUsed", "extensionsRequired"]) for (const extension of list(json[field], field, 3)) if (!allowedExtensions.has(extension)) fail(`Unsupported extension: ${extension}.`);
  const pending = [[json, 0]];
  let properties = 0;
  while (pending.length) {
    const [value, depth] = pending.pop();
    if (!value || typeof value !== "object") continue;
    if (depth > MODEL_LIMITS.depth) fail("Model JSON is too deeply nested.");
    if (Array.isArray(value) && value.length > 4096) fail("Model JSON arrays exceed their structural limit.");
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      if (++properties > 50000) fail("Model JSON exceeds its structural limit.");
      const child = value[key];
      if (key === "extensions") {
        if (!record(child)) fail("Invalid extensions object.");
        for (const extension in child) if (Object.hasOwn(child, extension) && !allowedExtensions.has(extension)) fail(`Unsupported extension: ${extension}.`);
      }
      if (child && typeof child === "object") pending.push([child, depth + 1]);
    }
  }
}
function readComponent(view, offset, type) {
  switch (type) {
    case 5120: return view.getInt8(offset);
    case 5121: return view.getUint8(offset);
    case 5122: return view.getInt16(offset, true);
    case 5123: return view.getUint16(offset, true);
    case 5125: return view.getUint32(offset, true);
    case 5126: return view.getFloat32(offset, true);
  }
}
function visitValues(info, binary, callback) {
  let sparseIndex = 0;
  const sparse = info.sparse;
  for (let index = 0; index < info.count; index++) {
    const replaced = sparse && sparseIndex < sparse.count && readComponent(binary, sparse.indexStart + sparseIndex * sparse.indexBytes, sparse.indexType) === index;
    for (let axis = 0; axis < info.width; axis++) {
      const offset = replaced ? sparse.valueStart + (sparseIndex * info.width + axis) * info.unit : info.start === null ? null : info.start + index * info.stride + axis * info.unit;
      callback(offset === null ? 0 : readComponent(binary, offset, info.componentType));
    }
    if (replaced) sparseIndex++;
  }
}

/** Inspect compressed-image headers without invoking an image decoder. */
function imageDimensions(bytes, mime) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), length = bytes.byteLength;
  if (mime === "image/png") {
    if (length < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) fail("Invalid PNG header.");
    const depths = { 0: [1,2,4,8,16], 2: [8,16], 3: [1,2,4,8], 4: [8,16], 6: [8,16] };
    if (!depths[bytes[25]]?.includes(bytes[24]) || bytes[26] || bytes[27] || bytes[28] > 1) fail("Unsupported PNG image header.");
    let imageData = false, ended = false;
    for (let offset = 8; offset + 12 <= length;) {
      const size = view.getUint32(offset), kind = view.getUint32(offset + 4);
      if (size > length - offset - 12) fail("Invalid PNG chunk.");
      if ([0x6163544c, 0x6663544c, 0x66644154].includes(kind) || offset !== 8 && kind === 0x49484452) fail("Animated or repeated-header PNGs are not supported.");
      if (kind === 0x49444154 && size > 0) imageData = true;
      if (kind === 0x49454e44) { if (size || offset + 12 !== length) fail("Invalid PNG ending."); ended = true; break; }
      offset += size + 12;
    }
    if (!imageData || !ended) fail("PNG image data or ending is missing.");
    return [view.getUint32(16), view.getUint32(20)];
  }
  if (mime === "image/jpeg") {
    if (length < 4 || view.getUint16(0) !== 0xffd8) fail("Invalid JPEG header.");
    let dimensions;
    for (let offset = 2; offset < length;) {
      if (bytes[offset++] !== 0xff) fail("Invalid JPEG marker.");
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd9) { if (!dimensions || offset !== length) fail("Invalid JPEG ending."); return dimensions; }
      if (marker === 0 || marker === 0x01 || marker >= 0xd0 && marker <= 0xd8) fail("Invalid JPEG marker.");
      if (offset + 2 > length) fail("Truncated JPEG header.");
      const size = view.getUint16(offset);
      if (size < 2 || size > length - offset) fail("Invalid JPEG segment.");
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (size < 8 || dimensions || ![0xc0, 0xc1, 0xc2].includes(marker)) fail("Invalid JPEG frame header.");
        if (bytes[offset + 2] !== 8 || ![1,3,4].includes(bytes[offset + 7]) || size !== 8 + 3 * bytes[offset + 7]) fail("Unsupported JPEG frame header.");
        dimensions = [view.getUint16(offset + 5), view.getUint16(offset + 3)];
      }
      if (marker === 0xda) {
        if (!dimensions || offset + size + 2 > length || view.getUint16(length - 2) !== 0xffd9) fail("Incomplete JPEG scan.");
        return dimensions;
      }
      offset += size;
    }
    fail("JPEG dimensions or ending are missing.");
  }
  if (mime === "image/webp") {
    if (length < 20 || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57454250 || view.getUint32(4, true) + 8 !== length) fail("Invalid WebP header.");
    let canvas, dimensions;
    const u24 = offset => bytes[offset] | bytes[offset + 1] << 8 | bytes[offset + 2] << 16;
    let offset = 12;
    for (; offset + 8 <= length;) {
      const kind = view.getUint32(offset), size = view.getUint32(offset + 4, true), start = offset + 8;
      if (size + size % 2 > length - start) fail("Invalid WebP chunk.");
      if (kind === 0x414e494d || kind === 0x414e4d46) fail("Animated WebP is not supported.");
      if (kind === 0x56503858) {
        if (size !== 10 || offset !== 12 || canvas || bytes[start] & 0xc3 || bytes[start + 1] || bytes[start + 2] || bytes[start + 3]) fail("Invalid or animated WebP canvas.");
        canvas = [u24(start + 4) + 1, u24(start + 7) + 1];
      } else if (kind === 0x56503820) {
        if (size < 10 || dimensions || bytes[start] & 1 || bytes[start + 3] !== 0x9d || bytes[start + 4] !== 0x01 || bytes[start + 5] !== 0x2a) fail("Invalid WebP frame.");
        dimensions = [view.getUint16(start + 6, true) & 0x3fff, view.getUint16(start + 8, true) & 0x3fff];
      } else if (kind === 0x5650384c) {
        if (size < 5 || dimensions || bytes[start] !== 0x2f || bytes[start + 4] & 0xe0) fail("Invalid lossless WebP frame.");
        dimensions = [1 + (bytes[start + 1] | (bytes[start + 2] & 0x3f) << 8), 1 + ((bytes[start + 2] >> 6) | bytes[start + 3] << 2 | (bytes[start + 4] & 0x0f) << 10)];
      }
      offset = start + size + (size % 2);
    }
    if (offset !== length || !dimensions || canvas && (canvas[0] !== dimensions[0] || canvas[1] !== dimensions[1])) fail("WebP frame dimensions disagree.");
    return dimensions;
  }
  fail("Only PNG, JPEG, and WebP images are supported.");
}
