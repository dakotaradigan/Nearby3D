// Landmarks that the map knows only as a dot, or as an outline that says nothing about their shape. Each one is made by hand (see monuments.js),
// and stands at its real place, with the real streets, water and trees of the map around it.
import { gather, inPoly, middle } from './place.js';

const hyp = Math.hypot;
/**
 * `at`: latitude and longitude. `radius`: how many metres of the world go on the base. `foot`: the ground that the landmark takes, as a radius in metres.
 * `facing`: the compass direction that people see it from. `scale` makes it larger than life. `bare`: no trees around it but those on the map.
 * `facts`: what is published about it.
 */
export const SIGHTS = [
  { name: 'Statue of Liberty', at: [40.68925, -74.0445], kind: 'liberty', radius: 128, foot: 62, facing: 142, scale: 1.22, color: '#93b3a4', facts: ['Height, 93 m from the ground to the torch', 'The right arm holds the torch, the left arm holds the tablet'] },
  { name: 'Christ the Redeemer', at: [-22.9519, -43.2105], kind: 'redeemer', radius: 60, foot: 46, facing: 80, color: '#ece5d8', facts: ['Height of the statue, 30 m'] },
  { name: 'Hollywood Sign', at: [34.13406, -118.32159], kind: 'hollywood', radius: 78, foot: 72, facing: 190, color: '#fffaf0', facts: ['Height of the letters, 14 m'] },
  { name: 'Mount Rushmore', at: [43.8791, -103.4591], kind: 'rushmore', radius: 75, foot: 62, facing: 135, color: '#cdc2b2', facts: ['Who they are, from left to right: Washington, Jefferson, Roosevelt, Lincoln', 'Height of the faces, 18 m'] },
  { name: 'Stonehenge', at: [51.17888, -1.82622], kind: 'henge', radius: 23.5, foot: 17, facing: 165, bare: true, color: '#b9b2a4', facts: ['Three pairs of the inner stones are complete'] },
  { name: 'Gateway Arch', at: [38.62468, -90.18479], kind: 'arch', radius: 140, foot: 20, facing: 90, color: '#c5cbd0', facts: ['Height and width, 192 m each'] },
  { name: 'Washington Monument', at: [38.88948, -77.03524], kind: 'obelisk', radius: 62, foot: 14, facing: 200, color: '#eee6d8', facts: ['Height, 169 m', 'Two colors of stone'] },
  { name: 'Great Sphinx of Giza', at: [29.97526, 31.13758], kind: 'sphinx', radius: 46, foot: 34, facing: 125, color: '#d9bd92', facts: ['Length, 73 m', 'It looks to the east'] },
  { name: 'Seattle Great Wheel', at: [47.60612, -122.34253], kind: 'wheel', radius: 48, foot: 15, facing: 150, color: '#f3f1ea', cabins: 42, facts: ['Height, 53 m', 'Number of cabins, 42'] },
  { name: 'London Eye', at: [51.50332, -0.11955], kind: 'wheel', radius: 122, foot: 26, facing: 285, color: '#eef1f2', cabins: 32, round: true, facts: ['Height, 135 m', 'Number of cabins, 32'] },
  { name: 'High Roller', at: [36.11757, -115.16819], kind: 'wheel', radius: 152, foot: 34, facing: 270, color: '#e7eaee', cabins: 28, round: true, facts: ['Height, 168 m', 'Number of cabins, 28'] },
  { name: 'Singapore Flyer', at: [1.28929, 103.86314], kind: 'wheel', radius: 150, foot: 34, facing: 230, color: '#eef1f2', cabins: 28, round: true, facts: ['Height, 165 m', 'Number of cabins, 28'] },
].map((s) => ({ ...s, id: `sight:${s.name.toLowerCase().replace(/[^a-z]+/g, '-')}` }));

const letters = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/**
 * The landmarks close to a position, in the form that `closest` gives for buildings, with `sight` for their kind. Needs no map.
 * `name` is what a person came for: the point of "Mount Rushmore National Memorial" is the park around it, and not the faces. `id`: the one they picked.
 */
export function sights(lat, lon, name, id) {
  const found = [];
  for (const s of SIGHTS) {
    const x = (s.at[1] - lon) * 111320 * Math.cos((lat * Math.PI) / 180),
      y = (s.at[0] - lat) * 111132,
      d = hyp(x, y),
      ring = Array.from({ length: 24 }, (_, i) => [x + s.foot * Math.cos((i * Math.PI) / 12), y + s.foot * Math.sin((i * Math.PI) / 12)]),
      distance = Math.max(0, d - s.foot);
    if (distance > (s.id === id || (name && letters(name).includes(letters(s.name))) ? 2500 : 120)) continue;
    found.push({ ...s, sight: s.kind, distance, score: distance, middle: [x, y], polys: [[ring]], props: { '@name': s.name }, size: Math.PI * s.foot * s.foot });
  }
  return found;
}

/** Does this building of the map stand where the landmark stands? Then it is the landmark itself, or its foot. */
export const under = (s, polys) => polys.some((p) => inPoly(p, ...s.middle) || hyp(...middle([p]).map((v, i) => v - s.middle[i])) < 0.8 * s.foot);

/** A landmark (from `sights`) and its surroundings, in the form that `gather` gives for a building. The clay maker reads the landmark from `form`. */
export async function gatherSight(source, lat, lon, s) {
  const place = await gather(source, lat, lon, { id: s.id, name: s.name, props: s.props, polys: s.polys, frame: { middle: s.middle, radius: s.radius, clear: (polys) => under(s, polys) } }),
    a = (s.facing * Math.PI) / 180,
    { kind, foot, color, facts, scale, bare, cabins, round } = s;
  return { ...place, front: [+Math.sin(a).toFixed(3), +Math.cos(a).toFixed(3)], form: { sight: kind, foot, color, typed: facts, ...(scale && { scale }), ...(bare && { bare }), ...(cabins && { cabins }), ...(round && { round }) } };
}
