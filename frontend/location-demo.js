import { createNearby3D } from "./lib/index.js";
import { createLocationTracker } from "./lib/location.js";

const once = document.getElementById("locate-once");
const follow = document.getElementById("follow-walk");
const stop = document.getElementById("stop-location");
const status = document.getElementById("location-status");
const readout = document.getElementById("location-readout");
const kind = document.getElementById("location-kind");
const latitude = document.getElementById("location-latitude");
const longitude = document.getElementById("location-longitude");
const accuracy = document.getElementById("location-accuracy");
const accuracyNote = document.getElementById("accuracy-note");

function clearReading() {
  readout.hidden = true;
  for (const node of [kind, latitude, longitude, accuracy]) node.textContent = "";
  accuracyNote.hidden = true;
}
function showReading(position, example = false) {
  kind.textContent = example ? "Example · Seattle, not your device" : "Latest device location";
  latitude.textContent = position.latitude.toFixed(5);
  longitude.textContent = position.longitude.toFixed(5);
  accuracy.textContent = example ? "Example only" : `± ${Math.round(position.accuracy)} m`;
  accuracyNote.hidden = example || position.accuracy <= 100;
  readout.hidden = false;
  stop.disabled = false;
}

const tracker = createLocationTracker({
  onLocation: position => showReading(position),
  onState(state) {
    status.textContent = state.message;
    once.disabled = state.mode !== "idle";
    follow.disabled = state.mode === "once";
    follow.setAttribute("aria-pressed", String(state.mode === "watch"));
    stop.disabled = state.mode === "idle" && readout.hidden;
    if (["requesting", "stopped", "paused", "error"].includes(state.status)) {
      clearReading();
      stop.disabled = state.mode === "idle";
    }
  },
});

once.addEventListener("click", () => tracker.locate());
follow.addEventListener("click", () => tracker.mode === "watch" ? tracker.stop() : tracker.start());
stop.addEventListener("click", () => tracker.stop());
document.getElementById("try-location-example").addEventListener("click", () => {
  tracker.stop();
  showReading({ latitude: 47.6205, longitude: -122.3493 }, true);
  status.textContent = "Showing example coordinates at the Space Needle. Device tracking is off.";
});

let viewer;
let pageClosed = false;
const modelStatus = document.getElementById("model-status");
createNearby3D({ container: document.getElementById("demo-viewer"), label: "Explore the Space Needle" })
  .then(result => {
    if (pageClosed) { result.dispose(); return; }
    viewer = result;
    document.getElementById("demo-fallback").hidden = true;
    modelStatus.textContent = "Drag or use arrow keys to explore the 3D sample.";
  })
  .catch(() => { modelStatus.textContent = "3D isn't available in this browser. The clay preview is shown instead."; });

window.addEventListener("pagehide", event => {
  if (!event.persisted) {
    pageClosed = true;
    tracker.dispose();
    viewer?.dispose();
  }
});
