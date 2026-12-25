// A point on Earth -> the closest building -> everything the clay maker needs to know about its surroundings.
import { union } from 'polyclip-ts';
import { around, prop, toLatLon, toWorld } from './tiles.js';

const hyp = Math.hypot;
export const ringArea = (r) =>
  r.reduce((s, p, i) => {
    const q = r[(i + 1) % r.length];
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0) / 2;
const inRing = (r, x, y) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
};
export const inPoly = (rings, x, y) => rings.reduce((c, r) => c !== inRing(r, x, y), false);
const segDist = (x, y, a, b) => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return hyp(x - a[0] - t * dx, y - a[1] - t * dy);
};
export const edgeDist = (rings, x, y) => Math.min(...rings.flatMap((r) => r.map((a, i) => segDist(x, y, a, r[(i + 1) % r.length]))));

// vector tiles store all rings of a feature in one list: outer rings first, each followed by its holes
function polygons(geom) {
  const rings = geom
    .map((r) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r))
    .filter((r) => r.length > 2 && Math.abs(ringArea(r)) > 0.3);
  if (!rings.length) return [];
  const sign = Math.sign(ringArea(rings[0])),
    out = [];
  for (const r of rings)
    if (Math.sign(ringArea(r)) === sign) out.push([r]);
    else out[out.length - 1]?.push(r);
  return out;
}
// a building cut by a tile edge arrives in pieces: put it back together
function whole(features) {
  const by = new Map();
  for (const f of features) {
    if (f.type !== 3 || f.props.is_underground === true) continue;
    const k = f.props.id;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(f);
  }
  return [...by.values()]
    .map((fs) => {
      let polys = fs.flatMap((f) => polygons(f.geom));
      if (fs.length > 1 && polys.length > 1) {
        try {
          polys = union(...polys.map((p) => [p.map((r) => [...r, r[0]])])).map((p) => p.map((r) => r.slice(0, -1)));
        } catch {
          /* keep the pieces */
        }
      }
      return { id: fs[0].props.id, props: fs[0].props, polys };
    })
    .filter((b) => b.polys.length);
}
const tidy = (r, tol = 0.35) => {
  // drop points that sit on a straight line: tile coordinates are rounded to about 0.4 m
  let o = r.slice();
  for (let again = true; again && o.length > 4;) {
    again = false;
    for (let i = 0; i < o.length && o.length > 4; i++) {
      const a = o[(i + o.length - 1) % o.length],
        b = o[(i + 1) % o.length];
      if (segDist(o[i][0], o[i][1], a, b) < tol) {
        o.splice(i, 1);
        again = true;
      }
    }
  }
  return o;
};

/**
 * The buildings closest to a position, nearest first.
 * `sure` is false when the phone's position is too rough to tell the first two apart: then ask the person to tap one.
 */
export async function closest(source, lat, lon, { accuracy = 10, reach = 120, heading = null } = {}) {
  const l = await around(source, lat, lon, reach, { buildings: ['building'] });
  const list = whole(l.building || [])
    .map((b) => {
      const inside = b.polys.some((p) => inPoly(p, 0, 0)),
        d = inside ? 0 : Math.min(...b.polys.map((p) => edgeDist(p, 0, 0)));
      const c = middle(b.polys),
        size = b.polys.reduce((s, p) => s + Math.abs(ringArea(p[0])), 0);
      // people rarely mean a shed or a garage. A phone that points at a building is a strong hint
      let off = 0;
      if (heading != null) {
        off = Math.abs((((Math.atan2(c[0], c[1]) * 180) / Math.PI - heading + 540) % 360) - 180);
      }
      return {
        id: b.id,
        name: b.props['@name'] || null,
        distance: d,
        size,
        score: d + (inside ? 0 : size < 25 ? 15 : size < 65 ? 6 : 0) + (heading != null && !inside ? off * 0.25 : 0),
        polys: b.polys,
        props: b.props,
      };
    })
    .sort((a, b) => a.score - b.score);
  return { list, sure: list.length > 0 && (list.length < 2 || list[1].score - list[0].score > accuracy * 0.6) };
}
function middle(polys) {
  let x = 0,
    y = 0,
    a = 0;
  for (const p of polys) {
    const r = p[0];
    r.forEach((q, i) => {
      const s = r[(i + 1) % r.length],
        c = q[0] * s[1] - s[0] * q[1];
      x += (q[0] + s[0]) * c;
      y += (q[1] + s[1]) * c;
      a += c;
    });
  }
  return [x / (3 * a), y / (3 * a)];
}

const CLASS = {
  house: 'house',
  detached: 'house',
  semidetached_house: 'house',
  bungalow: 'house',
  cabin: 'house',
  residential: 'residential',
  apartments: 'apartments',
  terrace: 'house',
  hotel: 'hotel',
  dormitory: 'dormitory',
  church: 'church',
  cathedral: 'cathedral',
  chapel: 'chapel',
  kiosk: 'kiosk',
  retail: 'retail',
  commercial: 'commercial',
  office: 'office',
  supermarket: 'supermarket',
  school: 'school',
  university: 'university',
  garage: 'garage',
  garages: 'garage',
  shed: 'shed',
  industrial: 'industrial',
  warehouse: 'warehouse',
};
const SHAPE = { half_hipped: 'half-hipped', saltbox: 'gabled', sawtooth: 'flat', spherical: 'dome' };
const hex = (c) => (typeof c === 'string' ? (/^#[0-9a-f]{3}$/i.test(c) ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c) : undefined);
export function mapTags(p) {
  const t = {
    building:
      CLASS[p.class] ||
      {
        residential: 'residential',
        religious: 'church',
        commercial: 'commercial',
        education: 'school',
        civic: 'public',
        entertainment: 'public',
        industrial: 'industrial',
        transportation: 'train_station',
        medical: 'public',
      }[p.subtype] ||
      'yes',
  };
  const set = (k, v) => {
    if (v !== undefined && v !== null && v !== '') t[k] = String(v);
  };
  set('name', p['@name']);
  set('height', p.height);
  set('min_height', p.min_height);
  set('building:levels', p.num_floors);
  set('building:min_level', p.min_floor);
  set('roof:shape', p.roof_shape && (SHAPE[p.roof_shape] || p.roof_shape));
  set('roof:height', p.roof_height);
  set('roof:direction', p.roof_direction);
  set('building:colour', hex(p.facade_color));
  set('roof:colour', hex(p.roof_color));
  set('building:material', p.facade_material);
  set('roof:material', p.roof_material);
  return t;
}
const WIDTH = {
  motorway: 12,
  trunk: 12,
  primary: 11,
  secondary: 10,
  tertiary: 8,
  residential: 7,
  unclassified: 7,
  living_street: 6,
  pedestrian: 6,
  service: 4,
  footway: 2.4,
  path: 2,
  cycleway: 2.6,
  steps: 3,
  track: 3,
};
const GREEN =
  /^(park|garden|pitch|playground|grass|forest|meadow|cemetery|village_green|recreation_ground|flowerbed|wood|scrub|grassland|heath|dog_park|golf_course|nature_reserve)$/;

function clipDisc(ring, rad, n = 48) {
  let o = ring;
  for (let k = 0; k < n && o.length; k++) {
    const a = (k / n) * 2 * Math.PI,
      cx = Math.cos(a),
      cy = Math.sin(a),
      d = (p) => p[0] * cx + p[1] * cy - rad,
      out = [];
    o.forEach((p, i) => {
      const q = o[(i + 1) % o.length],
        u = d(p),
        v = d(q);
      if (u <= 0) out.push(p);
      if ((u < 0 && v > 0) || (u > 0 && v < 0)) {
        const t = u / (u - v);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    });
    o = out;
  }
  return o;
}
function clipLine(line, rad) {
  const out = [];
  let cur = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      n = Math.max(1, Math.ceil(hyp(b[0] - a[0], b[1] - a[1]) / 1.5));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      if (hyp(...p) <= rad) {
        if (k === n || k === 0 || !cur.length || hyp(...p) > rad - 1.6) cur.push(p);
      } else if (cur.length) {
        out.push(cur);
        cur = [];
      }
    }
  }
  if (cur.length) out.push(cur);
  return out.filter((l) => l.length > 1);
}

/** One building (from `closest`) and its surroundings, in metres from its middle. This is what the clay maker reads. */
export async function gather(source, lat, lon, building, { seenFrom = null } = {}) {
  const c = middle(building.polys),
    r = Math.max(...building.polys.flatMap((p) => p[0].map((q) => hyp(q[0] - c[0], q[1] - c[1]))));
  // a tower needs a wider base, or it stands on a coin
  const own = ((await around(source, lat, lon, hyp(...c) + r, { buildings: ['building_part'] })).building_part || [])
    .filter((f) => f.props.building_id === building.id)
    .map((f) => parseFloat(f.props.height) || 0);
  const tall = Math.max(parseFloat(building.props.height) || (building.props.num_floors || 0) * 3.3, ...own),
    snug = Math.max(8, r) * (r < 20 ? 1.34 : 1.27);
  const R = Math.max(snug, Math.min(tall / 2.3, snug * 3.2)),
    reach = hyp(...c) + R * 1.1;
  const L = await around(source, lat, lon, reach, {
    buildings: ['building', 'building_part'],
    base: ['land', 'land_use', 'water', 'infrastructure'],
    places: ['place'],
  });
  Object.assign(L, await around(source, lat, lon, Math.max(reach, 90), { transportation: ['segment'] }));
  const sh = ([x, y]) => [+(x - c[0]).toFixed(2), +(y - c[1]).toFixed(2)],
    rings = (p) => p.map((q) => tidy(q.map(sh))),
    rad = R * 1.03;
  const near = (rs) => rs[0].some((p) => hyp(...p) < rad) || inPoly(rs, 0, 0) || edgeDist(rs, 0, 0) < rad;
  const [wx, wy] = toWorld(lat, lon),
    k = 2 * 20037508.342789244 * Math.cos((lat * Math.PI) / 180),
    [la, lo] = toLatLon(wx + c[0] / k, wy - c[1] / k);
  const place = {
    id: building.id,
    tags: mapTags(building.props),
    lat: la,
    lon: lo,
    radius: R,
    target: building.polys.map(rings),
    buildings: [],
    parts: [],
    areas: [],
    roads: [],
    points: [],
  };
  for (const b of whole(L.building || []))
    if (b.id !== building.id)
      for (const p of b.polys) {
        const rs = rings(p);
        if (near(rs))
          place.buildings.push({
            id: b.id,
            full: Math.abs(ringArea(rs[0])),
            tags: mapTags(b.props),
            rings: rs.map((q) => clipDisc(q, rad)).filter((q) => q.length > 2),
          });
      }
  place.buildings = place.buildings.filter((b) => b.rings.length);
  for (const b of whole((L.building_part || []).filter((f) => f.props.building_id === building.id)))
    for (const p of b.polys) place.parts.push({ id: b.id, tags: mapTags(b.props), rings: rings(p) });
  const area = (kind, f) => {
    for (const p of polygons(f.geom)) {
      const rs = p.map((q) => clipDisc(q.map(sh), rad)).filter((q) => q.length > 2 && Math.abs(ringArea(q)) > 0.3);
      if (rs.length) place.areas.push({ kind, tags: { class: f.props.class }, rings: rs });
    }
  };
  for (const f of L.water || []) if (f.type === 3) area('water', f);
  for (const f of L.land_use || [])
    if (f.type === 3) {
      if (GREEN.test(f.props.class)) area('green', f);
      else if (/^(plaza|pedestrian|square)$/.test(f.props.class)) area('plaza', f);
    }
  for (const f of L.land || []) {
    if (f.type === 3 && GREEN.test(f.props.class)) area('green', f);
    if (f.type === 1 && f.props.class === 'tree')
      f.geom[0].forEach((p) => {
        const [x, y] = sh(p);
        if (hyp(x, y) < R) place.points.push({ kind: 'tree', x, y, tags: {} });
      });
  }
  for (const f of L.infrastructure || []) {
    if (f.type === 1) {
      const kind = { bench: 'bench', street_lamp: 'lamp', entrance: 'entrance' }[f.props.class];
      if (kind)
        f.geom[0].forEach((p) => {
          const [x, y] = sh(p);
          if (hyp(x, y) < R) place.points.push({ kind, x, y, tags: {} });
        });
    } else if (f.type === 3 && /^(pier|breakwater)$/.test(f.props.class)) area('pier', f);
  }
  // which side is the front: the side the person looked at, or else the side on the nearest street. The street also gives a name for the base
  let near_ = 1e9,
    to = seenFrom && [seenFrom[0] - c[0], seenFrom[1] - c[1]];
  for (const f of L.segment || []) {
    if (
      f.type !== 2 ||
      f.props.subtype !== 'road' ||
      !/^(primary|secondary|tertiary|residential|unclassified|living_street|pedestrian|trunk)$/.test(f.props.class)
    )
      continue;
    for (const g of f.geom)
      for (let i = 1; i < g.length; i++) {
        const a = sh(g[i - 1]),
          b = sh(g[i]),
          dx = b[0] - a[0],
          dy = b[1] - a[1],
          t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1))),
          q = [a[0] + t * dx, a[1] + t * dy],
          d = hyp(...q);
        if (d < near_ && (!seenFrom || f.props['@name'])) {
          near_ = d;
          if (!seenFrom) to = q;
          place.street = f.props['@name'];
        }
      }
  }
  if (to) {
    const l = hyp(...to) || 1;
    place.front = [+(to[0] / l).toFixed(3), +(to[1] / l).toFixed(3)];
  }
  const seen = new Set();
  for (const f of L.segment || []) {
    const p = f.props,
      key = p.id + f.tile;
    if (f.type !== 2 || seen.has(key)) continue;
    seen.add(key);
    const rules = JSON.stringify([prop(f, 'road_flags'), prop(f, 'level_rules')] || '');
    if (/is_tunnel|is_indoor/.test(rules) || /"value":-/.test(rules)) continue;
    const rail = p.subtype === 'rail' && /tram|light_rail|rail/.test(p.class),
      width = rail ? 1.5 : WIDTH[p.class];
    if (!width) continue;
    for (const g of f.geom)
      for (const l of clipLine(g.map(sh), rad))
        place.roads.push({
          kind: rail ? 'rail' : p.class,
          width: p.subclass === 'alley' || p.subclass === 'driveway' ? 3.2 : p.subclass === 'sidewalk' ? 1.8 : width,
          sub: p.subclass,
          name: p['@name'],
          line: l.map((q) => q.map((v) => +v.toFixed(2))),
        });
  }
  for (const f of L.place || []) {
    const [x, y] = sh(f.geom[0][0]);
    if (hyp(x, y) > R) continue;
    const cat = f.props.basic_category || '';
    place.points.push({
      kind: 'poi',
      x,
      y,
      name: f.props['@name'],
      sure: f.props.confidence,
      tags: /restaurant|cafe|coffee|bar|pub|fast_food|bakery/.test(cat)
        ? { amenity: 'restaurant' }
        : /store|shop|retail|market|salon|barber/.test(cat)
          ? { shop: 'yes' }
          : { office: cat },
    });
  }
  return place;
}
