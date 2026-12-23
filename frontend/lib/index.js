import { createClayViewer } from "./viewer.js";
import { readModelResponse } from "./model-safety.js";
export { createClayPlace, findBuildings, moldClay } from "./clay/index.js";
export { createLocationTracker, getLocationPermission, isLocationSupported } from "./location.js";

export const seattleModelUrl = new URL("../clay/seattle.glb", import.meta.url).href;
export const seattlePreviewUrl = new URL("../clay/seattle.webp", import.meta.url).href;
export const goldenGatePreviewUrl = new URL("../clay/golden-gate.webp", import.meta.url).href;

/** Mount a clay viewer without depending on the demo's markup or global names. */
export async function createNearby3D({
  container,
  model = seattleModelUrl,
  poster = model === seattleModelUrl ? seattlePreviewUrl : undefined,
  label = "Explore this place in 3D",
  onViewChange,
  signal,
} = {}) {
  if (!container?.ownerDocument || typeof container.appendChild !== "function") {
    throw new TypeError("Nearby3D needs a DOM container element.");
  }
  const doc = container.ownerDocument;
  const root = doc.createElement("div");
  root.className = "nearby3d";
  const image = doc.createElement("img");
  image.className = "nearby3d__poster";
  image.alt = label;
  if (poster) image.src = poster;
  else image.hidden = true;
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "nearby3d__orbit";
  button.hidden = true;
  button.setAttribute("aria-label", `${label}. Drag or use arrow keys to rotate; Home resets the view.`);
  const canvas = doc.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  button.appendChild(canvas);
  root.append(image, button);
  container.appendChild(root);

  let viewer;
  try {
    let bytes;
    if (model instanceof ArrayBuffer) bytes = model;
    else if (ArrayBuffer.isView(model)) {
      bytes = model; // The validator enforces the cap before copying the view.
    } else {
      const response = await fetch(model, { signal });
      bytes = await readModelResponse(response, { signal });
    }
    signal?.throwIfAborted();
    viewer = await createClayViewer({ button, canvas, poster: image, bytes, onViewChange });
    signal?.throwIfAborted();
  } catch (error) {
    viewer?.dispose();
    root.remove();
    throw error;
  }

  return {
    setView: viewer.setView,
    reset: viewer.reset,
    replace: viewer.replace,
    dispose() {
      viewer.dispose();
      root.remove();
    },
  };
}
