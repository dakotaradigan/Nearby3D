// Unpacks LAZ, the packed form in which laser surveys are stored. The work is done by laz-perf, which is WebAssembly.
import { createLazPerf } from 'laz-perf';

/**
 * @param wasmBinary the bytes of laz-perf.wasm. Without them, laz-perf finds its own file (it does in Node)
 * @returns (file, each) => how many points the file holds. `each(X, Y, Z, kind, echo, echoes)` gets every point that is fit for use:
 *   its position in the survey's own numbers, its class (2 is ground), which echo of its pulse it is, and how many echoes the pulse had
 */
export async function unpacker(wasmBinary) {
  const laz = await createLazPerf(wasmBinary ? { wasmBinary } : {});
  return (file, each) => {
    const bytes = new Uint8Array(file),
      head = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 227 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'LASF') throw new Error('This is not a file of laser points.');
    // where the file says how to turn its whole numbers into metres
    const [sx, sy, sz, ox, oy, oz] = [131, 139, 147, 155, 163, 171].map((at) => head.getFloat64(at, true)),
      from = laz._malloc(bytes.length),
      reader = new laz.LASZip();
    let to = 0;
    try {
      laz.HEAPU8.set(bytes, from);
      reader.open(from, bytes.length);
      const count = reader.getCount(),
        // the newer point formats, 6 and up, keep the echoes and the class in other places
        late = (reader.getPointFormat() & 63) > 5;
      to = laz._malloc(reader.getPointLength());
      for (let i = 0; i < count; i++) {
        reader.getPoint(to);
        const b = laz.HEAPU8,
          echoes = b[to + 14],
          flags = b[to + 15];
        // "withheld": the survey's own makers say not to use this point
        if (late ? flags & 4 : flags & 128) continue;
        const X = b[to] | (b[to + 1] << 8) | (b[to + 2] << 16) | (b[to + 3] << 24),
          Y = b[to + 4] | (b[to + 5] << 8) | (b[to + 6] << 16) | (b[to + 7] << 24),
          Z = b[to + 8] | (b[to + 9] << 8) | (b[to + 10] << 16) | (b[to + 11] << 24);
        each(X * sx + ox, Y * sy + oy, Z * sz + oz, late ? b[to + 16] : flags & 31, late ? echoes & 15 : echoes & 7, late ? echoes >> 4 : (echoes >> 3) & 7);
      }
      return count;
    } finally {
      reader.delete();
      if (to) laz._free(to);
      laz._free(from);
    }
  };
}
