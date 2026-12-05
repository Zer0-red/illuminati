// Samples a skirt below the hips, without its folds, on a grid of angle x
// height, as the rest shape of the cloth proxy that tools/cloth/bake_walk.py
// simulates in Blender:
//
//   node tools/cloth/profile.mjs gown > gown-profile.json
//   node tools/cloth/profile.mjs robe > robe-profile.json
//   node tools/cloth/profile.mjs coat > coat-profile.json
//
// (characters.js only touches the DOM when it paints textures; a stub will do)
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({}) }) }) };
globalThis.window = globalThis.self = globalThis;
const { gownPoint, cloakPoint, coatPoint } = await import('../../src/characters.js');

const build = process.argv[2] || 'gown';
// HIP matches the sway shader's uHip for the build (characters.js), PIN the
// height above which the proxy is held fast: the hoops of a gown, the hips
// under a cloak, a coat's waist; HEM where the cloth ends (the rows below
// repeat it). `open` says where a coat has no cloth: it hangs open in front
// below the waist. (Its vent is left closed: the tails, free to part there,
// flap apart like torn cloth, and the game's coat has nothing inside.)
const coatAt = (t, y) => { const [x, z] = coatPoint(t, y); return { x, y, z }; };
// the robe as Blender draped it (drape_robe.py), smoothed of its folds: at
// each height the mean of the cloth's distance from the body's axis over a
// window of angle, as an ellipse-like ring
import { readFileSync } from 'node:fs';
const drapeAt = (() => {
  let ring = null;
  return (t, y) => {
    if (!ring) {
      const buf = readFileSync(new URL('../../public/assets/cloth/robe_drape.bin', import.meta.url));
      const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      let o = 12;
      const len = dv.getUint32(o, true); o += 4 + len + ((4 - (len % 4)) % 4);
      const NA = dv.getUint32(o, true), NR = dv.getUint32(o + 4, true); o += 8;
      const pos = new Float32Array(buf.buffer.slice(buf.byteOffset + o, buf.byteOffset + o + NA * NR * 12));
      // per row: its height, and the radius by angle, smoothed
      ring = [];
      for (let j = 0; j < NR; j++) {
        let yy = 0;
        const rs = new Float64Array(72);
        const ws = new Float64Array(72);
        for (let i = 0; i < NA; i++) {
          const k = (j * NA + i) * 3;
          const x = pos[k], z = pos[k + 2];
          yy += pos[k + 1] / NA;
          const a = Math.atan2(x, z), r = Math.hypot(x, z);
          for (let b = 0; b < 72; b++) {
            const d = Math.atan2(Math.sin(a - (b / 72) * Math.PI * 2), Math.cos(a - (b / 72) * Math.PI * 2));
            const w = Math.exp(-((d / 0.3) ** 2));
            rs[b] += r * w; ws[b] += w;
          }
        }
        ring.push({ y: yy, r: Array.from(rs, (v, b) => v / ws[b]) });
      }
    }
    // the rows either side of y (they run from the neck down)
    let j = ring.findIndex((q) => q.y <= y);
    if (j <= 0) j = j < 0 ? ring.length - 1 : 1;
    const A = ring[j - 1], B = ring[j], f = Math.min(1, Math.max(0, (A.y - y) / Math.max(1e-6, A.y - B.y)));
    const ang = ((t % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2), bf = (ang / (Math.PI * 2)) * 72;
    const b0 = Math.floor(bf) % 72, b1 = (b0 + 1) % 72, g = bf - Math.floor(bf);
    const rr = (q) => q.r[b0] * (1 - g) + q.r[b1] * g;
    const r = rr(A) * (1 - f) + rr(B) * f;
    return { x: Math.sin(t) * r, y, z: Math.cos(t) * r };
  };
})();
const SPEC = {
  gown: { HIP: 1.02, PIN: 0.88, HEM: 0.004, at: (t, y) => gownPoint(t, y, 0, true) },
  robe: { HIP: 1.15, PIN: 1.0, HEM: 0.012, at: (t, y) => drapeAt(t, y) },
  coat: {
    HIP: 1.0, PIN: 0.97, HEM: 0.5, at: coatAt,
    // as coatGeometry cuts it (its v runs from the hem at 0.5 over 1.03 m)
    open: (ang, y) => {
      const v = (y - 0.5) / 1.03;
      if (v >= 0.42) return false;
      const q = coatAt(Math.PI * 2 * (0.055 + (0.42 - v) * 0.12), y);
      return Math.abs(ang) < Math.atan2(q.x, q.z);
    },
  },
}[build];
if (!SPEC) throw new Error('no profile for ' + build);
const NA = 96, NV = 36, { HIP, PIN, HEM } = SPEC;

const rows = [];
for (let j = 0; j < NV; j++) {
  const y = Math.max(HEM, HIP * (1 - j / (NV - 1)));
  const row = [];
  for (let i = 0; i < NA; i++) {
    // the same angle convention as the sway shader: atan(x, z) of the point
    // itself, from -PI at the back (a skirt wider than it is deep is not
    // placed round by its angle, so find the parameter that gives it)
    const want = -Math.PI + (i / NA) * Math.PI * 2;
    const err = (t) => { const q = SPEC.at(t, y); const d = Math.atan2(q.x, q.z) - want; return Math.atan2(Math.sin(d), Math.cos(d)); };
    let lo = want - 0.8, hi = want + 0.8;
    for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (err(m) < 0) lo = m; else hi = m; }
    const p = SPEC.at((lo + hi) / 2, y);
    row.push([+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4)]);
  }
  rows.push(row);
}
// the faces left out, between rows j and j + 1 and angles i and i + 1
const open = [];
if (SPEC.open) {
  for (let j = 0; j < NV - 1; j++) {
    for (let i = 0; i < NA; i++) {
      const ang = -Math.PI + ((i + 0.5) / NA) * Math.PI * 2;
      const y = (rows[j][i][1] + rows[j + 1][i][1]) / 2;
      if (SPEC.open(ang, y)) open.push([j, i]);
    }
  }
}
process.stdout.write(JSON.stringify({ build, NA, NV, HIP, PIN, HEM, rows, open }));
