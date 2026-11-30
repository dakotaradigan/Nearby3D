# Build with Nearby3D

The browser package is independent of the Python demo and generation service. Use it to put a small rotatable object inside your own interface. It renders on interaction rather than running a continuous animation loop.

## Add a viewer

Install directly from GitHub; the package has not been published to the npm registry:

```sh
npm install github:dakotaradigan/Nearby3D
```

For a browser app built with Vite or another bundler that supports assets referenced by `new URL(..., import.meta.url)`:

```js
import { createNearby3D } from "nearby3d";
import "nearby3d/style.css";

const sculpture = await createNearby3D({
  container: document.querySelector("#place"),
});

// When the page or component unmounts:
// sculpture.dispose();
```

Give the container a width, such as `240px`; the viewer fits a square within it. Create a separate instance for each card or game panel. In a React/Vue/Svelte app, mount it after the DOM element exists and dispose it when the component unmounts. The package can be imported during server rendering, but the viewer must be created in the browser.

For a plain HTML page, copy `frontend/lib`, `frontend/vendor/three`, and `frontend/clay` under the same parent on your web server. Load `lib/style.css` and import `createNearby3D` from `./lib/index.js` in a module script. The viewer makes no location requests or paid generation calls. The separate location controller requests permission only when your code calls it; see [location integration](location.md).

## Bring your own model

```js
const sculpture = await createNearby3D({
  container: document.querySelector("#reward"),
  model: "/models/my-local-park.glb",
  poster: "/images/my-local-park.webp",
  label: "Explore your park collectible",
  onViewChange: ({ yaw, elevation }) => saveView({ yaw, elevation }),
});

sculpture.setView(Math.PI / 4, 0.12);
sculpture.reset();

const response = await fetch("/models/next-reward.glb");
if (!response.ok) throw new Error("Reward model unavailable");
await sculpture.replace(await response.arrayBuffer());
```

`model` accepts a URL, `ArrayBuffer`, or typed array of GLB bytes. An optional `AbortSignal` cancels the initial load. `replace(bytes)` swaps the model while keeping the viewer; await each replacement before starting another. `dispose()` releases the renderer, listeners, observer, and owned elements without clearing the rest of your container.

Use textured GLB files compatible with the included Three.js loader. The clay renderer uses matte, nonmetallic materials. It is a display component; it does not add physics, collision meshes, or game-engine behavior. For those, load the GLB directly in your engine.

## Optional place-to-model service

The Python service exposes `GET /api/clay/capabilities`, `POST /api/clay/jobs`, and job/model polling routes. It resolves typed places through Google, optionally ranks returned candidates with Jev, and requests models from Meshy. Keep that service and its credentials on your server; the browser package has no provider keys.

The current generation flow is text-to-3D and needs live verification. It produces an interpretation, not a faithful storefront reconstruction. Opt-in foreground location updates are available through `createLocationTracker`; place matching and permitted reference-image generation remain separate work. See [location integration](location.md) and [walking mode](walking-mode.md).

## Example starting points

- **Social check-ins:** pair a location caption with a tiny landmark people can spin.
- **Travel collectibles:** unlock a place-shaped keepsake after visiting a city or park.
- **Neighborhood games:** use a familiar building as a quest marker, reward, or inventory object.
- **Creative posts:** use the preview images as visual inspiration for a location-themed card or story.
- **Map companions:** open a model next to a selected point of interest.

These are ideas to build with the package, not prebuilt apps. The included Space Needle has a GLB and an image. Golden Gate Bridge is currently a clay-style image preview only.
