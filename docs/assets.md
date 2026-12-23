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

## Next-look pictures

The pictures in `docs/images/` show the planned look. They are flat renders of 3D models from a prototype that is not part of this package. The package does not produce this look yet, and the models are not included.

- Seattle (`space-needle`, `pike-place-market`, `smith-tower`, `dicks-drive-in`): building outlines, streets, and trees are from the City of Seattle's open map data. Some building details are from OpenStreetMap contributors.
- Helsinki (`helsinki-cathedral`, `annankatu-24`, `helsingin-pystygrilli`): outlines, streets, and building details are from OpenStreetMap contributors, under the Open Database License 1.0.

Code turns the map data into clay shapes. No photo, image generator, or 3D generation service is used. The Space Needle's legs, saucer, and spire and the Pike Place Market sign are shaped by hand. Windows, doors, people, cars, and some colors are illustrative, and proportions are exaggerated. Place names and signs belong to their owners, who do not endorse this project. Keep the map credit with these pictures when you share them.

## Libraries and fonts

- `frontend/vendor/three/`: Three.js 0.160.1 and GLTFLoader helpers, MIT. See the included `LICENSE` and `README.md`.
- `frontend/fonts/dm-sans-*.ttf`: DM Sans, used by the demo. See `OFL-dm-sans.txt`. The reusable viewer inherits the host app's styling.

The project's original code is MIT licensed; see `LICENSE`. Third-party licenses remain in force. Generated artwork and map sculptures are not represented as verified architectural scans.
