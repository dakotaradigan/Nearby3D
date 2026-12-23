import { createNearby3D } from "./index.js";
import { createPlaceSculpture, exportSculptureGlb } from "./sculpture.js";
import { readModelResponse } from "./model-safety.js";

const emptyResults = () => ({ places: [], center: null, attribution: null });

function releaseSculpture(object) {
  const geometries = new Set();
  const materials = new Set();
  object?.traverse(node => {
    if (node.geometry) geometries.add(node.geometry);
    for (const material of node.material ? (Array.isArray(node.material) ? node.material : [node.material]) : []) {
      materials.add(material);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

function buildPlace(place) {
  const object = createPlaceSculpture(place);
  try { return exportSculptureGlb(object); }
  finally { releaseSculpture(object); }
}

function requestUrl(endpoint, input) {
  const parameters = new URLSearchParams();
  if (typeof input === "string") {
    const query = input.trim();
    if (!query || query.length > 160) throw new Error("Enter a place, city, or ZIP code (up to 160 characters).");
    parameters.set("query", query);
  } else {
    const { latitude, longitude } = input || {};
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
      throw new Error("A valid latitude and longitude are needed to find nearby places.");
    }
    parameters.set("latitude", String(latitude));
    parameters.set("longitude", String(longitude));
  }
  const url = String(endpoint);
  if (url.includes("#")) throw new Error("The place endpoint cannot contain a fragment.");
  return `${url}${url.includes("?") ? "&" : "?"}${parameters}`;
}

/**
 * A complete place lookup → clay mesh → viewer controller.
 * API keys, if an application uses them, belong behind `endpoint` on its server.
 * Nothing requests device location: connect an opt-in location tracker yourself.
 * Operational errors are reported through onState and resolve to null.
 */
export async function createNearbyExperience({
  container,
  endpoint = "/api/places",
  fetch: fetchImpl = globalThis.fetch,
  onState,
  onResults,
  onPlace,
  signal,
  initialModel,
  initialPoster,
  initialLabel = "Starting model",
} = {}, environment = {}) {
  const createViewer = environment.createViewer || createNearby3D;
  const build = environment.buildPlace || buildPlace;
  const loadInitial = environment.loadInitialModel;
  const hasInitial = Boolean(loadInitial || initialModel);
  if (!environment.createViewer && !container?.ownerDocument) throw new TypeError("Nearby3D needs a DOM container element.");
  const initialController = new AbortController();
  const abortInitial = () => initialController.abort();
  signal?.addEventListener("abort", abortInitial, { once: true });
  if (signal?.aborted) initialController.abort();
  const idleMessage = hasInitial
    ? `${initialLabel}. Enter a place or share your location to make another sculpture.`
    : "Enter a place or share your location to make a sculpture.";
  if (hasInitial) onState?.({ status: "loading", message: `Loading the ${initialLabel}…` });
  let sampleBytes;
  let viewer = null; // without an initial model it opens with the first place
  try {
    initialController.signal.throwIfAborted();
    if (loadInitial) {
      sampleBytes = await loadInitial(initialController.signal);
    } else if (!hasInitial) {
      sampleBytes = null;
    } else if (initialModel instanceof ArrayBuffer || ArrayBuffer.isView(initialModel)) {
      sampleBytes = initialModel;
    } else {
      const response = await fetchImpl(initialModel, { signal: initialController.signal });
      sampleBytes = await readModelResponse(response, { signal: initialController.signal });
    }
    initialController.signal.throwIfAborted();
    if (sampleBytes) viewer = await createViewer({ container, model: sampleBytes, poster: initialPoster, signal: initialController.signal });
    initialController.signal.throwIfAborted();
  } catch (error) {
    viewer?.dispose();
    onState?.({ status: "error", message: error.message || "The 3D viewer could not be started." });
    throw error;
  } finally {
    signal?.removeEventListener("abort", abortInitial);
  }

  let disposed = false;
  let revision = 0;
  let active = new AbortController();
  let rendering = Promise.resolve();
  let results = emptyResults();
  let current = null;
  let previous = null;

  const isCurrent = token => !disposed && revision === token && !active.signal.aborted;
  function begin() {
    active.abort();
    active = new AbortController();
    return { token: ++revision, signal: active.signal };
  }
  function clear() {
    current = null;
    results = emptyResults();
    onPlace?.(null);
    onResults?.(results);
  }
  function fail(error, token) {
    if (!isCurrent(token)) return null;
    current = null;
    onPlace?.(null);
    onState?.({ status: "error", message: error.message || "This place could not be built. Try another nearby place." });
    return null;
  }
  function replace(bytes, token, requestSignal) {
    // Serialize WebGL replacements. The signal also prevents a superseded GLTF
    // parse from swapping the visible scene after its request has been cancelled.
    rendering = rendering.catch(() => {}).then(async () => {
      if (!isCurrent(token)) return false;
      if (!bytes) {
        viewer?.dispose();
        viewer = null;
      } else if (viewer) {
        await viewer.replace(bytes, { signal: requestSignal });
      } else {
        const opened = await createViewer({ container, model: bytes, signal: requestSignal });
        if (disposed) { opened.dispose(); return false; }
        viewer = opened;
      }
      return isCurrent(token);
    });
    return rendering;
  }
  async function choose(place, token, requestSignal) {
    if (!isCurrent(token)) return null;
    onState?.({ status: "building", message: `Making a clay map sculpture of ${place.name}…`, place });
    if (!isCurrent(token)) return null;
    const fingerprint = JSON.stringify([place.id, place.geometry, place.heightM, place.heightSource]);
    const bytes = previous?.fingerprint === fingerprint ? previous.bytes : await build(place);
    if (!isCurrent(token)) return null;
    if (!(bytes instanceof ArrayBuffer)) throw new Error("The sculpture builder did not return a 3D model.");
    if (!await replace(bytes, token, requestSignal)) return null;
    // Map outlines need an elevated starting angle so shallow parks and water
    // remain readable. The viewer still permits free rotation afterwards.
    viewer.setView?.(-0.25, 0.55, false);
    previous = { fingerprint, bytes };
    current = { place, bytes, attribution: results.attribution };
    onPlace?.(current);
    if (!isCurrent(token)) return null;
    onState?.({ status: "ready", message: `${place.name} is ready. Drag to explore it in 3D.`, place });
    return current;
  }

  const experience = {
    async search(input) {
      if (disposed) return null;
      const request = begin();
      clear();
      if (!isCurrent(request.token)) return null;
      onState?.({ status: "searching", message: "Finding mapped places nearby…" });
      try {
        const url = requestUrl(endpoint, input);
        if (!isCurrent(request.token)) return null;
        const response = await fetchImpl(url, { signal: request.signal, headers: { Accept: "application/json" } });
        if (!isCurrent(request.token)) return null;
        // A proxy or misrouted endpoint can answer with HTML; report that
        // plainly instead of surfacing a JSON syntax error to visitors.
        const data = await response.json().catch(() => {
          throw new Error(response.ok ? "The place service returned an invalid result." : "The place service is unavailable. Please try again.");
        });
        if (!isCurrent(request.token)) return null;
        if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : data?.error?.message || "The place service is unavailable. Please try again.");
        if (!Array.isArray(data?.places)) throw new Error("The place service returned an invalid result.");
        const places = data.places.filter(place => place?.id && typeof place.name === "string" && place.geometry?.type === "Polygon" && Array.isArray(place.geometry.coordinates));
        if (!places.length) throw new Error("No usable building or park outline was found here. Try a nearby town, landmark, or park.");
        results = { ...data, places };
        onResults?.(results);
        return await choose(places[0], request.token, request.signal);
      } catch (error) { return fail(error, request.token); }
    },
    async select(id) {
      if (disposed) return null;
      const place = results.places.find(candidate => candidate.id === id);
      if (place && current?.place.id === id) return current;
      const request = begin();
      current = null;
      onPlace?.(null);
      try {
        if (!place) throw new Error("Choose a place from the current search results.");
        return await choose(place, request.token, request.signal);
      } catch (error) { return fail(error, request.token); }
    },
    async reset() {
      if (disposed) return null;
      const request = begin();
      previous = null;
      clear();
      if (!isCurrent(request.token)) return null;
      if (hasInitial) onState?.({ status: "loading", message: `Returning to the ${initialLabel}…` });
      try {
        if (!await replace(sampleBytes, request.token, request.signal)) return null;
        onState?.({ status: "idle", message: idleMessage });
        return true;
      } catch (error) { return fail(error, request.token); }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      revision++;
      active.abort();
      signal?.removeEventListener("abort", disposeOnAbort);
      current = null;
      previous = null;
      results = emptyResults();
      sampleBytes = null;
      viewer?.dispose();
    },
    get current() { return current; },
    get results() { return results; },
  };
  const disposeOnAbort = () => experience.dispose();
  signal?.addEventListener("abort", disposeOnAbort, { once: true });
  if (signal?.aborted) experience.dispose();
  else onState?.({ status: "idle", message: idleMessage });
  return experience;
}
