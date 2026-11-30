# Location → nearby place → 3D

The included app connects browser location to place lookup and clay mesh generation. Run `npm run dev` with Node 18+, then open `http://127.0.0.1:8090`. Internet access is needed for maps; no API keys or dependency install are required. A static file server alone does not supply the required `/api/places` endpoint.

## Visitor controls

- **Use my location** requests one fix and builds a nearby mapped place.
- **Follow my walk** requests foreground updates. After the first fix, a new lookup requires both 100 meters of movement and 60 seconds.
- **Stop & clear** stops the watcher, cancels pending work, clears the current result, and restores the Seattle sample.
- Typed city, US ZIP, and public-place search works without location permission. Five-digit inputs are treated as US ZIP codes.

The app holds off on place lookup when reported accuracy is worse than 100 meters and offers typed search instead. Results include nearby choices, so a visitor can select the place they recognize. This threshold is a usability guard, not a claim that GPS can identify a shop or the direction someone is facing.

## Embed location services

```js
import { createNearbyExperience } from "nearby3d/experience";
import { createLocationTracker } from "nearby3d/location";
import "nearby3d/style.css";

const nearby = await createNearbyExperience({
  container: document.querySelector("#place"),
  endpoint: "/api/places",
  onState({ message }) { statusLabel.textContent = message; },
});

const location = createLocationTracker({
  minDistance: 100,
  minInterval: 60000,
  onLocation(position) {
    // latitude, longitude, accuracy (meters), timestamp
    if (position.accuracy > 100) {
      nearby.reset();
      statusLabel.textContent = "Try a more accurate location or search a place.";
      return;
    }
    nearby.search(position);
  },
  onState({ status, message }) {
    if (["stopped", "paused", "error"].includes(status)) nearby.reset();
    statusLabel.textContent = message;
  },
});

locateButton.onclick = () => location.locate();
followButton.onclick = () => location.start();
stopButton.onclick = () => location.stop();

// On component unmount:
// location.dispose();
// nearby.dispose();
```

Supply the referenced buttons/status element and mount the packaged place service as described in [integration](integration.md). The tracker itself performs no network calls; `nearby.search(position)` sends the accepted fix to your app's server.

## Tracker API and lifecycle

Creating a tracker never prompts for permission. `locate()` and `start()` return whether a request could start; positions and errors arrive through callbacks. `mode` is `idle`, `once`, or `watch`. An optional `onError({ code, message })` reports denial, timeouts, or unavailable location.

The reusable tracker's defaults are `minDistance: 20` meters, `minInterval: 15000` milliseconds, `timeout: 15000`, and `maximumAge: 10000`. The demo deliberately uses the less frequent **100-meter/60-second** walking settings. The first valid fix is emitted immediately; later fixes must satisfy both movement and elapsed-time thresholds.

Location requires HTTPS or localhost and browser permission. Plain HTTP on a phone's LAN address usually is not sufficient. If you configure Permissions Policy, allow `geolocation=(self)`. Neither location mode requests camera access.

Tracking stops when the page is hidden or navigated away, and never restarts automatically. This is foreground browser use, not background tracking with a locked phone. Stop/dispose clears watches and invalidates pending callbacks. Browser one-shot requests cannot themselves be canceled, but a late result is ignored. Disposal also removes lifecycle listeners.

## Where the data goes

The tracker retains only the last accepted fix in memory for movement filtering and clears it on stop. The app sends coordinates to its own server for a nearby lookup. Overpass receives a surrounding map area rounded to a 0.01-degree grid, rather than raw device coordinates. Typed search text goes to Photon. Public map responses are cached in server memory for up to five minutes, with a bounded entry count; device coordinates and search text are not saved as a cache or route.

The included server does not log requests. If you integrate another server or proxy, avoid logging location-bearing query strings. Map providers have their own policies: [Photon](https://github.com/komoot/photon#demo-server), [Dresel usage and privacy](https://ovp.dresel.systems/en/faq.html). Tell visitors about these lookups before they enable location, as the demo does, and restrict typed input to public places rather than confidential information.

The built result uses mapped geometry. A specific shop can be tied to its mapped building, but its facade, branding, or entrance is not reconstructed from GPS. See [walking mode](walking-mode.md) for these boundaries and the separate photo-based direction.
