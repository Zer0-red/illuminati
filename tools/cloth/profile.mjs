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
const { gownPoint, cloakPoint, coatPoint, COAT_VENT } = await import('../../src/characters.js');

const build = process.argv[2] || 'gown';
// HIP matches the sway shader's uHip for the build (characters.js), PIN the
// height above which the proxy is held fast: the hoops of a gown, the hips
// under a cloak, a coat's waist; HEM where the cloth ends (the rows below
// repeat it). `open` says where a coat has no cloth: it hangs open in front
// below the waist, and is split up the back from the hem to the vent's top.
const coatAt = (t, y) => { const [x, z] = coatPoint(t, y); return { x, y, z }; };
const SPEC = {
  gown: { HIP: 1.02, PIN: 0.88, HEM: 0.004, at: (t, y) => gownPoint(t, y, 0, true) },
  robe: { HIP: 1.15, PIN: 1.0, HEM: 0.004, at: (t, y) => cloakPoint(t / (Math.PI * 2), y / 1.56, 0, 1, true) },
  coat: {
    HIP: 1.0, PIN: 0.97, HEM: 0.5, at: coatAt,
    // as coatGeometry cuts it (its v runs from the hem at 0.5 over 1.03 m)
    open: (ang, y) => {
      const v = (y - 0.5) / 1.03;
      if (v < 0.42) {
        const q = coatAt(Math.PI * 2 * (0.055 + (0.42 - v) * 0.12), y);
        if (Math.abs(ang) < Math.atan2(q.x, q.z)) return true;
      }
      // one face wide, on the left of the centre back
      return y < COAT_VENT && ang > Math.PI - 0.035;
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
