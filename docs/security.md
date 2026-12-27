# Security and resource limits

Nearby3D validates requests and model inputs before expensive processing. These limits apply to the included examples and browser viewer; an integrating application still controls its authentication, hosting, provider accounts, and permissions.

## Static GLB models

The viewer accepts self-contained, static GLB 2.0 sculptures. It validates initial models and replacements before passing them to Three.js. Map-generated models use this format.

| Resource | Limit |
| --- | --- |
| Downloaded or supplied GLB | 20 MiB |
| Decoded geometry budget | 64 MiB |
| Rendered triangle vertices, including repeated mesh instances | 500,000 |
| Nodes / hierarchy depth | 512 / 64 |
| Mesh primitives | 256 |
| Images | 64 |
| Image width or height | 4,096 pixels |
| Aggregate image pixels / texture-reference pixels | 16 Mi pixels for each budget |

PNG, JPEG, and WebP image headers are checked before browser decoding. Animated images, animation, skinning, morph targets, and compressed geometry are outside the supported static-model contract. Supported glTF extensions are `KHR_mesh_quantization`, `KHR_materials_unlit`, and `KHR_texture_transform`.

Models must embed their geometry and images. External buffer or image URLs are rejected. A URL passed as the top-level `model` option is still a fetch chosen by the host application; do not accept arbitrary user-selected URLs without an appropriate origin policy. The provided examples use a restrictive Content Security Policy.

Invalid, unsupported, or over-budget models reject with an error. A failed replacement preserves the currently displayed model. Use your application's error state and cancellation signal when loading models. These checks enforce the supported resource contract; they do not turn a general-purpose browser graphics stack into an arbitrary-file sandbox.

## Clay places

The clay maker runs in the browser, in a worker made from a `blob:` URL, and uses WebAssembly. See the [security policy it needs](clay.md#security-policy). Its GLB files are larger than the viewer limits above. Pass `latitude` and `longitude` from your app, not from an untrusted link: each new area downloads map tiles.

## Servers

The Node example catches malformed request targets and request-handler failures. Provider JSON is bounded to 6 MiB, with a timeout, and rejected or interrupted response bodies are cancelled. The example binds to loopback by default and limits provider lookup concurrency. For public or multiuser hosting, add authentication or fair client quotas as needed, alongside trusted-host/origin and proxy policies.

The optional Python studio accepts POST bodies up to 4 KiB with a 10-second overall read deadline. Oversized declared bodies are rejected before reading; streamed bodies stop at the first chunk that crosses the limit. Runtime/server chunk sizes are controlled by the ASGI server.

The studio downloads at most 20 MiB per model and checks the projected normalized GLB size before base64 encoding embedded textures. It caps image count and aggregate pixels, and encodes shared texture views once. Original provider input JSON is capped at 2 MiB; normalized data-URI JSON can be larger while remaining within the 20 MiB final-file limit.

Provider credentials belong on the backend. Keep the generation budget small when testing, use a persistent cache for production, and follow the documented single-worker configuration. See [provider setup](providers.md).

## Location privacy

Location starts only through the tracker's explicit `locate()` or `start()` call. Cancellation, disposal, and page hiding stop or invalidate tracking; a consumer that cancels from the `requesting` callback does not start a browser location request.

`createClayPlace` and `findBuildings` keep the exact position on the device. They download map tiles that each cover 1 to 5 km directly from Overture Maps or from your own `tiles` address, so that host sees an IP address and a rough area. With the experimental `scan` option, a place also downloads files of a public laser survey from Amazon S3. One file can cover as little as 50 m, so that host sees an IP address and can tell which building it is, or one right next to it. The option is off by default.

`findPlaces` sends the typed text to a search service, Photon by Komoot or your own, with the position that you pass rounded to 0.01 degrees. A typed home address is personal data: tell people where it goes before they type it. With `typing`, an address close to the position that you pass is found in map tiles, and its text stays on the device. All other text goes to the search service while a person types. With a `mapbox` token, text that starts with a number goes to Mapbox first, with the rounded position or, without one, the area that Mapbox reads from the IP address. Without `typing`, call it only when they submit a search. `findTowns` sends nothing. In the demo page, a photo is drawn in the browser to read its colors, and is never uploaded.

The map sculpture example sends coordinates to its same-origin service. Exclude coordinate query strings from application, reverse-proxy, and analytics logs. It does not retain a route history. See [location integration](location.md) for foreground tracking and accuracy behavior.
