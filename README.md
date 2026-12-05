# Nearby3D

**Composable location and clay-style 3D tools for JavaScript.**

Turn mapped buildings, parks, and water into small 3D models. Build meshes from GeoJSON, display rotatable GLBs, and connect opt-in location updates to your application.

Use the pieces together or on their own: make nearby places collectible in a game, add a spinnable landmark to a social check-in, or build a gallery of travel keepsakes.

## Install

```sh
npm install github:dakotaradigan/Nearby3D
```

Install from GitHub; the package is not yet published on the npm registry. Browser examples use a bundler with asset URL support, such as Vite. The package has no runtime dependencies: Three.js is included. TypeScript types are included for every entry point.

## Add a 3D viewer

Add a container to your page:

```html
<div id="place" style="width: 280px"></div>
```

```js
import { createNearby3D } from "nearby3d";
import "nearby3d/style.css";

const viewer = await createNearby3D({
  container: document.querySelector("#place"),
});

// Defaults to the included Space Needle model.
// Pass model: "/models/your-place.glb" to load your own.
// viewer.dispose() when your component unmounts.
```

Drag or use arrow keys to rotate. Use `await viewer.replace(glbBytes)` to update the model without remounting the viewer.

## Choose your building blocks

| Import | API | Use it to |
| --- | --- | --- |
| `nearby3d/sculpture` | `createPlaceSculpture(place)` | Turn a GeoJSON Polygon into a Three.js Group with clay-style materials. |
| `nearby3d/sculpture` | `exportSculptureGlb(group)` | Export a generated sculpture as GLB bytes for sharing or a game engine. |
| `nearby3d` | `createNearby3D(options)` | Mount a rotatable GLB viewer in an existing page or component. |
| `nearby3d/location` | `createLocationTracker(options)` | Request location once or receive foreground updates after the user opts in. |
| `nearby3d/experience` | `createNearbyExperience(options)` | Connect place lookup, mesh generation, selection, and rendering. |
| `nearby3d/server` | `createPlaceService(options)` | Resolve place searches and nearby map geometry on a Node server. |

The builder accepts a place with a `name`, `kind` (`building`, `park`, or `water`), and GeoJSON `geometry`. The viewer accepts a model URL, ArrayBuffer, or typed array. Use your application's data flow and UI around these APIs; see [integration examples](docs/integration.md) and [location controls](docs/location.md).

## Use device location

`createLocationTracker` wraps the browser Geolocation API. Creating it never prompts. The browser asks for permission only when you call `locate()` or `start()`, so call them from a button click.

```js
import { createLocationTracker, getLocationPermission } from "nearby3d/location";

// Check the permission state without prompting:
// "granted" | "denied" | "prompt" | "unsupported" | "unknown"
if ((await getLocationPermission()) === "denied") showSearchBox();

const location = createLocationTracker({
  maxAccuracy: 100,               // ignore readings worse than 100 m
  fallback: { latitude: 47.6062, longitude: -122.3321, label: "Seattle" }, // optional
  onLocation(position) {
    // { latitude, longitude, accuracy, timestamp }
    // position.fallback === true when this is your fallback, not the device.
    if (position.fallback) showNotice(`Showing ${position.label}. Search for your area.`);
    nearby.search(position);
  },
  onError({ code, message }) { statusLabel.textContent = message; },
  onPermissionChange(state) { locateButton.hidden = state === "denied"; },
});

locateButton.onclick = () => location.locate(); // one reading
followButton.onclick = () => location.start();  // foreground updates
stopButton.onclick = () => location.stop();
// location.dispose() on unmount.
```

When location is denied, unsupported, on plain HTTP, or times out, `onError` reports why. If you set `fallback`, the tracker then sends that position to `onLocation`, marked with `fallback: true` and the failure `reason`. Without `fallback`, nothing is sent; offer typed search instead. Location needs HTTPS or `localhost`. Tracking pauses when the page is hidden and never restarts by itself. See [location controls](docs/location.md) for all options.

## Connect place search

Mount the [example place handler](docs/integration.md#mount-the-node-service) on your server, or implement `/api/places` using the documented response format. Then connect the browser experience:

```js
import { createNearbyExperience } from "nearby3d/experience";
import "nearby3d/style.css";

const nearby = await createNearbyExperience({
  container: document.querySelector("#place"),
  endpoint: "/api/places",
});

await nearby.search("Kyoto, Japan");
// Or: await nearby.search({ latitude, longitude });

// nearby.results.places contains nearby choices.
// await nearby.select(placeId) to build another result.
// nearby.current?.bytes contains the downloadable GLB.
// nearby.dispose() when your component unmounts.
```

The experience starts with the Seattle sample. Pass `initialModel` (a GLB URL or bytes), `initialPoster`, and `initialLabel` to start with your own model.

## Run the example app

Requires Node 18+ and internet access for map lookups.

```sh
git clone https://github.com/dakotaradigan/Nearby3D.git
cd Nearby3D
npm run dev
```

Open `http://127.0.0.1:8090`. Search a city, US ZIP code, or public landmark; select a nearby place; then rotate and download its model. **Use my location** requests one reading. **Follow my walk** updates while the page is visible, and **Stop & clear** ends tracking.

The example connects to public Photon and Overpass endpoints. Configure alternatives or add Google/Meshy integrations with the [provider setup guide](docs/providers.md).

## Configure providers

| Workflow | Setup |
| --- | --- |
| Build from GeoJSON or view a GLB | Supply your geometry or model. Processing and rendering run locally. |
| Search mapped places | Use the example Photon/Overpass connectors, configure compatible endpoints, or implement your own place adapter. |
| Try Google lookup and AI-generated models | Configure `GOOGLE_MAPS_API_KEY`, `MESHY_API_KEY`, and a generation budget in the optional Python studio. Add `TYPESAFE_API_KEY` for Jev candidate selection. |

See [provider setup](docs/providers.md) for requirements, environment variables, and runnable commands. Keep service credentials in your backend's environment.

## Included assets

| Space Needle · Seattle | Golden Gate Bridge · San Francisco |
| :---: | :---: |
| <img src="frontend/clay/seattle.webp" alt="Clay Space Needle with trees and blue water" width="380"> | <img src="frontend/clay/golden-gate.webp" alt="Clay Golden Gate Bridge with trees, water, and a sailboat" width="380"> |
| Textured GLB and preview image | Concept image |

These assets are separate from the procedural map builder. Map sculptures follow mapped outlines; heights may be estimated, and materials and trees are illustrative. See [asset provenance](docs/assets.md) for generation details and attribution.

## Development

```sh
npm test
python -m unittest discover -s tests -t .
npm pack --dry-run
```

`npm run check:live` checks four public-location queries through lookup, mesh generation, and GLB parsing. It requires network access to the configured map providers. The Python tests require `requirements.txt`.

## License

Original code: [MIT](LICENSE). Map data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under ODbL; keep the attribution with displayed or shared map models. Three.js (MIT) and DM Sans (OFL) keep their included licenses; see [asset notices](docs/assets.md).
