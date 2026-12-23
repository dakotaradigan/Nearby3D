// What the street map draws for one tile. It reads the same tiles as the maker, so a tap finds its building at once.
const GREEN = /park|garden|grass|forest|wood|meadow|cemetery|recreation|golf|scrub|playground|pitch/;
// street widths in metres
const WIDE = {
  motorway: 16,
  trunk: 14,
  primary: 13,
  secondary: 12,
  tertiary: 10,
  residential: 8,
  unclassified: 8,
  living_street: 7,
  pedestrian: 6,
  service: 4,
};
export const SIZE = 4096;

/** Rings or lines as two flat lists: x, y, x, y… and where each one ends. A tile holds thousands of them. */
function pack(features, scale = 1, dx = 0, dy = 0) {
  const lines = features.flatMap((f) => f.geom),
    at = new Int16Array(lines.reduce((n, l) => n + l.length * 2, 0)),
    ends = new Uint32Array(lines.length);
  let i = 0;
  lines.forEach((l, k) => {
    for (const [x, y] of l) {
      at[i++] = x * scale - dx;
      at[i++] = y * scale - dy;
    }
    ends[k] = i;
  });
  return { at, ends };
}

/** One tile in units of 1/4096 of its width. */
export async function draw(source, x, y, z) {
  // land and water change little between zooms, and the finest tiles are many times larger
  const up = Math.max(0, z - 12),
    n = 2 ** up,
    far = z < 13,
    base = (name) => source.layer('base', x >> up, y >> up, name, z - up);
  const [build, ways, water, land, use, places] = await Promise.all([
    source.layer('buildings', x, y, 'building', z),
    source.layer('transportation', x, y, 'segment', z),
    base('water'),
    base('land'),
    base('land_use'),
    source.layer('divisions', x >> up, y >> up, 'division', z - up),
  ]);
  const areas = (l) => l.features.filter((f) => f.type === 3),
    green = (l) => areas(l).filter((f) => GREEN.test(f.props.class)),
    part = (list, l) => pack(list, (SIZE * n) / l.extent, (x % n) * SIZE, (y % n) * SIZE);
  const by = {},
    names = [];
  for (const f of ways.features) {
    // from farther away most streets come without a class
    const w = z < 14 && !f.props.subtype ? 1 : f.props.subtype === 'road' && WIDE[f.props.class];
    if (!w || f.type !== 2) continue;
    (by[w] ||= []).push(f);
    if (!far && w >= 8 && f.props['@name'])
      for (const line of f.geom)
        if (line.length > 1) names.push([f.props['@name'], pack([{ geom: [line] }], SIZE / ways.extent).at]);
  }
  return {
    build: pack(areas(build), SIZE / build.extent),
    water: part(areas(water), water),
    green: part([...green(land), ...green(use)], land),
    roads: Object.entries(by).map(([w, list]) => [+w, pack(list, SIZE / ways.extent)]),
    names,
    // towns and neighbourhoods, the best known first
    towns: places.features
      .filter((f) => f.props['@name'] && f.type === 1)
      .map((f) => [f.props['@name'], ...part([f], places).at.slice(0, 2), +f.props['@prominence'] || 0, f.props.subtype === 'locality'])
      .filter(([, a, b]) => a >= 0 && b >= 0 && a < SIZE && b < SIZE)
      .sort((a, b) => b[4] - a[4] || b[3] - a[3])
      .slice(0, 60),
  };
}
