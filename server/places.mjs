import { readFileSync } from "node:fs";
/** Public-map lookup for the local demo. No credentials, disk cache, or route history. */
export const MAP_ATTRIBUTION = Object.freeze({
  text: "© OpenStreetMap contributors",
  url: "https://www.openstreetmap.org/copyright",
  license: "ODbL 1.0",
});

export class PlaceError extends Error {
  constructor(message, status = 502, code = "provider_error") {
    super(message); this.name = "PlaceError"; this.status = status; this.code = code;
  }
}

export function validateSearch(input = {}) {
  const hasQuery = input.query !== undefined;
  const hasCoordinates = input.latitude !== undefined || input.longitude !== undefined;
  if (hasQuery === hasCoordinates) throw new PlaceError("Enter a place or a latitude and longitude pair.", 400, "invalid_input");
  if (hasQuery) {
    if (typeof input.query !== "string") throw new PlaceError("Enter a place name or ZIP code.", 400, "invalid_input");
    const query = input.query.trim();
    if (query.length < 2 || query.length > 160 || /[\x00-\x1f\x7f]/.test(query)) throw new PlaceError("Use a place name between 2 and 160 characters.", 400, "invalid_input");
    return { query };
  }
  const latitude = input.latitude, longitude = input.longitude;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw new PlaceError("Latitude must be −90 to 90 and longitude −180 to 180.", 400, "invalid_input");
  }
  return { latitude, longitude };
}

function endpoint(value) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new TypeError("Map endpoints must be HTTP(S) URLs without credentials.");
  return url;
}

const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
function coordinates(geometry) {
  if (!Array.isArray(geometry) || geometry.length > 4000) return null;
  const points = geometry.map(point => [point.lon, point.lat]);
  if (points.some(([lon, lat]) => !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)) return null;
  return points;
}
function ring(points) {
  if (!points || points.length < 4 || !same(points[0], points.at(-1))) return null;
  let area = 0;
  for (let i = 1; i < points.length; i++) area += (points[i - 1][0] - points[0][0]) * (points[i][1] - points[0][1]) - (points[i][0] - points[0][0]) * (points[i - 1][1] - points[0][1]);
  return Math.abs(area) > 1e-14 ? points : null;
}
function joinRings(members) {
  const pending = members.map(member => coordinates(member.geometry));
  if (pending.some(points => !points || points.length < 2)) return null;
  const rings = [];
  while (pending.length) {
    const current = pending.shift().slice();
    while (!same(current[0], current.at(-1))) {
      const index = pending.findIndex(points => same(current.at(-1), points[0]) || same(current.at(-1), points.at(-1)));
      if (index === -1) return null;
      const next = pending.splice(index, 1)[0];
      if (!same(current.at(-1), next[0])) next.reverse();
      current.push(...next.slice(1));
      if (current.length > 4000) return null;
    }
    if (!ring(current)) return null;
    rings.push(current);
  }
  return rings;
}
export function elementPolygon(element) {
  if (element.type === "way") {
    const outer = ring(coordinates(element.geometry));
    return outer ? { type: "Polygon", coordinates: [outer] } : null;
  }
  if (element.type !== "relation" || !Array.isArray(element.members)) return null;
  const outers = joinRings(element.members.filter(member => member.type === "way" && (!member.role || member.role === "outer")));
  const holes = joinRings(element.members.filter(member => member.type === "way" && member.role === "inner"));
  // Multi-island relations cannot be represented by this Polygon contract. Do not silently crop them.
  if (!outers || outers.length !== 1 || !holes) return null;
  if (outers[0].length + holes.reduce((total, hole) => total + hole.length, 0) > 4096) return null;
  return { type: "Polygon", coordinates: [outers[0], ...holes] };
}
function insideRing(point, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j];
    if (((a[1] > point[1]) !== (b[1] > point[1])) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
export function containsPoint(polygon, point) {
  return insideRing(point, polygon.coordinates[0]) && !polygon.coordinates.slice(1).some(hole => insideRing(point, hole));
}
function centerOf(polygon) {
  const outer = polygon.coordinates[0].slice(0, -1);
  return { longitude: outer.reduce((sum, p) => sum + p[0], 0) / outer.length, latitude: outer.reduce((sum, p) => sum + p[1], 0) / outer.length };
}
function polygonDistance(polygon, center) {
  const point = [center.longitude, center.latitude];
  if (containsPoint(polygon, point)) return 0;
  const sx = 111320 * Math.cos(center.latitude * Math.PI / 180), sy = 111320;
  let distance = Infinity;
  for (const points of polygon.coordinates) for (let i = 1; i < points.length; i++) {
    const a = [(points[i - 1][0] - point[0]) * sx, (points[i - 1][1] - point[1]) * sy];
    const b = [(points[i][0] - point[0]) * sx, (points[i][1] - point[1]) * sy];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1)));
    distance = Math.min(distance, Math.hypot(a[0] + t * dx, a[1] + t * dy));
  }
  return distance;
}
function kindOf(tags = {}) {
  if (tags.building && tags.building !== "no") return "building";
  if (tags.natural === "water" || tags.water || tags.landuse === "reservoir") return "water";
  if (["park", "garden", "nature_reserve", "recreation_ground"].includes(tags.leisure) || tags.boundary === "national_park") return "park";
  return null;
}
function businessPoint(tags = {}) {
  return !!tags.shop || ["restaurant", "cafe", "fast_food", "bar", "pub", "library", "bank", "clinic", "dentist", "doctors", "pharmacy", "hospital", "school", "kindergarten", "community_centre", "theatre", "cinema", "post_office"].includes(tags.amenity) || ["hotel", "motel", "hostel", "museum"].includes(tags.tourism);
}
function nameOf(tags = {}) { return tags.name || tags["name:en"] || tags.brand || ""; }
function addressOf(tags = {}) {
  return [tags["addr:housenumber"], tags["addr:street"], tags["addr:city"], tags["addr:postcode"]].filter(Boolean).join(" ");
}
function osmUrl(element) { return `https://www.openstreetmap.org/${element.type}/${element.id}`; }
function mappedHeight(tags) {
  const raw = tags.height || tags["building:height"];
  if (raw && /^\d+(?:\.\d+)?\s*(?:m|ft|')?$/.test(raw)) {
    const height = parseFloat(raw) * (/ft|'/.test(raw) ? 0.3048 : 1);
    if (height >= 1 && height <= 900) return { heightM: height, heightSource: "mapped" };
  }
  const levels = Number(tags["building:levels"]);
  if (Number.isFinite(levels) && levels > 0 && levels <= 200) return { heightM: levels * 3, heightSource: "estimated" };
  return { heightM: 8, heightSource: "estimated" };
}

export function selectPlaces(elements, center, { radius = 600, preferredId, limit = 8 } = {}) {
  const polygons = [];
  elements = [...new Map(elements.slice(0, 1600).map(element => [`${element.type}/${element.id}`, element])).values()];
  for (const element of elements) {
    const kind = kindOf(element.tags);
    if (!kind) continue;
    const geometry = elementPolygon(element);
    if (!geometry) continue;
    const distanceM = polygonDistance(geometry, center);
    if (!Number.isFinite(distanceM) || distanceM > radius) continue;
    polygons.push({ element, kind, geometry, distanceM });
  }
  const places = polygons.map(({ element, kind, geometry, distanceM }) => ({
    id: `${element.type}/${element.id}`, name: nameOf(element.tags) || `Mapped ${kind}`,
    named: !!nameOf(element.tags), kind, ...centerOf(geometry), distanceM: Math.round(distanceM),
    sourceUrl: osmUrl(element), address: addressOf(element.tags), geometry,
    ...(kind === "building" ? mappedHeight(element.tags || {}) : {}),
  }));
  for (const node of elements.slice(0, 1600)) {
    if (node.type !== "node" || !nameOf(node.tags) || !businessPoint(node.tags)) continue;
    if (!Number.isFinite(node.lon) || !Number.isFinite(node.lat)) continue;
    const containing = polygons.filter(item => item.kind === "building" && containsPoint(item.geometry, [node.lon, node.lat]));
    // Ambiguous overlapping buildings require human verification; never guess a nearby facade.
    if (containing.length !== 1) continue;
    const building = containing[0];
    places.push({
      id: `node/${node.id}`, name: nameOf(node.tags), named: true, kind: "building",
      latitude: node.lat, longitude: node.lon, distanceM: Math.round(Math.hypot((node.lon - center.longitude) * 111320 * Math.cos(center.latitude * Math.PI / 180), (node.lat - center.latitude) * 111320)),
      sourceUrl: osmUrl(node), buildingSourceUrl: osmUrl(building.element),
      address: addressOf(node.tags) || addressOf(building.element.tags), geometry: building.geometry,
      ...mappedHeight(building.element.tags || {}),
      note: "Shop point lies inside this mapped building; the outline may be shared with other tenants. No facade reconstruction.",
    });
  }
  const score = place => place.id === preferredId ? -100000 : place.distanceM + (place.named ? 0 : radius + 1);
  places.sort((a, b) => score(a) - score(b) || a.id.localeCompare(b.id));
  // Avoid returning the same unnamed building once for the shell and again for each mapped shop.
  const occupied = new Set(places.filter(place => place.buildingSourceUrl).map(place => place.buildingSourceUrl));
  return places.filter(place => place.named || !occupied.has(place.sourceUrl)).slice(0, limit).map(({ named, ...place }) => place);
}

export function createPlaceService({
  fetch: fetcher = globalThis.fetch,
  geocoderUrl = "https://photon.komoot.io/api/",
  overpassUrl,
  userAgent = "Nearby3D/0.3 (local map sculpture demo; https://github.com/dakotaradigan/Nearby3D)",
  timeoutMs = 24000, minIntervalMs = 2000, now = Date.now,
} = {}) {
  const geocoder = endpoint(geocoderUrl), overpass = overpassUrl ? endpoint(overpassUrl) : null;
  const regions = overpass ? [] : JSON.parse(readFileSync(new URL("./regions.json", import.meta.url), "utf8")).features;
  const publicTiles = new Map();
  let active = false, lastStarted = -Infinity;
  function regionEndpoint(center) {
    if (overpass) return overpass;
    const point = [center.longitude, center.latitude];
    const region = regions.find(feature => {
      const polygons = feature.geometry.type === "MultiPolygon" ? feature.geometry.coordinates : [feature.geometry.coordinates];
      return polygons.some(coordinates => containsPoint({ coordinates }, point));
    });
    if (!region) throw new PlaceError("This area is outside the public map provider's coverage. Configure a full-planet Overpass endpoint for it.", 422, "outside_coverage");
    const suffix = { "north-america": "-na", "central-america": "-ca", "south-america": "-sa", europe: "", asia: "-as", africa: "-af", "australia-oceania": "-oc" }[region.properties.id];
    return new URL(`https://ovp.dresel.systems/api${suffix}/interpreter`);
  }
  async function json(url, init, signal) {
    const abort = new AbortController();
    const cancel = () => abort.abort(signal?.reason);
    signal?.throwIfAborted();
    signal?.addEventListener("abort", cancel, { once: true });
    let response, reader, bodyComplete = false, cancellationStarted = false;
    function cancelBody(reason) {
      const body = reader || response?.body;
      if (!body || bodyComplete || cancellationStarted) return;
      cancellationStarted = true;
      // Abort the transport as well as cancelling its body. A custom stream's
      // cancel hook may never settle, so cleanup must not await that hook.
      try { Promise.resolve(body.cancel(reason)).catch(() => {}); }
      catch { /* An errored or already released stream has no readable body. */ }
    }
    const aborted = () => cancelBody(abort.signal.reason);
    abort.signal.addEventListener("abort", aborted, { once: true });
    const timer = setTimeout(() => abort.abort(new Error("Map service timed out")), timeoutMs);
    timer.unref?.();
    try {
      response = await fetcher(url, { ...init, signal: abort.signal, headers: { Accept: "application/json", "User-Agent": userAgent, ...init?.headers } });
      abort.signal.throwIfAborted();
      if (!response.ok) throw new PlaceError(response.status === 429 || response.status === 504 ? "The public map service is busy. Wait a moment and try again." : "The public map service could not complete this lookup.", 503, "provider_unavailable");
      if (Number(response.headers.get("content-length")) > 6 * 1024 * 1024) throw new PlaceError("This map area contains too much detail. Try a more specific place.", 422, "area_too_large");
      let size = 0;
      const chunks = [];
      reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        abort.signal.throwIfAborted();
        if (done) { bodyComplete = true; break; }
        size += value.byteLength;
        if (size > 6 * 1024 * 1024) throw new PlaceError("This map area contains too much detail. Try a more specific place.", 422, "area_too_large");
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (error) {
      if (!bodyComplete) {
        abort.abort(error);
        // Also covers aborts that happened before fetch returned its response.
        cancelBody(error);
      }
      if (signal?.aborted) throw signal.reason || error;
      if (error instanceof PlaceError) throw error;
      throw new PlaceError("The public map service is unavailable or timed out. Try again shortly.", 503, "provider_unavailable");
    } finally {
      reader?.releaseLock();
      clearTimeout(timer); signal?.removeEventListener("abort", cancel);
      abort.signal.removeEventListener("abort", aborted);
    }
  }
  return {
    async search(input = {}) {
      const request = validateSearch(input);
      input.signal?.throwIfAborted();
      if (active || now() - lastStarted < minIntervalMs) throw new PlaceError("Please wait two seconds between place searches.", 429, "rate_limited");
      active = true; lastStarted = now();
      try {
        let center, label, preferredId;
        if (request.query !== undefined) {
          const zip = /^\d{5}$/.test(request.query) ? request.query : null;
          const url = new URL(geocoder);
          url.searchParams.set("q", request.query);
          url.searchParams.set("limit", "10");
          if (zip) url.searchParams.set("countrycode", "US");
          const result = await json(url, undefined, input.signal);
          const features = (Array.isArray(result.features) ? result.features : []).filter(feature => feature.geometry?.type === "Point" && Array.isArray(feature.geometry.coordinates));
          const matches = zip ? features.filter(feature => (String(feature.properties?.postcode || "").split(/[;,\s]+/).includes(zip) || (feature.properties?.osm_value === "postcode" && feature.properties?.name === zip)) && (!feature.properties?.countrycode || feature.properties.countrycode.toUpperCase() === "US")) : features;
          const feature = matches.find(item => item.properties?.type === "postcode" || item.properties?.osm_value === "postcode") || matches[0];
          if (!feature) throw new PlaceError(zip ? "That US ZIP code was not found. Try a nearby city or public landmark." : "That place was not found. Try adding a city, region, or country.", 404, "place_not_found");
          const [longitude, latitude] = feature.geometry.coordinates;
          center = validateSearch({ latitude, longitude });
          const properties = feature.properties || {};
          label = [...new Set([properties.name, properties.postcode, properties.city, properties.state, properties.country].filter(Boolean))].join(", ") || request.query;
          const type = { N: "node", W: "way", R: "relation" }[properties.osm_type];
          if (type && Number.isSafeInteger(properties.osm_id) && properties.osm_id > 0) preferredId = `${type}/${properties.osm_id}`;
        } else {
          center = request; label = "Nearby places";
        }
        const radius = request.query === undefined ? 600 : 1200;
        // Send a public map grid area, never raw device coordinates, to the map provider.
        const latitudeDelta = radius / 111320;
        const longitudeDelta = radius / (111320 * Math.max(0.05, Math.cos(center.latitude * Math.PI / 180)));
        const down = value => Math.floor(value * 100) / 100;
        const up = value => Math.ceil(value * 100) / 100;
        const south = Math.max(-90, down(center.latitude - latitudeDelta)), north = Math.min(90, up(center.latitude + latitudeDelta));
        const west = Math.max(-180, down(center.longitude - longitudeDelta)), east = Math.min(180, up(center.longitude + longitudeDelta));
        const area = `(${south.toFixed(2)},${west.toFixed(2)},${north.toFixed(2)},${east.toFixed(2)})`;
        const exact = preferredId ? `${preferredId.replace("/", "(")});out body geom;` : "";
        // Separate output caps prevent a dense city full of POI nodes from crowding
        // every actual polygon out of the response. Parks and named buildings first.
        const query = `[out:json][timeout:20][maxsize:16777216];${exact}(way${area}["leisure"~"^(park|garden|nature_reserve|recreation_ground)$"];relation${area}["leisure"~"^(park|garden|nature_reserve|recreation_ground)$"];way${area}["natural"="water"];relation${area}["natural"="water"];relation${area}["boundary"="national_park"];);out body geom 120;(way${area}["building"]["name"];relation${area}["building"]["name"];);out body geom 120;(way${area}["building"];relation${area}["building"];);out body geom 500;(node${area}["name"]["shop"];node${area}["name"]["amenity"];node${area}["name"]["tourism"~"^(hotel|motel|hostel|museum)$"];);out body geom 150;`;
        const provider = regionEndpoint(center);
        const cacheKey = `${provider.href}:${query}`;
        for (const [key, cached] of publicTiles) if (cached.expires <= now()) publicTiles.delete(key);
        let data = publicTiles.get(cacheKey)?.data;
        if (!data) {
          data = await json(provider, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ data: query }).toString() }, input.signal);
          if (Array.isArray(data.elements) && !data.remark) {
            if (publicTiles.size >= 16) publicTiles.delete(publicTiles.keys().next().value);
            publicTiles.set(cacheKey, { data, expires: now() + 300000 });
          }
        }
        if (!Array.isArray(data.elements)) throw new PlaceError("The map service returned an incomplete result. Please try again.", 503, "provider_unavailable");
        const places = selectPlaces(data.elements, center, { radius, preferredId });
        return {
          center, label, places, attribution: { ...MAP_ATTRIBUTION }, radiusM: radius,
          message: places.length ? "Choose a mapped outline to make a clay sculpture." : "No usable building or park outlines were mapped nearby. Try another place; no substitute model was generated.",
          ...(data.remark || data.elements.length >= 800 ? { warning: "This is a bounded map sample; some nearby places may be missing. Search a specific place to include it." } : {}),
        };
      } finally { active = false; }
    },
  };
}
