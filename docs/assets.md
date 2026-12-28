# Assets and provenance

## Fresh map sculptures

Building, park, and water outlines are from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Photon resolves typed public places; Dresel's regional Overpass services supply mapped outlines and tags. Maps may be incomplete or outdated.

`frontend/lib/sculpture.js` builds real mesh geometry from those polygons, including interior holes. A small bevel and matte colors give it a clay appearance. Building height uses mapped data where available or an estimate. Decorative park trees are illustrative, not surveyed vegetation. When a business point is inside a shared building, the result identifies the containing building separately; the geometry does not establish the shop's individual footprint or facade.

Downloaded GLBs retain OpenStreetMap attribution and metadata describing the place/source, geometry interpretation, height source, and illustrative details. Keep the attribution with displayed or shared models. If distributing a derived map database, preserve the applicable ODbL terms; the project's original-code license does not replace the data license.

`server/regions.json` contains seven unchanged extract-boundary polygons from [Geofabrik's index](https://download.geofabrik.de/index-v1.json), retrieved 2026-11-30. They route requests to the appropriate regional map service; they are not political boundaries or sculpture geometry. Geofabrik identifies them as an [OpenStreetMap Produced Work requiring attribution](https://github.com/geofabrik/polygons_download.geofabrik.de#license). Source and license metadata are retained in that file.

## Clay places

`frontend/lib/clay/places.js` holds map data for nine ready-made places. Nine pictures in `docs/images/` are stills of the same models. The clay maker in `frontend/lib/clay/` turns the data into shapes on the device.

- Seattle (`spaceNeedle`, `pikePlaceMarket`, `smithTower`, `dicksDriveIn`): building outlines, streets, and trees are from the City of Seattle's open map data. Some building details are from OpenStreetMap contributors.
- Helsinki (`helsinkiCathedral`, `annankatu24`, `helsinginPystygrilli`): outlines, streets, and building details are from OpenStreetMap contributors, under the Open Database License 1.0.
- `goldenGateBridge` and `statueOfLiberty`: the water, land, streets, and trees are from [Overture Maps](https://docs.overturemaps.org/attribution/), which includes OpenStreetMap, under the Open Database License 1.0.
- Any other place: [Overture Maps](https://docs.overturemaps.org/attribution/) data, which includes OpenStreetMap, under the Open Database License 1.0. It is read when the place is made and is not included in the package. `docs/images/eiffel-tower.webp` was made this way.

- Shops and other places inside a building: the places theme of Overture Maps. Its sources, such as Meta, Microsoft, and Foursquare, are under CDLA Permissive 2.0, Apache 2.0, and CC0. It is read on the device and is not included in the package.

- House numbers and streets: the addresses theme of Overture Maps, from national, regional, and local sources with open licenses. Some ask for a credit of their own: see the list for each country on the [Overture attribution page](https://docs.overturemaps.org/attribution/). It is read on the device and is not included in the package.

`frontend/lib/clay/world.js` and `towns.js` are made by `scripts/build-world.mjs`, for the map of the whole world:

- Coasts: [Natural Earth](https://www.naturalearthdata.com/) 1:50m land, in the public domain, through the `world-atlas` package.
- Towns with 5,000 people or more: [GeoNames](https://www.geonames.org/), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), through the `all-the-cities` package. Only names, regions, and rounded positions are kept. Keep the GeoNames credit with the map.

`frontend/lib/clay/surveys.js` is made by `scripts/build-scans.mjs`, for the reader of laser scans:

- Outlines of the surveys of the US Geological Survey's [3D Elevation Program](https://www.usgs.gov/3d-elevation-program), from the list that [Hobu](https://github.com/hobuinc/usgs-lidar) keeps for the public store. The surveys are in the public domain.
- Outlines of the surveys in NOAA's [Digital Coast](https://coast.noaa.gov/digitalcoast/), from the catalog of its public store.

Only names, years and rough outlines are kept. The points of a survey are read on the device when a place asks for a scan, and are not included in the package. Keep the credit that `current.credit` gives with a measured place.

`frontend/places/` holds small versions of the nine pictures, for the demo's buttons.

No photo, image generator, or 3D generation service is used. The Space Needle's legs, saucer, and spire, the Pike Place Market sign, and the twelve landmarks in `frontend/lib/clay/maker/monuments.js` are shaped by hand in code. Heights, spans, and colors of famous bridges and landmarks are facts from public pages, such as those of their owners and Wikipedia. Windows, doors, people, cars, and some colors are illustrative, and proportions are exaggerated. Place names and signs belong to their owners, who do not endorse this project. Keep the map credit with these places and pictures when you show or share them.

## Libraries and fonts

- Three.js, MIT: a peer dependency of the package. `frontend/vendor/three/` holds version 0.160.1 and GLTFLoader for the example pages only. See the included `LICENSE` and `README.md`.
- `frontend/lib/clay/built/`: contains meshoptimizer, polyclip-ts, PMTiles, vector-tile, pbf, and their dependencies, plus letter outlines from Bagel Fat One (SIL Open Font License). `scan.js` in that folder also contains laz-perf (Apache License 2.0), which unpacks the files of a laser survey. `LICENSES.txt` in that folder has every license text.
- `frontend/lib/clay/signs.js`: the icons for kinds of places are from [Lucide](https://lucide.dev), under the ISC License. The license text is in the file.
- `frontend/lib/clay/maker/logos.js`: flat, simplified shapes of 64 company logos, for the signs on clay buildings. Most are traced from [theSVG](https://github.com/glincker/thesvg), [brands-logo](https://www.npmjs.com/package/brands-logo), [@xsolla/xui-logos-brand](https://www.npmjs.com/package/@xsolla/xui-logos-brand), and [custom-brand-icons](https://github.com/elax46/custom-brand-icons), all under the MIT License. The logos of 76, Exxon, Mobil, Esso, bp, Texaco, Phillips 66, Conoco, Circle K, Dunkin', Dairy Queen, and the words "Pizza Hut" are drawn for this project with letters under the SIL Open Font License, so they are close to the originals and not exact. The licenses cover the drawings, not the logos: each logo is a trademark of its owner, who does not endorse this project. A logo stands only on a building where the map lists that company.
- `frontend/fonts/`: DM Sans and Bagel Fat One, used by the demo, under the SIL Open Font License. See `OFL-dm-sans.txt` and `OFL-bagel-fat-one.txt`. The reusable viewer inherits the host app's styling.

The project's original code is MIT licensed; see `LICENSE`. Third-party licenses remain in force. Generated artwork and map sculptures are not represented as verified architectural scans.
