// Turns OpenStreetMap data for ANY place into a set of clay pieces. Nothing in here names a place.
import {
  clamp,
  facing,
  mix,
  hyp,
  smooth,
  smin,
  smax,
  rng,
  noise,
  lumps,
  sphere,
  capsule,
  rbox,
  extrude,
  mesh,
  Field,
  inside,
  segDist,
  area,
} from './sdf.js';
import { flagAt, mold } from './mold.js';
import { HAND } from './hand.js';
import { hang } from './boards.js';
import { allRoof, arena, landmark, shells } from './forms.js';
import { dress, measured, NARROW, props, sculpt } from './scanned.js';
import { heights, span } from './span.js';
import { monument as carve } from './monuments.js';

const lin = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const NAMED = {
  white: '#ffffff',
  black: '#222222',
  brown: '#8a5a3c',
  gray: '#888888',
  grey: '#888888',
  red: '#c0392b',
  yellow: '#e8c04a',
  green: '#5b8c5a',
  blue: '#4a7fb0',
  beige: '#e3d3b0',
  orange: '#d98032',
  pink: '#e4a0a0',
};
// Map colours are often pure or dull. Real clay is neither.
function clayify(c) {
  c = NAMED[c?.toLowerCase?.()] || c;
  if (!/^#[0-9a-f]{6}$/i.test(c || '')) return null;
  let [r, g, b] = lin(c);
  const M = Math.max(r, g, b),
    m = Math.min(r, g, b),
    l = (M + m) / 2,
    s = M - m;
  if (s < 0.04) return l > 0.8 ? '#f6ecdb' : l < 0.3 ? '#3d3a40' : '#a79f98';
  const k = s < 0.25 ? 2.1 : 1.05,
    mid = [r, g, b].map((v) => clamp(l + (v - l) * k, 0, 1)),
    L = clamp(l, 0.3, 0.74) - l;
  return (
    '#' +
    mid
      .map((v, i) =>
        Math.round(clamp(v + L + [0.02, 0, -0.02][i], 0.05, 0.95) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
// A colour read from a photo is already right. Only pull the extremes in, so black still shows its shape and white does not glare.
function tone(c) {
  c = NAMED[c?.toLowerCase?.()] || c;
  if (!/^#[0-9a-f]{6}$/i.test(c || '')) return null;
  const [r, g, b] = lin(c),
    M = Math.max(r, g, b),
    m = Math.min(r, g, b),
    l = (M + m) / 2,
    s = M - m,
    L = l < 0.5 ? 0.17 + l * 0.66 : Math.min(l, 0.94),
    k = s < 0.12 ? 1.05 : 0.9;
  return (
    '#' +
    [r, g, b]
      .map((v, i) =>
        Math.round(clamp(L + (v - l) * k + [0.012, 0, -0.012][i], 0.05, 0.97) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
const PAL = {
  wall: {
    church: ['#f3e3c3', '#e9c98f'],
    apartments: ['#e9b44c', '#e58f74', '#8fbfa9', '#e7c7a0', '#86a9c4', '#d9776a'],
    house: ['#d8574a', '#e9b44c', '#f3e3c3', '#7fa8b8'],
    kiosk: ['#2f8f83', '#d8574a', '#e9b44c'],
    retail: ['#d9776a', '#e7c7a0', '#86a9c4'],
    public: ['#e9c46a', '#e8a27c', '#c9d2b4'],
    yes: ['#e7c7a0', '#e58f74', '#8fbfa9'],
  },
  roof: ['#b5533c', '#3f6f73', '#7c4a4a', '#4f6b57'],
  trim: '#fbf1df',
  glass: '#28495c',
  door: ['#8c3f35', '#2c6e6a', '#4d5f94'],
  raw: ['#d9cbb9', '#d3c3b0', '#ddd1c2'],
  stone: '#cfc3b4',
  pave: '#dfc398',
  asphalt: '#857f8c',
  path: '#e9d0a0',
  grass: '#8fae55',
  field: '#a9c069',
  bark: '#dda66a',
  plaza: '#e6cda2',
  water: '#4a9ab8',
  rock: '#a59a93',
  pier: '#a8784e',
  leaf: ['#5f8f48', '#79a34d', '#4d7f50', '#8fb04e'],
  warm: ['#dd7b3b', '#e5a63c'],
  trunk: '#7a5138',
  tar: '#5e5862',
  gold: '#efb52e',
  bronze: '#5d9b86',
};
const OLD = (t) => {
  const y = parseInt((t.start_date || '').match(/\d{4}/)?.[0]);
  return y ? y < 1940 : null;
};
const MONUMENT = /cathedral|basilica|courthouse|townhall|museum|theatre|palace|parliament/;
// a curved roof with no colour on the map: most are pale tiles, concrete or metal
const SHELL = '#f6ecdb',
  BASE = '#d9c0a8',
  GLASSY = '#a5cfdc',
  SEATS = ['#c95f4b', '#4f7fb0', '#e0a640', '#5f9a8c'],
  PITCH = ['#8fb857', '#7da64e'];
// rows of seats: flat, with a short rise to the next row
const stair = (t) => Math.floor(t) + clamp((t - Math.floor(t) - 0.7) / 0.3, 0, 1);

const STOREY = { house: 2.9, apartments: 3.1, shop: 3.8, office: 3.7, church: 4.2, public: 4, industrial: 4.2 };
/**
 * look: a look card (see look.js). paint: a look card of which only the colors count, for a building that keeps the shape the map gives it piece by piece.
 * style: the look card of a building whose shape a laser measured. The scan gives the shape, the card gives the colors, the kind of wall and the kind of windows.
 * stamp: press the coordinates into the back of the base. Off by default, since the building may be someone's home.
 */
export function build(place, { name, font, slab = '#c96f4a', look = null, paint = null, style = null, stamp = false } = {}) {
  if (look) {
    const flat = !look.roof || look.roof.form === 'flat',
      fl = Math.max(1, look.floors || 2),
      up = fl * (STOREY[look.type] || 3.3),
      mapH = parseFloat(place.tags.height);
    // laser heights are good for flat roofs. On pitched roofs they often stop halfway up, so the floors in the photo win
    place = {
      ...place,
      parts: [],
      tags: {
        building:
          {
            house: 'house',
            apartments: 'apartments',
            shop: 'retail',
            office: 'office',
            church: 'church',
            public: 'public',
            industrial: 'industrial',
          }[look.type] || 'yes',
        name: place.tags.name,
        height: flat && mapH > up * 0.55 && mapH < up * 1.9 ? mapH : up + (flat ? 0 : 2.6),
        'roof:shape': 'flat',
      },
    };
  }
  // crafted: a place that was checked by eye, with its own data and sometimes shapes made by hand (see hand.js and ../places)
  const crafted = !look && !!place.crafted,
    // a sight that is no building: a bridge (see span.js) or a landmark made by hand (see monuments.js). Its outline is only the ground that it takes
    sight = !look && !crafted && place.form ? place.form : null;
  const R = place.radius,
    rand = rng(place.id),
    tags = place.tags,
    pieces = [],
    real = [],
    guess = [],
    laser = []; // what a laser scan gave
  const use = [tags.building, tags.amenity, tags.tourism, tags.shop && 'retail'].filter(Boolean).join(' ');
  const church = /church|cathedral|chapel|place_of_worship/.test(use),
    monument = MONUMENT.test(use),
    kiosk = /kiosk/.test(use) || (/fast_food|ice_cream/.test(use) && area(place.target[0][0]) ** 2 < 4e3);
  const type = church
    ? 'church'
    : kiosk
      ? 'kiosk'
      : /apart|residential|hotel|dorm/.test(use)
        ? 'apartments'
        : /house|detached|cabin|hut/.test(use)
          ? 'house'
          : /retail|commercial|supermarket|office/.test(use)
            ? 'retail'
            : /public|civic|market|school|university|train/.test(use)
              ? 'public'
              : 'yes';
  const diner = crafted && !kiosk && /fast_food/.test(use) && (parseFloat(tags['building:levels']) || 1) < 2,
    market = crafted && /marketplace/.test(use);
  const old = OLD(tags) ?? (church || type === 'apartments'),
    num = (v) => {
      const n = parseFloat(v);
      return Number.isFinite(n) ? n : null;
    },
    // does the map say how high this is
    sized = (t) => ['height', 'building:height', 'building:levels', 'roof:height', 'min_height'].some((k) => num(t[k]) != null);

  // ---------- turn the place so its front faces you ----------
  const edges = place.target.flatMap((p) => p[0].map((a, i) => [a, p[0][(i + 1) % p[0].length]])),
    ccw = place.target.map((p) => area(p[0]) > 0);
  const roadsNear = (x, y) =>
    Math.min(
      1e3,
      ...place.roads
        .filter((r) => r.kind !== 'rail')
        .flatMap((r) => r.line.slice(1).map((b, i) => segDist(x, y, r.line[i], b) - (r.width > 4 ? 4 : 0))),
    );
  const doors = place.points.filter((p) => p.kind === 'entrance');
  let front = [0, -1],
    best = -1e9;
  for (const p of place.target) {
    const s = area(p[0]) > 0 ? 1 : -1;
    p[0].forEach((a, i) => {
      const b = p[0][(i + 1) % p[0].length],
        L = hyp(b[0] - a[0], b[1] - a[1]);
      if (L < R * 0.08) return;
      const n = [(s * (b[1] - a[1])) / L, (-s * (b[0] - a[0])) / L],
        m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        o = [m[0] + n[0] * R * 0.05, m[1] + n[1] * R * 0.05];
      if (place.buildings.some((q) => inside(q.rings, ...o))) return;
      const e = doors.filter((d) => segDist(d.x, d.y, a, b) < 1.5).length,
        sc = Math.min(L / R, 0.8) + (e ? 0.35 : 0) - n[1] * 0.25 + (roadsNear(...m) < R * 0.35 ? 0.3 : 0);
      if (sc > best) {
        best = sc;
        front = n;
      }
    });
  }
  if (place.front) {
    // the side the person saw, or the side on the street
    const l = crafted ? hyp(...place.front) : 1;
    front = place.front.map((v) => v / l);
  }
  // a home is known by its front, so it turns a little less to the side
  const aside = look?.type === 'house' ? 0.36 : sight ? (sight.sight === 'bridge' ? 0.4 : 0.24) : 0.5;
  if (!crafted && !look && place.parts.length > 1) {
    // sails are known from the side. Turn them so that their open ends also show
    const flat = (rs) => rs.map((r) => r.map(([x, y]) => [x / R, y / R])),
      aims = shells([{ tags, polys: place.target.map(flat), main: true }, ...place.parts.map((p) => ({ tags: p.tags, polys: [flat(p.rings)], noH: !sized(p.tags) }))], R, 0)
        .filter((g) => g.aim)
        .sort((a, b) => b.size - a.size);
    if (aims.length) {
      const all = aims.reduce((s, g) => [s[0] + g.aim[0] * g.size, s[1] + g.aim[1] * g.size], [0, 0]),
        [dx, dy] = aims[0].aim,
        shown = ([x, y]) => (x * Math.cos(aside) + y * Math.sin(aside)) * all[0] + (y * Math.cos(aside) - x * Math.sin(aside)) * all[1];
      front = [
        [dy, -dx],
        [-dy, dx],
      ].sort((a, b) => shown(b) - shown(a))[0];
    }
  }
  if (!crafted && !look && arena(place)) {
    // a roof that stands at one side of a stadium goes to the back, so that you look into the bowl
    const [x, y, a] = place.parts
      .filter((p) => num(p.tags.min_height) > 10 || p.tags.building === 'roof')
      .reduce(
        (s, p) => {
          const r = p.rings[0],
            w = Math.abs(area(r));
          return [s[0] + (r.reduce((t, q) => t + q[0], 0) / r.length) * w, s[1] + (r.reduce((t, q) => t + q[1], 0) / r.length) * w, s[2] + w];
        },
        [0, 0, 0],
      );
    if (a && hyp(x, y) / a > 0.15 * R) front = [-x / hyp(x, y), -y / hyp(x, y)];
  }
  const
    yaw = Math.atan2(front[0], -front[1]) - (look?.seen === 'right' ? -aside : aside),
    cy = Math.cos(yaw),
    sy = Math.sin(yaw);
  // metres (x east, y north) -> clay units (slab radius 1, y up)
  const T = ([x, y]) => [(x * cy + y * sy) / R, -(-x * sy + y * cy) / R],
    TR = (rs) => rs.map((r) => r.map(T));

  // ---------- helpers ----------
  // one color for all the seats of a stadium
  let seatColor;
  const seats = () => (seatColor ||= rand.pick(SEATS));
  const add = (kind, g, color, o = {}) => {
    if (!g.idx.length) return;
    const p = g.pos,
      a = [1e9, 1e9, 1e9],
      b = [-1e9, -1e9, -1e9];
    for (let i = 0; i < p.length; i++) {
      const k = i % 3;
      if (p[i] < a[k]) a[k] = p[i];
      if (p[i] > b[k]) b[k] = p[i];
    }
    pieces.push({
      kind,
      ...g,
      color,
      gloss: 0,
      c: a.map((v, i) => (v + b[i]) / 2),
      half: a.map((v, i) => (b[i] - v) / 2),
      pivot: [(a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2],
      stage: 0,
      order: 0,
      ...o,
    });
  };
  const cache = new Map(),
    shape = (key, f, b, h) => {
      if (!cache.has(key)) cache.set(key, mesh(f, b, h));
      return cache.get(key);
    };
  // place a small shape: turn about y, then roll, scale, move
  const put = (g, [x, y, z], a = 0, s = 1, roll = 0) => {
    const n = g.pos.length,
      p = new Float32Array(n),
      q = new Float32Array(n),
      c = Math.cos(a),
      d = Math.sin(a),
      e = Math.cos(roll),
      f = Math.sin(roll);
    for (let i = 0; i < n; i += 3)
      for (const [A, B, k, t] of [
        [g.pos, p, s, [x, y, z]],
        [g.nrm, q, 1, [0, 0, 0]],
      ]) {
        const u = A[i] * e - A[i + 1] * f,
          v = A[i] * f + A[i + 1] * e,
          w = A[i + 2];
        B[i] = (u * c + w * d) * k + t[0];
        B[i + 1] = v * k + t[1];
        B[i + 2] = (-u * d + w * c) * k + t[2];
      }
    return { pos: p, nrm: q, idx: g.idx };
  };
  const flat = (fld, y0, y1, h = 0.015, r = 0.008, extra) => {
    const [a, b, c, d] = fld.box,
      m = 0.05,
      hy = (y1 - y0) / 2,
      my = (y1 + y0) / 2;
    return mesh(
      (x, y, z) => {
        let q = smax(fld.at(x, z), hyp(x, z) - 0.965 + noise(x * 5, 1, z * 5) * 0.012, 0.015);
        let v = extrude(q, y - my, hy, Math.min(r, hy * 0.95)) + lumps(x, y, z);
        return extra ? extra(v, x, y, z) : v;
      },
      [Math.max(a - m, -1.02), y0 - 0.02, Math.max(b - m, -1.02), Math.min(c + m, 1.02), y1 + 0.03, Math.min(d + m, 1.02)],
      h,
    );
  };

  // ---------- the hero: volumes ----------
  const mainRings = place.target.map(TR);
  const HM = (t) =>
    num(t.height) ??
    num(t['building:height']) ??
    (num(t['building:levels']) != null
      ? (num(t['building:levels']) + (num(t['roof:levels']) || 0) * 0.8) * 3.2 + (num(t['building:levels']) < 2 ? 0.6 : 0)
      : null);
  const defaultH = church ? 13 : kiosk ? 3.4 : type === 'house' ? 6.5 : type === 'public' ? 9 : type === 'apartments' ? 13 : 8;
  let vols = [
    { tags, polys: mainRings, H: HM(tags), main: true },
    ...place.parts.map((p) => ({
      tags: p.tags,
      polys: [TR(p.rings)],
      H: HM(p.tags),
      min: num(p.tags.min_height) ?? (num(p.tags['building:min_level']) || 0) * 3.2,
      noH: !sized(p.tags),
      // on the ground of a stadium: a stand of seats, or a roof that has air under it
      stand: p.tags.building === 'grandstand',
      canopy: p.tags.building === 'roof',
    })),
  ];
  // measured from the air: the pieces of the scan are the building, and the outline is only the floor that they stand on
  const scan = !crafted && !look && place.scan?.parts?.length ? place.scan : null,
    styled = scan ? style : null;
  if (scan) {
    vols = [
      { tags: {}, polys: mainRings, H: 1, main: true },
      ...scan.parts.map((p) => ({ tags: {}, polys: [TR(p.rings)], H: p.hi, min: 0, scan: p, coreRings: p.core && TR(p.core) })),
    ];
    place = { ...place, parts: [], points: [...place.points.filter((p) => p.kind !== 'tree'), ...(scan.trees || [])] };
    laser.push(`The shape of the building, in ${scan.parts.length} piece${scan.parts.length > 1 ? 's' : ''}`);
  }
  // the outline often carries the height of the very top. When its parts reach that top too, the outline itself is only as high as the lowest part on the ground
  {
    const P = vols.slice(1).filter((v) => v.H),
      t = Math.max(0, ...P.map((v) => v.H)),
      low = P.filter((v) => !(v.min > 1)).map((v) => v.H);
    if (!crafted && P.length > 2 && vols[0].H && t > vols[0].H * 0.85 && t <= vols[0].H * 1.05) {
      vols[0].mast = vols[0].H;
      vols[0].H = low.length ? Math.min(...low) : Math.min(...P.map((v) => v.min));
    }
  }
  // an outline with no height of its own, under parts that have theirs: the parts are the building. The outline is only the floor that they stand on
  let shaped = false;
  if (!crafted && place.parts.length) {
    const P = vols.slice(1).filter((v) => v.H && !(v.min > 1)),
      xs = mainRings.flatMap((p) => p[0].map((q) => q[0])),
      zs = mainRings.flatMap((p) => p[0].map((q) => q[1])),
      [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    let all = 0,
      held = 0;
    for (let i = 0.5; i < 24; i++)
      for (let j = 0.5; j < 24; j++) {
        const x = x0 + ((x1 - x0) * i) / 24,
          z = z0 + ((z1 - z0) * j) / 24;
        if (!mainRings.some((p) => inside(p, x, z))) continue;
        all++;
        if (P.some((v) => inside(v.polys[0], x, z))) held++;
      }
    shaped = P.length > 1 && held >= 0.6 * all;
    if (shaped && P.length > 2 && vols[0].H == null) vols[0].H = Math.max(0.6, Math.min(...P.map((v) => v.H)));
  }
  // a stadium that the map draws as one outline: an open bowl
  const bowl = !look && !shaped && arena(place),
    // where the map draws the stands one by one, they are the seats, and the outline is the wall around them
    field = bowl ? mainRings.flatMap((p) => p.slice(1)).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0] : null,
    seated = vols.filter((v) => v.stand && v.H),
    drawn = !!field && (!!scan || (seated.length > 2 && seated.reduce((s, v) => s + Math.abs(area(v.polys[0][0])), 0) > 0.25 * Math.abs(area(field))));
  if (!drawn) vols = vols.filter((v) => !v.stand);
  for (const v of vols) {
    if (v.stand) v.min = 0;
    else if (v.canopy && v.H && !(v.min > 0)) v.min = v.H - Math.max(2.5, 0.07 * v.H);
  }
  if (!bowl) vols = vols.filter((v) => !v.canopy);
  if (bowl) {
    if (!scan) vols[0].H ??= clamp(0.16 * Math.sqrt(Math.abs(area(place.target[0][0]))), 12, 45);
    // the opening in its roof is not a hole in the ground
    if (!drawn) vols[0].polys = vols[0].polys.map((p) => [p[0]]);
  }
  const hts = vols.map((v) => v.H).filter(Boolean),
    hi_ = Math.round(Math.max(...hts)),
    lo_ = Math.round(vols[0].H);
  if (scan) laser.push(`Heights, up to ${hi_} m`);
  else if (vols[0].H != null)
    real.push(
      tags.height || place.parts.length
        ? hi_ > lo_
          ? `Heights, from ${lo_} m to ${hi_} m`
          : `Height, ${lo_} m`
        : `Number of floors: ${tags['building:levels']}`,
    );
  else if (!sight) guess.push('Height. The map has none, so it comes from the building type');
  vols[0].H ??= Math.max(
    defaultH,
    ...vols
      .slice(1)
      .filter((v) => v.H)
      .map((v) => v.H * 0.8),
  );
  for (const v of vols) {
    v.A = Math.abs(v.polys.reduce((s, p) => s + area(p[0]), 0));
    v.mid = [0, 1].map((k) => {
      const r = v.polys[0][0];
      return (Math.min(...r.map((p) => p[k])) + Math.max(...r.map((p) => p[k]))) / 2;
    });
    v.rH = num(v.tags['roof:height']) ?? (num(v.tags['roof:levels']) || 0) * 3;
  }
  for (const v of vols) v.W = Math.max(...v.polys.flatMap((p) => p[0].map((q) => hyp(q[0] - v.mid[0], q[1] - v.mid[1])))) * 2;
  const holds = (a, b) => a !== b && a.A > b.A && a.W >= 0.075 && a.polys.some((p) => inside(p, ...b.mid));
  for (const v of vols.slice(1)) {
    const under = vols.filter((u) => holds(u, v)).sort((a, b) => a.A - b.A)[0],
      over = vols.filter((u) => holds(v, u) && u.H).sort((a, b) => b.H - a.H)[0];
    v.under = under;
    if (v.H == null) {
      const b = under?.H ?? 0;
      v.H = v.tags['roof:shape'] && v.rH ? Math.max(v.min || 0, 0) + v.rH : over ? b + (over.H - b) * 0.22 : (under?.H ?? defaultH);
    }
    // a dome drawn inside its own tower: the tower stops where the dome starts
    if (under && !under.main && /dome|onion|cone|pyramid/.test(v.tags['roof:shape'] || '') && Math.abs(v.H - under.H) < 0.6 && v.rH) {
      under.H = v.H - v.rH;
      v.min = under.H;
    }
  }
  // ---------- free forms: what is not a box with a roof ----------
  const sails = crafted || look ? [] : shells(vols, R, vols[0].H),
    // a building that is known by its roof keeps a plain base under it: no house windows, no awnings, no name boards
    plain = !!sight || bowl || !!scan || (!crafted && !look && allRoof(tags)) || sails.reduce((s, g) => s + g.size, 0) > 0.12 * vols[0].A * R * R,
    // a monument or a historic site: arched openings, and no awnings
    famed = !crafted && !look && !plain && landmark(place);
  vols = vols.filter((v) => !v.gone);
  if (plain && !scan) place = { ...place, boards: [], shops: [] };
  if (sails.length) guess.push('How high the curved roofs are. The map has their outlines, but no heights');
  if (scan && drawn) guess.push('The field, and the color of the seats');
  else if (drawn) {
    real.push(`${seated.length} stands of seats, each with its slope`);
    guess.push('The field, and the color of the seats');
  } else if (bowl) guess.push('The seats and the field. The map has only the outline of the stadium');
  if (place.parts.length)
    real.push(`${place.parts.length} building parts` + (vols.some((v) => v.tags['roof:shape']) ? `, with their roof shapes` : ''));
  // stretch squat places a little so they read as toys
  const top = Math.max(...vols.map((v) => v.H)),
    hs = clamp(1.32, 0.5 / (top / R), 1.9 / ((top / R) * 1.6)) / R;
  const slim = top / R,
    tall = !crafted ? 0 : place.hand === 'needle' ? (2.16 * top) / 184.4 : slim > 1.3 ? Math.min(2.1, 1.19 + (slim - 1.3) * 0.55) : 0;
  // a bowl stays low, so that you can look into it
  const S = sight
    ? heights(sight, R).S
    : tall
    ? tall / top
    : scan
      ? clamp(((bowl ? 0.4 : 0.36) * R) / top, 1, 2) / R
    : bowl
      ? clamp((0.24 * R) / (drawn ? Math.max(vols[0].H, ...seated.map((v) => v.H)) : top), 0.7, 1.75) / R
      : clamp(hs * R, 1.05, 1.75) / R;
  if (sight) for (const v of vols) v.H = heights(sight, R).deck / S;
  const ownWall = clayify(paint?.wall?.color),
    ownRoof = clayify(paint?.roof?.color),
    wallC =
      ownWall ||
      tone(styled?.wall?.color) ||
      clayify(tags['building:colour']) ||
      (plain ? BASE : (famed && clayify(tags['roof:colour'])) || rand.pick(PAL.wall[famed ? 'church' : type] || PAL.wall.yes)),
    roofC = ownRoof || tone(styled?.roof?.color) || clayify(tags['roof:colour']) || (kiosk ? PAL.trim : rand.pick(PAL.roof)),
    trimC = tone(styled?.trim) || PAL.trim;
  // A wide, low building: at this size its walls would be a thin line under the roof. So it stands on taller walls, as a mapped building does
  const lift = scan && !bowl ? clamp(0.15 - S * Math.min(9e9, ...scan.parts.filter((p) => !p.floats && p.size > 0.06 * scan.parts.reduce((a, q) => a + q.size, 0)).map((p) => p.lo)), 0, 0.09) : 0;
  if (lift > 0.01) guess.push('How high the walls are. They are taller than in life, so that windows and doors fit');
  if (paint) real.push('The changes you made');
  if (!look && !sight && !(ownWall && ownRoof))
    (tags['building:colour'] || place.parts.some((p) => p.tags['building:colour']) ? real : guess).push(
      'Wall and roof colors' + (tags['building:colour'] ? ', softened a little' : ''),
    );
  // a measured place is stretched only when it is very low
  if (scan && S * R < 1.05) laser.push('Proportions. It is as tall for its width as in life');
  else
    guess.push(
      tall
        ? `Proportions. For its width, the real one is ${(1 / (S * R)).toFixed(1)} times taller`
        : `Proportions. Everything is ${(S * R).toFixed(1)} times taller than life`,
    );
  const G = 0.03; // ground level
  const clip = (r, rad) => {
    let o = r;
    for (let k = 0; k < 40 && o.length; k++) {
      const a = (k / 40) * 6.28319,
        cx = Math.cos(a),
        cz = Math.sin(a),
        d = (p) => p[0] * cx + p[1] * cz - rad,
        n = [];
      o.forEach((p, i) => {
        const q = o[(i + 1) % o.length],
          u = d(p),
          v = d(q);
        if (u <= 0) n.push(p);
        if ((u < 0 && v > 0) || (u > 0 && v < 0)) {
          const t = u / (u - v);
          n.push([mix(p[0], q[0], t), mix(p[1], q[1], t)]);
        }
      });
      o = n;
    }
    return o;
  };
  // slivers left over at the rim are dropped, and so is anything that would hide the front
  const whole = (b) => (b.full ?? Math.abs(area(b.rings[0]))) / R / R,
    nb = place.buildings
      .map((b) => ({
        full: whole(b),
        polys: TR(b.rings)
          .map((r) => clip(r, 0.93))
          .filter((r) => r.length > 2 && Math.abs(area(r)) > 0.004),
        tags: b.tags,
        ridge: b.ridge,
      }))
      .filter((b) => {
        const r = b.polys[0];
        if (!r) return false;
        const A = Math.abs(area(r)),
          P = r.reduce((s, p, i) => {
            const q = r[(i + 1) % r.length];
            return s + hyp(q[0] - p[0], q[1] - p[1]);
          }, 0),
          z = r.reduce((s, p) => s + p[1], 0) / r.length;
        return A > (sight ? 0.006 : 0.02) && A / P > (sight ? 0.02 : 0.028) && !(look?.type === 'house' && A < b.full * (b.ridge ? 0.4 : 0.62)) && !(z > (look ? 0.42 : 0.55));
      })
      // what the map draws inside a bowl is a stand or a roof of the stadium itself
      .filter((b) => !(bowl && inside([mainRings[0][0]], ...b.polys[0].reduce((c, p) => [c[0] + p[0] / b.polys[0].length, c[1] + p[1] / b.polys[0].length], [0, 0]))));

  const metres = (x, z) => [R * (x * cy + z * sy), R * (x * sy - z * cy)];
  for (const v of vols) {
    const W = v.W;
    if (v.scan) {
      const s = v.scan,
        tan = (s.hi - s.lo) / Math.sqrt(s.size);
      // in a stadium, a piece that climbs from the field is a stand of seats
      v.seats = !!bowl && !s.floats && s.hi - s.lo > 3 && tan > 0.05 && s.lo < 0.6 * top;
      measured(v, { Field, G, S, R, lift, metres, seats: v.seats });
      continue;
    }
    if (W < 0.075 && v.under && !v.shell) {
      // finials: far too thin for fingers, so make them chunky
      const k = 1.9,
        kv = 1.45,
        b = G + v.under.H * S,
        mid = b + ((v.H + (v.min ?? v.under.H)) / 2 - v.under.H) * S * kv,
        ball = crafted && v.polys[0][0].length > 6,
        hh = ball ? 0.03 : Math.max(0.0105, ((v.H - (v.min ?? v.under.H)) * S * kv) / 2);
      v.tiny = true;
      v.y0 = mid - hh;
      v.y1 = mid + hh;
      const c = v.under.mid;
      v.polys = v.polys.map((p) =>
        p.map((r) => {
          const m = v.mid;
          if (ball) {
            const q = Math.max(0.026, hyp(r[0][0] - m[0], r[0][1] - m[1]) * 1.5);
            return Array.from({ length: 16 }, (_, i) => [c[0] + Math.cos(i * 0.3927) * q, c[1] + Math.sin(i * 0.3927) * q]);
          }
          const zx = Math.max(...r.map((q) => Math.abs(q[0] - m[0]))),
            zz = Math.max(...r.map((q) => Math.abs(q[1] - m[1]))),
            L = Math.max(zx, zz) * k,
            t = 0.0105; // keep the long side, thicken the short one
          const ax = r
              .map((q, i) => [r[(i + 1) % r.length][0] - q[0], r[(i + 1) % r.length][1] - q[1]])
              .sort((a, b) => hyp(...b) - hyp(...a))[0],
            l = hyp(...ax),
            u = [ax[0] / l, ax[1] / l],
            hl = Math.max((l / 2) * k, t);
          return [
            [1, 1],
            [1, -1],
            [-1, -1],
            [-1, 1],
          ].map(([i, j]) => [
            c[0] + (m[0] - c[0]) * 0.5 + u[0] * hl * i - u[1] * t * j,
            c[1] + (m[1] - c[1]) * 0.5 + u[1] * hl * i + u[0] * t * j,
          ]);
        }),
      );
    } else {
      v.y0 = G + Math.max(0, (v.min || 0) - 0.6) * S - 0.01;
      // the floor under measured pieces is a low step, however large the building is molded: the band of stone at its foot hides its side
      v.y1 = G + (scan && v.main ? Math.min(v.H * S, 0.024) : v.H * S);
      if (!crafted && !v.main && v.y1 - v.y0 < 0.036) {
        const m = (v.y0 + v.y1) / 2;
        v.y0 = m - 0.018;
        v.y1 = m + 0.018;
      }
    }
    const s = v.tags['roof:shape'];
    v.roof = /^(dome|onion|hipped|half-hipped|pyramidal|gabled|gambrel|mansard|round|cone|skillion|flat)$/.test(s)
      ? s
      : v.tiny
        ? 'none'
        : v.main && !s && !kiosk && !v.tags['roof:levels'] && (old || type === 'house')
          ? place.parts.length || scan
            ? 'flat'
            : 'hipped'
          : v.tags['roof:levels'] > 0
            ? 'hipped'
            : 'flat';
    const f = (v.f = new Field(v.polys, 0.007, 0.12, v.tiny ? 0.002 : 0.011));
    if (v.roof === 'dome' && v.under && !v.under.main && !v.tiny && v.y1 - v.y0 < 0.25) {
      for (let i = 0; i < f.g.length; i++) f.g[i] -= 0.01;
      f.min -= 0.01;
    }
    // a roof as high as its building: a glass pyramid, a tent. It is all roof, so it keeps its full height
    const tent = !crafted && !v.shell && allRoof({ ...v.tags, height: v.H, min_height: v.min });
    v.rise = v.roof === 'flat' || v.roof === 'none' ? 0 : clamp((v.rH || 3) * S, 0.06, v.shell || tent ? 1.1 : v.roof === 'dome' ? (0.9 * W) / 2 + 0.05 : 0.34);
    if (/dome/.test(v.roof) && !v.shell) v.rise = Math.max(v.rise, -f.min * 0.92);
    // one plane that falls toward a compass direction. The legs of the Eiffel Tower are mapped this way, so it can be as tall as the map says
    const falls = !crafted && v.roof === 'skillion' && v.rH ? num(v.tags['roof:direction']) : null;
    if (falls != null) v.rise = v.rH * S;
    // where a tall roof is cut short, the wall goes up to meet it. Nothing on top may float
    const roofTall = v.rH ? (crafted ? v.rH * S : Math.min(v.rH * S, v.rise)) : 0;
    if (v.rise) v.y1 = Math.max(v.y0 + (v.under || tent ? 0.02 : 0.13), v.H * S + G - roofTall);
    const ring = v.polys[0][0],
      n = ring.length,
      sgn = area(ring) > 0 ? 1 : -1;
    // eaves: walls that touch a neighbour, and the short ends of a gabled roof, carry no slope
    const ed = ring.map((a, i) => {
      const b = ring[(i + 1) % n],
        L = hyp(b[0] - a[0], b[1] - a[1]),
        N = [(sgn * (b[1] - a[1])) / L, (-sgn * (b[0] - a[0])) / L];
      return { a, b, L, N, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    });
    const convex = (i) => {
        const p = ed[(i + n - 1) % n],
          q = ed[i];
        return p.N[0] * (q.b[0] - q.a[0]) + p.N[1] * (q.b[1] - q.a[1]) < -0.5 * q.L;
      },
      short = 2.1 * -f.min;
    ed.forEach((e, i) => {
      e.party = nb.some((q) => inside(q.polys, e.m[0] + e.N[0] * 0.03, e.m[1] + e.N[1] * 0.03));
      e.gable =
        e.party || (/gabled|gambrel|round/.test(v.roof) && e.L < short * 1.12 && convex(i) && convex((i + 1) % n) && W > short * 1.05);
    });
    if (v.shell) ed.forEach((e, i) => (e.gable = v.inner.has(i) || v.open.has(i)));
    if (ed.every((e) => e.gable)) ed.forEach((e) => (e.gable = false));
    v.ed = ed;
    if (v.rise) {
      // the pieces of one shell share their eaves, so their surfaces meet
      const ev = v.shell ? v.shell.parts.flatMap((u) => u.polys[0][0].map((a, i, r) => ({ a, b: r[(i + 1) % r.length], skip: u.inner.has(i) || u.open.has(i) })).filter((e) => !e.skip)) : ed.filter((e) => !e.gable);
      v.e = new Field(
        v.polys,
        0.007,
        0.12,
        0.008,
        ev.map((e) => [e.a, e.b]),
      );
      let m = 0;
      for (let j = 0; j < v.e.nz; j++)
        for (let i = 0; i < v.e.nx; i++) {
          const x = v.e.x0 + i * 0.007,
            z = v.e.z0 + j * 0.007;
          if (f.at(x, z) < 0) m = Math.max(m, v.e.g[j * v.e.nx + i]);
        }
      v.in = m;
      const D = v.rise,
        t0 = v.roof;
      v.prof = (x, z) => {
        const F_ = f.at(x, z),
          E_ = v.e.at(x, z),
          q = clamp((F_ < 0 || E_ > F_ + 0.006 ? E_ : -F_) / m, -0.5, 1);
        if (/dome|onion|round/.test(t0)) return D * Math.sqrt(Math.max(0, 1 - (1 - Math.max(q, 0)) ** 2)) + (q < 0 ? q * D * 2 : 0);
        if (/mansard|gambrel/.test(t0)) return D * (q < 0.3 ? (q / 0.3) * 0.68 : 0.68 + ((q - 0.3) / 0.7) * 0.32);
        return D * q;
      };
      if (falls != null) {
        const a = (falls * Math.PI) / 180,
          o = T([0, 0]),
          t = T([Math.sin(a), Math.cos(a)]),
          l = hyp(t[0] - o[0], t[1] - o[1]),
          along = (x, z) => (x * (t[0] - o[0]) + z * (t[1] - o[1])) / l,
          at = ring.map((q) => along(...q)),
          low = Math.max(...at);
        v.in = low - Math.min(...at);
        v.steep = Math.cos(Math.atan(D / v.in));
        // a stand of seats climbs in rows
        const rows = v.stand ? clamp(Math.round(D / 0.036), 3, 8) : 0;
        v.prof = (x, z) => {
          const t = clamp((low - along(x, z)) / v.in, 0, 1);
          return D * (rows ? stair(t * rows) / rows : t);
        };
      }
    }
    {
      const r = v.polys[0][0],
        d = r.map((p) => hyp(p[0] - v.mid[0], p[1] - v.mid[1])),
        m = d.reduce((a, b) => a + b, 0) / d.length;
      if (v.roof === 'dome' && !v.shell && r.length > 7 && d.every((q) => Math.abs(q - m) < m * 0.17)) {
        v.round = m + (v.under && !v.under.main && v.y1 - v.y0 < 0.25 ? 0.012 : 0.004);
        v.rise = Math.max(v.rise, v.round * (v.round < 0.09 ? 1.15 : 0.95));
        const R0 = v.round,
          D = v.rise;
        v.prof = (x, z) => D * Math.sqrt(Math.max(0, 1 - ((x - v.mid[0]) ** 2 + (z - v.mid[1]) ** 2) / (R0 * R0)));
      }
    }
    v.top = (x, z) => (f.at(x, z) < 0 ? v.y1 + (v.prof ? v.prof(x, z) : 0) : -1);
    if (drawn && v.main) {
      // the wall stays a ring. The field lies in its hole, mown in stripes across its long side
      const hole = new Field([[field]], 0.007, 0.12, 0.006),
        c = field.reduce((s, p) => [s[0] + p[0] / field.length, s[1] + p[1] / field.length], [0, 0]),
        [xx, xz, zz] = field.reduce((s, p) => [s[0] + (p[0] - c[0]) ** 2, s[1] + (p[0] - c[0]) * (p[1] - c[1]), s[2] + (p[1] - c[1]) ** 2], [0, 0, 0]),
        a = 0.5 * Math.atan2(2 * xz, xx - zz);
      v.pitch = {
        yF: G + 0.022,
        box: hole.box,
        at: (x, z) => hole.at(x, z) + 0.004,
        stripe: clamp(-hole.min / 4.5, 0.035, 0.09),
        along: (x, z) => (x - c[0]) * Math.cos(a) + (z - c[1]) * Math.sin(a),
      };
    }
    if (bowl && v.main && !drawn) {
      // a rim, tiers of seats that step down from it, and the field in the middle
      const m = -f.min,
        rimW = Math.max(0.022, 0.09 * m),
        dF = 0.58 * m,
        yF = G + 0.022,
        n = clamp(Math.round((v.y1 - yF) / 0.045), 3, 7),
        // the long side of the outline: the field is mown in stripes across it
        c = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]),
        [xx, xz, zz] = ring.reduce((s, p) => [s[0] + (p[0] - c[0]) ** 2, s[1] + (p[0] - c[0]) * (p[1] - c[1]), s[2] + (p[1] - c[1]) ** 2], [0, 0, 0]),
        a = 0.5 * Math.atan2(2 * xz, xx - zz),
        seat = (x, z) => yF + ((v.y1 - 0.03 - yF) * stair(clamp((dF + f.at(x, z)) / (dF - rimW), 0, 1) * n)) / n;
      v.bowl = {
        rimW,
        dF,
        yF,
        seat,
        top: (x, z) => (-f.at(x, z) < rimW ? v.y1 : seat(x, z)),
      };
      v.pitch = {
        yF,
        box: f.box,
        at: (x, z) => dF - 0.004 + f.at(x, z),
        stripe: clamp((m - dF) / 4.5, 0.035, 0.09),
        along: (x, z) => (x - c[0]) * Math.cos(a) + (z - c[1]) * Math.sin(a),
      };
      v.top = (x, z) => (f.at(x, z) < 0 ? v.bowl.top(x, z) : -1);
    }
  }
  for (const g of sails) {
    // one curve for the whole shell: steep at the eaves, and still climbing at the ridge, so the two halves meet in a point
    const m = Math.max(...g.parts.map((v) => v.in)),
      D = Math.max(...g.parts.map((v) => v.rise)),
      c = g.parts.some((v) => v.inner.size) ? 1.5 : 1,
      arc = (q) => Math.sqrt(Math.max(0, c * c - (c - q) ** 2) / (2 * c - 1));
    for (const v of g.parts) Object.assign(v, { in: m, rise: D, prof: (x, z) => D * arc(clamp(v.e.at(x, z) / m, 0, 1)) });
  }
  if (look) {
  } else if (vols.some((v) => v.tags['roof:shape']) && !place.parts.length) real.push(`Roof type: ${tags['roof:shape']}`);
  else if (!scan && !sight && !vols.some((v) => v.tags['roof:shape'])) guess.push('Roof shape');

  // ---------- slab and ground ----------
  const SL = 0.205,
    rim = (x, y, z) => {
      const r = hyp(x, z),
        a = Math.atan2(x, z);
      return (
        extrude(
          r - 1.0 - noise(Math.cos(a) * 2.2, 3, Math.sin(a) * 2.2) * 0.016 - noise(Math.cos(a) * 6, y * 6, Math.sin(a) * 6) * 0.006,
          y + SL / 2,
          SL / 2,
          0.042,
        ) + lumps(x, y, z)
      );
    };
  let nSteps = 0;
  const green = place.areas.filter((a) => a.kind === 'green'),
    density = place.buildings.reduce((s, b) => s + Math.abs(area(b.rings[0])), 0) / (Math.PI * R * R),
    plazas = place.areas.filter((a) => a.kind === 'plaza');
  const paved = look
    ? !(look.type === 'house' || (look.garden || []).includes('lawn'))
    : place.ground
      ? place.ground !== 'green'
      : density > 0.12 || plazas.length > 0 || kiosk || diner || market;
  let back = null;
  // no words at all is better than empty boxes, when the font lacks a script
  const label = (txt, size, at, flip) => {
    const out = [];
    if (!font) return out;
    const sc = size / font.unitsPerEm;
    let x = 0;
    const gl = [];
    const gone = (t) => font.stringToGlyphs(t).some((g) => !g.index);
    if (gone(txt)) txt = txt.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (gone(txt)) return out;
    const G_ = font.stringToGlyphs(txt);
    G_.forEach((g, i) => {
      const k = i < G_.length - 1 ? font.getKerningValue(g, G_[i + 1]) : 0,
        rs = [];
      let r = [],
        cx = 0,
        cy_ = 0;
      for (const c of g.commands) {
        const P = (u, v) => {
          r.push([u * sc, v * sc]);
          cx = u;
          cy_ = v;
        };
        if (c.type === 'M') {
          r = [];
          rs.push(r);
          P(c.x, c.y);
        } else if (c.type === 'L') P(c.x, c.y);
        else if (c.type === 'Q') {
          const a = cx,
            b = cy_;
          for (let t = 1; t <= 6; t++) {
            const s = t / 6;
            P((1 - s) ** 2 * a + 2 * s * (1 - s) * c.x1 + s * s * c.x, (1 - s) ** 2 * b + 2 * s * (1 - s) * c.y1 + s * s * c.y);
          }
        } else if (c.type === 'C') {
          const a = cx,
            b = cy_;
          for (let t = 1; t <= 6; t++) {
            const s = t / 6,
              q = 1 - s;
            P(
              q ** 3 * a + 3 * q * q * s * c.x1 + 3 * q * s * s * c.x2 + s ** 3 * c.x,
              q ** 3 * b + 3 * q * q * s * c.y1 + 3 * q * s * s * c.y2 + s ** 3 * c.y,
            );
          }
        }
      }
      gl.push({ x, rs: rs.filter((r) => r.length > 2) });
      x += (g.advanceWidth + k) * sc * 1.04;
    });
    return gl.map((g) => ({ ...g, x: g.x - x / 2, w: x }));
  };
  let size = 0.15,
    L_ = label(name || '', size);
  if (L_[0]?.w > 1.95) {
    size *= 1.95 / L_[0].w;
    L_ = label(name, size);
  }
  const coord = !(stamp || crafted)
      ? ''
      : `${Math.abs(place.lat).toFixed(4)}° ${place.lat < 0 ? 'S' : 'N'}   ${Math.abs(place.lon).toFixed(4)}° ${place.lon < 0 ? 'W' : 'E'}`,
    B_ = label(coord, 0.078);
  const bf = B_.length ? new Field([B_.flatMap((g) => g.rs.map((r) => r.map(([x, y]) => [x + g.x, y])))], 0.0035, 0.02, 0) : null;
  // coordinates are pressed into the back of the slab
  const slabF = (x, y, z) => {
    let d = rim(x, y, z);
    if (bf && z < -0.3) {
      const u = Math.atan2(-x, -z),
        t = bf.at(u, -(y + SL / 2 + 0.028));
      if (t < 0.03) d = smax(d, -Math.max(t - 0.001, 1.0 - 0.016 - hyp(x, z)), 0.006);
    }
    return d;
  };
  add('slab', mesh(slabF, [-1.06, -SL - 0.02, -1.06, 1.06, 0.02, 1.06], 0.0088), slab, { stage: 1, pivot: [0, -SL, 0] });
  L_.forEach((g, i) => {
    if (!g.rs.length) return;
    const F = new Field([g.rs], 0.0028, 0.02, 0),
      [a, b, c, d] = F.box,
      D = 0.017;
    const m = mesh(
        (x, y, z) => extrude(F.at(x, -y) + 0.0012, z, D, 0.009) + lumps(x + i, y, z) * 0.35,
        [a - 0.02, -d - 0.02, -D - 0.01, c + 0.02, -b + 0.02, D + 0.01],
        0.0046,
      ),
      mid = (a + c) / 2 + g.x,
      by = -SL / 2 - size * 0.33;
    const o = { pos: new Float32Array(m.pos.length), nrm: new Float32Array(m.pos.length), idx: m.idx };
    for (let q = 0; q < m.pos.length; q += 3) {
      const u = (m.pos[q] + g.x) / 1.0,
        r = 1.006 + m.pos[q + 2] + 0.004,
        sn = Math.sin(u),
        cs = Math.cos(u);
      o.pos[q] = r * sn;
      o.pos[q + 1] = m.pos[q + 1] + by;
      o.pos[q + 2] = r * cs;
      const nx = m.nrm[q],
        nz = m.nrm[q + 2];
      o.nrm[q] = nx * cs + nz * sn;
      o.nrm[q + 1] = m.nrm[q + 1];
      o.nrm[q + 2] = nz * cs - nx * sn;
    }
    add('letter', o, PAL.trim, { stage: 9, order: i, pivot: [Math.sin(mid), by + size * 0.3, Math.cos(mid)] });
  });
  add(
    'ground',
    mesh(
      (x, y, z) => {
        const r = hyp(x, z),
          a = Math.atan2(x, z);
        return extrude(r - 0.972 - noise(Math.cos(a) * 4, 9, Math.sin(a) * 4) * 0.016, y - 0.002, 0.026, 0.02) + lumps(x, y, z, 3) * 1.3;
      },
      [-1.02, -0.04, -1.02, 1.02, 0.06, 1.02],
      0.0135,
    ),
    paved ? PAL.pave : PAL.grass,
    { stage: 2, pivot: [0, 0, 0] },
  );
  const inUnits = (a) => TR(a.rings),
    clear = (x, z, d) => vols.every((v) => v.f.at(x, z) > d) && nb.every((q) => !inside(q.polys, x, z)) && hyp(x, z) < 0.93 - d;
  const heroGap = (d, x, z) => d;
  const layer = (kind, color, y, h, o = {}) => {
    const as = place.areas.filter((a) => a.kind === kind);
    if (!as.length) return null;
    const f = new Field(as.map(inUnits), 0.01, 0.06, 0.014);
    add(kind, flat(f, 0.008, y, h, 0.01, o.extra), color, { stage: 3, order: o.order || 0, pivot: [0, 0.01, 0] });
    return f;
  };
  if ((paved || crafted) && plazas.length)
    layer('plaza', PAL.plaza, 0.036, 0.011, {
      extra: (d, x, y, z) => {
        const j = (u, o) => {
            const w = 0.115,
              k = Math.abs(((((u / w + o) % 1) + 1) % 1) - 0.5) * w;
            return k;
          },
          a = x * 0.8 + z * 0.6,
          b = z * 0.8 - x * 0.6,
          r = Math.floor(b / 0.115);
        return smax(d, 0.0052 - Math.min(j(b, 0.5), j(a, r & 1 ? 0.5 : 0)) - Math.max(0, 0.03 - y), 0.005);
      },
    });
  if (!crafted) layer('parking', PAL.asphalt, 0.037, 0.013);
  const greenF = layer('green', PAL.grass, 0.05, 0.014, { order: 1 });
  // a sports field with its white line, and the soft ground of a playground
  const kindOf = (kind) => place.areas.filter((a) => a.kind === 'green' && a.tags?.class === kind),
    fields = crafted ? [] : kindOf('pitch'),
    playgrounds = crafted ? [] : kindOf('playground');
  for (const a of fields) {
    const f = new Field([inUnits(a)], 0.01, 0.06, 0.014);
    if (f.min > -0.035) continue;
    add('field', flat(f, 0.045, 0.058, 0.012, 0.006), PAL.field, { stage: 3, order: 1.2, pivot: [0, 0.01, 0] });
    add('line', flat({ box: f.box, at: (x, z) => Math.abs(f.at(x, z) + 0.022) - 0.0055 }, 0.05, 0.066, 0.009, 0.004), PAL.trim, {
      stage: 3,
      order: 1.4,
      pivot: [0, 0.01, 0],
    });
  }
  for (const a of playgrounds)
    add('playground', flat(new Field([inUnits(a)], 0.01, 0.06, 0.014), 0.045, 0.058, 0.012, 0.006), PAL.bark, {
      stage: 3,
      order: 1.2,
      pivot: [0, 0.01, 0],
    });
  layer('rock', PAL.rock, 0.05, 0.014);
  layer('steps', PAL.stone, 0.045, 0.014);
  layer('pier', PAL.pier, 0.05, 0.014);
  const waterF = layer('water', PAL.water, sight ? 0.042 : 0.034, 0.012, {
    order: 2,
    extra: (d, x, y, z) => d + Math.sin(x * 26 + z * 9 + noise(x * 4, 0, z * 4) * 5) * 0.0045,
  });
  const lineF = (rs, dw = 0, min = 0) => {
    let g = null;
    for (const r of rs) {
      const l = r.line.map(T),
        w = Math.max((r.width / R) * 0.5, min) + dw;
      for (let i = 1; i < l.length; i++) {
        const s = [l[i - 1], l[i], w];
        (g ||= []).push(s);
      }
    }
    return (
      g && {
        box: [-1, -1, 1, 1],
        at: (x, z) => {
          let d = 9;
          for (const [a, b, w] of g) {
            const q = segDist(x, z, a, b) - w;
            if (q < d) d = q;
          }
          return d;
        },
      }
    );
  };
  const stairs = place.roads.filter((r) => r.kind === 'steps'),
    forCars = (r) => !/rail|pedestrian|steps/.test(r.kind) && (r.width > 4 || (!crafted && r.kind === 'service')),
    cars = place.roads.filter(forCars),
    feet = place.roads.filter((r) => !forCars(r) && !/rail|steps/.test(r.kind)),
    rails = place.roads.filter((r) => r.kind === 'rail');
  if (cars.length) {
    const f = lineF(cars);
    add('road', flat(f, 0.008, 0.041, 0.015, 0.006), PAL.asphalt, { stage: 3, order: 2, pivot: [0, 0.01, 0] });
  }
  const footF = feet.length ? lineF(feet, 0, 0.018) : null;
  if (footF && (greenF || (!paved && !crafted)))
    add(
      'path',
      flat(!paved && !crafted ? footF : { box: footF.box, at: (x, z) => smax(footF.at(x, z), greenF.at(x, z) - 0.02, 0.01) }, 0.01, 0.058, 0.013, 0.006),
      PAL.path,
      { stage: 3, order: 3, pivot: [0, 0.01, 0] },
    );
  stairs.forEach((r) => {
    const l = r.line.map(T),
      a = l[0],
      b = l[l.length - 1],
      L = hyp(b[0] - a[0], b[1] - a[1]);
    if (L < 0.03) return;
    const w = clamp(r.width / R / 2, 0.045, 0.62),
      n = clamp(Math.round(L / 0.028), 3, 9),
      an = Math.atan2(b[0] - a[0], b[1] - a[1]),
      m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      LL = Math.max(L, n * 0.024);
    if (vols.some((v) => v.f.at(...m) < 0.015)) return;
    const g = mesh(
      (x, y, z) => {
        let d = 9;
        for (let k = 0; k < n; k++)
          d = Math.min(
            d,
            rbox(x, y - 0.008, z - ((k / n) * LL) / 2 + 0 * LL, w, 0.004 + 0.0085 * (k + 1) * 0.8, (LL / 2) * (1 - k / n) * 1.0, 0.0045),
          );
        const q = hyp(m[0] + x * Math.cos(an) + z * Math.sin(an), m[1] - x * Math.sin(an) + z * Math.cos(an));
        return smax(d + lumps(x, y, z) * 0.6, q - 0.945, 0.008);
      },
      [-w - 0.02, -0.01, -LL / 2 - 0.02, w + 0.02, 0.09, LL / 2 + 0.02],
      0.0085,
    );
    add('steps', put(g, [m[0], G, m[1]], an), PAL.stone, { stage: 3, order: 4 });
    nSteps++;
  });
  if (nSteps) real.push('Steps');
  if (rails.length) {
    const f = lineF(rails);
    add('rail', flat({ box: f.box, at: (x, z) => Math.abs(f.at(x, z) + 0.008) - 0.006 }, 0.02, 0.05, 0.009, 0.004), PAL.tar, {
      stage: 3,
      order: 4,
      pivot: [0, 0.01, 0],
    });
  }
  for (const r of cars) {
    if (r.width < 6) continue;
    const l = r.line.map(T);
    let gone = 0.05;
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1], l[i]],
        L = hyp(b[0] - a[0], b[1] - a[1]),
        an = Math.atan2(b[0] - a[0], b[1] - a[1]);
      for (; gone < L; gone += 0.12) {
        const x = mix(a[0], b[0], gone / L),
          z = mix(a[1], b[1], gone / L);
        if (hyp(x, z) < 0.9 && clear(x, z, 0.01))
          add(
            'dash',
            put(
              shape('dash', (x, y, z) => rbox(x, y, z, 0.0085, 0.006, 0.03, 0.005), [-0.02, -0.015, -0.04, 0.02, 0.015, 0.04], 0.0045),
              [x, 0.043, z],
              an + (rand() - 0.5) * 0.1,
            ),
            PAL.trim,
            { stage: 3, order: 5 + rand() * 0.5 },
          );
      }
      gone -= L;
    }
  }
  const streets = [...new Set(place.roads.map((r) => r.name).filter(Boolean))];
  if (place.roads.length) real.push(streets.length ? `Streets: ${streets.slice(0, 3).join(', ')}` : 'Paths');
  if (green.length) real.push('Green areas');
  if (plazas.length) real.push('The paved square');
  if (waterF) real.push('Water');

  // ---------- neighbours stay raw, unpainted clay ----------
  nb.forEach((b) => {
    b.h = clamp((HM(b.tags) ?? 11) * S * 0.62, 0.1, vols[0].y1 * 0.86);
  });
  let nbH = 0;
  nb.forEach((b, i) => {
    const H = HM(b.tags);
    if (H) nbH++;
    const h = look
        ? clamp((H ?? 7) * S * 0.4, 0.07, vols[0].y1 * (look.type === 'house' ? 0.3 : 0.5))
        : clamp((H ?? 11) * S * 0.62, 0.1, vols[0].y1 * 0.86),
      raw = rng(place.id + i).pick(PAL.raw);
    let f;
    const cut = new Field([b.polys], 0.009, 0.08, 0.012);
    if (-cut.min < (sight ? 0.02 : 0.03)) return;
    f = cut;
    const [a, c, d, e] = cut.box;
    // a home next door keeps its pitched roof: { how far from the ridge, 0 to 1 }
    const slope =
        look &&
        b.ridge &&
        (() => {
          const [px, pz] = T([b.ridge[0], b.ridge[1]]),
            [qx, qz] = T([b.ridge[0] + b.ridge[2], b.ridge[1] + b.ridge[3]]),
            l = hyp(qx - px, qz - pz),
            wide = b.ridge[4] / R;
          return wide > 0.03 && ((x, z) => Math.abs((x - px) * (qz - pz) - (z - pz) * (qx - px)) / l / wide);
        })(),
      peak = slope ? clamp((b.ridge[4] / R) * 0.62, 0.03, h * 0.8) : 0;
    // windows are just pressed in with a tool, in rows
    const fl = Math.max(1, Math.round(h / 0.105));
    add(
      'neighbour',
      mesh(
        (x, y, z) => {
          const p = f.at(x, z);
          if (slope) return smax(smax(p, (y - G - h - peak * (1 - slope(x, z))) * 0.8, 0.018), G - y, 0.006) + lumps(x, y, z, i) * 1.5;
          let q = extrude(p, y - G - h / 2 + 0.01, h / 2 + 0.01, 0.02);
          const lip = Math.abs(p + 0.026) - 0.0;
          q = smax(q, -extrude(p + 0.04, y - G - h, 0.014, 0.008), 0.012);
          return q + lumps(x, y, z, i) * 1.5;
        },
        [Math.max(a - 0.03, -1), G - 0.03, Math.max(c - 0.03, -1), Math.min(d + 0.03, 1), G + h + peak + 0.03, Math.min(e + 0.03, 1)],
        0.0112,
      ),
      raw,
      { stage: 4, order: Math.atan2(b.polys[0][0][1], b.polys[0][0][0]), neighbour: true },
    );
    const r = b.polys[0],
      sg = area(r) > 0 ? 1 : -1,
      rows = Math.max(1, Math.round((h - 0.03) / 0.1)),
      fh = (h - 0.045) / rows,
      ww = 0.0165,
      wh = clamp(fh * 0.29, 0.014, 0.03);
    r.forEach((p, j) => {
      const q = r[(j + 1) % r.length],
        L = hyp(q[0] - p[0], q[1] - p[1]);
      if (L < 0.1) return;
      const N = [(sg * (q[1] - p[1])) / L, (-sg * (q[0] - p[0])) / L],
        n = Math.floor((L - 0.03) / 0.085);
      for (let k = 0; k < n; k++) {
        const t = (0.015 + ((k + 0.5) * (L - 0.03)) / n) / L,
          x = mix(p[0], q[0], t),
          z = mix(p[1], q[1], t),
          ox = x + N[0] * 0.03,
          oz = z + N[1] * 0.03;
        if (hyp(x, z) > 0.92 || nb.some((o) => inside(o.polys, ox, oz)) || mainRings.some((o) => inside(o, ox, oz))) continue;
        for (let m = 0; m < rows; m++)
          add(
            'nbwin',
            put(
              shape(
                'nw' + wh.toFixed(3),
                (X, Y, Z) => extrude(Math.max(Math.abs(X) - ww, Math.abs(Y) - wh), Z, 0.009, 0.006) + lumps(X, Y, Z) * 0.4,
                [-0.03, -0.05, -0.02, 0.03, 0.05, 0.02],
                0.0062,
              ),
              [x, G + 0.012 + (m + 0.5) * fh, z],
              Math.atan2(N[0], N[1]),
            ),
            '#a8937f',
            { stage: 4, order: 4 + rand() * 0.6 },
          );
      }
    });
  });
  if (nb.length) real.push(`${nb.length} neighbor building${nb.length > 1 ? 's' : ''}, shown lower and in plain clay`);

  // ---------- hero meshes ----------
  const solid = (v, h) => {
    const [a, b, c, d] = v.f.box,
      o = 0.05;
    return [a - o, v.y0 - 0.02, b - o, c + o, v.y1 + (v.rise || 0) + 0.05, d + o];
  };
  const topAt = (x, z, skip) => Math.max(G, ...vols.filter((u) => u !== skip && !u.tiny).map((u) => u.top(x, z)));
  vols.sort((a, b) => a.y0 - b.y0 || a.y1 - b.y1);
  // a height above every mapped part is nearly always a mast
  {
    const m = vols.find((v) => v.mast),
      t = vols.filter((v) => !v.tiny).sort((a, b) => b.y1 + (b.rise || 0) - a.y1 - (a.rise || 0))[0],
      y0 = t && t.y1 + (t.rise || 0) - 0.02,
      y1 = m && G + m.mast * S;
    if (m && y1 - y0 > 0.05)
      add(
        'finial',
        mesh(
          (x, y, z) =>
            capsule(x - t.mid[0], y, z - t.mid[1], [0, y0, 0], [0, y1, 0], mix(0.017, 0.007, clamp((y - y0) / (y1 - y0), 0, 1))) +
            lumps(x, y, z) * 0.4,
          [t.mid[0] - 0.04, y0 - 0.03, t.mid[1] - 0.04, t.mid[0] + 0.04, y1 + 0.03, t.mid[1] + 0.04],
          0.006,
        ),
        PAL.trim,
        { stage: 8, order: 9 },
      );
  }
  // the measured pieces that stand close to a piece
  const closeTo = (v) => {
    const [a, b, c, d] = v.f.box;
    return vols.filter((u) => u !== v && u.scan && !u.scan.floats && u.f.box[0] < c + 0.07 && u.f.box[2] > a - 0.07 && u.f.box[1] < d + 0.07 && u.f.box[3] > b - 0.07);
  };
  // A narrow piece that stands on the roofs around it is a part of the roof: a lantern over a hall, a raised ridge. It is all roof
  if (!look)
    for (const v of vols) {
      if (!v.scan || v.scan.floats || v.seats) continue;
      const close = closeTo(v),
        ring = v.polys[0][0],
        // how much of its outline, by length, lies against another piece
        held = ring.reduce(
          (t, p, k) => {
            const q = ring[(k + 1) % ring.length],
              m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2],
              g = v.f.grad(...m),
              l = hyp(q[0] - p[0], q[1] - p[1]);
            return [t[0] + (close.some((u) => u.top(m[0] + g[0] * 0.02, m[1] + g[1] * 0.02) > G) ? l : 0), t[1] + l];
          },
          [0, 0],
        );
      v.strip = -v.f.min < 0.035 && held[0] > 0.6 * held[1];
    }
  if (!look && !sight)
    vols.forEach((v, i) => {
      if (v.scan) {
        // a steep top is a house roof: it gets the roof color and hangs over the walls a little
        const house = /^(house|church)$/.test(styled ? styled.type : type) || v.pitched > 0.45,
          solid = !v.scan.floats && !v.seats,
          lid = !!v.strip,
          // Two raised strips that touch are one roof: neither is wall where it lies in the other
          close = closeTo(v).filter((u) => !(lid && u.strip));
        v.look = {
          wall: lid ? ownRoof || roofC : ownWall || (v.scan.floats ? SHELL : wallC),
          // with a look card, a flat roof has the color of the roof too
          top: lid ? null : v.seats ? seats() : ownRoof || (house || (styled && solid) ? roofC : null),
          seats: v.seats,
          // A narrow piece gets narrow eaves. One that is narrower still is a ledge on a wall: a roof that hung over it would be a
          // loose flap across the windows beside it
          over: house && solid && !lid && -v.f.min > NARROW ? clamp(-v.f.min * 0.3, 0.006, 0.024) : 0,
          rows: styled?.wall?.material,
          rim: tone(styled?.roof?.cornice?.color),
          windows: !v.seats && !bowl && !lid,
          // the look card tells the kind of window: a school has wide ones
          wide: (styled?.front || []).some((row) => /W/.test(row)),
          lid,
          under: ownWall || wallC,
        };
        sculpt(v, i, v.look, {
          add,
          mesh,
          put,
          shape,
          trim: trimC,
          st: { stage: 5, order: i },
          T,
          S,
          G,
          R,
          turn: yaw + scan.parts[0].grid.turn,
          beside: (x, z) => close.reduce((t, u) => Math.max(t, u.top(x, z)), G),
          near: (x, z) =>
            close.reduce(
              (t, u) => {
                const d = u.f.at(x, z);
                return d < t[0] ? [d, u.high(x, z)] : t;
              },
              [1, G],
            ),
        });
        return;
      }
      const t = v.tags,
        w = scan && v.main ? PAL.stone : (!v.tiny && ownWall) || clayify(t['building:colour']) || (v.canopy ? SHELL : wallC),
        glassy = !crafted && /glass/.test(t['roof:material'] || '') && !ownRoof && !t['roof:colour'] && v.roof !== 'flat',
        rc = (!v.tiny && ownRoof) || clayify(t['roof:colour']) || (v.roof === 'flat' ? null : v.stand ? seats() : glassy ? GLASSY : roofC),
        gold = /gold/.test(t['building:material'] || ''),
        st = { stage: 5, order: i };
      if (v.shell) {
        // one lump of clay under the curve, cut off straight where the shell is open. It reaches a little over its outline, so the halves of a shell close up
        const k = Math.cos(Math.atan(v.rise / v.in)),
          over = Math.max(0.004, 0.75 / R),
          lump = (x, y, z, down, out) => smax(smax((y - v.y1 - v.prof(x, z)) * k + down, v.f.at(x, z) - over - out, 0.012), v.y1 - 0.014 - y, 0.01);
        add('roof', mesh((x, y, z) => lump(x, y, z, 0, 0) + lumps(x, y, z, i), solid(v), 0.0095), ownRoof || clayify(t['roof:colour']) || SHELL, { ...st, stage: 6, gloss: 0.2 });
        if (v.open.size) {
          // a sheet of glass closes the open end. The clay of the shell stays in view all around it
          const mouth = new Field(v.polys, 0.007, 0.12, 0, [...v.open].map((n) => [v.ed[n].a, v.ed[n].b]));
          add('pane', mesh((x, y, z) => smax(lump(x, y, z, 0.02, 0.006), mouth.at(x, z) - 0.014, 0.004) + lumps(x, y, z, i) * 0.5, solid(v), 0.008), PAL.glass, {
            ...st,
            stage: 7,
            gloss: 0.55,
          });
        }
        return;
      }
      if (v.tiny) {
        add(
          'finial',
          mesh(
            (x, y, z) =>
              extrude(v.f.at(x, z), y - (v.y0 + v.y1) / 2, (v.y1 - v.y0) / 2, crafted && v.polys[0][0].length > 6 ? 0.024 : 0.007) +
              lumps(x, y, z) * 0.3,
            solid(v),
            0.0045,
          ),
          gold ? PAL.gold : w,
          { ...st, stage: 8, order: v.y0, gloss: gold ? 1 : 0 },
        );
        return;
      }
      const h = (v.y1 - v.y0) / 2,
        my = (v.y1 + v.y0) / 2,
        cor = v.y1 - 0.02,
        mon = monument && v.main;
      if (!(v.roof === 'dome' && h < 0.03))
        add(
          'wall',
          mesh(
            (x, y, z) => {
              const p = v.f.at(x, z);
              let q = extrude(p, y - my, h, 0.017);
              if (v.rise && v.roof !== 'dome' && y > v.y1 - 0.05)
                q = Math.min(q, smax(smax(p, (y - v.y1 - v.prof(x, z) + 0.03) * Math.min(0.75, v.steep || 1), 0.01), v.y1 - 0.05 - y, 0.01));
              if (v.bowl) q = smax(q, (y - v.bowl.top(x, z)) * 0.7, 0.006);
              return q + lumps(x, y, z, i);
            },
            solid(v),
            0.0108,
          ),
          w,
          st,
        );
      // trim coils follow whatever outline the map gives
      const coil =
          (y, off, r, sq = 1) =>
          (x, Y, z) =>
            hyp(v.f.at(x, z) - off, (Y - y) * sq) - r + lumps(x, Y, z, i) * 0.5,
        [a, b, c, d] = v.f.box,
        band = (y, r) => [a - 0.05, y - r - 0.02, b - 0.05, c + 0.05, y + r + 0.02, d + 0.05];
      const bare = -v.f.min < 0.035,
        tc = w === PAL.trim || w === '#f6ecdb' ? '#e6d2ae' : PAL.trim;
      // the floor under measured pieces is a low step of stone, with no rim
      if ((v.roof !== 'dome' || v.f.min < -0.09) && !bare && !diner && !scan)
        add(
          'trim',
          mesh(coil(cor + (v.rise ? 0 : 0.012), mon && v.rise ? 0.026 : 0.007, v.rise ? 0.013 : 0.0165), band(cor, 0.03), 0.0082),
          tc,
          { ...st, stage: 6, order: i + 1.2 },
        );
      if (v.main)
        add(
          'plinth',
          mesh(
            (x, y, z) => {
              let p = v.f.at(x, z),
                q = 1e9;
              const n = mon ? 3 : 1;
              for (let k = 0; k < n; k++)
                q = Math.min(q, extrude(p - 0.012 - (n - 1 - k) * 0.021, y - G - 0.011 - k * 0.017, 0.0125, 0.006));
              return q + lumps(x, y, z) * 0.6;
            },
            [a - 0.1, G - 0.02, b - 0.1, c + 0.1, G + (mon ? 0.075 : 0.035), d + 0.1],
            0.0085,
          ),
          PAL.stone,
          { ...st, order: -1 },
        );
      if (diner) {
        add(
          'roof',
          mesh(
            (x, y, z) => extrude(v.f.at(x, z) - 0.05, y - v.y1 - 0.012, 0.02, 0.013) + lumps(x, y, z),
            [a - 0.1, v.y1 - 0.03, b - 0.1, c + 0.1, v.y1 + 0.06, d + 0.1],
            0.0095,
          ),
          rc || roofC,
          { ...st, stage: 6 },
        );
        add(
          'roof',
          mesh(
            (x, y, z) => extrude(v.f.at(x, z) - 0.03, y - v.y1 - 0.036, 0.012, 0.009) + lumps(x, y, z),
            [a - 0.1, v.y1, b - 0.1, c + 0.1, v.y1 + 0.08, d + 0.1],
            0.0095,
          ),
          PAL.trim,
          { ...st, stage: 6, order: i + 0.5 },
        );
        return;
      }
      if (v.bowl) {
        const B = v.bowl,
          [a, b, c, d] = v.f.box;
        add(
          'seats',
          mesh(
            (x, y, z) => {
              const D = -v.f.at(x, z);
              // the seats reach into the rim, so the rim alone makes the step down to them
              return smax(smax(Math.max(B.rimW - 0.014 - D, D - B.dF), (y - B.seat(x, z) - 0.006) * 0.7, 0.004), B.yF - 0.012 - y, 0.004) + lumps(x, y, z, i) * 0.5;
            },
            solid(v),
            0.0095,
          ),
          seats(),
          { ...st, stage: 6, order: i + 0.5 },
        );
      }
      if (v.pitch) {
        const F = v.pitch,
          [a, b, c, d] = F.box;
        PITCH.forEach((col, k) =>
          add(
            'field',
            mesh(
              (x, y, z) =>
                smax(
                  smax(F.at(x, z), Math.abs(y - F.yF - 0.004) - 0.008, 0.004),
                  (k ? 1 : -1) * Math.sin((Math.PI * F.along(x, z)) / F.stripe) * (F.stripe / Math.PI),
                  0.004,
                ) +
                lumps(x, y, z) * 0.4,
              [a, F.yF - 0.02, b, c, F.yF + 0.03, d],
              0.0095,
            ),
            col,
            { ...st, stage: 7, order: i + 0.6 + k * 0.1 },
          ),
        );
        if (v.bowl) return;
      }
      if (v.roof === 'flat') {
        if (rc)
          add(
            'roof',
            mesh((x, y, z) => extrude(v.f.at(x, z) + 0.012, y - v.y1 - 0.004, 0.014, 0.01) + lumps(x, y, z) * 1.2, band(v.y1, 0.03), 0.011),
            rc,
            { ...st, stage: 6 },
          );
        return;
      }
      const over = v.roof === 'dome' ? 0.004 : mon ? 0.04 : 0.02,
        dome = /dome|onion/.test(v.roof),
        slope = Math.cos(Math.atan(v.rise / v.in)),
        cx = v.mid[0],
        cz = v.mid[1];
      add(
        'roof',
        mesh(
          (x, y, z) => {
            if (v.round) {
              const X = x - cx,
                Y = y - v.y1,
                Z = z - cz,
                a = v.round,
                b = v.rise,
                k0 = hyp(X / a, Y / b, Z / a),
                k1 = hyp(X / a / a, Y / b / b, Z / a / a) || 1,
                q = (k0 * (k0 - 1)) / k1,
                rib = a > 0.1 ? Math.cos(Math.atan2(X, Z) * 14) * 0.0036 * smooth(0.03, 0.08, hyp(X, Z)) : 0;
              return smax(q + rib, v.y1 - 0.012 - y, 0.012) + lumps(x, y, z, i) * (a > 0.1 ? 1 : 0.6);
            }
            const p = v.f.at(x, z) - over;
            let pr = v.prof(x, z);
            let q = (y - v.y1 - pr) * (dome ? clamp(0.35 + 0.65 * (-p / v.in), 0.35, 1) : slope);
            if (dome)
              q += Math.cos(Math.atan2(x - cx, z - cz) * (W_(v) > 0.25 ? 14 : 9)) * 0.0035 * smooth(0.02, 0.06, hyp(x - cx, z - cz));
            else {
              const k = ((((y - v.y1) / 0.036) % 1) + 1) % 1;
              q += (k - 0.5) * 0.0085;
            }
            return smax(smax(q, p, 0.022), dome ? v.y1 - 0.012 - y : -q - 0.04, 0.012) + lumps(x, y, z, i);
          },
          solid(v),
          0.0095,
        ),
        rc || roofC,
        { ...st, stage: 6, gloss: glassy ? 0.5 : dome ? 0.25 : 0 },
      );
      if (!dome && !church && v.main && !glassy) {
        // chimneys
        for (let k = 0, m = 0; k < 60 && m < (type === 'house' ? 1 : 3); k++) {
          const x = rand.range(v.f.box[0], v.f.box[2]),
            z = rand.range(v.f.box[1], v.f.box[3]);
          if (v.f.at(x, z) > -0.05 || v.prof(x, z) < v.rise * 0.45 || v.prof(x, z) > v.rise * 0.93) continue;
          m++;
          add(
            'chimney',
            put(
              shape(
                'chim',
                (x, y, z) =>
                  Math.min(rbox(x, y, z, 0.02, 0.05, 0.02, 0.007), rbox(x, y - 0.045, z, 0.026, 0.011, 0.026, 0.006)) +
                  lumps(x, y, z) * 0.6,
                [-0.04, -0.06, -0.04, 0.04, 0.07, 0.04],
                0.007,
              ),
              [x, v.y1 + v.prof(x, z) + 0.015, z],
              yaw,
            ),
            PAL.warm[0] === 'x' ? '' : '#c1674a',
            { stage: 7, order: 9 },
          );
        }
      }
    });
  function W_(v) {
    return v.f.box[2] - v.f.box[0];
  }

  // ---------- walls: windows, doors, shops ----------
  const main = vols.find((v) => v.main),
    face = (p, N) => Math.atan2(N[0], N[1]);
  const arch = (x, y, w, h, ar) => {
    if (!ar) return Math.max(Math.abs(x) - w, Math.abs(y) - h);
    const s = h - w;
    return y > s ? hyp(x, y - s) - w : Math.max(Math.abs(x) - w, -h - y);
  };
  const slabS = (d, z, t, r) => extrude(d, z, t, r);
  function windowAt(P, N, w, h, ar, col, o) {
    const q = (v) => Math.round(v / 0.004) * 0.004,
      vr = (rand() * 3) | 0;
    w = q(w);
    h = q(h);
    const k = `${w}|${h}|${ar}|${vr}`,
      A = face(P, N) + (rand() - 0.5) * 0.03,
      ro = (rand() - 0.5) * 0.05,
      b = [-w - 0.03, -h - 0.04, -0.03, w + 0.03, h + 0.03, 0.035];
    const cr = 0.0048,
      fine = 0.0058;
    const fr = shape(
      'f' + k,
      (x, y, z) => {
        let d = slabS(arch(x, y, w + 0.009, h + 0.009, ar) - 0.001, z, 0.0125, 0.006);
        d = smin(d, capsule(x, y, z, [-w - 0.012, -h - 0.013, 0.008], [w + 0.012, -h - 0.013, 0.008], 0.0085), 0.004);
        return d + lumps(x + vr, y, z) * 0.45;
      },
      b,
      fine,
    );
    const gl = shape(
      'g' + k,
      (x, y, z) => slabS(arch(x, y, w - 0.001, h - 0.001, ar), z - 0.007, 0.0125, 0.0075) + lumps(x + vr * 2, y, z) * 0.45,
      b,
      fine,
    );
    add('frame', put(fr, [P[0], P[1], P[2]], A, 1, ro), col, o);
    add('pane', put(gl, P, A, 1, ro), rand() < (o.lit ?? 0) ? '#ffe8a3' : PAL.glass, { ...o, gloss: 0.55 });
    if (w > 0.017) {
      const mu = shape(
        'm' + k,
        (x, y, z) =>
          Math.min(
            capsule(x, y, z, [0, -h + 0.004, 0.0195], [0, h - 0.004, 0.0195], cr),
            capsule(x, y, z, [-w + 0.003, h * 0.18, 0.0195], [w - 0.003, h * 0.18, 0.0195], cr),
          ),
        b,
        0.0042,
      );
      add('frame', put(mu, P, A, 1, ro), col, o);
    }
  }
  const taken = [];
  const wallPts = [];
  // each wall, or each smooth curve, is one run with evenly spaced openings
  function runs(v) {
    const e = v.ed,
      out = [];
    if (
      v.ed.length > 9 &&
      e.every((x, i) => {
        const y = e[(i + 1) % e.length];
        return x.N[0] * y.N[0] + x.N[1] * y.N[1] > 0.7;
      })
    )
      return [{ closed: true, e }];
    return e.filter((x) => x.L > 0.085).map((x) => ({ e: [x], L: x.L }));
  }
  // real entrances first
  const roadAt = (x, z) => {
    let d = 9;
    for (const r of place.roads) {
      if (r.kind === 'rail') continue;
      const l = r.line.map(T);
      for (let i = 1; i < l.length; i++) d = Math.min(d, segDist(x, z, l[i - 1], l[i]));
    }
    return d;
  };
  const free = main.ed.filter((e) => !e.party && e.L > 0.07),
    near = (x, z) => free.map((e) => ({ e, d: segDist(x, z, e.a, e.b) })).sort((a, b) => a.d - b.d)[0];
  const spots = [],
    gated = !look && (!plain || (scan && !bowl));
  if (gated)
    for (const p of doors) {
      const [x, z] = T([p.x, p.y]),
        n = near(x, z);
      if (n && n.d < 0.06 && !spots.some((s) => hyp(s.x - x, s.z - z) < 0.17)) spots.push({ x, z, e: n.e });
    }
  if (spots.length) real.push(`${spots.length} entrance${spots.length > 1 ? 's' : ''}`);
  const shops = place.points.filter(
    (p) =>
      (p.tags.shop || /restaurant|cafe|bar|pub|fast_food|pharmacy|bank/.test(p.tags.amenity || '')) &&
      place.target.some((q) => inside(q, p.x, p.y)) &&
      !kiosk &&
      !famed,
  );
  const byRoad = [...free].sort((a, b) => roadAt(...a.m) - a.L * 0.2 - (roadAt(...b.m) - b.L * 0.2));
  if (gated && !spots.length && byRoad.length && !kiosk) {
    const e = byRoad[0];
    spots.push({ x: e.m[0], z: e.m[1], e });
    guess.push('The front door');
  }
  const Hw = scan ? Math.max(0.05, Math.min(...vols.filter((v) => v.scan && !v.scan.floats && v.A > 0.06 * main.A).map((v) => v.lo - G))) : main.y1 - G,
    fl0 = church || monument ? Math.min((Hw - (monument ? 0.05 : 0)) * 0.72, 0.2) : Math.min(0.115, Hw * 0.52),
    // A measured house is molded as large as it is, and its windows grow with it (see `dress`). Then its door is as tall as a door in
    // life, 2.5 m with its frame, and never taller than the tops of the windows beside it
    floors = clamp(Math.round((Hw - lift) / S / 3.5), 1, Math.max(1, Math.floor((Hw - 0.035) / 0.085))),
    storey = (Hw - 0.035) / floors,
    doorH = scan && !bowl ? Math.max(fl0, Math.min(2.5 * S, 0.002 + storey * 0.5 + clamp(storey * 0.29, 0.018, 0.092))) : fl0,
    doorW = church || monument ? 0.036 : scan ? Math.max(0.024, doorH * 0.21) : 0.024;
  spots.forEach((s, i) => {
    const { e } = s,
      t = ((s.x - e.a[0]) * (e.b[0] - e.a[0]) + (s.z - e.a[1]) * (e.b[1] - e.a[1])) / e.L,
      w = doorW,
      u = clamp(t, w + 0.03, e.L - w - 0.03),
      x = mix(e.a[0], e.b[0], u / e.L),
      z = mix(e.a[1], e.b[1], u / e.L),
      h = doorH / 2,
      A = Math.atan2(e.N[0], e.N[1]),
      y = G + (monument ? 0.05 : 0.012) + h,
      o = { stage: 7, order: -1 + i * 0.1 },
      dc = clayify(paint?.door?.color) || rng(place.id + 'd').pick(PAL.door),
      ar = old;
    taken.push({ e, u, w: w + 0.035, y: G + doorH + 0.05 });
    const b = [-w - 0.04, -h - 0.03, -0.035, w + 0.04, h + 0.04, 0.05];
    add(
      'frame',
      put(
        shape('df' + w + h, (x, y, z) => slabS(arch(x, y, w + 0.012, h + 0.012, ar), z, 0.016, 0.007) + lumps(x, y, z) * 0.5, b, 0.0065),
        [x, y, z],
        A,
      ),
      PAL.trim,
      o,
    );
    add(
      'door',
      put(
        shape(
          'dd' + w + h,
          (x, y, z) =>
            smax(slabS(arch(x, y, w, h, ar), z - 0.008, 0.016, 0.008), -(hyp(x, z - 0.026) - 0.003), 0.003) + lumps(x, y, z) * 0.5,
          b,
          0.0058,
        ),
        [x, y, z],
        A,
      ),
      dc,
      o,
    );
    add(
      'knob',
      put(
        shape('k', (x, y, z) => sphere(x, y, z, 0.006), [-0.01, -0.01, -0.01, 0.01, 0.01, 0.01], 0.0035),
        [x + e.N[0] * 0.028 + e.N[1] * w * 0.5, y - h * 0.1, z + e.N[1] * 0.028 - e.N[0] * w * 0.5],
        A,
      ),
      PAL.gold,
      { ...o, gloss: 1 },
    );
    if (!monument)
      add(
        'step',
        put(
          shape(
            'st' + w,
            (x, y, z) =>
              Math.min(rbox(x, y + 0.004, z, w + 0.028, 0.009, 0.03, 0.006), rbox(x, y - 0.008, z, w + 0.016, 0.008, 0.019, 0.006)) +
              lumps(x, y, z) * 0.6,
            [-Math.max(0.08, w + 0.04), -0.03, -0.05, Math.max(0.08, w + 0.04), 0.03, 0.05],
            0.0075,
          ),
          [x + e.N[0] * 0.026, G + 0.006, z + e.N[1] * 0.026],
          A,
        ),
        PAL.stone,
        o,
      );
    if (monument && e.L > 0.24) {
      // a colonnade in front of a monument's entrance
      const n = clamp(Math.round(e.L / 0.075), 4, 8) & ~1,
        hc = Hw - 0.088,
        r = 0.0165,
        off = 0.024;
      for (let k = 0; k < n; k++) {
        const q = ((k + 0.5) / n) * (e.L - 0.05) + 0.025;
        const cxx = mix(e.a[0], e.b[0], q / e.L) + e.N[0] * off,
          cz = mix(e.a[1], e.b[1], q / e.L) + e.N[1] * off;
        add(
          'column',
          put(
            shape(
              'col' + hc.toFixed(3),
              (x, y, z) => {
                const rr = hyp(x, z),
                  tap = r - 0.0025 * (y / hc);
                let d = Math.max(rr - tap, Math.abs(y) - hc / 2);
                d = smin(d, rbox(x, y + hc / 2 - 0.006, z, 0.021, 0.008, 0.021, 0.005), 0.006);
                d = smin(d, rbox(x, y - hc / 2 + 0.006, z, 0.022, 0.009, 0.022, 0.005), 0.008);
                return d + lumps(x, y, z) * 0.6;
              },
              [-0.035, -hc / 2 - 0.02, -0.035, 0.035, hc / 2 + 0.02, 0.035],
              0.0068,
            ),
            [cxx, G + 0.05 + hc / 2, cz],
            A,
          ),
          PAL.trim,
          { stage: 7, order: -0.5 + k * 0.05 },
        );
      }
      s.col = true;
      taken.push({ e, u: e.L / 2, w: e.L / 2, y: 9, skipDoor: true });
    }
  });
  if (spots.some((s) => s.col)) guess.push('Columns. Grand old buildings often have them');
  // shops that the map puts inside this building get an awning on the nearest street wall
  const AW = ['#d8574a', '#2f8f83', '#e9a13b', '#4d5f94', '#c9658a'];
  let shopN = 0;
  const awning = (e, u, W, y, col, o) => {
    const A = Math.atan2(e.N[0], e.N[1]),
      x = mix(e.a[0], e.b[0], u / e.L),
      z = mix(e.a[1], e.b[1], u / e.L),
      n = Math.max(5, Math.round(W / 0.034) | 1),
      s = W / n;
    for (const par of [0, 1])
      add(
        'awning',
        put(
          shape(
            `aw${n}${par}${s.toFixed(3)}`,
            (X, Y, Z) => {
              let d = 9;
              for (let k = par; k < n; k += 2) {
                const c = (k + 0.5 - n / 2) * s;
                d = Math.min(
                  d,
                  (() => {
                    const px = Math.max(Math.abs(X - c) - s * 0.28, 0),
                      t = clamp((Z * 0.082 - Y * 0.05) / (0.082 ** 2 + 0.05 ** 2), 0, 1);
                    return hyp(px, Y + 0.05 * t, Z - 0.082 * t) - 0.0095 * (1 + 0.35 * t);
                  })(),
                );
              }
              return d;
            },
            [-W / 2 - 0.03, -0.075, -0.02, W / 2 + 0.03, 0.025, 0.11],
            0.0068,
          ),
          [x, y, z],
          A,
        ),
        par ? PAL.trim : col,
        o,
      );
  };
  const shopWin = (e, u, W, o) => {
    const x = mix(e.a[0], e.b[0], u / e.L),
      z = mix(e.a[1], e.b[1], u / e.L);
    windowAt([x, G + 0.02 + fl0 * 0.42, z], e.N, W / 2 - 0.016, fl0 * 0.34, false, PAL.trim, o);
  };
  const stre = byRoad.filter((e) => roadAt(...e.m) < 0.5);
  if (!look && !plain)
    for (const p of shops) {
      const [x, z] = T([p.x, p.y]);
      const c = stre.map((e) => ({ e, d: segDist(x, z, e.a, e.b) })).sort((a, b) => a.d - b.d);
      const W = 0.135;
      for (const { e } of c) {
        let u = clamp(((x - e.a[0]) * (e.b[0] - e.a[0]) + (z - e.a[1]) * (e.b[1] - e.a[1])) / e.L, W / 2 + 0.02, e.L - W / 2 - 0.02),
          ok = null;
        for (let k = 0; k < 24; k++) {
          const q = u + (k & 1 ? 1 : -1) * Math.ceil(k / 2) * 0.03;
          if (q < W / 2 + 0.015 || q > e.L - W / 2 - 0.015) continue;
          if (!taken.some((t) => t.e === e && Math.abs(t.u - q) < t.w + W / 2)) {
            ok = q;
            break;
          }
        }
        if (ok == null) continue;
        taken.push({ e, u: ok, w: W / 2 + 0.008, y: G + fl0 + 0.03 });
        const o = { stage: 7, order: 1 + shopN * 0.1 };
        shopWin(e, ok, W * 0.84, o);
        awning(e, ok, W, G + fl0 * 1.02 + 0.012, AW[((shopN + rng(place.id)() * 5) | 0) % 5], { ...o, stage: 8 });
        shopN++;
        break;
      }
    }
  if (shopN) real.push(`${shopN} shop${shopN > 1 ? 's' : ''}, shown as awnings`);
  if (kiosk && !look) {
    const e = byRoad.sort((a, b) => b.L - a.L)[0] || free[0],
      fr = [...free].sort(
        (a, b) =>
          b.L + (b.N[0] * Math.sin(0.5) + b.N[1] * Math.cos(0.5)) * 0.5 - (a.L + (a.N[0] * Math.sin(0.5) + a.N[1] * Math.cos(0.5)) * 0.5),
      );
    fr.slice(0, 2).forEach((e, i) => {
      const W = e.L * 0.8,
        A = Math.atan2(e.N[0], e.N[1]),
        x = e.m[0],
        z = e.m[1],
        hh = Hw * 0.2;
      taken.push({ e, u: e.L / 2, w: e.L / 2, y: 9 });
      windowAt([x, G + Hw * 0.52, z], e.N, W / 2 - 0.02, hh, false, PAL.trim, { stage: 7, order: i });
      awning(e, e.L / 2, W + 0.03, G + Hw * 0.86, AW[0], { stage: 8, order: i });
      add(
        'counter',
        put(
          shape(
            'ct' + W.toFixed(3),
            (x, y, z) => rbox(x, y, z, W / 2, 0.009, 0.028, 0.007) + lumps(x, y, z) * 0.6,
            [-W / 2 - 0.02, -0.03, -0.05, W / 2 + 0.02, 0.03, 0.05],
            0.0075,
          ),
          [x + e.N[0] * 0.022, G + Hw * 0.3, z + e.N[1] * 0.022],
          A,
        ),
        PAL.trim,
        { stage: 7, order: i + 0.5 },
      );
    });
    guess.push('The window, the awnings and the counter');
  }
  // a clay sign on the roof says what the place sells
  if (kiosk && !look && /fast_food/.test(use)) {
    const L = 0.15,
      y = main.y1 + 0.075,
      A = yaw * 0 + 0.5,
      arc = (x) => -(x * x) * 1.6,
      B = [-0.23, -0.09, -0.11, 0.23, 0.1, 0.11];
    add(
      'sign',
      put(
        shape(
          'sg1',
          (x, y, z) =>
            smin(
              ...[-1, 1].map((s) => capsule(x, y - arc(x), z, [-L * 0.86, -0.012, s * 0.034], [L * 0.86, -0.012, s * 0.034], 0.034)),
              0.01,
            ) + lumps(x, y, z),
          B,
          0.009,
        ),
        [0, y, 0],
        A,
      ),
      '#e3a558',
      { stage: 8, order: 2 },
    );
    add(
      'sign',
      put(
        shape(
          'sg2',
          (x, y, z) => capsule(x, y - arc(x) - 0.018, z, [-L * 1.1, 0, 0], [L * 1.1, 0, 0], 0.03) + lumps(x, y, z) * 0.8,
          B,
          0.009,
        ),
        [0, y, 0],
        A,
      ),
      '#c4452f',
      { stage: 8, order: 2.4, gloss: 0.5 },
    );
    add(
      'sign',
      put(
        shape(
          'sg3',
          (x, y, z) => {
            const u = clamp(x, -L * 0.95, L * 0.95);
            return hyp(x - u, y - arc(x) - 0.0475, (z - Math.sin(u * 62) * 0.013) * 0.72) - 0.0068;
          },
          B,
          0.0055,
        ),
        [0, y, 0],
        A,
      ),
      '#f4c12f',
      { stage: 8, order: 2.8, gloss: 0.4 },
    );
    guess.push('The hot dog. The map only says "fast food"');
  }
  const words = (txt, size, [x, y, z], A, color, o, D = 0.013) => {
    const gl = label(txt, size),
      c = Math.cos(A),
      s = Math.sin(A);
    gl.forEach((g, i) => {
      if (!g.rs.length) return;
      const F = new Field([g.rs], 0.0026, 0.02, 0),
        [a, b, cc, d] = F.box;
      const m = mesh(
        (X, Y, Z) => extrude(F.at(X, -Y) + 0.0004, Z, D, 0.006) + lumps(X + i, Y, Z) * 0.3,
        [a - 0.02, -d - 0.02, -D - 0.01, cc + 0.02, -b + 0.02, D + 0.01],
        Math.max(0.0042, size * 0.034),
      );
      m.pos = m.pos.slice();
      for (let q = 0; q < m.pos.length; q += 3) m.pos[q] += g.x;
      add('sign', put(m, [x, y, z], A), color, { ...o, order: o.order + i * 0.06 });
    });
    return gl[0]?.w || 0;
  };
  if (diner && /burger/.test(tags.cuisine || '')) {
    const y = main.y1 + 0.05,
      k = 1.15,
      A = 0.5,
      B = [-0.17, -0.03, -0.17, 0.17, 0.2, 0.17],
      o = { stage: 8, gloss: 0.25 },
      c = main.mid,
      at = [c[0], y, c[1]],
      W = (x, z, n, a) => hyp(x, z) + a * Math.cos(Math.atan2(x, z) * n);
    [
      ['#dd9f55', (x, y, z) => extrude(hyp(x, z) - 0.118, y - 0.018, 0.02, 0.016)],
      ['#7fa545', (x, y, z) => extrude(W(x, z, 9, 0.007) - 0.134, y - 0.043 - Math.cos(Math.atan2(x, z) * 9) * 0.005, 0.0085, 0.007)],
      ['#6e3f2c', (x, y, z) => extrude(hyp(x, z) - 0.122, y - 0.064, 0.016, 0.013)],
      [
        '#f2b233',
        (x, y, z) =>
          extrude(
            Math.max(Math.abs(x * 0.8 + z * 0.6), Math.abs(z * 0.8 - x * 0.6)) - 0.108,
            y - 0.083 + Math.max(0, hyp(x, z) - 0.09) * 0.35,
            0.0065,
            0.005,
          ),
      ],
      ['#cf4634', (x, y, z) => extrude(hyp(x, z) - 0.112, y - 0.097, 0.009, 0.008)],
      [
        '#e0a052',
        (x, y, z) => {
          const q = Math.max(y - 0.104, 0),
            R0 = hyp(x / 0.126, q / 0.078, z / 0.126);
          return smax((R0 - 1) * 0.078, 0.104 - y, 0.014);
        },
      ],
    ].forEach(([col, f], i) =>
      add(
        'sign',
        put(
          mesh((x, y, z) => f(x, y, z) + lumps(x, y, z) * 0.8, B, 0.0078),
          at,
          A,
          k,
        ),
        col,
        { ...o, order: 2 + i * 0.35 },
      ),
    );
    const sd = [];
    for (let i = 0; i < 26; i++) {
      const r = 0.1 * Math.sqrt((i + 0.4) / 26),
        a = i * 2.4;
      sd.push([Math.cos(a) * r, 0.104 + 0.078 * Math.sqrt(Math.max(0, 1 - (r / 0.126) ** 2)) + 0.001, Math.sin(a) * r, a]);
    }
    add(
      'sign',
      put(
        mesh(
          (x, y, z) => {
            let d = 9;
            for (const [a, b, c_, t] of sd)
              d = Math.min(
                d,
                capsule(
                  x,
                  y,
                  z,
                  [a - Math.cos(t) * 0.004, b, c_ - Math.sin(t) * 0.004],
                  [a + Math.cos(t) * 0.004, b, c_ + Math.sin(t) * 0.004],
                  0.0046,
                ),
              );
            return d;
          },
          B,
          0.004,
        ),
        at,
        A,
        k,
      ),
      '#fbf1df',
      { ...o, order: 4.4 },
    );
    guess.push('The burger on the roof. The map only says "burger"');
  }
  let SG = [9, 9];
  if (diner) {
    const nm = (tags.brand || tags.name || '').slice(0, 12),
      L = label(nm, 0.115)[0]?.w || 0.3,
      [px, pz] = [
        [1, 1],
        [-1, 1],
        [1, 0.4],
        [-1, 0.4],
      ]
        .map(([a, b]) => [a > 0 ? main.f.box[2] + 0.13 : main.f.box[0] - 0.13, Math.min(0.6, main.f.box[3] * b + 0.12)])
        .map((q) => [
          q,
          Math.min(
            0.4,
            ...place.points
              .filter((p) => p.kind === 'tree')
              .map((p) => {
                const t = T([p.x, p.y]);
                return hyp((t[0] - q[0]) * 1, Math.max(0, q[1] - t[1]) * 0.5);
              }),
          ) -
            Math.max(0, hyp(...q) + 0.12 - 0.9) * 6,
        ])
        .sort((a, b) => b[1] - a[1])[0][0],
      o = { stage: 8, order: 5 },
      hw = L / 2 + 0.045,
      y = 0.5;
    SG = [px, pz];
    add(
      'sign',
      mesh(
        (x, y_, z) =>
          Math.min(...[-1, 1].map((s) => capsule(x, y_, z, [px + s * hw * 0.5, -0.01, pz], [px + s * hw * 0.5, y, pz], 0.013))) +
          lumps(x, y_, z) * 0.4,
        [px - hw, -0.03, pz - 0.04, px + hw, y + 0.03, pz + 0.04],
        0.0085,
      ),
      PAL.trim,
      o,
    );
    add(
      'sign',
      mesh(
        (x, y_, z) => rbox(x - px, y_ - y - 0.01, z - pz, hw, 0.088, 0.021, 0.03) + lumps(x, y_, z),
        [px - hw - 0.03, y - 0.13, pz - 0.05, px + hw + 0.03, y + 0.14, pz + 0.05],
        0.0088,
      ),
      '#e8702f',
      { ...o, order: 5.3 },
    );
    for (const s of [0, 1])
      words(nm, 0.115, [px, y - 0.027, pz + (s ? -0.026 : 0.026)], s ? Math.PI : 0, PAL.trim, { stage: 8, order: 5.6 }, 0.008);
    guess.push('The sign on its posts');
  }
  if (market) {
    const cols = [
      ['#d8432f', '#e9a02f'],
      ['#7fa545', '#f0c23a'],
      ['#8a4f9e', '#d8432f'],
      ['#e8702f', '#7fa545'],
      ['#d96a9a', '#f3e3c3'],
    ];
    let n = 0;
    for (const e of byRoad.filter((e) => roadAt(...e.m) < 0.4 && e.L > 0.2)) {
      const N = Math.floor((e.L - 0.04) / 0.155);
      for (let k = 0; k < N; k++) {
        const u = 0.02 + ((k + 0.5) * (e.L - 0.04)) / N,
          x = mix(e.a[0], e.b[0], u / e.L),
          z = mix(e.a[1], e.b[1], u / e.L);
        if (hyp(x, z) > 0.84 || taken.some((t) => t.e === e && !t.skipDoor && Math.abs(t.u - u) < t.w + 0.03)) continue;
        const o = { stage: 8, order: 1 + n * 0.08 },
          A = Math.atan2(e.N[0], e.N[1]);
        taken.push({ e, u, w: 0.08, y: G + fl0 + 0.03 });
        shopWin(e, u, 0.125, { ...o, stage: 7 });
        awning(e, u, 0.145, G + fl0 * 1.02 + 0.014, AW[n % 5], o);
        const X = x + e.N[0] * 0.085,
          Z = z + e.N[1] * 0.085;
        add(
          'crate',
          put(
            shape(
              'crt',
              (x, y, z) =>
                smax(rbox(x, y - 0.02, z, 0.052, 0.026, 0.026, 0.006), -rbox(x, y - 0.052, z, 0.045, 0.014, 0.019, 0.004), 0.004) +
                lumps(x, y, z) * 0.6,
              [-0.07, -0.02, -0.04, 0.07, 0.06, 0.04],
              0.0068,
            ),
            [X, G, Z],
            A,
          ),
          PAL.pier,
          { ...o, order: o.order + 0.05 },
        );
        cols[n % 5].forEach((c, j) =>
          add(
            'fruit',
            put(
              shape(
                'fr' + j,
                (x, y, z) => {
                  let d = 9;
                  for (let i = 0; i < 7; i++) {
                    const a = (j ? 1 : -1) * (0.012 + 0.011 * (i % 3)),
                      b = (((i / 3) | 0) - 1) * 0.0115;
                    d = Math.min(d, sphere(x - a, y - 0.047 - (i === 4 ? 0.008 : 0), z - b, 0.0092));
                  }
                  return d;
                },
                [-0.06, 0.02, -0.035, 0.06, 0.075, 0.035],
                0.0052,
              ),
              [X, G, Z],
              A,
            ),
            c,
            { ...o, order: o.order + 0.1 + j * 0.03, gloss: 0.3 },
          ),
        );
        n++;
      }
    }
    if (n) guess.push('The stalls, the awnings and the fruit');
  }
  let hand = [];
  /** A little person at a place, `s` the size and `i` which clothes. */
  const person = ([x, y, z], s, i, o) => {
    const body = shape(
        'pp',
        (x, y, z) => smin(capsule(x, y, z, [0, 0.012, 0], [0, 0.046, 0], 0.0185 - y * 0.13), 9, 0.01) + lumps(x, y, z) * 0.5,
        [-0.03, -0.02, -0.03, 0.03, 0.08, 0.03],
        0.0065,
      ),
      head = shape('ph', (x, y, z) => sphere(x, y, z, 0.0145), [-0.02, -0.02, -0.02, 0.02, 0.02, 0.02], 0.0055);
    add('person', put(body, [x, y, z], 0, s), ['#d8574a', '#4d79b5', '#e9b44c', '#5c9a6b', '#c9658a'][i % 5], o);
    add('person', put(head, [x, y + 0.071 * s, z], 0, s), ['#f1c6a0', '#a86f4a', '#e0a77c'][i % 3], o);
  };
  if (sight) {
    const kit = { add, put, shape, T, G, R, PAL, water: waterF, rand, paint, clayify, person, front, real, guess };
    if (sight.sight === 'bridge') span(kit, sight);
    else {
      carve(kit, sight);
      hand = ['The shape'];
    }
  }
  if (crafted && place.hand)
    hand = HAND[place.hand]({
      add,
      put,
      shape,
      mesh,
      label,
      words,
      Field,
      vols,
      main,
      S,
      G,
      R,
      T,
      PAL,
      place,
      taken,
      byRoad,
      rand,
      yaw,
      real,
      guess,
    });
  let wins = 0;
  if (scan)
    vols.forEach((v, i) => v.scan && props(v, { add, mesh, trim: PAL.trim, topAt: (x, z) => Math.max(G, ...vols.filter((u) => u !== v && !u.scan?.floats).map((u) => u.top(x, z))), st: { stage: 5, order: i } }));
  if (scan) {
    const hung = { G, S, trim: PAL.trim, windowAt, topAt, blocked: (x, z) => nb.some((q) => inside(q.polys, x, z)), doors: spots.map((s) => ({ x: s.x, z: s.z, w: doorW + 0.006 })) };
    if (vols.reduce((sum, v) => sum + (v.scan ? dress(v, v.look, hung) : 0), 0)) guess.push('Windows: how many, and their style');
  }
  if (!look && !plain)
    for (const v of vols) {
      if (v.tiny || kiosk || (crafted && place.hand === 'needle')) continue;
      const col = (ownWall || clayify(v.tags['building:colour']) || wallC) === '#f6ecdb' ? '#dcc49c' : PAL.trim;
      for (const r of runs(v)) {
        let pts = [];
        const tall = (church && !v.main) || r.closed;
        if (r.closed) {
          const P = r.e.reduce((s, e) => s + e.L, 0),
            n = clamp(Math.round(P / 0.105), 5, 16);
          let k = 0,
            acc = 0;
          for (const e of r.e) {
            while (k < n && ((k + 0.5) * P) / n <= acc + e.L) {
              const u = ((k + 0.5) * P) / n - acc,
                q = [mix(e.a[0], e.b[0], u / e.L), mix(e.a[1], e.b[1], u / e.L)],
                g = v.f.grad(...q),
                d = v.f.at(...q);
              pts.push({ x: q[0] - g[0] * d, z: q[1] - g[1] * d, N: g, e, u, sp: P / n });
              k++;
            }
            acc += e.L;
          }
        } else {
          const e = r.e[0];
          if (e.party && !(crafted && nb.some((q) => q.h < v.y1 - G - 0.15))) continue;
          const sp0 = church ? 0.115 : diner ? 0.125 : 0.098,
            n = Math.max(1, Math.floor((e.L - 0.03) / sp0)),
            sp = (e.L - 0.03) / n;
          for (let k = 0; k < n; k++) {
            const u = 0.015 + (k + 0.5) * sp;
            pts.push({ x: mix(e.a[0], e.b[0], u / e.L), z: mix(e.a[1], e.b[1], u / e.L), N: e.N, e, u, sp });
          }
        }
        for (const p of pts) {
          const ox = p.x + p.N[0] * 0.035,
            oz = p.z + p.N[1] * 0.035,
            // a crafted place also gets windows above a lower neighbour or a lower wing
            above = crafted
              ? [
                  ...vols.filter((u) => u !== v && !u.tiny && u.A > v.A && u.y1 < v.y1 && u.f.at(p.x, p.z) < 0.035).map((u) => u.y1 + 0.01),
                  ...nb.filter((q) => inside(q.polys, ox, oz)).map((q) => G + q.h + 0.03),
                ]
              : [],
            y0 = Math.max(v.y0, topAt(ox, oz, v), ...above),
            H = v.y1 - y0 - 0.035;
          if (H < 0.075) continue;
          if (hyp(p.x, p.z) > (crafted && place.hand === 'market' ? 0.86 : 0.95)) continue;
          if (!crafted && nb.some((q) => inside(q.polys, ox, oz))) continue;
          const lv = num(v.tags['building:levels']);
          let F = church ? Math.max(1, Math.round(H / 0.3)) : Math.max(1, Math.round(((lv ?? v.H / 3.3) * H) / (v.y1 - G)));
          F = clamp(F, 1, Math.max(1, Math.floor(H / 0.092)));
          const fh = H / F;
          for (let k = 0; k < F; k++) {
            const y = y0 + 0.012 + (k + 0.5) * fh,
              h = clamp(fh * (church ? 0.33 : 0.29), 0.018, church ? 0.115 : 0.07),
              w = diner ? p.sp * 0.36 : clamp(Math.min(p.sp * 0.24, h * 0.78), 0.012, 0.03);
            if (taken.some((t) => t.e === p.e && Math.abs(t.u - p.u) < t.w + w && y - h < t.y && !t.skipDoor)) continue;
            windowAt([p.x, y, p.z], p.N, w, h, famed || (old && (church || k === F - 1 || monument)), col, {
              stage: 7,
              lit: church ? 0.06 : 0.16,
              order: 0.3 + y * 3 + Math.atan2(p.x, p.z) * 0.12,
            });
            wins++;
          }
        }
      }
    }
  if (wins) guess.push('Windows: how many, and their style');

  // ---------- trees and small things ----------
  const tree = (x, z, s, conifer, o) => {
    const c = rand() < 0.14 ? rand.pick(PAL.warm) : rand.pick(PAL.leaf),
      vr = (rand() * 4) | 0,
      g = mix(G, 0.05, greenF && greenF.at(x, z) < 0 ? 1 : 0);
    add(
      'trunk',
      put(
        shape(
          'tk' + vr,
          (x, y, z) =>
            smin(
              capsule(x, y, z, [0, -0.05, 0], [0.01 * (vr - 1.5), 0.42, 0], 0.045 - y * 0.03),
              capsule(x, y, z, [0, 0.28, 0], [0.1, 0.46, 0.03 * (vr - 1)], 0.022),
              0.05,
            ) +
            lumps(x * 0.5, y * 0.5, z * 0.5) * 2,
          [-0.12, -0.08, -0.12, 0.2, 0.55, 0.12],
          0.019,
        ),
        [x, g, z],
        rand() * 6,
        s,
      ),
      PAL.trunk,
      o,
    );
    add(
      'leaves',
      put(
        conifer
          ? shape(
              'cn' + vr,
              (x, y, z) => {
                let d = 9;
                for (let k = 0; k < 4; k++) {
                  const yy = y - 0.3 - k * 0.19,
                    r = 0.27 - k * 0.058,
                    a = Math.atan2(x, z) + k,
                    q = hyp(x, z),
                    pet = r + 0.028 * Math.cos(a * 7);
                  d = smin(d, Math.max((q - pet * (1 - clamp(yy / 0.27, 0, 1))) * 0.72, -yy - 0.03 + q * 0.12), 0.02);
                }
                return d + lumps(x, y, z) * 1.6;
              },
              [-0.36, 0.15, -0.36, 0.36, 1.2, 0.36],
              0.021,
            )
          : shape(
              'lf' + vr,
              (() => {
                const r = rng(500 + vr),
                  b = [];
                for (let k = 0; k < 30; k++) {
                  const y = 1 - (2 * (k + 0.5)) / 30,
                    a = k * 2.39996 + r() * 0.4,
                    q = Math.sqrt(1 - y * y),
                    R_ = 0.205 + 0.03 * r();
                  b.push([Math.cos(a) * q * R_, 0.66 + y * 0.2, Math.sin(a) * q * R_, 0.082 + r() * 0.034]);
                }
                b.push([0, 0.66, 0, 0.2]);
                return (x, y, z) => {
                  let d = 9;
                  for (const c of b) d = smin(d, hyp(x - c[0], y - c[1], z - c[2]) - c[3], 0.022);
                  return d + lumps(x, y, z) * 1.8;
                };
              })(),
              [-0.36, 0.33, -0.36, 0.36, 1.02, 0.36],
              0.0215,
            ),
        [x, g, z],
        rand() * 6,
        s,
      ),
      conifer ? PAL.leaf[2] : c,
      { ...o, order: o.order + 0.12 },
    );
  };
  const ts = clamp((8.5 / R) * 1.15, 0.24, 0.5);
  let mapped = 0,
    extra = 0;
  const spotsT = [];
  // the names on the building. A person can change the big one, or take them all down
  const wish = (look || paint)?.sign,
    names = wish === false || look?.type === 'house' ? [] : (place.boards || []).filter((b) => !(wish?.text && b.main)).map((b) => ({ ...b, at: b.at && T(b.at), logo: wish?.logo === false || (wish?.color && b.main) ? undefined : b.logo }));
  if (wish?.text) names.unshift({ sign: place.boards?.find((b) => b.main)?.sign || 'shop', text: wish.text, main: true });
  let shopFront = null,
    hung = [];
  if (look) {
    const n = [front[0] * cy + front[1] * sy, -(-front[0] * sy + front[1] * cy)],
      l = hyp(...n),
      big = mainRings.map((p) => p[0]).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0];
    // line the front up with the nearest true wall direction
    const { dir } = facing(big, [n[0] / l, n[1] / l]);
    const awningAt = ([x, z], A, W, y, col, striped, o) => {
      const n = Math.max(3, Math.round(W / 0.034) | 1),
        s = W / n;
      for (const par of [0, 1])
        add(
          'awning',
          put(
            shape(
              `al${n}${par}${s.toFixed(3)}`,
              (X, Y, Z) => {
                let d = 9;
                for (let k = par; k < n; k += 2) {
                  const c = (k + 0.5 - n / 2) * s,
                    px = Math.max(Math.abs(X - c) - s * 0.3, 0),
                    t = clamp((Z * 0.082 - Y * 0.05) / (0.082 ** 2 + 0.05 ** 2), 0, 1);
                  d = Math.min(d, hyp(px, Y + 0.05 * t, Z - 0.082 * t) - 0.0095 * (1 + 0.35 * t));
                }
                return d;
              },
              [-W / 2 - 0.03, -0.075, -0.02, W / 2 + 0.03, 0.025, 0.11],
              0.0068,
            ),
            [x, y, z],
            A,
          ),
          striped && par ? PAL.trim : col,
          o,
        );
    };
    const m = mold(look, {
      add,
      put,
      shape,
      PAL,
      tone,
      rand,
      G,
      S,
      R,
      ring: big,
      front: dir,
      neighbours: nb,
      heightM: num(tags.height),
      windowAt,
      awningAt,
      named: names.length > 0,
      flat,
      tree,
      treeSize: ts,
      road: cars.length ? lineF(cars).at : null,
      path: feet.length ? lineF(feet).at : null,
      busy: (x, z) => nb.some((q) => inside(q.polys, x, z)) || spotsT.some((q) => hyp(q[0] - x, q[1] - z) < ts * 0.5),
    });
    spotsT.push(m.door);
    shopFront = { ...m.wall, front: dir };
    {
      const from = look.sources || { [look.from]: true },
        what = 'Colors, roof, windows and door';
      (from.photo ? real : guess).push(from.photo ? what + ', from the photo' : what);
      if (from.person) real.push('The changes you made');
    }
    guess.push('The sides and the back');
  }
  if (names.length) {
    const solid = vols.filter((v) => !v.tiny && v.y0 < G + 0.05),
      at = (x, z) => solid.filter((v) => v.f.at(x, z) < 0).sort((a, b) => b.y1 - a.y1)[0] || main,
      peak = (x, z) => Math.max(at(x, z).y1, ...vols.filter((v) => v.f.at(x, z) < 0.01).map((v) => v.y1)),
      n = [front[0] * cy + front[1] * sy, -(-front[0] * sy + front[1] * cy)],
      inFront = place.points.filter((p) => /tree|lamp/.test(p.kind)).map((p) => [...T([p.x, p.y]), p.kind === 'tree' ? 0.08 : 0.02]);
    hung = hang({
      boards: names,
      wall: shopFront || { ring: main.polys[0][0], front: n.map((v) => v / hyp(...n)), top: (x, z) => at(x, z).y1, peak, flat: !vols.some((v) => v.rise), storey: fl0 + 0.045, floor: G },
      add,
      put,
      label,
      color: clayify(wish?.color),
      cream: PAL.trim,
      metal: PAL.tar,
      hides: (x, z, w) => inFront.filter((p) => p[1] > z && p[1] < z + 0.5 && Math.abs(p[0] - x) < w / 2 + p[2]).length,
      free: (w) => !nb.some((q) => inside(q.polys, w.m[0] + w.N[0] * 0.05, w.m[1] + w.N[1] * 0.05)),
    });
    if (hung.length) {
      real.push(`${hung.length > 1 ? 'The names' : 'The name'} on the building: ${hung.map((b) => b.text).join(', ')}`);
      const drawn = hung.every((b) => b.logo) ? ['Where the signs hang', 'Where the sign hangs'] : ['How the signs look', 'How the sign looks'];
      guess.push(drawn[hung.length > 1 ? 0 : 1]);
    }
    // a sign that is not there must not be a riddle: no free wall, or letters that the font does not have
    const lost = names.filter((b) => !hung.some((h) => h.text === b.text)).map((b) => b.text);
    if (lost.length) real.push(`${lost.length > 1 ? 'Names' : 'A name'} that got no sign: ${lost.join(', ')}`);
  } else if (wish !== false && look?.type !== 'house' && place.shops?.some((s) => !/church|mosque|temple|school/.test(s.sign)))
    real.push('No name sign. The map does not say clearly whose building this is');
  // people first see the clay from +z and from above: a tree close in front of a sign hides the name
  const screens = (x, z) => hung.some(({ x: bx, y, z: bz, w, N }) => {
      const far = z - bz + ((x - bx) * N[0]) / Math.max(N[1], 0.3);
      return far > -0.02 && far < Math.max(0.12, (G + ts - y) * 1.9) && Math.abs(x - bx) < w / 2 + ts * 0.32;
    });
  // A measured school has the flag of its look card: beside its door, on open ground. A door in a court between two wings has no
  // room beside it. The flag then stands on the nearest open ground around that door, rather toward the first view than behind
  if (scan && styled?.garden?.includes('flag') && spots.length) {
    const { x, z, e } = spots[0],
      play = [...fields, ...playgrounds].map((a) => new Field([inUnits(a)], 0.012, 0.06, 0.014)),
      open = (p, q) =>
        hyp(p, q) < 0.88 &&
        vols.every((v) => v.f.at(p, q) > 0.06) &&
        !nb.some((b) => inside(b.polys, p, q)) &&
        roadAt(p, q) > 0.035 &&
        !screens(p, q) &&
        !play.some((f) => f.at(p, q) < 0.05),
      tries = [];
    for (let out = 0.09; out < 0.32; out += 0.05) for (const side of [0.14, -0.14, 0.21, -0.21, 0.28, -0.28]) tries.push([out + 0.5 * Math.abs(side), x + e.N[0] * out - e.N[1] * side, z + e.N[1] * out + e.N[0] * side]);
    for (let far = 0.15; far < 0.5; far += 0.05)
      for (let a = 0; a < 12; a++) tries.push([1 + far - 0.1 * Math.cos((a * Math.PI) / 6), x + far * Math.sin((a * Math.PI) / 6), z + far * Math.cos((a * Math.PI) / 6)]);
    const spot = tries.sort((p, q) => p[0] - q[0]).find((p) => open(p[1], p[2]));
    if (spot) {
      flagAt({ add, put, shape, PAL, G }, spot[1], spot[2], Math.atan2(e.N[0], e.N[1]));
      spotsT.push([spot[1], spot[2]]);
      guess.push('The flag');
    }
  }
  for (const p of place.points)
    if (p.kind === 'tree') {
      const [x, z] = T([p.x, p.y]);
      if (
        spotsT.length > 26 ||
        screens(x, z) ||
        hyp(x, z) > 0.9 ||
        vols.some((v) => v.f.at(x, z) < 0.05) ||
        spotsT.some((q) => hyp(q[0] - x, q[1] - z) < ts * 0.42)
      )
        continue;
      spotsT.push([x, z]);
      tree(x, z, ts * rand.range(0.85, 1.12), /needle/.test(p.tags.leaf_type || ''), { stage: 8, order: 3 + spotsT.length * 0.1 });
      mapped++;
    }
  if (mapped) (scan ? laser : real).push(`${mapped} tree${mapped > 1 ? 's' : ''}`);
  const carF = cars.length ? lineF(cars) : null;
  const okTree = (x, z, d) =>
    clear(x, z, d) &&
    (!carF || carF.at(x, z) > 0.03) &&
    (!footF || footF.at(x, z) > 0.025) &&
    !spotsT.some((q) => hyp(q[0] - x, q[1] - z) < ts * 0.55) &&
    !(sight && waterF && waterF.at(x, z) < 0.045);
  // a few trees on the grass, but not on a sports field or a playground
  const lawn = !crafted && !paved && look?.type !== 'house',
    games = [...fields, ...playgrounds].map((a) => new Field([inUnits(a)], 0.012, 0.06, 0.014));
  if (greenF || lawn)
    for (let k = 0; k < 400 && extra < Math.max(0, (sight?.bare ? 0 : crafted || greenF ? 12 : 7) - mapped); k++) {
      const x = rand.range(-0.9, 0.9),
        z = rand.range(-0.9, 0.9);
      if ((!lawn && greenF.at(x, z) > -0.05) || !okTree(x, z, 0.09) || screens(x, z) || games.some((f) => f.at(x, z) < 0.05)) continue;
      if (z > (lawn ? 0.05 : 0.35) && Math.abs(x) < (lawn ? 0.62 : 0.45)) continue; // not in front of the building
      spotsT.push([x, z]);
      extra++;
      tree(x, z, ts * rand.range(0.75, 1.05), rand() < 0.3, { stage: 8, order: 3 + spotsT.length * 0.1 });
    }
  if (extra) guess.push(lawn ? 'Where the trees stand' : 'Where the trees stand in the park');
  const prop = (k, o, ...a) => add(k, ...a, { stage: 8, order: 6 + rand(), ...o });
  let lamps = 0,
    benches = 0;
  for (const p of place.points) {
    const [x, z] = T([p.x, p.y]);
    if (!clear(x, z, 0.03)) continue;
    const a = rand() * 6;
    if (p.kind === 'lamp' && lamps < (sight && R > 60 ? 0 : 8)) {
      lamps++;
      prop(
        'lamp',
        {},
        put(
          shape(
            'lp',
            (x, y, z) =>
              Math.min(capsule(x, y, z, [0, -0.02, 0], [0, 0.19, 0], 0.0085), smin(sphere(x, y, z, 0.018), 9, 0.01)) + lumps(x, y, z) * 0.4,
            [-0.03, -0.04, -0.03, 0.03, 0.21, 0.03],
            0.0075,
          ),
          [x, G + 0.01, z],
        ),
        PAL.tar,
      );
      prop(
        'lamp',
        { gloss: 0.6 },
        put(
          shape('lb', (x, y, z) => sphere(x, y, z, 0.024) + lumps(x, y, z) * 0.5, [-0.03, -0.03, -0.03, 0.03, 0.03, 0.03], 0.007),
          [x, G + 0.215, z],
        ),
        '#ffd977',
      );
    }
    if (p.kind === 'bench' && benches < 6) {
      benches++;
      prop(
        'bench',
        {},
        put(
          shape(
            'bn',
            (x, y, z) =>
              Math.min(
                rbox(x, y - 0.03, z, 0.045, 0.007, 0.017, 0.005),
                rbox(x, y - 0.055, z + 0.015, 0.045, 0.014, 0.006, 0.005),
                rbox(Math.abs(x) - 0.032, y - 0.012, z, 0.006, 0.02, 0.014, 0.004),
              ),
            [-0.06, -0.02, -0.04, 0.06, 0.08, 0.04],
            0.0065,
          ),
          [x, G + 0.012, z],
          a,
          crafted ? 1 : clamp(28 / R, 0.5, 1),
        ),
        PAL.pier,
      );
    }
    if (p.kind === 'statue') {
      prop(
        'statue',
        {},
        put(
          shape(
            'pd',
            (x, y, z) =>
              Math.min(rbox(x, y - 0.03, z, 0.03, 0.045, 0.03, 0.008), rbox(x, y + 0.002, z, 0.042, 0.012, 0.042, 0.007)) +
              lumps(x, y, z) * 0.6,
            [-0.06, -0.03, -0.06, 0.06, 0.09, 0.06],
            0.0085,
          ),
          [x, G + 0.01, z],
        ),
        PAL.stone,
      );
      prop(
        'statue',
        { gloss: 0.3 },
        put(
          shape(
            'fg',
            (x, y, z) => {
              let d = capsule(x, y, z, [0, 0, 0], [0, 0.045, 0], 0.0165 - y * 0.09);
              d = smin(d, sphere(x, y - 0.066, z, 0.0125), 0.006);
              d = smin(d, capsule(x, y, z, [0, 0.045, 0], [0.024, 0.07, 0.008], 0.0058), 0.006);
              return d;
            },
            [-0.04, -0.03, -0.04, 0.05, 0.095, 0.04],
            0.006,
          ),
          [x, G + 0.095, z],
          a,
        ),
        PAL.bronze,
      );
      real.push('A mapped statue');
    }
  }
  // something to play on, on each playground
  let toys = 0;
  for (const a of playgrounds) {
    const f = new Field([inUnits(a)], 0.012, 0.06, 0.014),
      s = clamp(((3.4 / R) * 1.6) / 0.15, 0.62, 1.3),
      put_ = [];
    for (let k = 0; k < 160 && put_.length < 3 && toys < 5; k++) {
      const x = rand.range(f.box[0], f.box[2]),
        z = rand.range(f.box[1], f.box[3]);
      if (f.at(x, z) > (k < 90 ? -0.05 : -0.02) || !clear(x, z, 0.05) || put_.some((q) => hyp(q[0] - x, q[1] - z) < 0.2 * s)) continue;
      const o = { stage: 8, order: 6 + toys * 0.2 },
        an = rand() * 6,
        at = [x, 0.05, z],
        stand = (kind, make, box, color) => add('toy', put(shape(kind, make, box, 0.0075), at, an, s), color, o);
      if (put_.length % 2)
        for (const [kind, color] of [
          ['frame', '#4d79b5'],
          ['seats', '#d8574a'],
        ])
          stand(
            `swing-${kind}`,
            kind === 'frame'
              ? (X, Y, Z) =>
                  Math.min(capsule(Math.abs(X), Y, Math.abs(Z), [0.085, -0.01, 0.045], [0.07, 0.14, 0], 0.008), capsule(X, Y, Z, [-0.08, 0.14, 0], [0.08, 0.14, 0], 0.0085)) +
                  lumps(X, Y, Z) * 0.4
              : (X, Y, Z) => rbox(Math.abs(X) - 0.032, Y - 0.045, Z, 0.017, 0.0065, 0.012, 0.004),
            [-0.11, -0.03, -0.07, 0.11, 0.16, 0.07],
            color,
          );
      else
        for (const [kind, color] of [
          ['tower', '#e9b44c'],
          ['chute', '#d8574a'],
        ])
          stand(
            `slide-${kind}`,
            kind === 'tower'
              ? (X, Y, Z) =>
                  Math.min(capsule(Math.abs(X), Y, Math.abs(Z + 0.05), [0.026, -0.01, 0.026], [0.026, 0.12, 0.026], 0.008), rbox(X, Y - 0.08, Z + 0.05, 0.034, 0.008, 0.034, 0.005)) +
                  lumps(X, Y, Z) * 0.4
              : (X, Y, Z) => {
                  const down = segDist(Z, Y, [-0.02, 0.09], [0.1, 0.012]);
                  return Math.max(Math.min(down - 0.007, Math.max(down - 0.018, 0.015 - Math.abs(X))), Math.abs(X) - 0.024) * 0.85;
                },
            [-0.06, -0.03, -0.11, 0.06, 0.15, 0.14],
            color,
          );
      put_.push([x, z]);
      spotsT.push([x, z]);
      toys++;
    }
  }
  if (playgrounds.length) real.push('The playground');
  if (toys) guess.push('What stands on the playground');
  if (fields.length) real.push('The sports field');
  // a little life: a car or two on real streets, a tram on real rails, a few people
  const along = (rs, min) => {
    const r = rs
      .map((r) => r.line.map(T))
      .flatMap((l) => l.slice(1).map((b, i) => [l[i], b]))
      .filter(([a, b]) => hyp(a[0] - b[0], a[1] - b[1]) > 0.1);
    for (let k = 0; k < 80 && r.length; k++) {
      const [a, b] = rand.pick(r),
        t = rand.range(0.15, 0.85),
        x = mix(a[0], b[0], t),
        z = mix(a[1], b[1], t);
      if (hyp(x, z) < 0.8 && hyp(x, z) > min && clear(x, z, 0.05))
        return {
          x,
          z,
          a: Math.atan2(b[0] - a[0], b[1] - a[1]),
          n: [b[1] - a[1], -(b[0] - a[0])].map((v) => v / hyp(a[0] - b[0], a[1] - b[1])),
        };
    }
  };
  const carAt = [];
  if (cars.length)
    for (let k = 0; k < 6 && carAt.length < (R < 80 ? 2 : 3); k++) {
      const c = along(cars, 0.2);
      if (!c || carAt.some((q) => hyp(q.x - c.x, q.z - c.z) < 0.3)) continue;
      carAt.push(c);
      const s = clamp((5.2 / R) * 1.15, 0.085, 0.2),
        x = c.x + c.n[0] * s * 0.2,
        z = c.z + c.n[1] * s * 0.2,
        o = { stage: 8, order: 8 + carAt.length * 0.2 },
        y = 0.041;
      add(
        'car',
        put(
          shape(
            'cb',
            (x, y, z) =>
              smin(rbox(x, y - 0.2, z, 0.2, 0.12, 0.46, 0.1), rbox(x, y - 0.33, z - 0.02, 0.17, 0.13, 0.24, 0.09), 0.06) +
              lumps(x * 0.2, y * 0.2, z * 0.2) * 5,
            [-0.3, 0, -0.55, 0.3, 0.55, 0.55],
            0.034,
          ),
          [x, y, z],
          c.a,
          s,
        ),
        rand.pick(['#d8574a', '#e9b44c', '#5b9bb5', '#f3e3c3']),
        o,
      );
      add(
        'car',
        put(
          shape(
            'cw',
            (x, y, z) => {
              const X = Math.abs(x) - 0.175,
                Z = Math.abs(z) - 0.27;
              return Math.max(hyp(y - 0.1, Z) - 0.1, Math.abs(X) - 0.05) - 0.012;
            },
            [-0.3, -0.05, -0.45, 0.3, 0.25, 0.45],
            0.034,
          ),
          [x, y, z],
          c.a,
          s,
        ),
        '#3d3a40',
        o,
      );
      add(
        'car',
        put(
          shape('cg', (x, y, z) => rbox(x, y - 0.36, z - 0.02, 0.186, 0.055, 0.2, 0.03), [-0.25, 0.25, -0.3, 0.25, 0.48, 0.3], 0.03),
          [x, y, z],
          c.a,
          s,
        ),
        PAL.glass,
        { ...o, gloss: 0.5 },
      );
    }
  const parkCar = (x, z, a, k, n) => {
    const s = k,
      o = { stage: 8, order: 7 + n * 0.2 },
      y = G;
    add(
      'car',
      put(
        shape(
          'cb',
          (x, y, z) =>
            smin(rbox(x, y - 0.2, z, 0.2, 0.12, 0.46, 0.1), rbox(x, y - 0.33, z - 0.02, 0.17, 0.13, 0.24, 0.09), 0.06) +
            lumps(x * 0.2, y * 0.2, z * 0.2) * 5,
          [-0.3, 0, -0.55, 0.3, 0.55, 0.55],
          0.034,
        ),
        [x, y, z],
        a,
        s,
      ),
      ['#4d9bb0', '#d8574a', '#f3e3c3', '#5c9a6b'][n % 4],
      o,
    );
    add(
      'car',
      put(
        shape(
          'cw',
          (x, y, z) => {
            const X = Math.abs(x) - 0.175,
              Z = Math.abs(z) - 0.27;
            return Math.max(hyp(y - 0.1, Z) - 0.1, Math.abs(X) - 0.05) - 0.012;
          },
          [-0.3, -0.05, -0.45, 0.3, 0.25, 0.45],
          0.034,
        ),
        [x, y, z],
        a,
        s,
      ),
      '#3d3a40',
      o,
    );
    add(
      'car',
      put(
        shape('cg', (x, y, z) => rbox(x, y - 0.36, z - 0.02, 0.186, 0.055, 0.2, 0.03), [-0.25, 0.25, -0.3, 0.25, 0.48, 0.3], 0.03),
        [x, y, z],
        a,
        s,
      ),
      PAL.glass,
      { ...o, gloss: 0.5 },
    );
  };
  if (diner) {
    let n = 0;
    for (const [x, z] of [
      [-0.5, 0.34],
      [-0.62, 0.12],
      [0.55, -0.02],
      [0.6, -0.26],
      [-0.62, -0.12],
    ]) {
      if (n > 3 || hyp(x - SG[0], z - SG[1]) < 0.24 || !clear(x, z, 0.09) || (carF && carF.at(x, z) < 0.09)) continue;
      parkCar(x, z, x < 0 ? 1.25 : -1.25, 0.17, n++);
      carAt.push({ x, z });
    }
  }
  if (carAt.length) guess.push('The cars');
  let tram = null;
  if (rails.length && R < 110) {
    tram = along(rails, 0.25);
    if (tram) {
      const s = 0.11,
        o = { stage: 8, order: 8 },
        { x, z, a } = tram,
        y = 0.05;
      add(
        'tram',
        put(
          shape(
            't1',
            (x, y, z) => rbox(x, y - 0.42, z, 0.26, 0.38, 1.15, 0.13) + lumps(x * 0.2, y * 0.2, z * 0.2) * 5,
            [-0.4, -0.05, -1.3, 0.4, 0.9, 1.3],
            0.05,
          ),
          [x, y, z],
          a,
          s,
        ),
        '#3f8f5f',
        o,
      );
      add(
        'tram',
        put(
          shape('t2', (x, y, z) => rbox(x, y - 0.5, z, 0.285, 0.15, 1.02, 0.05), [-0.4, 0.2, -1.2, 0.4, 0.75, 1.2], 0.045),
          [x, y, z],
          a,
          s,
        ),
        '#f3dd9a',
        o,
      );
      add(
        'tram',
        put(
          shape(
            't3',
            (x, y, z) => {
              const Z = Math.abs(((((z / 0.34) % 1) + 1) % 1) - 0.5) * 0.34;
              return Math.max(rbox(x, y - 0.52, z, 0.3, 0.1, 0.95, 0.03), 0.035 - Z);
            },
            [-0.4, 0.3, -1.1, 0.4, 0.72, 1.1],
            0.04,
          ),
          [x, y, z],
          a,
          s,
        ),
        PAL.glass,
        { ...o, gloss: 0.5 },
      );
      guess.push('The tram. Its tracks are real');
    }
  }
  const folk = [],
    crowd = market ? 14 : diner || (crafted && place.hand) ? 8 : 5;
  for (let k = 0; k < (crafted ? 500 : 300) && folk.length < crowd; k++) {
    const x = rand.range(-0.7, 0.7),
      z = rand.range(-0.2, 0.85),
      d = main.f.at(x, z);
    if (d < 0.07 || d > 0.4 || !okTree(x, z, 0.035) || folk.some((q) => hyp(q[0] - x, q[1] - z) < 0.07)) continue;
    folk.push([x, z]);
    const o = { stage: 8, order: 9 + folk.length * 0.15 },
      s = clamp(((1.75 / R) * 1.5) / 0.09, 0.75, 1.7),
      g = greenF && greenF.at(x, z) < 0 ? 0.05 : G,
      vr = folk.length;
    person([x, g, z], s, vr, o);
  }

  if (folk.length) guess.push('The little people');

  // gentle hand wobble over everything, so no line is ruler-straight
  for (const p of pieces) {
    if (p.kind === 'slab' || p.kind === 'letter') continue;
    for (let i = 0; i < p.pos.length; i += 3) {
      const [x, y, z] = [p.pos[i], p.pos[i + 1], p.pos[i + 2]],
        k = smooth(0, 0.4, y);
      p.pos[i] += noise(x * 2.1, y * 2.6, z * 2.1) * 0.017 * k;
      p.pos[i + 2] += noise(x * 2.1 + 9, y * 2.6, z * 2.1) * 0.017 * k;
      p.pos[i + 1] += noise(x * 2.4, 5, z * 2.4) * 0.012 * k;
    }
  }
  if (!(crafted && place.hand) && !sight) real.unshift('The building outline');
  if (tags.start_date) real.push(`The year it was built, ${tags.start_date}`);
  if (scan?.from?.year) laser.push(`The year of the flight, ${scan.from.year}`);
  if (crafted && place.facts) {
    real.splice(0, real.length, ...place.facts.real);
    guess.splice(0, guess.length, ...guess.filter((t) => /Proportions|people|cars/.test(t)), ...place.facts.guess);
    hand = place.facts.hand;
  }
  return {
    pieces,
    real: [...new Set(real)],
    guess: [...new Set(guess)],
    hand,
    laser,
    info: { lat: place.lat, lon: place.lon, radius: R, type, scale: S * R },
  };
}
