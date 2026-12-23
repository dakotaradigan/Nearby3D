// Reads the open Overture Maps tiles straight from the browser (or Node). No key and no server of our own.
// The only thing that leaves the device is a tile number, which covers about 1.6 km at Seattle's latitude.
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader as Pbf } from 'pbf';

export const Z = 14;
const ZOOM = { buildings: 14, transportation: 14, places: 14, base: 13, addresses: 14, divisions: 12 };
const M = 20037508.342789244;

export const toWorld = (lat, lon) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2];
export const toLatLon = (wx, wy) => [(Math.atan(Math.sinh(Math.PI * (1 - 2 * wy))) * 180) / Math.PI, wx * 360 - 180];

const decode = (data, name) => {
  const l = data && new VectorTile(new Pbf(data)).layers[name],
    features = [];
  for (let i = 0; l && i < l.length; i++) {
    const f = l.feature(i);
    features.push({ type: f.type, props: f.properties, geom: f.loadGeometry().map((ring) => ring.map((p) => [p.x, p.y])) });
  }
  return { extent: l ? l.extent : 4096, features };
};

/**
 * A tile source has one method: layer(theme, x, y, name, z) -> { extent, features: [{ type, props, geom }] }.
 * `z` defaults to the finest zoom of the theme. This one reads Overture's own files. A page that may not call other hosts can bring a source of its own.
 * @param base where the .pmtiles files live: Overture's bucket (see `newest`) or your own copy
 */
export function overture(base) {
  const files = {},
    tiles = new Map(),
    layers = new Map(),
    // keeps the last few, so a long walk over the map does not fill the memory of a phone
    once = (map, key, make) => {
      const made =
        map.get(key) ||
        make().catch((e) => {
          map.delete(key);
          throw e;
        });
      map.delete(key);
      map.set(key, made);
      if (map.size > 32) map.delete(map.keys().next().value);
      return made;
    };
  const file = (theme) => (files[theme] ||= new PMTiles(`${base}/${theme}.pmtiles`));
  const tile = (theme, x, y, z) =>
    once(tiles, `${theme}/${z}/${x}/${y}`, () =>
      file(theme)
        .getZxy(z, x, y)
        .then((r) => r && new Uint8Array(r.data)),
    );
  return {
    layer: (theme, x, y, name, z = ZOOM[theme]) =>
      once(layers, `${theme}/${z}/${x}/${y}/${name}`, () => tile(theme, x, y, z).then((d) => decode(d, name))),
  };
}

const BUCKET = 'https://overturemaps-extras-us-west-2.s3.amazonaws.com';
/** Overture deletes a release after 60 days, so ask for the newest one instead of writing a date into the code. */
export async function newest() {
  const r = await fetch(`${BUCKET}/?list-type=2&prefix=tiles/&delimiter=/`);
  if (!r.ok) throw Error('map list ' + r.status);
  const found = [...(await r.text()).matchAll(/<Prefix>(tiles\/\d{4}-\d\d-\d\d\.\d+)\/<\/Prefix>/g)].map((m) => m[1]).sort();
  if (!found.length) throw Error('no map release');
  return `${BUCKET}/${found.pop()}`;
}

const parse = (v) => {
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};

/** Every feature of some layers near a point, in metres from that point: x east, y north. */
export async function around(source, lat, lon, reach, wanted) {
  const [wx, wy] = toWorld(lat, lon),
    scale = 2 * M * Math.cos((lat * Math.PI) / 180),
    out = {};
  await Promise.all(
    Object.entries(wanted).map(async ([theme, layers]) => {
      const n = 2 ** ZOOM[theme],
        r = reach / scale;
      const xs = [Math.floor((wx - r) * n), Math.floor((wx + r) * n)],
        ys = [Math.floor((wy - r) * n), Math.floor((wy + r) * n)],
        jobs = [];
      for (let x = xs[0]; x <= xs[1]; x++)
        for (let y = ys[0]; y <= ys[1]; y++)
          for (const name of layers) jobs.push(source.layer(theme, x, y, name).then((l) => [x, y, name, l]));
      for (const [x, y, name, l] of await Promise.all(jobs)) {
        const list = (out[name] ||= []),
          k = l && 1 / (l.extent * n);
        for (const f of l ? l.features : []) {
          const geom = f.geom.map((ring) => ring.map((p) => [(x / n + p[0] * k - wx) * scale, (wy - (y / n + p[1] * k)) * scale]));
          if (f.type !== 3 && !geom.some((ring) => ring.some((p) => Math.abs(p[0]) < reach && Math.abs(p[1]) < reach))) continue;
          list.push({ type: f.type, props: f.props, geom, tile: `${x}/${y}` });
        }
      }
    }),
  );
  return out;
}

export const prop = (f, k) => {
  const v = f.props[k];
  return typeof v === 'string' && /^[[{]/.test(v) ? parse(v) : v;
};
