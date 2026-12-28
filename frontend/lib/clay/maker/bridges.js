// Bridges. The map draws them in a layer of their own, apart from the buildings: where a bridge runs, what kind it is, and often how high its towers are.
import { around, prop } from './tiles.js';
import { edgeDist, gather, inPoly, whole } from './place.js';

const hyp = Math.hypot,
  clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
  num = (v) => (parseFloat(v) > 0 ? parseFloat(v) : null),
  tagsOf = (props) => {
    const t = prop({ props }, 'source_tags');
    return t && typeof t === 'object' ? t : {};
  };
const letters = (s = '') =>
  s
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
/**
 * Published facts about a few famous bridges, where the map has a gap. Lengths in metres: `top` of the towers and `deck` over the water or the
 * valley, `main` is the longest span. `form`: a shape that no word on the map tells. `near`: bridges in other towns share the name. `kind`, `arches` and
 * `width`: what the map leaves out or draws in a way that misleads.
 */
const FACTS = [
  { name: '明石海峡大橋', near: [34.617, 135.022], top: 298, deck: 76, main: 1991 },
  { name: 'Tacoma Narrows Bridge', near: [47.269, -122.552], top: 155, deck: 57, main: 853, color: '#8fae9a' },
  { name: 'Viaduc de Millau', near: [44.08, 3.022], top: 343, deck: 245, form: 'masts', color: '#e9e4d8' },
  { name: 'Sydney Harbour Bridge', near: [-33.852, 151.211], crown: 134, deck: 52, main: 503, form: 'over', color: '#7d858c' },
  { name: 'New River Gorge Bridge', near: [38.069, -81.083], deck: 267, main: 518, color: '#9a5a3c' },
  { name: 'Aurora Bridge', near: [47.647, -122.347], deck: 51, main: 244, form: 'rib', color: '#8fa39a' },
  { name: 'Tower Bridge', near: [51.5055, -0.0754], top: 65, deck: 9, form: 'castle', color: '#7fb4d1', stone: '#cdc5b8' },
  { name: 'Hernando de Soto Bridge', near: [35.153, -90.064], deck: 33, crown: 72, main: 274, form: 'bows', arches: 2, color: '#c9ced0' },
  { name: 'Hohenzollernbrücke', near: [50.941, 6.966], main: 168, form: 'bows', arches: 3, color: '#7e9486' },
  { name: 'Bayonne Bridge', near: [40.642, -74.142], crown: 99, deck: 66, main: 511, form: 'over', color: '#8d9299' },
  { name: 'Hell Gate Bridge', near: [40.782, -73.922], deck: 41, main: 310, form: 'over', color: '#8f4f4a' },
  { name: 'Fremont Bridge', near: [45.538, -122.683], crown: 116, deck: 53, main: 383, form: 'over', color: '#8fa08f' },
  { name: '卢浦大桥', near: [31.191, 121.475], crown: 100, deck: 46, main: 550, form: 'over', color: '#d5dade' },
  { name: 'Gateshead Millennium Bridge', near: [54.97, -1.599], form: 'over', width: 8, color: '#e6e3da' },
  { name: 'St. Johns Bridge', near: [45.585, -122.765], top: 120, deck: 62, main: 368, color: '#7fa58c' },
  { name: 'Saint Johns Bridge', near: [45.585, -122.765], top: 120, deck: 62, main: 368, color: '#7fa58c' },
  { name: 'Sunshine Skyway Bridge', near: [27.6203, -82.6556], kind: 'cable', top: 131, deck: 55, main: 366, form: 'masts', color: '#d9d2c4', rope: '#e8b93c' },
  { name: 'Deception Pass Bridge', near: [48.406, -122.645], kind: 'arch', deck: 55, main: 156, form: 'rib', color: '#7f9a83' },
  { name: 'Bixby Creek Bridge', near: [36.371, -121.902], kind: 'arch', deck: 79, main: 110, form: 'rib', color: '#dcd3c2' },
  { name: 'Ponte Luiz I', near: [41.14, -8.609], main: 172, form: 'rib', color: '#8f959c' },
  { name: 'Ponte di Rialto', near: [45.438, 12.336], kind: 'arch', main: 32, form: 'shops', arches: 1, stone: '#ebe4d6' },
  { name: 'Ponte Vecchio', near: [43.768, 11.253], kind: 'arch', form: 'shops', arches: 3, stone: '#d6ab6c' },
  { name: 'Pulteney Bridge', near: [51.383, -2.358], kind: 'arch', form: 'shops', arches: 3, stone: '#dcc08a' },
  { name: 'Stari most', near: [43.337, 17.815], kind: 'arch', deck: 19, main: 27, arches: 1, stone: '#ddd3bf' },
];
// a street that is called a bridge, in the languages of most maps
export const BRIDGE = /bridge|viaduct|br(ü|ue)cke|\bpont\b|\bponte\b|puente|viaduc|\bbrug\b|\bbro(n|en)?\b|\bmost\b|köprü|силта|silta|мост|міст|橋|桥|大橋|대교|γέφυρα|पुल/iu;

// a large shape that says how it is built is a bridge, also when the map files it under the supports, like the Sydney Harbour Bridge
const built = (f) => f.type === 3 && !!tagsOf(f.props)['bridge:structure'] && f.props['@name'] && longWay(...f.geom)[0] > 120,
  isBridge = (f) => f.props.subtype === 'bridge' && !/boardwalk/.test(f.props.class) && (f.props.class !== 'bridge_support' || built(f));
const spread = (points, u) => {
  const at = points.map((p) => p[0] * u[0] + p[1] * u[1]);
  return [Math.min(...at), Math.max(...at)];
};
/** The long way of some lines or outlines: how far they reach that way, and the direction. Long edges count most, so the corners of a wide bridge do not turn it. */
function longWay(...lines) {
  let x = 0,
    y = 0;
  for (const l of lines)
    for (let i = 1; i < l.length; i++) {
      const [dx, dy] = [l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]],
        d = hyp(dx, dy) || 1;
      // a line has no front and no back, so count half turns. A long edge counts more than its share
      x += (dx * dx - dy * dy) * d ** 0.5 / d;
      y += (2 * dx * dy) * d ** 0.5 / d;
    }
  const a = Math.atan2(y, x) / 2,
    u = [Math.cos(a), Math.sin(a)],
    [from, to] = spread(lines.flat(), u);
  return [to - from, u];
}
/** The middle line of a bridge, from one end to the other, and how wide the bridge is. Bridges bend a little, so the outline is cut into slices. */
export function spine(polys) {
  const points = polys.flatMap((p) => p[0]),
    [, u] = longWay(...polys.map(([r]) => [...r, r[0]])),
    v = [-u[1], u[0]],
    [a, b] = spread(points, u),
    n = clamp(Math.round((b - a) / 25), 8, 60),
    line = [],
    wide = [];
  for (let i = 0; i <= n; i++) {
    const s = a + ((b - a) * clamp(i, 0.12, n - 0.12)) / n,
      cuts = [];
    for (const [r] of polys)
      r.forEach((p, k) => {
        const q = r[(k + 1) % r.length],
          [sp, sq] = [p, q].map((o) => o[0] * u[0] + o[1] * u[1] - s);
        if (sp > 0 === sq > 0) return;
        const t = sp / (sp - sq),
          x = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        cuts.push(x[0] * v[0] + x[1] * v[1]);
      });
    if (cuts.length < 2) continue; // open water between two halves
    const [low, high] = [Math.min(...cuts), Math.max(...cuts)],
      mid = (low + high) / 2,
      end = a + ((b - a) * i) / n;
    wide.push(high - low);
    line.push([u[0] * end + v[0] * mid, u[1] * end + v[1] * mid]);
  }
  wide.sort((p, q) => p - q);
  const size = polys.reduce((s, p) => s + p.reduce((t, r, i) => t + (i ? -1 : 1) * Math.abs(r.reduce((a, [x, y], k) => a + x * r[(k + 1) % r.length][1] - y * r[(k + 1) % r.length][0], 0) / 2), 0), 0);
  return { line, width: Math.min(wide[wide.length >> 1] || 0, size / (lengthOf(line) || 1)) };
}
/** Where a point lies along a line: how far from its start, and how far from the line. */
export function along(line, [x, y]) {
  let from = 0,
    best = { at: 0, off: 1e9 };
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]],
      d = [b[0] - a[0], b[1] - a[1]],
      l = hyp(...d),
      raw = ((x - a[0]) * d[0] + (y - a[1]) * d[1]) / (l || 1),
      // beyond the first and the last point the line goes on
      t = clamp(raw, i === 1 ? -1e9 : 0, i === line.length - 1 ? 1e9 : l),
      off = hyp(x - a[0] - (d[0] / l) * t, y - a[1] - (d[1] / l) * t);
    if (off < best.off) best = { at: from + t, off };
    from += l;
  }
  return best;
}
const lengthOf = (line) => line.slice(1).reduce((s, p, i) => s + hyp(p[0] - line[i][0], p[1] - line[i][1]), 0);
const pointAt = (line, at) => {
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]],
      l = hyp(b[0] - a[0], b[1] - a[1]);
    if (at <= l || i === line.length - 1) return [a[0] + ((b[0] - a[0]) * at) / l, a[1] + ((b[1] - a[1]) * at) / l];
    at -= l;
  }
};

/** The part of the map that holds whole bridges: read on over the edge of a tile as long as one of them is cut there. */
async function read(source, lat, lon, reach, mine = () => true) {
  for (let turn = 0; ; turn++) {
    const { infrastructure = [] } = await around(source, lat, lon, reach, { base: ['infrastructure'] }),
      all = infrastructure.filter((f) => f.props.subtype === 'bridge'),
      far = all.filter((f) => f.type === 3 && f.cut && mine(f)).reduce((m, f) => Math.max(m, f.cut), 0);
    if (far <= reach || turn > 3 || far > 6000) return all;
    reach = far + 5;
  }
}

/**
 * The bridges close to a position that have a name of their own, in the form that `closest` gives for buildings, with `sight: 'bridge'`.
 * A footbridge without a name, or a short one, is a part of its street, not a place to visit.
 */
export async function bridges(source, lat, lon, reach = 120) {
  const close = (f) => f.type === 3 && isBridge(f) && whole([f]).some((b) => b.polys.some((p) => inPoly(p, 0, 0) || edgeDist(p, 0, 0) < reach)),
    all = await read(source, lat, lon, reach, close),
    lines = all.filter((f) => f.type === 2 && isBridge(f)),
    found = [];
  for (const b of whole(all.filter((f) => f.type === 3 && isBridge(f)))) {
    const near = b.polys.some((p) => inPoly(p, 0, 0)) ? 0 : Math.min(...b.polys.map((p) => edgeDist(p, 0, 0)));
    if (near > reach) continue;
    const on = lines.filter((f) => f.geom.some((g) => g.some((p) => b.polys.some((q) => inPoly(q, ...p))))),
      named = on.map((f) => tagsOf(f.props)['bridge:name'] || (BRIDGE.test(f.props['@name']) && f.props['@name'])).filter(Boolean),
      name = b.props['@name'] || named[0];
    if (!name) continue;
    const [long] = longWay(...b.polys.map((p) => [...p[0], p[0][0]]));
    if (long < 45) continue;
    found.push({ id: b.id, name, distance: near, polys: b.polys, props: { ...b.props, '@name': name }, long, lines: on.map((f) => f.props) });
  }
  // a bridge with an island in the middle, or with ramps of its own, comes in pieces that follow each other
  for (let i = 0; i < found.length; i++)
    for (let k = found.length - 1; k > i; k--) {
      const [p, q] = [found[i], found[k]].map((b) => b.polys.flatMap((r) => r[0]));
      if (found[i].name !== found[k].name) continue;
      const [, u] = longWay(...found[found[i].long > found[k].long ? i : k].polys.map(([r]) => [...r, r[0]])),
        gap = (d) => {
          const [a, b] = [spread(p, d), spread(q, d)];
          return (Math.max(a[0], b[0]) - Math.min(a[1], b[1])) / Math.min(a[1] - a[0], b[1] - b[0]);
        };
      // one after the other, and not side by side
      if (gap(u) < -0.3 || gap(u) * Math.min(found[i].long, found[k].long) > 90 || gap([-u[1], u[0]]) > -0.3) continue;
      const [one, two] = [found[i], found.splice(k, 1)[0]];
      if (two.long > one.long) Object.assign(one, { id: two.id, props: two.props });
      Object.assign(one, { distance: Math.min(one.distance, two.distance), polys: [...one.polys, ...two.polys], lines: [...one.lines, ...two.lines] });
      one.long = longWay(...one.polys.map(([r]) => [...r, r[0]]))[0];
      k = found.length;
    }
  // many old bridges are only a street with a name: "Ponte di Rialto". Then the line gives the shape
  const loose = new Map();
  for (const f of lines) {
    const t = tagsOf(f.props),
      name = t['bridge:name'] || (BRIDGE.test(f.props['@name']) && f.props['@name']);
    if (!name || found.some((b) => letters(b.name) === letters(name) || f.geom.some((g) => g.some((p) => b.polys.some((q) => inPoly(q, ...p)))))) continue;
    if (!loose.has(name)) loose.set(name, []);
    loose.get(name).push(f);
  }
  for (const [name, fs] of loose) {
    const points = fs.flatMap((f) => f.geom.flat()),
      [long, u] = longWay(...fs.flatMap((f) => f.geom)),
      v = [-u[1], u[0]],
      [a, b] = spread(points, u),
      [low, high] = spread(points, v),
      half = Math.max((high - low) / 2, (num(fs[0].props.width_rules) || (/footway|path|steps|pedestrian/.test(tagsOf(fs[0].props).highway) ? 4 : 10)) / 2),
      mid = (low + high) / 2,
      ring = [[a, -half], [b, -half], [b, half], [a, half]].map(([s, d]) => [u[0] * s + v[0] * (mid + d), u[1] * s + v[1] * (mid + d)]),
      near = inPoly([ring], 0, 0) ? 0 : edgeDist([ring], 0, 0);
    if (long < 25 || half > 0.35 * long || near > reach) continue;
    found.push({ id: fs[0].props.id, name, distance: near, polys: [[ring]], props: { ...fs[0].props, '@name': name }, long, lines: fs.map((f) => f.props) });
  }
  return found.map(({ long, ...b }) => ({
    ...b,
    sight: 'bridge',
    size: long * 10,
    // a bridge over the street is rarely what a person at home means
    score: b.distance + (b.distance && long < 250 ? 12 : 0),
  }));
}

const COLORS = ['#c95f4b', '#6f97ad', '#7c9a7e', '#8a8f98'];
/** What the map says about one bridge: its middle line, what it is, where its towers and piers stand. Lengths in metres. */
export async function survey(source, lat, lon, bridge) {
  const { line, width: wide } = spine(bridge.polys),
    L = lengthOf(line),
    reach = 40 + Math.max(...line.map((p) => hyp(...p))),
    [all, { water = [] }, { building: homes = [], building_part: pieces = [] }] = await Promise.all([
      read(source, lat, lon, reach),
      around(source, lat, lon, reach, { base: ['water'] }),
      around(source, lat, lon, reach, { buildings: ['building', 'building_part'] }),
    ]),
    tags = tagsOf(bridge.props),
    facts = FACTS.find((f) => letters(f.name) === letters(bridge.name) && hyp((f.near[0] - lat) * 111, (f.near[1] - lon) * 111 * Math.cos((lat * Math.PI) / 180)) < 5) || {},
    width = facts.width || wide,
    typed = [],
    known = {},
    lakes = whole(water.filter((f) => f.type === 3)).flatMap((b) => b.polys),
    // what goes over it. A bridge with an outline of its own and no path on it says nothing
    ways = bridge.lines.map((p) => tagsOf(p)).map((t) => t.railway || t.highway).filter(Boolean),
    only = (kinds) => ways.length > 0 && ways.every((w) => kinds.test(w));
  // ---------- what stands under it and on it ----------
  const partsOf = new Map();
  for (const f of pieces) {
    const list = partsOf.get(f.props.building_id) || [];
    list.push(f.props);
    partsOf.set(f.props.building_id, list);
  }
  const stands = [];
  const stand = (points, h, props, more = {}) => {
    const c = [0, 1].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length),
      { at, off } = along(line, c);
    if (off > width / 2 + 14 || at < -30 || at > L + 30) return;
    const t = tagsOf(props);
    stands.push({ at, h, color: props.facade_color || t['building:colour'] || t.colour, stone: /stone|brick|masonry/.test(`${t.material} ${t['building:material']} ${props.facade_material}`), ...more });
  };
  for (const f of all) if (f.props.class === 'bridge_support') stand(f.geom.flat(), num(f.props.height), f.props, { end: /abutment/.test(tagsOf(f.props)['bridge:support']) });
  const kept = [];
  for (const b of whole(homes)) {
    const parts = partsOf.get(b.id) || [];
    if (!(b.props.class === 'bridge_structure' || /\b(tower|pylon|pylons|pier|anchorage)\b/i.test(b.props['@name'] || ''))) continue;
    const tallest = parts.reduce((m, p) => ((num(p.height) || 0) > (num(m?.height) || 0) ? p : m), null);
    for (const p of b.polys) stand(p[0], Math.max(num(b.props.height) || 0, num(tallest?.height) || 0) || null, { ...b.props, facade_color: b.props.facade_color || tallest?.facade_color });
    kept.push(b.id);
  }
  // two legs of one tower, and its foot, are one tower
  const groups = [];
  for (const s of stands.sort((a, b) => a.at - b.at)) {
    const last = groups[groups.length - 1];
    if (last && s.at - last.at < Math.max(18, width * 0.9)) {
      last.n++;
      last.at += (s.at - last.at) / last.n;
      if ((s.h || 0) > (last.h || 0)) Object.assign(last, { h: s.h, color: s.color || last.color });
      last.stone ||= s.stone;
      last.end &&= s.end;
    } else groups.push({ ...s, n: 1 });
  }

  // ---------- what kind of bridge ----------
  const said = [tags['bridge:structure'], ...bridge.lines.map((p) => tagsOf(p)['bridge:structure']), tags.bridge].filter(Boolean).join(' '),
    highest = Math.max(0, ...groups.map((g) => g.h || 0));
  let deck = facts.deck || num(bridge.props.height) || null;
  // some maps give the height of the very top
  if (!facts.deck && deck > 0.55 * highest && highest > 30) deck = null;
  if (facts.deck) typed.push(`The road, ${facts.deck} m up`);
  else if (deck) known.deck = true;
  const floats = /floating|pontoon/.test(said);
  let kind = floats
    ? 'beam'
    : /suspension/.test(said)
    ? 'suspension'
    : /cable/.test(said)
      ? 'cable'
      : /cantilever/.test(said)
        ? 'cantilever'
        : /arch|humpback/.test(said)
          ? 'arch'
          : /truss/.test(said)
            ? 'truss'
            : /movable|bascule|lift|swing/.test(`${said} ${bridge.props.class}`)
              ? 'movable'
              : null;
  known.kind = !!kind;
  if (facts.kind && facts.kind !== kind) {
    kind = facts.kind;
    known.kind = false;
    typed.push('What kind of bridge it is');
  }
  // towers that rise far over a bridge of an unknown kind carry it
  const tallOnes = groups.filter((g) => g.h > Math.max(30, 1.7 * (deck || 0)) && g.h > 0.6 * highest);
  if (!kind) kind = tallOnes.length > 1 && L > 250 ? 'suspension' : 'beam';
  if (kind === 'movable') kind = tallOnes.length > 1 ? 'suspension' : 'beam';
  // a cantilever bridge that is known by its towers. Without them, all its steel is under the road, and it looks like an arch
  if (kind === 'cantilever' && !tallOnes.length) kind = 'arch';

  // ---------- its towers ----------
  let towers = [];
  if (/suspension|cable|cantilever/.test(kind)) {
    towers = tallOnes.length ? tallOnes : groups.filter((g) => !g.end && g.at > 0.08 * L && g.at < 0.92 * L);
    if (facts.main && tallOnes.length < 2) {
      // the published span fills in what the map leaves out: both towers, or the second one
      const c = along(line, [(facts.near[1] - lon) * 111320 * Math.cos((lat * Math.PI) / 180), (facts.near[0] - lat) * 111320]),
        one = tallOnes[0]?.at,
        mid = one != null ? [one - facts.main / 2, one + facts.main / 2].sort((p, q) => Math.abs(p - L / 2) - Math.abs(q - L / 2))[0] : L > 6 * facts.main && c.off < 100 ? c.at : L / 2;
      towers = [mid - facts.main / 2, mid + facts.main / 2].map((at) => ({ ...tallOnes.find((t) => Math.abs(t.at - at) < 1), at }));
    } else if (!towers.length || towers.length > 8) {
      towers = (kind === 'cantilever' ? [0.18, 0.5, 0.82] : [0.24, 0.76]).map((t) => ({ at: t * L }));
    } else known.stands = true;
  } else if (kind === 'arch' && tallOnes.length > 1) towers = tallOnes;
  const gaps = towers.slice(1).map((t, i) => t.at - towers[i].at),
    main = Math.max(...(gaps.length ? gaps : [0.6 * L]));
  if (towers.length && facts.top) typed.push(`The towers, ${facts.top} m high`);
  else if (towers.some((t) => t.h)) known.top = Math.round(highest);
  // engineers build the towers of a hanging bridge about a tenth of its span over the road, and those of a bridge on stays about a fifth
  const rise = main * (kind === 'suspension' ? 0.105 : kind === 'cable' ? 0.21 : 0.1),
    top = facts.top || (towers.some((t) => t.h) ? highest : towers.length ? (deck || clamp(0.05 * main, 10, 65)) + rise : 0);
  // an arch of stone, or one of steel? The map seldom tells. Old ones, short ones and those with a word about stone are of stone
  const stony = /stone|brick|masonry|mass concrete|sandstone|granite|limestone/.test(`${tags.material} ${tags['building:material']}`) || /viaduct|aqueduct/.test(bridge.props.class),
    built_ = num(String(tags.start_date || '').match(/\d{4}/)?.[0]),
    masonry = kind === 'arch' && !/over|rib|bows/.test(facts.form) && tallOnes.length < 2 && (facts.arches > 0 || stony || (built_ ? built_ < 1890 : L < 330) || (L < 330 && !facts.main));
  deck ??= floats ? 4 : top ? 0.33 * top : masonry ? clamp(0.06 * L, 6, 16) : kind === 'beam' ? clamp(0.03 * L, 6, 30) : clamp(0.06 * L, 6, 45);
  if (facts.main) typed.push(`The longest span, ${facts.main.toLocaleString('en')} m`);
  if (facts.arches) typed.push(`How many arches it has: ${facts.arches}`);
  // where it crosses the most water
  let wet = null;
  if (!towers.length) {
    let run = 0;
    for (let s = 0; s <= L; s += 8) {
      const on = lakes.some((p) => inPoly(p, ...pointAt(line, s)));
      run = on ? run + 8 : 0;
      if (run > (wet?.long || 60)) wet = { long: run, at: s - run / 2 };
    }
  }
  if (facts.crown) typed.push(`The top of the arch, ${facts.crown} m high`);
  if (facts.color) typed.push('The color');
  const painted = [tags.colour, ...towers.map((t) => t.color), ...groups.map((g) => g.color)].find((c) => /^#[0-9a-f]{3,6}$/i.test(c || '')),
    // a stone tower does not tell the color of the steel
    steel = /^#[0-9a-f]{3,6}$/i.test(tags.colour || '') ? tags.colour : towers.some((t) => t.stone) ? null : painted;
  known.color = !facts.color && !!(steel || painted);
  const hash = [...String(bridge.name)].reduce((s, c) => s + c.charCodeAt(0), 0);
  return {
    line,
    length: L,
    width,
    kind,
    form: facts.form || (floats ? 'float' : kind === 'arch' && !masonry ? 'over' : null),
    masonry,
    arches: facts.arches || null,
    foot: only(/^(footway|pedestrian|path|steps|cycleway|corridor)$/),
    rail: only(/^(rail|light_rail|subway|tram|narrow_gauge|preserved|disused|funicular|monorail)$/),
    wet: wet && Math.round(wet.at),
    main: facts.main || null,
    crown: facts.crown || null,
    deck,
    top,
    towers: towers.map((t) => ({ at: t.at, h: facts.top || t.h || top, stone: !!t.stone, color: t.color || null })),
    piers: groups.filter((g) => !towers.includes(g) && !g.end && g.at > 0.02 * L && g.at < 0.98 * L).map((g) => g.at),
    color: facts.color || steel || (kind === 'arch' ? null : COLORS[hash % COLORS.length]),
    rope: facts.rope || null,
    stone: facts.stone || (painted && !steel ? painted : null),
    old: built_,
    known,
    typed,
    kept,
  };
}

/** Which piece of a bridge goes on the base: the middle of that piece, and the radius. A long approach road runs over the rim. */
export function frame(b, [x, y] = [0, 0]) {
  const { towers, length: L, line } = b;
  if (towers.length > 1) {
    const [a, z] = [towers[0].at, towers[towers.length - 1].at],
      half = (z - a) / 2,
      mid = (a + z) / 2,
      to = Math.min(mid, L - mid);
    return { at: mid, radius: clamp(to / 0.93, half / 0.68, half / 0.5) };
  }
  const longest = b.main && b.kind === 'arch' ? clamp((b.main * (b.form === 'bows' ? b.arches : 1)) / 1.25, 32, 460) : b.form === 'float' ? 300 : 420,
    radius = clamp(L / 2 / 0.93, 32, longest);
  if (towers.length) return { at: towers[0].at, radius: Math.min(radius, Math.max(towers[0].at, L - towers[0].at) / 0.93) };
  const at = L / 2 / 0.93 > longest ? clamp(b.wet ?? along(line, [x, y]).at, 0.8 * longest, L - 0.8 * longest) : L / 2;
  return { at, radius };
}

/** A bridge (from `bridges`) and its surroundings, in the form that `gather` gives for a building. The clay maker reads the bridge from `form`. */
export async function gatherBridge(source, lat, lon, bridge) {
  const b = await survey(source, lat, lon, bridge),
    { at, radius } = frame(b),
    c = pointAt(b.line, at),
    half = Math.max(b.width / 2, 0.036 * radius),
    // the outline of the road, as wide as it is in clay
    side = (k) =>
      b.line.map((p, i) => {
        const [q, r] = [b.line[Math.max(0, i - 1)], b.line[Math.min(b.line.length - 1, i + 1)]],
          l = hyp(r[0] - q[0], r[1] - q[1]) || 1;
        return [p[0] - (k * half * (r[1] - q[1])) / l, p[1] + (k * half * (r[0] - q[0])) / l];
      }),
    ring = [...side(-1), ...side(1).reverse()],
    place = await gather(source, lat, lon, { id: bridge.id, name: bridge.name, props: { '@name': bridge.name }, polys: [[ring]], frame: { middle: c, radius, kept: b.kept } }),
    [p, q] = [pointAt(b.line, Math.max(0, at - 0.4 * radius)), pointAt(b.line, Math.min(b.length, at + 0.4 * radius))],
    l = hyp(q[0] - p[0], q[1] - p[1]) || 1,
    n = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l],
    r1 = (v) => +v.toFixed(1),
    { line, kept, wet, ...rest } = b;
  return {
    ...place,
    // people look at a bridge from its south side, or from the east
    front: (n[1] < -0.35 || (Math.abs(n[1]) <= 0.35 && n[0] > 0) ? n : n.map((v) => -v)).map((v) => +v.toFixed(3)),
    form: { sight: 'bridge', ...rest, half: r1(half), at: r1(at), line: line.map((o) => [r1(o[0] - c[0]), r1(o[1] - c[1])]) },
  };
}
