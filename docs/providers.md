# Provider setup

Choose a workflow based on the data and models your app needs. The JavaScript mesh builder and viewer can run directly on geometry and GLB files. Place search and AI generation use the integrations below.

## Photon and Overpass: map-based models

The Node example uses Photon for geocoding and Overpass for OpenStreetMap outlines. Its default public endpoints accept requests without API keys. They have shared capacity and usage policies: [Photon](https://github.com/komoot/photon#demo-server), [Dresel Overpass](https://ovp.dresel.systems/en/faq.html).

To use compatible endpoints, configure the example server before starting it:

```sh
export NEARBY3D_GEOCODER_URL='https://geocoder.example/api/'
export NEARBY3D_OVERPASS_URL='https://maps.example/api/interpreter'
npm run dev
```

Replace the example URLs with your endpoints. When embedding the server module, pass the same settings directly:

```js
import { createPlaceService } from "nearby3d/server";

const places = createPlaceService({
  geocoderUrl: process.env.NEARBY3D_GEOCODER_URL,
  overpassUrl: process.env.NEARBY3D_OVERPASS_URL,
});

const result = await places.search({ query: "Kyoto, Japan" });
```

`geocoderUrl` expects the Photon response format; `overpassUrl` expects an Overpass interpreter. For another provider, implement the [place response contract](integration.md#mount-the-node-service) in your own backend. Add any required authentication there. A Google Places endpoint cannot be substituted directly for a Photon endpoint.

Choose provider capacity appropriate to your application. Retain map attribution when displaying or distributing models; the example GLB exporter includes source metadata.

## Google Maps and Meshy: AI generation

The repository includes a separate Python studio for Google place lookup and Meshy text-to-3D generation. Jev can optionally rank the Google place candidates.

### Requirements

- Python 3.11+.
- A Google Cloud project with billing, Geocoding API, and Places API (New) enabled.
- A Google API key permitted to use those APIs from your backend.
- A Meshy API key with generation credits.
- Optional: a TypeSafe API key for Jev candidate selection.

### Install and configure

From the cloned repository:

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Set these values in `.env`:

| Variable | Purpose |
| --- | --- |
| `GOOGLE_MAPS_API_KEY` | Google Geocoding and Places lookup. `GOOG_MAPS` is also accepted. |
| `MESHY_API_KEY` | Meshy model generation. |
| `CLAY_DAILY_LIMIT` | Global daily generation limit. Defaults to `0` (disabled); set a small positive value to test. |
| `TYPESAFE_API_KEY` | Optional Jev candidate selection. |

Keep `.env` local and put deployment credentials in server environment variables. Generation uses the configured provider accounts and credits.

### Run the studio

```sh
uvicorn app.main:app --host 127.0.0.1 --port 8090 --no-access-log
```

Open `http://127.0.0.1:8090/studio.html`, enter a location, and submit a generation request. Run this separately from the Node example, which uses the same port by default.

The studio exposes `/api/clay/*`; the Node map example uses `/api/places`. Google lookup selects a subject for a text prompt, and Meshy generates an interpretation. This path does not reconstruct Google Maps imagery or an exact storefront facade. Generation may take minutes; live paid-provider verification is still pending. See [walking mode](walking-mode.md#the-separate-photo-based-direction) for the separate image-based direction.
