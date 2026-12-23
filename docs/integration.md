# Build map sculptures with Nearby3D

This guide covers the simpler map sculptures. For the clay places in the README pictures, see [Clay places](clay.md).

Nearby3D provides composable tools for building clay-style 3D experiences from location data. Generate a mesh from GeoJSON, display a GLB, or connect location updates to your app. The example combines these tools into **place lookup → mapped outline → clay mesh → rotatable viewer → GLB download**.

| Import | Use it for |
| --- | --- |
| `nearby3d/sculpture` | Create a Three.js Group from a mapped polygon and export GLB bytes. |
| `nearby3d` | Display and rotate a GLB in a browser container. |
| `nearby3d/location` | Request opt-in browser location and manage foreground updates. |
| `nearby3d/experience` | Coordinate place lookup, mesh creation, selection, and display. |
| `nearby3d/server` | Resolve place queries with the example Photon/Overpass connector. |

## Install

```sh
npm install github:dakotaradigan/Nearby3D
```

Use a browser bundler that supports `new URL(..., import.meta.url)` assets, such as Vite. Create the viewer after its container exists and dispose it on component unmount. Three.js 0.160 or newer is a peer dependency, so the package and your app share one copy. With Vite 7 or older, add `optimizeDeps: { exclude: ["nearby3d"] }` to your Vite config, or the included Seattle sample does not load in development.

## Add the browser experience

```js
import { createNearbyExperience } from "nearby3d/experience";
import "nearby3d/style.css";

const nearby = await createNearbyExperience({
  container: document.querySelector("#place"),
  endpoint: "/api/places",
  onState({ status, message }) {
    document.querySelector("#status").textContent = message;
  },
  onResults({ places }) {
    // Render choices; call nearby.select(place.id) when clicked.
    renderPlaceChoices(places);
  },
  onPlace(snapshot) {
    // null while searching/resetting; otherwise { place, bytes, attribution }.
    setDownloadEnabled(Boolean(snapshot));
  },
});

await nearby.search("Kyoto, Japan");
// await nearby.search({ latitude: 47.6205, longitude: -122.3493 });
// await nearby.select(nearby.results.places[1].id);
// await nearby.reset(); // Cancel work, clear results, return to the Seattle sample.
// nearby.dispose();
```

Provide the `#place` container, a status element, and your own choice/download UI. A width such as `280px` produces a compact square viewer. The callback helpers above belong to your app; `frontend/location-demo.js` shows the complete ready-to-run frontend.

`search()` automatically builds the first usable result. `select(id)` builds another result from that search without another provider lookup. Both resolve to `{ place, bytes, attribution }` on success and `null` on operational failure; display errors from `onState`. New searches cancel older requests and stale results cannot replace the latest selection. `current` is `null` while pending or after failure, so disable downloads then. An optional `signal` cancels initialization and disposes the experience when aborted.

Pass `initialModel` (GLB URL or bytes), `initialPoster`, and `initialLabel` to replace the Seattle sample that shows first and after `reset()`. Status messages use `initialLabel`.

State statuses are `loading`, `idle`, `searching`, `building`, `ready`, and `error`. Add a blur/reveal class during pending states, as the included frontend does. The sculpture is real geometry; the transition is visual feedback.

## Mount the Node service

`npm run dev` serves the frontend and `/api/places` locally. Mount the same handler in an existing Node app:

```js
import { createServer } from "node:http";
import { createPlaceService } from "nearby3d/server";
import { createPlacesHandler } from "nearby3d/server/handler";

const service = createPlaceService({
  geocoderUrl: process.env.NEARBY3D_GEOCODER_URL || undefined,
  overpassUrl: process.env.NEARBY3D_OVERPASS_URL || undefined,
});
const handlePlaces = createPlacesHandler({ service });

createServer(async (request, response) => {
  if (await handlePlaces(request, response)) return;
  // Serve your application/assets here, or pass to your existing handler.
  response.writeHead(404);
  response.end("Not found");
}).listen(8090, "127.0.0.1");
```

The handler accepts `GET /api/places?query=Kyoto%2C%20Japan` or `GET /api/places?latitude=47.6205&longitude=-122.3493`, with one input form per request. It returns `true` when handled and `false` for another route. Keep it on the same origin as your frontend; configure your development proxy if using a separate frontend dev server. Do not include query strings in access logs because coordinate requests contain location data.

For non-HTTP use, call `await service.search({ query: "98038" })` or `await service.search({ latitude, longitude, signal })`. Results include `center`, `label`, `places`, `attribution`, and an optional coverage warning. Each place has an OSM ID, name, kind, distance, source URL, address when mapped, and a GeoJSON Polygon. Buildings also include height and its source. A shop in a shared building includes a separate building source and explanatory note.

The example uses public Photon and Dresel Overpass endpoints. It allows one lookup at a time, at least two seconds apart, and caches public map responses in memory for up to five minutes. Device locations and typed queries are not cached to disk. See [Provider setup](providers.md) for service requirements and configuration.

## Bring your own data and services

Set a Photon-compatible search endpoint and an Overpass interpreter endpoint before starting the app. Replace these example URLs with your deployment's URLs:

```sh
export NEARBY3D_GEOCODER_URL='https://geocoder.example/api/'
export NEARBY3D_OVERPASS_URL='https://maps.example/api/interpreter'
npm run dev
```

Self-hosted HTTP endpoints are also supported. With the packaged service, pass the URLs as `createPlaceService({ geocoderUrl, overpassUrl })`, as shown above. Each endpoint must implement the expected protocol; Google Maps requires the separate Python adapter rather than a Photon URL. Handle provider authentication in a server-side adapter or proxy. See [Provider setup](providers.md) for the available integrations.

To use another map source, implement `/api/places` with the response shape above, or pass its GeoJSON polygons directly to `createPlaceSculpture`. The builder and GLB exporter run locally without provider requests. The viewer also accepts existing GLBs. Retain the data's attribution when displaying or exporting models.

## Download the current mesh

```js
function downloadCurrent(nearby) {
  if (!nearby.current) return;
  const blob = new Blob([nearby.current.bytes], { type: "model/gltf-binary" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "my-nearby-place.glb";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
```

The GLB includes mesh/material data and source metadata. Preserve its attribution when sharing it. A map sculpture reflects a mapped outline; colors, decorative trees, and missing heights are interpretations. It contains no physics or collision behavior; add those in your game engine as needed.

## Use only the viewer or builder

```js
import { createNearby3D } from "nearby3d";
import "nearby3d/style.css";

const viewer = await createNearby3D({
  container: document.querySelector("#reward"),
  model: "/models/my-place.glb",
  label: "Explore this place",
});

viewer.setView(Math.PI / 4, 0.12);
// await viewer.replace(nextGlbBytes);
// viewer.dispose();
```

Omit `model` to use the included Space Needle. `model` accepts a URL, ArrayBuffer, or typed array; `poster` supplies an optional loading image. Await replacements, or use `createNearbyExperience` for managed selection and cancellation. Disposal removes only the viewer's own elements and releases its renderer and listeners.

Models must be static, self-contained GLB 2.0 files within the viewer's size and decoded-resource limits. External image/buffer URLs and unsupported features are rejected before rendering. See [security and resource limits](security.md) before connecting uploaded or generated assets.

For your own map data, import `createPlaceSculpture` and `exportSculptureGlb` from `nearby3d/sculpture`. Pass a place with `id`, `name`, `kind` (`building`, `park`, or `water`), and a closed GeoJSON Polygon in longitude/latitude order. Optional `heightM` and `heightSource` describe building height. The builder returns a Three.js Group; the exporter returns GLB bytes. Dispose the group's geometries and materials when finished.

## Add device location

Connect `createLocationTracker` to explicit location buttons and pass accepted fixes to `nearby.search(position)`. See [the complete location example](location.md). The included app waits for an accuracy estimate of 100 meters or better and throttles walking searches; a location fix is not proof of an exact storefront match.

## Optional AI studio

The Python studio exposes `/studio.html` and `/api/clay/*` for Google place lookup, optional Jev ranking, and Meshy text-to-3D generation. Configure server-side credentials and generation limits using [Provider setup](providers.md). The studio uses a separate API from `/api/places`; its text-to-3D models are interpretations, not verified storefront reconstructions. Live paid generation has not been verified end to end.
