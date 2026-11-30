# Walking mode: the place right beside you

## Current status

Opt-in one-shot location and foreground walking updates are implemented in `createLocationTracker`, with a key-free frontend demo. Stop, permission errors, hidden pages, and disposal are covered by tests. The current callback supplies coordinates and accuracy only; it does not identify places, fetch photos, or generate models. See [location integration](location.md).

The experience below remains the plan for the place/photo/model adapters.

## Experience

The user enables **Follow my walk**. With the page open and permission granted, location updates find nearby storefronts, parks, public art, and buildings. The screen identifies one real nearby place and shows a verified photo of its exterior or distinctive feature. A cached 3D object appears immediately when available; a fresh model is queued with an honest progress state.

Example: walking past a QFC identifies that store's unique Google place ID, address, coordinates and, when available, branch/store number. It should not select another QFC with the same brand name. A photo of another branch, a generic grocery interior, or a stock QFC facade is not a successful match.

## Location is not a camera

Browser location access reports coordinates and estimated accuracy. It does not capture a picture. Offer two distinct reference paths:

1. Retrieve a properly attributed existing photo associated with the matched place. Inspect that it actually depicts the intended storefront. Existing imagery is not necessarily current or taken from the visitor's position.
2. Let the visitor explicitly choose **Take a photo** or upload an image they may use. Confirm the reference before sending it to a generator. Ask for camera access only after that action, not when walking mode starts. Discard GPS/EXIF metadata from model inputs and avoid retaining the original upload by default.

Displaying a Google Places photo and sending it to a 3D generator are separate permissions. Google Earth explicitly prohibits reconstructing 3D models from its output. Attribution alone does not authorize derivatives. Until suitable rights are established, Google imagery is for the permitted place/reference display only; generation uses a visitor-supplied or separately licensed image. Put any required photo credit beside the displayed photo. A Sources page does not replace required inline attribution.

## Matching the specific place

1. Get opt-in foreground GPS with an accuracy radius; show **Improve location** when confidence is poor.
2. Search nearby Places (New), including stores and parks, rather than only major landmarks. Use precise coordinates instead of a ZIP centroid.
3. Match candidate IDs, address, distance, available entrance/building geometry, business status, and usable reference imagery. A business pin alone is not a building outline or proof that the visitor is facing it.
4. Jev can rank only these verified candidates and abstain. For walking mode, proximity and the exact branch matter more than fame. GPS alone cannot determine which store a visitor is looking at in a dense shopping center.
5. If several plausible places overlap the location's uncertainty, offer a short choice such as **QFC / coffee shop / park**. A user choice takes precedence over automatic ranking.
6. Confirm the reference depicts the matched exterior or characteristic feature. Correct place ID is necessary but insufficient; place galleries include indoor, old, and unrelated images.
7. Show a source timestamp when known. If the storefront/photo cannot be verified, say so and offer camera/upload; do not invent its appearance.

## Updates while walking

Start with browser `navigator.geolocation.watchPosition`, which needs HTTPS (or localhost) and explicit permission. Request it only after the toggle is enabled. Keep a visible Stop action and clear the watcher on stop, permission failure, hidden page, or navigation. Resume only under the user's active setting and the browser's permission rules.

This is foreground use. Reliable updates with the phone locked or browser backgrounded would need a separate native-app design; do not promise it for a normal webpage.

Avoid flickering between neighboring stores: require a stable new candidate and a meaningful distance change. Initial experimental values: accuracy no worse than 35 m, candidate stable for 10 seconds, and lookup no more frequently than once per 15 seconds after moving at least 20 m. These values require a real walking test and should tighten or abstain in dense areas. Never treat them as proven thresholds.

Cancel stale lookups when a newer fix arrives. Changing selection during a build must not replace the current view with an older place when that job finishes. Do not buy a model on every GPS update. Reuse by place ID, permitted reference hash, style/version, and provenance/retention rules. Cap paid work per session/day and offer manual generation first.

Show the matched photo first where available. New 3D generation can take minutes; use the requested blur/reveal when the mesh is ready. A photo or loading animation must not be presented as a completed 3D model. One image infers hidden sides; for accurate facades or geometry, collect multiple permitted views.

## Data handling

Keep only the current fix in browser memory. Send coordinates only as needed for lookup; no route history or background analytics of precise location. Do not log coordinates, Google key-bearing URLs, uploaded images, or complete provider responses. Cache only permitted fields for permitted durations. The user can use typed-location mode without enabling location services.

## First acceptance test

- Walk past one known QFC and verify its exact address and place ID.
- Check a neighboring branch with the same brand name cannot replace it.
- Verify the displayed photo is that storefront and includes required credit.
- Verify poor GPS, overlapping candidates, denied permission, hidden page, and unavailable imagery give useful alternatives.
- Confirm Stop ends watchers and lookups, and no trail remains after the session.
- Confirm changing places during a queued generation cannot display the wrong result.
- Produce a model only from a permitted reference; compare its visible facade with that reference.
- Measure lookup latency, model wait, mobile battery impact, provider cost, and real-place matching errors before enabling automatic generation.

## Build order

1. Provide a reusable viewer, sample assets, and optional provider adapters.
2. Opt-in foreground location is implemented. Next add exact-place/photo matching, with no paid generation.
3. Add visitor photo capture/upload and permitted image-to-3D input.
4. Add place-based caching, stale-result protection, and walk updates.
5. Test on an actual walk before exposing walking mode in an app or game.

References: [Google Places Nearby Search](https://developers.google.com/maps/documentation/places/web-service/nearby-search), [Place Photos](https://developers.google.com/maps/documentation/places/web-service/place-photos), [Google geo guidelines](https://about.google/brand-resource-center/products-and-services/geo-guidelines/), [Geolocation watchPosition](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/watchPosition).
