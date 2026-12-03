import { PlaceError } from "./places.mjs";

/** Return true for a handled API request; false lets the host serve static assets. */
export function createPlacesHandler({ service }) {
  if (!service || typeof service.search !== "function") throw new TypeError("A place service is required.");
  return async function handlePlaces(request, response) {
    let url;
    try { url = new URL(request.url, "http://localhost"); }
    catch {
      if (!response.destroyed) {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.writeHead(400);
        response.end(JSON.stringify({ error: "Invalid request target.", code: "invalid_request_target" }));
      }
      return true;
    }
    if (url.pathname !== "/api/places") return false;
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    const send = (status, body) => {
      if (response.destroyed) return;
      response.writeHead(status); response.end(JSON.stringify(body));
    };
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET"); send(405, { error: "Use GET for place lookup.", code: "method_not_allowed" }); return true;
    }
    if (request.headers?.["sec-fetch-site"] === "cross-site") {
      send(403, { error: "Use the place lookup from this app.", code: "cross_site_request" }); return true;
    }
    const allowed = new Set(["query", "latitude", "longitude"]);
    if ([...url.searchParams.keys()].some(key => !allowed.has(key) || url.searchParams.getAll(key).length !== 1) || request.url.length > 1500) {
      send(400, { error: "Use a place query or a coordinate pair.", code: "invalid_input" }); return true;
    }
    const input = {};
    if (url.searchParams.has("query")) input.query = url.searchParams.get("query");
    for (const key of ["latitude", "longitude"]) if (url.searchParams.has(key)) {
      const raw = url.searchParams.get(key);
      input[key] = raw.trim() === "" ? NaN : Number(raw);
    }
    const controller = new AbortController();
    const disconnect = () => { if (!response.writableEnded) controller.abort(); };
    response.once?.("close", disconnect);
    try { send(200, await service.search({ ...input, signal: controller.signal })); }
    catch (error) {
      if (!controller.signal.aborted) {
        const known = error instanceof PlaceError;
        if (known && error.status === 429) response.setHeader("Retry-After", "2");
        send(known ? error.status : 500, { error: known ? error.message : "Place lookup failed. Please try again.", code: known ? error.code : "internal_error" });
      }
    } finally { response.removeListener?.("close", disconnect); }
    return true;
  };
}
