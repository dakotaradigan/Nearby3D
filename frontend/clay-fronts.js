/* House fronts to pick from, and a small drawing of each. A front sets the openings, the roof and what stands out from the wall, never a color. */

const plain = { form: "gable", faces: "side", pitch: "medium", eaves: "normal" };
const portico = { kind: "portico", columns: 2, width: .3, top: "gable" };
export const FRONTS = {
  "Garage under a bay window": { floors: 2, front: ["G", "s - - s"], roof: { form: "hip", faces: "side", pitch: "low", eaves: "wide" }, skirt: { floor: 1 }, bays: [{ form: "box", at: .5, width: .36, from: 2, floors: 1, windows: "W", brackets: true }], piers: { width: .12, floors: 1 }, porch: { kind: "none" } },
  "Garage and door, pointed part above": { floors: 2, front: ["G d", "ww w w"], roof: plain, gables: [{ at: 0, width: .56 }], porch: { kind: "none" } },
  "Garage and porch": { floors: 2, front: ["G d w", "w ww w"], roof: { ...plain, form: "hip" }, skirt: { floor: 1 }, porch: { kind: "none" } },
  "One floor with a garage": { floors: 1, front: ["G d ww w"], roof: { ...plain, form: "hip", pitch: "low", eaves: "wide" }, porch: { kind: "none" } },
  "Door in the middle": { floors: 2, front: ["2w d 2w", "5w"], roof: plain, porch: portico },
  "Whole-front porch": { floors: 2, front: ["ww d ww", "w ww w"], roof: plain, porch: { kind: "full", columns: 4, width: 1, top: "hip", style: "square" } },
  "Pointed front with a porch": { floors: 2, front: ["ww d", "w w"], roof: { ...plain, faces: "front", pitch: "steep" }, attic: "w", porch: { kind: "full", columns: 3, width: 1, top: "hip", style: "square" } },
  "Modern box": { floors: 2, front: ["G D", "WW W"], roof: { form: "flat" }, porch: { kind: "none" } },
};
/** The parts of a look that a front decides. */
export const FRONT_PARTS = ["floors", "front", "gables", "bays", "skirt", "piers", "porch", "attic"];

const WIDTHS = { G: 4, D: 1.7, W: 2.1, WW: 3.2, ww: 1.7, www: 2.4, s: .9, d: 1.1, g: 2.2 };
const openings = row => row.split(" ").flatMap(part => { const [, times, kind] = part.match(/^(\d*)(.+)$/); return Array(+times || 1).fill(kind); });

/** The front as flat shapes, `[kind, points]`, in a box of 60 by 48. */
export function drawFront({ front, floors = front.length, roof = {}, gables = [], bays = [], skirt, piers, porch, attic }) {
  const shapes = [], add = (kind, ...points) => shapes.push([kind, points]), rect = (kind, x, y, w, h) => add(kind, [x, y], [x + w, y], [x + w, y + h], [x, y + h]);
  const left = 8, right = 52, wide = right - left, ground = 46, tall = floors > 1 ? 13 : 15, top = ground - floors * tall, pointed = roof.faces === "front";
  const peak = pointed ? 13 : roof.pitch === "low" ? 6 : 9;
  if (roof.form === "flat") rect("roof", left - 1, top - 3, wide + 2, 3.4);
  else if (pointed) { add("wall", [left, top], [30, top - peak], [right, top]); add("edge", [left - 3, top + 1.5], [30, top - peak - 2], [right + 3, top + 1.5], [right + 3, top - 1.5], [30, top - peak - 5], [left - 3, top - 1.5]); }
  else { const lean = roof.form === "hip" ? 11 : 2; add("roof", [left - 3, top + .5], [left - 3 + lean, top - peak], [right + 3 - lean, top - peak], [right + 3, top + .5]); }
  rect("wall", left, top, wide, ground - top);
  for (const { at, width } of gables) {
    const half = wide * width / 2, x = left + half + at * (wide - 2 * half);
    add("wall", [x - half, top + .5], [x, top - half * .75], [x + half, top + .5]);
    add("edge", [x - half - 2, top + 1.5], [x, top - half * .75 - 1.5], [x + half + 2, top + 1.5], [x + half + 2, top - 1.2], [x, top - half * .75 - 4], [x - half - 2, top - 1.2]);
  }
  if (piers) for (const x of [left, right - 5]) rect("stone", x, ground - tall, 5, tall);
  const pane = (x, y, w, h) => rect("glass", x - w / 2, y - h / 2, w, h);
  for (let floor = 0; floor < floors; floor++) {
    const row = openings(front[Math.min(floor, front.length - 1)]), sum = row.reduce((all, kind) => all + (WIDTHS[kind] || 1), 0), inset = piers && !floor ? 5 : 1.5, unit = (wide - 2 * inset) / sum, low = ground - floor * tall;
    let x = left + inset;
    for (const kind of row) {
      const w = (WIDTHS[kind] || 1) * unit, middle = x + w / 2, y = low - tall * .54;
      x += w;
      if (kind === "-") continue;
      if (/^[dD]$/.test(kind)) rect("door", middle - Math.min(w * .4, kind === "D" ? 4.4 : 2.5), low - 9.5, Math.min(w * .8, kind === "D" ? 8.8 : 5), 9.5);
      else if (/^[gG]$/.test(kind)) { rect("garage", x - w + 1, low - 9.5, w - 2, 9.5); for (const line of [3, 6]) rect("line", x - w + 1, low - line, w - 2, .7); }
      else if (/^W/.test(kind)) pane(middle, y, w * .8, 7.4);
      else for (let i = 0; i < kind.length; i++) pane(middle + (i - (kind.length - 1) / 2) * 5, y, Math.min(4.2, w * .7), kind === "s" ? 5 : 6.6);
    }
  }
  if (attic) pane(30, top - peak * .38, 4.4, 5);
  if (skirt) add("roof", [left - 3, ground - tall + 1.6], [left + 1, ground - tall - 2.4], [right - 1, ground - tall - 2.4], [right + 3, ground - tall + 1.6]);
  for (const { at, width, from = 1 } of bays) {
    const w = wide * width, x = left + at * (wide - w), low = ground - (from - 1) * tall;
    rect("wall", x, low - tall - 1, w, tall);
    rect("side", x, low - tall - 1, .8, tall);
    rect("side", x + w - .8, low - tall - 1, .8, tall);
    pane(x + w / 2, low - tall * .54 - .6, w * .7, 8);
    add("roof", [x - 3, low - tall + 1], [x, low - tall - 3], [x + w, low - tall - 3], [x + w + 3, low - tall + 1]);
  }
  if (porch?.kind === "full") {
    add("roof", [left - 3, ground - tall + 2], [left, ground - tall - 1.6], [right, ground - tall - 1.6], [right + 3, ground - tall + 2]);
    for (let i = 0; i < porch.columns; i++) rect("post", left + .4 + i * (wide - 2.8) / (porch.columns - 1), ground - tall + 2, 2, tall - 2);
  } else if (porch?.kind === "portico") {
    add("edge", [23, ground - tall + 3], [30, ground - tall - 1.5], [37, ground - tall + 3]);
    for (const x of [24, 34.4]) rect("post", x, ground - tall + 3, 1.6, tall - 3);
  }
  rect("grass", 2, ground, 56, 2);
  return shapes;
}
