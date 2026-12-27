/** Local app: public map lookup + static assets. No keys or request logging. */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createPlaceService } from "../server/places.mjs";
import { createPlacesHandler } from "../server/handler.mjs";

const root = fileURLToPath(new URL("../frontend/", import.meta.url));
const args = process.argv.slice(2);
const option = name => args[args.indexOf(name) + 1];
const port = Number(args.includes("--port") ? option("--port") : process.env.PORT || 8090);
const host = args.includes("--host") ? option("--host") : process.env.HOST || "127.0.0.1";
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webp": "image/webp", ".glb": "model/gltf-binary", ".ttf": "font/ttf", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };
// The hash allows the pages' import map. The clay maker runs WebAssembly in a worker made from a blob, and reads map tiles from Overture. A typed place goes to Photon, or to Mapbox when the page has a token.
const policy = "default-src 'self'; script-src 'self' 'sha256-wKRSYA+tCuy3rch5zJ6luavB97o5/s3VfK/3Mcu5b1U=' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self'; img-src 'self' data:; connect-src 'self' https://overturemaps-extras-us-west-2.s3.amazonaws.com https://photon.komoot.io https://api.mapbox.com https://usgs-lidar-public.s3.us-west-2.amazonaws.com https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
const handlePlaces = createPlacesHandler({ service: createPlaceService({
  geocoderUrl: process.env.NEARBY3D_GEOCODER_URL || undefined,
  overpassUrl: process.env.NEARBY3D_OVERPASS_URL || undefined,
}) });

async function handleRequest(request, response) {
  response.setHeader("Permissions-Policy", "geolocation=(self), camera=(), microphone=()");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Content-Security-Policy", policy);
  if (await handlePlaces(request, response)) return;
  if (!["GET", "HEAD"].includes(request.method)) { response.writeHead(405); response.end(); return; }
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const path = resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
    if (!path.startsWith(root.endsWith(sep) ? root : root + sep)) { response.writeHead(403); response.end(); return; }
    const body = await readFile(path);
    response.setHeader("Content-Type", types[extname(path)] || "application/octet-stream");
    response.setHeader("Content-Length", body.length);
    response.end(request.method === "HEAD" ? undefined : body);
  } catch (_) { response.writeHead(404); response.end("Not found"); }
}

// Node's HTTP EventEmitter does not observe rejected async listener promises.
// Keep every request, including URL parsing and API dispatch, inside this boundary.
const server = createServer((request, response) => {
  handleRequest(request, response).catch(() => {
    if (response.destroyed || response.writableEnded) return;
    if (response.headersSent) { response.destroy(); return; }
    response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    response.end("Internal server error");
  });
});

server.listen(port, host, () => console.log(`Nearby3D demo: http://${host}:${server.address().port}`));
