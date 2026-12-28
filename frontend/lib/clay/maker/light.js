// The soft light that bounces between the pieces of clay. The sums are in light.ts.
import bytes from 'nearby3d:light';

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
  rgb = (hex) => [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));

/** The directions that the light comes from, spread evenly over a ball. */
export const skies = (rays = 22) =>
  Array.from({ length: rays }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / rays,
      a = i * 2.399963,
      r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });

/** What the light needs to know about a mesh. A helper gets this. */
export const scene = ({ pos, nrm, id, idx, pieces }, paper) => ({ pos, nrm, id, idx, colors: pieces.map((p) => rgb(p[0])), paper: rgb(paper) });

let engine;
/**
 * A place to work out the light of one mesh.
 * @returns `shine(directions)`, the light from some of the directions, and `settle(results)`, four bytes for each point when all of them are there
 */
export async function lamp({ pos, nrm, id, idx, colors, paper }) {
  const { instance } = await (engine ||= WebAssembly.instantiate(bytes)),
    it = instance.exports,
    many = id.length;
  it.room(many, idx.length, colors.length);
  const all = it.memory.buffer,
    sum = new Float32Array(all, it.atSum(), many * 4),
    tally = new Uint32Array(all, it.atTally(), many),
    p = new Float32Array(all, it.atPos(), many * 4),
    n = new Float32Array(all, it.atNrm(), many * 4);
  for (let i = 0, a = 0, b = 0; i < many; i++, a += 3, b += 4) {
    p[b] = pos[a];
    p[b + 1] = pos[a + 1];
    p[b + 2] = pos[a + 2];
    n[b] = nrm[a];
    n[b + 1] = nrm[a + 1];
    n[b + 2] = nrm[a + 2];
  }
  new Uint32Array(all, it.atPiece(), many).set(id);
  new Uint32Array(all, it.atIdx(), idx.length).set(idx);
  new Float32Array(all, it.atPaint(), colors.length * 4).set(colors.flatMap((c) => [...c, 0]));
  return {
    shine(directions) {
      it.dark();
      for (const [x, y, z] of directions) it.look(x, y, z, ...paper);
      return { sum: sum.slice(), tally: tally.slice() };
    },
    settle(results) {
      it.dark();
      for (const { sum: s, tally: t } of results) {
        for (let i = 0; i < s.length; i++) sum[i] += s[i];
        for (let i = 0; i < many; i++) tally[i] += t[i];
      }
      it.settle();
      return new Uint8Array(all, it.atSum(), many * 4).slice();
    },
  };
}

/**
 * Light that reaches each point from the sky, the paper and the clay around it. Returns 4 bytes per point.
 * @param share (jobs, scene, run) -> the result of each job, in any way. A job is a list of directions
 */
export async function shade(mesh, paper, { rays, share } = {}) {
  const what = scene(mesh, paper),
    sky = skies(rays);
  try {
    const { shine, settle } = await lamp(what);
    if (!share) return settle([shine(sky)]);
    const jobs = [];
    while (sky.length) jobs.push(sky.splice(0, 2));
    return settle(await share(jobs, what, shine));
  } catch (e) {
    console.warn(`Nearby3D: this browser can't work out the soft light, so the clay gets an even light. ${e.message}`);
    return new Uint8Array(mesh.id.length * 4).fill(205);
  }
}
