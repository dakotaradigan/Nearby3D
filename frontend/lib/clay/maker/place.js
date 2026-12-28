// A point on Earth -> the closest building -> everything the clay maker needs to know about its surroundings.
import { difference, union } from 'polyclip-ts';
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
/** How far a point is from the closest edge. A city center asks this a million times, so it takes the root only once. */
export const edgeDist = (rings, x, y) => {
  let least = Infinity,
    u = Infinity,
    v = 0;
  for (const r of rings)
    for (let i = 0, a = r[r.length - 1]; i < r.length; a = r[i++]) {
      const b = r[i],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))),
        p = x - a[0] - t * dx,
        q = y - a[1] - t * dy,
        d = p * p + q * q;
      if (d < least) {
        least = d;
        u = p;
        v = q;
      }
    }
  return hyp(u, v);
};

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
/** Polygons joined into one shape, or with `hole` cut out of them. Null if that does not work out. */
function clip(polys, hole) {
  // the library fails on edges that almost touch. Rounded to a centimetre, they do touch
  for (const round of [(v) => v, (v) => Math.round(v * 100) / 100])
    try {
      const closed = (list) => list.map((p) => p.map((r) => [...r, r[0]].map((q) => q.map(round))));
      return (hole ? difference(closed(polys), closed(hole)) : union(...closed(polys))).map((p) => p.map((r) => r.slice(0, -1)));
    } catch {
      /* once more, rounded */
    }
  return null;
}
// a building cut by a tile edge arrives in pieces: put it back together
export function whole(features) {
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
        polys = clip(polys) || polys;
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
  const list = grounds(whole(l.building || []))
    .map((b) => {
      // the field of a stadium is a hole in its outline, and a person on the field is in the stadium
      const inside = (b.yard || b.polys).some((p) => inPoly(p, 0, 0)),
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
        middle: c,
        score: d + (inside ? 0 : size < 25 ? 15 : size < 65 ? 6 : 0) + (heading != null && !inside ? off * 0.25 : 0),
        polys: b.polys,
        props: b.props,
        ...(b.yard && { yard: b.yard, stands: b.stands }),
      };
    })
    .sort((a, b) => a.score - b.score);
  return { list, sure: list.length > 0 && (list.length < 2 || list[1].score - list[0].score > accuracy * 0.6) };
}
/**
 * A stadium owns its field and what the map draws on its ground. Often every stand is a building of its own, and so is a roof over the seats.
 * Those buildings leave the list, and the stadium keeps them as `stands`. Its `yard` is the outline with the field filled in.
 */
function grounds(list) {
  const fields = list.filter((b) => b.props.class === 'stadium');
  if (!fields.length) return list;
  const size = (b) => b.polys.reduce((s, p) => s + Math.abs(ringArea(p[0])), 0);
  for (const f of fields) Object.assign(f, { yard: f.polys.map((p) => [p[0]]), stands: [], ground: size(f) });
  return list.filter((b) => {
    if (b.yard) return true;
    const mine = size(b),
      home = fields.find((f) => mine < 0.6 * f.ground && within(b.polys, f.yard) >= (STAND.test(b.props.class || '') || b.props.has_parts ? 0.1 : 0.6));
    home?.stands.push(b);
    return !home;
  });
}
const STAND = /^(roof|grandstand)$/;
/** How much of a shape lies inside another one, from 0 to 1. */
function within(polys, yard, n = 14) {
  const xs = polys.flatMap((p) => p[0].map((q) => q[0])),
    ys = polys.flatMap((p) => p[0].map((q) => q[1])),
    [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let all = 0,
    held = 0;
  for (let i = 0.5; i < n; i++)
    for (let j = 0.5; j < n; j++) {
      const x = x0 + ((x1 - x0) * i) / n,
        y = y0 + ((y1 - y0) * j) / n;
      if (!polys.some((p) => inPoly(p, x, y))) continue;
      all++;
      if (yard.some((p) => inPoly(p, x, y))) held++;
    }
  return all ? held / all : 0;
}
export function middle(polys) {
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

const boxes = new WeakMap();
/** The box around a building: west, south, east, north. */
function boxOf(building) {
  if (!boxes.has(building)) {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const polys of [building.polys, building.yard || []])
      for (const [ring] of polys)
        for (const [x, y] of ring) {
          box[0] = Math.min(box[0], x);
          box[1] = Math.min(box[1], y);
          box[2] = Math.max(box[2], x);
          box[3] = Math.max(box[3], y);
        }
    boxes.set(building, box);
  }
  return boxes.get(building);
}
/** The building that a point belongs to: the one around it, or else the closest one within `reach` metres. */
export function homeOf([x, y], buildings, reach) {
  let home = null;
  for (const building of buildings) {
    const [west, south, east, north] = boxOf(building),
      far = home ? home.distance : reach;
    if (west - x > far || x - east > far || south - y > far || y - north > far) continue; // most of them
    const { polys, yard = polys } = building,
      distance = yard.some((p) => inPoly(p, x, y)) ? 0 : Math.min(...polys.map((p) => edgeDist(p, x, y)));
    if (distance < (home ? home.distance : reach)) home = { building, distance };
    if (!distance) break;
  }
  return home;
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
  set('layer', p.level);
  if (p.class === 'stadium') t.leisure = 'stadium';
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
const HOME = /house|residential|cabin/;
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

/** The street closest to the building's middle `c`: where it is from there, how wide it is, and its name. */
function nearestStreet(segments, c, named) {
  let best = null;
  for (const f of segments) {
    if (
      f.type !== 2 ||
      f.props.subtype !== 'road' ||
      !/^(primary|secondary|tertiary|residential|unclassified|living_street|pedestrian|trunk)$/.test(f.props.class) ||
      (named && !f.props['@name'])
    )
      continue;
    for (const g of f.geom)
      for (let i = 1; i < g.length; i++) {
        const [a, b] = [g[i - 1], g[i]].map((p) => [p[0] - c[0], p[1] - c[1]]),
          dx = b[0] - a[0],
          dy = b[1] - a[1],
          t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1))),
          at = [a[0] + t * dx, a[1] + t * dy],
          far = hyp(...at);
        if (!best || far < best.far) best = { far, at, wide: WIDTH[f.props.class], name: f.props['@name'] };
      }
  }
  return best;
}
/** The smallest base that holds a building and a strip of the street in front of it: its radius, and how far its middle moves to the street. */
function withStreet(points, { far, at, wide }, to) {
  if (far < 1 || at[0] * to[0] + at[1] * to[1] < 0.8 * far * hyp(...to)) return null; // the person looks at another side
  const d = [at[0] / far, at[1] / far];
  let best = null;
  for (let s = 0; s < far; s += 0.25) {
    const move = [d[0] * s, d[1] * s],
      R = Math.max(1.22 * Math.max(...points.map((p) => hyp(p[0] - move[0], p[1] - move[1]))), far - wide / 2 + 5 - s);
    if (!best || R < best.R) best = { R, move };
  }
  return best;
}
/** The line along the top of a pitched roof: a point on it, its direction, and how far the eaves are. */
function ridgeOf(ring) {
  const [, dx, dy] = ring.reduce(
    (best, a, i) => {
      const b = ring[(i + 1) % ring.length],
        l = hyp(b[0] - a[0], b[1] - a[1]);
      return l > best[0] ? [l, (b[0] - a[0]) / l, (b[1] - a[1]) / l] : best;
    },
    [0, 1, 0],
  );
  const span = (ux, uy) => {
    const at = ring.map((p) => p[0] * ux + p[1] * uy);
    return [Math.min(...at), Math.max(...at)];
  };
  const [a0, a1] = span(dx, dy),
    [b0, b1] = span(-dy, dx),
    long = a1 - a0 >= b1 - b0,
    [ux, uy] = long ? [dx, dy] : [-dy, dx],
    [a, b] = [(a0 + a1) / 2, (b0 + b1) / 2];
  return [a * dx - b * dy, a * dy + b * dx, ux, uy, (long ? b1 - b0 : a1 - a0) / 2].map((v) => +v.toFixed(2));
}

/**
 * One building (from `closest`) and its surroundings, in metres from its middle. This is what the clay maker reads.
 * `building.frame` is for a sight that is no building (see bridges.js and sights.js): it says which piece of the world goes on the base.
 */
export async function gather(source, lat, lon, building, { seenFrom = null } = {}) {
  const { frame } = building,
    c = frame ? [...frame.middle] : middle(building.polys),
    r = Math.max(...building.polys.flatMap((p) => p[0].map((q) => hyp(q[0] - c[0], q[1] - c[1]))));
  // a tower needs a wider base, or it stands on a coin
  const own = ((await around(source, lat, lon, hyp(...c) + r, { buildings: ['building_part'] })).building_part || [])
    .filter((f) => f.props.building_id === building.id)
    .map((f) => parseFloat(f.props.height) || 0);
  const tall = Math.max(parseFloat(building.props.height) || (building.props.num_floors || 0) * 3.3, ...own),
    snug = Math.max(8, r) * (r < 20 ? 1.34 : 1.27);
  let R = frame ? frame.radius : Math.max(snug, Math.min(tall / 2.3, snug * 3.2));
  // from far away only the main streets and the large buildings count
  const far = frame && R > 260;
  const { segment: segments = [] } = await around(source, lat, lon, Math.max(hyp(...c) + R * 1.1, 90), { transportation: ['segment'] }),
    street = nearestStreet(segments, c, !!seenFrom),
    // the front is the side that the person looks at, or else the side on the street
    to = seenFrom ? [seenFrom[0] - c[0], seenFrom[1] - c[1]] : street?.at;
  // a small building stands back a little, so the street in front of it fits on the base
  if (street && !frame && R === snug && r < 30) {
    const seen = withStreet(building.polys.flatMap((p) => p[0].map((q) => [q[0] - c[0], q[1] - c[1]])), street, to);
    if (seen && seen.R < snug * 1.45) {
      R = Math.max(seen.R, 8);
      c[0] += seen.move[0];
      c[1] += seen.move[1];
    }
  }
  const reach = hyp(...c) + R * 1.1;
  const L = await around(source, lat, lon, reach, {
    buildings: ['building', 'building_part'],
    base: ['land', 'land_use', 'water', 'infrastructure'],
    ...(!frame && { places: ['place'] }),
  });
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
  // what a stadium keeps on its ground (see `grounds`) is part of it, not a neighbour
  const kept = new Map((building.stands || []).map((s) => [s.id, s]));
  for (const b of whole(L.building || []))
    if (b.id !== building.id && !kept.has(b.id) && !frame?.kept?.includes(b.id) && !frame?.clear?.(b.polys))
      for (const p of b.polys) {
        if (far && Math.abs(ringArea(p[0])) < 0.006 * R * R) continue;
        const rs = rings(p);
        // what stands under a bridge would grow through its road
        if (frame && building.polys.some((q) => inPoly(q, ...middle([p])))) continue;
        if (near(rs))
          place.buildings.push({
            id: b.id,
            full: Math.abs(ringArea(rs[0])),
            tags: mapTags(b.props),
            rings: rs.map((q) => clipDisc(q, rad)).filter((q) => q.length > 2),
            ...(HOME.test(mapTags(b.props).building) && { ridge: ridgeOf(rs[0]) }),
          });
      }
  place.buildings = place.buildings.filter((b) => b.rings.length);
  for (const b of whole((L.building_part || []).filter((f) => f.props.building_id === building.id)))
    for (const p of b.polys) place.parts.push({ id: b.id, tags: mapTags(b.props), rings: rings(p) });
  for (const s of kept.values()) {
    // a stand is one slope of seats. A roof over the seats is its own parts, or else a slab with air under it
    const pieces = whole((L.building_part || []).filter((f) => f.props.building_id === s.id));
    for (const b of pieces.length ? pieces : [s]) {
      const tags = mapTags(b.props);
      if (!pieces.length) {
        if (tags['roof:shape'] === 'skillion' && parseFloat(tags['roof:height']) > 0) tags.building = 'grandstand';
        else if (s.props.class === 'roof') tags.building = 'roof';
        else if (!(parseFloat(tags.height) > 0)) continue; // a hut with no height
      }
      for (const p of b.polys) place.parts.push({ id: b.id, tags, rings: rings(p) });
    }
  }
  const area = (kind, f) => {
    for (const p of polygons(f.geom)) {
      const rs = p.map((q) => clipDisc(q.map(sh), rad)).filter((q) => q.length > 2 && Math.abs(ringArea(q)) > 0.3);
      if (rs.length) place.areas.push({ kind, tags: { class: f.props.class }, rings: rs });
    }
  };
  for (const f of L.water || []) if (f.type === 3) area('water', f);
  // a bay lies over the sea that it is a part of. Drawn twice, the water would cancel itself out
  const wet = place.areas.map((a) => a.rings),
    sea = (wet.length > 1 && clip(wet)) || wet;
  if (sea !== wet) place.areas = sea.map((rings) => ({ kind: 'water', tags: {}, rings }));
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
  // a nature reserve can lie in the sea, and the sea stays blue
  const dry = (polys) => (sea.length && clip(polys, sea)) || polys,
    lawn = (a) => a.kind === 'green' && !/^(pitch|playground)$/.test(a.tags.class);
  if (frame) {
    // from this far away all green is one: a park, the wood in it, and its other half from the next tile
    const land = place.areas.filter(lawn).map((a) => a.rings);
    place.areas = [...place.areas.filter((a) => !lawn(a)), ...dry((land.length > 1 && clip(land)) || land).map((rings) => ({ kind: 'green', tags: {}, rings }))];
  } else place.areas = place.areas.flatMap((a) => (a.tags.class === 'nature_reserve' ? dry([a.rings]).map((rings) => ({ ...a, rings })) : [a]));
  for (const f of L.infrastructure || []) {
    if (f.type === 1) {
      const kind = { bench: 'bench', street_lamp: 'lamp', entrance: 'entrance' }[f.props.class];
      if (kind)
        f.geom[0].forEach((p) => {
          const [x, y] = sh(p);
          if (hyp(x, y) < R) place.points.push({ kind, x, y, tags: {} });
        });
    } else if (f.type === 3 && /^(pier|breakwater)$/.test(f.props.class)) area('pier', f);
    else if (f.type === 3 && f.props.class === 'parking') area('parking', f);
  }
  if (street && !frame) place.street = street.name;
  if (to && !frame) {
    const l = hyp(...to) || 1;
    place.front = [+(to[0] / l).toFixed(3), +(to[1] / l).toFixed(3)];
  }
  const seen = new Set();
  for (const f of segments) {
    const p = f.props,
      key = p.id + f.tile;
    if (f.type !== 2 || seen.has(key)) continue;
    seen.add(key);
    const rules = JSON.stringify([prop(f, 'road_flags'), prop(f, 'level_rules')] || '');
    if (/is_tunnel|is_indoor/.test(rules) || /"value":-/.test(rules)) continue;
    const rail = p.subtype === 'rail' && /tram|light_rail|rail/.test(p.class),
      width = rail ? 1.5 : WIDTH[p.class];
    if (!width) continue;
    if (frame && (/is_bridge/.test(rules) || (far && (rail || width < 10)))) continue;
    for (const g of f.geom)
      for (const l of clipLine(g.map(sh), rad))
        place.roads.push({
          kind: rail ? 'rail' : p.class,
          width: far ? Math.max(width, 0.034 * R) : p.subclass === 'alley' || p.subclass === 'driveway' ? 3.2 : p.subclass === 'sidewalk' ? 1.8 : width,
          sub: p.subclass,
          name: p['@name'],
          line: l.map((q) => q.map((v) => +v.toFixed(2))),
        });
  }
  for (const f of (!frame && L.place) || []) {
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
