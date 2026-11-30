/** Opt-in public-data smoke test. Never requests device location or paid APIs. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { createPlaceService } from "../server/places.mjs";
import { createPlaceSculpture, exportSculptureGlb } from "../frontend/lib/sculpture.js";
import { GLTFLoader } from "../frontend/vendor/three/GLTFLoader.js";

const service = createPlaceService({
  geocoderUrl: process.env.NEARBY3D_GEOCODER_URL || undefined,
  overpassUrl: process.env.NEARBY3D_OVERPASS_URL || undefined,
});
const queries = ["98038", "98074", "QFC, Klahanie, Washington", "Eiffel Tower, Paris"];
const fingerprints = new Set();
let failures = 0;
for (const query of queries) {
  try {
    const started = Date.now();
    const result = await service.search({ query });
    assert(result.places.length > 0, "No mapped polygons returned");
    let totalTriangles = 0;
    for (const place of result.places) {
      const sculpture = createPlaceSculpture(place);
      const bytes = exportSculptureGlb(sculpture);
      const gltf = await new GLTFLoader().parseAsync(bytes, "");
      let triangles = 0;
      gltf.scene.traverse(node => { if (node.isMesh) triangles += (node.geometry.index?.count || node.geometry.attributes.position.count) / 3; });
      assert(triangles > 0, "The result must contain actual mesh triangles");
      totalTriangles += triangles;
      if (place === result.places[0]) fingerprints.add(createHash("sha256").update(new Uint8Array(bytes)).digest("hex"));
      for (const object of [sculpture, gltf.scene]) object.traverse(node => {
        node.geometry?.dispose();
        for (const material of node.material ? (Array.isArray(node.material) ? node.material : [node.material]) : []) material.dispose();
      });
    }
    console.log(JSON.stringify({ query, selected: result.places[0].name, source: result.places[0].sourceUrl,
      modelsParsed: result.places.length, totalTriangles, elapsedMs: Date.now() - started }));
  } catch (error) {
    failures++;
    console.error(JSON.stringify({ query, error: error.message }));
  }
  // Respect the shared public services even when responses are fast.
  await setTimeout(2100);
}
if (!failures) assert.equal(fingerprints.size, queries.length, "Different searches must produce different models");
process.exitCode = failures ? 1 : 0;
