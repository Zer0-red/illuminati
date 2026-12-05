// Cuts the skirt of the robe à la française for drape_gown.py to hang over
// its hoops in Blender:
//
//   node tools/cloth/gown_cut.mjs SEED > cut.json
//
// The skirt is open down the front, from the waist (where it is pleated
// into the bodice, characters.js gownGeometry) to the floor. Its rest shape
// follows the gown's silhouette (gownPoint, without its painted-on folds)
// a little clear of the petticoat, and below the edge of the hoops it is
// swung outward like a bell: falling back in round the hoops, the spare
// cloth buckles into the folds. The box pleats of the sack back are pressed
// into the cloth as it is cut, so they carry on down the skirt. The edges of
// the opening start where they should be and are held there lightly, as the
// robings' stiffening would.
//
// Writes the starting positions (game frame), the pin weights, and the
// petticoat-and-hoops form the cloth collides with.
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({}) }) }) };
globalThis.window = globalThis.self = globalThis;
const { gownPoint } = await import('../../src/characters.js');

const seed = +(process.argv[2] || 1);
const env = (k, d) => (process.env[k] !== undefined ? +process.env[k] : d);
const NA = env('NA', 192);       // round the skirt, edge to edge
const NR = env('NR', 72);        // waist to hem
const SWING = env('SWING', 0.2); // how far out the skirt starts, below the hoops (radians)
const AMP = env('AMP', 0.05);    // the ripples it starts from
const OFF = env('OFF', 0.012);   // how far clear of the petticoat it is cut
const EDGE = env('EDGE', 1);     // how firmly the opening's edges are held (1: pinned)
const TOP = 1.0, PIVOT = 0.86, HEM = env('HEM', 0.006);

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const gauss = (x) => Math.exp(-x * x);
// characters.js robeOpening, kept open at the waist where the stomacher
// covers it
const opening = (y) => 0.09 + 0.5 * Math.pow(Math.max(0, 1 - y), 0.85);

// the robe's surface, clear of the petticoat, with the sack's box pleats
function surface(t, y) {
  const p = gownPoint(t, y, 0, true);
  const tb = Math.atan2(Math.sin(t), -Math.cos(t));
  const pleats = 0.011 * Math.tanh(3 * Math.sin(tb * 15)) * gauss(tb / 0.3) * smooth(0, 0.3, y);
  const d = OFF * smooth(TOP, TOP - 0.04, y) + pleats;
  return [p.x + Math.sin(t) * d, y, p.z + Math.cos(t) * d];
}

// ripples, different for each seed
let s0 = seed * 9301 + 49297;
const rnd = () => ((s0 = (s0 * 9301 + 49297) % 233280) / 233280);
const waves = Array.from({ length: 7 }, () => [rnd() * 6.283, [3, 4, 5, 6, 7, 8, 9, 11, 13][Math.floor(rnd() * 9)], rnd() * 6 - 3, 0.4 + 0.6 * rnd()]);
const wsum = waves.reduce((a, w) => a + w[3], 0);
const noise = (t, y) => waves.reduce((a, [ph, n, k, amp]) => a + amp * Math.sin(n * t + ph + k * y), 0) / wsum;

const pos = [], pin = [];
const STEPS = 700;
const cols = [];
for (let i = 0; i < NA; i++) {
  const u = i / (NA - 1);
  const theta = (y) => { const w = opening(y); return w + u * (Math.PI * 2 - 2 * w); };
  // the column's line down the silhouette, by length
  const pts = [], len = [0];
  for (let k = 0; k <= STEPS; k++) {
    const y = TOP - (k / STEPS) * (TOP - HEM);
    pts.push(surface(theta(y), y));
    if (k) len.push(len[k - 1] + Math.hypot(...pts[k].map((c, m) => c - pts[k - 1][m])));
  }
  const S = len[STEPS];
  const at = (s) => {
    let k = 1;
    while (k < STEPS && len[k] < s) k++;
    const f = Math.min(1, Math.max(0, (s - len[k - 1]) / (len[k] - len[k - 1] || 1)));
    return pts[k - 1].map((c, m) => c + (pts[k][m] - c) * f);
  };
  let kp = 0;
  while (kp < STEPS && pts[kp][1] > PIVOT) kp++;
  const P = pts[kp];
  const er = [P[0], P[2]], el = Math.hypot(...er);
  er[0] /= el; er[1] /= el;
  // radians from the nearer edge of the opening, at the hem
  const tHem = theta(HEM), fromEdge = Math.min(tHem - opening(HEM), Math.PI * 2 - opening(HEM) - tHem);
  const iEdge = Math.min(i, NA - 1 - i);
  cols.push({ S });
  for (let j = 0; j <= NR; j++) {
    const s = (j / NR) * S;
    let q = at(s);
    if (q[1] < PIVOT) {
      // swing it out about the hoops' edge, less toward the opening
      const d = [q[0] - P[0], q[1] - P[1], q[2] - P[2]];
      const vr = d[0] * er[0] + d[2] * er[1], vy = d[1];
      const tx = d[0] - vr * er[0], tz = d[2] - vr * er[1];
      const t = Math.atan2(q[0], q[2]);
      const phi = SWING * smooth(0.0, 0.6, fromEdge) * (1 + 0.35 * noise(t * 1.3, 0.4));
      const vr2 = vr * Math.cos(phi) - vy * Math.sin(phi), vy2 = vr * Math.sin(phi) + vy * Math.cos(phi);
      const wob = 1 + AMP * smooth(0, 0.4, PIVOT - q[1]) * smooth(0.0, 0.3, fromEdge) * noise(t, q[1]);
      const x = P[0] + vr2 * er[0] + tx, z = P[2] + vr2 * er[1] + tz;
      q = [x * wob, P[1] + vy2, z * wob];
    }
    pos.push(...q.map((c) => +c.toFixed(5)));
    const waist = 1 - smooth(0, 0.05, s);
    const edge = EDGE * (1 - smooth(0, 4, iEdge)) * smooth(0.02, 0.12, s);
    pin.push(+Math.max(waist, edge).toFixed(4));
  }
}
// reorder to rows of columns (row-major from the waist down)
const cloth = new Array(pos.length), weights = new Array(pin.length);
for (let i = 0; i < NA; i++) {
  for (let j = 0; j <= NR; j++) {
    const a = i * (NR + 1) + j, b = j * NA + i;
    for (let m = 0; m < 3; m++) cloth[b * 3 + m] = pos[a * 3 + m];
    weights[b] = pin[a];
  }
}

// the petticoat over the hoops, as characters.js draws it (without its
// flounces, which only show in the opening), closed at the waist
const CU = 128, CV = 56, form = [];
for (let j = 0; j <= CV; j++) {
  const y = -0.03 + (j / CV) * (TOP + 0.03 + 0.04);
  for (let i = 0; i < CU; i++) {
    const t = (i / CU) * Math.PI * 2;
    const p = gownPoint(t, Math.max(0, y), 0, true);
    const k = 0.994;
    form.push(+(p.x * k).toFixed(5), +y.toFixed(5), +(p.z * k).toFixed(5));
  }
}
process.stdout.write(JSON.stringify({ seed, NA, NR: NR + 1, cloth, pin: weights, form: { nu: CU, nv: CV + 1, pos: form } }));
