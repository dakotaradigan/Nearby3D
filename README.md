# Nearby in 3D

Turn a place into a small, rotatable 3D keepsake. This is an independent experiment extracted from [Dakota Radigan's portfolio](https://github.com/dakotaradigan/AI_Resume), not a new feature on the portfolio homepage.

The next direction is **walking mode**: opt in to location access, identify the particular storefront or park nearby, see a verified view of that place, and create or retrieve its 3D interpretation. Walking past one QFC should identify that branch—not produce a generic QFC or a distant landmark.

## What works today

- A real, textured Seattle Space Needle GLB; drag, tap, or use arrow keys to rotate it.
- Download the current model and reusable style prompt together.
- A server-side Google Geocoding / Places adapter for typed locations; optional experimental Jev candidate selection.
- A Meshy text-to-3D generation adapter, polling, blur/reveal, and preservation of the previous model when a build fails.
- A single-process SQLite queue with duplicate-request reuse and durable daily generation limits.

The sample runs without API keys. Arbitrary-location generation requires configured provider keys and a nonzero budget. The end-to-end Google → Meshy flow has **not been verified live**. The current text-only generation cannot faithfully reproduce a specific storefront. GPS walking updates, camera capture, and reference-photo generation are **planned, not implemented**.

## Run locally

Python 3.11+; Node 18+ for the frontend checks.

```sh
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --host 127.0.0.1 --port 8090 --no-access-log
```

Open `http://127.0.0.1:8090`. No build step, CDN, account, or resume/chat service is needed. Keep one process/worker; this is not a distributed queue. Nothing in this repository auto-deploys.

To test paid generation, add a server-side Google key with Geocoding API and Places API (New), plus a Meshy API key with credits. `GOOGLE_MAPS_API_KEY` and the existing `GOOG_MAPS` variable name are supported. Set `CLAY_DAILY_LIMIT` to a small explicit budget. `TYPESAFE_API_KEY` enables experimental Jev selection; it is optional. No credentials were copied from the portfolio or Railway.

Fresh models may take minutes. Cached results are faster. The current cache uses normalized typed input; walking mode needs a cache keyed by **place ID + permitted reference + model style/version**.

## Walking mode

See [the feature brief](docs/walking-mode.md) for the QFC example, place matching, visual references, opt-in location updates, foreground browser limitations, and acceptance criteria. Start with a verified storefront photo and precise identity before attempting automatic model updates as someone walks.

## Verify

```sh
python -m unittest discover -s tests -t .
node frontend/tests/clay-showcase.test.cjs
```

Provider calls are mocked in these tests; passing them is not evidence of live generation or storefront fidelity. The original private research verified Google place/photo matches for the Hobart Yellow Submarine and Pine Lake Park, but did not generate their meshes. No user GPS tracking is included.

## Sources and assets

See [asset provenance](docs/assets.md) and the preserved [private research summaries](experiments/README.md). Google photo availability does not grant reconstruction rights. Google Earth output is not used as a 3D source. The wooden-block variant is retained as an optional experiment; the default model has no wooden block.

Three.js and DM Sans retain their upstream licenses. No blanket open-source license has been assigned to the extracted application or generated models yet.
