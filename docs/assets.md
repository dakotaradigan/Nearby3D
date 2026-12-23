# Assets and provenance

## Fresh map sculptures

Building, park, and water outlines are from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Photon resolves typed public places; Dresel's regional Overpass services supply mapped outlines and tags. Maps may be incomplete or outdated.

`frontend/lib/sculpture.js` builds real mesh geometry from those polygons, including interior holes. A small bevel and matte colors give it a clay appearance. Building height uses mapped data where available or an estimate. Decorative park trees are illustrative, not surveyed vegetation. When a business point is inside a shared building, the result identifies the containing building separately; the geometry does not establish the shop's individual footprint or facade.

Downloaded GLBs retain OpenStreetMap attribution and metadata describing the place/source, geometry interpretation, height source, and illustrative details. Keep the attribution with displayed or shared models. If distributing a derived map database, preserve the applicable ODbL terms; the project's original-code license does not replace the data license.

`server/regions.json` contains seven unchanged extract-boundary polygons from [Geofabrik's index](https://download.geofabrik.de/index-v1.json), retrieved 2026-11-30. They route requests to the appropriate regional map service; they are not political boundaries or sculpture geometry. Geofabrik identifies them as an [OpenStreetMap Produced Work requiring attribution](https://github.com/geofabrik/polygons_download.geofabrik.de#license). Source and license metadata are retained in that file.

## Included concept artwork

- `frontend/clay/seattle.glb`: textured clay geometry reconstructed by Meshy through Higgsfield from an AI-generated Seattle reference, then optimized for web use. Hidden surfaces are inferred; it is an artistic interpretation.
- `frontend/clay/seattle.webp`: the original clay Space Needle preview and loading image.
- `frontend/clay/golden-gate.webp`: an AI-generated clay-style Golden Gate Bridge preview. It is a flat image; a corresponding textured GLB is not included.

These samples have no wooden display block. Their small clay terrain, trees, and water belong to the original scene. They were not made from Google Earth captures or reconstructed Google imagery. Fresh map sculptures use a different, procedural method and do not promise the samples' detailed appearance.

## Clay places

`frontend/lib/clay/places.js` holds map data for seven ready-made places. Seven pictures in `docs/images/` are stills of the same models. The clay maker in `frontend/lib/clay/` turns the data into shapes on the device.

- Seattle (`spaceNeedle`, `pikePlaceMarket`, `smithTower`, `dicksDriveIn`): building outlines, streets, and trees are from the City of Seattle's open map data. Some building details are from OpenStreetMap contributors.
- Helsinki (`helsinkiCathedral`, `annankatu24`, `helsinginPystygrilli`): outlines, streets, and building details are from OpenStreetMap contributors, under the Open Database License 1.0.
- Any other place: [Overture Maps](https://docs.overturemaps.org/attribution/) data, which includes OpenStreetMap, under the Open Database License 1.0. It is read when the place is made and is not included in the package. `docs/images/eiffel-tower.webp` was made this way.

No photo, image generator, or 3D generation service is used. The Space Needle's legs, saucer, and spire and the Pike Place Market sign are shaped by hand. Windows, doors, people, cars, and some colors are illustrative, and proportions are exaggerated. Place names and signs belong to their owners, who do not endorse this project. Keep the map credit with these places and pictures when you show or share them.

## Libraries and fonts

- Three.js, MIT: a peer dependency of the package. `frontend/vendor/three/` holds version 0.160.1 and GLTFLoader for the example pages only. See the included `LICENSE` and `README.md`.
- `frontend/lib/clay/built/`: contains meshoptimizer, polyclip-ts, PMTiles, vector-tile, pbf, and their dependencies, plus letter outlines from Bagel Fat One (SIL Open Font License). `LICENSES.txt` in that folder has every license text.
- `frontend/fonts/dm-sans-*.ttf`: DM Sans, used by the demo. See `OFL-dm-sans.txt`. The reusable viewer inherits the host app's styling.

The project's original code is MIT licensed; see `LICENSE`. Third-party licenses remain in force. Generated artwork and map sculptures are not represented as verified architectural scans.
