# Location → nearby place → 3D

`createLocationTracker` supplies browser position updates to your app, with opt-in permission, movement thresholds, and lifecycle cleanup. Use its callback for a game, check-in, or nearby-place experience.

To try it with place lookup and mesh generation, run `npm run dev` with Node 18+ and open `http://127.0.0.1:8090/map.html`. The example serves `/api/places` and uses public Photon/Dresel map endpoints. See [integration](integration.md) to mount the route in your application and [Provider setup](providers.md) to configure data services. A static file server alone does not provide the lookup route.

## Visitor controls

- **Use my location** requests one fix and builds a nearby mapped place.
- **Follow my walk** requests foreground updates. After the first fix, a new lookup requires both 100 meters of movement and 60 seconds.
- **Stop & clear** stops the watcher, cancels pending work, clears the current result, and restores the Seattle sample.
- Typed city, US ZIP, and public-place search works without location permission. Five-digit inputs are treated as US ZIP codes.

The app holds off on place lookup when reported accuracy is worse than 100 meters. Walking mode waits for a more accurate reading; a one-shot request offers retry or typed search. A coarse first reading does not delay the first usable fix. Results include nearby choices, so a visitor can select the place they recognize. This threshold is a usability guard, not a claim that GPS can identify a shop or the direction someone is facing.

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
  maxAccuracy: 100,
  onLocation(position) {
    // latitude, longitude, accuracy (meters), timestamp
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

Supply the referenced buttons/status element and mount the place service as described in [integration](integration.md). The tracker itself performs no network calls; `nearby.search(position)` sends the accepted fix to the configured application endpoint.

## Tracker API and lifecycle

Creating a tracker never prompts for permission. `locate()` and `start()` return whether a request could start; positions and errors arrive through callbacks. `mode` is `idle`, `once`, or `watch`. An optional `onError({ code, message })` reports denial, timeouts, or unavailable location.

The reusable tracker's defaults are `minDistance: 20` meters, `minInterval: 15000` milliseconds, `timeout: 15000`, `maximumAge: 10000`, and `maxAccuracy: Infinity` (no accuracy filter). Set `maxAccuracy` in meters to hold coarse readings before they affect movement/time filtering. Coarse watch fixes emit a `waiting` state; coarse one-shot fixes emit a retryable `low-accuracy` error. The demo uses `maxAccuracy: 100` and **100-meter/60-second** walking settings. The first accepted fix is emitted immediately; later accepted fixes must satisfy both movement and elapsed-time thresholds.

Location requires HTTPS or localhost and browser permission. Plain HTTP on a phone's LAN address usually is not sufficient. If you configure Permissions Policy, allow `geolocation=(self)`. Neither location mode requests camera access.

Tracking stops when the page is hidden or navigated away, and never restarts automatically. This is foreground browser use, not background tracking with a locked phone. Stop/dispose clears watches and invalidates pending callbacks. Browser one-shot requests cannot themselves be canceled, but a late result is ignored. Disposal also removes lifecycle listeners.

## Permission and fallback

- `getLocationPermission()` resolves to `granted`, `denied`, `prompt`, `unsupported`, or `unknown`. It never prompts. `unknown` means the browser has no Permissions API (for example, older Safari); call `locate()` from a button and handle the result.
- `isLocationSupported()` returns `false` when the browser has no Geolocation API or the page is not a secure context.
- `tracker.permission()` is the same check, bound to the tracker's environment.
- `onPermissionChange(state)` receives the current state and each change. If the visitor turns permission off while the tracker is active, the tracker stops and reports error code `1`.
- `fallback: { latitude, longitude, label? }` is opt-in. After a failed request (denied, unsupported, insecure, hidden page, timeout, low accuracy), the tracker reports the error, emits a `fallback` state, and then calls `onLocation` with `{ latitude, longitude, label, accuracy: null, timestamp, fallback: true, reason }`. Tell the visitor that the result is a default place, not their position. Watch-mode timeouts and unavailable readings keep waiting and do not use the fallback.
- `enableHighAccuracy` defaults to `true`. Set it to `false` for faster, coarser Wi-Fi or cell readings and lower battery use.

Error codes: `1` denied, `2` unavailable, `3` timeout, `insecure`, `unsupported`, `hidden`, `invalid-position`, `low-accuracy`, and `blocked`.

## Where the data goes

The tracker retains only the last accepted fix in memory for movement filtering and clears it on stop. The app sends coordinates to its own server for a nearby lookup. Overpass receives a surrounding map area rounded to a 0.01-degree grid, rather than raw device coordinates. Typed search text goes to Photon. Public map responses are cached in server memory for up to five minutes, with a bounded entry count; device coordinates and search text are not saved as a cache or route.

The included server does not log requests. When integrating another server or proxy, exclude location-bearing query strings from access logs and explain provider lookups before visitors enable location. The example uses the [Photon](https://github.com/komoot/photon#demo-server) and [Dresel](https://ovp.dresel.systems/en/faq.html) usage and privacy policies; public endpoints have shared capacity and no availability guarantee. Use public-place names rather than confidential information in typed searches.

The built result uses mapped geometry. A specific shop can be tied to its mapped building, but its facade, branding, or entrance is not reconstructed from GPS. See [walking mode](walking-mode.md) for these boundaries and the separate photo-based direction.
