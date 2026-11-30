# Walking mode: discover a nearby shape

**Follow my walk** demonstrates how to combine Nearby3D's location, mesh-builder, and viewer primitives. A location update searches mapped buildings, shops, parks, and water; the first usable result becomes a sculpture, and the visitor can choose another result. The example runs in your own Node app and builds geometry locally. You can reuse that flow in a game, social app, or your own experience.

## What happens on a walk

1. The visitor enables location. Permission is never requested on page load.
2. An accepted fix goes to the app's server. Readings less accurate than 100 meters are held, with typed search offered instead.
3. The server requests a rounded surrounding map area, then finds nearby mapped polygons and named points inside buildings.
4. The browser builds a new mesh, reveals it, and enables a GLB download. Another result can be selected without a second provider request.
5. After the first fix, another walking lookup requires at least 100 meters of movement and 60 seconds. Stop, a hidden page, or navigation ends tracking; it does not resume automatically.

See [location integration](location.md) for the controller and an embedding example. These thresholds limit lookups and avoid constant changes; they are not a field-validated storefront recognition system.

## A specific QFC

An OSM shop mapped directly on a building can supply that building's outline. A shop mapped as a point can be associated with the polygon that contains it. The response retains the shop's OSM ID and address, plus the building source and a note when a containing footprint is used. A different branch with the same name is not interchangeable.

A shop may occupy only part of a building. Nearby3D does not infer its facade, signage, exact entrance, or occupied floor area from that point. It also cannot determine which storefront the visitor is looking at. Dense shopping centers and uncertain GPS need the visitor's selection; a nearby result is a candidate, not proof of presence inside that business.

Live map checks include QFC at 4570 Klahanie Drive Southeast (building way `220977051`) and QFC at 2902 228th Avenue Southeast (shop node `961208990`, within building way `104208661`). These verify available map data and containment, not the current exterior appearance or a real walking test.

## Missing data and updates

Building and park outlines must exist in the source data. A pin without a usable polygon does not become an invented local model. Empty or unavailable results produce an explanation and allow a new search. Maps are community-maintained and may be incomplete or outdated. Typed city and ZIP searches operate near their returned center.

New selections supersede older requests; a late response cannot replace the latest choice. The browser serializes viewer replacement, keeps downloads disabled until a model is ready, and clears pending work on reset. Geometry is built locally; any provider or hosting costs depend on the services you choose for your app.

The local example uses anonymous public Photon/Dresel map connectors, bounded queries, and a short memory cache. They require no key for that example, but remain shared third-party services subject to provider policies and outages. They provide no access to Dakota's accounts, credits, or hosting. Run your own backend and [configure compatible endpoints or your own data](integration.md#bring-your-own-data-and-services) for a hosted app; retain attribution and test walking behavior on actual devices.

## Privacy and foreground use

Only the current fix is used; no route history, background analytics, or camera capture is included. Coordinates travel to the app's server for lookup, while Overpass receives a rounded map area. The supplied server does not write request logs or save coordinates. An embedding app must preserve that behavior or clearly explain any changes.

A normal webpage cannot promise reliable updates with the phone locked or the browser backgrounded. The demo stops when hidden and requires the visitor to restart. Camera permission is separate and is never requested by walking mode.

## The separate photo-based direction

Matching an exact storefront's appearance needs a suitable reference image and an image-to-3D flow. That is separate from the map sculpture primitive. The optional Python studio requests text-to-3D interpretations, not verified facade reconstructions; Google, Meshy, and optional Jev integrations require your own provider accounts, server-side keys, credits, and hosting.

A future photo flow should use an image the visitor may upload or another appropriately licensed reference, verify that it shows the selected branch, strip unnecessary GPS/EXIF metadata, and explain model processing before sending it to a provider. A single image still leaves hidden geometry to inference. Jev could help rank verified candidates but should not invent a place or certify a photo based on its name alone.

Google Places photo display and 3D reconstruction are separate permissions. [Google's geo guidelines](https://about.google/brand-resource-center/products-and-services/geo-guidelines/) prohibit using Earth output to reconstruct 3D models; attribution alone does not grant reconstruction rights. Required photo credit belongs beside the image, even when a separate Sources page exists.
