# Nearby3D

**Real places, shrunk into little clay mementos you can spin.**

Nearby3D is a JavaScript package that puts small 3D places in your app. Drop a landmark into a social post, make nearby places collectible in a game, or build a shelf of travel keepsakes.

<p>
  <img src="docs/images/space-needle.webp" alt="Clay Space Needle on a round green base with small trees and people" width="50%" align="top"
  ><img src="docs/images/pike-place-market.webp" alt="Clay Pike Place Market with a green roof, a red sign, a clock, and striped awnings" width="50%" align="top"
  ><img src="docs/images/smith-tower.webp" alt="Clay Smith Tower with rows of windows and a green pyramid roof" width="50%" align="top"
  ><img src="docs/images/dicks-drive-in.webp" alt="Clay Dick's Drive-In with a large burger on its white and orange roof" width="50%" align="top"
  ><img src="docs/images/helsinki-cathedral.webp" alt="Clay Helsinki Cathedral with pale green domes and white columns" width="33.33%" align="top"
  ><img src="docs/images/annankatu-24.webp" alt="Clay yellow corner apartment block with a green roof, Annankatu 24 in Helsinki" width="33.33%" align="top"
  ><img src="docs/images/helsingin-pystygrilli.webp" alt="Clay yellow snack stand with a hot dog on the roof, Helsingin Pystygrilli in Helsinki" width="33.33%" align="top">
</p>

The package makes all seven of these, and buildings from the live world map. Outlines come from maps. Proportions are exaggerated, and many details are guessed or shaped by hand. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) and City of Seattle. See [asset provenance](docs/assets.md#clay-places).

## Add a clay place

```sh
npm install github:dakotaradigan/Nearby3D
```

```html
<div id="place" style="width: 320px"></div>
```

```js
import { createClayPlace } from "nearby3d";
import { spaceNeedle } from "nearby3d/places";

createClayPlace({ container: "#place", place: spaceNeedle });
```

A ball of clay turns into the Space Needle. Drag to spin it. Tap to leave a thumb dent.

The package installs from GitHub; it is not on the npm registry yet. npm adds Three.js 0.160 or newer, or uses the copy that your app has. The examples need a bundler such as Vite. TypeScript types are included.

## Mold any building

Pass a position. The closest building becomes clay, with its streets, trees, and neighbors:

```js
createClayPlace({ container: "#place", latitude: 48.8583, longitude: 2.2945 });
```

<img src="docs/images/eiffel-tower.webp" alt="Clay Eiffel Tower on a round base with trees and street lamps" width="50%">

This is the result of that line. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [Overture Maps](https://overturemaps.org/).

There is no API key, no server, and no cost per model: the browser reads the open [Overture Maps](https://overturemaps.org/) data and does the work itself. Results depend on the map. A building that is mapped in detail looks close to real. A building with only an outline gets guessed windows, doors, and colors.

## Use it in your app or game

```js
const clay = await createClayPlace({ container: "#place", place: spaceNeedle });

await clay.show({ latitude, longitude });  // swap in another place
await clay.toImage();                      // a picture to share
await clay.toGLB();                        // a 3D model for a game engine
clay.dispose();                            // when your component unmounts
```

Use `findBuildings` to let people tap the right building near them, and `moldClay` to make a model without showing it. See the [clay guide](docs/clay.md) for all options, React, map credit, security policy, and limits.

## Choose your building blocks

| Import | API | Use it to |
| --- | --- | --- |
| `nearby3d` | `createClayPlace(options)` | Put a clay place on a page. |
| `nearby3d` | `moldClay(options)` | Make a clay place as a GLB, in a browser or in Node. |
| `nearby3d` | `findBuildings(options)` | List the buildings around a position. |
| `nearby3d/places` | `spaceNeedle` and six more | Use a ready-made place. |
| `nearby3d/sculpture` | `createPlaceSculpture(place)` | Turn a GeoJSON Polygon into a Three.js Group with clay-style materials. |
| `nearby3d/sculpture` | `exportSculptureGlb(group)` | Export a generated sculpture as GLB bytes for sharing or a game engine. |
| `nearby3d` | `createNearby3D(options)` | Mount a rotatable GLB viewer in an existing page or component. |
| `nearby3d/location` | `createLocationTracker(options)` | Request location once or receive foreground updates after the user opts in. |
| `nearby3d/experience` | `createNearbyExperience(options)` | Connect place lookup, mesh generation, selection, and rendering. |
| `nearby3d/server` | `createPlaceService(options)` | Resolve place searches and nearby map geometry on a Node server. |

The clay functions make the look in the pictures above. `nearby3d/sculpture` and `nearby3d/experience` are the earlier, simpler look: one building, park, or body of water in matte colors. They still suit typed search, parks, and small files.

The sculpture builder accepts a place with a `name`, `kind` (`building`, `park`, or `water`), and GeoJSON `geometry`. The viewer accepts a model URL, ArrayBuffer, or typed array. Use your application's data flow and UI around these APIs; see [integration examples](docs/integration.md) and [location controls](docs/location.md).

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
    clay.show({ latitude: position.latitude, longitude: position.longitude });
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

This makes the simpler map sculptures, not clay places. The experience starts with the Seattle sample. Pass `initialModel` (a GLB URL or bytes), `initialPoster`, and `initialLabel` to start with your own model.

With Vite 7 or older, the Seattle sample does not load in development until you add this to `vite.config.js`:

```js
export default { optimizeDeps: { exclude: ["nearby3d"] } };
```

## Run the example app

Requires Node 18+ and internet access for map lookups.

```sh
git clone https://github.com/dakotaradigan/Nearby3D.git
cd Nearby3D
npm run dev
```

Open `http://127.0.0.1:8090` for the clay places. Pick one, or tap **Mold the building near me**.

The map sculpture tool is at `http://127.0.0.1:8090/map.html`. Search a city, US ZIP code, or public landmark; select a nearby place; then rotate and download its model. **Use my location** requests one reading. **Follow my walk** updates while the page is visible, and **Stop & clear** ends tracking.

The map sculpture tool connects to public Photon and Overpass endpoints. Configure alternatives or add Google/Meshy integrations with the [provider setup guide](docs/providers.md).

## Configure providers

| Workflow | Setup |
| --- | --- |
| Make a clay place | None. The browser reads Overture Maps. For a busy app, [host a copy of the map](docs/clay.md#map-data). |
| Build from GeoJSON or view a GLB | Supply your geometry or model. Processing and rendering run locally. |
| Search mapped places | Use the example Photon/Overpass connectors, configure compatible endpoints, or implement your own place adapter. |
| Try Google lookup and AI-generated models | Configure `GOOGLE_MAPS_API_KEY`, `MESHY_API_KEY`, and a generation budget in the optional Python studio. Add `TYPESAFE_API_KEY` for Jev candidate selection. |

See [provider setup](docs/providers.md) for requirements, environment variables, and runnable commands. Keep service credentials in your backend's environment.

## Included assets

The seven clay places are map data that the package molds on the device. These two older samples also ship in the package:

| Space Needle · Seattle | Golden Gate Bridge · San Francisco |
| :---: | :---: |
| <img src="frontend/clay/seattle.webp" alt="Clay Space Needle with trees and blue water" width="380"> | <img src="frontend/clay/golden-gate.webp" alt="Clay Golden Gate Bridge with trees, water, and a sailboat" width="380"> |
| Textured GLB and preview image | Concept image |

These two samples were not made by the clay maker or the map builder. Map sculptures follow mapped outlines; heights may be estimated, and materials and trees are illustrative. See [asset provenance](docs/assets.md) for generation details and attribution.

## Development

```sh
npm install
npm run build:clay   # after a change in frontend/lib/clay/maker
npm test
python -m unittest discover -s tests -t .
npm pack --dry-run
```

`npm run check:live` checks four public-location queries through lookup, mesh generation, and GLB parsing. It requires network access to the configured map providers. The Python tests require `requirements.txt`.

## License

Original code: [MIT](LICENSE). Map data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under ODbL; keep the attribution with displayed or shared map models. Three.js (MIT), the libraries in the clay maker, and the fonts Bagel Fat One and DM Sans (OFL) keep their licenses; see [asset notices](docs/assets.md).
