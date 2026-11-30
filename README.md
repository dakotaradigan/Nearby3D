# Nearby3D

**Little places. Big possibilities.**

A playful toolkit for bringing place-inspired 3D objects into your apps, social experiences, and games. Add a landmark to a check-in, turn a park into a collectible, or give a neighborhood quest a familiar shape.

| Space Needle · Seattle | Golden Gate Bridge · San Francisco |
| :---: | :---: |
| <img src="frontend/clay/seattle.webp" alt="A handmade clay Space Needle with trees and blue water" width="380"> | <img src="frontend/clay/golden-gate.webp" alt="A handmade clay Golden Gate Bridge with trees, water, and a sailboat" width="380"> |
| Rotatable GLB + clay image | Clay image preview |

## Make something fun

- **Social check-ins:** a tiny, spinnable landmark alongside a post.
- **Travel collectibles:** keep a little piece of each place you visit.
- **Location games:** familiar buildings as quest markers, rewards, or inventory items.
- **Creative cards:** location-inspired visuals for a profile, trip recap, or story.
- **Walking discoveries:** a nearby storefront or park becomes the next thing to explore.

These are starting points for your own app. The viewer and Seattle sample work today; walking discovery and exact-storefront generation are on the roadmap.

## Drop it into your app

Install from GitHub; Nearby3D is not yet published on the npm registry:

```sh
npm install github:dakotaradigan/Nearby3D
```

```js
import { createNearby3D } from "nearby3d";
import "nearby3d/style.css";

const sculpture = await createNearby3D({
  container: document.querySelector("#place"),
});

// Clean up when your component unmounts.
// sculpture.dispose();
```

Add `<div id="place"></div>` and give it a width, such as `240px`. The example uses a browser bundler with asset URL support, such as Vite. No API key or backend is needed for the included Seattle model. Bring your own GLB, replace it as your app changes, or load the asset directly into your game engine.

See [integration examples](docs/integration.md) for custom models, plain HTML, cleanup, and the optional generation API.

## What's included

- A reusable browser viewer: drag, tap, arrow-key rotation, and a still-image fallback while loading.
- A textured Space Needle GLB and two clay preview images. Golden Gate Bridge is currently an image, not a downloadable 3D mesh.
- A standalone demo with model/prompt downloads and a blur/reveal transition.
- Optional Python adapters for Google Geocoding / Places, Jev candidate selection, and Meshy generation.
- A single-process generation queue with duplicate-request reuse and durable daily limits.

The package does not request location or camera access on its own. Fresh model generation requires server-side provider keys and a nonzero budget, may take minutes, and has not been verified end to end with live providers. The current text-to-3D flow creates an interpretation; it cannot reliably reproduce a specific storefront.

## Run the full demo

Python 3.11+; Node 18+ for package checks.

```sh
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --host 127.0.0.1 --port 8090 --no-access-log
```

Open `http://127.0.0.1:8090`. The Seattle sample works without credentials. To try paid generation, configure Google Geocoding API and Places API (New), a Meshy key with credits, and a small `CLAY_DAILY_LIMIT`. `GOOGLE_MAPS_API_KEY` or `GOOG_MAPS` are accepted; `TYPESAFE_API_KEY` enables optional Jev selection. Keep keys on the server. Run one worker; the queue is not distributed.

## Next: places right beside you

[Walking mode](docs/walking-mode.md) explores opt-in location updates, matching the exact storefront, verified photos, and permitted image-to-3D references. It is planned, not implemented. A particular QFC should resolve to that branch, with a relevant photo, before any model is generated.

## Checks

```sh
npm test
python -m unittest discover -s tests -t .
npm pack --dry-run
```

Provider tests use mocked responses. Research notes and photo-verification observations live in [experiments](experiments/README.md).

## Assets and licensing

See [asset provenance](docs/assets.md). Google imagery is not supplied to the model generator; photo availability and attribution do not grant reconstruction rights. Three.js and DM Sans retain their included licenses. A license for the project's original code is being selected; no npm registry release has been made.
