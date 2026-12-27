# Nearby3D

**Real places, shrunk into little clay mementos you can spin.**

Nearby3D puts small 3D places in your app. Drop a landmark into a social post, make nearby places collectible in a game, or build a shelf of travel keepsakes.

<p>
  <img src="docs/images/space-needle.webp" alt="Clay Space Needle on a round green base with small trees and people" width="50%" align="top"
  ><img src="docs/images/golden-gate-bridge.webp" alt="Clay Golden Gate Bridge in red over blue water with small sailing boats" width="50%" align="top"
  ><img src="docs/images/statue-of-liberty.webp" alt="Clay Statue of Liberty in pale green on her stone base, with trees and water around it" width="50%" align="top"
  ><img src="docs/images/pike-place-market.webp" alt="Clay Pike Place Market with a green roof, a red sign, a clock, and striped awnings" width="50%" align="top"
  ><img src="docs/images/smith-tower.webp" alt="Clay Smith Tower with rows of windows and a green pyramid roof" width="50%" align="top"
  ><img src="docs/images/dicks-drive-in.webp" alt="Clay Dick's Drive-In with a large burger on its white and orange roof" width="50%" align="top"
  ><img src="docs/images/helsinki-cathedral.webp" alt="Clay Helsinki Cathedral with pale green domes and white columns" width="33.33%" align="top"
  ><img src="docs/images/annankatu-24.webp" alt="Clay yellow corner apartment block with a green roof, Annankatu 24 in Helsinki" width="33.33%" align="top"
  ><img src="docs/images/helsingin-pystygrilli.webp" alt="Clay yellow snack stand with a hot dog on the roof, Helsingin Pystygrilli in Helsinki" width="33.33%" align="top">
</p>

These nine places are ready-made. You can also [mold any building, in any city](#mold-any-building), and [bridges and landmarks](#bridges-and-landmarks).

<sub>Map data for these pictures © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). The four Seattle places also use City of Seattle data. The bridge and the statue also use [Overture Maps](https://overturemaps.org/).</sub>

## Add a place

```sh
npm install github:dakotaradigan/Nearby3D
```

```html
<div id="place" style="width: 320px"></div>
```

```js
import { createClayPlace } from "nearby3d";
import { spaceNeedle } from "nearby3d/places";

createClayPlace({ container: "#place", place: spaceNeedle });
```

A ball of clay turns into the Space Needle. Drag to spin it. Tap to leave a thumb dent.

There is no API key, no server, and no cost per model. You need a bundler such as Vite. The package installs from GitHub and is not on the npm registry yet. TypeScript types are included, and npm adds Three.js if your app does not have it.

## Mold any building

Pass a position anywhere in the world: Milwaukee, Paris, or your own street. The closest building becomes clay, with its streets, trees, and neighbors. This line makes the Eiffel Tower:

```js
createClayPlace({ container: "#place", latitude: 48.8583, longitude: 2.2945 });
```

<img src="docs/images/eiffel-tower.webp" alt="Clay Eiffel Tower on a round base with trees and street lamps" width="50%">

<sub>Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [Overture Maps](https://overturemaps.org/).</sub>

## Bridges and landmarks

Not everything worth a memento is a building. A position on or close to a bridge gives the bridge, with its towers, arches, or cables, in its real place over the water:

```js
createClayPlace({ container: "#place", latitude: 40.7061, longitude: -73.9969 }); // Brooklyn Bridge
```

Twelve landmarks that are not buildings are shaped by hand: the Statue of Liberty, Christ the Redeemer, the Hollywood Sign, Mount Rushmore, Stonehenge, the Gateway Arch, the Washington Monument, the Great Sphinx, and four big wheels. See the [guide](docs/clay.md#bridges-and-landmarks) for what is real and what is a guess.

## Let people find their building

`createClayMap` is a map of the whole world in clay colors. People zoom from the globe to their street, or search for a school, a shop, or an address, and tap a building:

```js
import { createClayMap } from "nearby3d";

createClayMap({
  container: "#map",
  onState: ({ position, chosen }) => {
    if (chosen) showBuildButton({ ...position, building: chosen.id }); // your button calls clay.show() with this
  },
});
```

Close to the ground, the map shows what is there: coffee shops, cinemas, book stores. `chosen.shops` lists what is inside the building, so people can see that it is the right one. The clay building then carries the names, such as a grocery store and the coffee shop inside it.

See the [guide](docs/clay.md#ask-where-are-you) for all functions.

## How it works

1. **The map gives the shape.** Nearby3D reads [Overture Maps](https://overturemaps.org/), an open map of the world. The map has the outline of the building and the streets around it, and often its height.
2. **The package guesses the rest.** The map rarely knows the windows, doors, and colors. A building that is mapped in detail looks close to real. A building with only an outline looks simpler.
3. **People fix the guess.** On the demo page they pick the closest of eight house fronts, and tap a photo to copy its colors. The photo stays on the device. Your app can pass any [look](docs/clay.md). _Reading the windows and doors from a photo is coming next, and is not in the package yet._

## Use it in your app or game

Add a button with the id `near-me` to mold the building closest to the visitor. The browser asks for permission first.

```js
import { createLocationTracker } from "nearby3d/location";

async function start() {
  const clay = await createClayPlace({ container: "#place", place: spaceNeedle });

  const location = createLocationTracker({
    onLocation: (position) => clay.show(position).catch(console.error),
    onError: console.error,
  });
  document.querySelector("#near-me").onclick = () => location.locate();
}
start();
```

The clay place can also leave the page:

```js
await clay.toImage(); // a picture to share
await clay.toGLB();   // a 3D model for a game engine
clay.dispose();       // when your component unmounts
```

## Try the demo

With Node 18 or newer:

```sh
git clone https://github.com/dakotaradigan/Nearby3D.git
cd Nearby3D
npm run dev
```

Open `http://127.0.0.1:8090`. Tap **Make a place near me**, and find your street on the map.

## Guides

- [Clay places](docs/clay.md): all options, React, color corrections, game models, and limits.
- [Location](docs/location.md): permission, errors, and following a walk.
- [Map shapes and place search](docs/integration.md): simpler tools for GeoJSON shapes, GLB files, and typed search.
- [Security](docs/security.md): limits for models and requests.
- [Development](docs/development.md): build and test the package.

## License

The code is [MIT](LICENSE). Map data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL, so keep the map credit with each place that you show or share. See [credits and licenses](docs/assets.md) for all sources, libraries, and fonts.
