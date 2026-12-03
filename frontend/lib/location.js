/** Opt-in browser location. No network calls, storage, or provider keys. */
export function createLocationTracker({
  onLocation = () => {},
  onState = () => {},
  onError = () => {},
  minDistance = 20,
  minInterval = 15000,
  timeout = 15000,
  maximumAge = 10000,
  maxAccuracy = Infinity,
} = {}, environment = globalThis) {
  for (const [name, value] of Object.entries({ minDistance, minInterval, timeout, maximumAge })) {
    if (!Number.isFinite(value) || value < 0) throw new TypeError(`${name} must be a nonnegative number.`);
  }
  if (maxAccuracy !== Infinity && (!Number.isFinite(maxAccuracy) || maxAccuracy < 0)) {
    throw new TypeError("maxAccuracy must be a nonnegative number or Infinity.");
  }
  const geo = environment.navigator?.geolocation;
  const doc = environment.document;
  const page = environment.window;
  const now = () => environment.performance?.now() ?? Date.now();
  let mode = "idle";
  let watchId = null;
  let revision = 0;
  let disposed = false;
  let lastFix = null;
  let lastEmission = 0;
  let waitingForAccuracy = false;

  function announce(status, message) { onState({ status, mode, message }); }
  function cancel() {
    revision++;
    if (watchId !== null) geo.clearWatch(watchId);
    watchId = null;
    mode = "idle";
    lastFix = null;
    lastEmission = 0;
    waitingForAccuracy = false;
  }
  function fail(code, message) {
    cancel();
    announce("error", message);
    onError({ code, message });
    return false;
  }
  function available() {
    if (disposed) return false;
    if (environment.isSecureContext === false) return fail("insecure", "Location needs HTTPS or localhost.");
    if (!geo?.getCurrentPosition || !geo?.watchPosition || !geo?.clearWatch) {
      return fail("unsupported", "This browser does not offer location services. Try the example instead.");
    }
    if (doc?.visibilityState === "hidden") return fail("hidden", "Open this page before starting location services.");
    return true;
  }
  function receive(raw, token) {
    if (disposed || token !== revision || mode === "idle") return;
    const { latitude, longitude, accuracy } = raw.coords ?? {};
    if (![latitude, longitude, accuracy].every(Number.isFinite) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || accuracy < 0) {
      fail("invalid-position", "The browser returned an unusable location. Please try again.");
      return;
    }
    // A coarse reading must not consume the movement/time allowance. Browsers
    // can supply an approximate cached fix before a precise GPS reading arrives.
    if (accuracy > maxAccuracy) {
      const message = `Location is too approximate (about ${Math.round(accuracy)} m).`;
      if (mode === "watch") {
        waitingForAccuracy = true;
        announce("waiting", `${message} Waiting for a reading within ${maxAccuracy} m; you can also search for a place.`);
      } else {
        fail("low-accuracy", `${message} Try again with precise location enabled, or search for a place.`);
      }
      return;
    }
    const fix = { latitude, longitude, accuracy, timestamp: raw.timestamp };
    if (!Number.isFinite(fix.timestamp)) fix.timestamp = Date.now();
    const time = now();
    const recoveredAccuracy = waitingForAccuracy;
    waitingForAccuracy = false;
    if (mode === "watch" && lastFix && (time - lastEmission < minInterval || distance(lastFix, fix) < minDistance)) {
      if (recoveredAccuracy) announce("following", "Location accuracy recovered. Following while this page is open; updates arrive after you move.");
      return;
    }
    if (mode === "watch") {
      lastFix = fix;
      lastEmission = time;
      announce("following", "Following while this page is open. Updates arrive after you move.");
    } else {
      mode = "idle";
      announce("located", "Location received once.");
    }
    if (!disposed && token === revision) onLocation({ ...fix });
  }
  function reject(error, token) {
    if (disposed || token !== revision || mode === "idle") return;
    const messages = {
      1: "Location permission was denied. You can enable it in your browser settings or try the example.",
      2: "Your location is unavailable right now. Try again where the signal is better.",
      3: "Location is taking longer than expected. You can wait, stop, or try again.",
    };
    const message = messages[error.code] || "Location could not be read. Please try again.";
    if (mode === "watch" && (error.code === 2 || error.code === 3)) {
      announce("waiting", message);
      onError({ code: error.code, message });
    } else fail(error.code ?? "unavailable", message);
  }
  function begin(nextMode) {
    if (!available()) return false;
    if (nextMode === "watch" && mode === "watch") return true;
    cancel();
    mode = nextMode;
    const token = revision;
    announce("requesting", "Allow location access in your browser to continue.");
    // The subscriber may cancel, dispose, or start a newer request. Respect that
    // decision before asking the browser for location or creating a watcher.
    if (disposed || token !== revision || mode !== nextMode) return false;
    const options = { enableHighAccuracy: true, timeout, maximumAge };
    try {
      if (nextMode === "watch") {
        const id = geo.watchPosition(raw => receive(raw, token), error => reject(error, token), options);
        // Also tolerate adapters that deliver an error synchronously.
        if (revision === token && mode === "watch") watchId = id;
        else geo.clearWatch(id);
      } else geo.getCurrentPosition(raw => receive(raw, token), error => reject(error, token), options);
      return true;
    } catch (_) {
      return fail("blocked", "Location access is blocked. Check the browser and site permissions.");
    }
  }
  function stop(status = "stopped") {
    if (disposed) return;
    cancel();
    announce(status, status === "paused" ? "Location paused because the page was hidden. Start again when you're ready." : "Location stopped and cleared.");
  }
  const onVisibility = () => { if (doc.visibilityState === "hidden") stop("paused"); };
  const onPageHide = () => stop("paused");
  doc?.addEventListener("visibilitychange", onVisibility);
  page?.addEventListener("pagehide", onPageHide);
  return {
    locate: () => begin("once"),
    start: () => begin("watch"),
    stop: () => stop(),
    get mode() { return mode; },
    dispose() {
      if (disposed) return;
      cancel();
      disposed = true;
      doc?.removeEventListener("visibilitychange", onVisibility);
      page?.removeEventListener("pagehide", onPageHide);
    },
  };
}

function distance(a, b) {
  const radians = Math.PI / 180;
  const lat = (b.latitude - a.latitude) * radians;
  const lon = (b.longitude - a.longitude) * radians;
  const h = Math.sin(lat / 2) ** 2 + Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * Math.sin(lon / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}
