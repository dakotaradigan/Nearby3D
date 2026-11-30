# Add location services without API keys

Nearby3D includes an opt-in browser location controller and a simple frontend demonstrating it. Neither requires Google, Meshy, a backend, or an API key. Browser location supplies coordinates and estimated accuracy; it does not identify a business, capture a photo, or create a model.

## Try the frontend

```sh
git clone https://github.com/dakotaradigan/Nearby3D.git
cd Nearby3D
npm run dev
```

Open `http://127.0.0.1:8090`. Node 18+ is sufficient; the static server uses only Node built-ins. No install or `.env` file is needed for this demo. You can also serve the `frontend` directory with your own static host.

- **Use my location** requests one reading after the visitor clicks it.
- **Follow my walk** watches while the page is visible, emitting the first fix and then updates after at least 20 meters of movement and 15 seconds.
- **Stop & clear** ends the watcher, ignores pending callbacks, and clears the displayed location.
- **Try example coordinates** shows the public Space Needle location, labeled as an example, without requesting device access.

The demo shows coordinates and accuracy locally. It does not call a place provider, upload coordinates, save a route, or pretend the Seattle sample was selected from the visitor's location.

## Use it in your code

```sh
npm install github:dakotaradigan/Nearby3D
```

```js
import { createLocationTracker } from "nearby3d/location";

const location = createLocationTracker({
  onLocation(position) {
    // { latitude, longitude, accuracy, timestamp }
    // Connect your own place lookup, game state, or model selection here.
    renderCoordinates(position);
  },
  onState({ status, mode, message }) {
    statusLabel.textContent = message;
  },
  onError({ code, message }) {
    // Permission denied, timeout, unsupported browser, etc.
    errorLabel.textContent = message;
  },
});

locateButton.onclick = () => location.locate();
followButton.onclick = () => location.start();
stopButton.onclick = () => location.stop();

// In your component cleanup:
// location.dispose();
```

The module can also be imported from `nearby3d`. The `nearby3d/location` entry is independent of the 3D renderer. Creating a tracker does not prompt for permission; connect its methods to deliberate user actions. `locate()` and `start()` return whether the request could be started; data and errors arrive through callbacks. `mode` is `idle`, `once`, or `watch`.

Options: `minDistance` (meters, default 20), `minInterval` (milliseconds, default 15000), `timeout` (milliseconds, default 15000), and `maximumAge` (milliseconds, default 10000). The first valid fix is delivered immediately. Later walking updates must meet both the time and distance thresholds. Accuracy is passed through so your app can reject a coarse fix before selecting an exact storefront. These thresholds are starting values, not validated place-matching accuracy guarantees.

## Browser requirements and lifecycle

Location needs HTTPS or localhost and the visitor's browser permission. An HTTP LAN address generally is not sufficient when testing on a phone. A browser without location support receives an explicit error. If a host uses Permissions Policy, allow `geolocation=(self)`; the included static and Python servers do this while keeping camera and microphone off.

Tracking stops when the page becomes hidden or navigates away. It does not restart automatically when someone returns; they must start again. This is foreground browser location, not reliable background tracking with a locked phone.

The browser's one-shot `getCurrentPosition` request cannot be canceled once issued. Stop/dispose invalidates its callback so the application does not receive a late result. Watch IDs are explicitly cleared. `dispose()` also removes lifecycle listeners. The library keeps only the last emitted fix for movement filtering and clears it on stop; it uses no storage or network client.

The toolkit does not retain your callback's data for you. If you store, send, or use the coordinates, make that behavior clear in your own app. Avoid treating a coarse GPS fix as proof that someone is standing at or facing a particular shop.

## Connect place matching later

Your callback is the adapter boundary. Pass coordinates to your own server or local dataset, verify the place and image, and then load a model with `createNearby3D()` or `viewer.replace(bytes)`. Keep provider keys on your server and ignore stale lookup/model results when the selected place changes.

The optional Python generation demo is at `/studio.html` when running the FastAPI server. It remains separate from the key-free frontend. Photo capture, exact storefront matching, and image-to-3D generation are separate integrations described in [walking mode](walking-mode.md).
