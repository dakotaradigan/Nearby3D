# Clay places

`createClayPlace` puts one real place on a page as a clay model. A ball of clay turns into the place in a few seconds. People can spin it, pinch to zoom, and tap to leave a thumb dent.

```js
import { createClayPlace } from "nearby3d";

const clay = await createClayPlace({
  container: "#place",
  latitude: 47.6205,
  longitude: -122.3493,
});
```

The model fills a container that has a height. In a container without a height it is a square as wide as the container. No CSS file is needed. Three.js 0.160 or newer is a peer dependency: npm adds it, or uses the copy that your app has.

All of the work runs in the browser. There is no API key, no server of your own, and no cost per model.

## Choose what to mold

| Pass | Result |
| --- | --- |
| `latitude`, `longitude` | The closest building, bridge, or landmark on the map, with its streets, trees, and neighbors. |
| `building` as well | One specific building, bridge, or landmark. Get its id from `findBuildings`. |
| `place` | A ready-made place, or `place` data that you saved earlier. It needs no map lookup. |

`nearby3d/places` has nine ready-made places: `spaceNeedle`, `goldenGateBridge`, `statueOfLiberty`, `pikePlaceMarket`, `smithTower`, `dicksDriveIn`, `helsinkiCathedral`, `annankatu24`, and `helsinginPystygrilli`.

A phone's position is often a few buildings wrong. When `sure` is `false`, let the person tap the right one:

```js
import { findBuildings } from "nearby3d";

const position = { latitude, longitude, accuracy };
const { sure, buildings } = await findBuildings({ ...position, limit: 3 });
// buildings: [{ id, name, distance, height, area, outline }], best guess first
await clay.show({ ...position, building: buildings[0].id });
```

Few buildings have a name on the map. With `addresses: true` each building also has `address`, its house number and street, or `null`. The open address list covers many countries, with gaps. The shops inside also help people to see which building is right. See [below](#shops-in-a-building).

Ask for the location only after the person taps a button. [`createLocationTracker`](location.md) does this for you.

## Bridges and landmarks

`createClayPlace`, `findBuildings`, and `createClayMap` also find big things that are not buildings. In a list of buildings they have a `sight`: `"bridge"`, or the kind of a landmark, such as `"wheel"`.

**Bridges** come from the map, anywhere in the world. A bridge needs a name on the map, and most bridges under 45 meters are left out. The map gives its place, its length, its bends, the water below, and often its kind: suspension, cable-stayed, arch, truss, or beam. For 23 famous bridges, numbers that the map lacks, such as the height of the towers or the main span, and the color are from published facts. For all others the package guesses what the map lacks from the length and the kind, and `current.facts` says so. A bridge is much longer than it is high, so the clay makes it shorter and higher than it is.

**Landmarks** are twelve famous things that a map draws badly or not at all: the Statue of Liberty, Christ the Redeemer, the Hollywood Sign, Mount Rushmore, Stonehenge, the Gateway Arch, the Washington Monument, the Great Sphinx of Giza, the London Eye, the High Roller, the Singapore Flyer, and the Seattle Great Wheel. They are shaped by hand. The ground, the water, and the streets around them are from the map.

`look` does not change a bridge or a landmark. `name`, `paper`, and `base` work as for a building.

`LANDMARKS` is a list of famous places that come out well, buildings too. The map shows them as stars. `findLandmarks` searches this list by name, and sends nothing to a server:

```js
import { findLandmarks } from "nearby3d";

const [bridge] = findLandmarks("golden g"); // { name: "Golden Gate Bridge", area: "San Francisco", latitude, longitude, … }
await clay.show(bridge);                    // or `map.stand(bridge)`
```

## Ask "Where are you?"

`createClayMap` puts a map of the whole world on the page, in the same clay colors. People zoom from the globe down to one street and tap a building. It works everywhere, needs no key, and also helps people who do not share their location.

```js
import { createClayMap, findPlaces, findTowns } from "nearby3d";

const map = await createClayMap({
  container: "#map",
  onState({ status, message, position, buildings, chosen, shop }) {
    line.textContent = message;
    makeButton.disabled = status !== "found";
    makeButton.onclick = () => clay.show({ ...position, building: chosen.id, name: shop?.name });
  },
});

map.stand({ latitude, longitude, accuracy });            // from the browser's location
const [town] = await findTowns("Milwaukee");              // or from a town that a person types
map.go({ ...town, across: 1600 });
const [place] = await findPlaces("Garfield High School, Seattle"); // or from a school, a shop, or an address
map.stand(place);
```

| Function | Use it to |
| --- | --- |
| `stand(position)` | Fly to the person, and show the closest buildings, bridges, and landmarks, up to three. A tap on the map does the same. With a `name`, the building with this name comes first. |
| `choose(id, shopId)`, `clear()` | Pick one of these buildings, with or without a shop inside it, or take them away. |
| `go({ latitude, longitude, across })`, `goHome()` | Fly to a place, or out to the whole world. `across` is in meters. |
| `view` | Read the middle of the map, and how many meters it shows: `{ latitude, longitude, across }`. |
| `zoom(2)`, `setMargin(margin)`, `dispose()` | Zoom in, keep room for your own buttons, and remove the map. |

The options are `container`, `latitude`, `longitude`, `across`, `margin`, `label`, `credit`, `tiles`, `onState`, and `signal`. `status` is `looking`, `found`, `empty`, or `error`. Arrow keys, plus, minus, and Enter also work on the map.

A star is a famous landmark. A tap on it flies there and picks it.

Close to the ground, the map shows shops and other places as small signs: a cup, a film clapper, a book. A tap on a sign picks its building, and `shop` in the state is then `{ id, name, kind, sign }`.

`findTowns(text, { limit })` knows about 46,500 towns with 5,000 people or more. The list is part of the package, so the text goes to no server.

`findPlaces(text, { latitude, longitude, limit, url, typing, mapbox, signal })` finds schools, shops, addresses, streets, and towns. Each result is `{ name, kind, area, latitude, longitude }`. It sends the text to [Photon](https://photon.komoot.io), a free search service without a key that uses OpenStreetMap. A `latitude` and `longitude` put places near there first, and go along rounded to about 1 km. Photon asks for a [reasonable number of requests](https://github.com/komoot/photon#demo-server) and promises no uptime. So tell people where their words go, and pass the `url` of your own Photon server for a busy app. When the service knows the street but not the house number, the number comes from the open address list of the map.

For suggestions while a person types, pass `typing: true`, and stop the call before it on each key. Then "400 Broad" is enough for "400 Broad Street, Seattle, WA". An address within 2 km of `latitude` and `longitude` comes from the open address list at once, even from the house number alone, and the text goes to no search service. The list covers most of the USA and many other countries, but not all of them. Other text goes to a search service after a pause of a quarter of a second, when it says enough: three letters of a name, or a house number and the start of a street.

```js
let looking;
input.oninput = async () => {
  looking?.abort();
  looking = new AbortController();
  const { signal } = looking;
  const places = await findPlaces(input.value, { ...middleOfTheMap, typing: true, signal }).catch(() => []);
  if (!signal.aborted) showSuggestions(places);
};
```

Photon is free, but it misses many house numbers. For addresses as on a checkout page, pass a [Mapbox](https://docs.mapbox.com/api/search/geocoding/) token as `mapbox`. Text that starts with a number then goes to Mapbox, and Mapbox guesses the person's area from the network when you pass no position. Photon still finds names, and it takes over when Mapbox has no answer. Everyone can read a token on a web page. So make a public token of its own, and tie it to the address of your site. Mapbox allows its addresses on another map, but not its shops and points of interest, and its results must not be stored. See its [product terms](https://www.mapbox.com/legal/product-terms) and [prices](https://www.mapbox.com/pricing).

## Shops in a building

The clay place, the map, and `findBuildings` can tell what is inside a building:

```js
import { SIGNS } from "nearby3d";

clay.current.shops;
// [{ name: "Oriental Theatre", kind: "Movie theater", sign: "movies" }, …], the best known first

const { buildings } = await findBuildings({ ...position, shops: true });
buildings[0].shops; // the same, with an id and a position

const [color, path] = SIGNS[clay.current.shops[0].sign]; // an SVG path on a 24 by 24 grid
```

On `createClayMap`, `chosen.shops` follows a moment after the first `found`, in a second call of `onState`. It is `undefined` until then, `[]` when the map knows none, and `null` when the list did not load.

The list has places that people walk into, such as shops, restaurants, cinemas, hotels, and museums. It leaves out offices, home businesses, places that the map marks as closed, and places that the map is not sure about. A shop can still be out of date, or in the building next door. In a city center the list of one map tile is up to 8 MB, so ask for shops only when you show them.

### The names on the building

A shop gets its name in clay letters, and a well-known company gets its logo in clay: a large sign for the shop that fills the building, and small ones for up to two shops inside it. A building with many shops gets up to three small signs for the best-known ones, close to where the map puts them. A supermarket or a mall with its own name keeps that name as the large sign. No tree stands in front of a sign.

When a person picks one shop of many, give its name to `show` or `createClayPlace`. That shop then gets the large sign, however small it is:

```js
await clay.show({ latitude, longitude, building: chosen.id, name: shop.name }); // `chosen` and `shop` from the map's state
```

The package knows the logos of 64 companies that are common on the map, such as 76, Shell, Starbucks, McDonald's, Target, Walmart, and Chase. They stand only where the map lists that company. All other names use the package's own letters and colors. Homes never get a sign, and a building where people may live gets one only when the map is sure about the shop. A name in two scripts keeps its Latin part, and a name that the clay letters cannot write gets no sign. A sign can be wrong when the map is out of date, so let people correct it:

```js
await clay.show({ place: clay.current.place, look: { sign: { text: "Joe's Bakery", color: "#c96fa0" } } });
await clay.show({ place: clay.current.place, look: { sign: false } }); // no signs
await clay.show({ place: clay.current.place, look: { sign: { logo: false } } }); // letters in place of logos
```

A logo is a trademark of its owner, and this package gives you no right to it. It is there to show which business is at that place. Use `logo: false` when your app needs to do without, for example in an advertisement or on a product that you sell.

## Options

| Option | Default | Use it to |
| --- | --- | --- |
| `name` | Name on the map, or the address | Set the words on the base. If it is the name of a shop in the building, that shop also gets the [large sign](#the-names-on-the-building). The base of a home shows only its number. `""` gives a plain base. The clay letters cover Latin scripts; other letters stay blank. |
| `paper`, `base` | Picked to suit the building | Set the background and base colors, as `#rrggbb`. |
| `look` | From the map | Correct the building. See [below](#correct-the-look). |
| `animate` | `true` | `false` shows the place at once. People who ask their device for less motion always get this. |
| `zoom` | `false` | `true` gives the clay every gesture, for a full-screen view. By default the page still scrolls over it, and people zoom with a pinch or Ctrl and the wheel. |
| `label` | "A clay model of …" | Set the text for screen readers. |
| `margin` | None | Keep room for words and buttons that lie over the clay: `{ top, right, bottom, left }` in pixels. Change it later with `clay.setMargin()`. |
| `credit` | `true` | `false` hides the map credit. Then show `clay.current.credit` near the model yourself. |
| `accuracy`, `heading` | 10 m, none | Improve the choice of building. `heading` is a compass direction in degrees. |
| `tiles` | Overture Maps | Read the map from your own copy. See [below](#map-data). |
| `scan` | `false` | Experimental. `true` reads the real shape of a building in the USA from a public laser survey. See [below](#real-shapes-from-laser-scans). |
| `onState` | | Receive `{ status, message, error }`. `status` is `molding`, `sculpting`, `ready`, or `error`. With `scan` there are [three more](#real-shapes-from-laser-scans). |
| `signal` | | Abort to remove the clay place. |

## The clay on the page

```js
await clay.show({ place: smithTower });   // turn back into a ball, then into another place
clay.turn(Math.PI / 2);                   // radians
clay.current.facts;                       // { fromMap, guessed, byHand }, in plain sentences
const png = await clay.toImage({ width: 1200, height: 1200 });
const glb = await clay.toGLB();
clay.dispose();                           // when your component unmounts
```

`VERSION` is the version of the package. Show it somewhere on your page. A browser can bring an old page back from its cache, and then a picture of the page tells you which code ran.

If `show()` fails, the last place stays. If a newer `show()` starts first, the older one rejects with an `AbortError`.

Make one clay view for each container, and use `show()` for the next place. The promise of `createClayPlace` waits for the first place. If a person can pick another place before that, pass a `signal` and abort the first call. Two views in one container lie below each other, and people see only the first.

A browser can take the 3D graphics away from a page, most of all on a phone while another app is in front. The view then goes on with a new canvas and sculpts the same place again. If that does not work, `onState` gets the error `webgl`, and the old clay disappears.

Keep `clay.current.place` to mold the same place again later. It is plain JSON of about 2 to 50 KB and needs no new map lookup.

In React, mount it in an effect:

```jsx
useEffect(() => {
  const removal = new AbortController();
  createClayPlace({ container: ref.current, place, signal: removal.signal })
    .catch((error) => { if (error.name !== "AbortError") setProblem(error.message); });
  return () => removal.abort();
}, [place]);
```

## Use the model in a game

`moldClay` takes the same place options and shows nothing. It also runs in Node 18 or newer.

```js
import { moldClay } from "nearby3d";
import { smithTower } from "nearby3d/places";

const { toGLB, credit } = await moldClay({ place: smithTower });
const bytes = await toGLB();
```

The GLB is one mesh, about 2 to 3 units wide, that stands on the ground at `y = 0`. It keeps the clay shapes, the colors, and the soft light. It does **not** keep the fingerprints, the shallow focus, or the sculpting: `createClayPlace` draws those itself. A file is about 5 to 15 MB with 200,000 to 500,000 triangles, so simplify and compress it for a scene with many places. The older `createNearby3D` viewer refuses files of this size.

## Correct the look

The map knows the outline, and often the height. It rarely knows the colors or the windows, so the maker guesses. Pass what you know:

```js
createClayPlace({
  container: "#place", latitude, longitude,
  look: {
    floors: 3,
    wall: { color: "#a8402f", material: "brick" },
    roof: { form: "flat", color: "#5b5550" },
    door: { color: "#2d5f8a" },
  },
});
```

To let a person correct the building on the page, show the same place again. Only the building changes:

```js
await clay.show({ place: clay.current.place, look: { wall: { color: "#a8402f" } } });
```

`clay.current.look` is the look that was molded. Colors alone never change a shape that the map draws in detail. Large and tall buildings that are drawn in detail always keep that shape. `clay.current.mapped` tells you when the shape comes from the map, so you can offer colors only.

`type` is `house`, `apartments`, `shop`, `office`, `public`, `church`, `industrial`, or `other`. It changes the guesses for all that you leave out: a `public` building gets large windows and a double door. A school on the map is `public`, and a detached building of the size of a home is a `house`.

`front` lists the openings of the front, one line per floor, the lowest first: `["G d 1w", "3w"]` is a double garage, the front door, and a window, below three windows. The letters are `w` window, `s` small window, `ww` two together, `a` arched window, `W` large window, `d` door, `D` double door, `g` garage for one car, `G` garage for two, and `-` bare wall. `door.garage` is the color of the garage door, and `door.panes` gives it a row of small windows.

Homes often have more than a flat wall at the street:

```js
await clay.show({
  place: clay.current.place,
  look: {
    front: ["G", "s - - s"],
    wall: { color: "#43578c", base: { floors: 1.45, color: "#b8aea2" } }, // two colors
    skirt: { floor: 1 }, // a narrow roof above the garage
    piers: { color: "#a39c93", floors: 1 }, // stone beside the garage
    bays: [{ form: "box", at: 0.5, width: 0.36, from: 2, windows: "W" }], // a window that stands out
    door: { panes: true },
  },
});
```

`roof.form` is `flat`, `gable`, `hip`, `pyramid`, `gambrel`, `mansard`, `shed`, `butterfly`, or `dome`. Unknown values are ignored. `look` is for buildings from the map. More than colors replaces the hand-made shapes of a ready-made place.

## What is real and what is guessed

Outlines, streets, water, and most trees come from the map. Heights do too, where the map has them. With a [laser scan](#real-shapes-from-laser-scans), the shape, the heights and the trees are measured, and `facts.measured` lists them. Windows, doors, garages, people, cars, and most colors are guesses, and proportions are rounded off. `current.facts` lists this for each place. Buildings that the map draws in detail look close to real. A building with only an outline gets a plausible front, which can be wrong. The names on the signs come from the map; how the signs look is a guess. When a name gets no sign, `facts.fromMap` says so: "A name that got no sign: …" when no wall is free or the clay letters lack the script, and "No name sign. …" when the map does not say clearly whose building it is.

### Shapes that are not a box with a roof

Most buildings are walls, windows and a roof. Some are not, and the maker shapes these from what the map draws:

- **Shells and sails.** Curved roofs that the map draws piece by piece without a height, like the sails of an opera house. Pieces that meet along a ridge become one pointed shell. A shell leans toward the shell that the map puts below it, and its open end is closed with glass. The base under the shells stays plain: no house windows, no awnings, no name signs. `facts.guessed` then says "How high the curved roofs are. The map has their outlines, but no heights".
- **Buildings mapped in parts.** When the outline has no height of its own and parts with heights cover most of it, the parts are the building. The outline is only the floor that they stand on. Domes, minarets and tiers then show as the map has them.
- **Stadiums.** A stadium that the map draws as one outline, with no roof shape, is an open bowl: a rim, tiers of seats, and a field. `facts.guessed` says "The seats and the field. The map has only the outline of the stadium". A stadium that the map draws in parts keeps those parts.
- **What stands on the ground of a stadium.** The map often draws each stand as a building of its own inside the stadium outline, and the roof over the seats as another. These belong to the stadium. A position on the field, or in a stand, finds the stadium, and `findBuildings` does not list its stands. Stands with a mapped slope become rows of seats around the field, and `facts.fromMap` says "11 stands of seats, each with its slope". A roof over the seats has air under it. A roof that stands at one side goes to the back, so that you look into the bowl.
- **Buildings that are all roof.** A roof as high as its building, like a glass pyramid, starts at the ground and keeps its full height. A glass roof is pale blue.
- **Monuments.** A building with two or more monument or historic site entries in the map's list of places, and no fewer than its shops, gets arched openings and no awnings.

A look card does not replace these shapes. What the map does not draw, the maker cannot shape: a free-form building that the map gives as a single outline with no parts still becomes a block with windows. In the USA, a laser scan can give such a building its shape.

## Real shapes from laser scans

**Experimental, and only for the USA.** For most buildings the map has an outline and no more, so a school or a house becomes a block with a guessed roof. The USA has measured nearly all of its land with lasers from airplanes, and gives the points away. With `scan`, a clay place reads the points of its building and molds what they show: the real roofs, wings and heights.

```js
const clay = await createClayPlace({ container: "#clay", latitude: 47.6205, longitude: -122.3493, scan: true });
```

A place is molded one time. With `scan` it waits for its scan first: a worker reads the points while the ball of clay lies on the table, and then the building is molded with its real shape. On a good connection that is 1 to 6 seconds more. Clay that shows the shape from the map and is then worked again looks like a fault, so a place never does that. It does not wait for ever either: after 20 seconds it takes the shape from the map. The reader then goes on and keeps what it finds, and the next `show` of that place has the real shape at once.

`onState` gets three more values for `status`:

| `status` | Meaning |
| --- | --- |
| `measuring` | A scan is being read, and the clay waits for it. `bytes` counts the download so far. `molding` comes again when the reader has ended. |
| `measured` | The clay has the measured shape: `current.facts.measured` lists what the laser gave, and `credit` names the owner of the survey. |
| `not-measured` | The clay has the shape from the map. `reason` says why, and `message` says it for a person. |

`reason` is `no-survey` (none is flown there), `no-points` (the surveys are too thin there), `differs` (the scan speaks against the map), `detailed` (the map draws the building in three or more parts), `stadium`, `large` (too many points for a phone), `saver` (the browser asks pages to save data), `unbuilt` (the maker could not build the scan), `tower` (see below), `slow` (the scan took longer than the place waits), or `store`, `no-worker` and `blocked` when the scan did not load. After `slow`, a second `not-measured` tells how the reader ended: with `late` when the scan is there and kept, and the clay on the table stays as it is. With `measured` and `not-measured`, `detail` names the surveys that were asked, for a bug report.

`current.place.scan` holds the measured shape. An app that keeps `current.place` molds the same shape again with no download, and without `scan`. To keep shapes on the device, pass a store in place of `true`: any object with `get(id)` and `set(id, value)`, such as a `Map` or a wrapper around IndexedDB. A building that was measured before then gets its real shape at once. The object can also have `patience`, the time in milliseconds that a place waits for its scan (20000 when you leave it out), and `read(place, { signal, onProgress })`, your own reader in place of the public stores. It resolves to `{ scan }`, with a shape that an earlier `current.place.scan` held, or to `{ scan: null, why }`.

What to know before you turn it on:

- **Where.** The points come from two public stores: the 3D Elevation Program of the US Geological Survey, and NOAA's Digital Coast. In a test with 48 towns across the USA, 46 had a scan with enough points. For a place outside the USA nothing is loaded.
- **How much.** A building took 1.4 to 10 MB in tests with twelve buildings, 4 MB in the middle, and never more than about 15 MB. The list of surveys (170 KB, gzipped) and the reader (150 KB) load once, while the map of the first place is read, so that the place waits less for its scan. A fast connection reads a building in 1 to 3 seconds.
- **How old.** A scan shows the building as it was on the day of the flight. `facts.measured` gives the year. The reader checks each scan against the map: when less than half of the outline has something on it, or its height is far from the height on the map, the place keeps the shape from the map.
- **Which buildings.** A scan is for a building of which the map has an outline and no more, which is nearly every school, store and house. There the maker can only guess the shape. Where the map tells the shape, the map stays: a building that the map draws in three or more parts keeps those, with their colors and roofs, and a stadium keeps its bowl of seats. In tests with 30 public buildings, the scan made most of these worse: the domes of a museum came out as tile roofs, and a stadium as loose slabs. Nothing is downloaded for them.
- **What a laser does not see.** Windows and doors stay a guess. A laser passes through walls of glass. Trees over a low roof can hide it.
- **Towers.** A tower keeps the shape from the map: a laser sees its roof and not its walls, and a measured building has windows at the size of life, which are dots on a tower. A tower is at least 50 m high, and at least twice as high as its ground is wide. A station with a clock tower or a church with a steeple is measured. Where the map tells the height, nothing is downloaded for a tower.
- **How exact.** The maker tidies what the laser gives, because clay that shows every doubt of a scan looks unfinished. Walls and the edges of roofs become straight lines, an eave is level, and a roof becomes flat faces where the points show them. Where they do not, on a house with many bays or under trees, the piece gets a plain roof that climbs from its main walls, at the measured height and pitch. So the wings, the heights and the kind of roof are real, and a small bay or dormer can be missing.
- **Privacy.** The reader asks the store for the files around the building, and one file can cover as little as 50 m. So the storage host, Amazon S3, sees the IP address and can tell which building it is, or one right next to it. That is much finer than the map tiles, which cover 1 to 5 km. Tell the people who use your app, pass a `read` that asks your own server, or leave `scan` off.
- **Credit.** `current.credit` gets "USGS 3D Elevation Program" or "NOAA Digital Coast". Show it with the model, as you do with the map credit.
- **Look.** `look` changes only the colors of a measured building, as for a building that the map draws in detail.
- **Not yet.** `moldClay` does not read scans, and neither does Node.

## Map data

Places come from [Overture Maps](https://overturemaps.org/), which includes OpenStreetMap. The browser downloads map tiles that each cover 1 to 5 km directly from Overture's public storage. The exact position stays on the device, but the storage host sees the IP address and which tiles were read.

**Keep the credit.** The data is under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). Shops come from other sources with [their own licenses](https://docs.overturemaps.org/attribution/). `createClayPlace` shows "© OpenStreetMap contributors, Overture Maps" in a corner. Pictures from `toImage()` do not contain the credit, so put it next to them. The GLB stores it. `createClayMap` also credits [GeoNames](https://www.geonames.org/) for the towns.

Overture's storage is free and has no uptime promise. For a busy app, copy `buildings.pmtiles`, `transportation.pmtiles`, `base.pmtiles`, `places.pmtiles`, and `addresses.pmtiles` from one [release](https://docs.overturemaps.org/) to storage of your own that allows range requests and CORS. Then pass `tiles: "https://your.example/folder"`.

## Security policy

A page with a strict Content Security Policy needs these sources:

```
script-src 'self' 'wasm-unsafe-eval';
worker-src blob:;
connect-src 'self' https://overturemaps-extras-us-west-2.s3.amazonaws.com https://photon.komoot.io https://api.mapbox.com;
```

Without `worker-src blob:` the maker runs on the page itself, and the page stops for a few seconds. Without `'wasm-unsafe-eval'` it cannot run. The last line is only for the live map, its second address only for `findPlaces`, and its third only for `findPlaces` with a `mapbox` token.

With `scan`, add the two stores of laser surveys to `connect-src`: `https://usgs-lidar-public.s3.us-west-2.amazonaws.com` and `https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com`. The reader of scans needs `worker-src blob:`. Without it, a place keeps the shape from the map.

## Errors

Errors have a `code` and a `message` that you can show to people.

| `code` | Meaning |
| --- | --- |
| `position` | The latitude or longitude is not valid. |
| `no-building` | The map shows no building within 120 m, or the `building` id is not near. |
| `map` | The map did not answer. |
| `place` | The `place` data has no building outline. |
| `webgl` | The browser did not start 3D graphics, or stopped them. |
| `blocked` | The page's security policy blocks WebAssembly. |
| `maker` | The background worker stopped. |
| `search` | The search service of `findPlaces` did not answer. |

## Size and speed

An app loads about 200 KB (gzipped) for the maker and 140 KB for Three.js, only when it makes the first place. The map adds about 220 KB (gzipped) for the coasts and the towns, only when it opens. A search for a small town adds about 430 KB once. In tests on a cloud computer without a graphics card, a place takes shape 0.3 to 0.9 seconds after its map data is there, and its soft light follows 0.2 to 0.4 seconds later. The show that sculpts it takes about 2 seconds. Phones are not measured yet.

The maker uses up to three processor cores: one worker molds, and it hires two helpers from its own code. Where a browser refuses that, one worker does all of it and gives the same clay. The soft light needs a browser from 2023 or later (WebAssembly with SIMD). An older one shows the clay in an even light.

### No wait after a tap

Most of the wait is for the map data, so start before the person decides:

```js
import { createClayMap, prepareClay, prepareClayMap } from "nearby3d";

prepareClayMap(); // when the page has nothing else to do
const map = await createClayMap({
  container: "#map",
  onState({ position, chosen }) {
    if (chosen) prepareClay({ ...position, building: chosen.id });
  },
});
```

`show`, `createClayPlace` or `moldClay` with **the same options** then has the clay at once. Only the last place is kept, and it is given out one time. `prepareClay` downloads what the place would download, 1 to 3 MB in a city, also when the person then picks another building. So leave it out when `navigator.connection?.saveData` is true.
