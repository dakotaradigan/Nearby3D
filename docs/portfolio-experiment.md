# Historical portfolio experiment

Archived notes from the original experiment. The current standalone setup is in the root README. Railway credentials, deployment instructions, and status below describe the original workspace, not this repository.

# Small interactive clay showcase

A compact, unframed Seattle sculpture sits under Dakota's name beside the
existing chat. The large Seattle painting has been removed from the homepage;
its asset remains available for a future direction. The sculpture stage is
200 × 180 px on desktop and 180 × 165 px on mobile.
The site keeps DM Sans and the warm cream/green palette. Existing chat,
resume, projects, portraits and page content remain in place.

The sculpture is actual textured geometry rendered with Three.js. Visitors
can drag horizontally through a full rotation, tilt with a mouse, tap to turn,
or use arrow keys and Home. It stays still by default and only renders when
the view changes. Vertical touch gestures remain available for page scrolling.
A still poster is shown if WebGL or the model cannot load, with an explicit
unavailable message rather than a pretend interactive image.

“Your hometown?” is a small disclosure link. Opening it reveals a single
underlined field rather than a permanent large form. Seattle restores the
default model; other input submits to the generation service when enabled.
Without configuration, it clearly says generation is not switched on.

“Keep it” offers the actual GLB model, a reusable 3D style brief and source note
in a ZIP, plus a copy-prompt action. No account or email is required. The brief
is identified as reusable rather than the exact original generation request.

## Asset and delivery

The Seattle clay reference was generated for this concept. Meshy, accessed
through Higgsfield, reconstructs a textured mesh from that image. Its back and
sides are inferred and stylized. The web asset is optimized for a small stage,
with embedded image textures and matte, nonmetallic materials.

Three.js 0.160.1 and its loader are vendored under `frontend/vendor/three`, with
the MIT license. Embedded data-image textures use a TextureLoader handler so
the existing self-only scripts and `img-src data:` policy remain unchanged.
There is no runtime CDN dependency on the actual site.

## Hometown generation (implemented; awaiting live provider verification)

`POST /api/clay/jobs` accepts a city, US ZIP, park or named place. Google
Geocoding resolves the input; Places (New) finds nearby destinations within
10 km or searches for the specifically named place. When the existing
TypeSafe key is configured, Jev can choose among the returned candidates.
Otherwise a nearby distinctive destination is preferred. Unresolved/partial
locations request more detail. There is no fixed list of supported cities.

Meshy text-to-3D creates geometry, then textures it in clay style. The model is
an original AI interpretation of a named subject, not an accurate geographic
reconstruction. No Google imagery, Earth geometry, screenshots or third-party
photos are sent to the generator. Small/local storefront fidelity needs a
separate, permitted reference-image workflow and is not guaranteed here.
Google Maps attribution is shown with the selected place.

The browser polls status, leaves the previous sculpture usable during the
build, then briefly blurs and reveals the returned model. Reduced-motion
settings disable the transition. The current GLB and subject/style prompt
become the gift. Failure preserves the prior model and gift. New models can
take several minutes; cached results skip generation. A session remembers a
pending job so refreshing can check it again.

The supported deployment is one process/replica. A SQLite queue and model
files share a persistent directory. Identical normalized requests share a
job; two builds can run at once. There is a configured global daily model
budget, two paid builds per client IP per day, and a global lookup-attempt
budget. The existing trusted-proxy IP setting applies. Paid POSTs are never
automatically retried after an uncertain response. A restart marks unfinished
builds interrupted rather than purchasing them again; reservations survive.
Files and lookup metadata expire after 30 days; stale files are pruned on
startup. This is not a multi-worker distributed queue.

## Railway setup

1. In Google Cloud, enable billing, Geocoding API and Places API (New). Create
   a server API key restricted to those APIs. Do not use a browser-referrer
   restriction for this backend key.
2. Create a Meshy developer API key with available credits. Generation has
   separate geometry and texture requests.
3. Put `GOOGLE_MAPS_API_KEY` and `MESHY_API_KEY` in Railway's service variables,
   never in frontend files or chat. Set `CLAY_DAILY_LIMIT=3` for a small test.
4. Mount a persistent Railway volume and set `CLAY_CACHE_DIR` to a directory
   on it, for example `/data/clay-cache`. Keep one process/replica and the
   existing stable `SESSION_HASH_SECRET` and trusted client-IP configuration.
5. Deploy the reviewed branch, confirm `/api/clay/capabilities` is enabled,
   then live-test `98038`, `San Francisco`, a new international city, and a
   named park. Verify the selected landmark, geometry, texture, mobile drag,
   gift, attribution and provider credit usage before wider release.

`CLAY_DAILY_LIMIT=0` is the default, keeping generation off. Both provider
keys are currently missing; no live arbitrary-location run has been tested.
The inline conversation preview contains Seattle only and makes no API calls.
Nothing has been deployed by this work.

## Verification

Offline tests cover arbitrary inputs, ZIP lookup, unresolved locations,
duplicate requests, cached reuse, budget persistence after an uncertain paid
request, disabled configuration, GLB embedded textures and rejected external
assets. Frontend tests cover polling, replacement, matching gifts and keeping
the previous model on failures. These use mocked provider responses.

The managed browser preview cannot start because its local listening socket
is denied (EPERM), so browser QA remains unverified. The environment's
threaded Starlette TestClient also stalls; the new route tests instead use
in-process async ASGI transport. Existing security-header integration tests
could not complete in this runtime. Direct model checks are separate.

Provider references: [Google Places Nearby Search](https://developers.google.com/maps/documentation/places/web-service/nearby-search),
[Google Places policies](https://developers.google.com/maps/documentation/places/web-service/policies),
[Meshy Text to 3D](https://docs.meshy.ai/en/api/text-to-3d).
