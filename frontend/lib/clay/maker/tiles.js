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

// A tile of a city center lists 30,000 places in 40 MB, mostly addresses and sources. Read only what the maker needs, and skip over the rest.
const NEEDED = new Set(['id', '@name', 'basic_category', 'taxonomy', 'confidence', 'operating_status', 'brand']);
const number = { 2: 'readFloat', 3: 'readDouble', 4: 'readVarint', 5: 'readVarint', 6: 'readSVarint', 7: 'readBoolean' };
export function decodePlaces(data) {
  const pbf = new Pbf(data || new Uint8Array()),
    keys = [],
    values = [],
    at = [],
    features = [];
  let extent = 4096;
  const value = (i) => {
    pbf.pos = values[i];
    return pbf.readMessage((tag, out) => (out.v = tag === 1 ? pbf.readString() : pbf[number[tag]]()), {}).v;
  };
  pbf.readFields((tag) => {
    if (tag !== 3) return;
    pbf.readMessage((part) => {
      if (part === 2) at.push(pbf.pos);
      else if (part === 3) keys.push(pbf.readString());
      else if (part === 4) values.push(pbf.pos);
      else if (part === 5) extent = pbf.readVarint();
    });
  });
  for (const pos of at) {
    const tags = [],
      props = {};
    let geom;
    pbf.pos = pos;
    pbf.readMessage((tag) => {
      if (tag === 2) pbf.readPackedVarint(tags);
      else if (tag === 4) {
        const end = pbf.readVarint() + pbf.pos;
        pbf.readVarint(); // "move to", once
        geom = [[[pbf.readSVarint(), pbf.readSVarint()]]];
        pbf.pos = end;
      }
    });
    for (let i = 0; i < tags.length; i += 2) if (NEEDED.has(keys[tags[i]])) props[keys[tags[i]]] = value(tags[i + 1]);
    if (geom) features.push({ type: 1, props, geom });
  }
  return { extent, features };
}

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
  const read = async (theme, x, y, z) => {
    const r = await file(theme).getZxy(z, x, y);
    return r && new Uint8Array(r.data);
  };
  const tile = (theme, x, y, z) => once(tiles, `${theme}/${z}/${x}/${y}`, () => read(theme, x, y, z));
  return {
    ready: () => Promise.all(Object.keys(ZOOM).map((theme) => file(theme).getHeader())).then(() => true),
    layer: (theme, x, y, name, z = ZOOM[theme]) =>
      once(layers, `${theme}/${z}/${x}/${y}/${name}`, () =>
        theme === 'places' ? read(theme, x, y, z).then(decodePlaces) : tile(theme, x, y, z).then((d) => decode(d, name)),
      ),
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
          // a shape that runs over the edge of its tile goes on in the next one: `cut` is how far away that edge is
          const over = [0, 1].map((i) => [f.geom.some((r) => r.some((p) => p[i] <= 0)), f.geom.some((r) => r.some((p) => p[i] >= l.extent))]),
            edges = [
              over[0][0] && Math.abs(x / n - wx),
              over[0][1] && Math.abs((x + 1) / n - wx),
              over[1][0] && Math.abs(y / n - wy),
              over[1][1] && Math.abs((y + 1) / n - wy),
            ].filter((d) => d !== false);
          list.push({ type: f.type, props: f.props, geom, tile: `${x}/${y}`, ...(edges.length && { cut: Math.max(...edges) * scale }) });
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
