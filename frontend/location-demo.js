import { createNearbyExperience } from "./lib/experience.js";
import { createLocationTracker } from "./lib/location.js";

function saveModel(bytes, name, doc, win) {
  const url = win.URL.createObjectURL(new Blob([bytes], { type: "model/gltf-binary" }));
  const link = doc.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 80) || "nearby-place"}.glb`;
  doc.body.appendChild(link);
  link.click();
  link.remove();
  win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
}

export function mountLocationDemo({ document: doc = globalThis.document, window: win = globalThis.window,
  createExperience = createNearbyExperience, createTracker = createLocationTracker, save = saveModel } = {}) {
  const element = id => doc.getElementById(id);
  const once = element("locate-once"), follow = element("follow-walk"), stop = element("stop-location");
  const status = element("location-status"), input = element("place-query"), search = element("search-place");
  const stage = element("model-stage"), modelStatus = element("model-status"), viewer = element("demo-viewer");
  const fallback = element("demo-fallback"), name = element("place-name"), kind = element("model-kind");
  const detail = element("model-detail"), source = element("place-source"), sourceLink = element("place-map");
  const download = element("download-model"), results = element("place-results"), list = element("place-list");
  const accuracy = element("accuracy-note");
  let experience, closed = false, active = false, trackingMode = "idle", latestPlaces = [];
  const listeners = new AbortController();
  const on = (node, event, callback) => node.addEventListener(event, callback, { signal: listeners.signal });
  function controls() {
    once.disabled = !experience || trackingMode !== "idle";
    follow.disabled = !experience || trackingMode === "once";
    follow.setAttribute("aria-pressed", String(trackingMode === "watch"));
    search.disabled = !experience;
    for (const button of doc.querySelectorAll(".example-place")) button.disabled = !experience;
    stop.disabled = !active && trackingMode === "idle";
  }
  function showSample() {
    viewer.hidden = false;
    name.textContent = "Space Needle";
    kind.textContent = "Included clay sample";
    detail.textContent = "Pick a place to make something new.";
    modelStatus.textContent = "Drag or use arrow keys to explore.";
  }
  function showResults({ places, label, warning }) {
    latestPlaces = places;
    list.replaceChildren();
    results.hidden = !places.length;
    element("results-heading").textContent = label ? `Near ${label}` : "Choose a nearby place";
    element("results-note").textContent = warning || "";
    element("results-note").hidden = !warning;
    for (const place of places) {
      const row = doc.createElement("li"), button = doc.createElement("button");
      const title = doc.createElement("span"), subtitle = doc.createElement("small");
      button.type = "button";
      button.dataset.placeId = place.id;
      button.setAttribute("aria-pressed", "false");
      title.textContent = place.name;
      subtitle.textContent = [place.address, place.kind, `${Math.round(place.distanceM)} m from search point`].filter(Boolean).join(" · ");
      button.append(title, subtitle);
      button.addEventListener("click", () => experience?.select(place.id));
      row.appendChild(button);
      list.appendChild(row);
    }
  }
  function showPlace(snapshot) {
    download.disabled = !snapshot;
    source.hidden = !snapshot;
    if (!snapshot) { sourceLink.removeAttribute("href"); return; }
    const { place } = snapshot;
    viewer.hidden = false;
    fallback.hidden = true;
    name.textContent = place.name;
    kind.textContent = `Map sculpture · ${place.kind}`;
    modelStatus.textContent = "Yours to spin, download, and build with.";
    detail.textContent = place.kind === "building"
      ? `${place.heightSource === "mapped" ? "Mapped height" : "Estimated height"}; colors and surface are illustrative. ${place.note || "Building shape from OpenStreetMap."}`
      : "Real mapped outline. Trees, colors, and surface are illustrative.";
    const safeSource = /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d+$/.test(place.sourceUrl);
    source.hidden = !safeSource;
    if (safeSource) sourceLink.href = place.sourceUrl;
    for (const button of list.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.placeId === place.id));
  }
  const tracker = createTracker({
    minDistance: 100,
    minInterval: 60000,
    onLocation(position) {
      accuracy.hidden = false;
      accuracy.textContent = `Device accuracy: about ${Math.round(position.accuracy)} m. Choose the place you recognize from the results.`;
      if (position.accuracy > 100) {
        experience?.reset();
        status.textContent = "This location is too approximate for a nearby shop. Search a public place, or wait for a more accurate reading.";
        return;
      }
      active = true;
      controls();
      experience?.search(position);
    },
    onState(state) {
      trackingMode = state.mode;
      status.textContent = state.message;
      if (["requesting", "stopped", "paused", "error"].includes(state.status)) {
        accuracy.hidden = true;
        accuracy.textContent = "";
        active = false;
        experience?.reset();
      }
      controls();
    },
  });
  on(once, "click", () => tracker.locate());
  on(follow, "click", () => tracker.mode === "watch" ? tracker.stop() : tracker.start());
  on(stop, "click", () => { tracker.stop(); input.value = ""; });
  function submit(query) {
    query = query.trim();
    if (!experience || !query) return;
    tracker.stop();
    active = true;
    controls();
    experience.search(query);
  }
  on(element("place-form"), "submit", event => { event.preventDefault(); submit(input.value); });
  for (const button of doc.querySelectorAll(".example-place")) on(button, "click", () => { input.value = button.dataset.query; submit(input.value); });
  on(download, "click", () => {
    if (experience?.current) save(experience.current.bytes, experience.current.place.name, doc, win);
  });

  const ready = createExperience({
    container: viewer,
    onResults: showResults,
    onPlace: showPlace,
    onState(state) {
      if (closed) return;
      const pending = ["loading", "searching", "building"].includes(state.status);
      stage.classList.toggle("is-revealing", pending);
      stage.setAttribute("aria-busy", String(pending));
      if (state.status === "idle") {
        active = false;
        showSample();
      } else if (state.status === "searching" || state.status === "building") {
        active = true;
        viewer.hidden = false;
        name.textContent = state.status === "searching" ? "Looking nearby…" : "Shaping your place…";
        kind.textContent = "Making something new";
        modelStatus.textContent = state.message;
        detail.textContent = "";
        status.textContent = state.message;
      } else if (state.status === "ready") {
        status.textContent = `${latestPlaces.length} mapped places found. Choose another to explore its shape.`;
      } else if (state.status === "error") {
        viewer.hidden = true;
        fallback.hidden = true;
        name.textContent = "No sculpture yet";
        kind.textContent = "Try another place";
        detail.textContent = "";
        modelStatus.textContent = state.message;
        status.textContent = state.message;
        download.disabled = true;
      }
      controls();
    },
  }).then(result => {
    if (closed) { result.dispose(); return null; }
    experience = result;
    fallback.hidden = true;
    controls();
    return result;
  }).catch(() => {
    if (closed) return null;
    stage.classList.remove("is-revealing");
    stage.setAttribute("aria-busy", "false");
    modelStatus.textContent = "The 3D viewer could not start. Enable WebGL or try another browser.";
    status.textContent = "The viewer is unavailable. Refresh to try again.";
    return null;
  });
  function dispose() {
    if (closed) return;
    closed = true;
    listeners.abort();
    tracker.dispose();
    experience?.dispose();
  }
  on(win, "pagehide", event => { if (!event.persisted) dispose(); });
  return { ready, dispose, tracker };
}

if (typeof document !== "undefined") mountLocationDemo();
