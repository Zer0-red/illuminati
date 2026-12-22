// Works out lighter index lists for a mesh, off the main thread (src/lod.js).
// The vertices are never touched: every list picks from the mesh's own, so
// skinning, morphs and cloth motion go on working whichever is drawn.
import { MeshoptSimplifier as S } from 'meshoptimizer/simplifier';

// The first corner of each distinct vertex, comparing every attribute bit
// for bit: a mesh merged corner by corner is shaded once a vertex, not once
// a corner.
function weld(streams, count) {
  const bits = streams.map(({ a, n }) => ({ a: new Uint32Array(a.buffer, a.byteOffset, a.length), n }));
  let size = 1;
  while (size < count * 2) size *= 2;
  const table = new Int32Array(size).fill(-1), mask = size - 1;
  const out = new Uint32Array(count);
  const same = (i, j) => {
    for (const { a, n } of bits) for (let k = 0; k < n; k++) if (a[i * n + k] !== a[j * n + k]) return false;
    return true;
  };
  for (let i = 0; i < count; i++) {
    let h = 2166136261;
    for (const { a, n } of bits) for (let k = 0; k < n; k++) h = Math.imul(h ^ a[i * n + k], 16777619) ^ (h >>> 13);
    h = (h ^ (h >>> 16)) & mask;
    while (table[h] >= 0 && !same(table[h], i)) h = (h + 1) & mask;
    if (table[h] < 0) table[h] = i;
    out[i] = table[h];
  }
  return out;
}

self.onmessage = async (e) => {
  const { id, index, pos, attr, streams, groups, levels, unit } = e.data;
  await S.ready;
  const count = pos.length / 3;
  let base = index, welded = null;
  if (!base) base = welded = weld(streams, count);
  const byPlace = S.generatePositionRemap(pos, 3);
  // ('Sparse': the corners the weld let go of are not to be counted as seams)
  const out = [];
  for (const L of levels) {
    // (each group keeps its own run of the list: it has its own material)
    const parts = [], runs = [];
    const flags = ['ErrorAbsolute', 'Sparse', ...(L.shape ? ['Prune'] : [])];
    let at = 0, err = 0;
    for (const g of groups) {
      let src = base.slice(g.start, g.start + g.count);
      const target = Math.max(3, Math.floor((src.length * L.keep) / 3) * 3);
      let got, er;
      if (L.shape) {
        // for a shadow only the shape counts: seams in the shading are sewn up
        for (let i = 0; i < src.length; i++) src[i] = byPlace[src[i]];
        [got, er] = S.simplify(src, pos, 3, target, L.error / unit, flags);
      } else {
        [got, er] = S.simplifyWithAttributes(src, pos, 3, attr, 5, [0.5, 0.5, 0.5, 0.3, 0.3], null, target, L.error / unit, flags);
      }
      parts.push(got);
      runs.push({ start: at, count: got.length });
      at += got.length;
      err = Math.max(err, er);
    }
    const all = new Uint32Array(at);
    parts.forEach((p, i) => all.set(p, runs[i].start));
    out.push({ index: count > 65535 ? all : Uint16Array.from(all), runs, error: err });
  }
  if (welded && count <= 65535) welded = Uint16Array.from(welded);
  self.postMessage({ id, welded, levels: out }, [...(welded ? [welded.buffer] : []), ...out.map((l) => l.index.buffer)]);
};
