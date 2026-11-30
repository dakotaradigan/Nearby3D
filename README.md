# Nearby3D

**A location-to-3D building block for your next app.**

Nearby3D is a reusable package for turning mapped buildings, parks, and water into clay-style 3D models. Combine its mesh builder, viewer, and opt-in location controller in your own code—for social check-ins, travel collectibles, neighborhood games, or something new.

The mesh builder runs locally on map geometry you provide. You run the backend and choose your data sources, hosting, and provider accounts. The repository includes a working local example; it does not include Dakota's API keys, credits, accounts, or a hosted Nearby3D service.

| Space Needle · Seattle | Golden Gate Bridge · San Francisco |
| :---: | :---: |
| <img src="frontend/clay/seattle.webp" alt="A handmade clay Space Needle with trees and blue water" width="380"> | <img src="frontend/clay/golden-gate.webp" alt="A handmade clay Golden Gate Bridge with trees, water, and a sailboat" width="380"> |
| Included textured 3D sample | Clay image concept |

These artworks show the original clay direction. Fresh map sculptures use real mapped outlines with illustrative materials; they do not reproduce the detailed appearance of these generated samples or reconstruct a photographed storefront.

## Run the local example

Node 18+ and an internet connection:

```sh
git clone https://github.com/dakotaradigan/Nearby3D.git
cd Nearby3D
npm run dev
```

Open `http://127.0.0.1:8090`. This example uses public Photon and Dresel/OpenStreetMap endpoints that accept requests without keys, so it needs no provider key, dependency install, or `.env` file. Those services have their own usage limits and availability; they are not hosted by Nearby3D.

1. Enter a place, such as `98038`, `98074`, or `Eiffel Tower, Paris`, and choose **Make it**. Five-digit inputs are treated as US ZIP codes.
2. Explore the first sculpture or select another nearby place. Drag or use arrow keys to rotate it.
3. Choose **Keep this place · Download GLB** to take the mesh into your app or game.

**Use my location** performs one lookup. **Follow my walk** updates after at least 100 meters and 60 seconds while the page is visible. **Stop & clear** ends tracking and clears the current result. No location permission is requested on load; typed search works without it.

## Put it in your app

Install from GitHub; Nearby3D is not published on the npm registry:

```sh
npm install github:dakotaradigan/Nearby3D
```

```js
import { createNearbyExperience } from "nearby3d/experience";
import "nearby3d/style.css";

const nearby = await createNearbyExperience({
  container: document.querySelector("#place"),
  endpoint: "/api/places",
});

await nearby.search("Kyoto, Japan");
// Or: await nearby.search({ latitude, longitude });
// nearby.current.bytes is the downloadable GLB ArrayBuffer.
// nearby.dispose() when your component unmounts.
```

Add a `<div id="place"></div>` with a width, such as `280px`. Use a browser bundler with asset URL support, such as Vite. `/api/places` is a route you host: the included Node example supplies it locally. [Integration instructions](docs/integration.md) show how to mount it in your own server, configure your providers, or use only the mesh builder and viewer with your own data.

## What a sculpture represents

Building and park shapes come from OpenStreetMap polygons. Building heights use mapped height or floor-count data when available and an estimate otherwise. Colors, clay surfaces, and park trees are illustrative. A shop inside a larger building uses that containing building's outline, identified in the result; it does not invent that shop's facade or claim the whole building belongs to it.

Coverage depends on what is mapped. Missing outlines and unavailable providers produce an explanation rather than a fabricated local model. City and ZIP searches explore near the returned center, not every landmark across the entire area. GPS accuracy does not establish which shop someone is facing.

## Maps, location, and hosting

The local example sends typed searches to [Photon](https://github.com/komoot/photon#demo-server) and obtains geometry from [Dresel's regional Overpass services](https://ovp.dresel.systems/en/faq.html), selected using Geofabrik extract boundaries. Their shared public capacity requires internet access and has no availability guarantee. The example server limits lookups, caches public map areas briefly in memory, and sends rounded surrounding map areas to Overpass instead of raw device coordinates.

Device coordinates go to your app's server for lookup. Nearby3D does not log them, save a route, or use background tracking. Public providers have their own privacy policies. See [location behavior](docs/location.md), [walking mode](docs/walking-mode.md), and [sources](docs/assets.md).

For your product, run your own backend and use data or providers with capacity appropriate to your users. The example server accepts `NEARBY3D_GEOCODER_URL` (Photon-compatible search endpoint) and `NEARBY3D_OVERPASS_URL` (Overpass interpreter endpoint); [setup details](docs/integration.md#bring-your-own-data-and-services) explain self-hosted and custom integrations. These settings do not adapt arbitrary APIs such as Google Maps. Keep attribution visible and retain source metadata when sharing models.

## Optional AI generation

The separate Python studio contains Google Geocoding / Places, optional Jev selection, and Meshy text-to-3D adapters. To use them, bring your own provider accounts, server-side keys, credits, and hosting. The local map example does not call those providers. Fresh AI generation can take minutes. Text prompts alone do not reliably reconstruct a specific storefront, and that live paid flow has not been verified end to end.

To run that studio, install `requirements.txt`, copy `.env.example` to `.env`, configure the required providers and a small `CLAY_DAILY_LIMIT`, then run `uvicorn app.main:app --host 127.0.0.1 --port 8090 --no-access-log`. Open `/studio.html`. Run `npm run dev` for the complete map sculpture app and its `/api/places` service.

## Checks

```sh
npm test
python -m unittest discover -s tests -t .
npm pack --dry-run
```

`npm run check:live` additionally exercises public place lookups and GLB generation with four public-location queries, one at a time. It needs internet access and may fail when a public provider is unavailable.

## Assets and licensing

Map data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under ODbL. Model downloads carry source and interpretation metadata. Three.js and DM Sans retain their included licenses. See [asset provenance](docs/assets.md). A license for the project's original code is being selected; the package remains `UNLICENSED`.
