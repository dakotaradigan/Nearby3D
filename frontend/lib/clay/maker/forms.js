// Shapes that are not a box with a roof. The map draws them, but the rules for houses do not fit them.
import { area, hyp, inside } from './sdf.js';

const CURVED = /^(round|dome)$/;
const around = (r) => r.reduce((s, p, i) => s + hyp(r[(i + 1) % r.length][0] - p[0], r[(i + 1) % r.length][1] - p[1]), 0);

/**
 * Curved roofs that the map draws piece by piece without a height, like the sails of an opera house.
 * Such a piece is all roof: it springs from the building under it, and it is about as tall as it is wide.
 * Pieces that meet along a ridge are one shell: there they carry no eave, so the shell comes to a point.
 * `vols` are the volumes of one building, in clay units (base radius 1); `R` is that radius in metres.
 * Each piece of a shell gets `v.shell`, and `v.inner`: its edges along the ridge. A thin strip that only marks a ridge gets `v.gone`.
 */
export function shells(vols, R, base) {
  const ring = (v) => v.polys[0][0],
    size = (v) => Math.abs(area(ring(v))) * R * R,
    // a ridge beam drawn as its own part: long, and about as thin as a wall
    strip = (v) => !v.main && v.noH && !v.tags['roof:shape'] && (2 * size(v)) / (around(ring(v)) * R) < 1.7,
    pieces = vols.filter((v) => !v.main && v.noH && CURVED.test(v.tags['roof:shape'] || '') && size(v) > 12),
    strips = vols.filter(strip);
  if (!pieces.length) return [];
  const all = [...pieces, ...strips],
    lead = new Map(all.map((v) => [v, v])),
    find = (v) => (lead.get(v) === v ? v : (lead.set(v, find(lead.get(v))), lead.get(v))),
    join = (a, b) => lead.set(find(a), find(b)),
    layer = (v) => parseFloat(v.tags.layer) || 0;
  for (const v of pieces) {
    const r = ring(v),
      s = area(r) > 0 ? 1 : -1;
    v.inner = new Set();
    r.forEach((a, i) => {
      const b = r[(i + 1) % r.length],
        L = hyp(b[0] - a[0], b[1] - a[1]);
      if (L * R < 3) return;
      const N = [(s * (b[1] - a[1])) / L, (-s * (b[0] - a[0])) / L],
        hits = new Map();
      // what lies just across this edge: the other half of the same shell, or the beam between the two
      for (const t of [0.25, 0.5, 0.75])
        for (const d of [0.5, 2]) {
          const p = [a[0] + (b[0] - a[0]) * t + (N[0] * d) / R, a[1] + (b[1] - a[1]) * t + (N[1] * d) / R],
            q = all.find((u) => u !== v && (strips.includes(u) || (u.tags['roof:shape'] === v.tags['roof:shape'] && layer(u) === layer(v))) && inside(u.polys[0], ...p));
          if (q) hits.set(q, (hits.get(q) || 0) + 1);
        }
      for (const [q, n] of hits)
        if (n > 1) {
          v.inner.add(i);
          join(v, q);
        }
    });
  }
  const groups = new Map();
  for (const v of pieces) groups.set(find(v), [...(groups.get(find(v)) || []), v]);
  const found = [...groups.values()].map((parts) => ({ parts, layer: Math.max(...parts.map(layer)), size: parts.reduce((s, v) => s + size(v), 0) })),
    lowest = Math.min(...found.map((g) => g.layer));
  for (const g of found) {
    // a shell is about as tall as it is wide, a dome half of that. A piece that the map lays over others stands higher
    g.rise = Math.sqrt(g.size) * (g.parts.some((v) => v.inner.size) ? 1 : 0.6) * (1 + 0.3 * Math.min(3, g.layer - lowest));
    for (const v of g.parts) {
      if (v.inner.size === ring(v).length) v.inner.clear();
      Object.assign(v, { shell: g, min: base, H: base + g.rise, rH: g.rise });
    }
  }
  for (const v of strips) if (found.some((g) => g.parts.some((p) => find(p) === find(v)))) v.gone = true;
  for (const g of found) g.beams = strips.filter((v) => find(v) === find(g.parts[0]));
  for (const g of found) lean(g, found, R);
  return found;
}

/**
 * A sail leans: its ridge climbs from the tail to the prow, and there the shell is cut open.
 * The map tells which end is the prow. People draw what they see from above, so the prow of a shell lies over the lower shell in front of it,
 * and its tail lies under the higher shell behind it. Between the prow and the widest point, the outline is the open mouth: `v.open`.
 */
function lean(g, all, R) {
  const ridge = g.parts.flatMap((v) => [...v.inner].map((i) => [v.polys[0][0][i], v.polys[0][0][(i + 1) % v.polys[0][0].length]]));
  for (const v of g.parts) v.open = new Set();
  if (!ridge.length) return;
  const [a, b] = ridge.reduce((m, e) => (hyp(e[1][0] - e[0][0], e[1][1] - e[0][1]) > hyp(m[1][0] - m[0][0], m[1][1] - m[0][1]) ? e : m)),
    L = hyp(b[0] - a[0], b[1] - a[1]),
    d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L],
    along = (p) => (p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1],
    off = (p) => Math.abs((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]),
    // only what lies on the line of the ridge counts as ridge: two pieces of one half can also touch
    on = ridge.flat().filter((p) => off(p) * R < 2.5),
    ends = [on.reduce((m, p) => (along(p) > along(m) ? p : m)), on.reduce((m, p) => (along(p) < along(m) ? p : m))],
    has = (q, p) => [...q.parts, ...q.beams].some((u) => [-1, 0, 1].some((k) => inside(u.polys[0], p[0] + (k * d[1]) / R, p[1] - (k * d[0]) / R))),
    score = ends.map((e, n) => {
      const u = n ? -1 : 1;
      let lower = 0,
        higher = 0;
      for (const q of all) {
        if (q === g || q.layer === g.layer) continue;
        // how many metres of this ridge lie over (or under) the other shell, or else: do the two touch
        let deep = has(q, [e[0] + (u * d[0] * 1.5) / R, e[1] + (u * d[1] * 1.5) / R]) ? 0.5 : 0;
        for (let k = 1; k <= 12; k++) if (has(q, [e[0] - (u * d[0] * k) / R, e[1] - (u * d[1] * k) / R])) deep = Math.max(deep, k);
        if (q.layer < g.layer) lower = Math.max(lower, deep);
        else higher = Math.max(higher, deep);
      }
      return lower - higher;
    });
  if (Math.abs(score[0] - score[1]) < 0.4) return;
  const to = score[0] > score[1] ? 1 : -1;
  g.aim = [to * d[0], to * d[1]];
  for (const v of g.parts) {
    if (!v.inner.size) continue;
    const r = v.polys[0][0],
      foot = r.reduce((m, p) => (off(p) > off(m) ? p : m)),
      from = to * along(foot) - 1.5 / R;
    r.forEach((p, i) => {
      const q = r[(i + 1) % r.length];
      if (!v.inner.has(i) && to * along(p) >= from && to * along(q) >= from) v.open.add(i);
    });
  }
}

/**
 * A stadium that the map draws as one outline, with no roof shape: an open bowl with seats around a field.
 * True for an outline with a hole (the opening over the field), or a large round one. Lengths in metres.
 */
export function arena(place) {
  if (place.crafted || place.tags?.leisure !== 'stadium' || place.tags['roof:shape']) return false;
  const p = place.target[0],
    A = Math.abs(area(p[0])),
    hole = p.slice(1).reduce((s, r) => s + Math.abs(area(r)), 0),
    P = around(p[0]);
  return hole > 0.08 * A || (A > 2e4 && (4 * Math.PI * A) / (P * P) > 0.6);
}

/** Does the map's list of places call this outline a monument or a historic site? Two entries on it, and no fewer than its shops. */
export function landmark(place) {
  const on = place.points.filter((p) => p.kind === 'poi' && place.target.some((q) => inside(q, p.x, p.y))),
    marks = on.filter((p) => /historic_site|monument|landmark/.test(p.tags.office || '')).length;
  return marks > 1 && marks >= on.filter((p) => p.tags.shop || p.tags.amenity).length;
}

/** A roof as high as its building, like a glass pyramid or a tent: the building is all roof. */
export function allRoof(tags) {
  const h = parseFloat(tags.height),
    r = parseFloat(tags['roof:height']);
  return h > 6 && r >= 0.9 * (h - (parseFloat(tags.min_height) || 0)) && /^(pyramidal|dome|onion|cone|round|gabled|hipped)$/.test(tags['roof:shape'] || '');
}
