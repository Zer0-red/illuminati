// Masked guests, sentinels and the player — sculpted procedural figures:
// velvet cloaks and silk gowns built as surfaces of revolution with draped
// folds, cowled hoods with a rolled rim, gloved hands, a frock coat and
// tricorn, and Venetian masks extruded from a face-shaped relief with real
// eye openings, bevelled edges and painted gilding.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { featherTexture, creaseNormal, heightToNormal, broadcloth, flowerSilk, silkKnit, gownDamask } from './textures.js';
import { materials } from './materials.js';
import { texView, A, JAW_PIVOT, hairRootGLSL } from './assets.js';
import { mulberry32 } from './util.js';
import { wheelGeometry } from './crest.js';

const geoCache = new Map();
const matCache = new Map();
const cached = (map, key, make) => {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
};
const geo = (key, make) => cached(geoCache, key, make);

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const gauss = (x, y) => Math.exp(-(x * x + y * y));

// Catmull-Rom through [y, a, b] rows (y ascending) -> {a, b} at y.
function profileAt(rows, y) {
  let i = 0;
  while (i < rows.length - 2 && rows[i + 1][0] < y) i++;
  const p0 = rows[Math.max(0, i - 1)], p1 = rows[i], p2 = rows[i + 1], p3 = rows[Math.min(rows.length - 1, i + 2)];
  const t = Math.min(1, Math.max(0, (y - p1[0]) / (p2[0] - p1[0] || 1)));
  const cr = (k) => {
    const a0 = p0[k], a1 = p1[k], a2 = p2[k], a3 = p3[k];
    return 0.5 * (2 * a1 + (-a0 + a2) * t + (2 * a0 - 5 * a1 + 4 * a2 - a3) * t * t + (-a0 + 3 * a1 - 3 * a2 + a3) * t * t * t);
  };
  return { a: cr(1), b: cr(2) };
}

// A closed tube-like grid: fn(u, v) -> Vector3, u in [0,1) around, v in [0,1].
// `skip(u, v)` can open holes (e.g. the front of a coat).
function gridSurface(fn, nu, nv, { uvScale = [4, 3], skip, uvFn, shade } = {}) {
  const pos = [], uv = [], idx = [], col = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const p = fn(i / nu, j / nv);
      pos.push(p.x, p.y, p.z);
      if (uvFn) uv.push(...uvFn(i / nu, j / nv, p));
      else uv.push((i / nu) * uvScale[0], (j / nv) * uvScale[1]);
      // baked occlusion, as a grey vertex colour
      if (shade) { const a = shade(i / nu, j / nv, p); col.push(a, a, a); }
    }
  }
  const row = nu + 1;
  // Wind the faces so they face away from each row's centre: front faces
  // outward on tubes (garments, sleeves, hoods), whichever way the
  // parametrisation happens to run around the axis.
  const P = (k) => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]];
  let facing = 0;
  for (let j = 0; j < nv; j++) {
    const cen = [0, 0, 0];
    for (let i = 0; i < nu; i++) { const p = P(j * row + i); cen[0] += p[0] / nu; cen[1] += p[1] / nu; cen[2] += p[2] / nu; }
    for (let i = 0; i < nu; i++) {
      const A = P(j * row + i), B = P(j * row + i + 1), C = P(j * row + i + row);
      const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      facing += n[0] * (A[0] - cen[0]) + n[1] * (A[1] - cen[1]) + n[2] * (A[2] - cen[2]);
    }
  }
  const out = facing >= 0;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      if (skip && skip((i + 0.5) / nu, (j + 0.5) / nv)) continue;
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      if (out) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (shade) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // weld the seam normals so the back of the garment shades smoothly
  const n = g.attributes.normal;
  for (let j = 0; j <= nv; j++) {
    const a = j * row, b = a + nu;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l);
    n.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}

// Draped folds: sharp-crested ridges, irregular in count and phase.
function folds(theta, y, seed, n = 11) {
  const f = Math.sin(n * theta + seed + Math.sin(y * 2.3 + seed) * 0.6) * 0.62
    + Math.sin((n * 0.47) * theta + seed * 1.7 - y * 0.8) * 0.28
    + Math.sin((n * 1.9) * theta + seed * 0.3 + y * 1.1) * 0.16;
  return Math.sign(f) * Math.pow(Math.abs(f), 0.75);
}

// ---------------------------------------------------------------- garments

const CLOAK = [
  [0.0, 0.46, 0.4], [0.25, 0.42, 0.355], [0.55, 0.35, 0.29], [0.85, 0.29, 0.235], [1.05, 0.25, 0.2],
  [1.2, 0.238, 0.178], [1.32, 0.226, 0.158], [1.41, 0.203, 0.136], [1.47, 0.133, 0.104], [1.52, 0.075, 0.072], [1.56, 0.052, 0.052],
];

export function cloakPoint(u, v, seed, flare = 1, plain = false) {
  const y = v * 1.56;
  const { a, b } = profileAt(CLOAK, y);
  const theta = u * Math.PI * 2;
  // squarer cross-section across the shoulders
  const sq = smooth(1.12, 1.36, y) * (1 - smooth(1.42, 1.52, y));
  const e = 2 / (2 + sq * 1.6);
  const s = Math.sin(theta), c = Math.cos(theta);
  let x = Math.sign(s) * Math.pow(Math.abs(s), e) * a;
  let z = Math.sign(c) * Math.pow(Math.abs(c), e) * b;
  const k = 1 + (1 - smooth(0, 0.9, y)) * (flare - 1);
  x *= k; z *= k;
  // folds fall from the shoulders and deepen toward the hem
  const amp = 0.04 * (1 - smooth(0.1, 1.2, y)) + 0.007 * (1 - smooth(1.1, 1.4, y));
  const tw = theta > Math.PI ? theta - Math.PI * 2 : theta;
  const front = 1 - 0.55 * Math.exp(-(((tw / 0.5)) ** 2));
  let dr = plain ? 0 : amp * folds(theta, y, seed) * front;
  // the front closure: a soft valley where the two edges meet, one edge over the other
  if (y < 1.45) {
    dr -= 0.012 * Math.exp(-(((tw / 0.05)) ** 2));
    dr += 0.009 * Math.exp(-(((tw - 0.075) / 0.03) ** 2));
  }
  const nx = Math.sin(theta), nz = Math.cos(theta);
  // hem undulates with the folds
  const hy = v < 0.02 && !plain ? 0.018 * (folds(theta, 0, seed) + 1) * 0.5 : 0;
  return new THREE.Vector3(x + nx * dr, y + hy, z + nz * dr);
}

function cloakGeometry(seed, flare) {
  return geo(`cloak-${seed}-${flare}`, () => {
    const g = gridSurface((u, v) => cloakPoint(u, v, seed, flare), 128, 72, {
      uvScale: [5, 4],
      // dark in the valleys of the folds, toward the floor, and in the
      // shade of the shoulder cape that hangs over the cloak's upper half
      shade: (u, v, p) => {
        const theta = u * Math.PI * 2, y = p.y;
        const f = folds(theta, y, seed);
        const deep = 1 - smooth(0.2, 1.2, y);
        const hem = capeHem(theta);
        const under = smooth(hem - 0.2, hem - 0.01, y);
        return (1 - 0.34 * deep * (0.5 - 0.5 * f)) * (0.66 + 0.34 * smooth(0.0, 0.35, y)) * (1 - 0.5 * under);
      },
    });
    // turned-back hem showing the cloth's thickness
    const hem = gridSurface((u, v) => {
      const p = cloakPoint(u, 0, seed, flare);
      const k = 1 - v * 0.05;
      return new THREE.Vector3(p.x * k, p.y + v * 0.04, p.z * k);
    }, 128, 2, { uvScale: [5, 0.1], shade: () => 0.5 });
    hem.index.array.reverse();
    hem.computeVertexNormals();
    return mergeGeometries([g, hem]);
  });
}

// The shoulder cape: the mantellina of a Venetian tabarro, or a prelate's
// mozzetta. A short second layer from the collar to the elbows that stands
// off the cloak over the folded arms, gives the figure its shoulders, and
// breaks the long fall of cloth with a deep shadow under its hem.
// A person's shoulders under it: a gentle slope from the collar to the
// points of the shoulders, then the cloth falls almost straight down the
// arms, standing out a little over the elbows of the folded arms.
const CAPE = [
  [0.96, 0.29, 0.27], [1.05, 0.285, 0.262], [1.15, 0.272, 0.235], [1.25, 0.258, 0.2], [1.33, 0.246, 0.172],
  [1.39, 0.236, 0.152], [1.43, 0.222, 0.138], [1.455, 0.195, 0.126], [1.475, 0.155, 0.112], [1.495, 0.115, 0.098], [1.52, 0.084, 0.084],
];
const CAPE_TOP = 1.52;

// a little longer behind than over the arms in front
function capeHem(theta) {
  return 1.045 - 0.05 * (0.5 - 0.5 * Math.cos(theta));
}

function capePoint(theta, y, seed, off = 0) {
  const { a, b } = profileAt(CAPE, y);
  // square across the shoulders, rounding out to the hem
  const sq = smooth(1.05, 1.36, y) * (1 - smooth(1.44, 1.51, y));
  const e = 2 / (2 + sq * 0.9);
  const s = Math.sin(theta), c = Math.cos(theta);
  // at the sides the bodice rides out over the point of the shoulder to
  // meet the sleeve, so the strap lies on the shoulder, not inside it
  const capR = 0.19 - 0.02 * Math.pow(smooth(1.4, 1.45, y), 1.5) - 1.1 * Math.max(0, y - 1.452) ** 1.3;
  const cap = Math.max(0, capR - a) * smooth(1.33, 1.405, y) * Math.pow(Math.abs(s), 7);
  const x = Math.sign(s) * (Math.pow(Math.abs(s), e) * a + cap);
  const z = Math.sign(c) * Math.pow(Math.abs(c), e) * b;
  // folds break from the points of the shoulders and open toward the hem
  const below = smooth(1.4, 1.08, y);
  let dr = 0.022 * below * folds(theta, y, seed + 2, 15) + 0.005 * below * Math.sin(theta * 31 + seed + y * 9);
  // the front closure: one edge lapped over the other, fastened down the chest
  const tw = theta > Math.PI ? theta - Math.PI * 2 : theta;
  dr -= 0.008 * Math.exp(-((tw / 0.045) ** 2));
  dr += 0.005 * Math.exp(-(((tw - 0.06) / 0.025) ** 2));
  const k = 1 + (dr + off) / Math.hypot(x, z);
  return new THREE.Vector3(x * k, y, z * k);
}

function capeGeometry(seed) {
  return geo('cape-' + seed, () => {
    const at = (u, v) => {
      const theta = u * Math.PI * 2;
      const hem = capeHem(theta);
      const y = hem + v * (CAPE_TOP - hem);
      const p = capePoint(theta, y, seed);
      // the hem rises and falls with the folds
      if (v < 0.01) p.y += 0.01 * (folds(theta, y, seed + 2, 15) + 1);
      return p;
    };
    const shell = gridSurface(at, 144, 40, {
      uvScale: [4, 1.2],
      shade: (u, v, p) => {
        const theta = u * Math.PI * 2;
        const below = smooth(1.4, 1.08, p.y);
        const f = folds(theta, p.y, seed + 2, 15);
        // the hood or veil lies over the top; the hem's own edge rolls under
        return (1 - 0.3 * below * (0.5 - 0.5 * f)) * (0.82 + 0.18 * smooth(1.52, 1.44, p.y)) * (0.86 + 0.14 * smooth(0, 0.08, v));
      },
    });
    // the turned edge, showing the thickness of the cloth
    const lip = gridSurface((u, v) => {
      const theta = u * Math.PI * 2;
      const p = at(u, 0);
      const r = Math.hypot(p.x, p.z);
      const k = 1 - (0.012 * v) / r;
      return new THREE.Vector3(p.x * k, p.y + 0.016 * v, p.z * k);
    }, 144, 2, { uvScale: [4, 0.05], shade: () => 0.55 });
    lip.index.array.reverse();
    lip.computeVertexNormals();
    return mergeGeometries([shell, lip]);
  });
}

// The robed figures' cloak and shoulder cape as Blender draped them on a
// body with its arms folded (tools/cloth/drape_robe.py, A.drape): grids round
// the body from the centre front, neck to hem. Two drapes, each also worn
// mirrored, give the four seeds. Below the hem a rim shows the wool's
// thickness, and a band of its inside shows when the hem swings.
const drapeVariant = (seed) => {
  const n = Object.keys(A.drape).filter((k) => k.startsWith('cloak')).length;
  return { v: seed % n, mirror: Math.floor(seed / n) % 2 === 1 };
};

// The simulation leaves a few crumples finer than the cloth could hold
// (where layers pressed together at the shoulders): two passes of Taubin
// smoothing over the grid take them out without shrinking the folds.
const drapeSmoothed = new Map();
// (A skirt open down the front has columns that do not wrap: its two edges
// are smoothed only along themselves.)
function smoothDrape(src, open = false, extra = null) {
  if (drapeSmoothed.has(src)) return drapeSmoothed.get(src);
  const { NA, NR } = src;
  let P = Float32Array.from(src.pos);
  // (where `extra` gives a point a weight, it is smoothed further by as much)
  const W = extra ? Float32Array.from({ length: NA * NR }, (_, k) => extra(src.pos[k * 3 + 1])) : null;
  const pass = (k, only = false) => {
    const Q = Float32Array.from(P);
    for (let j = 1; j < NR; j++) {
      for (let i = 0; i < NA; i++) {
        const c = (j * NA + i) * 3;
        const l = (j * NA + (i + NA - 1) % NA) * 3, r = (j * NA + (i + 1) % NA) * 3;
        const u = ((j - 1) * NA + i) * 3, d = (Math.min(NR - 1, j + 1) * NA + i) * 3;
        // (the hem only along itself)
        const edge = open && (i === 0 || i === NA - 1);
        const nb = edge ? (j === NR - 1 ? [] : [u, d]) : j === NR - 1 ? [l, r] : [l, r, u, d];
        if (!nb.length) continue;
        for (let a = 0; a < 3; a++) {
          let m = 0;
          for (const q of nb) m += P[q + a];
          Q[c + a] = P[c + a] + k * (only ? W[j * NA + i] : 1) * (m / nb.length - P[c + a]);
        }
      }
    }
    P = Q;
  };
  for (let it = 0; it < 2; it++) { pass(0.5); pass(-0.53); }
  if (W) for (let it = 0; it < 8; it++) { pass(0.5, true); pass(-0.53, true); }
  drapeSmoothed.set(src, P);
  return P;
}

function drapeSurface(kind, seed, flare = 1) {
  const { v, mirror } = drapeVariant(seed);
  const src = A.drape[kind + v];
  return geo(`drapeS-${kind}-${v}-${mirror}-${flare}`, () => {
    const { NA, NR, uv, ao } = src;
    const pos = smoothDrape(src);
    const at = (i, j) => {
      const k = j * NA + (i % NA);
      const y = pos[k * 3 + 1];
      let f = 1 + (1 - smooth(0, 0.9, y)) * (flare - 1);
      // under the cape the cloak is drawn in a little, so that nowhere
      // does it show through the cape lying on it
      if (kind === 'cloak') f *= 1 - 0.045 * smooth(1.13, 1.22, y) * (1 - smooth(1.47, 1.53, y));
      return new THREE.Vector3(pos[k * 3] * f * (mirror ? -1 : 1), y, pos[k * 3 + 2] * f);
    };
    const below = kind === 'cloak' ? 1.12 : 9;
    const g = gridSurface((u, w) => at(Math.round(u * NA), Math.round(w * (NR - 1))), NA, NR - 1, {
      // the cloth's grain, carried on across the closure at the front
      uvFn: (u, w) => {
        const i = Math.round(u * NA), j = Math.round(w * (NR - 1)), k = j * NA + (i % NA);
        let U = uv[k * 2];
        if (i === NA) U = 2 * uv[(j * NA + NA - 1) * 2] - uv[(j * NA + NA - 2) * 2];
        return [mirror ? -U : U, uv[k * 2 + 1]];
      },
      // occlusion as simulated, and the shadow of the front closure, where
      // one edge of the cloak laps over the other
      shade: (u, w, p) => {
        const i = Math.round(u * NA), j = Math.round(w * (NR - 1));
        // (the edge lapped over lies to the figure's right of the centre)
        const d = (i > NA / 2 ? i - NA : i) + 0.5;
        const seam = p.y < below ? 1 - 0.45 * Math.exp(-((d / 1.2) ** 2)) : 1;
        return (0.18 + 0.82 * ao[j * NA + (i % NA)] / 255) * seam;
      },
    });
    g.userData.grid = { NA, NR };
    return g;
  });
}

function drapeGeometry(kind, seed, flare = 1) {
  const { v, mirror } = drapeVariant(seed);
  return geo(`drape-${kind}-${v}-${mirror}-${flare}`, () => {
    const outer = drapeSurface(kind, seed, flare);
    const { NA, NR } = outer.userData.grid;
    const P = outer.attributes.position, N = outer.attributes.normal, UV = outer.attributes.uv;
    const cols = NA + 1, last = NR - 1, T = kind === 'cloak' ? 0.005 : 0.004;
    const rimAt = (i, j, t) => {
      const k = j * cols + i;
      return new THREE.Vector3(P.getX(k) - N.getX(k) * t, P.getY(k) - N.getY(k) * t, P.getZ(k) - N.getZ(k) * t);
    };
    // the inside, a hand's breadth above the hem
    const BAND = kind === 'cloak' ? 10 : 4;
    const inner = gridSurface((u, w) => rimAt(Math.round(u * NA), last - Math.round(w * BAND), T), NA, BAND, {
      uvFn: (u, w) => { const k = (last - Math.round(w * BAND)) * cols + Math.round(u * NA); return [UV.getX(k), UV.getY(k)]; },
      shade: (u, w) => 0.22 + 0.12 * w,
    });
    inner.index.array.reverse();
    inner.computeVertexNormals();
    // the rim, from the outside of the hem to the inside, facing down
    const rpos = [], ruv = [], rcol = [], ridx = [];
    for (let i = 0; i <= NA; i++) {
      for (const t of [0, T]) {
        const q = rimAt(i, last, t);
        rpos.push(q.x, q.y, q.z);
        ruv.push(UV.getX(last * cols + i), UV.getY(last * cols + i) + t * 10);
        rcol.push(0.5, 0.5, 0.5);
      }
    }
    for (let i = 0; i < NA; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      ridx.push(a, c, b, b, c, d);
    }
    const rim = new THREE.BufferGeometry();
    rim.setAttribute('position', new THREE.Float32BufferAttribute(rpos, 3));
    rim.setAttribute('uv', new THREE.Float32BufferAttribute(ruv, 2));
    rim.setAttribute('color', new THREE.Float32BufferAttribute(rcol, 3));
    rim.setIndex(ridx);
    rim.computeVertexNormals();
    if (rim.attributes.normal.getY(0) > 0) { rim.index.array.reverse(); rim.computeVertexNormals(); }
    return mergeGeometries([outer, inner, rim]);
  });
}

// a row of the drape (its hem, by default) as a closed loop, or a column (the
// centre front) between two heights, stood off the cloth by `off`
function drapeRing(kind, seed, flare, off, up = 0, every = 2) {
  const g = drapeSurface(kind, seed, flare);
  const { NA, NR } = g.userData.grid, P = g.attributes.position, N = g.attributes.normal;
  const pts = [];
  for (let i = 0; i < NA; i += every) {
    const k = (NR - 1) * (NA + 1) + i;
    pts.push(new THREE.Vector3(P.getX(k) + N.getX(k) * off, P.getY(k) + N.getY(k) * off + up, P.getZ(k) + N.getZ(k) * off));
  }
  return pts;
}

function drapeFront(kind, seed, flare, off, yTop, yBot) {
  const g = drapeSurface(kind, seed, flare);
  const { NA, NR } = g.userData.grid, P = g.attributes.position, N = g.attributes.normal;
  const pts = [];
  for (let j = 0; j < NR; j++) {
    const k = j * (NA + 1);
    const y = P.getY(k);
    if (y <= yTop && y >= yBot) pts.push(new THREE.Vector3(P.getX(k) + N.getX(k) * off, y + N.getY(k) * off, P.getZ(k) + N.getZ(k) * off));
  }
  return pts;
}

// where the front of the cape is at height y
function drapeFrontZ(seed, y) {
  const pts = drapeFront('cape', seed, 1, 0, 9, -9);
  for (let k = 1; k < pts.length; k++) {
    if (pts[k].y <= y) {
      const a = pts[k - 1], b = pts[k], f = (a.y - y) / Math.max(1e-6, a.y - b.y);
      return a.z + (b.z - a.z) * f;
    }
  }
  return pts[pts.length - 1].z;
}

// How far a figure's eyes are closed at time t (seconds): a blink every
// few seconds at uneven intervals, each shutting in a few hundredths of a
// second and opening a little more slowly, now and then two together.
export function blinkClosure(t, seed = 0) {
  if (globalThis.__blink !== undefined) return globalThis.__blink;
  const P = 3.7, ph = (seed * 0.618) % 1;
  const k = Math.floor(t / P + ph);
  const h = (n) => { const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return x - Math.floor(x); };
  const s = t - (k - ph) * P - h(k) * (P - 0.6);
  const one = (u) => (u < 0 ? 0 : u < 0.06 ? u / 0.06 : u < 0.17 ? 1 - (u - 0.06) / 0.11 : 0);
  return Math.max(one(s), h(k + 0.5) < 0.2 ? one(s - 0.3) : 0);
}

// A bow of silk ribbon (front +z, about 6 cm across): two loops, each a
// flattened turn of ribbon pinched into the knot and full at its tip, the
// knot wrapped round them, and two tails cut in a swallowtail.
function ribbonBowGeometry() {
  return geo('ribbonBow', () => {
    const W = 0.013, parts = [];
    for (const side of [-1, 1]) {
      parts.push(gridSurface((u, v) => {
        const th = u * Math.PI * 2, o = (1 - Math.cos(th)) / 2;
        const pinch = 0.3 + 0.7 * smooth(0.0, 0.4, o);
        const x = side * (0.0035 + 0.024 * o);
        const z = 0.0068 * Math.sin(th) * (0.5 + 0.5 * o);
        const yy = (v - 0.5) * W * pinch + 0.004 * o * o + 0.0012 * Math.sin(th) * (v - 0.5);
        return new THREE.Vector3(x, yy, z * (0.7 + 0.3 * Math.cos(Math.PI * (v - 0.5))));
      }, 40, 6, { uvScale: [3, 1] }));
      parts.push(gridSurface((u, v) => {
        const sx = (u - 0.5) * 2, t = v;
        const px = side * (0.002 + 0.011 * t + 0.003 * Math.sin(Math.PI * t));
        const py = -0.002 - 0.026 * t;
        const tx = side * (0.011 + 0.003 * Math.PI * Math.cos(Math.PI * t)), ty = -0.026;
        const l = Math.hypot(tx, ty);
        const w = W * (0.85 - 0.1 * t) / 2;
        // the end cut in a V
        const notch = t > 0.999 ? 0.0055 * (1 - Math.abs(sx)) : 0;
        return new THREE.Vector3(px + (-ty / l) * sx * w + (tx / l) * notch * -1, py + (tx / l) * sx * w + 0.0 + notch, 0.0025 - 0.0015 * t + 0.0012 * Math.sin(Math.PI * t * 1.5));
      }, 4, 16, { uvScale: [1, 2] }));
    }
    // the knot
    parts.push(gridSurface((u, v) => {
      const a = u * Math.PI * 2;
      return new THREE.Vector3(Math.cos(a) * 0.0046, (v - 0.5) * 0.0095, Math.sin(a) * 0.0058 + 0.0012);
    }, 16, 3, { uvScale: [1, 1] }));
    return mergeGeometries(parts);
  });
}

// A woven gold galloon: a flat band of metal thread laid along `pts` on the
// cloth whose outward normals there are `nrm`, `w` wide, a raised cord along
// each edge and its face woven in a chevron twill (galloonMaterial).
function galloonBand(pts, nrm, w) {
  const NS = 9, M = pts.length;
  const pos = [], uv = [], idx = [];
  const t = new THREE.Vector3(), b = new THREE.Vector3();
  let s = 0;
  for (let k = 0; k < M; k++) {
    if (k) s += pts[k].distanceTo(pts[k - 1]);
    t.subVectors(pts[Math.min(M - 1, k + 1)], pts[Math.max(0, k - 1)]).normalize();
    b.crossVectors(t, nrm[k]).normalize();
    for (let j = 0; j < NS; j++) {
      const q = (j / (NS - 1)) * 2 - 1, aq = Math.abs(q);
      // domed a little, the cords standing proud, the very edge tucked down
      const h = 0.0006 * (1 - q * q) + 0.0008 * Math.exp(-(((aq - 0.8) / 0.11) ** 2)) - 0.0012 * smooth(0.9, 1.0, aq);
      const p = pts[k].clone().addScaledVector(b, (q * w) / 2).addScaledVector(nrm[k], h);
      pos.push(p.x, p.y, p.z);
      uv.push(s / w, j / (NS - 1));
    }
  }
  for (let k = 0; k < M - 1; k++) {
    for (let j = 0; j < NS - 1; j++) {
      const a = k * NS + j, c = a + NS;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // wound to face out from the cloth
  const n0 = new THREE.Vector3().fromBufferAttribute(g.attributes.normal, (NS >> 1));
  if (n0.dot(nrm[0]) < 0) {
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) { const tmp = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = tmp; }
    g.computeVertexNormals();
  }
  return g.toNonIndexed();
}

// The galloon's weave, one tile to each width of the band along it: two
// twisted cords at the edges, a groove inside each, and between them the
// gold threads floated in chevrons; the grooves and the gaps between the
// threads darker and duller.
// The waistcoat's skirts, below where the coat's fronts close: its silk,
// embroidered as the coat shows it above (VEST_WORK), a cord along the hem.
function vestMaterial(color) {
  return cached(matCache, 'vest-' + color, () => {
    const mat = cloneMat(fabric(color, 'satin'));
    // (lit as the coat's shader lights the waistcoat above the waist, so the
    // two read as one silk: its gloss in the colour of its dye)
    const c = new THREE.Color(color);
    const mx = Math.max(c.r, c.g, c.b, 1e-4);
    mat.specularColor = new THREE.Color(0.15 + 0.85 * c.r / mx, 0.15 + 0.85 * c.g / mx, 0.15 + 0.85 * c.b / mx);
    mat.specularIntensity = 1;
    mat.anisotropy = 0;
    mat.roughness = 0.38;
    mat.sheen = 0;
    mat.envMapIntensity = 0.3;
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      prev(sh, r);
      sh.vertexShader = 'varying vec3 vVestP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vVestP = position;');
      sh.fragmentShader = 'varying vec3 vVestP;\n' + VEST_WORK + sh.fragmentShader.replace('#include <clearcoat_normal_fragment_begin>', `{
        float vg, vs, vh; vec3 vc;
        vestWork(vVestP.xy, 0.72, vg, vs, vc, vh);
        vec2 vdH = vec2(dFdx(vh), dFdy(vh));
        vec3 sp = -vViewPosition, sX = dFdx(sp), sY = dFdy(sp);
        vec3 R1 = cross(sY, normal), R2 = cross(normal, sX);
        float det = dot(sX, R1) * faceDirection;
        normal = normalize(abs(det) * normal - sign(det) * (vdH.x * R1 + vdH.y * R2));
        diffuseColor.rgb = mix(mix(diffuseColor.rgb, vc, vs), vec3(0.62, 0.43, 0.17), vg);
        roughnessFactor = mix(mix(roughnessFactor, 0.5, vs), 0.3, vg);
        metalnessFactor = mix(metalnessFactor, 0.85, vg);
      }
      #include <clearcoat_normal_fragment_begin>`);
    };
    const key = mat.customProgramCacheKey;
    mat.customProgramCacheKey = () => key() + '|vest';
    return mat;
  });
}

function galloonMaterial() {
  return cached(matCache, 'galloon', () => {
    const W = 128, H = 64;
    const col = new Uint8Array(W * H * 4), rb = new Uint8Array(W * H * 4);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const x = i / W, y = (j + 0.5) / H, ay = Math.abs(y - 0.5);
        let lum, hgt;
        if (ay > 0.36) {
          const tw = Math.abs(Math.sin(Math.PI * (x * 7 + (y > 0.5 ? 1 : -1) * y * 9)));
          lum = 0.45 + 0.55 * Math.pow(tw, 0.6); hgt = 0.5 + 0.5 * tw;
        } else if (ay > 0.3) {
          lum = 0.22; hgt = 0.0;
        } else {
          const v = (x * 3 + ay * 2.6) % 1;
          const thread = 0.5 + 0.5 * Math.cos(2 * Math.PI * v);
          const fine = 0.85 + 0.15 * Math.sin(2 * Math.PI * ((x * 3 + ay * 2.6) * 7));
          lum = (0.42 + 0.58 * Math.pow(thread, 0.7)) * fine; hgt = 0.25 + 0.6 * thread;
        }
        const k = (j * W + i) * 4;
        const c = Math.round(255 * Math.min(1, lum));
        col[k] = col[k + 1] = col[k + 2] = c; col[k + 3] = 255;
        // roughness in green (dull in the grooves), height in red for the bump
        rb[k] = Math.round(255 * hgt); rb[k + 1] = Math.round(255 * (0.75 - 0.4 * lum)); rb[k + 2] = 0; rb[k + 3] = 255;
      }
    }
    const tex = (data, srgb) => {
      const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
      t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
      t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
      t.anisotropy = 4;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    const rough = tex(rb, false);
    return new THREE.MeshStandardMaterial({
      color: 0xc8a050, metalness: 1, roughness: 1, map: tex(col, true), roughnessMap: rough,
      bumpMap: rough, bumpScale: 1.2, envMapIntensity: 1.0,
    });
  });
}

// A galloon laid on the drape: round the cloak's hem, round the cape's, and
// down the centre front between them, following every fold.
// (woven: laid out for galloonMaterial, the band's length in its widths
// along u and its width across v, whichever way the grid runs)
function drapeTrim(seed, flare, part, woven = false) {
  const { v, mirror } = drapeVariant(seed);
  return geo(`drapeTrim-${part}-${v}-${mirror}-${flare}${woven ? '-w' : ''}`, () => {
    const band = (kind, i0, i1, j0, j1, off) => {
      const g = drapeSurface(kind, seed, kind === 'cloak' ? flare : 1);
      const { NA, NR } = g.userData.grid, P = g.attributes.position, N = g.attributes.normal;
      const jj = (j) => Math.max(0, Math.min(NR - 1, j));
      const nu = i1 - i0, nv = Math.max(1, j1 - j0);
      const out = gridSurface((u, w) => {
        const i = ((Math.round(i0 + u * (i1 - i0)) % NA) + NA) % NA;
        const k = jj(Math.round(j0 + w * (j1 - j0))) * (NA + 1) + i;
        return new THREE.Vector3(P.getX(k) + N.getX(k) * off, P.getY(k) + N.getY(k) * off, P.getZ(k) + N.getZ(k) * off);
      }, nu, nv, { uvScale: [(i1 - i0) / 4, 1] });
      // (a band two columns wide has no centre for gridSurface to wind it
      // out from, and on the mirrored drapes the front band came out facing
      // in, culled: the galloon down the front of every other robe was
      // missing. Faced the way the drape itself faces.)
      {
        const ON = out.attributes.normal;
        let s = 0;
        for (let j = 0; j <= nv; j++) {
          for (let i = 0; i <= nu; i++) {
            const k = jj(Math.round(j0 + (j / nv) * (j1 - j0))) * (NA + 1) + (((Math.round(i0 + (i / nu) * (i1 - i0)) % NA) + NA) % NA);
            const t = j * (nu + 1) + i;
            s += ON.getX(t) * N.getX(k) + ON.getY(t) * N.getY(k) + ON.getZ(t) * N.getZ(k);
          }
        }
        if (s < 0) {
          const ix = out.index.array;
          for (let t = 0; t < ix.length; t += 3) { const b = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = b; }
          for (let t = 0; t < ON.count; t++) ON.setXYZ(t, -ON.getX(t), -ON.getY(t), -ON.getZ(t));
        }
      }
      if (woven) {
        const Q = out.attributes.position, UV = out.attributes.uv, row = nu + 1;
        const at = (i, j) => new THREE.Vector3().fromBufferAttribute(Q, j * row + i);
        const alongU = nu >= nv;
        const nA = alongU ? nu : nv, nX = alongU ? nv : nu;
        const pt = (a, x) => (alongU ? at(a, x) : at(x, a));
        let wid = 0;
        for (let a = 0; a <= nA; a++) wid += pt(a, 0).distanceTo(pt(a, nX)) / (nA + 1);
        let s = 0;
        for (let a = 0; a <= nA; a++) {
          if (a) s += pt(a, nX >> 1).distanceTo(pt(a - 1, nX >> 1));
          for (let x = 0; x <= nX; x++) {
            const k = alongU ? x * row + a : a * row + x;
            UV.setXY(k, s / Math.max(wid, 1e-3), x / nX);
          }
        }
      }
      return out;
    };
    const ck = drapeSurface('cloak', seed, flare).userData.grid, cp = drapeSurface('cape', seed).userData.grid;
    // the rows of the cloak below the cape's hem at the front
    const capeHemY = drapeFront('cape', seed, 1, 0, 9, -9).at(-1).y;
    const front = drapeFront('cloak', seed, flare, 0, 9, -9);
    const jTop = Math.max(0, front.findIndex((p) => p.y < capeHemY + 0.02));
    const parts = part === 'cape' ? [band('cape', 0, cp.NA, cp.NR - 2, cp.NR - 1, 0.0016)] : [
      band('cloak', 0, ck.NA, ck.NR - 3, ck.NR - 1, 0.0018),
      band('cloak', 0, 2, jTop, ck.NR - 3, 0.0024),
    ];
    return mergeGeometries(parts.map((g) => g.toNonIndexed()));
  });
}

// The skirt of a robe à la française as Blender hung it over the hoops
// (tools/cloth/drape_gown.py, A.drape.gown0...): a grid from one edge of the
// opening round the back to the other, waist to hem. The gowns' seeds run
// 0, 2, 4, 6: two drapes, each also worn mirrored.
function gownDrape(seed) {
  const n = A.drape ? Object.keys(A.drape).filter((k) => k.startsWith('gown')).length : 0;
  if (!n) return null;
  const k = Math.round(seed / 2), v = k % n, mirror = Math.floor(k / n) % 2 === 1;
  return { src: A.drape['gown' + v], mirror, key: v + (mirror ? 'm' : '') };
}

function gownSkirt(seed) {
  const d = gownDrape(seed);
  return geo('gownSkirt-' + d.key, () => {
    const { NA, NR, uv, ao } = d.src;
    // (over the hoops, where it lies smooth, the cloth is smoothed of the
    // fine crumples the simulation leaves)
    const pos = smoothDrape(d.src, true, (y) => smooth(0.78, 0.9, y));
    const sx = d.mirror ? -1 : 1;
    const at = (u, w) => (Math.round(w * (NR - 1)) * NA + Math.round(u * (NA - 1)));
    // The sack back does not stop at the waist: its pleats, let loose from
    // the shoulder blades, run on down the skirt to the floor, their sharp
    // pressed edges opening into round folds as they fall and spreading
    // with the skirt. Without them the back of the gown is a smooth wall.
    const sackDrop = (p) => {
      const tb = Math.atan2(p.x, -p.z);
      const q = smooth(1.0, 0.25, p.y);
      const W = SACK_W + 0.18 * q;
      const env = smooth(W + 0.1, W - 0.04, Math.abs(tb));
      if (env <= 0) return { h: 0, valley: 0 };
      // (the same four panels; the valleys pressed sharp at the waist, round
      // below, as the pleats open)
      const P = SACK_P * (W / SACK_W);
      const valley = 1 - Math.pow(Math.abs(Math.sin((Math.PI * tb) / P)), 0.35 + 0.75 * q);
      // (deep: lit from above or from behind, as a gown in a ballroom is
      // seen, shallow folds down a skirt catch no light and read only by
      // the shade in their valleys)
      const amp = 0.018 + 0.05 * q;
      return { h: amp * (0.55 - valley) * env, valley: valley * env * (0.5 + 0.5 * q) };
    };
    // Round the sides and down the front panels the silk lies taut over the
    // hoops, then falls from their edge in folds: the metres of cloth pleated
    // into the waist, let go below the panniers, hanging in soft tubes that
    // deepen, wander and split as they fall to the hem. Without them the
    // skirt seen from the side was a smooth dome, a balloon printed with the
    // damask. (Broad round crests, sharp valleys in shade; none where the
    // sack's pleats run, and dying away into the edges of the opening.)
    const fs = parseFloat(d.key) * 2.3 + (d.mirror ? 1.1 : 0);
    const hang = (u, p) => {
      const below = smooth(0.84, 0.56, p.y);
      if (below <= 0) return { h: 0, valley: 0 };
      const tb = Math.atan2(p.x, -p.z);
      const W = SACK_W + 0.18 * smooth(1.0, 0.25, p.y);
      const env = smooth(W - 0.04, W + 0.16, Math.abs(tb)) * smooth(0.0, 0.07, Math.min(u, 1 - u));
      if (env <= 0) return { h: 0, valley: 0 };
      const fall = 1 - p.y;
      const ph = 22 * u + 0.45 * Math.sin(Math.PI * 2 * 2.3 * u + fs) + 0.22 * Math.sin(Math.PI * 2 * 5.1 * u + 1.7 + fs)
        + fall * 0.5 * Math.sin(Math.PI * 2 * 1.3 * u + 0.4 + fs);
      // the folds part as they fall: a second, finer set comes in toward the hem
      const ph2 = 47 * u + 0.6 * Math.sin(Math.PI * 2 * 3.7 * u + 2.9 + fs) + fall * 0.8 * Math.sin(Math.PI * 2 * 2.1 * u + fs);
      const v1 = 1 - Math.pow(Math.abs(Math.sin(Math.PI * ph)), 0.45);
      const v2 = 1 - Math.pow(Math.abs(Math.sin(Math.PI * ph2)), 0.5);
      const split = 0.35 * smooth(0.5, 0.05, p.y);
      const valley = Math.min(1, v1 + split * v2);
      const amp = 0.045 * below * env * (0.8 + 0.2 * fall) * (0.85 + 0.15 * Math.sin(Math.PI * 2 * 3.1 * u + fs));
      return { h: amp * (0.24 + 0.1 * split - valley), valley: valley * below * env };
    };
    const g = gridSurface((u, w) => {
      const k = at(u, w) * 3;
      const p = new THREE.Vector3(pos[k] * sx, pos[k + 1], pos[k + 2]);
      const h = sackDrop(p).h + hang(u, p).h;
      const r = Math.hypot(p.x, p.z);
      if (h && r > 1e-3) { p.x += (p.x / r) * h; p.z += (p.z / r) * h; }
      return p;
    }, NA - 1, NR - 1, {
      uvFn: (u, w) => { const k = at(u, w); return [uv[k * 2] * sx, uv[k * 2 + 1]]; },
      // occlusion as simulated: in the folds, under the hoops' edge, along
      // the floor; and down the valleys of the sack's pleats and the folds
      shade: (u, w, p) => (0.16 + 0.84 * ao[at(u, w)] / 255) * (1 - 0.6 * sackDrop(p).valley) * (1 - 0.6 * hang(u, p).valley),
    });
    g.userData.grid = { NA, NR };
    return g;
  });
}

// A point on the draped skirt at a fractional column c from one edge of the
// opening (side 0 or 1; c < 0 runs on past the edge) and row r from the
// waist, stood off the cloth by `off`.
function skirtAt(g, side, c, r, off = 0) {
  const { NA, NR } = g.userData.grid, P = g.attributes.position, N = g.attributes.normal;
  const col = (i) => (side ? NA - 1 - i : i);
  const i0 = Math.max(0, Math.min(NA - 2, Math.floor(c))), fi = c - i0;
  const j0 = Math.max(0, Math.min(NR - 2, Math.floor(r))), fj = Math.min(1, Math.max(0, r - j0));
  const out = new THREE.Vector3(), n = new THREE.Vector3(), q = new THREE.Vector3();
  for (const [di, wi] of [[0, 1 - fi], [1, fi]]) {
    for (const [dj, wj] of [[0, 1 - fj], [1, fj]]) {
      const k = (j0 + dj) * NA + col(i0 + di);
      out.add(q.fromBufferAttribute(P, k).multiplyScalar(wi * wj));
      n.add(q.fromBufferAttribute(N, k).multiplyScalar(Math.max(0, wi) * wj));
    }
  }
  return out.addScaledVector(n.normalize(), off);
}

const GOWN = [
  [0.0, 0.62, 0.5], [0.12, 0.6, 0.48], [0.45, 0.5, 0.4], [0.75, 0.38, 0.3], [0.93, 0.25, 0.19], [1.0, 0.145, 0.115],
  [1.04, 0.118, 0.096], [1.12, 0.128, 0.1], [1.22, 0.148, 0.116], [1.3, 0.16, 0.118], [1.37, 0.162, 0.104],
  [1.42, 0.15, 0.088], [1.46, 0.118, 0.07], [1.49, 0.062, 0.056], [1.53, 0.05, 0.05], [1.6, 0.046, 0.046],
];
const GOWN_TOP = 1.6;

// The panniers: hoops tied over the hips carry the skirt straight out
// sideways from the waist in a rounded shelf, from which it falls almost
// plumb to a hem a little wider still. Returns how far the shelf has been
// reached (0 at the waist, 1 below it) and the half-width of the fall.
function pannier(y) {
  const t = Math.min(1, Math.max(0, (1.0 - y) / 0.15));
  const shelf = 1 - Math.pow(1 - t, 2.6);
  const fall = 0.46 + 0.085 * (1 - smooth(0.0, 0.85, y));
  return { shelf, fall };
}

// The front opening of the robe, as an angle either side of the centre
// front at height y: closed over the stomacher, widening to the hem to show
// the petticoat.
function robeOpening(y) {
  return y >= 1.0 ? 0 : 0.09 + 0.5 * Math.pow(1 - y, 0.85);
}

export function gownPoint(theta, y, seed, plain = false) {
  const { a: a0, b: b0 } = profileAt(GOWN, y);
  const { shelf, fall } = pannier(y);
  const a = a0 + (fall - a0) * shelf;
  const b = b0 * (1 - 0.14 * shelf);
  // the bodice is squared across the shoulders; the skirt over the hoops is
  // squared too, flat in front and straight at the sides
  const sq = smooth(1.27, 1.37, y) * (1 - smooth(1.43, 1.49, y)) * 1.3 + shelf * 1.3;
  const e = 2 / (2 + sq);
  const s = Math.sin(theta), c = Math.cos(theta);
  // at the sides the bodice rides out over the point of the shoulder to
  // meet the sleeve, so the strap lies on the shoulder, not inside it
  const capR = 0.19 - 0.02 * Math.pow(smooth(1.4, 1.45, y), 1.5) - 1.1 * Math.max(0, y - 1.452) ** 1.3;
  // (and rounds over it, as the silk does over the ball of the shoulder:
  // run out level to the shoulder point and dropping from there square,
  // the bodice from behind stood on the shoulders like a box)
  const RR = globalThis.__gshR ?? 0.06;
  const ry = Math.min(1, Math.max(0, (neckline(theta) - y) / RR));
  const cap = Math.max(0, capR - a) * smooth(1.33, 1.405, y) * Math.pow(Math.abs(s), 7) * Math.sqrt(1 - (1 - ry) * (1 - ry));
  const x = Math.sign(s) * (Math.pow(Math.abs(s), e) * a + cap);
  let z = Math.sign(c) * Math.pow(Math.abs(c), e) * b;
  // bust, collarbones, shoulder blades
  z += Math.max(0, c) * 0.026 * gauss((y - 1.25) / 0.05, (Math.abs(x) - 0.055) / 0.06);
  const ax = Math.abs(x), fr = Math.max(0, c);
  z += fr * 0.011 * gauss((y - 1.418 - 0.1 * (ax - 0.03)) / 0.01, (ax - 0.075) / 0.05);
  // the stays lift the bust, so that it swells just above the neckline
  z += fr * 0.018 * gauss((y - 1.36) / 0.03, (ax - 0.054) / 0.04);
  z -= Math.max(0, -c) * 0.008 * gauss((y - 1.33) / 0.05, (Math.abs(x) - 0.07) / 0.04);
  // the hollow at the base of the throat, the shade between the breasts and
  // the two cords of the neck running up from the notch to behind the ears
  z -= fr * 0.007 * gauss(x / 0.013, (y - 1.462) / 0.012);
  z -= fr * 0.009 * gauss(x / 0.01, (y - 1.35) / 0.035) * (1 - smooth(1.38, 1.42, y));
  const cordY = smooth(1.465, 1.6, y);
  const cord = 0.0035 * gauss((ax - (0.012 + 0.034 * cordY)) / 0.008, 0) * smooth(1.45, 1.49, y) * (1 - smooth(1.57, 1.61, y));
  // the sack back: from the shoulders the back of the robe falls free of
  // the waist in two pairs of box pleats, all the way to the floor
  const tb = Math.atan2(s, -c); // angle from the centre back
  const back = gauss(tb / 0.42, 0);
  if (c < 0) {
    const sack = 0.1 + 0.09 * (1 - smooth(0.95, 1.4, y));
    const want = sack * back + -z * (1 - back);
    z = -Math.max(-z, -z + (want + z) * (1 - smooth(1.36, 1.42, y)));
  }
  if (plain) return new THREE.Vector3(x, y, z);
  // below the waist the skirt's own pleats; above it the sack's two double
  // box pleats, pressed flat where they are stitched at the neckline and
  // opening into deep folds as they fall free below the shoulder blades
  const low = 0.011 * Math.tanh(3 * Math.sin(tb * 15)) * gauss(tb / 0.3, 0) * smooth(0.0, 0.3, y);
  const nl = neckline(theta);
  const pleats = (low * (1 - smooth(0.9, 0.96, y)) + sackPleat(tb, y) * smooth(0.9, 0.96, y)) * (1 - smooth(nl - 0.055, nl - 0.01, y));
  // folds on the skirt, below the hoops
  const skirt = 1 - smooth(0.85, 1.02, y);
  const dr = skirt * (0.02 * folds(theta, y, seed, 9) + 0.006 * Math.sin(28 * theta + seed)) * (0.4 + 0.6 * (1 - y)) * (1 - 0.7 * back) + cord * fr + pleats;
  return new THREE.Vector3(x + s * dr, y, z + c * dr);
}

// The sack back's pleats across the back (tb, radians from the centre
// back): four panels, two either side of a meeting fold at the centre,
// their edges turned under in sharp valleys. sackFold is how deep in a
// valley a point lies (1 at its floor), for the shade.
const SACK_P = 0.2, SACK_W = 0.4;
function sackFold(tb) {
  return (1 - Math.pow(Math.abs(Math.sin((Math.PI * tb) / SACK_P)), 0.35)) * smooth(SACK_W + 0.08, SACK_W - 0.02, Math.abs(tb));
}
function sackPleat(tb, y) {
  const amp = 0.007 + 0.014 * smooth(1.36, 1.12, y);
  return amp * (0.62 - sackFold(tb) - 0.62 * (1 - smooth(SACK_W + 0.08, SACK_W - 0.02, Math.abs(tb))));
}

// a low square neckline; the shoulders are covered
function neckline(theta) {
  const c = Math.cos(theta), s = Math.abs(Math.sin(theta));
  const side = smooth(0.5, 0.78, s);
  // (the strap dipping a little as it runs out over the shoulder)
  return 1.338 + 0.1 * side - 0.005 * smooth(0.86, 1, s) + 0.035 * Math.max(0, -c) * (1 - side) + 0.006 * Math.max(0, c) * Math.cos(s * 9) * (1 - side);
}

// The woman's sculpted shoulders and breast drawn in to lie just inside the
// bodice wherever the gown covers them, easing out to the sculpt's own
// shape over the few centimetres above the neckline.
const FIT_Y0 = 1.1, FIT_DY = 0.005, FIT_NY = 101, FIT_NA = 360;
function gownFit(H) {
  if (H.gownFit) return H.gownFit;
  // the bodice's radius at each true angle about the figure's axis, row by
  // row, and the height of the neckline at each angle
  const R = new Float32Array(FIT_NY * FIT_NA), NL = new Float32Array(FIT_NA);
  const N = 1440;
  const binOf = (phi) => ((phi / (Math.PI * 2)) * FIT_NA + FIT_NA) % FIT_NA;
  const fill = (out, off, samples) => {
    samples.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < FIT_NA; k++) {
      let lo = 0, hi = samples.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (samples[mid][0] <= k) lo = mid; else hi = mid; }
      const a = samples[lo], b = samples[hi];
      out[off + k] = b[0] > a[0] ? a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (k - a[0]) / (b[0] - a[0]))) : a[1];
    }
  };
  const nls = [];
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    const p = gownPoint(t, 1.4, 0, true);
    nls.push([binOf(Math.atan2(p.x, p.z)), neckline(t)]);
  }
  fill(NL, 0, nls);
  for (let j = 0; j < FIT_NY; j++) {
    const y = FIT_Y0 + j * FIT_DY, row = [];
    for (let i = 0; i < N; i++) {
      const p = gownPoint((i / N) * Math.PI * 2, y, 0, true);
      row.push([binOf(Math.atan2(p.x, p.z)), Math.hypot(p.x, p.z)]);
    }
    fill(R, j * FIT_NA, row);
  }
  const g = H.geometry.clone();
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y > 1.56) continue;
    const r = Math.hypot(x, z);
    if (r < 1e-5) continue;
    const fa = binOf(Math.atan2(x, z)), a0 = Math.floor(fa) % FIT_NA, a1 = (a0 + 1) % FIT_NA, ta = fa - Math.floor(fa);
    const fj = Math.min(FIT_NY - 1.001, Math.max(0, (y - FIT_Y0) / FIT_DY)), j0 = Math.floor(fj), tj = fj - j0;
    const at = (j, a) => R[j * FIT_NA + a];
    const rb = (at(j0, a0) * (1 - ta) + at(j0, a1) * ta) * (1 - tj) + (at(j0 + 1, a0) * (1 - ta) + at(j0 + 1, a1) * ta) * tj;
    const nl = NL[a0] * (1 - ta) + NL[a1] * ta;
    const w = 1 - smooth(nl - 0.004, nl + 0.05, y);
    // (over the shoulders, how far above the gown's edge the skin is held in)
    const [S, H0, H1] = globalThis.__gfShoulder ?? [0.12, 0.04, 0.11];
    // (where the strap runs over the shoulder, not the low back or breast)
    const side = smooth(0.35, 0.8, Math.abs(x) / r) * smooth(1.39, 1.425, nl);
    if (w <= 0 && (y > nl + H1 || side <= 0)) continue;
    // deeper behind, where the sack back's pleats fold in toward the body
    const tb = Math.atan2(x, -z);
    const inset = 0.0035 + 0.014 * gauss(tb / 0.5, 0) * (1 - smooth(1.36, 1.44, y));
    // Over the shoulders the skin above the neckline goes on from the
    // gown's edge and rounds over the shoulder from there: drawn in to the
    // bodice (which rounds in over the shoulder point above its edge) and
    // left as sculpted a few centimetres higher, the skin between was
    // pulled in narrower than both, and the shoulder point stood out above
    // the gown as a knob over a notch.
    let rbN = rb;
    if (side > 0 && y > nl - 0.004) {
      const fn = Math.min(FIT_NY - 1.001, Math.max(0, (nl - FIT_Y0) / FIT_DY)), n0 = Math.floor(fn), tn = fn - n0;
      rbN = (at(n0, a0) * (1 - ta) + at(n0, a1) * ta) * (1 - tn) + (at(n0 + 1, a0) * (1 - ta) + at(n0 + 1, a1) * ta) * tn;
    }
    const above = side * smooth(nl - 0.004, nl + 0.004, y);
    let rn = r + (rb + (Math.max(rb, rbN) - rb) * above - inset - r) * w;
    if (side > 0 && y > nl - 0.004) {
      // (rounding in over the shoulder point: a quarter ellipse, RX in and RY up)
      const dy = Math.max(0, y - nl), [RX, RY] = globalThis.__gfRound ?? [0.02, 0.03];
      const cap = rbN - inset - RX * (1 - Math.sqrt(Math.max(0, 1 - (dy / RY) ** 2))) - S * dy;
      const kk = globalThis.__gfSoft ?? 0.02;
      if (rn > cap - kk) {
        // (a soft min against the cap, and the pull itself saturates: an
        // unlimited pull folds the skin that slopes down off the shoulder)
        const h = Math.max(kk - Math.abs(rn - cap), 0) / kk;
        const m = Math.min(rn, cap) - h * h * kk * 0.25, P = globalThis.__gfPull ?? 0.05;
        rn -= (rn - m) / Math.sqrt(1 + ((rn - m) / P) ** 2) * above * (1 - smooth(nl + H0, nl + H1, y));
      }
    }
    const k = rn / r;
    pos.setXYZ(i, x * k, y, z * k);
  }
  chestRelief(g);
  g.computeBoundingSphere();
  H.gownFit = g;
  return g;
}

// The man's sculpted shoulders drawn in to lie inside a sleeved coat,
// whose armholes are cut high into the shoulder points (the sculpt runs out
// over the top of the shoulders, which the coat's full width had hidden).
function coatFit(H) {
  if (H.coatFit) return H.coatFit;
  const Y0 = 1.34, DY = 0.005, NY = 33, NA = 360, N = 1440;
  const R = new Float32Array(NY * NA);
  for (let j = 0; j < NY; j++) {
    const y = Y0 + j * DY, row = [];
    for (let i = 0; i < N; i++) {
      const [x, z] = coatPoint((i / N) * Math.PI * 2, y, true);
      row.push([((Math.atan2(x, z) / (Math.PI * 2)) * NA + NA) % NA, Math.hypot(x, z)]);
    }
    row.sort((a, b) => a[0] - b[0]);
    for (let k = 0, m = 0; k < NA; k++) {
      while (m < row.length - 1 && row[m + 1][0] <= k) m++;
      const a = row[m], b = row[Math.min(m + 1, row.length - 1)];
      R[j * NA + k] = b[0] > a[0] ? a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (k - a[0]) / (b[0] - a[0]))) : a[1];
    }
  }
  const g = H.geometry.clone();
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y > Y0 + (NY - 1) * DY) continue;
    const r = Math.hypot(x, z);
    if (r < 1e-5) continue;
    const fa = ((Math.atan2(x, z) / (Math.PI * 2)) * NA + NA) % NA, a0 = Math.floor(fa) % NA, a1 = (a0 + 1) % NA, ta = fa - Math.floor(fa);
    const fj = Math.min(NY - 1.001, Math.max(0, (y - Y0) / DY)), j0 = Math.floor(fj), tj = fj - j0;
    const at = (j, a) => R[j * NA + a];
    const rb = (at(j0, a0) * (1 - ta) + at(j0, a1) * ta) * (1 - tj) + (at(j0 + 1, a0) * (1 - ta) + at(j0 + 1, a1) * ta) * tj;
    // (a little inside the cloth, its folds and seams sunk a few mm)
    const lim = rb - 0.009;
    if (r <= lim - 0.004) continue;
    // eased in over the last few millimetres, not cut flat
    const over = r - (lim - 0.004);
    const nr = lim - 0.004 + 0.004 * Math.tanh(over / 0.004);
    pos.setXYZ(i, (x * nr) / r, y, (z * nr) / r);
  }
  g.computeBoundingSphere();
  H.coatFit = g;
  return g;
}

// What a low neckline bares, which the sculpt left smooth as a shop
// dummy's: the collarbones running out from the throat to the points of
// the shoulders, rising a little and bowed, their heads either side of the
// notch at the base of the throat; the hollows above them (deep, behind,
// toward the neck) and the shallower ones below; the two cords of the neck
// climbing from the notch toward the ears; and the faint line of the
// breastbone. A displacement along the normal, in metres in the figure,
// with the normals and tangents carried by its Jacobian, as agedFace.
function chestRelief(g) {
  const g2 = (u, v) => Math.exp(-(u * u + v * v));
  const D = (x, y, z, n, out) => {
    const front = smooth(0.0, 0.35, n.z) * smooth(-0.02, 0.03, z);
    if (front <= 0) return out.set(0, 0, 0);
    const ax = Math.abs(x);
    let dn = 0;
    // the notch, and the heads of the collarbones either side of it
    dn -= 0.0045 * g2(x / 0.013, (y - 1.452) / 0.011);
    dn += 0.0024 * g2((ax - 0.024) / 0.009, (y - 1.449) / 0.007);
    // the collarbone, the hollow above it and the one below
    const s = (ax - 0.02) / 0.14;
    const dv = y - (1.451 + 0.012 * s + 0.004 * Math.sin(Math.PI * Math.min(1, Math.max(0, s))));
    dn += 0.0026 * Math.exp(-((dv / 0.0055) ** 2)) * smooth(0.012, 0.03, ax) * (1 - smooth(0.15, 0.18, ax));
    dn -= 0.0035 * g2((dv - 0.016) / 0.008, (ax - 0.07) / 0.028);
    dn -= 0.0016 * Math.exp(-(((dv + 0.017) / 0.009) ** 2)) * smooth(0.05, 0.08, ax) * (1 - smooth(0.13, 0.16, ax));
    // the cords of the neck
    const sc = (y - 1.455) / 0.075;
    dn += 0.0022 * Math.exp(-(((ax - (0.021 + 0.028 * sc)) / 0.0075) ** 2)) * smooth(-0.05, 0.15, sc) * (1 - smooth(0.75, 1.0, sc));
    // the breastbone
    dn -= 0.0012 * Math.exp(-((x / 0.01) ** 2)) * smooth(1.35, 1.38, y) * (1 - smooth(1.43, 1.45, y));
    // and the bosom the stays push up over the neckline, rounded either
    // side of the shadow between (none of it below the bodice's edge)
    const over = smooth(1.346, 1.362, y);
    dn += 0.0055 * g2((ax - 0.052) / 0.038, (y - 1.362) / 0.022) * over;
    dn -= 0.0035 * Math.exp(-((x / 0.008) ** 2)) * over * (1 - smooth(1.37, 1.392, y));
    dn *= front;
    return out.set(n.x * dn, n.y * dn, n.z * dn);
  };
  const P = g.attributes.position, N = g.attributes.normal, T = g.attributes.tangent;
  const n = new THREE.Vector3(), d0 = new THREE.Vector3(), d1 = new THREE.Vector3(), t = new THREE.Vector3();
  const M = new THREE.Matrix3(), J = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const h = 0.0004;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    if (y < 1.33 || y > 1.545 || z < -0.02) continue;
    n.fromBufferAttribute(N, i).normalize();
    D(x, y, z, n, d0);
    if (d0.lengthSq() < 1e-14) continue;
    for (let a = 0; a < 3; a++) {
      const o = [0, 0, 0];
      o[a] = h;
      D(x + o[0], y + o[1], z + o[2], n, d1);
      const px = d1.x, py = d1.y, pz = d1.z;
      D(x - o[0], y - o[1], z - o[2], n, d1);
      J[a] = (px - d1.x) / (2 * h); J[3 + a] = (py - d1.y) / (2 * h); J[6 + a] = (pz - d1.z) / (2 * h);
    }
    M.set(1 + J[0], J[1], J[2], J[3], 1 + J[4], J[5], J[6], J[7], 1 + J[8]);
    P.setXYZ(i, x + d0.x, y + d0.y, z + d0.z);
    if (T) {
      t.set(T.getX(i), T.getY(i), T.getZ(i)).applyMatrix3(M).normalize();
      T.setXYZ(i, t.x, t.y, t.z);
    }
    M.invert().transpose();
    n.applyMatrix3(M).normalize();
    N.setXYZ(i, n.x, n.y, n.z);
  }
}

// An old face in the flesh: what seventy years do to the sculpt, as a
// displacement of its vertices, in metres about the midpoint of the eyes (x
// across, y up, z forward): the cheeks fallen in under the bone and the
// temples hollowed; the flesh of the lower face sunk to the jaw in jowls
// that break its line; the cheek hanging over the fold from the nose; the
// lips thinned and drawn in, the corners of the mouth turned down; the lids
// hooded under the brow, bags under the eyes; the tip of the nose lower; the
// throat slack under the chin. The normals and tangents follow the
// displacement's gradient (the inverse transpose of its Jacobian), so the
// normal map still lies on the skin.
function agedFace(H, base, age) {
  const key = 'aged' + age + (base === H.geometry ? '' : '-' + base.uuid);
  if (H[key]) return H[key];
  const e = H.info.eyes;
  const E = [0, (e[0][1] + e[1][1]) / 2 + 1.64, (e[0][2] + e[1][2]) / 2 + 0.01];
  const g2 = (u, v) => Math.exp(-(u * u + v * v));
  // the nasolabial fold (as the age shader draws it): its distance, lateral
  // positive, and how far along it
  const F0 = [0.02, -0.03], F1 = [0.033, -0.074];
  const fl = Math.hypot(F1[0] - F0[0], F1[1] - F0[1]), fu = [(F1[0] - F0[0]) / fl, (F1[1] - F0[1]) / fl];
  const D = (x, y, z, n, out) => {
    const ax = Math.abs(x), sx = x < 0 ? -1 : 1;
    const front = smooth(-0.1, -0.07, z);
    if (front <= 0) return out.set(0, 0, 0);
    let dn = 0, dy = 0, dz = 0;
    // cheeks fallen in under the cheekbone, temples hollowed
    dn -= 0.0058 * g2((ax - 0.05) / 0.013, (y + 0.052) / 0.018);
    dn -= 0.004 * g2((ax - 0.068) / 0.011, (y - 0.022) / 0.017);
    // the cheek's flesh hanging over the fold
    const t = (ax - F0[0]) * fu[0] + (y - F0[1]) * fu[1];
    const sd = (ax - F0[0]) * -fu[1] + (y - F0[1]) * fu[0];
    const along = smooth(-0.006, 0.006, t) * (1 - smooth(fl - 0.004, fl + 0.012, t));
    dn += 0.0026 * Math.exp(-(((sd - 0.0065) / 0.0055) ** 2)) * along;
    // jowls: the lower cheek sunk onto the jaw and over its edge, the chin
    // between them holding its line
    const jw = g2((ax - 0.049) / 0.012, (y + 0.104) / 0.014);
    dy -= 0.0065 * jw; dn += 0.0024 * jw;
    dy -= 0.0028 * g2((ax - 0.042) / 0.014, (y + 0.07) / 0.02);
    // lips thinned and drawn in, the red of them rolled under
    const lip = g2(ax / 0.02, (y + 0.074) / 0.0085) * smooth(0.0, 0.022, z);
    dz -= 0.003 * lip;
    dy -= (y + 0.074) * 0.42 * lip;
    // the corners of the mouth turned down
    dy -= 0.0024 * g2((ax - 0.026) / 0.008, (y + 0.076) / 0.009);
    // the lids hooded under the brow, toward the outer corner
    const hw = g2((ax - 0.044) / 0.012, (y - 0.014) / 0.0045);
    dy -= 0.0016 * hw; dn += 0.0014 * hw;
    // bags under the eyes
    dn += 0.0014 * g2((ax - 0.036) / 0.011, (y + 0.0155) / 0.0035);
    // the nose's tip a little lower and longer
    const nw = g2(ax / 0.012, (y + 0.038) / 0.011) * smooth(0.022, 0.04, z);
    dy -= 0.0016 * nw; dz += 0.0006 * nw;
    // the throat slack under the chin
    const sw = g2(ax / 0.032, (y + 0.132) / 0.013);
    dn += 0.0018 * sw; dy -= 0.0012 * sw;
    const k = front * age;
    out.set(n.x * dn * k, (n.y * dn + dy) * k, (n.z * dn + dz) * k);
    // the lids heavier: turned about the ball's centre, so they slide over it
    // without cutting in, the upper lid down over the iris, the lower one
    // sagging from the white (more toward the outer corner)
    const ex = ax - 0.0344, r3 = Math.hypot(ex, y, z);
    if (r3 < 0.024 && z > -0.004) {
      const wl = (1 - smooth(0.015, 0.023, r3)) * (0.75 + 0.25 * smooth(-0.01, 0.012, ex)) * age;
      const phi = 0.2 * wl * smooth(-0.001, 0.005, y) - 0.09 * wl * smooth(-0.001, -0.005, y) * smooth(-0.012, 0.006, ex);
      if (phi !== 0) {
        const c = Math.cos(phi), sn = Math.sin(phi);
        out.y += y * c - z * sn - y;
        out.z += y * sn + z * c - z;
      }
    }
    return out;
  };
  const g = base.clone();
  const P = g.attributes.position, N = g.attributes.normal, T = g.attributes.tangent;
  const n = new THREE.Vector3(), d0 = new THREE.Vector3(), d1 = new THREE.Vector3(), t = new THREE.Vector3();
  const M = new THREE.Matrix3(), J = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const h = 0.0004;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i) - E[1], z = P.getZ(i) - E[2];
    if (y < -0.2 || y > 0.08 || z < -0.11) continue;
    n.fromBufferAttribute(N, i).normalize();
    D(x, y, z, n, d0);
    if (d0.lengthSq() < 1e-14) continue;
    // the Jacobian, by central differences (the normal held)
    for (let a = 0; a < 3; a++) {
      const o = [0, 0, 0];
      o[a] = h;
      D(x + o[0], y + o[1], z + o[2], n, d1);
      const px = d1.x, py = d1.y, pz = d1.z;
      D(x - o[0], y - o[1], z - o[2], n, d1);
      J[a] = (px - d1.x) / (2 * h); J[3 + a] = (py - d1.y) / (2 * h); J[6 + a] = (pz - d1.z) / (2 * h);
    }
    M.set(1 + J[0], J[1], J[2], J[3], 1 + J[4], J[5], J[6], J[7], 1 + J[8]);
    P.setXYZ(i, P.getX(i) + d0.x, P.getY(i) + d0.y, P.getZ(i) + d0.z);
    if (T) {
      t.set(T.getX(i), T.getY(i), T.getZ(i)).applyMatrix3(M).normalize();
      T.setXYZ(i, t.x, t.y, t.z);
    }
    M.invert().transpose();
    n.applyMatrix3(M).normalize();
    N.setXYZ(i, n.x, n.y, n.z);
  }
  g.computeBoundingSphere();
  H[key] = g;
  return g;
}

// The sculpted neck's outline at height y (in the figure): the radius at
// each angle about its centre, to fit what is worn round the throat.
function neckRing(H, y, n = 48) {
  const key = 'ring' + y;
  if (H[key]) return H[key];
  const p = H.geometry.attributes.position;
  let cx = 0, cz = 0, c = 0;
  const pts = [];
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getY(i) - y) > 0.004) continue;
    const x = p.getX(i), z = p.getZ(i);
    if (Math.abs(x) > 0.09 || z < -0.09 || z > 0.11) continue;
    pts.push([x, z]);
    cx += x; cz += z; c++;
  }
  cx /= c; cz /= c;
  const r = new Float32Array(n);
  for (const [x, z] of pts) {
    const k = Math.round(((Math.atan2(x - cx, z - cz) / (Math.PI * 2)) * n + n)) % n;
    r[k] = Math.max(r[k], Math.hypot(x - cx, z - cz));
  }
  // fill and soften
  for (let pass = 0; pass < 3; pass++) {
    const q = r.slice();
    for (let k = 0; k < n; k++) {
      const a = q[(k + n - 1) % n], b = q[k], d = q[(k + 1) % n];
      r[k] = b > 0 ? 0.25 * (a || b) + 0.5 * b + 0.25 * (d || b) : Math.max(a, d);
    }
  }
  return (H[key] = { cx, cz, r, n });
}

// The throat's girth at a height round a fixed axis, for a stock wound on it:
// the farthest point of the skin in each sector, the jaw's underside (in
// front of the throat) left out
function throatRing(H, y, n, cz) {
  const p = H.geometry.attributes.position;
  const r = new Float32Array(n);
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getY(i) - y) > 0.004) continue;
    const x = p.getX(i), z = p.getZ(i);
    if (Math.abs(x) > 0.085 || z < -0.08 || z > 0.094) continue;
    const k = Math.round(((Math.atan2(x, z - cz) / (Math.PI * 2)) * n + n)) % n;
    r[k] = Math.max(r[k], Math.hypot(x, z - cz));
  }
  for (let pass = 0; pass < 4; pass++) {
    const q = r.slice();
    for (let k = 0; k < n; k++) {
      const a = q[(k + n - 1) % n], b = q[k], d = q[(k + 1) % n];
      r[k] = b > 0 ? 0.25 * (a || b) + 0.5 * b + 0.25 * (d || b) : Math.max(a, d);
    }
  }
  return r;
}

// A gentleman's stock: a band of fine white linen wound close round the
// throat, high under the queue at the nape and dropping under the chin,
// where the jabot falls from it; a few soft folds run round it, and its
// edges roll over. (Without it a strip of bare, lit neck stood between the
// wig and the coat collar, the brightest thing on the figure from behind.)
// With `ribbon`, the solitaire over it instead: the black silk ribbon that
// ran from the bag's bow round the stock, at its top edge behind (beside
// the bag, the white of the stock showed as two bright flecks either side
// of it from the camera behind the player) and down over its middle in
// front, where it was tied.
function stockGeometry(H, ribbon = false) {
  return geo((ribbon ? 'solitaire-' : 'stock-') + H.key, () => {
    const n = 64, cz = 0.03;
    const ys = [];
    for (let y = 1.496; y <= 1.584; y += 0.008) ys.push(y);
    const rings = ys.map((y) => throatRing(H, y, n, cz));
    const radius = (y, a) => {
      const f = Math.min(ys.length - 1.001, Math.max(0, (y - ys[0]) / 0.008));
      const j = Math.floor(f), t = f - j;
      const k = ((a / (Math.PI * 2)) * n % n + n) % n, k0 = Math.floor(k) % n, k1 = (k0 + 1) % n, s = k - Math.floor(k);
      const at = (R) => R[k0] * (1 - s) + R[k1] * s;
      return at(rings[j]) * (1 - t) + at(rings[j + 1]) * t;
    };
    const lo = (a) => 1.502 - 0.006 * (0.5 + 0.5 * Math.cos(a));
    const hi = (a) => 1.574 - 0.034 * Math.pow(0.5 + 0.5 * Math.cos(a), 1.6);
    const fold = (a, v) => Math.sin(v * Math.PI * 4.2 + 0.7 * Math.sin(a * 2 + 0.4) + 0.3 * Math.sin(a * 5));
    if (ribbon) {
      const W = 0.024;
      return gridSurface((u, v) => {
        const a = u * Math.PI * 2;
        const back = 0.5 - 0.5 * Math.cos(a);
        // its top edge just under the stock's rolled top behind, falling to
        // the middle of the stock in front
        const top = hi(a) - 0.004 - (1 - back) * 0.016;
        const y = top - W * (1 - v) * (0.85 + 0.15 * back);
        const vs = (y - lo(a)) / (hi(a) - lo(a));
        const edge = Math.pow(Math.abs(vs - 0.5) * 2, 6);
        // lying on the stock's folds, the silk's own edges turned a little
        // in to it
        const r = radius(y, a) + 0.0032 + 0.0012 * fold(a, vs) + 0.0016 * edge + 0.0011 - 0.0006 * Math.pow(Math.abs(v - 0.5) * 2, 4);
        return new THREE.Vector3(Math.sin(a) * r, y, cz + Math.cos(a) * r);
      }, 128, 6, { uvFn: (u, v) => [u * 6, v] });
    }
    return gridSurface((u, v) => {
      const a = u * Math.PI * 2;
      const y = lo(a) + (hi(a) - lo(a)) * v;
      // close on the skin, easing out at the foot over the shoulders' rise
      // and at the rolled top edge
      const edge = Math.pow(Math.abs(v - 0.5) * 2, 6);
      const r = radius(y, a) + 0.0032 + 0.0012 * fold(a, v) + 0.0016 * edge;
      return new THREE.Vector3(Math.sin(a) * r, y, cz + Math.cos(a) * r);
    }, 128, 14, {
      uvFn: (u, v) => [u * 9, v],
      // the folds' hollows and the shade under the rolled edges
      shade: (u, v) => {
        const a = u * Math.PI * 2;
        const e = Math.min(v, 1 - v);
        return (0.74 + 0.26 * (0.5 + 0.5 * fold(a, v))) * (0.72 + 0.28 * smooth(0, 0.18, e));
      },
    });
  });
}

const PETTICOAT_EDGE = 0.07; // how far the robings and petticoat run under the robe

// The robings go on up the bodice from the waist: up each front edge beside
// the stomacher (their inner edge tucked under its galloon), along the
// neckline up over the shoulder and round to the nape, where the two meet,
// a strip of the trimming 2.4 cm wide stitched down across itself every few
// centimetres and puffed up between. Without them the bodice beside the
// stomacher was a bare sheet of silk.
// (finely gathered: puffs every three and a half centimetres, round and
// even, read as a padded tube, a caterpillar laid along the neckline)
const ROBING_W = 0.024, ROBING_P = 0.025;
// A robing's gathers: the strip drawn in at each stitch and puffed between,
// the silk creased in a few folds running from one stitch to the next
// (smooth puffs alone read as an inflated tube). u across the strip, puff 0
// at a stitch and 1 midway, k the puff's own number (its creases its own).
function robingGather(u, puff, k) {
  const ph = (Math.sin(k * 12.9898) * 43758.5453) % 1;
  const crease = Math.sin(Math.PI * 2 * (u * (2.2 + 0.6 * Math.abs(ph)) + ph));
  const prof = Math.pow(Math.sin(Math.PI * u), 0.6);
  return {
    lift: (0.001 + 0.0025 * puff) * prof + 0.0011 * crease * prof * (0.35 + 0.65 * puff),
    shade: (1 - 0.45 * Math.pow(1 - puff, 3)) * (0.6 + 0.4 * prof) * (0.86 + 0.14 * crease),
    narrow: 0.84 + 0.16 * puff,
  };
}
function bodiceRobing(seed, side) {
  const gp = (t, y) => gownPoint(side * t, y, seed);
  const stomT = (y) => (0.02 + 0.06 * smooth(0.98, 1.3, y)) / 0.15;
  // the inner edge in (theta, y)
  const ctl = [];
  for (const y of [0.99, 1.06, 1.13, 1.2, 1.26, 1.3]) ctl.push(new THREE.Vector3(stomT(y) - 0.02, y, 0));
  for (const t of [0.6, 0.68, 0.78, 0.9, 1.05, 1.25, 1.5, 1.8, 2.15, 2.5, 2.85, Math.PI]) ctl.push(new THREE.Vector3(t, neckline(t) - 0.004, 0));
  const path = new THREE.CatmullRomCurve3(ctl, false, 'centripetal');
  // resampled evenly by length on the figure
  const M = 1200, prm = path.getPoints(M), len = [0];
  let prev = gp(prm[0].x, prm[0].y);
  for (let k = 1; k <= M; k++) { const q = gp(prm[k].x, prm[k].y); len.push(len[k - 1] + q.distanceTo(prev)); prev = q; }
  const L = len[M];
  const at = (s) => {
    let lo = 0, hi = M;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (len[mid] < s) lo = mid; else hi = mid; }
    const f = (s - len[lo]) / Math.max(1e-9, len[hi] - len[lo]);
    return prm[lo].clone().lerp(prm[hi], f);
  };
  const h = 0.002, ty = new THREE.Vector3(), Pt = new THREE.Vector3(), Py = new THREE.Vector3();
  const nrmAt = (t, y, out) => {
    Pt.subVectors(gp(t + h, y), gp(t - h, y));
    Py.subVectors(gp(t, y + h), gp(t, y - h));
    out.crossVectors(Pt, Py).normalize();
    const c = gp(t, y);
    if (out.x * c.x + out.z * c.z < 0) out.negate();
    return out;
  };
  const N = new THREE.Vector3(), T = new THREE.Vector3(), B = new THREE.Vector3(), Nq = new THREE.Vector3();
  const NV = Math.round(L / 0.0028);
  // the puffs: 0 on the stitched lines across the strip, 1 midway between
  // (the stitches run a little aslant and bowed, as the strip was drawn up
  // by hand, so the gathers lie on the bias and not as a row of cushions)
  const sk = (u) => (u - 0.5) * 0.009 + 0.0035 * Math.sin(Math.PI * u);
  const puffAt = (u, v) => Math.pow(Math.abs(Math.sin((Math.PI * (v * L + sk(u))) / ROBING_P)), 0.6);
  const g = gridSurface((u, v) => {
    const s = v * L, p = at(s);
    const P = gp(p.x, p.y);
    T.subVectors(gp(...at(Math.min(L, s + 0.002)).toArray()), gp(...at(Math.max(0, s - 0.002)).toArray())).normalize();
    nrmAt(p.x, p.y, N);
    B.crossVectors(T, N).multiplyScalar(side).normalize();
    // (the scalloped, pinked outer edge)
    const puff = puffAt(u, v), gt = robingGather(u, puff, Math.floor((s + sk(u)) / ROBING_P));
    const W = ROBING_W * gt.narrow * (1 + 0.05 * smooth(0.7, 1, u) * Math.sin((2 * Math.PI * s) / 0.009));
    const d = u * W;
    // step across the cloth by d along B, solved in (theta, y)
    Pt.subVectors(gp(p.x + h, p.y), gp(p.x - h, p.y)).multiplyScalar(1 / (2 * h));
    Py.subVectors(gp(p.x, p.y + h), gp(p.x, p.y - h)).multiplyScalar(1 / (2 * h));
    const a11 = Pt.dot(Pt), a12 = Pt.dot(Py), a22 = Py.dot(Py);
    const b1 = Pt.dot(B) * d, b2 = Py.dot(B) * d, det = a11 * a22 - a12 * a12;
    const dt = (a22 * b1 - a12 * b2) / det, dy = (a11 * b2 - a12 * b1) / det;
    const tq = p.x + dt, yq = p.y + dy;
    const q = gp(tq, yq);
    nrmAt(tq, yq, Nq);
    return q.addScaledVector(Nq, 0.0013 + gt.lift);
  }, 14, NV, {
    uvFn: (u, v) => [u * 0.5, (v * L) / 0.06],
    // dark along the stitched lines, in the creases and in the edges' shadow
    shade: (u, v) => robingGather(u, puffAt(u, v), Math.floor((v * L + sk(u)) / ROBING_P)).shade,
  });
  // wound to face out from the bodice
  const p0 = new THREE.Vector3().fromBufferAttribute(g.attributes.position, 4);
  const n0 = new THREE.Vector3().fromBufferAttribute(g.attributes.normal, 4);
  if (n0.x * p0.x + n0.z * p0.z < 0) {
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) { const tmp = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = tmp; }
    g.computeVertexNormals();
  }
  return g;
}

function gownGeometry(seed) {
  const drape = gownDrape(seed);
  return geo('gown-' + seed + (drape ? '-d' + drape.key : ''), () => {
    // the robe: open down the front of the skirt
    const robeT = (u, v) => { const w = robeOpening(v * 1.34); return w + u * (Math.PI * 2 - 2 * w); };
    // Where the skirt has been draped, the bodice is drawn from a little
    // below the waist (under the skirt's pleated top) to the neckline, and
    // the skirt as it hung: its grain metres of cloth, as is the bodice's.
    const Y0 = 0.985;
    const fab = drape ? mergeGeometries([gridSurface((u, v) => {
      const t = u * Math.PI * 2;
      return gownPoint(t, Y0 + v * (neckline(t) - Y0), seed);
    }, 320, 34, {
      uvFn: (u, v, p) => [(u - 0.5) * Math.PI * 2 * 0.36, -(p.y - 1.0) / 0.4],
      // dark down the valleys of the sack's pleats, deepest where they open
      shade: (u, v, p) => {
        const tb = Math.atan2(Math.sin(u * Math.PI * 2), -Math.cos(u * Math.PI * 2));
        const f = sackFold(tb) * (1 - smooth(neckline(u * Math.PI * 2) - 0.055, neckline(u * Math.PI * 2) - 0.01, p.y)) * (0.5 + 0.5 * smooth(1.36, 1.15, p.y));
        return 1 - 0.55 * f * f;
      },
    }), gownSkirt(seed)]) : gridSurface((u, v) => {
      const t = robeT(u, v);
      const y = v * neckline(t);
      const p = gownPoint(t, y, seed);
      if (v < 0.015) p.y += 0.012 * (folds(t, 0, seed, 9) + 1);
      return p;
    }, 112, 64, {
      uvScale: [6, 4],
      // dark in the valleys of the folds and the sack pleats, and towards
      // the floor; the inside of the robe's front edges in shade
      shade: (u, v, p) => {
        const t = robeT(u, v), y = p.y;
        const skirt = 1 - smooth(0.85, 1.02, y);
        const f = folds(t, y, seed, 9);
        const tb = Math.atan2(Math.sin(t), -Math.cos(t));
        const pleat = Math.sin(tb * 15) * gauss(tb / 0.3, 0) * (1 - smooth(1.36, 1.43, y));
        const edge = Math.min(u, 1 - u) * (Math.PI * 2);
        return (1 - skirt * 0.26 * (0.5 - 0.5 * f)) * (1 - 0.25 * Math.max(0, -pleat))
          * (0.68 + 0.32 * smooth(0.0, 0.3, y)) * (1 - 0.18 * (1 - smooth(0.0, 0.06, edge)) * skirt);
      },
    });
    const skin = gridSurface((u, v) => {
      const t = u * Math.PI * 2;
      const y0 = neckline(t);
      return gownPoint(t, y0 + v * (GOWN_TOP - y0), seed);
    }, 160, 36, {
      uvScale: [1, 1],
      // baked occlusion: under the tucker's edge, in the cleft of the bust,
      // the hollow of the throat and below the collarbones, under the jaw,
      // and the neck turning away from the candles at its sides
      shade: (u, v, p) => {
        const t = u * Math.PI * 2, fr = Math.max(0, Math.cos(t));
        const y = p.y, ax = Math.abs(p.x), y0 = neckline(t);
        let a = 1 - 0.5 * Math.pow(1 - smooth(0.012, 0.06, y - y0), 2);
        a *= 1 - 0.55 * fr * gauss(p.x / 0.011, (y - 1.36) / 0.03) * (1 - smooth(1.38, 1.41, y));
        a *= 1 - 0.35 * fr * gauss(p.x / 0.016, (y - 1.458) / 0.014);
        a *= 1 - 0.2 * fr * gauss((y - 1.401 - 0.1 * (ax - 0.03)) / 0.012, (ax - 0.08) / 0.045);
        a *= 1 - 0.38 * fr * smooth(1.53, 1.6, y) * (1 - 0.6 * smooth(0.02, 0.05, ax));
        a *= 1 - 0.2 * (1 - fr) * smooth(1.44, 1.56, y);
        return a;
      },
    });
    // the gold lace round the neckline: a flat galloon lying on the bodice
    // along its edge, the robings' inner edges tucked under it (a round
    // cord standing off the bodice read in close-up as a bent metal rail
    // over each shoulder)
    const trim = (() => {
      const h = 0.002, Pt = new THREE.Vector3(), Py = new THREE.Vector3();
      const pts = [], nrm = [];
      for (let i = 0; i <= 360; i++) {
        const t = (i / 360) * Math.PI * 2;
        const y = neckline(t) - 0.0024;
        const c = gownPoint(t, y, seed);
        Pt.subVectors(gownPoint(t + h, y, seed), gownPoint(t - h, y, seed));
        Py.subVectors(gownPoint(t, y + h, seed), gownPoint(t, y - h, seed));
        const n = new THREE.Vector3().crossVectors(Pt, Py).normalize();
        if (n.x * c.x + n.z * c.z < 0) n.negate();
        pts.push(c.addScaledVector(n, 0.0017));
        nrm.push(n);
      }
      return galloonBand(pts, nrm, 0.0078);
    })();
    // the robings: a ruched band of the trimming down each edge of the
    // opening, gathered into puffs every few centimetres
    const robings = [];
    if (drape) {
      // on the draped skirt, down each edge of the opening from the waist
      // to the hem: wrapped over the edge and down to the petticoat, then
      // puffed out across the robe
      const sk = gownSkirt(seed);
      const { NR } = sk.userData.grid;
      for (const side of [0, 1]) {
        const gather = (u, v) => {
          const q = skirtAt(sk, side, -0.5 + u * 2.7, v * (NR - 1));
          return robingGather(u, Math.pow(Math.abs(Math.sin(q.y * 62)), 0.6), Math.floor((q.y * 62) / Math.PI));
        };
        robings.push(gridSurface((u, v) => {
          const r = v * (NR - 1);
          const p = skirtAt(sk, side, -0.5 + u * 2.7, r, 0.0015 + 1.6 * gather(u, v).lift);
          if (u === 0) {
            const k = 1 - 0.013 / Math.hypot(p.x, p.z);
            p.x *= k; p.z *= k;
          }
          return p;
        }, 14, 220, { uvScale: [0.5, 8], shade: (u, v) => gather(u, v).shade }));
      }
    }
    for (const side of drape ? [] : [1, -1]) {
      robings.push(gridSurface((u, v) => {
        const y = 0.02 + v * 0.98;
        const w = robeOpening(y);
        const t = side * (w - 0.012 + u * PETTICOAT_EDGE);
        const p = gownPoint(t, y, seed);
        const r = Math.hypot(p.x, p.z);
        const gt = robingGather(u, Math.pow(Math.abs(Math.sin(y * 62)), 0.6), Math.floor((y * 62) / Math.PI));
        const k = 1 + (0.004 + 1.6 * gt.lift) / r;
        return new THREE.Vector3(p.x * k, p.y, p.z * k);
      }, 14, 160, { uvScale: [0.5, 8], shade: (u, v) => {
        const y = 0.02 + v * 0.98;
        return robingGather(u, Math.pow(Math.abs(Math.sin(y * 62)), 0.6), Math.floor((y * 62) / Math.PI)).shade;
      } }));
    }
    // the petticoat seen through the opening, with three gathered flounces:
    // each is sewn on flat along its top, springs out over the first
    // centimetre or two and then hangs straight in fine, deep gathers, set
    // unevenly by hand, to a hem that dips under each crest; under the hem a
    // dark gap where the petticoat steps back (a flounce that swelled out to
    // its hem read as a stack of cushions)
    const FLOUNCES = [[0.035, 0.13], [0.29, 0.12], [0.53, 0.11]];
    const flounce = (t, y, fy, h) => {
      const q = (y - fy) / h; // 0 at the flounce's hem, 1 where it is sewn on
      const ph = t * 126 + fy * 31 + 0.9 * Math.sin(t * 23 + fy * 7) + 0.5 * Math.sin(t * 53 + fy * 3);
      // round crests, narrow valleys
      const prof = Math.pow(0.5 + 0.5 * Math.sin(ph), 0.6);
      return { q, prof, qh: q + 0.05 * prof };
    };
    const petT = (u, y) => { const w = robeOpening(y) + PETTICOAT_EDGE * 0.85; return -w + u * 2 * w; };
    const pet = gridSurface((u, v) => {
      const y = v * 1.0;
      const open = robeOpening(y);
      const t = petT(u, y);
      const p = gownPoint(t, y, seed, true);
      const r = Math.hypot(p.x, p.z);
      // the flounces run under the edges of the robe
      const under = 1 - smooth(open - 0.1, open - 0.015, Math.abs(t));
      let off = -0.006 * r;
      for (const [fy, h] of FLOUNCES) {
        const { q, prof, qh } = flounce(t, y, fy, h);
        if (qh < -0.04 || q > 1) continue;
        const hang = qh >= 0 ? smooth(1.0, 0.8, q) : Math.max(0, 1 + qh / 0.035);
        // the gathers open out toward the hem
        const open2 = 0.3 + 0.7 * (1 - Math.max(0, q));
        off += (0.024 + 0.008 * (1 - Math.max(0, q)) + 0.016 * (prof - 0.5) * open2) * hang * under;
      }
      const k = 1 + off / r;
      return new THREE.Vector3(p.x * k, y + (v < 0.02 ? 0.012 : 0), p.z * k);
    }, 112, 150, {
      uvFn: (u, v, p) => [p.x * 2.6, p.y * 2.6],
      // the shadow under each flounce's hem, in the valleys of its gathers,
      // under the edges of the robe and along the floor
      shade: (u, v, p) => {
        const y = v, open = robeOpening(y);
        const t = petT(u, y);
        let a = (0.6 + 0.4 * smooth(0.0, 0.2, y)) * (1 - 0.45 * smooth(open - 0.1, open, Math.abs(t)));
        for (const [fy, h] of FLOUNCES) {
          const { q, prof, qh } = flounce(t, y, fy, h);
          if (qh < 0 && qh > -0.6) a *= 1 - 0.62 * Math.pow(1 + qh / 0.6, 2);
          if (qh >= 0 && q <= 1) {
            const deep = 1 - Math.max(0, q);
            // (and a fine line of shadow under the gathered heading)
            a *= (1 - (0.12 + 0.3 * deep) * (1 - prof)) * (1 - 0.22 * smooth(0.86, 0.97, q) * smooth(1.0, 0.985, q));
          }
        }
        return a;
      },
    });
    // a lace tucker standing above the neckline, gathered as it was sewn in;
    // its scalloped edge (the lace's hem, v = 0) uppermost
    // along the front only: it dies away into the corners, where the
    // neckline turns up toward the shoulders, rather than standing up
    // there as a wall of lace
    const tucker = gridSurface((u, v) => {
      const t = (u - 0.5) * 1.44;
      const y0 = neckline(t) - 0.004;
      const p = gownPoint(t, y0, seed);
      const r = Math.hypot(p.x, p.z);
      const fade = 1 - smooth(0.42, 0.64, Math.abs(Math.sin(t)));
      const gather = 0.003 * Math.sin(t * 64) * (0.3 + 0.7 * v) * fade;
      const k = 1 + (0.007 + 0.009 * v * fade + gather) / r;
      return new THREE.Vector3(p.x * k, y0 + v * 0.03 * fade, p.z * k);
    }, 128, 3, { uvFn: (u, v) => [u * 2.45, (1 - v) * 0.15] });
    const bodiceRobings = mergeGeometries([bodiceRobing(seed, 1), bodiceRobing(seed, -1)]);
    return { fab, skin, trim, robings: mergeGeometries(robings), bodiceRobings, pet, tucker };
  });
}

// Sloping shoulders, as the fashion was: the coat is widest across the
// shoulder points and falls in a straight line to the collar.
const COAT = [
  [0.5, 0.33, 0.29], [0.7, 0.27, 0.22], [0.95, 0.19, 0.145], [1.02, 0.182, 0.138], [1.2, 0.196, 0.148],
  [1.3, 0.206, 0.145], [1.37, 0.208, 0.135], [1.435, 0.192, 0.118], [1.48, 0.138, 0.092], [1.508, 0.093, 0.073], [1.54, 0.062, 0.062],
];

// The back of a justaucorps: a centre-back seam down to a vent that opens
// toward the hem, curved side-back seams running from the armholes into two
// fans of knife pleats, pressed flat and buttoned at the hip, that spring
// out below it. Occlusion in the pleats, seams and vent is baked into the
// vertex colours.
const COAT_NU = 216, COAT_NV = 72;
const COAT_VENT = 0.84; // the top of the vent
const COAT_PLEAT = 0.6; // radians from the centre back to the first fold of each fan
const coatVentRow = Math.floor(((COAT_VENT - 0.5) / 1.03) * COAT_NV);

// signed angle from the centre back
const fromBack = (theta) => {
  let d = theta - Math.PI;
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

function coatPleats(ad, y) {
  // 0 at the waist where they are stitched down, full depth at the hem
  const below = smooth(0.99, 0.6, y);
  const width = 0.3 + 0.22 * below;
  const k = (ad - COAT_PLEAT) / width;
  if (k <= -0.15 || k >= 1.1 || below <= 0) return { r: 0, ao: 1, fold: 0 };
  const n = 3;
  const ph = Math.min(Math.max(k, 0), 0.9999) * n;
  const f = ph - Math.floor(ph);
  // each pleat stands proud at its fold edge (nearest the back) and recedes
  // under the next: a sawtooth with a short, steep return
  const tooth = f < 0.82 ? 1 - f / 0.82 : (f - 0.82) / 0.18;
  const env = Math.sin(Math.PI * Math.min(1, Math.max(0, (k + 0.15) / 1.25)));
  const depth = 0.032 * below * (0.6 + 0.4 * env);
  // fullness: the pleated panel stands away from the legs
  const full = 0.03 * below * env;
  // dark where a fold tucks under its neighbour
  const tuck = f > 0.7 ? smooth(0.7, 0.97, f) : 0;
  return { r: depth * (tooth - 0.5) + full, ao: 1 - 0.7 * tuck * below * (k > 0 && k < 1 ? 1 : 0), fold: tooth };
}

const COAT_ARMHOLE = 0.032; // how much narrower under the arms
// the spine's pivot at the waist, and the height by which the chest carries all
const SPINE = [1.0, 1.3];
// the ball of the foot, ahead of the ankle, where the toes bend
export const TOE_Z = 0.12;
// the inner end of the collar bone, at the top of the breastbone (|x|, y, z)
const CLAV = [0.025, 1.425, 0.045];
// how much of the clothes over the shoulder go with the collar bone: from
// the side of the neck out over the point and down round the armhole
export function clavWeight(x, y) {
  return smooth(0.065, 0.15, Math.abs(x)) * smooth(1.2, 1.33, y);
}
// `armed`: the coat of a figure with sleeves. Its body is cut narrower under
// the arms, as a coat is, so that the sleeves hang outside it from the
// shoulder points and the breadth of the shoulders is the sleeve heads'; an
// armless sitter's coat keeps its full width.
export function coatPoint(theta, y, armed = false) {
  const { a, b } = profileAt(COAT, y);
  const sq = smooth(1.12, 1.3, y) * (1 - smooth(1.33, 1.45, y));
  const e = 2 / (2 + sq * 1.4);
  const s = Math.sin(theta), c = Math.cos(theta);
  let x = Math.sign(s) * Math.pow(Math.abs(s), e) * a;
  if (armed) {
    x -= Math.sign(s) * COAT_ARMHOLE * smooth(1.0, 1.2, y) * (1 - smooth(1.36, 1.47, y)) * Math.abs(s) ** 3;
    // the armhole cut high and deep at the shoulder point, so that the
    // slope of the shoulder runs straight on into the sleeve head set in
    // it (cut square, the coat stood as a wall three centimetres above the
    // sleeve, and the sleeve hung against its side like a tube)
    x -= Math.sign(s) * 0.02 * smooth(1.36, 1.42, y) * (1 - smooth(1.45, 1.5, y)) * Math.abs(s) ** 4;
  }
  return [x, Math.sign(c) * Math.pow(Math.abs(c), e) * b, s, c];
}

// where the side-back seam runs at height y (radians from the back)
const sideSeam = (y) => COAT_PLEAT - 0.02 + 0.42 * smooth(0.98, 1.38, y) * smooth(0.98, 1.38, y);

// The coat's relief at (signed angle from the back, height): folds, pleats,
// seams and the vent's turned edges, with the occlusion they cast.
// how far inside the waistcoat between the coat's fronts (0 to 1), by the
// angle from the centre front; the fronts close at the waist
const COAT_OPEN = 0.055 * Math.PI * 2;
const VEST_SET = 0.003;
const vestInside = (fd, y) => smooth(COAT_OPEN - 0.012, COAT_OPEN - 0.05, fd) * smooth(0.9, 0.95, y);
function coatDisp(d, y) {
  const ad = Math.abs(d);
  const theta = Math.PI + d;
  const skirt = 1 - smooth(0.8, 1.0, y);
  // loose folds on the fronts and sides, the pleats behind
  const inPleat = smooth(COAT_PLEAT - 0.25, COAT_PLEAT - 0.05, ad) * (1 - smooth(COAT_PLEAT + 0.3, COAT_PLEAT + 0.5, ad));
  const fo = folds(theta, y, 3, 8);
  let dr = skirt * 0.018 * fo * (1 - inPleat);
  const pl = coatPleats(ad, y);
  dr += pl.r;
  // seams pull a shallow crease into the cloth: the centre back's runs
  // down a column of the mesh; the side-back seams, which cross its
  // columns on the slant, are drawn only in the shading (coatSeams), as a
  // crease of a cell's width laid over the grid was cut into a staircase
  // of dark notches, a quilted line from each armhole to the waist
  const seamW = 0.0045;
  const back = y > COAT_VENT - 0.01 ? Math.exp(-(((d * 0.15) / seamW) ** 2)) : 0;
  const side = globalThis.__meshSideSeam && y > 0.97 && y < 1.4 ? Math.exp(-((((ad - sideSeam(y)) * 0.18) / seamW) ** 2)) : 0;
  dr -= 0.0018 * (back + side);
  // the vent's edges turn in a little
  const ventEdge = y < COAT_VENT ? smooth(0.09, 0.0, ad) : 0;
  dr -= 0.006 * ventEdge;
  // the waist pulled in where the pleats are stitched and buttoned
  dr -= 0.004 * Math.exp(-(((y - 0.985) / 0.02) ** 2)) * smooth(0.3, 0.7, ad) * (1 - smooth(1.3, 1.6, ad));
  // drag folds across the back, from under each arm down toward the
  // waist's centre, where the cloth is pulled as the arms come forward
  const q = ad * 0.17 * 0.8 - (y - 1.2) * 0.6;
  const dragEnv = smooth(1.0, 1.13, y) * (1 - smooth(1.3, 1.4, y)) * smooth(0.12, 0.45, ad) * (1 - smooth(1.15, 1.45, ad));
  const drag = Math.sin((q / 0.052) * Math.PI * 2 + 0.6) * (0.65 + 0.35 * Math.sin((q / 0.11) * Math.PI * 2 + y * 9));
  dr += 0.0026 * drag * dragEnv;
  // and on the fronts, from under each arm down toward the waist, softer,
  // fading out before the fronts' turned edges
  const fd = Math.PI - ad;
  const qf = fd * 0.17 * 0.8 - (y - 1.22) * 0.55;
  const frontEnv = smooth(0.98, 1.1, y) * (1 - smooth(1.3, 1.38, y)) * smooth(0.18, 0.4, fd) * (1 - smooth(1.05, 1.35, fd));
  const fdrag = Math.sin((qf / 0.06) * Math.PI * 2 + 1.7) * (0.6 + 0.4 * Math.sin((qf / 0.13) * Math.PI * 2 + y * 7));
  const onFront = 1 - vestInside(fd, y);
  dr += 0.0022 * fdrag * frontEnv * onFront;
  // the chest's cloth lying in a soft vertical ripple from the shoulder
  const rip = Math.sin(fd * 9.0 + 0.8) * smooth(1.05, 1.25, y) * (1 - smooth(1.33, 1.4, y)) * smooth(0.2, 0.35, fd) * (1 - smooth(1.2, 1.4, fd));
  dr += 0.0016 * rip * onFront;
  // the waistcoat between the fronts, set back behind their edges by the
  // thickness of the coat's cloth (coatSeams shades it)
  dr -= VEST_SET * vestInside(fd, y);
  let ao = pl.ao * (1 - 0.35 * back) * (1 - 0.35 * side) * (1 - 0.45 * ventEdge);
  ao *= 1 - 0.12 * Math.max(0, -fdrag) * frontEnv;
  // in the fold valleys, under the arms, at the hem and under the collar
  ao *= 1 - 0.18 * skirt * Math.max(0, -fo) * (1 - inPleat);
  ao *= 1 - 0.3 * Math.exp(-(((y - 1.24) / 0.09) ** 2)) * Math.exp(-(((ad - Math.PI / 2) / 0.35) ** 2));
  ao *= 1 - 0.16 * Math.max(0, -drag) * dragEnv;
  ao *= 0.86 + 0.14 * smooth(0.5, 0.6, y);
  ao *= 1 - 0.25 * smooth(1.47, 1.53, y);
  return { dr, ao };
}

function coatGeometry(armed = false) {
  return geo(armed ? 'coatArmed' : 'coat', () => {
    const cell = (Math.PI * 2) / COAT_NU;
    const rowY = (v) => 0.5 + v * 1.03;
    // vent half-width (radians) for rows at and below the top of the vent
    const vent = (y) => 0.004 + 0.034 * smooth(COAT_VENT, 0.52, y);
    const warp = (d, v) => {
      if (Math.round(v * COAT_NV) > coatVentRow) return d;
      const x = Math.abs(d);
      if (x === 0 || x >= 2 * cell) return d;
      const w = vent(rowY(v));
      return Math.sign(d) * (w + ((x - cell) * (2 * cell - w)) / cell);
    };
    const info = (u, v) => {
      const y = rowY(v);
      const d = warp(fromBack(u * Math.PI * 2), v);
      const [x, z, s, c] = coatPoint(Math.PI + d, y, armed);
      const { dr, ao } = coatDisp(d, y);
      return { p: new THREE.Vector3(x + s * dr, y, z + c * dr), ao };
    };
    // the coat hangs open below the waist, and the vent behind
    const skip = (u, v) => {
      const tw = u > 0.5 ? u - 1 : u;
      if (v < 0.42 && Math.abs(tw) < 0.055 + (0.42 - v) * 0.12) return true;
      const j = Math.floor(v * COAT_NV);
      return j < coatVentRow && Math.abs(u - 0.5) < 1 / COAT_NU;
    };
    return gridSurface((u, v) => info(u, v).p, COAT_NU, COAT_NV, {
      uvScale: [4, 3],
      skip,
      shade: (u, v) => info(u, v).ao,
    });
  });
}

// The waistcoat's embroidery, worked in the coordinates of the body (p:
// metres across from the centre front, and up), for the waistcoat seen
// between the coat's fronts and for its skirts below the waist: down each
// front a gilt-thread vine winding over a band a few centimetres wide,
// a leaf at each turn and a small flower of coloured silk at each crest,
// its centre a knot of gold; the buttonholes worked in gold beside the
// buttons; and, given a hem (y > 0), a cord of gold along it. Coverage of
// the gold and of the silk, the silk's colour and the stitches' relief
// (metres): every mark is antialiased by its own footprint on the screen,
// so that seen from across a room the band only glints.
const VEST_WORK = `
float vwLine( float d, float w, float aa ) { return smoothstep( w + aa, w - aa, d ) * min( 1.0, 2.0 * w / aa ); }
float vwFill( float d, float aa ) { return clamp( 0.5 - d / aa, 0.0, 1.0 ); }
// a leaf at c, its tip toward dir
float vwLeaf( vec2 p, vec2 c, vec2 dir, vec2 size, float aa ) {
  vec2 q = p - c;
  vec2 r = vec2( dot( q, dir ), dot( q, vec2( - dir.y, dir.x ) ) );
  // (fuller toward the stalk, pointed at the tip)
  r.y /= 1.0 - 0.35 * clamp( r.x / size.x, 0.0, 1.0 );
  return vwFill( ( length( r / size ) - 1.0 ) * size.y, aa );
}
void vestWork( vec2 p, float hem, out float gold, out float silk, out vec3 silkCol, out float h ) {
  float ax = abs( p.x ), y = p.y;
  // the pixel's footprint on the cloth, from the cloth's own coordinates
  // (smooth everywhere, unlike the pattern's cells)
  float aa = 0.7 * length( fwidth( p ) ) + 1e-6;
  vec2 a = vec2( ax, y );
  gold = 0.0; silk = 0.0; silkCol = vec3( 0.0 ); h = 0.0;
  // the vine, winding 4 cm out, a turn each 7.5 cm
  const float P = 0.075, X0 = 0.04, A = 0.0085;
  float ph = y / P * 6.2831853;
  float sx = X0 + A * sin( ph );
  float slope = A * cos( ph ) * 6.2831853 / P;
  gold = max( gold, vwLine( abs( ax - sx ) / sqrt( 1.0 + slope * slope ), 0.0011, aa ) );
  // a leaf at each quarter turn, on alternate sides of the stem, and a
  // smaller pair at each crest and trough
  float k = floor( y / ( P * 0.5 ) );
  float sd = mod( k, 2.0 ) * 2.0 - 1.0;
  float yl = ( k + 0.5 ) * P * 0.5;
  vec2 cl = vec2( X0 + A * sin( yl / P * 6.2831853 ), yl );
  gold = max( gold, vwLeaf( a, cl + vec2( sd * 0.0012, 0.0 ), normalize( vec2( sd, 0.8 ) ), vec2( 0.0072, 0.003 ), aa ) );
  // the flowers at each crest and trough, alternately rose, blue and white
  float j = floor( y / ( P * 0.5 ) - 0.5 );
  float yf = ( j + 1.0 ) * P * 0.5 - P * 0.25;
  float crest = cos( 3.1415927 * ( j + 1.0 ) ) ;
  vec2 c = vec2( X0 - A * crest, yf );
  vec2 f = a - c;
  float rho = length( f ), phi = atan( f.y, f.x );
  float petal = 0.0088 * ( 0.62 + 0.38 * abs( cos( 2.5 * phi + j ) ) );
  float fl = vwFill( rho - petal, aa );
  float m3 = mod( j, 3.0 );
  silkCol = m3 < 0.5 ? vec3( 0.86, 0.3, 0.38 ) : m3 < 1.5 ? vec3( 0.36, 0.5, 0.86 ) : vec3( 0.9, 0.84, 0.7 );
  // (each petal shaded from its tip into the heart, in long-and-short stitch)
  silkCol *= 0.62 + 0.38 * smoothstep( 0.0, petal, rho );
  silk = max( silk, fl );
  // two leaves beside each flower, out from the stem
  vec2 o = vec2( - crest, 0.0 );
  float lf = max( vwLeaf( a, c + vec2( 0.0, 0.0095 ), normalize( vec2( 0.55 * o.x, 1.0 ) ), vec2( 0.0056, 0.0022 ), aa ),
                  vwLeaf( a, c - vec2( 0.0, 0.0095 ), normalize( vec2( 0.55 * o.x, -1.0 ) ), vec2( 0.0056, 0.0022 ), aa ) );
  gold = max( gold * ( 1.0 - fl ), max( lf * ( 1.0 - fl ), vwFill( rho - 0.0024, aa ) ) );
  // spangles strewn along the vine, a gold disc each, between the leaves
  float m = floor( y / ( P * 0.25 ) );
  float ys = ( m + 0.5 ) * P * 0.25 + 0.004;
  float sxs = X0 + A * sin( ys / P * 6.2831853 );
  float ss = mod( m, 2.0 ) * 2.0 - 1.0;
  gold = max( gold, vwFill( length( a - vec2( sxs - ss * 0.0105, ys ) ) - 0.0013, aa ) );
  // a border down the edge of the front: a gold cord and a row of dots
  gold = max( gold, vwLine( abs( ax - 0.061 ), 0.0009, aa ) );
  float yd = ( floor( y / 0.009 ) + 0.5 ) * 0.009;
  gold = max( gold, vwFill( length( a - vec2( 0.0565, yd ) ) - 0.0009, aa ) );
  // the buttonholes, worked beside each button on the other front
  float yb = 1.38 - 0.07 * floor( ( 1.38 + 0.035 - y ) / 0.07 );
  vec2 bq = vec2( p.x - clamp( p.x, -0.031, -0.008 ), y - yb );
  float bh = length( bq ), bv = step( 0.79, yb ) * step( yb, 1.385 );
  gold = max( gold, vwLine( abs( bh - 0.0017 ), 0.001, aa ) * bv );
  float slit = vwLine( bh, 0.0006, aa ) * bv;
  // a cord of gold along the hem
  if ( hem > 0.0 ) gold = max( gold, vwLine( abs( y - hem - 0.006 ), 0.0013, aa ) );
  // the stitches stand off the silk: raised satin stitch, the gold higher
  h = 0.00045 * gold + 0.00035 * silk - 0.0004 * slit;
  silk *= 1.0 - gold;
  silkCol = mix( silkCol, vec3( 0.015 ), slit );
  silk = max( silk, slit );
  gold *= 1.0 - slit;
}
`;

// The coat's seams, too fine for its mesh, drawn into its normals from its
// UVs (4 to the turn from the front, 3 over its height from 0.5 m): the
// centre-back seam above the vent and the curved side-back seams, each a
// narrow pressed groove between the two ridges of the seam allowances,
// shadowed in the groove. Widened as it shrinks below a pixel, so it does
// not shimmer.
function coatSeams(mat, vest = null) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    sh.uniforms.uVest = { value: vest ? vest.clone() : new THREE.Color(0) };
    sh.uniforms.uWrinkleScreen = { value: globalThis.__wrinkleScreen ? 1 : 0 };
    sh.vertexShader = 'varying vec2 vCoatUv;\nvarying vec3 vCoatP;\nvarying vec3 vCoatN;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vCoatUv = uv;\n  vCoatP = position;\n  vCoatN = normal;');
    sh.fragmentShader = `varying vec2 vCoatUv;
      varying vec3 vCoatP;
      varying vec3 vCoatN;
      uniform vec3 uVest;
      uniform float uWrinkleScreen;
      float gVestIn = 0.0, gVestSilk = 0.0, gDust = 0.0;
      ${VEST_WORK}
      // slope of the seam's relief across it (s, metres from its line)
      float seamSlope(float s, float fw, out float groove) {
        float w1 = max(0.0012, fw * 1.5), w2 = max(0.0025, fw * 1.5);
        float k1 = 0.0012 / w1, k2 = 0.0025 / w2, as = abs(s), o = 0.0042;
        float e1 = exp(-s * s / (w1 * w1)), e2 = exp(-(as - o) * (as - o) / (w2 * w2));
        groove = e1 * k1;
        return k1 * 0.0006 * 2.0 * s / (w1 * w1) * e1 - k2 * 0.00035 * 2.0 * (as - o) / (w2 * w2) * e2 * sign(s);
      }
      float sideSeamAt(float y) { float t = smoothstep(0.98, 1.38, y); return ${(COAT_PLEAT - 0.02).toFixed(3)} + 0.42 * t * t; }
      float cwHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float cwNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(cwHash(i), cwHash(i + vec2(1.0, 0.0)), f.x), mix(cwHash(i + vec2(0.0, 1.0)), cwHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      // wrinkles finer than the coat's mesh, as a height in metres over the
      // cloth (x: metres round from the centre back, y: height): the cloth
      // bunched in the small of the back above the waist seam, fine tension
      // lines across the shoulder blades toward the arms, and the skirts'
      // soft drape lines; each broken up so no two run the same
      float coatWrinkles(float x, float y, out float cav) {
        float ax = abs(x), h = 0.0;
        // bunching above the waist: short, wavy, uneven ridges
        float yb = y + 0.006 * sin(ax * 55.0 + y * 30.0) + 0.014 * (cwNoise(vec2(ax * 16.0, y * 12.0)) - 0.5) + 0.002 * sin(ax * 160.0);
        float eb = smoothstep(0.99, 1.005, y) * (1.0 - smoothstep(1.015, 1.11, y)) * (1.0 - smoothstep(0.08, 0.17, ax));
        float bb = 0.25 + 0.75 * smoothstep(0.3, 0.75, cwNoise(vec2(ax * 22.0, y * 26.0)));
        h += 0.0017 * sin(yb * 6.2831853 / 0.026) * eb * bb;
        // tension lines from the blades out under the arms
        float q = ax * 0.8 - (y - 1.22) * 0.75;
        float et = smoothstep(1.12, 1.18, y) * (1.0 - smoothstep(1.32, 1.38, y)) * smoothstep(0.03, 0.06, ax) * (1.0 - smoothstep(0.13, 0.17, ax));
        float bt = smoothstep(0.35, 0.8, cwNoise(vec2(q * 40.0, ax * 15.0 + 3.0)));
        h += 0.001 * sin(q * 6.2831853 / 0.03 + 2.0 * cwNoise(vec2(ax * 12.0, y * 10.0))) * et * bt;
        // the slack of the back, taken in at the waist: a few long soft
        // folds either side of the centre seam, drawn in toward the waist
        // from the shoulder blades (broad enough to read from across a room)
        float ev = smoothstep(1.0, 1.07, y) * (1.0 - smoothstep(1.22, 1.33, y));
        float tv = (y - 1.03) / 0.3;
        float xv = ax - 0.003 * sin(y * 23.0 + ax * 40.0);
        float fv = exp(-pow((xv - 0.05 - 0.035 * tv) / 0.011, 2.0)) * (0.7 + 0.3 * cwNoise(vec2(ax * 9.0, y * 7.0)))
          + exp(-pow((xv - 0.1 - 0.045 * tv) / 0.014, 2.0)) * (0.5 + 0.5 * cwNoise(vec2(ax * 7.0 + 4.0, y * 6.0)));
        h += 0.0034 * fv * ev;
        // the skirts' drape
        float es = 1.0 - smoothstep(0.86, 0.95, y);
        float xs = ax + 0.01 * sin(y * 9.0 + ax * 20.0);
        float bs = 0.4 + 0.6 * cwNoise(vec2(ax * 18.0, y * 3.0 + 7.0));
        h += 0.0012 * sin(xs * 6.2831853 / 0.052 + cwNoise(vec2(ax * 9.0, y * 2.0)) * 3.0) * es * bs;
        cav = max(0.0, -h) / 0.0012;
        return h;
      }
      ` + sh.fragmentShader.replace('#include <clearcoat_normal_fragment_begin>', `
      {
        float th = vCoatUv.x * 1.5707963;
        float yy = 0.5 + vCoatUv.y / 3.0 * 1.03;
        float d = th - 3.1415927;
        d -= 6.2831853 * floor((d + 3.1415927) / 6.2831853);
        const float R = 0.17;
        float g1, g2;
        // centre back, from the collar to the top of the vent
        float s1 = d * (0.2 - 0.07 * smoothstep(1.42, 1.5, yy));
        float on1 = step(${(COAT_VENT - 0.01).toFixed(3)}, yy) * (1.0 - smoothstep(1.46, 1.5, yy));
        float k1 = seamSlope(s1, fwidth(s1), g1) * on1;
        // the side-back seams, armhole to hip
        float ss = sideSeamAt(yy);
        float s2 = (abs(d) - ss) * R;
        float on2 = step(0.97, yy) * (1.0 - smoothstep(1.36, 1.4, yy));
        float dss = (sideSeamAt(yy + 0.01) - sideSeamAt(yy - 0.01)) / 0.02 * R;
        vec2 gr2 = normalize(vec2(sign(d), -dss));
        float k2 = seamSlope(s2, fwidth(s2), g2) * on2;
        vec2 tilt = vec2(k1, 0.0) + gr2 * k2;
        normal = normalize(normal - tbn * vec3(tilt, 0.0));
        diffuseColor.rgb *= 1.0 - 0.45 * max(g1 * on1, g2 * on2);
        // the fine wrinkles, bent into the normal by the height's slope over
        // the cloth, round and up, taken across a couple of millimetres of
        // it (from the height's change across the pixel, as the screen
        // reckons it, the slope held one value over each block of four
        // pixels, and every slanting crease came out as a staircase of
        // little squares from across the room)
        float wCav, wC2;
        float wx = d * R;
        float wH = coatWrinkles(wx, yy, wCav);
        vec3 wsp = -vViewPosition, wsX = dFdx(wsp), wsY = dFdy(wsp);
        if (uWrinkleScreen > 0.5) {
          vec2 wdH = vec2(dFdx(wH), dFdy(wH));
          vec3 wR1 = cross(wsY, normal), wR2 = cross(normal, wsX);
          float wdet = dot(wsX, wR1) * faceDirection;
          normal = normalize(abs(wdet) * normal - sign(wdet) * (wdH.x * wR1 + wdH.y * wR2));
        } else {
          // (wider where the pixel covers more cloth, so what is finer
          // than a pixel averages away rather than glittering)
          float wE = clamp(0.5 * length(fwidth(vec2(wx, yy))), 0.0015, 0.012);
          float gx = (coatWrinkles(wx + wE, yy, wC2) - coatWrinkles(wx - wE, yy, wC2)) / (2.0 * wE);
          float gy = (coatWrinkles(wx, yy + wE, wC2) - coatWrinkles(wx, yy - wE, wC2)) / (2.0 * wE);
          // (the pocket flaps and facings share this cloth but have no
          // spread of UVs, so their tangents can be nothing at all: take
          // only a tangent that has a length, or normalize gives NaN)
          float wlt = dot(tbn[0], tbn[0]), wlb = dot(tbn[1], tbn[1]);
          if (wlt > 1e-12 && wlb > 1e-12)
            normal = normalize(normal - tbn[0] * (inversesqrt(wlt) * gx) - tbn[1] * (inversesqrt(wlb) * gy));
        }
        diffuseColor.rgb *= 1.0 - 0.3 * min(wCav, 1.0);
        // no broadcloth is one even colour: the dye and the fulling vary over
        // spans of a hand or two, and the tops of the shoulders, where the
        // dust of the house settles, are a little greyer (in the cloth's rest
        // frame, so all of it moves with the cloth)
        {
          vec3 wq = vCoatP * 6.0;
          float tone = cwNoise(wq.xy + wq.z * 0.71 + 3.1) * 0.6 + cwNoise(wq.zy * 2.7 + wq.x * 1.3 + 8.7) * 0.4;
          diffuseColor.rgb *= 0.86 + 0.28 * tone;
          float onBody = step(0.5, vCoatP.y);
          float up = smoothstep(0.3, 0.85, normalize(vCoatN).y) * smoothstep(1.3, 1.4, vCoatP.y) * onBody;
          float dn = 0.5 + 0.5 * cwNoise(vCoatP.xz * 60.0 + 1.7);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.046, 0.042), 0.4 * up * dn);
          gDust = up * dn;
        }
        // the waistcoat, between the coat's fronts above the waist (below
        // it, the coat hangs open over its skirts): silk, not wool, set back
        // behind the fronts' edges and in their shadow, puffed a little
        // between its buttons, and embroidered (VEST_WORK)
        if (uVest.r + uVest.g + uVest.b > 0.0) {
          const float OPEN = ${(0.055 * Math.PI * 2).toFixed(4)};
          float fd = 3.1415927 - abs(d);
          float inV = smoothstep(OPEN + 0.004, OPEN - 0.01, fd) * smoothstep(0.915, 0.94, yy)
            // (the coat's body only: the sleeves and cuffs share its cloth)
            * step(0.85, vCoatP.y) * step(abs(vCoatP.x), 0.1) * step(0.0, vCoatP.z);
          gVestIn = inV;
          float e = max(0.0, (OPEN - fd) * 0.19);
          normal = normalize(mix(normal, nonPerturbedNormal, 0.8 * inV));
          float vg, vs, vh; vec3 vc;
          vestWork(vCoatP.xy, 0.0, vg, vs, vc, vh);
          float puff = (0.5 - 0.5 * cos((yy - 1.38) / 0.07 * 6.2831853)) * exp(-pow((vCoatP.x - 0.012) / 0.03, 2.0))
            * smoothstep(0.96, 1.0, yy) * (1.0 - smoothstep(1.38, 1.42, yy));
          float vH = (vh + 0.0012 * puff) * inV;
          vec2 vdH = vec2(dFdx(vH), dFdy(vH));
          vec3 vR1 = cross(wsY, normal), vR2 = cross(normal, wsX);
          float vdet = dot(wsX, vR1) * faceDirection;
          normal = normalize(abs(vdet) * normal - sign(vdet) * (vdH.x * vR1 + vdH.y * vR2));
          vec3 vcol = uVest * (0.9 + 0.1 * cwNoise(vCoatP.xy * vec2(140.0, 40.0)));
          vcol = mix(vcol, vc, vs);
          vcol = mix(vcol, vec3(0.62, 0.43, 0.17), vg);
          vcol *= 1.0 - 0.6 * exp(-e / 0.006);
          diffuseColor.rgb = mix(diffuseColor.rgb, vcol, inV);
          roughnessFactor = mix(roughnessFactor, mix(mix(0.38, 0.5, vs), 0.3, vg), inV);
          metalnessFactor = mix(metalnessFactor, 0.85, vg * inV);
          gVestSilk = inV * (1.0 - vg);
        }
      }
      #include <clearcoat_normal_fragment_begin>`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      #ifdef USE_SHEEN
        // (silk has none of the wool's grey bloom of loose fibres)
        material.sheenColor *= 1.0 - gVestIn;
        // (dust is a powder: it catches the light at a glance as fibre does)
        material.sheenColor += vec3(0.06, 0.055, 0.05) * gDust;
      #endif
      {
        // and the silk's gloss is coloured by its dye, as satin's is (fabric)
        vec3 vTint = uVest / max(max(uVest.r, uVest.g), max(uVest.b, 1e-4));
        vec3 vK = mix(vec3(1.0), 0.15 + 0.85 * vTint, gVestSilk);
        material.specularColor *= vK;
        material.specularColorBlended *= vK;
      }`);
  };
  const key = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => key() + '|seams';
  return mat;
}

// A point on the coat's surface, with its relief, pushed out along the radius.
function coatSurface(theta, y, off = 0, relief = true) {
  const [x, z, s, c] = coatPoint(theta, y);
  const dr = (relief ? coatDisp(fromBack(theta), y).dr : 0) + off;
  return new THREE.Vector3(x + s * dr, y, z + c * dr);
}

// The leg in three pieces so it can bend: breeches from the hip to a rounded
// knee, a riding boot from the knee to the ankle, and the foot.
const THIGH = 0.42, SHIN = 0.4, ANKLE = 0.08;

function thighGeometry() {
  return geo('thigh', () => new THREE.LatheGeometry([[0, -0.49], [0.034, -0.48], [0.058, -0.455], [0.066, -0.41], [0.063, -0.3],
    [0.07, -0.15], [0.075, 0.0], [0.0, 0.04]].map(([r, y]) => new THREE.Vector2(r, y)), 24));
}

function shinGeometry() {
  return geo('shin', () => {
    // a riding boot: a soft cuff over the knee, the shaft narrowing at the calf
    const g = new THREE.LatheGeometry([[0, -0.42], [0.06, -0.42], [0.064, -0.39], [0.056, -0.3], [0.061, -0.2], [0.068, -0.09],
      [0.074, -0.02], [0.081, 0.02], [0.084, 0.05], [0.0, 0.05]].map(([r, y]) => new THREE.Vector2(r, y)), 24);
    // the cuff rises higher at the front
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y > 0.0) p.setY(i, y + Math.max(0, p.getZ(i)) * 0.5 * (y / 0.05));
    }
    g.computeVertexNormals();
    return g;
  });
}

function footGeometry() {
  return geo('foot', () => {
    // last-shaped: a rounded toe, a narrow waist, a stacked heel
    const upper = new THREE.SphereGeometry(0.07, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    const p = upper.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      z *= z > 0 ? 2.05 : 1.05;
      const toe = Math.max(0, z / 0.14);
      x *= 0.8 * (1 - 0.32 * toe * toe);
      y *= z > 0 ? 0.95 - 0.45 * toe : 1.1;
      p.setXYZ(i, x, y - 0.072, z + 0.045);
    }
    upper.computeVertexNormals();
    const ankle = new THREE.CylinderGeometry(0.06, 0.064, 0.09, 20).translate(0, -0.03, -0.005);
    const sole = new THREE.CylinderGeometry(0.058, 0.058, 0.012, 20);
    sole.scale(0.95, 1, 2.45);
    sole.translate(0, -0.074, 0.06);
    const heel = new THREE.BoxGeometry(0.075, 0.03, 0.06).translate(0, -0.065, -0.035);
    return mergeGeometries([upper, ankle, sole, heel].map((g) => (g.index ? g.toNonIndexed() : g)));
  });
}

// The skinned legs' materials, by part: silk stockings, the breeches and
// their knee bands in the coat's wool, shoes of polished black calf on a
// sole of brown leather and a stacked heel dyed red.
function legMaterials(breeches, m, J) {
  return cached(matCache, 'legs', () => {
    const knit = silkKnit();
    const rep = (t, n) => { const v = t.clone(); v.repeat.set(n, n); v.needsUpdate = true; return v; };
    const stocking = new THREE.MeshPhysicalMaterial({
      // white silk: in candlelight a warm cream, but always paler and
      // brighter than the skin, never mistaken for a bare leg
      color: 0xd2cbbd,
      map: rep(knit.map, 10),
      normalMap: rep(knit.normal, 10),
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.5,
      specularIntensity: 0.5,
      // silk's sheen: bright along the leg's outline, where the fine thread
      // is seen edge-on
      sheen: 0.45,
      sheenColor: new THREE.Color(0xf4e6d0),
      sheenRoughness: 0.3,
      envMapIntensity: 0.35,
    });
    // In the legs' rest pose (assets.js legsAsset): x across, y up from the
    // floor, z forward; each leg's axis at x = +-hipX.
    const uLeg = { value: new THREE.Vector3(J ? J.hipX : 0.105, 0, 0) };
    stocking.onBeforeCompile = (sh) => {
      sh.uniforms.uLeg = uLeg;
      sh.vertexShader = 'varying vec3 vRest;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRest = position;');
      sh.fragmentShader = 'varying vec3 vRest;\nuniform vec3 uLeg;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    float side = vRest.x >= 0.0 ? 1.0 : -1.0;
    vec2 rd = vec2( ( vRest.x - side * uLeg.x ) * side, vRest.z );
    float r = length( rd ), th = atan( rd.x, rd.y ), y = vRest.y;   // th: 0 at the shin, + to the outside
    vec3 up = normalize( tbn[ 1 ] );
    // A stocking is not a painted leg. It bags a little over the instep
    // and the front of the ankle, where the foot flexes, and is drawn up
    // into soft gathers under the garter below the knee band: rings of
    // fine creases, wandering round the leg.
    float a1 = smoothstep( 0.07, 0.09, y ) * ( 1.0 - smoothstep( 0.12, 0.165, y ) ) * ( 0.45 + 0.55 * max( cos( th ), 0.0 ) );
    float a2 = smoothstep( 0.35, 0.38, y ) * ( 1.0 - smoothstep( 0.393, 0.402, y ) ) * ( 0.35 + 0.65 * abs( sin( th * 1.5 + 0.8 ) ) );
    float p1 = y * 571.0 + 1.3 * sin( th * 2.0 + 0.7 ) + 0.6 * sin( th * 5.0 );
    float p2 = y * 520.0 + 2.0 * sin( th * 2.0 + 1.1 ) + 0.9 * sin( th * 5.0 + 0.4 );
    normal = normalize( normal - up * ( a1 * 0.34 * cos( p1 ) * ( 0.7 + 0.3 * sin( p1 * 0.37 + th ) ) + a2 * 0.18 * cos( p2 ) ) );
    // The clocks: an embroidered spire up each side of the ankle, a stem
    // with sprigs paired off it and a three-lobed head, in a pale gilt
    // silk worked in satin stitch (brighter and glossier than the knit).
    float sx = ( abs( th ) - 1.5708 ) * r, y0 = 0.058, y1 = 0.172;
    float d = max( abs( sx ) - 0.001, max( y0 - y, y - ( y1 - 0.004 ) ) );
    d = min( d, ( length( vec2( sx / 0.0026, ( y - y1 ) / 0.0075 ) ) - 1.0 ) * 0.0026 );
    d = min( d, ( length( vec2( ( abs( sx ) - 0.0042 ) / 0.0017, ( y - y1 + 0.0055 ) / 0.0036 ) ) - 1.0 ) * 0.0017 );
    float k = clamp( floor( ( y - y0 - 0.008 ) / 0.0155 + 0.5 ), 0.0, 5.0 );
    vec2 q = vec2( abs( sx ), y - ( y0 + 0.008 + k * 0.0155 ) ), sb = vec2( 0.0046, 0.0048 );
    d = min( d, length( q - sb * clamp( dot( q, sb ) / dot( sb, sb ), 0.0, 1.0 ) ) - 0.00065 );
    float fw = max( fwidth( y ), 1e-6 );
    float cov = 1.0 - smoothstep( - fw, fw, d );
    // (finer than a pixel, the motif is seen only as a faint stripe of
    // thread up the ankle, not as crawling specks)
    float band = 0.35 * smoothstep( y0 - 0.003, y0 + 0.004, y ) * ( 1.0 - smoothstep( y1 + 0.004, y1 + 0.009, y ) ) * ( 1.0 - smoothstep( 0.003, 0.0055, abs( sx ) ) );
    cov = mix( cov, band, smoothstep( 0.0008, 0.0022, fw ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.78, 0.6, 0.3 ), 0.6 * cov );
    roughnessFactor = mix( roughnessFactor, 0.32, cov );
    // Knitted silk is a little sheer: where it is stretched over the calf
    // and seen face on, the warmth of the leg shows through; toward the
    // outline, seen slantwise through more thread, it is whiter.
    float face = saturate( dot( normal, normalize( vViewPosition ) * -1.0 ) );
    float stretch = smoothstep( 0.036, 0.056, r ) * ( 1.0 - cov );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.9, 0.78, 0.7 ), 0.55 * face * face * stretch );
  }`);
    };
    stocking.customProgramCacheKey = () => 'stocking';
    const leather = m.leather;
    const calf = new THREE.MeshPhysicalMaterial({
      color: 0x15100e,
      normalMap: leather.normalMap ? rep(leather.normalMap, 2) : null,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.42,
      // blacked and boned to a shine, but a soft one: leather, not a mirror
      // (at a hard clearcoat each shoe flashed one long white streak, and
      // read as patent or lacquered wood)
      clearcoat: 0.45,
      clearcoatRoughness: 0.34,
      envMapIntensity: 0.8,
    });
    const sole = new THREE.MeshStandardMaterial({ color: 0x4a2f20, roughness: 0.75, envMapIntensity: 0.4 });
    // the heels dyed red, the court's mark of a man of birth (talons rouges)
    const heel = new THREE.MeshStandardMaterial({ color: 0x3e0806, roughness: 0.55, envMapIntensity: 0.4 });
    return { stocking, breeches, band: breeches, shoe: calf, sole, heel };
  });
}

// A shoe or knee buckle: a rounded rectangular frame of gilt metal, w by h,
// lying in its xy plane, with the bar and tongue across its middle.
function buckleGeometry(w, h) {
  return geo('buckle-' + w + '-' + h, () => {
    const t = Math.min(w, h) * 0.2, r = t * 0.9;
    const rr = (s, W, H, R) => {
      s.moveTo(-W / 2 + R, -H / 2);
      s.lineTo(W / 2 - R, -H / 2); s.quadraticCurveTo(W / 2, -H / 2, W / 2, -H / 2 + R);
      s.lineTo(W / 2, H / 2 - R); s.quadraticCurveTo(W / 2, H / 2, W / 2 - R, H / 2);
      s.lineTo(-W / 2 + R, H / 2); s.quadraticCurveTo(-W / 2, H / 2, -W / 2, H / 2 - R);
      s.lineTo(-W / 2, -H / 2 + R); s.quadraticCurveTo(-W / 2, -H / 2, -W / 2 + R, -H / 2);
      return s;
    };
    const shape = rr(new THREE.Shape(), w, h, r * 1.4);
    shape.holes.push(rr(new THREE.Path(), w - 2 * t, h - 2 * t, r * 0.6));
    const frame = new THREE.ExtrudeGeometry(shape, { depth: t * 0.35, bevelEnabled: true, bevelThickness: t * 0.3, bevelSize: t * 0.28, bevelSegments: 2, curveSegments: 4 });
    const bar = new THREE.CylinderGeometry(t * 0.32, t * 0.32, h - t, 8).translate(0, 0, t * 0.1);
    const tongue = new THREE.BoxGeometry(t * 0.5, h * 0.42, t * 0.35).translate(0, h * 0.2, t * 0.45);
    return mergeGeometries([frame, bar, tongue].map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
      return n;
    }));
  });
}

// ---------------------------------------------------------------- hands & sleeves

// A gloved hand, the wrist at the origin and the fingers along -y, the
// back of the hand toward +z, for the figure's left (side +1, at +x) or
// right hand: the sculpted hand (tools/humans/build_hands.py), relaxed or,
// past `curl` 0.7, closed as if holding something.
function handGeometry(curl = 0.45, side = 1) {
  if (!A.hands) return primitiveHand(curl);
  const pose = curl > 0.7 ? 1 : 0;
  return geo('hand2-' + pose + (side > 0 ? 'L' : 'R'), () => A.hands.geometry(pose, side > 0));
}

// A hand whose fingers move: the relaxed sculpt with its other poses as
// morph targets (assets.js morphGeometry), shaped by handShape. Only for
// hands kept whole (a merged mesh keeps no morphs): the arms that swing,
// reach and gesture.
function handRig(side = 1) {
  if (!A.hands || A.hands.poses < 4) return handGeometry(0.45, side);
  return geo('handRig' + (side > 0 ? 'L' : 'R'), () => A.hands.morphGeometry(side > 0));
}
// how far the fingers close round something, open out flat, and pinch
// (thumb to forefinger); all 0 is the relaxed hand
export function handShape(hand, grip = 0, open = 0, pinch = 0) {
  const m = hand.morphTargetInfluences;
  if (!m) return;
  m[0] = grip; m[1] = open; m[2] = pinch;
}

// The stand-in until the sculpt has loaded: each finger jointed in three
// phalanges, curling toward the palm (`curl` 0 open .. 1 gripping), the
// little finger most and the index least, the thumb set across the palm.
function primitiveHand(curl = 0.45) {
  return geo('hand-' + curl, () => {
    const parts = [];
    const palm = new THREE.SphereGeometry(0.045, 16, 10);
    palm.scale(0.95, 1.12, 0.4);
    palm.translate(0, -0.045, 0);
    parts.push(palm);
    // knuckles: a soft ridge across the back of the hand
    const ridge = new THREE.CapsuleGeometry(0.011, 0.05, 3, 8);
    ridge.rotateZ(Math.PI / 2);
    ridge.translate(0, -0.084, 0.004);
    parts.push(ridge);
    const fingers = [[-0.03, 0.05, 0.85, 1.15], [-0.01, 0.056, 1, 1.0], [0.01, 0.054, 0.97, 0.9], [0.029, 0.046, 0.8, 0.8]];
    for (const [x, len, k, bend] of fingers) {
      const L = len * k;
      const segs = [0.45, 0.31, 0.24].map((f) => f * L);
      const ang = [0.25 + 0.45 * curl, 0.95 * curl, 0.75 * curl].map((a) => a * bend);
      const pts = [new THREE.Vector3(x, -0.082, 0.003)];
      let a = 0;
      for (let i = 0; i < 3; i++) {
        a += ang[i];
        const p = pts[i];
        pts.push(new THREE.Vector3(x * (1 + 0.06 * (i + 1)), p.y - Math.cos(a) * segs[i], p.z - Math.sin(a) * segs[i]));
      }
      const r0 = 0.0092, r1 = 0.0074;
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 10, 1, 7, false);
      // taper toward the tip
      const tp = tube.attributes.position, tuv = tube.attributes.uv;
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      for (let i = 0; i < tp.count; i++) {
        const t = tuv.getX(i);
        const c = curve.getPointAt(t);
        const rr = r0 + (r1 - r0) * t;
        tp.setXYZ(i, c.x + (tp.getX(i) - c.x) * rr, c.y + (tp.getY(i) - c.y) * rr, c.z + (tp.getZ(i) - c.z) * rr);
      }
      tube.computeVertexNormals();
      parts.push(tube);
      const tip = new THREE.SphereGeometry(r1, 8, 6);
      tip.translate(pts[3].x, pts[3].y, pts[3].z);
      parts.push(tip);
    }
    const th = new THREE.CapsuleGeometry(0.0105, 0.042, 3, 8);
    th.translate(0, -0.021, 0);
    th.rotateZ(0.9 - 0.3 * curl);
    th.rotateX(0.5 + 0.5 * curl);
    th.translate(-0.038, -0.035, 0.008);
    parts.push(th);
    const cuff = new THREE.CylinderGeometry(0.036, 0.04, 0.04, 14);
    cuff.translate(0, 0.012, 0);
    parts.push(cuff);
    return mergeGeometries(parts.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
      return n;
    }));
  });
}

// The coat sleeve as one skinned length of cloth, in the arm's own frame
// (the shoulder joint at the origin, the arm hanging down -y, the elbow at
// 0.26 below): a rounded sleeve head that tucks under the coat's shoulder,
// the upper arm, the elbow and the forearm down under the turned-back cuff,
// with a slight forward curve, as an 18th-century sleeve was cut. Weights:
// the head shares the body's motion, so it stays in the armhole as the arm
// swings; the elbow blends over 8 cm. One morph target: the crook of the
// elbow pushed into concertina folds and the point of the elbow drawn taut,
// for the arm fully bent.
// The folds a fitted wool sleeve keeps even with the arm at rest, as the
// radial offset of the cloth at height y down the sleeve (0 at the shoulder
// point, YE the elbow), on the side of the arm given by out (1 the outside of
// the arm, -1 the side against the body) and fr (1 the front, -1 the back).
// A smooth tube, the sleeve read as a rubber hose in close-up. A fold is a
// broad round crest and a tight crease: (0.5 + 0.5cos)^0.55, less its mean.
const foldProfile = (s) => Math.pow(0.5 + 0.5 * Math.cos(s), 0.55) - 0.63;
function sleeveRestFolds(y, out, fr, YE) {
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const ang = Math.atan2(fr, out); // 0 outside, pi/2 front, +-pi inside
  // a slow wander, so that no two folds are struck from the same die
  const wob = 0.5 * Math.sin(y * 37 + ang * 1.3) + 0.3 * Math.sin(y * 71 - ang * 2.1 + 1.7);
  let f = 0;
  // the crook of the elbow: a fan of creases across the inside of the
  // arm, bowed up toward its sides (the bent arm's morph deepens them)
  const front = Math.max(0, fr);
  const crook = Math.exp(-(((y - YE - 0.006) / 0.055) ** 2)) * Math.pow(Math.max(0, fr + 0.35) / 1.35, 1.1);
  f += 0.0045 * crook * (1 + 0.3 * wob) * foldProfile(((y - YE) / 0.021) * Math.PI * 2 + 2.4 * (ang - Math.PI / 2) ** 2 + 0.6 * wob);
  // above the cuff the sleeve, cut long, settles into the cuff's mouth in
  // two or three rings of folds, higher behind and outside than in front
  const cuff = sm(-0.4, -0.372, y) * (1 - sm(-0.345, -0.305, y));
  f += 0.005 * cuff * (0.75 + 0.25 * Math.max(0, -out) + 0.2 * wob) * foldProfile(((y + 0.011 * Math.sin(ang) - 0.007 * Math.cos(2 * ang)) / 0.0155) * Math.PI * 2 + 0.5 * wob);
  // between the two, the forearm's twist: long diagonals from the inside
  // of the elbow round toward the outside of the wrist
  const twist = sm(-0.3, -0.285, y) * (1 - sm(-0.372, -0.36, y)) * (0.4 + 0.6 * front);
  f += 0.003 * twist * foldProfile((y + 0.028 * ang) / 0.026 * Math.PI * 2 + wob);
  // drag lines fanning down from the armpit over the inside of the upper
  // sleeve, where the sleeve head's fullness is taken up by the arm
  const ai = Math.atan2(fr, -out); // 0 against the body
  const x = ai * 0.055, d = Math.hypot(x, y + 0.004);
  const pit = Math.max(0, 0.3 - out) ** 0.8 * sm(0.025, 0.05, d) * (1 - sm(0.13, 0.2, d));
  f += 0.004 * pit * foldProfile((Math.atan2(x, -y - 0.004) / 0.27) * Math.PI * 2 + 0.4 * wob);
  // and down the outside and back of the upper arm, the cloth's own long
  // soft hang, dying away toward the elbow
  const hang = sm(-0.03, -0.08, y) * (1 - sm(-0.18, -0.24, y)) * Math.max(0, 0.35 + 0.65 * Math.cos(ang + 0.6));
  f += 0.0035 * hang * foldProfile(ang * 4.5 + y * 7 + wob);
  return f;
}

function skinnedSleeveGeometry(side) {
  const MID = (globalThis.__elbowMid ?? 1) > 0, SH = (globalThis.__shoulderMid ?? 1) > 0;
  return geo('skinnedSleeve' + side + (MID ? 'm' : '') + (SH ? 's' : ''), () => {
    const NU = 48, NV = 96;
    const curve = new THREE.CatmullRomCurve3([[0, 0, 0], [0, -0.14, 0.003], [0, -0.26, 0.008], [0, -0.38, 0.02], [0, -0.495, 0.034]]
      .map((p) => new THREE.Vector3(...p)), false, 'centripetal');
    const L = 0.495, DOME = 0.2; // the share of the rows in the sleeve head
    // the sleeve head stands up to the shoulder point, over the top of the
    // arm, and is sewn into the armhole where it meets the coat's shoulder
    // (no higher than the shoulder itself, and its crown leaning in toward
    // the neck, so the line of the shoulder runs on down over it: standing
    // up as a dome it was a lady's puffed sleeve)
    // (its crown just under the coat's shoulder, in the armhole: the coat's
    // slope runs on over it and down round the shoulder point)
    const HEAD = 0.058, LEAN = 0.024;
    const YE = -0.26;
    // the cloth's distance from the arm down its length
    const R = (y) => {
      const k = [[0, 0.055], [-0.1, 0.05], [-0.2, 0.0495], [-0.26, 0.052], [-0.36, 0.055], [-0.45, 0.058], [-0.495, 0.057]];
      for (let i = 1; i < k.length; i++) {
        if (y >= k[i][0]) {
          const t = (y - k[i - 1][0]) / (k[i][0] - k[i - 1][0]);
          return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * t;
        }
      }
      return k[k.length - 1][1];
    };
    const meta = [];
    const tan = new THREE.Vector3(), nrm = new THREE.Vector3(), bin = new THREE.Vector3(), radial = new THREE.Vector3();
    const g = gridSurface((u, v) => {
      const a = u * Math.PI * 2;
      let p, y, rad, f = 0;
      if (v < DOME) {
        // the sleeve head: a dome over the top of the tube, its crown at the
        // shoulder point
        const phi = (v / DOME) * (Math.PI / 2);
        const r0 = R(0);
        const sx = Math.cos(a), sz = Math.sin(a);
        radial.set(sx, 0, sz);
        // (a little fuller than an ellipsoid: a rounded shoulder, not a
        // bullet's nose)
        const sp = Math.pow(Math.sin(phi), 0.85);
        p = new THREE.Vector3(sx * r0 * sp - side * LEAN * Math.cos(phi), HEAD * Math.cos(phi), sz * r0 * sp * (1 - 0.1 * Math.cos(phi)) + 0.004 * Math.cos(phi));
        y = p.y;
        rad = radial.clone();
      } else {
        const t = (v - DOME) / (1 - DOME);
        const c = curve.getPointAt(t);
        curve.getTangentAt(t, tan);
        // a frame round the arm: x across, z forward
        nrm.set(1, 0, 0);
        bin.crossVectors(tan, nrm).normalize();
        nrm.crossVectors(bin, tan).normalize();
        if (bin.z < 0) bin.negate();
        y = c.y;
        radial.copy(nrm).multiplyScalar(Math.cos(a)).addScaledVector(bin, Math.sin(a));
        f = sleeveRestFolds(y, radial.x * side, radial.z, YE);
        p = c.clone().addScaledVector(radial, R(y) + f);
        rad = radial.clone();
      }
      meta.push({ y, rad, f });
      return p;
    }, NU, NV, { uvScale: [2, 2] });
    // weights: 0 the body (the collar bone), 1 the upper arm, 2 the
    // forearm, 3 the elbow's half-turned bone, 4 the shoulder's
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const dPos = new Float32Array(n * 3);
    // the folds' creases in shadow, as the coat's own baked occlusion is
    // carried, in its vertex colours
    const occ = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const { y, rad, f } = meta[i];
      occ.fill(Math.min(1, Math.max(0.55, 1 + 120 * Math.min(0, f + 0.0006))), i * 3, i * 3 + 3);
      const wb = 0.55 * sm(-0.06, 0.02, y) + 0.35 * sm(0, HEAD, y);
      // (the joint itself rides a bone turned half as far as the forearm,
      // the cloth above and below blended into it over 6 cm: blended
      // straight from the upper arm to the forearm, the rings at the joint
      // took the average of the two, which at the run's right-angled elbow
      // drew the sleeve to half its thickness there, the cloth folding
      // flat into the crook and a sharp corner at the point of the elbow)
      si.set([0, 1, 2, 3], i * 4);
      if (SH && y > -0.15) {
        // (and the sleeve head the same at the shoulder: its crown sewn
        // into the armhole on the collar bone, the joint on a bone turned
        // half as far as the arm, the upper arm blended in below it. Shared
        // between the collar bone and the arm, the head took the average of
        // the two, and with the arm reached out level before the figure it
        // folded flat behind the shoulder, the sleeve ending there in a
        // round cap like a tube pushed into the coat's side)
        // (the arm taken up over 14 cm and the crown three quarters on the
        // collar bone: taken up over 9 cm, with the crown held harder, the
        // head stood up in a knob over a dip where the arm came in)
        const wc = 0.3 * sm(-0.02, 0.03, y) + 0.45 * sm(0.01, HEAD, y), wa = sm(-0.02, -0.16, y);
        si.set([0, 1, 4, 3], i * 4);
        sw.set([wc, wa, 1 - wc - wa, 0], i * 4);
      } else if (MID) {
        const wu = sm(YE - 0.005, YE + 0.055, y), wf = sm(YE + 0.005, YE - 0.055, y);
        sw.set([wb, (1 - wb) * wu, (1 - wb) * wf, (1 - wb) * (1 - wu - wf)], i * 4);
      } else {
        const we = sm(YE + 0.04, YE - 0.04, y);
        sw.set([wb, (1 - wb) * (1 - we), (1 - wb) * we, 0], i * 4);
      }
      // the bent elbow: on the inside, the cloth pushed out and folded
      // across the crook, the folds fanning a little round its sides; over
      // the point of the elbow, drawn in close
      const win = Math.exp(-(((y - YE) / 0.05) ** 2));
      const front = Math.max(0, rad.z), back = Math.max(0, -rad.z);
      const ridge = 0.5 + 0.5 * Math.cos(((y - YE) / 0.024) * Math.PI * 2 + rad.x * side * 2.2);
      const d = win * (Math.pow(front, 1.3) * (0.006 + 0.008 * ridge) - back * 0.004);
      dPos[i * 3] = rad.x * d; dPos[i * 3 + 1] = rad.y * d; dPos[i * 3 + 2] = rad.z * d;
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setAttribute('color', new THREE.Float32BufferAttribute(occ, 3));
    // the bent shape's normals, as differences from the straight one's
    const bent = new THREE.BufferGeometry();
    const bp = g.attributes.position.array.slice();
    for (let i = 0; i < bp.length; i++) bp[i] += dPos[i];
    bent.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
    bent.setIndex(g.index);
    bent.computeVertexNormals();
    const bn = bent.attributes.normal;
    for (let j = 0; j <= NV; j++) {
      const a = j * (NU + 1), b = a + NU;
      const x = bn.getX(a) + bn.getX(b), y = bn.getY(a) + bn.getY(b), z = bn.getZ(a) + bn.getZ(b);
      const l = Math.hypot(x, y, z) || 1;
      bn.setXYZ(a, x / l, y / l, z / l); bn.setXYZ(b, x / l, y / l, z / l);
    }
    const dN = bent.attributes.normal.array.slice();
    const n0 = g.attributes.normal.array;
    for (let i = 0; i < dN.length; i++) dN[i] -= n0[i];
    g.morphAttributes.position = [new THREE.Float32BufferAttribute(dPos, 3)];
    g.morphAttributes.normal = [new THREE.Float32BufferAttribute(dN, 3)];
    g.morphTargetsRelative = true;
    g.computeBoundingSphere();
    return g;
  });
}

// A sleeve along a bent arm, its cloth gathering where the arm bends:
// `radius(t, a, radial)` gives the cloth's distance from the arm at t along
// it, a round it, and the outward direction there in the figure.
function bentSleeveGeometry(key, pts, radius, v1 = 1, nu = 40, nv = 52) {
  return geo(key, () => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
    const N = 64;
    const frames = curve.computeFrenetFrames(N, false);
    const radial = new THREE.Vector3();
    return gridSurface((u, v) => {
      const t = v1 * v;
      const p = curve.getPointAt(t);
      const i = Math.min(N, Math.round(t * N));
      const a = u * Math.PI * 2;
      radial.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a));
      return p.clone().addScaledVector(radial, radius(t, a, radial));
    }, nu, nv, { uvScale: [2, 2] });
  });
}

// The sleeve of a figure whose hands are folded at the waist, the elbow bent
// near square: flaring from the shoulder to a wide mouth at the wrist, the
// cloth pushed up into a stack of folds in the crook of the elbow and fanning
// round it, drawn taut over the point of the elbow, dragged in diagonals from
// the armpit and twisting down the forearm. (A smooth bell, it read as a
// stovepipe.)
function foldedSleeveGeometry(key, pts, s) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const crookDir = curve.getTangentAt(0.62).sub(curve.getTangentAt(0.38)).normalize();
  const crookSide = new THREE.Vector3().crossVectors(curve.getTangentAt(0.5), crookDir).normalize();
  const pitDir = new THREE.Vector3(-s, -0.1, 0.15).normalize();
  const outDir = new THREE.Vector3(s, 0, -0.2).normalize();
  return bentSleeveGeometry('sleeveF-' + key, pts, (t, a, rad) => {
    const inner = rad.dot(crookDir), across = rad.dot(crookSide);
    const wob = 0.5 * Math.sin(t * 23 + a * 1.3 + s) + 0.3 * Math.sin(t * 47 - a * 2.1 + 1.7);
    let r = 0.05 + 0.018 * Math.pow(t, 1.6);
    // the crook: uneven ridges, slanting round the bend
    const crook = Math.pow(Math.max(0, inner + 0.15) / 1.15, 1.4) * Math.exp(-(((t - 0.5) / 0.12) ** 2));
    r += crook * (0.003 + 0.0075 * foldProfile((t - 0.5) * 92 + 4.2 * across + 1.4 * across * across + 1.5 * wob) * (0.7 + 0.3 * wob));
    // the point of the elbow, drawn close
    r -= 0.003 * Math.max(0, -inner) * Math.exp(-(((t - 0.5) / 0.09) ** 2));
    // from the armpit, diagonals over the inside of the upper arm
    const pit = Math.pow(Math.max(0, rad.dot(pitDir) + 0.2) / 1.2, 1.2) * smooth(0.02, 0.07, t) * (1 - smooth(0.24, 0.38, t));
    r += 0.004 * pit * foldProfile(Math.atan2(across, rad.dot(pitDir)) * 3.5 - t * 55 + wob);
    // the long soft hang down the outside of the upper arm
    const out = Math.max(0, rad.dot(outDir) + 0.3) / 1.3;
    r += 0.003 * out * (1 - smooth(0.3, 0.42, t)) * foldProfile(a * 5 + t * 9 + wob);
    // and the forearm's twist, toward the mouth of the sleeve
    r += 0.0035 * smooth(0.6, 0.7, t) * (1 - smooth(0.9, 0.98, t)) * foldProfile(t * 38 + 1.3 * Math.atan2(across, inner) + wob);
    return r;
  }, 1, 36, 72);
}

// orient a hand so its fingers continue `dir` and its back faces `up`
function orientHand(hand, pos, dir, up = new THREE.Vector3(0, 1, 0)) {
  const y = dir.clone().normalize().negate();
  const z = up.clone().addScaledVector(y, -up.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  hand.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  hand.position.copy(pos);
}

// ---------------------------------------------------------------- head, hair, hood, hats

// Unit direction (scaled by radius r) -> point on the head. Hair is the same
// shape pushed out where it grows and sunk inside where the skin shows, so the
// hairline is the clean intersection of two smooth surfaces.
function headPoint(d, r) {
  let x = d.x * r * 0.76, y = d.y * r * 1.12, z = d.z * r * 0.94;
  const front = smooth(-0.35, 0.25, d.z);
  if (y < -0.01) {
    // the jaw: full to the angle of the mandible, under the ear, then
    // rounding in to the chin
    const t = smooth(-0.01, -0.12, y);
    x *= 1 - 0.3 * t * t + 0.055 * gauss((y + 0.068) / 0.03, 0) * front;
    if (z > 0) z *= 1 - 0.1 * t;
    // behind the jaw the skull tucks into the neck
    if (z < 0) z *= 1 - 0.4 * smooth(-0.01, -0.1, y);
    x *= 1 - 0.22 * smooth(-0.02, -0.1, y) * (1 - front);
  }
  if (y > 0.02) { x *= 1 + 0.06 * smooth(0.02, 0.08, y); z *= 1 + 0.03 * smooth(0.02, 0.1, y); } // cranium
  if (z < 0) z *= 1 + 0.06 * smooth(-0.04, 0.04, y); // occiput
  if (z > 0) z += 0.03 * smooth(0.0, -0.1, y) * smooth(0.0, 0.5, d.z); // jaw and chin
  // the underside of the jaw rises from the chin to the angle, a firm line
  if (y < -0.06 && z > -0.02) y += 0.018 * smooth(-0.06, -0.12, y) * smooth(0.06, -0.02, z) * smooth(0.0, 0.6, Math.abs(d.x) + 0.3);
  return new THREE.Vector3(x, y, z);
}

function headSurface(key, nu, nv, off) {
  return geo(key, () => {
    const g = new THREE.SphereGeometry(1, nu, nv);
    const p = g.attributes.position;
    const d = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      d.fromBufferAttribute(p, i).normalize();
      const q = headPoint(d, 0.105 + (off ? off(d) : 0));
      p.setXYZ(i, q.x, q.y, q.z);
    }
    g.computeVertexNormals();
    return g;
  });
}

function faceGeometry() {
  return geo('face2', () => {
    const g = headSurface('faceBase', 120, 90).clone();
    const p = g.attributes.position;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (z > 0 && y < 0.01) {
        const w = smooth(0.085, 0.012, Math.abs(x)) * smooth(0.01, -0.025, y) * smooth(-0.14, -0.1, y);
        const target = faceRelief(x, y, 'volto') - 0.007;
        if (target > z) p.setZ(i, z + (target - z) * w);
      }
      // the painted features face forward; the rest of the head reads a
      // plain corner of the texture
      const front = z > -0.01;
      uv[i * 2] = front ? (x + 0.11) / 0.22 : 0.02;
      uv[i * 2 + 1] = front ? (y + 0.17) / 0.29 : 0.98;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.computeVertexNormals();
    // the underside of the jaw and chin, turned from every candle, sits in
    // the shade the head casts on itself
    const nrm = g.attributes.normal, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const a = 1 - 0.55 * smooth(-0.1, -0.7, nrm.getY(i)) * smooth(-0.03, -0.075, p.getY(i));
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = a;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
}

// Lips and the soft modelling round the mouth, painted at texture
// resolution: a multiplier over the skin colour, white where it changes
// nothing.
function faceTexture() {
  return cached(matCache, 'faceTex', () => {
    const S = 512;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const c = cv.getContext('2d');
    const P = (x, y) => [((x + 0.11) / 0.22) * S, (1 - (y + 0.17) / 0.29) * S];
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, S, S);
    const blob = (x, y, rx, ry, col) => {
      const [px, py] = P(x, y);
      const g = c.createRadialGradient(px, py, 0, px, py, rx * S / 0.22);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.save();
      c.translate(px, py);
      c.scale(1, ry / rx);
      c.translate(-px, -py);
      c.fillStyle = g;
      c.fillRect(0, 0, S, S);
      c.restore();
    };
    // court rouge: a soft round of it high on each cheek, below the mask
    for (const sx of [-1, 1]) blob(sx * 0.046, -0.047, 0.03, 0.022, 'rgba(228,136,130,0.48)');
    // shade down the sides of the nose and under the cheekbones, warmth at
    // the nostrils, a little coolness along the jaw
    for (const sx of [-1, 1]) {
      blob(sx * 0.016, -0.046, 0.007, 0.012, 'rgba(214,170,160,0.5)');
      blob(sx * 0.062, -0.074, 0.02, 0.026, 'rgba(214,196,196,0.45)');
    }
    blob(0, -0.052, 0.012, 0.006, 'rgba(232,170,160,0.45)');
    // a blush on the chin, shade under the lower lip and in the corners
    blob(0, -0.114, 0.026, 0.018, 'rgba(236,190,186,0.55)');
    blob(0, -0.098, 0.016, 0.006, 'rgba(206,176,168,0.6)');
    for (const sx of [-1, 1]) blob(sx * 0.024, -0.083, 0.008, 0.008, 'rgba(196,160,152,0.55)');
    // philtrum
    c.strokeStyle = 'rgba(214,186,178,0.5)';
    c.lineWidth = 2;
    c.filter = 'blur(1.5px)';
    for (const sx of [-1, 1]) {
      const [a, b] = P(sx * 0.0058, -0.0737), [e, f] = P(sx * 0.004, -0.06);
      c.beginPath(); c.moveTo(a, b); c.lineTo(e, f); c.stroke();
    }
    c.filter = 'blur(0.8px)';
    const path = (pts) => { c.beginPath(); const [x0, y0] = P(...pts[0]); c.moveTo(x0, y0); for (let k = 1; k < pts.length; k += 2) { const [cx, cy] = P(...pts[k]); const [x1, y1] = P(...pts[k + 1]); c.quadraticCurveTo(cx, cy, x1, y1); } c.closePath(); };
    // upper lip, with its bow
    c.fillStyle = 'rgb(186,108,108)';
    path([[-0.021, -0.0815], [-0.013, -0.0762], [-0.006, -0.0738], [-0.003, -0.0738], [0, -0.0752], [0.003, -0.0738], [0.006, -0.0738], [0.013, -0.0762], [0.021, -0.0815], [0, -0.0805], [-0.021, -0.0815]]);
    c.fill();
    // lower lip, fuller
    c.fillStyle = 'rgb(198,118,116)';
    path([[-0.021, -0.0815], [0, -0.0822], [0.021, -0.0815], [0.014, -0.0905], [0, -0.0918], [-0.014, -0.0905], [-0.021, -0.0815]]);
    c.fill();
    // the line between them, darkest at the corners
    c.filter = 'blur(0.6px)';
    c.strokeStyle = 'rgb(112,58,58)';
    c.lineWidth = 2.2;
    c.beginPath();
    { const [a, b] = P(-0.0215, -0.0818); c.moveTo(a, b); const [m1, m2] = P(0, -0.0806); const [e, f] = P(0.0215, -0.0818); c.quadraticCurveTo(m1, m2, e, f); }
    c.stroke();
    // a sheen on the lower lip
    c.filter = 'blur(3px)';
    blob(0.002, -0.0868, 0.008, 0.0028, 'rgba(255,236,232,0.6)');
    // and a mouche: a black taffeta patch by the mouth, as the fashion was
    c.filter = 'blur(0.4px)';
    {
      const [mx, my] = P(0.03, -0.068);
      c.fillStyle = 'rgb(28,20,22)';
      c.beginPath();
      c.arc(mx, my, 3.2, 0, Math.PI * 2);
      c.fill();
    }
    c.filter = 'none';
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
}

function skullGeometry() {
  return headSurface('skull', 40, 30);
}

// The hairline, as a height on the unit head sphere at each azimuth (0 =
// the face): high on the brow, swept above the ears, down to the nape.
function hairline(az, style) {
  const keys = style === 'swept'
    ? [[0, 0.5], [0.7, 0.36], [1.45, 0.12], [2.1, -0.3], [Math.PI, -0.58]]
    : [[0, 0.54], [0.7, 0.4], [1.45, 0.06], [2.2, -0.26], [Math.PI, -0.56]];
  const a = Math.abs(az);
  for (let k = 1; k < keys.length; k++) {
    if (a <= keys[k][0]) {
      const t = (a - keys[k - 1][0]) / (keys[k][0] - keys[k - 1][0]);
      return keys[k - 1][1] + (keys[k][1] - keys[k - 1][1]) * (0.5 - 0.5 * Math.cos(t * Math.PI));
    }
  }
  return keys[keys.length - 1][1];
}

// Hair dressed in the fashion of the day. The shell is parametrised about
// the point where the hair is gathered (the chignon high at the back, or
// the queue at the nape), so its strands run from the hairline to there;
// toward the hairline it thins to nothing (alpha in the vertex colour,
// broken up strand by strand in the shader) instead of ending in a cut.
function hairGeometry(style) {
  return geo('hair2-' + style, () => {
    const swept = style === 'swept';
    const pole = (swept ? new THREE.Vector3(0, 0.58, -0.81) : new THREE.Vector3(0, -0.62, -0.78)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), pole);
    const g = new THREE.SphereGeometry(1, 110, 80);
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 4);
    const d = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      d.fromBufferAttribute(p, i).normalize();
      const phi = Math.atan2(d.x, d.z); // around the pole, for the strand bundles
      d.applyQuaternion(q);
      const az = Math.atan2(d.x, d.z);
      let inside = d.y - hairline(az, style);
      if (d.dot(pole) > 0.8) inside = Math.max(inside, 0.2);
      const edge = smooth(0.0, 0.1, inside);
      let off;
      if (inside < -0.02) off = -0.012;
      else {
        const bundles = 0.0011 * Math.sin(phi * 26) + 0.0006 * Math.sin(phi * 61 + 1.3);
        let vol;
        if (swept) {
          // a soft pompadour off the brow, the crown full, the sides drawn tight
          // (dressed high, as the fashion was: a pouf over a cushion)
          vol = 0.004 + 0.026 * smooth(0.2, 0.7, d.y) * smooth(-0.2, 0.7, d.z) + 0.016 * smooth(0.4, 0.95, d.y) + 0.004 * smooth(0.1, -0.7, d.z) * smooth(-0.4, 0.2, d.y);
        } else {
          vol = 0.004 + 0.006 * smooth(0.25, 0.9, d.y) + 0.004 * smooth(0.2, -0.8, d.z);
        }
        off = 0.0009 + (vol + bundles) * smooth(0.0, 0.16, inside);
      }
      const v = headPoint(d, 0.105 + off);
      p.setXYZ(i, v.x, v.y, v.z);
      col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = 1;
      col[i * 4 + 3] = edge;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    g.computeVertexNormals();
    return g;
  });
}

// Brows as hairs, for a bare face: some two hundred short hairs a side, each
// rooted in the skin of the brow and lying along it as brows grow (the inner
// ones rising, the rest running out toward the temple, those at the upper
// and lower edges leaning in onto the line of the brow), lifted a little off
// the skin and back down. An old man's: iron-grey, dark hairs among white,
// a few long wiry ones. In the head's frame (the sculpt's, less the head's
// pivot), on the sculpt's own skin.
function browHairs(H, seed = 7, G = H.geometry) {
  return geo('brows-' + H.key + seed + '-' + G.uuid, () => {
    const P = G.attributes.position, N = G.attributes.normal;
    const e = H.info.eyes;
    const em = [(e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2, (e[0][2] + e[1][2]) / 2];
    // the skin about the brows
    const pts = [];
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i) - 1.64, z = P.getZ(i) - 0.01;
      if (Math.abs(x - em[0]) < 0.08 && y - em[1] > -0.004 && y - em[1] < 0.05 && z > em[2] - 0.035) pts.push([x, y, z, N.getX(i), N.getY(i), N.getZ(i)]);
    }
    // the surface at (x, y): the front-most skin there, its normal
    const R2 = 0.0032 ** 2;
    const surf = (x, y) => {
      let zmax = -1;
      for (const q of pts) if ((q[0] - x) ** 2 + (q[1] - y) ** 2 < R2) zmax = Math.max(zmax, q[2]);
      let w = 0, z = 0;
      const n = new THREE.Vector3();
      for (const q of pts) {
        const d2 = (q[0] - x) ** 2 + (q[1] - y) ** 2;
        if (d2 >= R2 || q[2] < zmax - 0.005) continue;
        const ww = 1 / (d2 + 2e-7);
        w += ww; z += q[2] * ww; n.x += q[3] * ww; n.y += q[4] * ww; n.z += q[5] * ww;
      }
      return w ? { z: z / w, n: n.normalize() } : { z: zmax, n: new THREE.Vector3(0, 0, 1) };
    };
    const rnd = mulberry32(seed * 131 + 9);
    const pos = [], col = [], idx = [];
    const SEG = 5;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 640; k++) {
        const bu = rnd();
        // thick at the inner end, thinning outward
        if (rnd() > 1 - 0.55 * bu) continue;
        const bx = 0.012 + bu * 0.046;
        const by = 0.0175 + 0.0075 * Math.sin(bu * 3.1) - 0.002 * bu;
        const bw = 0.0055 + (0.0024 - 0.0055) * bu;
        const off = (rnd() * 2 - 1) * bw * 0.85;
        const x0 = em[0] + side * bx, y0 = em[1] + by + off;
        // the lie of the hair across the face: up at the inner end, then out
        // along the brow, dipping toward its tail; edge hairs lean inward
        const lat = smooth(0.05, 0.35, bu);
        let dx = side * (0.25 + 0.75 * lat), dy = 1 - lat * 1.15 - 0.2 * bu - (off / bw) * 0.35 * lat;
        const dl = Math.hypot(dx, dy);
        dx /= dl; dy /= dl;
        let L = (0.0055 + 0.004 * rnd()) * (1 - 0.3 * bu);
        if (rnd() < 0.04) L *= 1.7;
        // dark hairs and white
        const tone = rnd() < 0.3 ? 0.16 + 0.1 * rnd() : 0.03 + 0.03 * rnd();
        const base = pos.length / 3;
        const tang = new THREE.Vector3(), sideV = new THREE.Vector3(), pv = new THREE.Vector3();
        for (let j = 0; j <= SEG; j++) {
          const t = j / SEG;
          const x = x0 + dx * L * t, y = y0 + dy * L * t;
          const S = surf(x, y);
          const lift = 0.0002 + 0.0005 * Math.sin(Math.PI * Math.min(1, t * 1.1)) * (0.6 + 0.8 * rnd());
          pv.set(x, y, S.z).addScaledVector(S.n, lift);
          tang.set(dx, dy, 0);
          sideV.crossVectors(S.n, tang).normalize();
          const wdt = 0.00017 * (1 - 0.75 * t);
          pos.push(pv.x - sideV.x * wdt, pv.y - sideV.y * wdt, pv.z - sideV.z * wdt, pv.x + sideV.x * wdt, pv.y + sideV.y * wdt, pv.z + sideV.z * wdt);
          const c = tone * (0.75 + 0.25 * t);
          col.push(c, c * 0.97, c * 0.94, c, c * 0.97, c * 0.94);
          if (j < SEG) {
            const a = base + j * 2;
            idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}

function browMaterial() {
  return cached(matCache, 'brows', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide, envMapIntensity: 0.3 }));
}

// Rolled side curls over the ears, as worn with a queue.
// Dressed high, the same rolls ('buckles') lie higher, along the hairline
// above the ears, and run a little further back.
function sideCurls(style = 'short') {
  const high = style === 'swept';
  return geo('sideCurls-' + style, () => {
    const parts = [];
    for (const side of [-1, 1]) {
      for (let k = 0; k < 2; k++) {
        const pts = [];
        for (let i = 0; i <= 12; i++) {
          const t = i / 12;
          const z = (high ? 0.036 - k * 0.006 : 0.03) - t * (high ? 0.092 : 0.085);
          const y = (high ? 0.03 : 0.008) - k * 0.024 + 0.006 * Math.sin(t * Math.PI);
          const dd = new THREE.Vector3(side * 0.9, y / 0.11, z / 0.1).normalize();
          const hp = headPoint(dd, 0.105);
          pts.push(new THREE.Vector3(hp.x + side * (0.008 + 0.004 * Math.sin(t * Math.PI)), y, z));
        }
        const R0 = 0.0105 - k * 0.0012;
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, R0, 12, false);
        // fat in the middle of the roll, tucked in at its ends
        const tp = tube.attributes.position, tu = tube.attributes.uv;
        const c = new THREE.Vector3(), q = new THREE.Vector3();
        const curve = new THREE.CatmullRomCurve3(pts);
        for (let i = 0; i < tp.count; i++) {
          const t = tu.getX(i);
          curve.getPointAt(Math.min(1, Math.max(0, t)), c);
          q.fromBufferAttribute(tp, i).sub(c);
          q.multiplyScalar(0.35 + 0.65 * Math.pow(Math.sin(Math.PI * t), 0.6));
          tp.setXYZ(i, c.x + q.x, c.y + q.y, c.z + q.z);
        }
        tube.computeVertexNormals();
        parts.push(tube.toNonIndexed());
      }
    }
    return mergeGeometries(parts);
  });
}

// The columns of a hood's grid, placed about the opening (u in 0..1 to an
// angle round it), crowded `D` times over about the centre seam (over the
// crown, beta = pi/2, and down the back of the neck, 3pi/2) so its ridge is
// modelled and not lost between two vertices a centimetre apart.
function hoodColumns(D) {
  const N = 2048, cdf = new Float32Array(N + 1);
  const dens = (b) => 1 + D * (Math.exp(-(((b - Math.PI / 2) / 0.07) ** 2)) + Math.exp(-(((b - 1.5 * Math.PI) / 0.07) ** 2)));
  for (let i = 0; i < N; i++) cdf[i + 1] = cdf[i] + dens(((i + 0.5) / N) * Math.PI * 2);
  for (let i = 0; i <= N; i++) cdf[i] /= cdf[N];
  return (u) => {
    let lo = 0, hi = N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cdf[m] <= u) lo = m; else hi = m; }
    const t = (u - cdf[lo]) / Math.max(1e-9, cdf[hi] - cdf[lo]);
    return ((lo + t) / N) * Math.PI * 2;
  };
}

// The hood's cloth as it falls (only the hood itself, not a veil): taut over
// the crown, where the head carries it, and hanging in folds below the ears
// to the shoulders, the slack of its back point drawn down each side of the
// head in a soft diagonal fold toward the jaw, and the two halves it is cut
// from joined by a seam over the crown and down the back. (p: the point on
// the smooth hood; returns the displacement out from the head, and sets
// `side` to that much more along the horizontal.)
function hoodDrape(p) {
  const a = Math.atan2(p.x, p.z);
  // folds hanging below the ears, deepening down onto the shoulders, a few
  // larger than the rest; leaning forward a little down the sides, where the
  // cloth is drawn round toward the chin
  const hang = smooth(0.07, -0.1, p.y);
  let f = 0.62 * Math.sin(9 * a + 1.3 + 0.9 * Math.sin(2 * a + 0.4) + p.y * 7 * Math.sin(a))
    + 0.3 * Math.sin(4 * a + 2.2 - p.y * 4)
    + 0.16 * Math.sin(17 * a + 0.5 + p.y * 9);
  f = Math.sign(f) * Math.pow(Math.abs(f), 0.75);
  const side = 0.0125 * hang * f * (0.65 + 0.35 * Math.sin(3 * a + 0.8));
  // the drag fold, one a side, from the back point down to the angle of the
  // jaw (not quite the same on each), a ridge with a crease under it
  let r = 0;
  const sx = p.x < 0 ? -1 : 1;
  const z0 = -0.13 + (sx < 0 ? 0.012 : 0), y0 = 0.13, z1 = 0.035, y1 = -0.1 - (sx < 0 ? 0.01 : 0);
  const L = Math.hypot(z1 - z0, y1 - y0), dz = (z1 - z0) / L, dy = (y1 - y0) / L;
  const t = ((p.z - z0) * dz + (p.y - y0) * dy) / L, s = (p.z - z0) * -dy + (p.y - y0) * dz;
  if (t > 0 && t < 1) {
    const w = Math.sin(Math.PI * t) ** 0.7 * smooth(0.045, 0.085, Math.abs(p.x));
    r += 0.0048 * w * (Math.exp(-((s / 0.011) ** 2)) - 0.5 * Math.exp(-(((s + 0.019) / 0.009) ** 2)));
  }
  // the seam: a fine ridge, the cloth puckered a little either side of it
  // (from the brow over the crown and down the back; open under the chin)
  const seam = p.z < 0 ? 1 : smooth(-0.02, 0.06, p.y);
  const ax = Math.abs(p.x);
  r += seam * (0.0012 * Math.exp(-((ax / 0.0022) ** 2)) - 0.0006 * Math.exp(-(((ax - 0.0055) / 0.0025) ** 2)));
  return { r, side };
}

// The black silk coif under a hood or a zendale, round the mask: what
// shows of the head in the gap between the mask's edge and the hood. Lit,
// with a silk's sheen and soft gathers running back over the skull, and
// shaded by the hood over it, darkest under the crown and toward the back.
// (Drawn unlit, as a head nobody would see, it read as a black hole cut
// round the mask.)
function coifSilk() {
  return cached(matCache, 'coifSilk', () => {
    // [albedo, roughness, sheen, gathers' depth (m), shade deep in the hood]
    const K = globalThis.__coifSilk ?? [0.02, 0.4, 0.8, 0.0018, 0.3];
    const m = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(K[0], K[0] * 0.94, K[0] * 1.06), roughness: K[1], metalness: 0,
      sheen: K[2], sheenColor: new THREE.Color(0x3c3a44), sheenRoughness: 0.42, specularIntensity: 0.55,
    });
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = 'varying vec3 vCo;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCo = position;');
      shader.fragmentShader = 'varying vec3 vCo;\n' + shader.fragmentShader
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    // the gathers, as a height over the skull, bent into the normal by its
    // screen derivatives; none over the brow, where it is drawn smooth
    float az = atan( vCo.x, vCo.z ), el = vCo.y / 0.105;
    float ph = az * 7.0 + 1.1 * sin( el * 3.0 + az * 1.3 );
    // (faded where a gather would be finer than a couple of pixels: at the
    // skull's edge they shimmered into a braided cord)
    float h = ${K[3].toFixed(5)} * sin( ph ) * smoothstep( 0.15, 0.6, abs( az ) / 3.1416 + 0.25 * el ) * ( 1.0 - smoothstep( 0.4, 1.2, fwidth( ph ) ) );
    vec3 dpx = dFdx( - vViewPosition ), dpy = dFdy( - vViewPosition );
    vec3 r1 = cross( dpy, normal ), r2 = cross( normal, dpx );
    float det = dot( dpx, r1 );
    vec3 grad = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
    normal = normalize( abs( det ) * normal - grad );
  }`)
        .replace('#include <opaque_fragment>', `outgoingLight *= mix( ${K[4].toFixed(3)}, 1.0, smoothstep( -0.05, 0.07, vCo.z ) ) * ( 1.0 - 0.4 * smoothstep( 0.03, 0.11, vCo.y ) );
  #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'coifSilk';
    return m;
  });
}

// The inside of a hood, seen past the mask: its lining in the hood's own
// dye, lit only as far as light gets in at the opening. Near the lip it
// catches the candles, deeper in it falls to almost nothing, darkest
// under the crown, the cloth gathered in folds that run back from the
// face. (An unlit black ball, it read as a hole cut through the figure.)
function hoodLining(color) {
  return cached(matCache, 'hoodLining-' + color, () => {
    const c = new THREE.Color(color);
    const m = new THREE.MeshStandardMaterial({ color: c.multiplyScalar(0.55), roughness: 0.88, side: THREE.BackSide });
    // [direct light deep in, at the lip, crown shade, bounce, bounce deep in]
    const K = globalThis.__hoodIn ?? [0.12, 0.6, 0.45, 0.05, 0.45];
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = 'varying vec3 vHood;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vHood = position;');
      shader.fragmentShader = 'varying vec3 vHood;\n' + shader.fragmentShader
        .replace('#include <opaque_fragment>', `{
    // (the ball runs from z -0.163 at the back of the head to 0.123 at the
    // face; the opening's lip is near its front)
    float into = smoothstep( -0.17, 0.115, vHood.z );
    float a = atan( vHood.y, vHood.x );
    float fold = 0.5 + 0.5 * sin( a * 9.0 + 1.7 * sin( a * 3.0 + 0.6 ) + vHood.z * 18.0 );
    float crown = 1.0 - ${K[2].toFixed(3)} * smoothstep( 0.02, 0.15, vHood.y );
    outgoingLight *= mix( ${K[0].toFixed(3)}, ${K[1].toFixed(3)}, into * into ) * mix( 0.6, 1.2, fold ) * crown;
    // what gets in at the opening and is thrown about inside, off the
    // lining and the mask: the lamps' light where the hood is, whichever
    // way it faces and unshadowed, a small part of it
    vec3 bounce = vec3( 0.0 );
    #if NUM_POINT_LIGHTS > 0
    for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
      float d = length( pointLights[ i ].position - geometryPosition );
      bounce += pointLights[ i ].color * getDistanceAttenuation( d, pointLights[ i ].distance, pointLights[ i ].decay );
    }
    #endif
    outgoingLight += diffuseColor.rgb * bounce * ${K[3].toFixed(3)} * mix( ${K[4].toFixed(3)}, 1.0, into ) * mix( 0.55, 1.25, fold ) * crown;
  }
  #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'hoodLining';
    return m;
  });
}

function hoodGeometry(R = 0.15, peakAmt = 0.045, key = 'hood', clear = null) {
  // (the robes' hoods and a bauta's silk zendale fall in draped folds, with
  // a flat turned-back hem round the face; smooth, with a rolled rim, the
  // zendale read as a diver's rubber hood)
  const drape = key === 'hood' || key === 'zendale-draped';
  return geo((key === 'hood' ? 'hood-draped' : key) + (clear ? '-' + clear.key : ''), () => {
    // A full mask is tied on over the hood: the hood's lip lies back
    // behind the mask's edge and frames it. (Hung over it, the lip and the
    // cowl under the chin cut across a bauta's lower cheeks in a ragged
    // step, its jutting jaw standing out of the cloth.)
    // (a soft minimum: clamped hard, vertex by vertex, the cloth's edge
    // behind the mask was a sawtooth where the grid crossed the line)
    const SK = globalThis.__hoodSK ?? 0.016;
    const tuck = clear ? (p) => {
      const zm = clear.z(p.x, p.y), h = Math.max(SK - Math.abs(p.z - zm), 0) / SK;
      p.z = Math.min(p.z, zm) - h * h * SK * 0.25;
      return p;
    } : (p) => p;
    const col = drape ? hoodColumns(5) : (u) => u * Math.PI * 2;
    // Spherical coordinates around +z (the face). The opening is the rim t=0,
    // an ellipse, and the cloth runs back over the head to the nape.
    const fn = (u, v) => {
      const beta = col(u); // around the opening
      const gx = 0.98, gy = Math.sin(beta) < 0 ? 0.7 : 0.72; // closing just under the chin
      const g0 = 1 / Math.sqrt((Math.cos(beta) / gx) ** 2 + (Math.sin(beta) / gy) ** 2);
      const gamma = g0 + (Math.PI - g0) * v;
      const d = new THREE.Vector3(Math.sin(gamma) * Math.cos(beta), Math.sin(gamma) * Math.sin(beta), Math.cos(gamma));
      let r = R * (1 + 0.06 * v);
      // a soft peak at the back of the crown
      const peak = d.dot(new THREE.Vector3(0, 0.6, -0.8).normalize());
      r += peakAmt * smooth(0.55, 1, peak);
      const p = d.multiplyScalar(r);
      p.y *= 1.12;
      p.x *= 0.86;
      // drape down onto the shoulders
      const low = smooth(-0.04, -0.2, p.y);
      p.x *= 1 + low * 0.75;
      p.z *= 1 + low * 0.35;
      p.y -= low * 0.06;
      // cowl folds
      const a = Math.atan2(p.x, p.z);
      if (drape) {
        const { r: dr, side } = hoodDrape(p);
        const l = p.length() || 1;
        p.x += (p.x / l) * dr + Math.sin(a) * side;
        p.y += (p.y / l) * dr;
        p.z += (p.z / l) * dr + Math.cos(a) * side;
      } else {
        const f = 0.01 * Math.sin(a * 7 + 1.3) * smooth(-0.02, -0.18, p.y) + 0.005 * Math.sin(a * 13) * smooth(0.0, -0.16, p.y);
        p.x += Math.sin(a) * f;
        p.z += Math.cos(a) * f;
      }
      p.z -= 0.012;
      // below the face the cloth does not tuck in under the jaw: it falls
      // from the chin in front of the throat onto the breast, a cowl
      const under = smooth(-0.1, -0.16, p.y) * smooth(-0.06, 0.04, p.z) * smooth(0.6, 0.95, Math.abs(Math.sin(beta))) * (Math.sin(beta) < 0 ? 1 : 0);
      if (under > 0) {
        const zf = 0.08 + 0.3 * Math.max(0, -p.y - 0.13);
        p.z += (Math.max(p.z, zf) - p.z) * under;
        p.y -= 0.04 * under * v;
      }
      return tuck(p);
    };
    // (the cloth's UVs by the angle round the opening, not by column, so the
    // weave keeps its size across the crowded columns of the seam)
    const shell = gridSurface(fn, drape ? 132 : 72, drape ? 56 : 40, { uvFn: (u, v) => [(col(u) / (Math.PI * 2)) * 3, v * 2] });
    if (!drape) {
      // rolled rim around the opening
      const pts = [];
      for (let i = 0; i < 64; i++) pts.push(fn(i / 64, 0.015));
      const rim = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, 0.011, 8, true);
      return mergeGeometries([shell.toNonIndexed(), rim.toNonIndexed()]);
    }
    // the edge of the opening turned back on itself: a flat fold of the
    // cloth lying on the hood, thin through the cloth and wide along it
    // (a round tube there read as a pipe run round the face), its edge
    // following the folds of the shell beneath
    const RU = 160, ctr = new THREE.Vector3(), tng = new THREE.Vector3(), nrm = new THREE.Vector3(), bk = new THREE.Vector3();
    const rimAt = (u) => fn(((u % 1) + 1) % 1, 0.012);
    const lip = gridSurface((s, t) => {
      const u = t;
      ctr.copy(rimAt(u));
      tng.copy(rimAt(u + 0.5 / RU)).sub(rimAt(u - 0.5 / RU)).normalize();
      // back over the hood, away from the opening, and out from it
      bk.copy(fn(((u % 1) + 1) % 1, 0.06)).sub(ctr);
      bk.addScaledVector(tng, -bk.dot(tng)).normalize();
      nrm.crossVectors(tng, bk).normalize();
      if (nrm.dot(ctr) < 0) nrm.negate();
      const th = s * Math.PI * 2;
      // (thin under the chin, where a bauta's jaw stands out over it)
      const chin = 1 - smooth(0.4, 0.85, -Math.sin(col(u)));
      const w = 0.0145 * chin * (1 + 0.12 * Math.sin(u * Math.PI * 2 * 7 + 0.6)), h = 0.0058 * chin;
      return tuck(ctr.clone()
        .addScaledVector(bk, w * (0.62 + Math.cos(th)) + 0.008 * (1 - chin))
        .addScaledVector(nrm, h * (0.35 + Math.sin(th))));
    }, 12, RU, { uvScale: [0.25, 6] });
    return mergeGeometries([shell.toNonIndexed(), lip.toNonIndexed()]);
  });
}

const TRI = {
  rx: 0.098, rz: 0.11,
  corner: (a) => Math.pow(Math.abs(Math.cos(1.5 * a)), 5),
  R: (a) => 0.142 + 0.07 * TRI.corner(a),
  H: (a) => 0.078 - 0.04 * TRI.corner(a),
};
function tricornPoint(a, v) {
  const s = Math.sin(a), c = Math.cos(a);
  const r0 = 1 / Math.sqrt((s / TRI.rx) ** 2 + (c / TRI.rz) ** 2);
  const R = Math.max(r0 + 0.012, TRI.R(a));
  const t = v * Math.PI / 2;
  const r = r0 + (R - r0) * Math.pow(Math.sin(t), 0.7);
  const y = TRI.H(a) * (1 - Math.cos(t)) + 0.006 * Math.sin(t * 2);
  return new THREE.Vector3(s * r, y, c * r);
}

function tricornGeometry() {
  return geo('tricorn', () => {
    const crown = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5);
    crown.scale(TRI.rx, 0.105, TRI.rz);
    // a soft dent along the top
    const p = crown.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      p.setY(i, y - 0.012 * gauss(x / 0.03, 0) * smooth(0.06, 0.1, y));
    }
    crown.computeVertexNormals();
    const brim = gridSurface((u, v) => tricornPoint(u * Math.PI * 2, v), 144, 10, { uvScale: [3, 1] });
    return mergeGeometries([crown.toNonIndexed(), brim.toNonIndexed()]);
  });
}

function tricornTrim() {
  return geo('tricornTrim', () => {
    const pts = [];
    for (let i = 0; i < 144; i++) pts.push(tricornPoint((i / 144) * Math.PI * 2, 1));
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 288, 0.0045, 6, true);
  });
}

// ---------------------------------------------------------------- masks

// Face relief in metres, x right, y up (0 = eye line), returns depth toward +z.
// The surface a mask rests on, sampled from the sculpted face's frontal
// depth (hollows bridged, swollen a few millimetres: paint_skin.py)
function faceGrid(H, x, y) {
  const d = H.info.depth, g = H.face;
  const fx = Math.min(d.nx - 1.001, Math.max(0, (x - d.x0) / d.step));
  const fy = Math.min(d.ny - 1.001, Math.max(0, (y - d.y0) / d.step));
  const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
  const at = (a, b) => g[b * d.nx + a];
  return (at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - ty) + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * ty;
}

function faceRelief(x, y, type, H = null) {
  if (H) {
    // (the masks are hung 4 mm above the head's origin)
    let z = faceGrid(H, x, y + 0.004);
    if (type === 'bauta') z += 0.03 * smooth(-0.035, -0.13, y) * gauss(x / 0.07, 0);
    return z;
  }
  const ax = Math.abs(x);
  let z = 0.112 * Math.sqrt(Math.max(0, 1 - (x / 0.092) ** 2)) - 0.02 * smooth(0.05, 0.085, ax) - 0.014 * ((y - 0.01) / 0.1) ** 2;
  z += 0.008 * gauss(x / 0.06, (y - 0.065) / 0.045); // forehead
  z += 0.006 * gauss((ax - 0.034) / 0.028, (y - 0.022) / 0.011); // brow ridge
  z -= 0.011 * gauss((ax - 0.034) / 0.02, (y - 0.002) / 0.015); // eye socket
  z += 0.006 * gauss((ax - 0.046) / 0.024, (y + 0.026) / 0.02); // cheekbone
  z += (type === 'bauta' ? -0.004 : 0.003) * gauss((ax - 0.042) / 0.022, (y + 0.058) / 0.024); // cheek: hollow on a mask, full on a face
  // nose: bridge rising to the tip, nostrils either side
  const bridge = smooth(0.02, -0.044, y) * (1 - smooth(-0.046, -0.058, y));
  z += (0.006 + 0.021 * bridge) * gauss(x / (0.009 + 0.006 * bridge), 0) * smooth(0.035, 0.012, y);
  z += 0.007 * gauss((ax - 0.013) / 0.007, (y + 0.05) / 0.008);
  if (type === 'bauta') {
    // the bauta's jutting, mouthless jaw
    z += 0.034 * smooth(-0.035, -0.13, y) * gauss(x / 0.07, 0);
  } else {
    z += 0.005 * gauss(x / 0.024, (y + 0.075) / 0.006); // upper lip
    z += 0.0055 * gauss(x / 0.021, (y + 0.088) / 0.007); // lower lip
    z -= 0.003 * gauss(x / 0.02, (y + 0.081) / 0.0016); // mouth line
    z += 0.008 * gauss(x / 0.024, (y + 0.112) / 0.014); // chin
  }
  return z;
}

const MASK_KIND = {
  volto: 'full', player: 'full', gold: 'full', bauta: 'bauta', sentinel: 'full', red: 'full', scholar: 'full',
  colombina: 'half', feather: 'half', silver: 'half', gm: 'full', plague: 'upper', sleeper: 'full',
};

// A full mask's outline as its half-width at a height (maskOutline's),
// with its top and bottom
function maskSpan(kind) {
  const top = 0.105, bottom = kind === 'bauta' ? -0.15 : kind === 'upper' ? -0.06 : -0.126;
  const w = (y) => {
    if (kind === 'bauta') return y < -0.02 ? 0.078 * (1 - 0.25 * smooth(-0.02, -0.15, y)) : 0.076 * Math.sqrt(Math.max(0, 1 - ((y + 0.02) / 0.125) ** 2));
    if (kind === 'upper') return 0.076 * Math.sqrt(Math.max(0, 1 - ((y - 0.02) / 0.09) ** 2)) * (y < -0.03 ? 0.85 : 1);
    const t = (y - (top + bottom) / 2) / ((top - bottom) / 2);
    return 0.078 * Math.sqrt(Math.max(0, 1 - t * t));
  };
  return { top, bottom, w };
}

function maskOutline(kind) {
  const s = new THREE.Shape();
  if (kind === 'half') {
    s.moveTo(-0.1, 0.058);
    s.bezierCurveTo(-0.075, 0.05, -0.04, 0.052, -0.012, 0.04);
    s.quadraticCurveTo(0, 0.034, 0.012, 0.04);
    s.bezierCurveTo(0.04, 0.052, 0.075, 0.05, 0.1, 0.058);
    s.bezierCurveTo(0.09, 0.02, 0.075, -0.018, 0.05, -0.03);
    s.quadraticCurveTo(0.028, -0.04, 0.014, -0.03);
    s.quadraticCurveTo(0.004, -0.02, 0, -0.022);
    s.quadraticCurveTo(-0.004, -0.02, -0.014, -0.03);
    s.quadraticCurveTo(-0.028, -0.04, -0.05, -0.03);
    s.bezierCurveTo(-0.075, -0.018, -0.09, 0.02, -0.1, 0.058);
    return s;
  }
  const top = 0.105, bottom = kind === 'bauta' ? -0.15 : kind === 'upper' ? -0.06 : -0.126;
  const pts = [];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const y = top - (top - bottom) * (i / N);
    const t = (y - (top + bottom) / 2) / ((top - bottom) / 2);
    let w = 0.078 * Math.sqrt(Math.max(0, 1 - t * t));
    if (kind === 'bauta') w = y < -0.02 ? 0.078 * (1 - 0.25 * smooth(-0.02, -0.15, y)) : 0.076 * Math.sqrt(Math.max(0, 1 - ((y + 0.02) / 0.125) ** 2));
    if (kind === 'upper') w = 0.076 * Math.sqrt(Math.max(0, 1 - ((y - 0.02) / 0.09) ** 2)) * (y < -0.03 ? 0.85 : 1);
    pts.push(new THREE.Vector2(w, y));
  }
  s.moveTo(0, top);
  for (const p of pts) s.lineTo(p.x, p.y);
  if (kind === 'bauta') s.lineTo(0, bottom - 0.006);
  for (let i = pts.length - 1; i >= 0; i--) s.lineTo(-pts[i].x, pts[i].y);
  s.closePath();
  return s;
}

function eyeHole(side) {
  const h = new THREE.Path();
  const cx = side * 0.034, cy = 0.002;
  for (let i = 0; i <= 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    const outer = Math.cos(t) * side > 0 ? 1 : 0;
    const x = cx + Math.cos(t) * 0.0175;
    const y = cy + Math.sin(t) * 0.0085 * (1 - 0.25 * Math.abs(Math.cos(t))) + outer * 0.003 * Math.abs(Math.cos(t));
    if (i === 0) h.moveTo(x, y);
    else h.lineTo(x, y);
  }
  return h;
}

// Where a mask lies on the face, seen from the front, for the skin's contact
// shade round it (humanSkin): R the signed distance to the mask's edge,
// outside positive (the eye holes are outside), 0.5 at the edge and 0.04 m
// to the whole range; G the face's own depth there, 0.14 m to the range,
// so that only the face under the mask is shaded and not the ear or the
// back of the head. A half mask's wings as they wrap round the temples.
// (A mask stands a few millimetres off the skin on its padding, and the
// light of the room cannot get in under its edge: a dark line round it and
// in the corners of the eye holes. Far too fine for the shadow maps, and
// without it every mask sat on the face like a sticker.)
const MASK_BOX = new THREE.Vector4(-0.13, -0.19, 0.26, 0.34);
function maskShadeMap(H, type, bare = false) {
  const wraps = maskWraps(type, H, bare);
  return cached(matCache, 'masksd-' + H.key + '-' + type + (wraps ? '-wrap' : ''), () => {
    const kind = MASK_KIND[type] || 'full';
    const shape = maskOutline(kind);
    if (type !== 'sleeper') shape.holes.push(eyeHole(-1), eyeHole(1));
    const { shape: outer, holes } = shape.extractPoints(48);
    const W = kind === 'half' || wraps ? headWrap(H, wraps) : null, X0 = 0.042;
    const place = (v) => {
      if (!W || Math.abs(v.x) <= X0 - 0.012) return [v.x, v.y];
      const [wx] = W.at(wrapX(kind, v.x, X0), v.y + 0.004, 0.0062, X0);
      const k = smooth(X0 - 0.012, X0 + 0.01, Math.abs(v.x));
      return [v.x + (wx - v.x) * k, v.y];
    };
    const loops = [outer, ...holes].map((l) => l.map(place));
    const inside = (l, x, y) => {
      let c = false;
      for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
        const [xi, yi] = l[i], [xj, yj] = l[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    const NX = 104, NY = 136, B = MASK_BOX;
    const data = new Uint8Array(NX * NY * 4);
    for (let j = 0; j < NY; j++) {
      for (let i = 0; i < NX; i++) {
        const x = B.x + ((i + 0.5) / NX) * B.z, y = B.y + ((j + 0.5) / NY) * B.w;
        let d = Infinity;
        for (const l of loops) {
          for (let a = 0, b = l.length - 1; a < l.length; b = a++) {
            const [ax, ay] = l[b], [bx, by] = l[a];
            const ex = bx - ax, ey = by - ay;
            const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
            d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t));
          }
        }
        const sd = inside(loops[0], x, y) && !loops.slice(1).some((l) => inside(l, x, y)) ? -d : d;
        const k = (j * NX + i) * 4;
        data[k] = Math.round(255 * Math.max(0, Math.min(1, 0.5 + sd / 0.04)));
        data[k + 1] = Math.round(255 * Math.max(0, Math.min(1, faceGrid(H, x, y + 0.004) / 0.14)));
        data[k + 3] = 255;
      }
    }
    const t = new THREE.DataTexture(data, NX, NY);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  });
}

// The sculpted head with its hair, as a radius about an upright axis for
// each height and bearing (the ears left out): what a half mask's wings
// lie round, out over the temples and the hair. Each row of it is walked
// outward from the front so that a point of the mask can be laid at a
// length along the surface rather than projected onto it.
const WRAP_ZC = 0.035, WRAP_NA = 192, WRAP_NY = 72, WRAP_Y0 = -0.16, WRAP_DY = 0.32 / WRAP_NY;
function headWrap(H, soft = false) {
  const key = soft ? 'wrapSoft' : 'wrap';
  if (H[key]) return H[key];
  const R = new Float32Array(WRAP_NA * WRAP_NY);
  const add = (x, y, z) => {
    if (y < WRAP_Y0 || y >= WRAP_Y0 + 0.32) return;
    // the ears stand off the skull's side
    if (Math.abs(x) > 0.0855 && y > -0.085 && y < 0.055 && z > -0.04 && z < 0.085) return;
    const r = Math.hypot(x, z - WRAP_ZC);
    const a = Math.atan2(x, z - WRAP_ZC);
    const i = Math.floor(((a + Math.PI) / (2 * Math.PI)) * WRAP_NA) % WRAP_NA;
    const j = Math.floor((y - WRAP_Y0) / WRAP_DY);
    const k = j * WRAP_NA + i;
    if (r > R[k]) R[k] = r;
  };
  const P = H.geometry.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const y = P.getY(i) - 1.64;
    if (y > -0.14) add(P.getX(i), y, P.getZ(i) - 0.01);
  }
  // the combed hair over the skull (not the chignon's locks)
  const HP = H.hair.attributes.position, idx = H.hair.index, shell = H.hair.groups.length > 1 ? H.hair.groups[0].count : 0;
  for (let k = 0; k < shell; k++) { const i = idx.getX(k); add(HP.getX(i), HP.getY(i), HP.getZ(i)); }
  // fill the gaps from their neighbours, then soften (never inside the head)
  for (let it = 0; it < 60; it++) {
    let empty = 0;
    const N = R.slice();
    for (let j = 0; j < WRAP_NY; j++) for (let i = 0; i < WRAP_NA; i++) {
      const k = j * WRAP_NA + i;
      if (R[k]) continue;
      let s = 0, c = 0;
      for (const [dj, di] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const jj = j + dj; if (jj < 0 || jj >= WRAP_NY) continue;
        const v = R[jj * WRAP_NA + ((i + di + WRAP_NA) % WRAP_NA)];
        if (v) { s += v; c++; }
      }
      if (c) N[k] = s / c; else empty++;
    }
    R.set(N);
    if (!empty) break;
  }
  const raw = R.slice();
  const pass = (f) => {
    const N = R.slice();
    for (let j = 0; j < WRAP_NY; j++) for (let i = 0; i < WRAP_NA; i++) {
      const at = (jj, ii) => R[Math.min(WRAP_NY - 1, Math.max(0, jj)) * WRAP_NA + ((ii + WRAP_NA) % WRAP_NA)];
      N[j * WRAP_NA + i] = f(at, j, i);
    }
    R.set(N);
  };
  const blur = (at, j, i) => 0.4 * at(j, i) + 0.15 * (at(j + 1, i) + at(j - 1, i) + at(j, i + 1) + at(j, i - 1));
  if (soft) {
    // (for a full mask's board, laid over the cheeks in one sweep: the
    // envelope of the sculpt's points, then well smoothed. Kept to the
    // highest point of each cell, as the wings are, the rows came out
    // ragged, and the board laid along them crumpled like paper.)
    const [nd, nb] = globalThis.__wrapSoft ?? [2, 10];
    for (let it = 0; it < nd; it++) pass((at, j, i) => Math.max(at(j, i), at(j + 1, i), at(j - 1, i), at(j, i + 1), at(j, i - 1)));
    for (let it = 0; it < nb; it++) pass(blur);
  } else {
    for (let it = 0; it < 4; it++) pass(blur);
    for (let k = 0; k < R.length; k++) R[k] = Math.max(R[k], raw[k]);
  }
  const radius = (a, y) => {
    const fa = ((a + Math.PI) / (2 * Math.PI)) * WRAP_NA - 0.5, fy = Math.min(WRAP_NY - 1.001, Math.max(0, (y - WRAP_Y0) / WRAP_DY - 0.5));
    const i0 = Math.floor(fa), ta = fa - i0, j0 = Math.floor(fy), ty = fy - j0;
    const at = (j, i) => R[j * WRAP_NA + ((i % WRAP_NA) + WRAP_NA) % WRAP_NA];
    return (at(j0, i0) * (1 - ta) + at(j0, i0 + 1) * ta) * (1 - ty) + (at(j0 + 1, i0) * (1 - ta) + at(j0 + 1, i0 + 1) * ta) * ty;
  };
  // A point at x (signed, across the face as the flat outline has it) and
  // height y, `lift` off the surface: projected straight on as far as x0,
  // then laid along the surface by length from there.
  const at = (x, y, lift, x0) => {
    const sd = Math.sign(x) || 1, ax = Math.abs(x);
    const pt = (a) => { const r = radius(sd * a, y); return [sd * r * Math.sin(a), r * Math.cos(a) + WRAP_ZC]; };
    // the bearing at which the surface is x0 across
    let a = 0, q = pt(0);
    const da = 0.004;
    while (a < 1.4 && Math.abs(q[0]) < x0) { a += da; q = pt(a); }
    let s = ax - x0;
    while (s > 0 && a < Math.PI - 0.002) {
      const n = pt(a + da);
      const l = Math.hypot(n[0] - q[0], n[1] - q[1]);
      if (l >= s) { const t = s / l; q = [q[0] + (n[0] - q[0]) * t, q[1] + (n[1] - q[1]) * t]; a += da * t; s = 0; break; }
      s -= l; a += da; q = n;
    }
    // outward, square to the surface in plan
    const b = pt(a + 0.01), f = pt(a - 0.01);
    let nx = -(b[1] - f[1]), nz = b[0] - f[0];
    if (sd < 0) { nx = -nx; nz = -nz; }
    const nl = Math.hypot(nx, nz) || 1;
    return [q[0] + (nx / nl) * lift, q[1] + (nz / nl) * lift, a];
  };
  return (H[key] = { radius, at });
}

// A half mask's ties: a black silk ribbon from each wing, over the ear and
// round the hair to the back of the head, tied there in a bow with its ends
// hanging. In the mask's frame (hung 4 mm above the head's origin).
// A bow's two loops either side of its knot at `knot`, the ribbon `s`
// times a mask tie's: each loop the ribbon carried out from the knot on the
// outside, folded round at its end about the ribbon's own width, and
// brought back on the inside: its face toward whoever stands behind (-z),
// gathered narrow at the knot and fanning out to the fold, standing a
// little off what it is tied on (a loop drawn as a flat ring round an open
// middle read as a paper cut-out, and as a squashed ball, black plastic).
// `strip(pts, side, nrm, width)` lays each down.
function bowLoops(knot, s, strip) {
  for (const sd of [-1, 1]) {
    const pts = [], nrm = [], side = [], wid = [];
    const L = (sd < 0 ? 0.029 : 0.031) * s, D = 0.0075 * s;
    for (let k = 0; k <= 32; k++) {
      const t = (k / 32) * Math.PI * 2;
      const u = 0.5 - 0.5 * Math.cos(t);
      // (out on the outer layer, back on the inner; drooping a little
      // toward the fold, the outer layer the higher)
      const lx = sd * L * u;
      const lz = (-0.0012 - 0.0045 * u) * s - D * 0.5 * Math.sin(t) * (0.6 + 0.4 * u);
      const ly = (-0.004 * u * u + 0.0012 * Math.sin(t)) * s;
      pts.push(knot.clone().add(new THREE.Vector3(lx, ly, lz)));
      // the width upright, leaning with the loop's droop
      side.push(new THREE.Vector3(-sd * 0.25 * u, 1, 0.15 * Math.sin(t)).normalize());
      wid.push(0.0085 * s * (0.55 + 0.75 * Math.pow(u, 0.7)));
    }
    for (let k = 0; k < pts.length; k++) {
      const tg = pts[Math.min(pts.length - 1, k + 1)].clone().sub(pts[Math.max(0, k - 1)]).normalize();
      const n = new THREE.Vector3().crossVectors(side[k], tg).normalize();
      // (facing out, away from the hair, on both layers: the material is
      // two-sided and lights whichever face is seen)
      if (n.z > 0) n.negate();
      nrm.push(n);
    }
    strip(pts, side, nrm, (t) => wid[Math.round(t * 32)]);
  }
}

// A flat strip along pts, its width across `side` (unit vectors), its face
// toward nrm; `width` a number or a function of the share of the way along.
function ribbonStrip(pts, side, nrm, width) {
  const pos = [], nor = [], uv = [], idx = [];
  let len = 0;
  for (let k = 0; k < pts.length; k++) {
    if (k) len += pts[k].distanceTo(pts[k - 1]);
    const w = typeof width === 'function' ? width(k / (pts.length - 1)) : width;
    for (const sd of [-0.5, 0.5]) {
      const p = pts[k].clone().addScaledVector(side[k], sd * w);
      pos.push(p.x, p.y, p.z); nor.push(nrm[k].x, nrm[k].y, nrm[k].z); uv.push(len / 0.02, sd + 0.5);
    }
    if (k) { const a = 2 * k - 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// Black silk ribbon, a mask's ties and a bag wig's bow and bag: a satin
// whose folds catch the light along them
// (velvet at full sheen caught every lamp along its length, a silver band
// across dark hair, and at less it was a flat black cut-out; at a satin
// gown's gloss the narrow band read as a steel hoop round the head; and
// the gowns' woven relief, a tile to a few millimetres, drew the narrow
// ends as twisted cord: spread out here past seeing)
function blackRibbon() {
  return cached(matCache, 'maskTie', () => {
    const m = Object.assign(cloneMat(fabric(0x0d0c10, 'satin')), {
      side: THREE.DoubleSide, roughness: 0.42, specularIntensity: 0.45, envMapIntensity: 0.3, anisotropy: 0.5,
    });
    m.specularColor = new THREE.Color(0x8a8794);
    if (m.normalMap) { m.normalMap = m.normalMap.clone(); m.normalMap.repeat.set(0.04, 0.04); m.normalMap.needsUpdate = true; }
    return m;
  });
}

function maskRibbon(H) {
  return geo('maskRibbon-' + H.key, () => {
    const W = headWrap(H), X0 = 0.042, Y = 0.004;
    const parts = [];
    // a flat strip along pts, its width across `side` (unit vectors), its face toward nrm
    const strip = (pts, side, nrm, width) => {
      const pos = [], nor = [], uv = [], idx = [];
      let len = 0;
      for (let k = 0; k < pts.length; k++) {
        if (k) len += pts[k].distanceTo(pts[k - 1]);
        const w = typeof width === 'function' ? width(k / (pts.length - 1)) : width;
        for (const sd of [-0.5, 0.5]) {
          const p = pts[k].clone().addScaledVector(side[k], sd * w);
          // (a ribbon drawn tight over the hair is never a flat board: it
          // rounds over the strands under it and its edges sink into them,
          // so its gloss is a narrow line down it, not a grey band the
          // width of it)
          const n = nrm[k].clone().addScaledVector(side[k], sd * 1.1).normalize();
          pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(len / 0.02, sd + 0.5);
        }
        if (k) { const a = 2 * k - 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      parts.push(g);
    };
    // the band: from under each wing's tip back round the head, riding a
    // little higher over the ears and settling under the chignon behind
    const hy = (a) => 0.046 + 0.018 * smooth(0.9, 1.45, a) - 0.02 * smooth(1.9, 2.9, a);
    let back = null;
    for (const sd of [-1, 1]) {
      const pts = [], nrm = [], side = [];
      let a = 1.0;
      for (let x = 0.088; x < 0.5 && a < Math.PI - 0.01; x += 0.003) {
        let y = hy(a), q;
        for (let it = 0; it < 2; it++) { q = W.at(sd * x, y + Y, 0.0046, X0); y = hy(q[2]); }
        a = q[2];
        pts.push(new THREE.Vector3(q[0], y, q[1]));
      }
      for (let k = 0; k < pts.length; k++) {
        const t = pts[Math.min(pts.length - 1, k + 1)].clone().sub(pts[Math.max(0, k - 1)]).normalize();
        const out = new THREE.Vector3(pts[k].x, 0, pts[k].z - WRAP_ZC).normalize();
        const b = new THREE.Vector3().crossVectors(out, t).normalize();
        side.push(b); nrm.push(new THREE.Vector3().crossVectors(t, b).normalize());
      }
      strip(pts, side, nrm, 0.0085);
      back = pts[pts.length - 1];
    }
    // the bow: two loops either side of a knot, and the two ends hanging.
    // Each loop is the ribbon carried out from the knot on the outside,
    // folded round at its end about the ribbon's own width, and brought
    // back on the inside against the hair: its face toward whoever stands
    // behind, gathered narrow at the knot and fanning out to the fold,
    // standing a little off the hair there (a loop drawn as a flat ring
    // round an open middle read as a paper cut-out).
    const knot = new THREE.Vector3(0, back.y, back.z - 0.003);
    bowLoops(knot, 1, strip);
    // the knot: the ribbon wrapped once round the gathered middle
    const kn = new THREE.SphereGeometry(0.0055, 14, 10).scale(0.9, 1.05, 0.75);
    kn.translate(knot.x, knot.y, knot.z - 0.0035);
    const m = mergeGeometries(parts.map((g) => g.toNonIndexed()).concat([kn.toNonIndexed()]));
    m.computeBoundingSphere();
    // the two ends hang from the knot on their own (maskRibbonTail), so
    // that they swing as the head turns and the wearer walks
    m.userData.knot = [knot.x, knot.y, knot.z];
    return m;
  });
}

// One end of a half mask's ribbon, falling from the knot of its bow (the
// origin) down the back of the head and a little away from it, its end cut
// in a V; `sd` the side it hangs to.
function maskRibbonTail(sd) {
  return geo('maskRibbonTail' + sd, () => {
    const N = 16, pos = [], nor = [], uv = [], idx = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const c = new THREE.Vector3(sd * (0.004 + 0.012 * t), -0.075 * t, -0.004 - 0.012 * t * t);
      const n = new THREE.Vector3(sd * 0.25, 0.1, -1).normalize();
      const side = new THREE.Vector3(1, 0.12 * sd, 0).normalize();
      const w = 0.0085 * (1 - 0.15 * t);
      for (const e of [-0.5, 0.5]) {
        // the V cut into the end
        const notch = k === N ? 0.005 * (0.5 - Math.abs(e)) * 2 : 0;
        const p = c.clone().addScaledVector(side, e * w);
        p.y += notch;
        pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(t * 3.75, e + 0.5);
      }
      if (k) { const a = 2 * k - 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  });
}

// The mask's board, flat, before it is pressed to the face: the outline
// with its eye holes, its faces triangulated over an even net of points
// (Delaunay, the outlines walked in steps finer than the net so that every
// edge of them is one of the triangulation's) and its edge rounded front and
// back. (Extruded and then cut up by halving long edges, it came out in
// slivers, and its neighbours were halved differently: once the relief was
// pressed in, the seams opened and the slivers caught the light as streaks
// across the eyes and down the nose, on the gilt masks like scratches.)
function maskBoard(shape, depth, bt, bs, h) {
  const ex = shape.extractPoints(18);
  const area = (L) => { let a = 0; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; a += p.x * q.y - q.x * p.y; } return a / 2; };
  // each loop closed, its long segments divided, its doubled points dropped;
  // the outline anticlockwise and the holes clockwise, so that the outward
  // side of the material is on the right of the way round
  const loop = (L, ccw) => {
    let Q = L.map((v) => [v.x, v.y]);
    if (Q.length > 1 && Math.hypot(Q[0][0] - Q[Q.length - 1][0], Q[0][1] - Q[Q.length - 1][1]) < 1e-7) Q.pop();
    if ((area(L) > 0) !== ccw) Q.reverse();
    const out = [];
    for (let i = 0; i < Q.length; i++) {
      const a = Q[i], b = Q[(i + 1) % Q.length];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (0.55 * h)));
      for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    return out.filter((v, i) => { const w = out[(i + 1) % out.length]; return Math.hypot(w[0] - v[0], w[1] - v[1]) > 0.08 * h; });
  };
  const loops = [loop(ex.shape, true), ...ex.holes.map((H) => loop(H, false))];
  const pip = (L, x, y) => {
    let c = false;
    for (let i = 0, j = L.length - 1; i < L.length; j = i++) {
      const [xi, yi] = L[i], [xj, yj] = L[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const inside = (x, y) => pip(loops[0], x, y) && !loops.slice(1).some((L) => pip(L, x, y));
  const segDist = (x, y) => {
    let d = 1e9;
    for (const L of loops) for (let i = 0; i < L.length; i++) {
      const [ax, ay] = L[i], [bx, by] = L[(i + 1) % L.length];
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      d = Math.min(d, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    return d;
  };
  // the points: the outlines', then a triangular net over the inside, kept
  // clear of the outlines (jittered a little, so that no four are cocircular)
  const P = [];
  for (const L of loops) for (const v of L) P.push(v);
  const rnd = mulberry32(911);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const dy = h * 0.866;
  for (let j = 0, y = y0 + dy * 0.5; y < y1; j++, y += dy) {
    for (let x = x0 + (j % 2 ? h * 0.5 : 0); x < x1; x += h) {
      const px = x + (rnd() - 0.5) * 0.12 * h, py = y + (rnd() - 0.5) * 0.12 * h;
      if (inside(px, py) && segDist(px, py) > 0.6 * h) P.push([px, py]);
    }
  }
  // Bowyer-Watson
  const N = P.length;
  const S = Math.max(x1 - x0, y1 - y0) * 20, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  P.push([mx - S, my - S], [mx + S, my - S], [mx, my + S]);
  const circ = (a, b, c) => {
    const [ax, ay] = P[a], [bx, by] = P[b], [cx, cy] = P[c];
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
    return [a, b, c, ux, uy, (ax - ux) ** 2 + (ay - uy) ** 2];
  };
  let T = [circ(N, N + 1, N + 2)];
  for (let i = 0; i < N; i++) {
    const [px, py] = P[i];
    const keep = [], edges = new Map();
    for (const t of T) {
      if ((px - t[3]) ** 2 + (py - t[4]) ** 2 < t[5]) {
        for (const [u, v] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
          const k = u < v ? u + ',' + v : v + ',' + u;
          if (edges.has(k)) edges.delete(k); else edges.set(k, [u, v]);
        }
      } else keep.push(t);
    }
    for (const [u, v] of edges.values()) keep.push(circ(u, v, i));
    T = keep;
  }
  // the triangles of the board itself, each turned to face forward
  const tri = [];
  for (const t of T) {
    if (t[0] >= N || t[1] >= N || t[2] >= N) continue;
    const [a, b, c] = t;
    if (!inside((P[a][0] + P[b][0] + P[c][0]) / 3, (P[a][1] + P[b][1] + P[c][1]) / 3)) continue;
    const cr = (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]);
    tri.push(cr > 0 ? [a, b, c] : [a, c, b]);
  }
  // front and back faces, then the rounded edge round each outline: a
  // quarter round off the front, the side standing a little proud of the
  // outline (bs), a quarter round on to the back
  const pos = [], idx = [];
  const vert = (x, y, z) => (pos.push(x, y, z), pos.length / 3 - 1);
  const front = P.slice(0, N).map(([x, y]) => vert(x, y, depth + bt));
  const back = P.slice(0, N).map(([x, y]) => vert(x, y, -bt));
  for (const [a, b, c] of tri) { idx.push(front[a], front[b], front[c]); idx.push(back[a], back[c], back[b]); }
  const SEG = 2, prof = [];
  for (let j = 0; j <= SEG; j++) { const t = (j / SEG) * Math.PI / 2; prof.push([bs * Math.sin(t), depth + bt * Math.cos(t)]); }
  for (let j = SEG; j >= 0; j--) { const t = (j / SEG) * Math.PI / 2; prof.push([bs * Math.sin(t), -bt * Math.cos(t)]); }
  let base = 0;
  for (const L of loops) {
    const n = L.length, ring = [];
    for (let i = 0; i < n; i++) {
      const a = L[(i - 1 + n) % n], b = L[i], c = L[(i + 1) % n];
      // outward: the right of the way round, averaged over the two sides
      let nx = (b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]) + (c[1] - b[1]) / Math.hypot(c[0] - b[0], c[1] - b[1]);
      let ny = -(b[0] - a[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]) - (c[0] - b[0]) / Math.hypot(c[0] - b[0], c[1] - b[1]);
      const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
      ring.push(prof.map(([o, z], j) => j === 0 ? front[base + i] : j === prof.length - 1 ? back[base + i] : vert(b[0] + nx * o, b[1] + ny * o, z)));
    }
    for (let i = 0; i < n; i++) {
      const A = ring[i], B = ring[(i + 1) % n];
      for (let j = 0; j < prof.length - 1; j++) idx.push(A[j], A[j + 1], B[j], B[j], A[j + 1], B[j + 1]);
    }
    base += n;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

// A full mask on a bare head is laid round the cheeks and the jaw as far
// as its outline reaches, as the half masks' wings are round the temples,
// each point at a length along the surface from where the face turns
// (that length stretched, the face rounding away faster than the flat
// board widens, so that from the front it still covers the cheek to its
// side). Projected straight back, as it was, its sides stood off the
// cheek: in profile a plate a finger's breadth from the face, and from
// behind its white inside showed past the jaw as a slab. (Under a hood or
// a veil the cloth covers its sides, and the hood is cut to the flat
// mask's edge: there it stays as it was.)
const FULL_WRAP = () => globalThis.__fullWrap ?? 1.25;
function maskWraps(type, H, bare) {
  return !!H && bare && (MASK_KIND[type] || 'full') === 'full' && FULL_WRAP() > 0;
}
// the length along the wrap for the flat outline's x
function wrapX(kind, x, X0) {
  const ax = Math.abs(x);
  return kind === 'full' && ax > X0 ? Math.sign(x) * (X0 + (ax - X0) * FULL_WRAP()) : x;
}

function maskGeometry(type, H = null, bare = false) {
  const wraps = maskWraps(type, H, bare);
  return geo('mask-' + type + (H ? '-' + H.key : '') + (wraps ? '-wrap' : ''), () => {
    const kind = MASK_KIND[type] || 'full';
    const depth = 0.0028;
    // (the flat board is the same for every mask of a cut: triangulated
    // once for each, then pressed to each face)
    const holes = type !== 'sleeper';
    let g = geo('maskboard-' + kind + (holes ? '' : '-closed'), () => {
      const shape = maskOutline(kind);
      if (holes) shape.holes.push(eyeHole(-1), eyeHole(1));
      return maskBoard(shape, depth, 0.0012, 0.0011, 0.0042);
    }).clone();
    const p = g.attributes.position;
    // a half mask's wings wrap back round the temples, over the hair, and a
    // full mask's sides round the cheeks
    const W = (kind === 'half' || wraps) && H ? headWrap(H, wraps) : null, X0 = 0.042;
    // An old painted mask is antiqued: the grime of hands and candle smoke
    // works into its hollows (the eye sockets, beside the nose, under the
    // brow and the bauta's jaw) and is rubbed off its ridges, so even in a
    // flat light its form reads, where a clean one read as moulded plastic.
    // How far each point lies below the relief about it, a centimetre or
    // so round, umber in the vertex colours.
    const col = new Float32Array(p.count * 3);
    const RINGS = [[0.007, 0.5], [0.015, 0.5]];
    const cavity = (x, y) => {
      const z0 = faceRelief(x, y, type, H);
      let c = 0;
      for (const [r, w] of RINGS) {
        let m = 0;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          m += faceRelief(x + r * Math.cos(a), y + r * Math.sin(a), type, H);
        }
        c += w * (m / 8 - z0);
      }
      return c;
    };
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      {
        const cav = smooth(0.0004, 0.0034, cavity(x, y)) * 0.8;
        col[i * 3] = 1 - cav * 0.5;
        col[i * 3 + 1] = 1 - cav * 0.6;
        col[i * 3 + 2] = 1 - cav * 0.7;
      }
      // the flared corners of a half mask wrap back round the temples into the hair
      const wrap = kind === 'half' && !H ? 25 * Math.max(0, Math.abs(x) - 0.06) ** 2 : 0;
      const zf = faceRelief(x, y, type, H) + 0.004 + (z - depth) - wrap;
      if (W && Math.abs(x) > X0 - 0.012) {
        // from the face's own relief to the wrap, meeting it where the flat
        // and the wrapped surfaces cross x0 (both are 2 mm clear of the skin)
        const sd = Math.sign(x), lift = 0.0022 + (z - depth + 0.004);
        const [wx, wz] = W.at(wrapX(kind, x, X0), y + 0.004, lift, X0);
        const [, z0] = W.at(sd * X0, y + 0.004, lift, X0);
        const zf0 = faceRelief(sd * X0, y, type, H) + 0.004 + (z - depth);
        const k = smooth(X0 - 0.012, X0 + 0.01, Math.abs(x));
        const fix = (zf0 - z0) * (1 - smooth(X0, X0 + 0.03, Math.abs(x)));
        p.setXYZ(i, x + (wx - x) * k, y, zf + (wz + fix - zf) * k);
        continue;
      }
      p.setXYZ(i, x, y, zf);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g = mergeVertices(g, 1e-5);
    g.computeVertexNormals();
    const uv = new Float32Array(g.attributes.position.count * 2);
    for (let i = 0; i < g.attributes.position.count; i++) {
      uv[i * 2] = (g.attributes.position.getX(i) + 0.11) / 0.22;
      uv[i * 2 + 1] = (g.attributes.position.getY(i) + 0.17) / 0.29;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  });
}

// A stomacher embroidered stitch by stitch, as the real ones were: the
// stem and tendrils in couched gold twist, leaves in fishbone stitch in
// three greens with a gold vein, flowers needle-painted in long-and-short
// stitch from a deep heart to a pale tip round gold French knots, rosettes
// on the stem, seed pearls and spangles strewn between. Every stitch goes
// into the colour (the floss darker at its edges, where it dives into the
// cloth), the roughness and metal, the relief, and the lay of its thread:
// the anisotropy map turns each stitch's highlight across its thread, so
// the light runs over the silk floss and glints on the gold stitch by
// stitch as the wearer moves. One tile, 0.17 m square on the panel, holds
// two sprays and repeats up it; only the satin ground takes the gown's
// colour.
const EMB_S = 1024;
function embroideryLayers() {
  return cached(matCache, 'embroidery', () => {
    const S = EMB_S;
    const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
    const col = mk(), rm = mk(), hgt = mk(), ani = mk(), warp = mk();
    const C = col.getContext('2d'), R = rm.getContext('2d'), H = hgt.getContext('2d'), N = ani.getContext('2d'), W = warp.getContext('2d');
    for (const x of [C, R, H, N, W]) x.lineCap = 'round';
    // the lay of a thread running (fx, fy) across the canvas, as an
    // anisotropy direction in tangent space: across the thread (that is
    // the way its highlight runs), y up, folded into one half-plane
    const lay = (fx, fy, s) => {
      let tx = -fy, ty = -fx;
      const l = Math.hypot(tx, ty) || 1;
      tx /= l; ty /= l;
      if (tx < 0 || (tx === 0 && ty < 0)) { tx = -tx; ty = -ty; }
      return `rgb(${Math.round(127.5 + 127.5 * tx)},${Math.round(127.5 + 127.5 * ty)},${Math.round(255 * s)})`;
    };
    const grey = (v) => { v = Math.max(0, Math.min(255, v | 0)); return `rgb(${v},${v},${v})`; };
    // the satin ground: satin's roughness, its floats running up the
    // panel, faint streaks of lighter and darker warp
    R.fillStyle = 'rgb(0,108,0)'; R.fillRect(0, 0, S, S);
    H.fillStyle = grey(40); H.fillRect(0, 0, S, S);
    N.fillStyle = lay(0, 1, 0.4); N.fillRect(0, 0, S, S);
    const r0 = mulberry32(17);
    for (let i = 0; i < 1600; i++) {
      const x0 = r0() * S, y0 = r0() * S, len = 20 + r0() * 110, v = r0(), lw = 0.7 + r0() * 1.4;
      for (const oy of [0, -S]) {
        H.strokeStyle = grey(34 + v * 14); H.lineWidth = lw;
        H.beginPath(); H.moveTo(x0, y0 + oy); H.lineTo(x0, y0 + oy + len); H.stroke();
        W.strokeStyle = v < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.05)'; W.lineWidth = lw;
        W.beginPath(); W.moveTo(x0, y0 + oy); W.lineTo(x0, y0 + oy + len); W.stroke();
      }
    }
    const rgb = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const T = (hex, r, m, h, a) => ({ c: rgb(hex), r, m, h, a });
    const GOLD = T(0xc9a04c, 0.3, 1, 225, 0.75);
    const COUCH = T(0xa8883a, 0.5, 0, 240, 0.5);
    const PEARL = T(0xeee6d6, 0.22, 0, 255, 0);
    const KNOT = T(0xd0a850, 0.32, 1, 235, 0);
    const SILK = T(0x808080, 0.36, 0, 178, 0.8);
    const GREENS = [rgb(0x46522a), rgb(0x6b7a3c), rgb(0x9aa760)];
    const FLOWERS = [[0x6e2032, 0xb85666, 0xf2c8c4], [0x283a64, 0x5674a6, 0xccd8ea], [0x8a6a3a, 0xd6b87c, 0xfbf2dc]].map((f) => f.map(rgb));
    const sty = (c, k) => `rgb(${Math.min(255, c[0] * k) | 0},${Math.min(255, c[1] * k) | 0},${Math.min(255, c[2] * k) | 0})`;
    let oy = 0, rnd = mulberry32(1789);
    const seg = (x, w, st, x0, y0, x1, y1) => {
      x.lineWidth = w; x.strokeStyle = st;
      x.beginPath(); x.moveTo(x0, y0 + oy); x.lineTo(x1 + 0.01, y1 + oy); x.stroke();
    };
    // one stitch of a thread, from (x0, y0) to (x1, y1)
    const stitch = (x0, y0, x1, y1, w, th, c = th.c, k = 1) => {
      if (Math.max(y0, y1) + oy < -w || Math.min(y0, y1) + oy > S + w) return;
      seg(C, w, sty(c, 0.42 * k), x0, y0, x1, y1);
      seg(C, w * 0.62, sty(c, k), x0, y0, x1, y1);
      seg(R, w, `rgb(0,${(th.r * 255) | 0},${(th.m * 255) | 0})`, x0, y0, x1, y1);
      seg(H, w, grey(th.h * 0.72), x0, y0, x1, y1);
      seg(H, w * 0.5, grey(th.h), x0, y0, x1, y1);
      seg(N, w, lay(x1 - x0, y1 - y0, th.a), x0, y0, x1, y1);
    };
    // a bead or knot: a dome
    const dome = (x, y, r, th, k = 1) => {
      if (y + oy < -r || y + oy > S + r) return;
      for (const [f, ck, hk] of [[1, 0.5, 0.55], [0.78, 0.85 * k, 0.82], [0.45, k, 1]]) {
        seg(C, 2 * r * f, sty(th.c, ck), x, y, x, y);
        seg(H, 2 * r * f, grey(th.h * hk), x, y, x, y);
      }
      seg(R, 2 * r, `rgb(0,${(th.r * 255) | 0},${(th.m * 255) | 0})`, x, y, x, y);
      seg(N, 2 * r, lay(1, 0, 0), x, y, x, y);
    };
    // a spangle: a disc of beaten metal with a hole in the middle, held
    // down by one stitch
    const spangle = (x, y, r = 5.5) => {
      if (y + oy < -r || y + oy > S + r) return;
      seg(C, 2 * r, sty(rgb(0x8a6a2a), 1), x, y, x, y);
      seg(C, 2 * r - 2, sty(rgb(0xd8ba6a), 0.9 + 0.2 * rnd()), x, y, x, y);
      seg(C, 2.6, sty(rgb(0x3a2a10), 1), x, y, x, y);
      seg(R, 2 * r, 'rgb(0,36,255)', x, y, x, y);
      seg(H, 2 * r, grey(120), x, y, x, y);
      seg(H, 2 * r - 2, grey(150), x, y, x, y);
      seg(H, 2.6, grey(70), x, y, x, y);
      seg(N, 2 * r, lay(1, 0, 0), x, y, x, y);
      const a = rnd() * Math.PI * 2;
      stitch(x, y, x + Math.cos(a) * r * 1.1, y + Math.sin(a) * r * 1.1, 1.4, COUCH);
    };
    // a shape filled with parallel stitches at angle ang, sp apart, each
    // broken into lengths of about len (long-and-short) and shaded by
    // where it lies: shade(along 0..1, across -1..1) gives [colour, k]
    const fill = (inside, cx, cy, rad, ang, w, sp, th, shade, len = 1e9) => {
      const dx = Math.cos(ang), dy = Math.sin(ang);
      const run = (a, b, o) => {
        let s = a, first = true;
        const j0 = (rnd() - 0.5) * 0.8, j1 = (rnd() - 0.5) * 0.8;
        while (s < b - 0.3) {
          const e = Math.min(b, s + len * (first ? 0.35 + 0.65 * rnd() : 0.8 + 0.4 * rnd()));
          first = false;
          const m = (s + e) / 2;
          const [c, k] = shade((m + rad) / (2 * rad), o / rad);
          const P = (q, j) => [cx + dx * q - dy * (o + j), cy + dy * q + dx * (o + j)];
          const [x0, y0] = P(s, j0), [x1, y1] = P(e, j1);
          stitch(x0, y0, x1, y1, w, th, c, k);
          s = e;
        }
      };
      for (let o = -rad; o <= rad; o += sp) {
        let s0 = null;
        for (let s = -rad; s <= rad + 0.7; s += 0.7) {
          const inn = s <= rad && inside(cx + dx * s - dy * o, cy + dy * s + dx * o);
          if (inn && s0 === null) s0 = s;
          if (!inn && s0 !== null) { run(s0, s - 0.7, o); s0 = null; }
        }
      }
    };
    // a petal from (x, y) out along ang: L long, W half-wide, its stitches
    // running out from the heart, deep there and pale at the tip
    const petal = (x, y, ang, L, Wd, pal) => {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const inside = (px, py) => {
        const u = ((px - x) * ca + (py - y) * sa) / L, v = (-(px - x) * sa + (py - y) * ca) / Wd;
        if (u < 0 || u > 1) return false;
        const hw = u < 0.6 ? Math.pow(Math.sin((u / 0.6) * Math.PI / 2), 0.8) : Math.sqrt(1 - ((u - 0.6) / 0.4) ** 2);
        return Math.abs(v) <= hw * (1 - 0.06 * Math.cos(v * 9) * smooth(0.8, 1, u));
      };
      fill(inside, x + ca * L / 2, y + sa * L / 2, L / 2 + 2, ang, 3, 2.3, SILK, (t, q) => {
        const c = t < 0.5 ? mix(pal[0], pal[1], t / 0.5) : mix(pal[1], pal[2], (t - 0.5) / 0.5);
        return [c, (0.92 + 0.16 * rnd()) * (1 - 0.1 * q)];
      }, L * 0.36);
    };
    const flower = (x, y, n, L, Wd, pal, a0) => {
      for (let i = 0; i < n; i++) petal(x, y, a0 + (i / n) * Math.PI * 2, L, Wd, pal);
      for (let i = 0; i < 12; i++) { const a = i * 2.4, r = i ? 5 + 6 * Math.sqrt(i / 12) : 0; dome(x + Math.cos(a) * r, y + Math.sin(a) * r, 4, KNOT, 0.85 + 0.3 * rnd()); }
    };
    const rosette = (x, y, pal) => {
      for (let i = 0; i < 9; i++) petal(x, y, (i / 9) * Math.PI * 2, 56, 18, pal);
      for (let i = 0; i < 6; i++) petal(x, y, (i / 6) * Math.PI * 2 + 0.3, 32, 13, [pal[0], pal[1], pal[2]]);
      dome(x, y, 7, PEARL);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; dome(x + Math.cos(a) * 12, y + Math.sin(a) * 12, 4, KNOT); }
    };
    // a twisted gold cord laid along a path and couched down: each turn
    // of its ply lies slantwise across it, and every few turns a stitch of
    // yellow silk holds it to the cloth
    const cord = (pts, w) => {
      const holds = [];
      let acc = 0, next = 0, n = 0;
      const a = 0.7, ca = Math.cos(a), sa = Math.sin(a), h = w * 0.62;
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
        const L = Math.hypot(x1 - x0, y1 - y0);
        if (!L) continue;
        const tx = (x1 - x0) / L, ty = (y1 - y0) / L;
        while (next <= acc + L) {
          const f = (next - acc) / L, x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f;
          const ux = tx * ca - ty * sa, uy = tx * sa + ty * ca;
          stitch(x - ux * h, y - uy * h, x + ux * h, y + uy * h, w * 0.55, GOLD, GOLD.c, 0.8 + 0.35 * rnd());
          if (n++ % 6 === 3) holds.push([x, y, tx, ty]);
          next += w * 0.5;
        }
        acc += L;
      }
      for (const [x, y, tx, ty] of holds) stitch(x - ty * w * 0.62, y + tx * w * 0.62, x + ty * w * 0.62, y - tx * w * 0.62, Math.max(1.1, w * 0.2), COUCH);
    };
    const bez = (p0, p1, p2, p3, n = 48) => Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n, u = 1 - t;
      return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
    });
    const tangentAt = (pts, t) => {
      const i = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1)));
      return Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]);
    };
    // a leaf in fishbone stitch: from base (x, y) out along ang, each
    // stitch slanting from the edge in to the vein toward the tip, the two
    // halves in different greens as if it turned to the light; a gold vein
    const leaf = (x, y, ang, L, Wd, flip = 1) => {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const P = (u, v) => [x + ca * u * L - sa * v, y + sa * u * L + ca * v];
      const hw = (t) => Wd * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.8))), 0.8);
      for (let t = 0.03; t < 0.97; t += 2.1 / L) {
        for (const s of [-1, 1]) {
          const [x0, y0] = P(t, s * hw(t) * (0.92 + 0.1 * rnd()));
          const [x1, y1] = P(Math.min(0.99, t + 0.13), s * 1.0);
          const g = s * flip > 0 ? mix(GREENS[1], GREENS[2], t) : mix(GREENS[0], GREENS[1], t * 0.8);
          stitch(x0, y0, x1, y1, 2.8, SILK, g, 0.9 + 0.2 * rnd());
        }
      }
      cord([P(0, 0), P(0.4, 0.4), P(0.85, 0)], 2.6);
    };
    const curl = (x, y, r0, a0, turns, dir) => Array.from({ length: 40 }, (_, i) => {
      const t = i / 39, a = a0 + dir * t * turns * Math.PI * 2, r = r0 * (1 - 0.75 * t);
      return [x + Math.cos(a) * r, y + Math.sin(a) * r];
    });
    const sx = (y) => S / 2 + 18 * Math.sin((4 * Math.PI * y) / S);
    const motif = () => {
      rnd = mulberry32(1789);
      // spangles strewn over the ground first, the work laid over them
      for (const y0 of [S / 4, (3 * S) / 4]) {
        for (const sd of [-1, 1]) {
          for (const [dx, dy] of [[120, 205], [345, 30], [440, -110], [360, -215], [455, 150], [150, -205], [300, 225], [60, -150]]) spangle(S / 2 + sd * dx, y0 + dy, 8.5);
        }
      }
      // the stem: two gold cords side by side, waving up the panel
      for (const off of [-8, 8]) cord(Array.from({ length: 120 }, (_, i) => { const y = -40 + (i / 119) * (S + 80); return [sx(y) + off, y]; }), 10);
      for (let k = 0; k < 2; k++) {
        const y0 = (k + 0.5) * (S / 2), pal = FLOWERS[k];
        for (const sd of [-1, 1]) {
          const c = (dx, dy) => [S / 2 + sd * dx, y0 + dy];
          const ten = bez(c(12, 60), c(120, 115), c(250, 70), c(262, -40));
          // a side shoot down to a bud, then the tendril, its leaves and curl
          const sh = ten[Math.round(0.4 * 48)];
          const bud = [S / 2 + sd * 175, y0 + 188];
          cord(bez(sh, [sh[0] + sd * 26, sh[1] + 40], [bud[0] - sd * 22, bud[1] - 46], bud, 24), 6);
          leaf(bud[0], bud[1], Math.PI / 2 + sd * 0.9, 30, 10, sd);
          leaf(bud[0], bud[1], Math.PI / 2 - sd * 0.25, 26, 9, -sd);
          for (const a of [-0.5, 0, 0.5]) petal(bud[0], bud[1], -Math.PI / 2 + sd * 0.35 + a, 42, 13, FLOWERS[2]);
          cord(ten, 7.5);
          const ce = ten[Math.round(0.8 * 48)];
          cord(curl(ce[0] + sd * 6, ce[1] - 36, 26, Math.PI / 2, 1.1, -sd), 5);
          [[0.24, -1, 100, 25], [0.52, 1, 110, 27], [0.78, -1, 78, 21]].forEach(([t, up, L, Wd]) => {
            const p = ten[Math.round(t * 48)], a = tangentAt(ten, t);
            leaf(p[0], p[1], a + sd * up * -0.95, L, Wd, up * sd);
          });
          // seed pearls in an arc between the stem and the flower
          for (let i = 0; i < 7; i++) { const t = i / 6; dome(S / 2 + sd * (62 + 118 * t), y0 - 95 - 52 * Math.sin(t * Math.PI) - 26 * t, 5, PEARL); }
          flower(S / 2 + sd * 268, y0 - 82, 5, 80, 27, pal, -Math.PI / 2 + sd * 0.3);
          // a sprig in the outer field
          const q = c(405, 170);
          cord(bez(q, c(430, 130), c(440, 80), c(425, 40), 20), 5);
          leaf(...c(434, 110), -Math.PI / 2 + sd * 0.95, 52, 14, sd);
          leaf(...c(428, 70), -Math.PI / 2 - sd * 0.75, 44, 12, -sd);
          for (const a of [-0.45, 0, 0.45]) petal(...c(425, 40), -Math.PI / 2 + a, 30, 10, FLOWERS[1 - k]);
        }
      }
      // rosettes on the stem between the sprays
      for (const y of [0, S / 2, S]) rosette(sx(y), y, FLOWERS[2]);
    };
    for (const o of [-S, 0, S]) { oy = o; motif(); }
    // the relief rounded, so threads swell rather than step
    const blur = mk(); const b = blur.getContext('2d'); b.filter = 'blur(0.7px)'; b.drawImage(hgt, 0, 0);
    const tex = (cv, srgb) => {
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
      return t;
    };
    const normalMap = heightToNormal(blur, 1.6);
    normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
    normalMap.anisotropy = 8;
    return { col, warp, rm: tex(rm, false), ani: tex(ani, false), normalMap };
  });
}

function stomacherMaterial(accent) {
  return cached(matCache, 'stomacher-' + accent, () => {
    const L = embroideryLayers();
    const cv = document.createElement('canvas'); cv.width = cv.height = EMB_S;
    const c = cv.getContext('2d');
    c.fillStyle = '#' + new THREE.Color(accent).getHexString(); c.fillRect(0, 0, EMB_S, EMB_S);
    c.drawImage(L.warp, 0, 0);
    c.drawImage(L.col, 0, 0);
    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
    return new THREE.MeshPhysicalMaterial({
      map, roughnessMap: L.rm, metalnessMap: L.rm, roughness: 1, metalness: 1,
      normalMap: L.normalMap, normalScale: new THREE.Vector2(0.9, 0.9),
      anisotropy: 1, anisotropyMap: L.ani,
      sheen: 0.3, sheenColor: new THREE.Color(accent).lerp(new THREE.Color(0xffffff), 0.3), sheenRoughness: 0.4,
      envMapIntensity: 0.7,
    });
  });
}

// Painted decoration in the same face coordinates as maskGeometry's UVs.
function maskMaps(type, mouthY = -0.082) {
  return cached(matCache, 'maskmaps-' + type + mouthY, () => {
    const S = 512;
    const col = document.createElement('canvas');
    col.width = col.height = S;
    const met = document.createElement('canvas');
    met.width = met.height = S;
    const hgt = document.createElement('canvas');
    hgt.width = hgt.height = S;
    const c = col.getContext('2d', { willReadFrequently: true }), m = met.getContext('2d', { willReadFrequently: true });
    const h = hgt.getContext('2d', { willReadFrequently: true });
    const P = (x, y) => [((x + 0.11) / 0.22) * S, (1 - (y + 0.17) / 0.29) * S];
    const st = {
      volto: { base: '#ece6da', gild: 0.5, lips: '#7a1a20', cheeks: 'rgba(190,80,80,0.10)' },
      player: { base: '#dedad2', gild: 1, lips: null },
      gold: { base: '#d9a845', metal: 1, paint: '#5a0d12', gild: 0 },
      bauta: { base: '#f1ede4', gild: 0.35 },
      sentinel: { base: '#0c0b0c', gild: 0.6, eye: true },
      red: { base: '#7a0c12', gild: 0.3, lips: '#0a0a0a' },
      scholar: { base: '#d8ccb0', gild: 0.2, lips: '#5a3020', brows: 'rgba(58,44,36,0.5)', cheeks: 'rgba(150,70,50,0.10)' },
      colombina: { base: '#141214', gild: 1.2, gems: true },
      feather: { base: '#1a2438', gild: 1.4, gems: true },
      silver: { base: '#b8bcc2', metal: 1, paint: '#20232a', gild: 0 },
      gm: { base: '#e0b04a', metal: 1, paint: '#7a0d12', gild: 0, sun: true },
      plague: { base: '#3a2a1c', gild: 0.15 },
      sleeper: { base: '#ebe6dc', gild: 0.3, closed: true, lips: '#8a3a3a', cheeks: 'rgba(190,90,90,0.08)' },
    }[type] || { base: '#ece6da', gild: 0.5 };
    c.fillStyle = st.base;
    c.fillRect(0, 0, S, S);
    // roughness in green, metalness in blue: a satin-varnished paint, or
    // burnished leaf; the gilt and the paint over it each keep their own
    const ROUGH = { gold: 70, gm: 66, silver: 80, sentinel: 92, red: 92, plague: 190, colombina: 105, feather: 105 }[type] ?? 120;
    m.fillStyle = `rgb(0,${ROUGH},${st.metal ? 255 : 0})`;
    m.fillRect(0, 0, S, S);
    h.fillStyle = '#808080';
    h.fillRect(0, 0, S, S);
    const gold = '#d4a840';
    // gilt is laid over raised gesso (pastiglia), and stands off the face
    const stroke = (fn, w, color, metalOn) => {
      c.strokeStyle = color; c.lineWidth = w; c.lineCap = 'round';
      m.strokeStyle = metalOn ? 'rgb(0,64,255)' : 'rgb(0,150,0)'; m.lineWidth = w; m.lineCap = 'round';
      h.strokeStyle = metalOn ? '#d0d0d0' : '#8c8c8c'; h.lineWidth = w + 1; h.lineCap = 'round';
      for (const ctx of [c, m, h]) { ctx.beginPath(); fn(ctx); ctx.stroke(); }
    };
    // eye surrounds
    for (const side of [-1, 1]) {
      const [ex, ey] = P(side * 0.034, 0.002);
      const rx = 0.024 / 0.22 * S, ry = 0.015 / 0.29 * S;
      if (st.gild > 0) stroke((x) => x.ellipse(ex, ey, rx, ry, 0, 0, Math.PI * 2), 3 + st.gild * 2, gold, true);
      if (st.paint) stroke((x) => x.ellipse(ex, ey, rx * 1.05, ry * 1.2, 0, 0, Math.PI * 2), 5, st.paint, false);
      if (st.closed) {
        stroke((x) => { x.moveTo(ex - rx * 0.8, ey); x.quadraticCurveTo(ex, ey + ry * 0.9, ex + rx * 0.8, ey); }, 2.4, '#3a2a24', false);
        for (let k = -3; k <= 3; k++) stroke((x) => { x.moveTo(ex + k * rx * 0.2, ey + ry * 0.35); x.lineTo(ex + k * rx * 0.24, ey + ry * 0.85); }, 1.2, '#3a2a24', false);
      }
      // painted brows on the pale faces, a few quick strokes of the brush
      if (st.brows) {
        for (let k = 0; k < 5; k++) {
          const o = (k - 2) * 1.3;
          stroke((x) => {
            x.moveTo(ex - side * rx * 0.95, ey - ry * 1.35 + o);
            x.quadraticCurveTo(ex + side * rx * 0.1, ey - ry * (1.95 + k * 0.05) + o, ex + side * rx * 1.05, ey - ry * 1.5 + o * 0.6);
          }, 1.5 + (k === 2 ? 0.8 : 0), st.brows, false);
        }
      }
    }
    // filigree scrolls rising from the brow
    const scrolls = Math.round((st.gild || 0) * 6 + (st.metal ? 4 : 0));
    for (let i = 0; i < scrolls; i++) {
      for (const side of [-1, 1]) {
        const ox = side * (0.012 + i * 0.008), oy = 0.03 + (i % 3) * 0.012;
        const [x0, y0] = P(ox, oy);
        const [x1, y1] = P(ox + side * 0.02, oy + 0.03);
        const [x2, y2] = P(ox + side * 0.04, oy + 0.006);
        const color = st.metal ? st.paint : gold;
        stroke((x) => { x.moveTo(x0, y0); x.bezierCurveTo(x1, y1, x2, y2, x2 - side * 6, y2 + 6); x.arc(x2 - side * 9, y2 + 6, 3, 0, Math.PI * 1.6); }, 2.2, color, !st.metal);
      }
    }
    if (st.lips) {
      // painted lips over the moulded mouth: the upper lip drawn up into a
      // bow, darker, the fuller lower lip lighter with a varnished gleam,
      // and a fine dark line where they part
      const Y = mouthY, w = 0.021;
      const pt = (x, y) => P(x, Y + y);
      const upper = (x) => {
        x.moveTo(...pt(-w, 0));
        x.bezierCurveTo(...pt(-0.014, 0.0022), ...pt(-0.0105, 0.0068), ...pt(-0.0055, 0.0069));
        x.quadraticCurveTo(...pt(-0.0022, 0.0068), ...pt(0, 0.0049));
        x.quadraticCurveTo(...pt(0.0022, 0.0068), ...pt(0.0055, 0.0069));
        x.bezierCurveTo(...pt(0.0105, 0.0068), ...pt(0.014, 0.0022), ...pt(w, 0));
        x.quadraticCurveTo(...pt(0, -0.0016), ...pt(-w, 0));
      };
      const lower = (x) => {
        x.moveTo(...pt(-w, 0));
        x.quadraticCurveTo(...pt(0, -0.0016), ...pt(w, 0));
        x.bezierCurveTo(...pt(0.015, -0.0045), ...pt(0.008, -0.0088), ...pt(0, -0.0089));
        x.bezierCurveTo(...pt(-0.008, -0.0088), ...pt(-0.015, -0.0045), ...pt(-w, 0));
      };
      const base = new THREE.Color(st.lips);
      const shade = (k) => '#' + base.clone().multiplyScalar(k).getHexString();
      for (const [shape, k] of [[upper, 0.8], [lower, 1.15]]) {
        c.fillStyle = shade(k); c.beginPath(); shape(c); c.fill();
        m.fillStyle = 'rgb(0,72,0)'; m.beginPath(); shape(m); m.fill();
        h.fillStyle = '#8e8e8e'; h.beginPath(); shape(h); h.fill();
      }
      // the gleam on the lower lip
      const [gx, gy] = pt(0.002, -0.0052);
      const g = c.createRadialGradient(gx, gy, 0.5, gx, gy, 9);
      g.addColorStop(0, 'rgba(255,235,230,0.35)'); g.addColorStop(1, 'rgba(255,235,230,0)');
      c.fillStyle = g; c.beginPath(); lower(c); c.fill();
      c.strokeStyle = shade(0.35); c.lineWidth = 1.4; c.lineCap = 'round';
      c.beginPath(); c.moveTo(...pt(-w * 0.96, 0)); c.quadraticCurveTo(...pt(0, -0.0016), ...pt(w * 0.96, 0)); c.stroke();
    }
    if (st.eye) {
      const [bx, by] = P(0, 0.06);
      stroke((x) => { x.moveTo(bx - 22, by); x.quadraticCurveTo(bx, by - 16, bx + 22, by); x.quadraticCurveTo(bx, by + 16, bx - 22, by); }, 3, gold, true);
      c.fillStyle = gold; m.fillStyle = 'rgb(0,64,255)'; h.fillStyle = '#d8d8d8';
      for (const x of [c, m, h]) { x.beginPath(); x.arc(bx, by, 6, 0, Math.PI * 2); x.fill(); }
    }
    if (st.gems) {
      for (const side of [-1, 1]) {
        const [gx, gy] = P(side * 0.075, 0.04);
        c.fillStyle = '#8a0c18';
        c.beginPath(); c.arc(gx, gy, 6, 0, Math.PI * 2); c.fill();
        h.fillStyle = '#e8e8e8'; h.beginPath(); h.arc(gx, gy, 6.5, 0, Math.PI * 2); h.fill();
        m.fillStyle = 'rgb(0,20,0)'; m.beginPath(); m.arc(gx, gy, 6, 0, Math.PI * 2); m.fill();
        c.fillStyle = 'rgba(255,220,220,0.8)';
        c.beginPath(); c.arc(gx - 2, gy - 2, 1.6, 0, Math.PI * 2); c.fill();
      }
    }
    if (st.sun) {
      const [sx, sy] = P(0, 0.07);
      stroke((x) => { for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; x.moveTo(sx + Math.cos(a) * 10, sy + Math.sin(a) * 10); x.lineTo(sx + Math.cos(a) * 24, sy + Math.sin(a) * 24); } }, 2.5, st.paint, false);
    }
    if (st.cheeks) {
      for (const side of [-1, 1]) {
        const [qx, qy] = P(side * 0.05, -0.035);
        const g = c.createRadialGradient(qx, qy, 2, qx, qy, 46);
        g.addColorStop(0, st.cheeks); g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g; c.fillRect(qx - 50, qy - 50, 100, 100);
      }
    }
    // Cavity shading from the carved relief, as the maker's paint and the
    // grime of use settle: darker in the eye sockets, beside the nose, along
    // the lip line and toward the edges; a little lighter on the ridges.
    {
      const A = 128;
      const ao = document.createElement('canvas');
      ao.width = ao.height = A;
      const ax = ao.getContext('2d');
      const img = ax.createImageData(A, A);
      const rel = type === 'bauta' ? 'bauta' : 'full';
      const R0 = 0.011;
      for (let j = 0; j < A; j++) {
        for (let i = 0; i < A; i++) {
          const x = ((i + 0.5) / A) * 0.22 - 0.11, y = (1 - (j + 0.5) / A) * 0.29 - 0.17;
          const z = faceRelief(x, y, rel);
          let avg = 0;
          for (let k = 0; k < 10; k++) {
            const a = (k / 10) * Math.PI * 2;
            avg += faceRelief(x + Math.cos(a) * R0, y + Math.sin(a) * R0, rel);
          }
          avg /= 10;
          let v = 1 + 46 * (z - avg);
          v = Math.min(1.1, Math.max(0.5, v));
          v *= 1 - 0.18 * smooth(0.068, 0.1, Math.abs(x)) - 0.1 * smooth(-0.1, -0.135, y);
          const q = (j * A + i) * 4;
          const g = Math.round(Math.min(255, v * 232));
          img.data[q] = g; img.data[q + 1] = Math.round(g * 0.985); img.data[q + 2] = Math.round(g * 0.96); img.data[q + 3] = 255;
        }
      }
      ax.putImageData(img, 0, 0);
      c.save();
      c.globalCompositeOperation = 'multiply';
      c.imageSmoothingEnabled = true;
      c.drawImage(ao, 0, 0, S, S);
      c.restore();
    }
    // The age of the thing: the varnish crazed into a fine net of cracks
    // with grime settled in them, the gesso's brushed grain under the
    // paint, the colour mottled, and the high points rubbed by handling.
    {
      const CRACK = { gold: 0.3, gm: 0.25, silver: 0.3, sentinel: 0.55, red: 0.6, colombina: 0.6, feather: 0.6, plague: 0 }[type] ?? 1;
      const LEATHER = type === 'plague';
      const crack = craquelure();
      const rn = mulberry32(type.length * 131 + 7);
      const blot = new Float32Array(16 * 16).map(() => rn());
      const B = (x, y) => {
        const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
        const L = (a, b) => blot[(a & 15) + (b & 15) * 16];
        const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
        return (L(xi, yi) * (1 - u) + L(xi + 1, yi) * u) * (1 - v) + (L(xi, yi + 1) * (1 - u) + L(xi + 1, yi + 1) * u) * v;
      };
      const ci = c.getImageData(0, 0, S, S), mi = m.getImageData(0, 0, S, S), hi = h.getImageData(0, 0, S, S);
      const cd = ci.data, md = mi.data, hd = hi.data;
      const metalBase = !!st.metal;
      for (let j = 0; j < S; j++) {
        for (let i = 0; i < S; i++) {
          const q = (j * S + i) * 4;
          // crazed in patches, where the varnish was thickest or most handled
          const cr = crack[j * S + i] * CRACK * (0.3 + 0.7 * smooth(0.25, 0.7, B(i / 55 + 5.3, j / 55 + 2.1)));
          const mot = B(i / 40, j / 40) - 0.5, fine = B(i / 7 + 3.1, j / 7 + 1.7) - 0.5;
          // brushed gesso: long strokes across the face (none under leaf:
          // the gesso was burnished smooth before it was gilt)
          const brush = Math.sin(j * 0.9 + Math.sin(i * 0.05) * 6 + B(i / 20, j / 3) * 5) * 0.5;
          const grain = LEATHER ? (B(i / 2.3, j / 2.3) - 0.5) * 2 + (B(i / 9, j / 9) - 0.5) : brush * (metalBase ? 0 : 0.35) + fine * 0.8;
          // the gilt (metal in blue, where the base is not metal) wears thin
          const gilt = !metalBase && md[q + 2] > 128;
          let k = 1 - cr * (gilt ? 0.2 : 0.3) + mot * 0.1 + fine * 0.05;
          cd[q] = Math.min(255, cd[q] * k * (1 + mot * 0.04));
          cd[q + 1] = Math.min(255, cd[q + 1] * k);
          cd[q + 2] = Math.min(255, cd[q + 2] * k * (1 - mot * 0.05));
          // rougher in the cracks and the rubbed patches, glossier where the varnish pooled
          md[q + 1] = Math.max(0, Math.min(255, md[q + 1] + cr * 70 + mot * 50 + fine * 24 + (LEATHER ? grain * 30 : 0)));
          if (gilt && mot > 0.28) md[q + 2] = Math.max(0, md[q + 2] - (mot - 0.28) * 900);
          hd[q] = hd[q + 1] = hd[q + 2] = Math.max(0, Math.min(255, hd[q] - cr * 26 + grain * (LEATHER ? 16 : 5)));
        }
      }
      c.putImageData(ci, 0, 0); m.putImageData(mi, 0, 0); h.putImageData(hi, 0, 0);
    }
    const map = new THREE.CanvasTexture(col);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const metal = new THREE.CanvasTexture(met);
    const normal = heightToNormal(hgt, 3.2);
    normal.wrapS = normal.wrapT = THREE.ClampToEdgeWrapping;
    normal.anisotropy = 8;
    return { map, metal, normal };
  });
}

// Craquelure: the varnish's net of cracks, a jittered Voronoi graph whose
// edges are found where the nearest two cells are nearly equidistant, the
// lookup bent so that no crack runs dead straight. 0 on the face, 1 in a crack.
// Not every edge of the graph has opened, nor opened as far: each its own
// width and depth, some only a hair line, some not at all, so the cracks
// run as broken lines between larger, uneven islands (every edge at one
// weight drew a regular net of scales, a snakeskin); and within the
// islands a finer, fainter crazing, the varnish's own.
function craquelure() {
  return cached(matCache, 'craquelure', () => {
    const S = 512;
    const out = new Float32Array(S * S);
    const net = (C, seed, wob, open, w0, amp) => {
      const N = Math.ceil(S / C);
      const r = mulberry32(seed);
      const pts = new Float32Array(N * N * 2);
      for (let i = 0; i < N * N; i++) { pts[i * 2] = r(); pts[i * 2 + 1] = r(); }
      const edge = (k1, k2) => {
        const a = Math.min(k1, k2), b = Math.max(k1, k2);
        const h = Math.sin(a * 127.1 + b * 311.7 + seed) * 43758.5453;
        return h - Math.floor(h);
      };
      for (let j = 0; j < S; j++) {
        for (let i = 0; i < S; i++) {
          const wx = i + wob * (2.6 * Math.sin(j * 0.083 + Math.sin(i * 0.031) * 2.0) + 1.4 * Math.sin(j * 0.21 + i * 0.13));
          const wy = j + wob * (2.6 * Math.sin(i * 0.077 + Math.sin(j * 0.027) * 2.0) + 1.4 * Math.sin(i * 0.19 - j * 0.11));
          const gx = wx / C, gy = wy / C, cx = Math.floor(gx), cy = Math.floor(gy);
          let d1 = 9, d2 = 9, k1 = 0, k2 = 0;
          for (let b = -1; b <= 1; b++) {
            for (let a = -1; a <= 1; a++) {
              const X = cx + a, Y = cy + b;
              const k = ((X % N + N) % N) + ((Y % N + N) % N) * N;
              const dx = X + 0.1 + pts[k * 2] * 0.8 - gx, dy = Y + 0.1 + pts[k * 2 + 1] * 0.8 - gy;
              const d = dx * dx + dy * dy;
              if (d < d1) { d2 = d1; k2 = k1; d1 = d; k1 = k; } else if (d < d2) { d2 = d; k2 = k; }
            }
          }
          // (this edge: shut, a hair line, or open, and how wide)
          const h = edge(k1, k2);
          if (h > open) continue;
          const t = h / open;
          const depth = t < 0.4 ? 1 : 0.35 + 0.4 * (1 - t);
          const w = w0 * (t < 0.4 ? 1 : 0.7);
          const e = (Math.sqrt(d2) - Math.sqrt(d1)) * C; // pixels from the edge, roughly
          const v = amp * depth * Math.max(0, 1 - e / w) ** 1.5;
          const q = j * S + i;
          out[q] = Math.max(out[q], v);
        }
      }
    };
    // the main cracks, islands of a centimetre or so; the fine crazing
    net(19, 4271, 1, 0.86, 1.2, 1);
    net(8, 913, 0.6, 0.6, 0.9, 0.55);
    for (let q = 0; q < S * S; q++) out[q] = Math.min(1, out[q]);
    return out;
  });
}

// Eyes for the dark behind the masks: brown, grey, hazel, near-black.
const IRISES = [[86, 54, 30], [92, 106, 112], [110, 92, 48], [48, 30, 18]];

// An eyeball's map, the sphere unrolled with the front pole along the top
// edge: pupil, an iris of radial fibres with a paler collarette and a dark
// limbal ring, then a sclera greying toward the lids and the back.
function eyeTexture([r0, g0, b0]) {
  const W = 128, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H);
  const rnd = mulberry32(r0 * 7 + g0);
  const fib = new Float32Array(W).map(() => rnd());
  for (let x = 1; x < W; x++) fib[x] = fib[x] * 0.6 + fib[x - 1] * 0.4;
  for (let y = 0; y < H; y++) {
    const th = (y / H) * 180; // degrees from the front
    for (let x = 0; x < W; x++) {
      let r, g, b;
      if (th < 8.5) { r = g = b = 6; }
      else if (th < 30) {
        const t = (th - 8.5) / 21.5; // 0 at the pupil, 1 at the rim
        const f = 0.7 + 0.6 * fib[x] + 0.25 * Math.sin(x * 1.7 + th * 0.4);
        const collar = 1 + 0.3 * Math.exp(-(((t - 0.28) / 0.1) ** 2));
        const rim = 1 - 0.75 * smooth(0.72, 1, t);
        const k = f * collar * rim * (0.85 + 0.3 * t);
        r = r0 * k; g = g0 * k; b = b0 * k;
      } else {
        const t = smooth(30, 34, th);
        const lid = 1 - 0.5 * smooth(40, 90, th);
        const vein = 0.08 * Math.max(0, Math.sin(x * 0.9 + th * 0.3) * Math.sin(x * 0.23 - th * 0.11) - 0.6) * 5;
        r = (196 - 160 * (1 - t)) * lid; g = (188 - 160 * (1 - t)) * lid * (1 - vein); b = (178 - 155 * (1 - t)) * lid * (1 - vein);
      }
      const q = (y * W + x) * 4;
      img.data[q] = r; img.data[q + 1] = g; img.data[q + 2] = b; img.data[q + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function maskMaterial(type, H = null) {
  const mouthY = H ? H.info.mouth[0] : undefined;
  return cached(matCache, 'mask-' + type + (H ? '-' + H.key : ''), () => {
    const { map, metal, normal } = maskMaps(type, mouthY);
    const lacquer = type === 'sentinel' || type === 'red';
    const metallic = type === 'gold' || type === 'gm' || type === 'silver';
    const mat = new THREE.MeshPhysicalMaterial({
      map,
      metalnessMap: metal,
      metalness: 1,
      roughnessMap: metal,
      roughness: 1,
      normalMap: normal,
      // a thin coat of varnish over the paint, crazed with it
      clearcoat: lacquer ? 0.9 : metallic ? 0.15 : type === 'plague' ? 0 : 0.35,
      clearcoatRoughness: lacquer ? 0.1 : 0.22,
      clearcoatNormalMap: normal,
      envMapIntensity: metallic ? 1.25 : 1.0,
      // (the antique patina in its hollows: maskGeometry's colours)
      vertexColors: true,
    });
    mat.normalScale.setScalar(type === 'plague' ? 1.0 : 0.8);
    mat.clearcoatNormalScale.setScalar(0.9);
    return mat;
  });
}

// ---------------------------------------------------------------- materials

// tiles of the flowered silk to a unit of the garments' UVs (the skirt has
// about three units to the metre: a repeat of some 37 cm, as on the loom)
const BROCADE_REP = 0.9;

// tiles of the gowns' damask to a unit of the garments' UVs: woven to
// the same repeat as the brocades
const DAMASK_REP = BROCADE_REP;

// pale silks for the petticoats under the gowns
const PETTICOATS = [0xb8a888, 0x9a8292, 0x8a96a2, 0xb09868, 0xa89a8a];

// the same fabric, shaded by the baked occlusion in a mesh's vertex colours
function shaded(mat) {
  return cached(matCache, 'vs-' + mat.uuid, () => {
    const m = cloneMat(mat);
    m.vertexColors = true;
    m.name = mat.name + '-vs';
    return m;
  });
}

function fabric(color, kind = 'velvet') {
  return cached(matCache, `${kind}-${color}`, () => {
    const c = new THREE.Color(color);
    const silky = kind === 'satin' || kind === 'damask';
    // (a black velvet's sheen is all it shows of its folds: the pile at the
    // grazing angle catches a cool, silvery light that the dye can't drink,
    // so the darker the velvet, the paler its sheen against it)
    const lum = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
    const dark = kind === 'velvet' ? 1 - THREE.MathUtils.smoothstep(lum, 0.004, 0.04) : 0;
    const sheen = c.clone().lerp(new THREE.Color(0xffffff), silky ? 0.22 : 0.16)
      .lerp(new THREE.Color(0xc4c8d6), 0.42 * dark);
    const brocade = kind === 'brocade';
    // (satin is smooth: no weave in its colour, only a whisper in its relief)
    const wool = kind === 'wool';
    // broadcloth's fulled nap, a tile to ~5 cm of the coat
    const bc = wool ? broadcloth() : null;
    const rep = (t, n) => { const v = t.clone(); v.repeat.set(n, n); v.needsUpdate = true; return v; };
    // the brocade: a flowered silk, one tile to BROCADE_REP of a unit of the
    // garments' UVs, its figure and thread read in the shader
    const fs = brocade ? flowerSilk() : null;
    // a figured silk woven in one colour, the figure only in the grain
    const dm = kind === 'damask' ? gownDamask() : null;
    // A black silk is never pitch black: the dye (logwood and iron) leaves
    // it a deep grey-brown that the light gets into, and its lustre lies
    // over that body as a soft grey sheen. Dyed to a true black, nothing was
    // left of the cloth but its gloss, a smooth white highlight on a void:
    // oiled leather or vinyl. (How near a black: the brightest channel.)
    const blk = dm ? 1 - THREE.MathUtils.smoothstep(Math.max(c.r, c.g, c.b), 0.015, 0.05) : 0;
    if (blk > 0) c.multiplyScalar(1 + blk * (Math.min(2.8, Math.pow(0.032 / Math.max(c.r, c.g, c.b, 1e-3), 0.85)) - 1));
    const map = kind === 'velvet' ? texView('velour_velvet', 'grey', 3) : dm ? rep(dm.map, DAMASK_REP) : brocade || kind === 'satin' ? null : wool ? rep(bc.map, 5) : texView('rough_linen', 'grey', 4);
    const normalMap = kind === 'velvet' ? texView('velour_velvet', 'nor', 3) : brocade ? rep(fs.normal, BROCADE_REP) : dm ? rep(dm.normal, DAMASK_REP) : wool ? rep(bc.normal, 5) : texView('rough_linen', 'nor', 4);
    const mat = new THREE.MeshPhysicalMaterial({
      // (black wool is never pitch black: its fibres scatter a little light)
      color: c.clone().multiplyScalar(map ? (wool ? 2.6 : dm ? 1.05 : 1.25) : 1),
      map,
      normalMap,
      roughness: kind === 'satin' ? 0.25 : brocade ? 1 : kind === 'wool' ? 0.8 : 0.84,
      // (velvet's pile hides the weave's own gloss: its light is in the sheen)
      specularIntensity: kind === 'velvet' ? 0.35 : 1,
      // wool is matte: a faint, broad sheen; velvet and satin a strong rim
      // wool's loose fibres catch the light at a glancing angle, greyer than
      // the dyed cloth
      sheen: kind === 'wool' ? 0.7 : silky ? 0.3 : 1,
      sheenColor: wool ? c.clone().lerp(new THREE.Color(0x77727c), 0.4) : sheen,
      sheenRoughness: silky ? 0.5 : kind === 'wool' ? 0.85 : 0.32,
      envMapIntensity: kind === 'satin' ? 0.8 : kind === 'wool' ? 0.3 : 0.45,
    });
    // silk: its long floats throw a highlight drawn out along the threads
    // (satin's floats are long and its face near a mirror: the light lies on
    // each fold as a liquid stripe, with the colour dark either side of it),
    // and the light that leaves them has been through the dyed fibre: the
    // gloss of a coloured silk is coloured, not the white of a varnish
    if (dm) {
      // the floats' direction from the map, the motif's across the ground's
      // (glossy enough that the satin ground lights up along each fold's
      // crest and the figure goes dark against it, as a damask does: at the
      // map's full roughness the skirt read as a printed cotton)
      // (a black's gloss broader and a shade rougher: what shows of it is
      // its lustre, not the shapes of the lamps)
      mat.roughness = globalThis.__silkR ?? 0.7 + 0.1 * blk;
      mat.roughnessMap = rep(dm.rough, DAMASK_REP);
      mat.anisotropyMap = rep(dm.aniso, DAMASK_REP);
      mat.envMapIntensity = 0.7;
    }
    if (kind === 'satin' || brocade || dm) {
      mat.anisotropy = kind === 'satin' ? 0.8 : dm ? (globalThis.__silkA ?? 0.55) : 0.5;
      mat.specularIntensity = kind === 'satin' || dm ? 0.95 : 0.85;
      const hsl = c.getHSL({});
      mat.specularColor = new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 0.7), 0.72);
      // (silk fibroin's own reflectance, and the light that has passed
      // through the dyed fibre and back: the damask's gloss is strong)
      if (dm) mat.specularColor.multiplyScalar(globalThis.__silkS ?? 2 - 0.9 * blk);
    }
    let uThread = null, uPoly = null, uPolyMap = null;
    if (brocade) {
      mat.roughnessMap = mat.metalnessMap = rep(fs.layers, BROCADE_REP);
      // (a gilt thread twisted in with the brocading silk)
      mat.metalness = 0.3;
      mat.envMapIntensity = 0.55;
      // the flowers in a pale silk set against a dark ground, ivory on the
      // reds and browns, blush on the greens, lilac on the purples; the pale
      // petticoat silks are figured in their own colour, a shade lighter
      const { h, l } = c.getHSL({}, THREE.SRGBColorSpace);
      const thread = l > 0.42 ? c.clone().lerp(new THREE.Color(0xffffff), 0.3)
        : new THREE.Color(l < 0.06 ? 0xd0d0d4 : h < 0.06 || h > 0.94 ? 0xe8dcc0 : h < 0.17 ? 0xece4d0 : h < 0.5 ? 0xe4c0b8 : h < 0.72 ? 0xdcdad2 : 0xe2cdd6);
      uThread = { value: thread };
      // the gown's own silk is brocaded in colours, pinks and lilacs on green
      // stems; the pale petticoat silks only in their own colour
      uPoly = { value: l > 0.42 ? 0 : 1 };
      uPolyMap = { value: rep(fs.colour, BROCADE_REP) };
    }
    if (normalMap) {
      mat.normalScale.setScalar(kind === 'velvet' ? 0.6 : kind === 'satin' ? 0.18 : dm ? 0.25 : wool ? 0.5 : 0.4);
      // the creases, a tile to each unit of the garments' UVs whatever the
      // weave's repeat; heavier cloth folds deeper and rounder
      const uCrease = { value: new THREE.Vector2(1 / normalMap.repeat.x, kind === 'satin' || dm ? 0.14 : kind === 'wool' ? 0.3 : brocade ? 0.3 : 0.3) };
      const uCreaseMap = { value: creaseNormal() };
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uCrease, uCreaseMap });
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
            uniform vec2 uCrease;
            uniform sampler2D uCreaseMap;`)
          .replace('#include <normal_fragment_maps>', CREASE_CHUNK)
          .replace('#include <roughnessmap_fragment>', SPECULAR_AA)
          .replace('#include <lights_fragment_maps>', SILK_IBL);
        if (kind === 'velvet') {
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vCrushP;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCrushP = position;');
          // velvet's pile is never all combed one way: crushed in soft
          // patches a few centimetres across, it catches the light at the
          // grazing angle in some and swallows it in others, a mottling that
          // comes and goes as the cloth moves (no plain velvet has one even
          // sheen); the crushed patches a little paler in the face too
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', `#include <common>
              varying vec3 vCrushP;
              float vvHash( float n ) { return fract( sin( n ) * 43758.5453 ); }
              float vvNoise( vec3 p ) {
                vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
                float n = i.x + i.y * 57.0 + i.z * 113.0;
                return mix( mix( mix( vvHash( n ), vvHash( n + 1.0 ), f.x ), mix( vvHash( n + 57.0 ), vvHash( n + 58.0 ), f.x ), f.y ),
                            mix( mix( vvHash( n + 113.0 ), vvHash( n + 114.0 ), f.x ), mix( vvHash( n + 170.0 ), vvHash( n + 171.0 ), f.x ), f.y ), f.z );
              }`)
            .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
              {
                // (in the cloth's own rest frame: no seam, and it moves with the cloth)
                vec3 cu = vCrushP * 16.0;
                float crush = vvNoise( cu ) * 0.6 + vvNoise( cu * 2.6 + 7.3 ) * 0.3 + vvNoise( cu * 6.0 + 2.1 ) * 0.1;
                crush = smoothstep( 0.18, 0.82, crush );
                #ifdef USE_SHEEN
                  material.sheenColor *= mix( 0.4, 1.45, crush );
                  material.sheenRoughness = clamp( material.sheenRoughness + 0.12 * ( 0.5 - crush ), 0.07, 1.0 );
                #endif
                material.diffuseColor *= mix( 0.9, 1.08, crush );
              }`);
        }
        if (uThread) {
          // the satin of the figure a shade lighter than the ground, the
          // flowers the colour of their silk, shaded as they were woven
          Object.assign(sh.uniforms, { uThread, uPoly, uPolyMap });
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform vec3 uThread;\nuniform float uPoly;\nuniform sampler2D uPolyMap;')
            .replace('#include <map_fragment>', `#include <map_fragment>
              {
                vec4 lay = texture2D( roughnessMap, vRoughnessMapUv );
                vec3 thr = mix( uThread, texture2D( uPolyMap, vRoughnessMapUv ).rgb * 1.1, uPoly );
                diffuseColor.rgb *= 1.0 + 0.6 * lay.r * ( 1.0 - lay.b );
                diffuseColor.rgb = mix( diffuseColor.rgb, thr * ( 0.3 + 0.8 * lay.r ), lay.b );
              }`);
        }
      };
      mat.customProgramCacheKey = () => (uThread ? 'crease-brocade' : kind === 'velvet' ? 'crease-velvet' : 'crease');
    }
    mat.name = `${kind}-${c.getHexString()}`;
    return mat;
  });
}

// Geometric specular anti-aliasing (after Kaplanyan and Hoffman): where the
// surface turns faster than a pixel can hold, as along the crest of a sharp
// fold, the gloss is roughened by the spread of normals under the pixel, so
// that the crest shows a soft line of light and not a hairline that crawls.
const SPECULAR_AA = `#include <roughnessmap_fragment>
  {
    vec3 gN = normalize( vNormal );
    vec3 ndx = dFdx( gN ), ndy = dFdy( gN );
    float spread = min( 2.0 * 0.25 * ( dot( ndx, ndx ) + dot( ndy, ndy ) ), 0.3 );
    roughnessFactor = sqrt( min( 1.0, roughnessFactor * roughnessFactor + spread ) );
  }`;

// A silk's gloss is a stripe of light drawn out along its floats, but what
// it mirrors of the room is a blur: no satin shows the balusters of a stair
// in its folds. The light of the lamps keeps the silk's own roughness; the
// reflected room is looked up as if from a cloth a good deal rougher.
const SILK_IBL = THREE.ShaderChunk.lights_fragment_maps.replace(
  'getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness,',
  'getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, min( 1.0, material.roughness * 1.15 + 0.06 ),',
);

const CREASE_CHUNK = THREE.ShaderChunk.normal_fragment_maps.replace(
  'mapN.xy *= normalScale;',
  `mapN.xy *= normalScale;
  mapN.xy += ( texture2D( uCreaseMap, vNormalMapUv * uCrease.x ).xy * 2.0 - 1.0 ) * uCrease.y;`,
) + `
  // Where a fold turns away, the smoothed normal of its lip can face away
  // from the eye on a face still turned toward it: the silk's sheen and
  // Fresnel gloss, at their grazing maximum there, would draw a hairline of
  // light along every fold. Turn it back to just short of edge-on.
  {
    vec3 vEye = normalize( vViewPosition );
    normal = normalize( normal + vEye * max( 0.0, 0.22 - dot( normal, vEye ) ) );
  }`;

// A material's copy that keeps its shader hooks, which clone() drops.
function cloneMat(mat) {
  const m = mat.clone();
  m.onBeforeCompile = mat.onBeforeCompile;
  m.customProgramCacheKey = mat.customProgramCacheKey;
  return m;
}

// Skin lets light in: the diffuse term wraps past the terminator, red
// furthest, green and blue less, the way light scattered under the skin
// warms the edge of a shadow instead of cutting it off.
const SKIN_CHUNK = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
  `{
    float ndl = dot( geometryNormal, directLight.direction );
    vec3 w = vec3( 0.55, 0.22, 0.14 );
    vec3 wrapped = saturate( ( vec3( ndl ) + w ) / ( 1.0 + w ) );
    wrapped *= wrapped;
    reflectedLight.directDiffuse += wrapped * directLight.color * diffuseBRDF * ( 1.0 - F );
  }`,
);
export function withSkinScatter(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', SKIN_CHUNK);
  };
  mat.customProgramCacheKey = () => 'skin-sss';
  return mat;
}

// Skin for the sculpted heads (tools/humans): the painted albedo, a tint
// the figure's complexion multiplies; the sculpt's normals with pores tiled
// over them; a second, tighter specular lobe for the skin's oil; and light
// scattered under the skin, which wraps past the terminator (red furthest)
// and shines through where the flesh is thin, the ears and the nostrils.
// Light scatters further through skin in red than in blue: the diffuse
// takes the fine relief (pores, creases) mostly in blue, the red seeing a
// softer surface, and the shading wraps past the terminator most in red.
const HSKIN_LIGHT = 'float gSkinThin = 0.2;\nvec3 gSkinGeo = vec3( 0.0, 0.0, 1.0 );\nfloat gLip = 0.0;\nvec3 gEarLat = vec3( 1.0, 0.0, 0.0 );\nfloat gEarK = 0.0;\n' + THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
  `{
    vec3 L = directLight.direction;
    vec3 ndl = vec3( dot( normalize( mix( geometryNormal, gSkinGeo, 0.7 ) ), L ),
      dot( normalize( mix( geometryNormal, gSkinGeo, 0.35 ) ), L ), dot( geometryNormal, L ) );
    vec3 w = vec3( 0.4, 0.17, 0.11 ) * ( 0.7 + 0.6 * gSkinThin );
    vec3 wrapped = saturate( ( ndl + w ) / ( 1.0 + w ) );
    wrapped *= wrapped;
    reflectedLight.directDiffuse += wrapped * directLight.color * diffuseBRDF * ( 1.0 - F );
    vec3 th = normalize( directLight.direction + geometryNormal * 0.3 );
    // (an ear is lit through only by a light on its own side of the head:
    // the skull stands between it and a light across the head, which lit
    // both ears from behind like a pair of lanterns)
    float occ = mix( 1.0, smoothstep( EAR_OCC, dot( L, gEarLat ) ), gEarK );
    float tr = pow( saturate( dot( geometryViewDir, -th ) ), 4.0 ) * pow( gSkinThin, EAR_POW ) * occ;
    reflectedLight.directDiffuse += tr * directLight.color * EAR_COL * material.diffuseColor * EAR_TR;
  }`,
).replace(
  // Light that reaches skin from all round, the room's ambient and its
  // environment, has mostly come out of it some way from where it went in:
  // the blood it passed takes the blue out. Kept the room's colour (the
  // violet of the sky term, on skin, read as bruising in the hollows above
  // the collarbones and down the neck), its cool excess is taken out.
  'reflectedLight.indirectDiffuse += diffuse;', 'reflectedLight.indirectDiffuse += skinAmbient( diffuse );',
).replace('reflectedLight.indirectDiffuse += indirectDiffuse;', 'reflectedLight.indirectDiffuse += skinAmbient( indirectDiffuse );')
  .replace('void RE_IndirectDiffuse_Physical(', `vec3 skinAmbient( vec3 c ) {
  // (only the cool excess: candlelit warmth is left as it is, and so is the
  // brightness)
  // (the probes' harmonics ring a little below zero on the far side of a
  // head from the light: taken as they come, the luminance ratio below ran
  // away there and lit the back of the head like a lamp)
  c = max( c, vec3( 0.0 ) );
  vec3 w = vec3( c.r, min( c.g, c.r * 0.97 ), min( c.b, c.r * 0.88 ) );
  const vec3 lw = vec3( 0.2126, 0.7152, 0.0722 );
  float lc = dot( c, lw ), lv = dot( w, lw );
  // where there is next to no red to warm it, the light is left as it was
  w = lv > 0.25 * lc ? w * ( lc / lv ) : c;
  return mix( c, w, SKIN_WARM );
}
void RE_IndirectDiffuse_Physical(`);
// `hair`: the colour the scalp takes under the wig (null: bare, as under
// a hat or a hood); `coif`: a black silk coif, under a hood, round the mask
// An old face: the lines that years fold into it, as a height drawn over the
// sculpt in the head's own frame (metres about the midpoint of the eyes,
// x across, y up) and turned into a bent normal by its screen derivatives,
// with a little shadow in each crease; and heavy grey brows.
const AGE_CHUNK = `
varying vec3 vAgePos;
uniform vec3 uEyeMid;
uniform float uAge;
float agCrease( float d, float w ) { return exp( - d * d / ( w * w ) ); }
float agSeg( vec2 p, vec2 a, vec2 b ) { vec2 pa = p - a, ba = b - a; float h = clamp( dot( pa, ba ) / dot( ba, ba ), 0.0, 1.0 ); return length( pa - ba * h ); }
float agHash( float n ) { return fract( sin( n ) * 43758.5453 ); }
float agNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  float n = i.x + i.y * 57.0 + i.z * 113.0;
  return mix( mix( mix( agHash( n ), agHash( n + 1.0 ), f.x ), mix( agHash( n + 57.0 ), agHash( n + 58.0 ), f.x ), f.y ),
              mix( mix( agHash( n + 113.0 ), agHash( n + 114.0 ), f.x ), mix( agHash( n + 170.0 ), agHash( n + 171.0 ), f.x ), f.y ), f.z );
}
float ageHeight( vec3 q, out float cav, out float brow, out float shade ) {
  float x = q.x, y = q.y, ax = abs( x ), h = 0.0, c;
  cav = 0.0; brow = 0.0;
  // the eyes sunk deep in their sockets, the cheeks fallen in under the bone
  float dxe = ax - 0.0344;
  shade = exp( - ( dxe * dxe / 0.00028 + ( y + 0.002 ) * ( y + 0.002 ) / 0.00018 ) ) * 0.8;
  shade += exp( - ( ( ax - 0.045 ) * ( ax - 0.045 ) / 0.00012 + ( y + 0.05 ) * ( y + 0.05 ) / 0.0003 ) ) * 0.55;
  shade += exp( - ( ( ax - 0.058 ) * ( ax - 0.058 ) / 0.00008 + ( y - 0.022 ) * ( y - 0.022 ) / 0.0002 ) ) * 0.4;
  float front = smoothstep( -0.055, -0.03, q.z );
  // the forehead: four long furrows, arched a little, broken here and there
  for ( int k = 0; k < 4; k++ ) {
    float fk = float( k );
    float yk = 0.036 + fk * 0.0088 - 3.5 * x * x + 0.0012 * sin( x * 70.0 + fk * 1.7 );
    float run = ( 1.0 - smoothstep( 0.038 + 0.004 * fk, 0.056, ax ) ) * ( 0.55 + 0.45 * smoothstep( -0.3, 0.6, sin( x * 95.0 + fk * 2.3 ) ) );
    c = agCrease( y - yk, 0.0016 ) * run * ( 1.0 - 0.15 * fk );
    h -= 0.00045 * c; cav = max( cav, c * 0.45 );
  }
  // the frown: two short upright lines between the brows
  c = agCrease( ax - 0.0062 - 0.06 * ( y - 0.012 ), 0.0008 ) * smoothstep( 0.008, 0.014, y ) * ( 1.0 - smoothstep( 0.024, 0.032, y ) );
  h -= 0.0005 * c; cav = max( cav, c );
  // crow's feet fanning from the outer corner of each eye
  vec2 cf = vec2( ax - 0.049, y + 0.001 );
  float r = length( cf ), th = atan( cf.y, cf.x );
  c = smoothstep( 0.6, 0.95, 0.5 + 0.5 * cos( th * 7.0 + r * 60.0 ) ) * smoothstep( 0.002, 0.006, r ) * ( 1.0 - smoothstep( 0.008, 0.015, r ) ) * smoothstep( -1.1, -0.5, -abs( th ) );
  h -= 0.00022 * c; cav = max( cav, c * 0.35 );
  // the hollows under the eyes, a crescent and a fainter one below it
  float dx = ax - 0.0344;
  c = agCrease( y + 0.0135 - 22.0 * dx * dx, 0.0014 ) * ( 1.0 - smoothstep( 0.012, 0.02, abs( dx ) ) );
  c += 0.5 * agCrease( y + 0.021 - 14.0 * dx * dx, 0.0018 ) * ( 1.0 - smoothstep( 0.01, 0.02, abs( dx + 0.003 ) ) );
  h -= 0.0005 * c; cav = max( cav, min( c, 1.0 ) );
  // the folds from the wings of the nose to the corners of the mouth, and
  // on down to the jaw
  c = agCrease( agSeg( vec2( ax, y ), vec2( 0.02, -0.03 ), vec2( 0.033, -0.074 ) ), 0.0034 );
  h -= 0.0013 * c; cav = max( cav, c * 0.75 );
  c = agCrease( agSeg( vec2( ax, y ), vec2( 0.03, -0.08 ), vec2( 0.034, -0.094 ) ), 0.003 ) * 0.5;
  h -= 0.0005 * c; cav = max( cav, c * 0.4 );
  // fine crêpe over the cheeks
  h -= 0.00008 * ( 0.5 + 0.5 * sin( x * 900.0 + y * 400.0 ) * sin( y * 1100.0 - x * 300.0 ) ) * smoothstep( 0.02, 0.04, ax ) * ( 1.0 - smoothstep( -0.07, -0.02, -y - 0.0 ) );
  // the brows: thick at the inner end, thinning as they arch outward, in
  // stiff grey hairs that run along them
  float bx = ax - 0.012, bu = clamp( bx / 0.046, 0.0, 1.0 );
  float by = 0.0175 + 0.0075 * sin( bu * 3.1 ) - 0.002 * bu;
  float bw = mix( 0.0055, 0.0024, bu );
  float band = ( 1.0 - smoothstep( bw * 0.6, bw, abs( y - by ) ) ) * smoothstep( -0.002, 0.003, bx ) * ( 1.0 - smoothstep( 0.042, 0.05, bx ) );
  // (streaked along the brow in strands about a millimetre across)
  float hairs = agNoise( vec3( ( y - by ) * 2600.0 + bx * 500.0, bx * 120.0, 0.5 ) );
  brow = band * mix( 0.5, 1.0, smoothstep( 0.25, 0.6, hairs ) );
  // (the lips thinned and paled with the years)
  shade = max( shade, 0.0 );
  h += 0.0001 * brow;
  return h * front;
}
`;

// What a low back to the gown bares, which the woman's sculpt left as
// smooth as a shop dummy's (lit evenly it read as a pale panel): the
// furrow of the spine between the long muscles either side of it, rising
// to the knuckle of the last vertebra of the neck and the one below it;
// the spines of the shoulder blades running out and up to the points of
// the shoulders, the hollows above them, and the inner edges of the
// blades going down under the gown. Too fine for the sculpt's vertices
// (a centimetre and more apart there), so a relief of the shading, in
// metres in the figure's frame, its slope taken across the pixels as the
// lips' creases are; and a little shade down in its hollows.
const BACK_RELIEF = (k) => `{
    vec3 bq = vLipQ + vec3( 0.0, 1.64, 0.01 );
    float bax = abs( bq.x );
    float bk = smoothstep( -0.03, -0.05, bq.z ) * smoothstep( 1.3, 1.33, bq.y ) * ( 1.0 - smoothstep( 1.49, 1.51, bq.y ) ) * ( 1.0 - smoothstep( 0.16, 0.19, bax ) );
    // (broad and soft: drawn narrow, the furrow read as a scar and the
    // vertebra as a button sewn on)
    float bw = smoothstep( 1.3, 1.34, bq.y ) * ( 1.0 - smoothstep( 1.42, 1.46, bq.y ) );
    float bh = - 0.0018 * exp( - pow2( bq.x / 0.012 ) ) * bw;
    bh += 0.0012 * exp( - pow2( ( bax - 0.027 ) / 0.016 ) ) * bw;
    bh += 0.0018 * exp( - pow2( bq.x / 0.011 ) - pow2( ( bq.y - 1.462 ) / 0.01 ) );
    bh += 0.001 * exp( - pow2( bq.x / 0.009 ) - pow2( ( bq.y - 1.441 ) / 0.008 ) );
    float bs = ( bax - 0.05 ) / 0.1;
    float bsw = smoothstep( - 0.15, 0.15, bs ) * ( 1.0 - smoothstep( 0.85, 1.1, bs ) );
    float bys = 1.41 + 0.035 * bs;
    bh += 0.0012 * exp( - pow2( ( bq.y - bys ) / 0.009 ) ) * bsw;
    bh -= 0.0012 * exp( - pow2( ( bq.y - bys - 0.021 ) / 0.012 ) ) * smoothstep( 0.0, 0.25, bs ) * ( 1.0 - smoothstep( 0.6, 0.9, bs ) );
    float bxm = 0.054 + 0.006 * ( 1.41 - bq.y ) / 0.1;
    bh += 0.0012 * exp( - pow2( ( bax - bxm ) / 0.014 ) ) * smoothstep( 1.3, 1.34, bq.y ) * ( 1.0 - smoothstep( 1.39, 1.42, bq.y ) );
    bh *= bk * ${k.toFixed(2)};
    vec2 dB = vec2( dFdx( bh ), dFdy( bh ) );
    vec3 sp = - vViewPosition, sX = dFdx( sp ), sY = dFdy( sp );
    vec3 R1 = cross( sY, normal ), R2 = cross( normal, sX );
    float det = dot( sX, R1 ) * faceDirection;
    normal = normalize( abs( det ) * normal - sign( det ) * ( dB.x * R1 + dB.y * R2 ) );
    diffuseColor.rgb *= 1.0 - 0.1 * clamp( - bh / 0.002, 0.0, 1.0 );
  }
`;

// The lips, found in the head's own frame from the sculpt's landmarks
// (tools/humans: the upper lip's crest, the parting, the lower lip's, as
// [y, z]): the vermilion of each lip, the upper drawn up into the bow at
// the middle and both narrowing to the corners. Over it the lips are
// moist (a tight, bright highlight, strongest along the lower lip), rosier
// than the skin, thin enough for the light to redden through them, and
// creased in the fine upright lines that break the highlight; a pale roll
// of skin runs along the upper lip's border.
const LIP_CHUNK = `
uniform vec4 uLip;
varying vec3 vLipQ;
float lpHash( float n ) { return fract( sin( n ) * 43758.5453 ); }
float lpNoise( float x ) { float i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( lpHash( i ), lpHash( i + 1.0 ), f ); }
float lipMask( vec3 q, out float upper, out float border, out float lineH ) {
  float ax = abs( q.x ), W = uLip.w;
  float taper = sqrt( max( 0.0, 1.0 - ( ax / W ) * ( ax / W ) ) );
  // the upper lip's border: highest in two peaks either side of the dip
  // at the middle (Cupid's bow), coming down to the corners
  float top = uLip.y + ( uLip.x - uLip.y + 0.001 ) * pow( taper, 0.65 )
    + 0.0007 * exp( - pow( ( ax - 0.0062 ) / 0.0032, 2.0 ) ) - 0.0009 * exp( - pow( q.x / 0.0028, 2.0 ) );
  float bot = uLip.y - ( uLip.y - uLip.z + 0.0015 ) * pow( taper, 0.55 );
  float e = 0.0008;
  float inU = smoothstep( top + e, top - e, q.y ) * step( uLip.y - 0.0004, q.y );
  float inL = smoothstep( bot - e, bot + e, q.y ) * step( q.y, uLip.y + 0.0004 );
  float m = max( inU, inL ) * smoothstep( W, W - 0.004, ax ) * smoothstep( 0.115, 0.13, q.z );
  upper = inU;
  border = exp( - pow( ( q.y - top - 0.0011 ) / 0.0009, 2.0 ) ) * smoothstep( W, W * 0.5, ax ) * smoothstep( 0.115, 0.13, q.z );
  // fine upright creases, a millimetre or so apart, wavering, fading at
  // the corners and toward the parting
  float u = q.x * 1000.0 + 1.7 * lpNoise( q.y * 700.0 + q.x * 60.0 ) + 0.6 * lpNoise( q.x * 300.0 + 3.0 );
  float c = 0.5 + 0.5 * sin( u * 6.2832 );
  lineH = - pow( c, 6.0 ) * ( 0.6 + 0.4 * lpNoise( q.x * 900.0 + 7.0 ) ) * smoothstep( 0.0, 0.0025, abs( q.y - uLip.y ) ) * taper;
  return m;
}
`;

// (a cell's four random numbers, for the fine hairs at the hairline)
// Skin is never one colour. The blood shows through it unevenly: in faint
// blotches a couple of centimetres across with finer ones among them, and
// more where the skin is thin or the vessels lie near (the ears, the tip and
// wings of the nose, the chin, the caps of the shoulders, the breast where a
// flush rises), and its oil is uneven too, the gloss broken up with it.
// Drawn as one even tint, the bare shoulders and throats read as porcelain,
// or as vinyl where the light caught them.
const SKIN_NOISE = `float skHash( float n ) { return fract( sin( n ) * 43758.5453 ); }
float skNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  float n = i.x + i.y * 57.0 + i.z * 113.0;
  return mix( mix( mix( skHash( n ), skHash( n + 1.0 ), f.x ), mix( skHash( n + 57.0 ), skHash( n + 58.0 ), f.x ), f.y ),
              mix( mix( skHash( n + 113.0 ), skHash( n + 114.0 ), f.x ), mix( skHash( n + 170.0 ), skHash( n + 171.0 ), f.x ), f.y ), f.z );
}
`;
const skinLife = (H) => {
  const I = H.info, f = (v) => v.toFixed(4);
  const k = globalThis.__skinLife ?? 1.3;
  // (the landmarks are [height, depth] in the head's frame: depth 0.01
  // ahead of the shader's)
  return `{
    vec3 q = vLipQ, bq = vLipQ + vec3( 0.0, 1.64, 0.01 );
    float m1 = skNoise( bq * 42.0 ), m2 = skNoise( bq * 150.0 + 7.0 );
    float mot = ( m1 - 0.5 ) * 0.65 + ( m2 - 0.5 ) * 0.35;
    float ax = abs( q.x );
    float ear = smoothstep( 0.074, 0.088, ax ) * smoothstep( -0.085, -0.06, q.y ) * ( 1.0 - smoothstep( 0.03, 0.055, q.y ) )
      * smoothstep( -0.05, -0.025, q.z ) * ( 1.0 - smoothstep( 0.055, 0.08, q.z ) );
    float nose = exp( - ( q.x * q.x / 0.00028 + pow2( q.y - ${f(I.nose[0] - 0.002)} ) / 0.00016 ) ) * smoothstep( ${f(I.nose[1] - 0.05)}, ${f(I.nose[1] - 0.025)}, q.z );
    float chin = exp( - ( q.x * q.x / 0.0004 + pow2( q.y - ${f(I.chin[0] + 0.006)} ) / 0.0002 ) ) * smoothstep( ${f(I.chin[1] - 0.045)}, ${f(I.chin[1] - 0.02)}, q.z );
    float bx = abs( bq.x );
    float sh = exp( - ( pow2( bx - 0.155 ) / 0.0016 + pow2( bq.y - 1.43 ) / 0.0012 ) );
    float chest = exp( - ( bq.x * bq.x / 0.004 + pow2( bq.y - 1.33 ) / 0.0025 ) ) * smoothstep( 0.0, 0.06, bq.z );
    float flush = ( 0.3 * ear + 0.2 * nose + 0.1 * chin + 0.1 * sh + 0.09 * chest ) * ( 0.7 + 0.6 * m1 );
    flush *= ${f(k)} * ( 1.0 - gHair );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.0, 0.78, 0.77 ), clamp( flush, 0.0, 1.0 ) );
    // the blotches: rosier and sallower by turns, a little lighter and darker
    diffuseColor.rgb *= 1.0 + mot * vec3( 0.07, -0.015, -0.05 ) * ${f(k)} * ( 1.0 - gHair );
    roughnessFactor = clamp( roughnessFactor + ( mot * 0.1 - 0.05 * nose ) * ${f(k)} * ( 1.0 - gHair ), 0.0, 1.0 );
  }
  `;
};

const FINE_HASH = `vec4 fineHash( vec2 p ) {
  vec4 p4 = fract( p.xyxy * vec4( 0.1031, 0.1030, 0.0973, 0.1099 ) );
  p4 += dot( p4, p4.wzxy + 33.33 );
  return fract( ( p4.xxyz + p4.yzzw ) * p4.zywx );
}
`;

// Expressions for a bare lower face, as two morph targets on the sculpted
// head: [0] the corner of the mouth on the figure's own left (+x) drawn up
// into a smile, [1] the right. Both together are a smile, one alone a
// smirk. Each corner is drawn up, out and back into the cheek, the lips
// stretching after it, and the cheek above bunches up and forward, so the
// fold beside the mouth deepens of itself. Placed by the head's landmarks:
// the corners in line with the inner edge of each pupil, at the parting of
// the lips. (A copy of the head, for the faces that are seen: a masked
// face keeps the plain mesh.)
function faceNormals(P, I, n) {
  const N = new Float32Array(n * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < I.length; t += 3) {
    const i = I[t], j = I[t + 1], k = I[t + 2];
    a.set(P[j * 3] - P[i * 3], P[j * 3 + 1] - P[i * 3 + 1], P[j * 3 + 2] - P[i * 3 + 2]);
    b.set(P[k * 3] - P[i * 3], P[k * 3 + 1] - P[i * 3 + 1], P[k * 3 + 2] - P[i * 3 + 2]);
    c.crossVectors(a, b);
    for (const v of [i, j, k]) { N[v * 3] += c.x; N[v * 3 + 1] += c.y; N[v * 3 + 2] += c.z; }
  }
  for (let v = 0; v < n; v++) {
    const l = Math.hypot(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]) || 1;
    N[v * 3] /= l; N[v * 3 + 1] /= l; N[v * 3 + 2] /= l;
  }
  return N;
}

function withFace(base, H) {
  const I = H.info;
  if (!I || !I.mouth || !I.eyes) return base;
  return geo('face-' + base.uuid, () => {
    const g = base.clone();
    const P = g.attributes.position.array, n = g.attributes.position.count, idx = g.index.array;
    const my = I.mouth[0];
    const cx = Math.abs(I.eyes[0][0]) - 0.6 * I.eyeR;
    // the corner's depth: the front of the lips there
    let cz = -1;
    for (let i = 0; i < n; i++) {
      const X = Math.abs(P[i * 3]), Y = P[i * 3 + 1] - 1.64, Z = P[i * 3 + 2] - 0.01;
      if (Math.abs(X - cx) < 0.003 && Math.abs(Y - my) < 0.004) cz = Math.max(cz, Z);
    }
    if (cz < 0) return base;
    const N0 = faceNormals(P, idx, n);
    const pos = [], nrm = [];
    for (const s of [1, -1]) {
      const d = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const X = P[i * 3], Y = P[i * 3 + 1] - 1.64, Z = P[i * 3 + 2] - 0.01;
        const ax = s * X;
        const front = smooth(cz - 0.04, cz - 0.016, Z);
        if (front <= 0 || ax < -0.012 || Y > my + 0.07 || Y < my - 0.05) continue;
        // the corner, pulled (its upper and lower lip together, so the
        // parting stays closed there)
        const cxd = ax - cx, cyd = Y - my;
        const wc = Math.exp(-(cxd * cxd + 1.6 * cyd * cyd) / (0.015 * 0.015));
        // the cheek over it, bunched
        const kxd = ax - (cx + 0.012), kyd = Y - (my + 0.028);
        const wk = Math.exp(-(kxd * kxd + kyd * kyd) / (0.02 * 0.02));
        d[i * 3] = s * (0.004 * wc + 0.0012 * wk) * front;
        d[i * 3 + 1] = (0.006 * wc + 0.0034 * wk) * front;
        d[i * 3 + 2] = (-0.003 * wc + 0.002 * wk) * front;
      }
      const Pm = Float32Array.from(P);
      for (let i = 0; i < n * 3; i++) Pm[i] += d[i];
      const N1 = faceNormals(Pm, idx, n);
      const dn = new Float32Array(n * 3);
      for (let i = 0; i < n * 3; i++) dn[i] = N1[i] - N0[i];
      pos.push(new THREE.BufferAttribute(d, 3));
      nrm.push(new THREE.BufferAttribute(dn, 3));
    }
    g.morphAttributes.position = pos;
    g.morphAttributes.normal = nrm;
    g.morphTargetsRelative = true;
    return g;
  });
}

function humanSkin(H, color, hair = null, coif = false, age = 0, mask = null, choker = false, bare = false) {
  return cached(matCache, 'hskin-' + H.key + '-' + color + '-' + hair + (coif ? '-coif' : '') + (age ? '-age' + age : '') + (mask ? '-m' + mask : '') + (choker ? '-ck' : '') + (mask && maskWraps(mask, H, bare) ? '-mw' : ''), () => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(color).lerp(new THREE.Color(0xf2e6e0), 0.25),
      map: H.col, normalMap: H.nrm, aoMap: H.rao, roughnessMap: H.rao, roughness: 1,
      ior: 1.4, sheen: 0.22, sheenColor: new THREE.Color(0xffe4d8), sheenRoughness: 0.5,
      clearcoat: 0.14, clearcoatRoughness: 0.62, clearcoatRoughnessMap: H.rao, envMapIntensity: 0.55,
    });
    const rep = (H.info.uvMetres || 0.5) / 0.035;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPores = { value: H.pores };
      shader.uniforms.uMicro = { value: H.micro };
      shader.uniforms.uMaskSD = { value: mask ? maskShadeMap(H, mask, bare) : null };
      shader.uniforms.uMaskBox = { value: MASK_BOX };
      shader.uniforms.uMaskShade = { value: new THREE.Vector3(globalThis.__maskShadeW ?? 0.008, mask ? globalThis.__maskShade ?? 0.75 : 0, globalThis.__maskShadeDirect ?? 0.55) };
      shader.uniforms.uPore = { value: new THREE.Vector2(rep, 0.35) };
      // (the wig's own colour, as wigMaterial lifts it, in the shade of the
      // hair's underlayers)
      const hc = hair === null ? new THREE.Color(0) : new THREE.Color(hair);
      // (a powdered wig's roots are powdered too: grey at its hairline, they
      // read as grime on the neck)
      if (hair !== null) { const l = hc.getHSL({}).l; hc.multiplyScalar((1.7 - 0.7 * l) * 0.42 + 0.3 * l * l); }
      shader.uniforms.uHair = { value: new THREE.Vector4(hc.r, hc.g, hc.b, hair === null ? 0 : 0.92) };
      shader.uniforms.uCoif = { value: coif ? 1 : 0 };
      const I = H.info;
      shader.uniforms.uLip = { value: new THREE.Vector4(I.ul[0], I.mouth[0], I.ll[0], H.key === 'f' ? 0.0235 : 0.0255) };
      shader.fragmentShader = 'uniform sampler2D uPores, uMicro, uMaskSD;\nuniform vec4 uMaskBox;\nuniform vec3 uMaskShade;\nuniform vec2 uPore;\nuniform vec4 uHair;\nuniform float uCoif;\nvarying vec3 vScalp;\n' + hairRootGLSL(H.key) + FINE_HASH + SKIN_NOISE + shader.fragmentShader
        .replace('#include <lights_physical_pars_fragment>', HSKIN_LIGHT.replace('SKIN_WARM', (globalThis.__skinWarm ?? 0.85).toFixed(3)).replace('EAR_OCC', (globalThis.__earOcc ?? [-0.3, 0.25]).map((v) => v.toFixed(3)).join(', ')).replace('EAR_TR', (globalThis.__earTr ?? 0.45).toFixed(3)).replace('EAR_POW', (globalThis.__earPow ?? 3).toFixed(2)).replace('EAR_COL', `vec3( ${(globalThis.__earCol ?? [1, 0.45, 0.32]).map((v) => v.toFixed(3)).join(', ')} )`))
        .replace('#include <color_fragment>', `#include <color_fragment>
  // the hair's roots, and the fine hairs at its edge, over the scalp; a
  // hood's coif of black silk
  float gHair = smoothstep( 0.3, 1.0, vScalp.x ) * uHair.a, gCoif = vScalp.y * uCoif;
  // in front of the hairline the fine short hairs it starts with: single
  // ones, sparse and short far down the brow and thicker and longer toward
  // the combed hair they slip in under, each rooted at its own place, a
  // few millimetres long, leaning a little its own way and curving, and
  // tapering to its tip. Drawn at their own size (a twentieth of a
  // millimetre across, far finer than a pixel at speaking distance, so
  // each shows as a faint line, the lines together as a soft shading):
  // drawn a pixel wide they stood up the brow as a row of bars.
  // (In metres: hU along the hairline, hV up the skin, 0 at the combed
  // hair's roots as groom.py lays them; combed up and back, upright over
  // the brow and leaning back from the temples, hC across that lie.)
  vec3 hq = vLipQ - vec3( 0.0, 0.02, 0.035 );
  float hr = length( hq ), haz = atan( hq.x, hq.z );
  float hV = hr * ( asin( clamp( hq.y / hr, -1.0, 1.0 ) ) - hairRoot( haz ) );
  float hphi = sign( haz ) * ( 0.1 + 0.55 * smoothstep( 0.35, 1.3, abs( haz ) ) ) * ( 1.0 - smoothstep( 1.9, 2.4, abs( haz ) ) );
  float hC = haz * 0.088 - hV * tan( hphi );
  float hpx = max( length( vec2( dFdx( hC ), dFdy( hC ) ) ), length( vec2( dFdx( hV ), dFdy( hV ) ) ) );
  // (not on the ear: scalp()'s box about it)
  vec3 hea = step( vec3( 0.0855, -0.085, -0.04 ), vec3( abs( vLipQ.x ), vLipQ.y, vLipQ.z ) ) * step( vec3( -1.0, vLipQ.y, vLipQ.z ), vec3( 0.0, 0.055, 0.085 ) );${H.key === 'f' ? `
  // Over a lady's brow and temples the tint under the hair follows its
  // roots pixel by pixel and grows in only as the combed hair's own fade
  // does: from the head's vertices it began a few millimetres below the
  // roots and smeared, and under powdered hair it lay along the brow as a
  // pale band under a cut edge.
  gHair = mix( gHair, smoothstep( 0.0, ${(globalThis.__tintRamp ?? 0.006).toFixed(4)}, hV ) * uHair.a, ( 1.0 - smoothstep( 1.6, 2.0, abs( haz ) ) ) * ( 1.0 - hea.x * hea.y * hea.z ) );` : ''}
  if ( uHair.a > 0.0 && hV > -0.016 && hV < 0.004 && abs( haz ) < ${H.key === 'f' ? '2.4' : '3.2'} && hea.x * hea.y * hea.z < 0.5 ) {
    // one hair to a cell, 0.7 mm across and 4 mm up; none longer than
    // two cells, nor leaning further than two across
    const float CW = 0.0007, RH = 0.004;
    vec2 cell = floor( vec2( hC / CW, hV / RH ) );
    float bh = 0.0;
    for ( int j = -2; j <= 0; j ++ ) for ( int i = -2; i <= 2; i ++ ) {
      vec2 id = cell + vec2( float( i ), float( j ) );
      vec4 h = fineHash( id ), h2 = fineHash( id + vec2( 17.31, 5.17 ) );
      float v0 = ( id.y + h.y ) * RH;
      float near = smoothstep( -0.013, -0.0005, v0 );
      if ( h.x > 0.1 + 0.9 * near ) continue;
      float L = ( 0.002 + 0.0055 * h2.x ) * ( 0.5 + 0.5 * near );
      float t = ( hV - v0 ) / L;
      if ( t < 0.0 || t > 1.0 ) continue;
      float sl = ( h.w - 0.5 ) * 0.16, cv = ( h2.y - 0.5 ) * 0.2;
      float d = abs( hC - ( id.x + 0.1 + 0.8 * h.z ) * CW - L * ( sl * t + cv * t * t ) );
      float w = ( 0.000025 + 0.00005 * h2.z * near ) * ( 1.0 - 0.75 * t );
      // (its width spread over the pixels it crosses, so it keeps its
      // weight however near or far)
      float cov = min( 1.0, 2.0 * w / ( hpx + w ) ) * max( 0.0, 1.0 - 2.0 * d / ( hpx + w ) ) * smoothstep( 0.0, 0.05, t );
      bh = 1.0 - ( 1.0 - bh ) * ( 1.0 - cov );
    }
    diffuseColor.rgb = mix( diffuseColor.rgb, uHair.rgb * 0.8, bh * uHair.a );
  }
  {
    // at the nape, where the hair swept up from it (into a lady's chignon,
    // a gentleman's queue) thins out over the skin, the fine short hairs
    // it grows from lie thick enough to shade the skin a little with their
    // colour, fading over a centimetre or two down the neck, unevenly
    // (with only the hair's own tint there, which the scalp's curve under
    // the skull gathers into a few millimetres, its edge on the bare neck
    // read as a line it had been cut off at: dark hair on a pale neck
    // behind the ears most of all). The hairline as groom.py lays it
    // (hairline_elev, jag), about the skull's centre.
    vec3 sq = vLipQ - vec3( 0.0, 0.02, 0.035 );
    float saz = atan( sq.x, sq.z ), sa = abs( saz );
    float sbk = smoothstep( ${H.key === 'f' ? '2.2, 2.6' : '1.85, 2.25'}, sa );
    float sroot = hairRoot( saz );
    // (measured down the skin below the hairline, in metres: the neck runs
    // down under the skull, where the angle about its centre hardly
    // changes; longer here and shorter there, as the fine hairs grow)
    float sdn = length( sq ) * sin( sroot ) - sq.y;
    float slen = ${H.key === 'f' ? '0.017' : '0.013'} + 0.006 * sin( saz * 17.0 + 0.4 ) + 0.004 * sin( saz * 31.0 + 2.2 );
    float sfade = sbk * ( 1.0 - smoothstep( 0.0, slen, sdn ) );
    // (a soft tint only, deepest close under the hairline: broken into
    // bands round the neck it read as streaks combed down it, or as grime;
    // the hairs themselves are drawn one by one below)
    gHair = max( gHair, uHair.a * ${H.key === 'f' ? '0.4' : '0.38'} * sfade * sfade );
    // The fine hairs of the nape, combed up into the hair above with the
    // rest: rooted down the neck, sparse and short far down and thicker
    // toward the hairline, each leaning in a little toward the middle of the
    // neck as the hair is gathered up, and drawn at its own width (as at the
    // brow). Across the neck, the distance round from the middle of the
    // back (the azimuth wraps there).
    if ( uHair.a > 0.0 && sbk > 0.01 && sdn > -0.004 && sdn < slen + 0.008 ) {
      const float NW = 0.0007, NH = 0.0035;
      float bz = saz - sign( saz ) * 3.14159265;
      float nU = bz * 0.088, nV = - sdn;
      float npx = max( length( vec2( dFdx( nU ), dFdy( nU ) ) ), length( vec2( dFdx( nV ), dFdy( nV ) ) ) );
      vec2 ncell = floor( vec2( nU / NW, nV / NH ) );
      float nh = 0.0;
      for ( int j = -2; j <= 0; j ++ ) for ( int i = -2; i <= 2; i ++ ) {
        vec2 id = ncell + vec2( float( i ), float( j ) );
        vec4 h = fineHash( id + vec2( 311.7, 91.3 ) ), h2 = fineHash( id + vec2( 57.1, 203.9 ) );
        float v0 = ( id.y + h.y ) * NH;
        float nr = smoothstep( - slen - 0.006, - 0.002, v0 );
        if ( h.x > 0.08 + 0.8 * nr ) continue;
        float L = ( 0.002 + 0.005 * h2.x ) * ( 0.45 + 0.55 * nr );
        float t = ( nV - v0 ) / L;
        if ( t < 0.0 || t > 1.0 ) continue;
        float sl = - sign( bz ) * 0.18 + ( h.w - 0.5 ) * 0.35, cv = ( h2.y - 0.5 ) * 0.25;
        float d = abs( nU - ( id.x + 0.1 + 0.8 * h.z ) * NW - L * ( sl * t + cv * t * t ) );
        float w = ( 0.00002 + 0.00004 * h2.z * nr ) * ( 1.0 - 0.7 * t );
        float cov = min( 1.0, 2.0 * w / ( npx + w ) ) * max( 0.0, 1.0 - 2.0 * d / ( npx + w ) ) * smoothstep( 0.0, 0.08, t );
        nh = 1.0 - ( 1.0 - nh ) * ( 1.0 - cov );
      }
      gHair = max( gHair, nh * uHair.a * sbk * 0.85 );
    }
  }
  diffuseColor.rgb = mix( diffuseColor.rgb, uHair.rgb, gHair );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.012, 0.011, 0.013 ), gCoif );`)
        // the wig's side rolls shade the skin under them, the top of the
        // ear and the temple (groom.py roll_shade): far too small for the
        // shadow maps, and without it the rolls sat on the head unshadowed
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
  {
    float gRoll = mix( 1.0, vScalp.z, step( 0.001, uHair.a ) );
    reflectedLight.indirectDiffuse *= gRoll;
    reflectedLight.indirectSpecular *= gRoll;
    reflectedLight.directDiffuse *= mix( 1.0, gRoll, 0.85 );
    reflectedLight.directSpecular *= gRoll;
  }
  ${choker ? chokerShade(H) : ''}
  if ( uMaskShade.y > 0.0 ) {
    // the mask's contact shade: darkest at its edge, where it stands off
    // the skin on its padding, gone a centimetre out (maskShadeMap); only
    // the face itself, a centimetre or two behind the mask's front
    vec2 mq = ( vec2( vLipQ.x, vLipQ.y - 0.004 ) - uMaskBox.xy ) / uMaskBox.zw;
    vec4 ms = texture2D( uMaskSD, mq );
    float sd = ( ms.r - 0.5 ) * 0.04;
    float near = 1.0 - smoothstep( 0.012, 0.026, ms.g * 0.14 - ( vLipQ.z + 0.01 ) );
    float box = step( 0.0, mq.x ) * step( mq.x, 1.0 ) * step( 0.0, mq.y ) * step( mq.y, 1.0 );
    float mo = 1.0 - smoothstep( 0.0, uMaskShade.x, sd );
    mo = mo * mo * near * box * uMaskShade.y;
    reflectedLight.indirectDiffuse *= 1.0 - mo;
    reflectedLight.indirectSpecular *= ( 1.0 - mo ) * ( 1.0 - mo );
    reflectedLight.directDiffuse *= 1.0 - mo * uMaskShade.z;
    reflectedLight.directSpecular *= ( 1.0 - mo ) * ( 1.0 - mo );
  }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  gSkinThin = texture2D( roughnessMap, vRoughnessMapUv ).b * ( 1.0 - max( gHair, gCoif ) );
  // the ears: out at the sides of the head, beyond the cheeks
  gEarLat = normalize( vEarLat );
  gEarK = smoothstep( ${(globalThis.__earX ?? [0.052, 0.064]).map((v) => v.toFixed(3)).join(', ')}, abs( vLipQ.x ) );
  roughnessFactor = mix( roughnessFactor, 0.62, max( gHair, gCoif ) );`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  #ifdef USE_CLEARCOAT
    material.clearcoat *= 1.0 - max( gHair, gCoif );
  #endif
  #ifdef USE_SHEEN
    material.sheenColor *= 1.0 - max( gHair, gCoif * 0.6 );
  #endif`)
        .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(
          'mapN.xy *= normalScale;',
          `mapN.xy *= normalScale;
  // pores and the fine crossing lines at two scales: the fine ones below a
  // pixel at conversation distance, which still break the highlight up
  // (each pore's rim scatters it: rougher there), and coarser ones, the
  // open pores of the nose and cheeks
  vec3 pA = texture2D( uPores, vNormalMapUv * uPore.x ).xyz * 2.0 - 1.0;
  vec3 pB = texture2D( uMicro, vNormalMapUv * uPore.x * 0.29 ).xyz * 2.0 - 1.0;
  mapN.xy += pA.xy * uPore.y + pB.xy * uPore.y * 0.5;
  roughnessFactor = clamp( roughnessFactor + ( length( pA.xy ) + 0.7 * length( pB.xy ) ) * 0.3, 0.0, 1.0 );`) + '\n  gSkinGeo = nonPerturbedNormal;')
        // the lips (LIP_CHUNK)
        .replace('#include <emissivemap_fragment>', `${H.key === 'f' ? BACK_RELIEF(globalThis.__backRelief ?? 1.6) : ''}${skinLife(H)}{
    // court rouge, laid high on the apple of each cheek and drawn up
    // toward the temple under the mask: frank on the ladies, a touch on
    // the men (without it the powdered faces read as unpainted porcelain)
    vec2 rq = vec2( abs( vLipQ.x ) - 0.045 - 0.25 * max( 0.0, vLipQ.y + 0.036 ), vLipQ.y + 0.036 ) / vec2( 0.024, 0.021 );
    float rg = exp( - dot( rq, rq ) ) * smoothstep( 0.05, 0.085, vLipQ.z ) * ${((H.key === 'f' ? 0.8 : 0.22) * (1 - Math.min(1, age))).toFixed(3)};
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.0, 0.72, 0.74 ), rg );
  }
  {
    float lUp, lBorder, lLineH;
    gLip = lipMask( vLipQ, lUp, lBorder, lLineH ) * ( 1.0 - vMouth.x );
    if ( gLip > 0.001 ) {
      vec2 dH = vec2( dFdx( lLineH ), dFdy( lLineH ) ) * 0.000042 * gLip;
      vec3 sp = - vViewPosition, sX = dFdx( sp ), sY = dFdy( sp );
      vec3 R1 = cross( sY, normal ), R2 = cross( normal, sX );
      float det = dot( sX, R1 ) * faceDirection;
      normal = normalize( abs( det ) * normal - sign( det ) * ( dH.x * R1 + dH.y * R2 ) );
    }
    // rosier, a little deeper toward the parting, and darker in the creases
    float lIn = 1.0 - smoothstep( 0.0, 0.004, abs( vLipQ.y - uLip.y ) );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.98, 0.83, 0.85 ) * ( 1.0 - 0.18 * lIn ) * ( 1.0 + 0.25 * lLineH ), gLip );
    diffuseColor.rgb *= 1.0 + 0.07 * lBorder * ( 1.0 - gLip );
    // moist: smoother, most of all along the full of the lower lip
    roughnessFactor = mix( roughnessFactor, mix( 0.38, 0.48, lUp ) - 0.08 * lLineH, gLip );
    gSkinThin = max( gSkinThin, 0.55 * gLip );
    // where the lips meet, the faces bared as the jaw drops: a deep wet
    // crimson, in the shade of the lips themselves (assets.js)
    gLipIn = vMouth.y;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.24, 0.045, 0.05 ), gLipIn * 0.85 );
    roughnessFactor = mix( roughnessFactor, 0.3, gLipIn );
    // (soft to the light, but not thin: behind them is the mouth, not the
    // room, and a candle behind the head lit them through as an ear is lit,
    // a red spark in the parting)
    gSkinThin = mix( gSkinThin, 0.3, gLipIn );
  }
  #include <emissivemap_fragment>`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  #ifdef USE_CLEARCOAT
    // (moist, not varnished: a tight wet gleam over the whole lip read as
    // modern gloss on a rouged mouth)
    material.clearcoat = mix( material.clearcoat, 0.32, gLip );
    material.clearcoatRoughness = mix( material.clearcoatRoughness, 0.27, gLip );
    // (where the lips meet, the gleam is the upper lip's shadow's)
    material.clearcoat *= 1.0 - gLipIn;
  #endif`)
        // the inside of the mouth, in shadow behind the lips (assets.js)
        .replace('#include <opaque_fragment>', 'outgoingLight *= ( 1.0 - vMouth.x ) * ( 1.0 - 0.7 * gLipIn );\n#include <opaque_fragment>');
      shader.fragmentShader = 'varying vec2 vMouth;\nvarying vec3 vEarLat;\nfloat gLipIn = 0.0;\n' + LIP_CHUNK + shader.fragmentShader;
      shader.vertexShader = 'attribute vec2 mouth;\nvarying vec2 vMouth;\nattribute vec3 scalp;\nvarying vec3 vScalp;\nvarying vec3 vLipQ;\nvarying vec3 vEarLat;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vMouth = mouth;\n  vScalp = scalp;\n  vLipQ = position - vec3( 0.0, 1.64, 0.01 );')
        // (outward from the head on this vertex's side, carried by the
        // bones as the head turns, in view space)
        .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
  {
    vec3 lat = vec3( position.x >= 0.0 ? 1.0 : -1.0, 0.0, 0.0 );
  #ifdef USE_SKINNING
    lat = ( skinMatrix * vec4( lat, 0.0 ) ).xyz;
  #endif
    vEarLat = normalize( normalMatrix * lat );
  }`);
      if (age) {
        // (the eyes in the mesh's frame: the head's, raised to the neck)
        const e = H.info.eyes;
        shader.uniforms.uEyeMid = { value: new THREE.Vector3((e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2 + 1.64, (e[0][2] + e[1][2]) / 2 + 0.01) };
        shader.uniforms.uAge = { value: age };
        shader.vertexShader = 'varying vec3 vAgePos;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vAgePos = position;');
        shader.fragmentShader = AGE_CHUNK + shader.fragmentShader.replace('#include <emissivemap_fragment>', `{
    float aCav, aBrow, aShade;
    vec3 aQ = vAgePos - uEyeMid;
    float aH = ageHeight( aQ, aCav, aBrow, aShade ) * uAge * 1.6;
    vec2 dH = vec2( dFdx( aH ), dFdy( aH ) );
    vec3 sp = - vViewPosition, sX = dFdx( sp ), sY = dFdy( sp );
    vec3 R1 = cross( sY, normal ), R2 = cross( normal, sX );
    float det = dot( sX, R1 ) * faceDirection;
    normal = normalize( abs( det ) * normal - sign( det ) * ( dH.x * R1 + dH.y * R2 ) );
    // a Roman's skin, darkened and sallowed by seventy summers, mottled
    float aMot = agNoise( aQ * 90.0 + 3.0 ) * 0.7 + agNoise( aQ * 210.0 ) * 0.3;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.55, 0.15 ) ) ), 0.3 * uAge );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.8, 0.74, 0.66 ), uAge ) * ( 1.0 - 0.12 * smoothstep( 0.5, 0.8, aMot ) * uAge );
    // liver spots on the temples, the brow and the cheekbones
    float aSpot = smoothstep( 0.8, 0.9, agNoise( aQ * 130.0 + 11.0 ) * 0.8 + agNoise( aQ * 380.0 + 5.0 ) * 0.2 );
    aSpot *= smoothstep( 0.045, 0.07, abs( aQ.x ) + max( 0.0, aQ.y - 0.03 ) * 0.9 ) * smoothstep( 0.35, 0.6, agNoise( aQ * 30.0 + 2.0 ) );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.8, 0.7, 0.6 ), aSpot * 0.6 * uAge );
    // fine broken veins reddening the nose and the cheeks
    float aRed = exp( - ( aQ.x * aQ.x / 0.0002 + ( aQ.y + 0.03 ) * ( aQ.y + 0.03 ) / 0.0004 ) ) + 0.7 * exp( - ( ( abs( aQ.x ) - 0.042 ) * ( abs( aQ.x ) - 0.042 ) / 0.00015 + ( aQ.y + 0.03 ) * ( aQ.y + 0.03 ) / 0.0003 ) );
    aRed *= 0.6 + 0.4 * smoothstep( 0.4, 0.7, agNoise( aQ * 600.0 ) );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.04, 0.84, 0.8 ), min( aRed, 1.0 ) * 0.7 * uAge );
    diffuseColor.rgb *= ( 1.0 - 0.42 * aCav * uAge ) * ( 1.0 - 0.55 * aShade * uAge );
    // the lips: paler, nearer the colour of the skin about them
    float aLip = exp( - ( aQ.x * aQ.x / 0.00045 + ( aQ.y + 0.071 ) * ( aQ.y + 0.071 ) / 0.00006 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.55, 0.15 ) ) ) * vec3( 0.95, 0.84, 0.78 ), 0.75 * aLip * uAge );
    // iron-grey brows: dark hairs and white
    float aTone = agNoise( vec3( aQ.y * 3200.0 + abs( aQ.x ) * 600.0, abs( aQ.x ) * 160.0, 2.0 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.05, 0.045, 0.042 ), vec3( 0.26, 0.25, 0.24 ), smoothstep( 0.55, 0.75, aTone ) ), 0.35 * aBrow * uAge );
    roughnessFactor = min( 1.0, roughnessFactor + 0.15 * uAge + 0.3 * aBrow );
  }
  #include <emissivemap_fragment>`);
      }
    };
    mat.customProgramCacheKey = () => 'hskin' + (age ? '-age' : '') + [globalThis.__earTr, globalThis.__earOcc, globalThis.__earX, globalThis.__earPow, globalThis.__earCol].join('/');
    if (age) {
      // an old skin: drier, its sheen and its varnish gone
      mat.sheen *= 0.5;
      mat.clearcoat *= 0.4;
    }
    return mat;
  });
}

// The groomed wigs: each ribbon a lock of hairs (the lock texture thins its
// edges into single hairs, alpha-to-coverage softening them), shaded darker
// toward the scalp and the underlayers (vertex colours). The shine runs
// across the strands (Kajiya-Kay, from each lock's direction): a white
// highlight shifted toward the tips and a second, broader one in the colour
// of the hair, light that has passed through the strand.
// Where the camera's key light hangs (main.js moves it, in world space).
// It is there to show a figure's form from the third-person camera, not a
// lamp in the room: hair, which mirrors any light along its strands, would
// otherwise catch it like a flash photograph, a silver sheen over the whole
// back of the head.
export const WIG_KEY = { value: new THREE.Vector3(0, -1000, 0) };
// The strands' shine from the room's lamps and candles: x the white lobe's
// strength, y its tightness, z how far each hair's lobe strays from its
// neighbours', w the coloured lobe's strength; WIG_TUNE2.x how far the white
// lobe takes the hair's colour, y and z the overhead lamp's white lobe's
// strength and colour likewise. Shared, so a film can sweep them live. At
// full strength, a wide lobe straying far, dark hair under a chandelier read
// blonde from behind (a bright fan over the crown, single hairs lit white
// like grey ones); half as strong, tighter, steadier, warmed a little by the
// hair it lies on, it reads as brown hair with a sheen on it.
export const WIG_TUNE = { value: new THREE.Vector4(0.5, 180, 0.6, 0.8) };
export const WIG_TUNE2 = { value: new THREE.Vector4(0.35, 0.85, 0.4, 0) };
// The drawing buffer's height in pixels (main.js sets it on a resize): the
// hairline's finest hairs are drawn no finer than a pixel.
export const WIG_VIEW_H = { value: 720 };
// (gNear: how far single hairs are resolved, 1 where a lock is many pixels
// across, 0 where it is a stroke or two; gSpread: how much the hairs under
// one pixel differ in direction, more the more of them it holds)
const WIG_LIGHT = `float gLock = 1.0;
float gRoll = 0.0;
float gFine = 0.5;
float gNear = 1.0;
float gSpread = 0.0;
// The strands' lobe as a pixel sees it. Close to, a tight line of light on
// each hair; across a room a pixel holds many hairs lying a little apart,
// and what it shows is their highlights together, a broader, dimmer band
// (the energy kept). A tight lobe sampled once per pixel there flickered
// into stripes and made a powdered head look like a cauliflower.
float wigLobe( float t, float n ) {
  float ne = n / ( 1.0 + n * gSpread );
  return pow( max( 0.0, 1.0 - t * t ), ne ) * sqrt( ne / n );
}
` + THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  // (nor the moon's in the soft sheen at the grazing edge: it drew
  // blue-grey streaks along the side rolls seen from behind)
  'sheenSpecularDirect += irradiance * BRDF_Sheen(',
  'sheenSpecularDirect += irradiance * ( 1.0 - smoothstep( 0.1, 0.45, ( directLight.color.b - directLight.color.r ) / max( directLight.color.b, 1e-4 ) ) ) * BRDF_Sheen(',
).replace(
  'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
  `reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F ) * 0.75;
  {
    vec3 T = normalize( vStrand );
    vec3 Hh = normalize( directLight.direction + geometryViewDir );
    // each hair's scales tilt it a little differently: the shift jittered
    // hair by hair, so the highlight breaks into strands along the lock
    float jit = ( gLock - 0.55 + 0.6 * ( gFine - 0.5 ) ) * uWigVar * uWigTune.z * mix( 1.0, uRollJit, gRoll );
    vec3 T1 = normalize( T + geometryNormal * ( 0.12 + 0.3 * jit ) ), T2 = normalize( T - geometryNormal * ( 0.18 + 0.36 * jit ) );
    float t1 = dot( T1, Hh ), t2 = dot( T2, Hh );
    float s1 = wigLobe( t1, uWigTune.y );
    float s2 = pow( max( 0.0, 1.0 - t2 * t2 ), 16.0 );
    float wrap = saturate( dot( geometryNormal, directLight.direction ) * 0.6 + 0.4 );
    // deep in the hair, under the locks above, the light is half spent
    #ifdef USE_COLOR_ALPHA
      float deep = vColor.r * vColor.r;
    #else
      float deep = 1.0;
    #endif
    // the highlight lies on single hairs, not evenly across the lock: the
    // lock's own light and dark tempered, and each hair (finer than the
    // texture holds) brighter or duller than the next
    float hairs = mix( 1.0, mix( mix( 1.0, gLock * gLock * 2.2, 0.65 ), 0.9, uWigEven ) * mix( 1.0, 0.2 + 2.4 * gFine * gFine, gNear ), uWigVar );
    // (the candles' glint, not the night's: the blue moonlight that tints
    // the château's shadows reaches every room unshadowed, and along the
    // hair's tight lobe it drew violet streaks through dark hair)
    vec3 lc = directLight.color;
    lc *= 1.0 - smoothstep( 0.1, 0.45, ( lc.b - lc.r ) / max( lc.b, 1e-4 ) );
    // (and only a little of the camera's key light: see WIG_KEY)
    vec3 kv = ( viewMatrix * vec4( uWigKey, 1.0 ) ).xyz - geometryPosition;
    lc *= 1.0 - 0.75 * smoothstep( 0.9985, 0.9996, dot( directLight.direction, normalize( kv ) ) );
    vec3 rt = mix( vec3( 1.0 ), material.diffuseColor / max( max( material.diffuseColor.r, material.diffuseColor.g ), max( material.diffuseColor.b, 1e-4 ) ), uWigTune2.x );
    reflectedLight.directSpecular += lc * wrap * deep * ( uWigR * uWigTune.x * s1 * hairs * rt + uWigTune.w * 0.24 * s2 * material.diffuseColor * 2.0 * ( 0.5 + 0.5 * hairs ) ) * uWigShine;
    // light through a strand and round it: the hair's diffuse goes as the
    // sine of the light's angle to the strand, wrapped
    float tl = dot( T, directLight.direction );
    float kd = sqrt( max( 0.0, 1.0 - tl * tl ) ) * saturate( dot( geometryNormal, directLight.direction ) * 0.5 + 0.5 );
    reflectedLight.directDiffuse += directLight.color * BRDF_Lambert( material.diffuseColor ) * kd * 0.35;
    // and with the light behind the hair, what comes through it: the thin
    // edges of each lock glow in the hair's own colour, a halo round the
    // head against a candle
    float back = saturate( dot( - directLight.direction, geometryViewDir ) );
    float edge = 1.0 - saturate( abs( dot( geometryNormal, geometryViewDir ) ) );
    // (at the thin edge only: a third of it everywhere the light was behind
    // the head lit the whole back of a powdered pouf facing the camera, and
    // against a candle it burned out into a white halo with a bloom round
    // it; powder, scattering more than it passes on, the least)
    reflectedLight.directDiffuse += directLight.color * material.diffuseColor * pow( back, 6.0 ) * ( uWigBack.x + uWigBack.y * edge * edge ) * ( 1.2 - gLock * 0.6 ) * ( 1.0 - uWigBack.z * uWigPowder );
  }`,
).replace(
  'reflectedLight.indirectSpecular += indirectSpecular;',
  `// (the room's reflection in the hair in candle colour: the blurred night
  // window in it laid steel-blue streaks along the side locks seen edge-on)
  reflectedLight.indirectSpecular += vec3( dot( indirectSpecular, vec3( 0.3, 0.59, 0.11 ) ) ) * vec3( 1.0, 0.86, 0.68 );
  {
    // the room's light from overhead (the chandeliers, the painted ceiling)
    // is a broad lamp above every head, and hair mirrors it as it mirrors a
    // candle: as a band of sheen lying across the strands, not the round
    // blur of the environment's own reflection. Dark hair is all in this
    // shine; without it black hair is a hole in the picture
    vec3 Lu = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
    vec3 T = normalize( vStrand );
    vec3 Hh = normalize( Lu + geometryViewDir );
    float jit = ( gLock - 0.55 + 0.6 * ( gFine - 0.5 ) ) * uWigVar * mix( 1.0, uRollJit, gRoll );
    vec3 T1 = normalize( T + geometryNormal * ( 0.12 + 0.3 * jit ) ), T2 = normalize( T - geometryNormal * ( 0.18 + 0.36 * jit ) );
    float t1 = dot( T1, Hh ), t2 = dot( T2, Hh );
    // (narrow: broad, the band greyed the whole crown, and dark hair
    // read as grizzled; a tight band, brighter, broken hair by hair)
    float s1 = 1.5 * wigLobe( t1, 150.0 );
    float s2 = pow( max( 0.0, 1.0 - t2 * t2 ), 10.0 );
    float wrap = saturate( dot( geometryNormal, Lu ) * 0.5 + 0.5 );
    #ifdef USE_COLOR_ALPHA
      float deep = vColor.r * vColor.r;
    #else
      float deep = 1.0;
    #endif
    float hairs = mix( 1.0, mix( mix( 1.0, gLock * gLock * 2.2, 0.65 ), 0.9, uWigEven ) * mix( 1.0, 0.2 + 2.4 * gFine * gFine, gNear ), uWigVar );
    // (lit by candles: the overhead lamp is warm whatever tint the
    // room's ambient takes from the night at the windows, which laid a
    // violet sheen along dark hair)
    vec3 lamp = vec3( dot( irradiance, vec3( 0.3, 0.59, 0.11 ) ) ) * vec3( 1.0, 0.86, 0.68 );
    vec3 rt = mix( vec3( 1.0 ), material.diffuseColor / max( max( material.diffuseColor.r, material.diffuseColor.g ), max( material.diffuseColor.b, 1e-4 ) ), uWigTune2.z );
    reflectedLight.indirectSpecular += lamp * RECIPROCAL_PI * uWigEnv * wrap * deep
      * ( uWigR * uWigTune2.y * s1 * hairs * rt + 0.2 * s2 * material.diffuseColor * 2.0 * ( 0.5 + 0.5 * hairs ) ) * uWigShine;
  }`,
);
// the combed surface (H.shell) and the locks over it (H.lock), as the wig
// geometry's two groups draw them
function wigMaterials(H, color) {
  return [wigMaterial(H, color, H.shell), wigMaterial(H, color, H.lock), wigMaterial(H, color, H.lock, true)];
}
// (fuzz: the hairline's fine hairs, groom.py's last group, each a ribbon a
// few times as wide as the hair it carries)
function wigMaterial(H, color, tex = H.lock, fuzz = false) {
  // a lady's dressed hair is pomaded and powdered over its pad: smoother
  // than a gentleman's, its hairs lying together, the strands' light and
  // dark evened out
  const dressed = H.key === 'f';
  // (and powdered, the locks over the combed hair as even as it is: their
  // texture's own light and dark, kept, drew each lock across a powdered
  // crown as a darker, greyer blade, the whole pouf a bundle of straw)
  const powder = dressed ? THREE.MathUtils.smoothstep(new THREE.Color(color).getHSL({}).l, 0.25, 0.45) : 0;
  const even = dressed ? (tex === H.lock ? 0.4 + 0.32 * powder : 0.72) : 0;
  return cached(matCache, 'wig-' + color + (tex === H.lock ? '' : '-shell') + (fuzz ? '-fuzz' : '') + (dressed ? '-f' : ''), () => {
    const c = new THREE.Color(color);
    // (powder fills the gaps between a lady's hairs: at full relief her
    // powdered pouf was ruled with dark lines between the strands, a straw
    // broom rather than dressed hair; pomaded dark hair keeps more of it)
    const flatten = dressed ? 1 - 0.6 * c.getHSL({}).l : 1;
    const mat = new THREE.MeshPhysicalMaterial({
      // (the hair textures are mid-grey: lift dark hair, less so powdered)
      color: c.clone().multiplyScalar(1.7 - 0.7 * c.getHSL({}).l), map: tex, vertexColors: true,
      alphaTest: 0.45, alphaToCoverage: true, bumpMap: tex, bumpScale: (tex === H.lock ? 0.8 : 0.4) * (1 - 0.8 * even) * flatten,
      side: THREE.DoubleSide, roughness: 0.7, specularIntensity: 0.12,
      // (the soft edge-light in the hair's own colour: greyed toward white, it
      // frosted dark hair at every grazing edge)
      sheen: 0.12, sheenColor: c.clone().multiplyScalar(1.6).lerp(new THREE.Color(0xffffff), 0.03 + 0.12 * c.getHSL({}).l), sheenRoughness: 0.5, envMapIntensity: 0.2,
    });
    // powder dulls the shine; dark hair is mostly its shine, a near-white
    // lobe off the strands' surface (its colour long since absorbed within)
    const l = c.getHSL({}).l;
    const shine = 1.0 - 0.6 * l;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWigShine = { value: shine };
      shader.uniforms.uWigEven = { value: even };
      shader.uniforms.uWigPowder = { value: globalThis.__wigPowder ?? powder };
      shader.uniforms.uWigR = { value: 0.2 + 0.4 * (1 - l) * (1 - l) };
      shader.uniforms.uWigEnv = { value: globalThis.__wigEnv ?? 3.0 };
      // how far each hair's highlight strays from its neighbours': a little
      // breaks the shine into strands, much stripes it like straw (a lady's
      // dressed hair the least)
      shader.uniforms.uWigVar = { value: globalThis.__wigVar ?? (dressed ? 0.35 : 0.45) };
      shader.uniforms.uWigKey = WIG_KEY;
      shader.uniforms.uWigTune = WIG_TUNE;
      shader.uniforms.uWigTune2 = WIG_TUNE2;
      // (for the film tools: the live uniforms, to switch terms on and off)
      mat.userData.wigU = shader.uniforms;
      shader.uniforms.uWigViewH = WIG_VIEW_H;
      shader.uniforms.uRollFray = { value: globalThis.__rollFray ?? 0.5 };
      // Hair wound round a side roll lies less evenly than hair combed
      // flat: each hair's highlight strays round the roll several times as
      // far as its neighbour's on the crown, and the lobe is broader, so the
      // shine is a band broken into single hairs. With the crown's, every
      // roll was a dark pipe with one hard orange line along it.
      shader.uniforms.uRollJit = { value: globalThis.__rollJit ?? 6 };
      shader.uniforms.uRollSpread = { value: globalThis.__rollSpread ?? 0.02 };
      // (and the turns of hair round a roll kept in its colour and relief:
      // evened out and flattened as the combed crown is, a powdered roll was
      // a smooth pale foam tube)
      shader.uniforms.uWigBack = { value: new THREE.Vector3(...(globalThis.__wigBack ?? [0.08, 1.0, 0.4])) };
      shader.uniforms.uRollTex = { value: globalThis.__rollTex ?? 0.6 };
      shader.uniforms.uRollBump = { value: globalThis.__rollBump ?? 3 };
      shader.vertexShader = 'attribute vec3 strand;\nvarying vec3 vStrand;\nuniform float uWigViewH;\nvarying float vWigThin;\nvarying float vWigNape;\n' + shader.vertexShader.replace(
        '#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  vStrand = normalMatrix * strand;
  vWigThin = 1.0;
  // (behind and below the ears, where the hair is drawn up from the nape)
  vWigNape = smoothstep( ${(globalThis.__napeZ ?? [0.0, -0.04])[0].toFixed(3)}, ${(globalThis.__napeZ ?? [0.0, -0.04])[1].toFixed(3)}, position.z ) * smoothstep( -0.1, 0.35, strand.y );`);
      // The hairline's fine hairs are ribbons a third of a millimetre wide,
      // finer than a pixel at speaking distance: drawn so, the multisampling
      // caught each one here and there along its length, and the hairline
      // was stippled with bright dots, a stubble. Each is widened instead to
      // a pixel and a fifth, and made as much fainter as it was widened, so
      // that it is a continuous faint hair; far off, where it would be a
      // smear many times its width, it fades away into the combed edge.
      // (groom.py's ribbons: v across each, (v0, v0 + 0.2) with v0 near 0
      // or near 0.77)
      if (fuzz) shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    float side = ( uv.y > 0.9 || ( uv.y > 0.1 && uv.y < 0.5 ) ) ? 1.0 : -1.0;
    vec3 across = cross( strand, objectNormal );
    across *= inversesqrt( max( dot( across, across ), 1e-12 ) );
    float sc = length( modelMatrix[ 0 ].xyz );
    float zv = max( 0.01, -( modelViewMatrix * vec4( position, 1.0 ) ).z );
    float px = 2.0 * zv / ( projectionMatrix[ 1 ][ 1 ] * uWigViewH );
    float want = 1.2 * px, w = 0.0003 * sc;
    float thin = w / max( w, want );
    vWigThin = thin * smoothstep( 0.08, 0.2, thin );
    transformed += side * across * 0.5 * max( 0.0, want - w ) * step( 0.08, thin ) / sc;
  }`);
      shader.fragmentShader = 'varying vec3 vStrand;\nvarying float vWigThin;\nvarying float vWigNape;\nuniform float uWigShine;\nuniform float uWigEven;\nuniform float uWigPowder;\nuniform float uWigR;\nuniform float uWigEnv;\nuniform float uWigVar;\nuniform vec3 uWigKey;\nuniform vec4 uWigTune;\nuniform vec4 uWigTune2;\nuniform float uRollFray;\nuniform float uRollJit;\nuniform float uRollSpread;\nuniform float uRollTex;\nuniform float uRollBump;\nuniform vec3 uWigBack;\n' + shader.fragmentShader
        .replace('#include <lights_physical_pars_fragment>', WIG_LIGHT)
        // the groom's shade (deep among the locks, in the partings, down
        // the hollow of a curl) shuts out the room's reflection and the
        // sheen as well as the light: unoccluded, every hollow of a
        // powdered head glowed with a pale pink sheen
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        #ifdef USE_COLOR_ALPHA
        {
          float wigSO = smoothstep( 0.05, 0.75, vColor.r );
          reflectedLight.indirectSpecular *= wigSO;
          #ifdef USE_SHEEN
            sheenSpecularDirect *= wigSO;
            sheenSpecularIndirect *= wigSO;
          #endif
        }
        #endif`)
        .replace('#include <map_fragment>', `#include <map_fragment>
  gLock = sampledDiffuseColor.r;
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.6 ) / max( sampledDiffuseColor.rgb, vec3( 0.05 ) ), uWigEven );
  {
    // single hairs across the lock (v), about two pixels each however
    // near, so that close to, the strands are hairs and not brush strokes
    float lf = log2( 1.0 / max( fwidth( vMapUv.y ) * 2.0, 1e-6 ) );
    for ( int k = 0; k < 2; k ++ ) {
      float F = exp2( floor( lf ) + float( k ) );
      float id = floor( vMapUv.y * F + 0.004 * F * sin( vMapUv.x * 7.0 + vMapUv.y * 2.0 ) );
      vec3 hh = fract( vec3( id * 0.1031, id * 0.1030, id * 0.0973 ) + F * 0.0137 );
      hh += dot( hh, hh.yzx + 33.33 );
      hh = fract( ( hh.xxy + hh.yzz ) * hh.zyx );
      gFine = k == 0 ? hh.x : mix( gFine, hh.x, fract( lf ) );
    }
    // (beyond a few pixels to a lock of a couple of centimetres the single
    // hairs are below a pixel: their light and dark averaged out, not drawn
    // as stripes a lock wide. Measured on the surface, metres to the pixel,
    // so the combed shell and the locks over it fade alike)
    float px = max( length( dFdx( vViewPosition ) ), length( dFdy( vViewPosition ) ) );
    gNear = smoothstep( 1.0, 2.5, log2( 0.01 / max( px, 1e-6 ) ) );
    gFine = mix( 0.5, gFine, gNear );
    // (powder settles between the hairs: a powdered head's single hairs
    // differ less, light on light, than the dark gaps of bare hair)
    diffuseColor.rgb *= mix( 1.0, mix( 0.86 + 0.28 * gFine, 0.93 + 0.14 * gFine, uWigPowder ), gNear );
    // (by distance alone: the strand directions' own change from pixel to
    // pixel is large even close to, where each lock is twisted, and
    // widening by it blunted the single hairs' glints in a close-up)
    gSpread = 0.02 * ( 1.0 - gNear );
  }`)
        .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('dHdxy_fwd()', '( dHdxy_fwd() * mix( 0.35, 1.0, gNear ) * mix( 1.0, uRollBump, gRoll ) )'))
        .replace('#include <color_fragment>', tex === H.lock ? `#include <color_fragment>
  // a fine hair at the hairline is a fifteenth of a millimetre across, its
  // ribbon a third: it covers that share of the samples where the ribbon
  // lies (by alpha to coverage), so that close to it is a faint hair and
  // not a bristle, and far off the hairs together shade the skin as much
  // as they would
  float gEdgeA = ${fuzz ? 'diffuseColor.a * 0.28 * vWigThin' : '-1.0'}, gAW = fwidth( diffuseColor.a );` : `#include <color_fragment>
  float gEdgeA = -1.0;
  // (every derivative taken here, before the branches on the vertex
  // alpha: taken inside them, they are undefined on the pixels along each
  // branch's edge, and the end of the hairline's fade was drawn across the
  // hair as a dotted line)
  float gAW = fwidth( diffuseColor.a ), gFwV = fwidth( vMapUv.y ), gFwA = 0.0;
  #ifdef USE_COLOR_ALPHA
  gFwA = fwidth( vColor.a );
  #endif
  float gHpx = max( max( length( dFdx( vViewPosition ) ), length( dFdy( vViewPosition ) ) ), 1e-6 );
  #ifdef USE_COLOR_ALPHA
  {
    // The hairline. Cut from the texture, the clumps outlast the single
    // hairs between them and the edge tears like paper; instead, over the
    // last few millimetres, single hairs about two pixels wide however
    // near, each rising out of the skin at its own distance from the edge
    // and pointed where it starts (v runs across the comb, u along it).
    float e = clamp( ( vColor.a - 0.18 ) / 0.82, 0.0, 1.0 );
    if ( e < 0.98 ) {
      float lf = log2( 1.0 / max( gFwV * 2.2, 1e-6 ) );
      float cov = 0.0, hpx = gHpx;
      for ( int k = 0; k < 2; k ++ ) {
        float F = exp2( floor( lf ) + float( k ) );
        float hv = vMapUv.y * F + 0.004 * F * sin( vMapUv.x * 9.0 + vMapUv.y * 3.0 );
        float id = floor( hv ), f = fract( hv ) - 0.5;
        vec3 hh = fract( vec3( id * 0.1031, id * 0.1030, id * 0.0973 ) );
        hh += dot( hh, hh.yzx + 33.33 );
        hh = fract( ( hh.xxy + hh.yzz ) * hh.zyx );
        // (fewer at the very edge, nearly all of them a few millimetres in;
        // the line they make wavers only a little: a hairline is smooth
        // seen whole, broken only close to; waves a few centimetres long
        // drew it into an M over the brow)
        float st = clamp( hh.x * 0.85 + 0.04 * sin( vMapUv.y * 5.7 + 1.3 ) + 0.05 * sin( vMapUv.y * 19.0 + 0.7 ), 0.0, 0.95 );
        // (but at the nape, where the hair is drawn up from the skin, each
        // starts at its full width: pointed there, the hairs' roots read as
        // the tips of hair hanging over the neck, a bob cut ragged)
        float wr = mix( 0.22, ${(globalThis.__napeBlunt ?? [0.035, 0.03])[0].toFixed(3)}, vWigNape );
        float w = 0.5 * smoothstep( st, st + wr, e ) * ( 0.55 + 0.45 * hh.y );
        // each hair fine and faint where it leaves the skin, not cut off
        // (each a little to one side of its place, as far as its width
        // leaves room: hairs set in a row at even spacing read as the teeth
        // of a comb)
        f += ( hh.z - 0.5 ) * max( 0.0, 1.0 - 2.0 * w ) * 0.9;
        // (and each as wide as a hair, which near to is a fraction of
        // the two pixels: that fraction of the pixel's samples, so that a
        // close-up shows a faint hair and not the tooth of a comb; thicker
        // a few millimetres in, where the hairs lie together)
        float c = step( abs( f ), w ) * smoothstep( st, st + mix( 0.14, ${(globalThis.__napeBlunt ?? [0.035, 0.03])[1].toFixed(3)}, vWigNape ), e )
          * mix( min( 1.0, 0.00009 * ( 0.6 + 0.8 * hh.y ) / hpx ), 1.0, smoothstep( 0.45, 0.95, e ) );
        cov = k == 0 ? c : mix( cov, c, fract( lf ) );
      }
      // and the first few millimetres sparse and fine, so that the skin
      // shows between them and the edge melts rather than stops
      cov *= 0.45 + 0.55 * smoothstep( 0.0, 0.55, e );
      float body = diffuseColor.a / max( vColor.a, 0.01 );
      // (sharpened as the alpha test sharpens it beyond: left soft, the
      // locks thinned to a haze just short of where the fade ends, and
      // the end of the fade drew a dotted line across the hair)
      body = smoothstep( 0.45, 0.45 + max( gAW / max( vColor.a, 0.01 ), 1e-4 ), body );
      diffuseColor.a = mix( cov, body, smoothstep( 0.7, 0.98, e ) );
      gEdgeA = diffuseColor.a;
      // (the hairs at the hairline lie on the skin, out from under the rest:
      // the depth the vertex colours shade the underlayers with is not
      // theirs. Shaded with it, they drew a grey line of grime round the
      // nape of a powdered head)
      diffuseColor.rgb *= mix( vec3( 1.0 ), 1.0 / max( vColor.rgb, vec3( 0.2 ) ), ${(globalThis.__edgeLift ?? 0.8).toFixed(3)} * ( 1.0 - smoothstep( 0.3, 0.9, e ) ) );
    }
    // The side rolls (their alpha a byte short of whole: groom.py's
    // ROLL_ALPHA). Hair wound round a roll is not a solid: where it turns
    // away from the eye the last of it is single hairs, some reaching
    // further over the edge than others. Drawn to a clean edge, each roll
    // was a pale foam roller or a pastry laid against the head. So, as the
    // surface turns edge-on, the hairs across the roll (v) thin out one by
    // one, each at its own reach, about two pixels wide however near.
    // (and the same all over the face: the combed hair's fade passes
    // through that alpha too, and along that line it was shaded as a roll,
    // a dotted line drawn across the hair a few millimetres in from its edge)
    if ( abs( vColor.a - 253.0 / 255.0 ) < 0.0015 && gFwA < 1e-5 ) {
      // (a roll is a closed tube, its inside never to be seen: through the
      // gaps between the frayed hairs it showed as dark specks)
      if ( ! gl_FrontFacing ) discard;
      gRoll = 1.0;
      gSpread += uRollSpread;
      // (the wound hair's own turns kept: evened out as the combed crown is,
      // a powdered roll was a smooth pale foam tube)
      diffuseColor.rgb *= mix( vec3( 1.0 ), max( sampledDiffuseColor.rgb, vec3( 0.05 ) ) / 0.6, uRollTex * uWigEven );
      float ndv = abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) );
      float g = 1.0 - smoothstep( 0.05, uRollFray, ndv );
      // (the body of the roll solid hair: the combed texture's own pinholes
      // dotted it with dark specks in rows across it)
      float cov = 1.0;
      if ( g > 0.0 ) {
        float lf = log2( 1.0 / max( gFwV * 2.0, 1e-6 ) );
        float fr = 0.0;
        for ( int k = 0; k < 2; k ++ ) {
          float F = exp2( floor( lf ) + float( k ) );
          float hv = vMapUv.y * F + 0.004 * F * sin( vMapUv.x * 9.0 + vMapUv.y * 3.0 );
          float id = floor( hv ), f = fract( hv ) - 0.5;
          vec3 hh = fract( vec3( id * 0.1031, id * 0.1030, id * 0.0973 ) + 0.37 );
          hh += dot( hh, hh.yzx + 33.33 );
          hh = fract( ( hh.xxy + hh.yzz ) * hh.zyx );
          // (most of the hairs reach nearly to the edge, a few stop short
          // and a few stray out to it: an even fringe reads as a comb)
          float reach = 0.3 + 0.7 * pow( hh.x, 0.6 );
          float c = 1.0 - smoothstep( reach - 0.18, reach, g );
          // each a little to one side of its place, and finer toward its end
          f += ( hh.z - 0.5 ) * 0.35;
          c *= step( abs( f ), 0.5 * mix( 1.0, 0.4, g / max( reach, 0.01 ) ) );
          fr = k == 0 ? c : mix( fr, c, fract( lf ) );
        }
        cov = mix( 1.0, fr, smoothstep( 0.0, 0.3, g ) );
      }
      diffuseColor.a = cov;
      gEdgeA = cov;
    }
  }
  #endif`)
        // (the hairline's hairs keep the fraction of the pixel they cover,
        // as alpha to coverage takes it: the alpha test's sharpening made
        // every one of them all or nothing)
        .replace('#include <alphatest_fragment>', tex === H.lock && !fuzz ? '#include <alphatest_fragment>' : `
  if ( gEdgeA >= 0.0 ) {
    diffuseColor.a = gEdgeA;
    if ( diffuseColor.a < 0.02 ) discard;
  } else {
    // (alphatest_fragment, with its derivative taken above)
    #ifdef USE_ALPHATEST
      #ifdef ALPHA_TO_COVERAGE
      diffuseColor.a = smoothstep( alphaTest, alphaTest + gAW, diffuseColor.a );
      if ( diffuseColor.a == 0.0 ) discard;
      #else
      if ( diffuseColor.a < alphaTest ) discard;
      #endif
    #endif
  }`);
    };
    mat.customProgramCacheKey = () => (tex === H.lock ? (fuzz ? 'wig-fuzz' : 'wig') : 'wig-shell');
    return mat;
  });
}

function skinMaterial(color, vertexColors = false) {
  return cached(matCache, 'skin-' + color + (vertexColors ? '-vs' : ''), () => withSkinScatter(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color).lerp(new THREE.Color(0xeee2dc), 0.3), roughness: 0.52, sheen: 0.3, sheenColor: new THREE.Color(0xff9a80), sheenRoughness: 0.6, envMapIntensity: 0.5, vertexColors,
  })));
}

function hairMaterial(color) {
  return cached(matCache, 'hair-' + color, () => {
    const S = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const x = cv.getContext('2d');
    x.fillStyle = '#808080';
    x.fillRect(0, 0, S, S);
    const r = mulberry32(42);
    for (let i = 0; i < 900; i++) {
      const v = 60 + r() * 150;
      x.strokeStyle = `rgb(${v},${v},${v})`;
      x.globalAlpha = 0.35;
      x.lineWidth = 0.6 + r();
      const px = r() * S;
      x.beginPath();
      x.moveTo(px, 0);
      x.bezierCurveTo(px + (r() - 0.5) * 12, S * 0.3, px + (r() - 0.5) * 12, S * 0.6, px + (r() - 0.5) * 10, S);
      x.stroke();
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(4, 1);
    t.colorSpace = THREE.SRGBColorSpace;
    t.repeat.set(7, 1);
    const c = new THREE.Color(color).multiplyScalar(2.2);
    const mat = new THREE.MeshPhysicalMaterial({
      color: c, map: t, bumpMap: t, bumpScale: 1.8, roughness: 0.58, anisotropy: 0.7, anisotropyRotation: Math.PI / 2,
      sheen: 0.25, sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.15), sheenRoughness: 0.5,
      specularIntensity: 0.42, alphaToCoverage: true,
    });
    // where the shell carries an alpha (its hairline), thin it out strand by strand
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        #ifdef USE_COLOR_ALPHA
          // toward the edge the strands thin out in number and in weight
          // alike: fine hairs over the skin, not cut ends
          float strandA = texture2D( map, vMapUv * vec2( 1.7, 1.0 ) ).g;
          float edgeK = smoothstep( 0.18, 0.92, vColor.a );
          diffuseColor.a = clamp( edgeK * 1.25 - 0.22 + ( strandA - 0.5 ) * ( 0.45 + 0.7 * edgeK ), 0.0, 1.0 );
        #endif`).replace('#include <opaque_fragment>', `
        // where the strands gather at the nape their tangents fold to a
        // point and the anisotropic highlight runs away into a spark: a
        // lock of hair never shines brighter than this
        outgoingLight = min( outgoingLight, totalDiffuse + 0.35 );
        #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'hair-edge';
    return mat;
  });
}

// The same, reading the hairline's alpha from the shell's vertex colours.
function hairShellMaterial(color) {
  return cached(matCache, 'hairShell-' + color, () => {
    const base = hairMaterial(color);
    const mat = cloneMat(base);
    mat.vertexColors = true;
    return mat;
  });
}

function pearlMaterial() {
  // nacre: a soft lustre under a thin glaze, and the faint rose and green
  // of its orient where the light runs off it (thin-film iridescence), not
  // the white glow of a bead lit from inside
  return cached(matCache, 'pearl', () => new THREE.MeshPhysicalMaterial({
    // (the body kept bright: dimmed, it reads as a steel ball)
    color: 0xd9d1c6, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.08,
    sheen: 0.25, sheenColor: new THREE.Color(0xf0d4dc), sheenRoughness: 0.4,
    iridescence: 0.6, iridescenceIOR: 1.45, iridescenceThicknessMinimum: 260, iridescenceThicknessMaximum: 420, envMapIntensity: 0.8,
  }));
}

// Secondary motion for what hangs or springs from the head: a pivot whose
// child swings as its own weight and the head's movements push it, stepped
// once a frame from the render of `driver` (a mesh hung from the pivot).
// 'hang': a pendulum of length `len` (an ear drop on its hook) that settles
// plumb whatever the head does; 'spring': a stiff thing at rest in its own
// pose (a plume's quill) whose tip, `len` from the pivot, lags and bobs.
// the game's own clock (main.js sets it each frame, so that a film made a
// frame at a time keeps time); in the studio, the wall clock
export const CHAR_CLOCK = { t: 0 };
const charNow = () => (CHAR_CLOCK.t > 0 ? CHAR_CLOCK.t : performance.now() / 1000);
const SWING_G = new THREE.Vector3(0, -9.8, 0);
function swinging(pivot, driver, { mode = 'hang', len = 0.014, freq = 0, damping = 0.12, gain = 1, tip = null } = {}) {
  const K = mode === 'hang' ? 9.8 / len : (2 * Math.PI * freq) ** 2;
  const C = 2 * damping * Math.sqrt(K);
  const rest = pivot.quaternion.clone(), restInv = rest.clone().invert();
  pivot.userData.swing = mode;
  // a spring is pushed by what its tip feels, so a nod or a sway of the
  // body, not only a step, sets it going
  const tipL = tip ? new THREE.Vector3().fromArray(tip).applyQuaternion(rest).add(pivot.position) : null;
  const st = { t: -1, n: 0, p: new THREE.Vector3(), u: new THREE.Vector3(), h: new THREE.Vector3(0, -1, 0), w: new THREE.Vector3(), d: new THREE.Vector3(), v: new THREE.Vector3() };
  const P = new THREE.Vector3(), U = new THREE.Vector3(), A = new THREE.Vector3(), T = new THREE.Vector3(), F = new THREE.Vector3();
  const Q = new THREE.Quaternion(), R = new THREE.Quaternion(), down = new THREE.Vector3(0, -1, 0), up = new THREE.Vector3(0, 1, 0);
  const step = () => {
    // (once a frame, whichever of its meshes draws first, however many passes)
    const t = charNow();
    if (t === st.t || !pivot.parent) return;
    const dt = st.t < 0 ? 0 : Math.min(0.1, t - st.t);
    st.t = t;
    if (tipL) P.copy(tipL).applyMatrix4(pivot.parent.matrixWorld);
    else pivot.getWorldPosition(P);
    if (dt <= 0) { st.p.copy(P); st.n = 0; return; }
    // the pivot's velocity, and from its change the acceleration that the
    // head's movements give whatever hangs from it
    U.copy(P).sub(st.p).multiplyScalar(1 / dt);
    st.p.copy(P);
    if (st.n++ < 1) { st.u.copy(U); return; }
    A.copy(U).sub(st.u).multiplyScalar(1 / dt);
    st.u.copy(U);
    if (A.lengthSq() > 1600) A.setLength(40);
    const n = Math.ceil(dt * 240), h = dt / n;
    for (let i = 0; i < n; i++) {
      if (mode === 'hang') {
        // the drop falls toward where gravity, less the head's push, points
        T.copy(SWING_G).sub(A).normalize();
        F.copy(T).sub(st.h).multiplyScalar(K).addScaledVector(st.w, -C);
        st.w.addScaledVector(F, h);
        st.h.addScaledVector(st.w, h).normalize();
        st.w.addScaledVector(st.h, -st.w.dot(st.h));
      } else {
        // the tip lags behind the head's push and springs back
        F.copy(st.d).multiplyScalar(-K).addScaledVector(st.v, -C).addScaledVector(A, -gain);
        st.v.addScaledVector(F, h);
        st.d.addScaledVector(st.v, h);
      }
    }
    pivot.parent.getWorldQuaternion(Q).invert();
    if (mode === 'hang') {
      pivot.quaternion.setFromUnitVectors(down, T.copy(st.h).applyQuaternion(Q));
    } else {
      // the tip's lag, in the quill's own frame, as a turn about its base
      T.copy(st.d).applyQuaternion(Q).applyQuaternion(restInv);
      T.y = 0;
      const ang = Math.min(0.5, T.length() / len);
      F.crossVectors(up, T);
      pivot.quaternion.copy(rest);
      if (F.lengthSq() > 1e-14) pivot.quaternion.multiply(R.setFromAxisAngle(F.normalize(), ang));
    }
    pivot.updateMatrixWorld(true);
  };
  for (const d of [].concat(driver)) {
    const own = d.onBeforeRender;
    d.onBeforeRender = function (...args) { step(); own.apply(this, args); };
  }
}

// A plume's barbs stir in the least draught, the more toward its tip; each
// plume (told apart by where it fans out to in the spray) out of step.
const FEATHER_T = { value: 0 };
function featherFlutter(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFeatherT = FEATHER_T;
    sh.vertexShader = 'uniform float uFeatherT;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float ph = position.x * 41.0 - position.z * 23.0;
        float k = uv.y * uv.y;
        transformed.x += ( sin( uFeatherT * 4.1 + uv.y * 5.0 + ph ) * 0.6 + sin( uFeatherT * 9.3 + uv.y * 11.0 + ph * 1.7 ) * 0.4 ) * 0.007 * k;
        transformed.z += sin( uFeatherT * 2.9 + uv.y * 3.0 + ph * 1.3 ) * 0.009 * k;
      }`);
    // (a vane seen edge-on is its barbs end-on, a few fine lines: not the
    // whole texture squeezed into a pale bar)
    if (mat.isMeshStandardMaterial) sh.fragmentShader = sh.fragmentShader.replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
      diffuseColor.a *= smoothstep( 0.04, 0.32, abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ) );`)
      // A white plume is a haze of barbs thinner than a hair: the candles
      // behind it shine through. Lit only on the side it turns to a light,
      // a lady's crest seen against the candlelit wall in conversation (the
      // speaker's key set for her face, the plumes above it in shade) came
      // out a dark brown smoke over the bright wall behind, not the white
      // froth it is. Light falling on the far side of a barb reaches the eye
      // through it, a little less than half as bright.
      .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
        `float dotNLs = dot( geometryNormal, directLight.direction );
        float dotNL = saturate( dotNLs );
        reflectedLight.directDiffuse += saturate( - dotNLs * 0.7 + 0.3 ) * directLight.color * BRDF_Lambert( material.diffuseColor ) * ${(globalThis.__featherThru ?? 0.6).toFixed(3)};`));
  };
  mat.customProgramCacheKey = () => 'flutter-' + mat.type;
  return mat;
}

// Bobbin lace, drawn as coverage (white on black, read as the alpha): a
// hexagonal net ground; flowers, leaves and scrolls worked solid in linen
// stitch and outlined with a raised cord; a sewn heading above, and below
// the scalloped hem with its picots (v = 0 is the hem). Wraps along u.
function laceTexture() {
  return cached(matCache, 'laceTex', () => {
    const S = 512;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const x = cv.getContext('2d');
    x.fillStyle = '#000';
    x.fillRect(0, 0, S, S);
    const wrapX = (fn) => { for (const ox of [-S, 0, S]) { x.save(); x.translate(ox, 0); fn(); x.restore(); } };
    // the net is drawn in the shader (laceMaterial), its threads too fine for
    // a texture: drawn here every six texels, the mip chain beat them into
    // scanlines that ran across the lace like a striped plastic film. Here
    // only where it lies: red, under the motifs (green, blue and red)
    x.fillStyle = '#f00';
    x.fillRect(0, 0, S, S);
    // the motifs: two sprays across the tile
    const r = mulberry32(31);
    const flower = (cx, cy, R) => {
      x.fillStyle = '#fff';
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + 0.2;
        x.beginPath(); x.ellipse(cx + Math.cos(a) * R * 0.62, cy + Math.sin(a) * R * 0.62, R * 0.42, R * 0.24, a, 0, Math.PI * 2); x.fill();
      }
      // open centre ringed with cord
      x.fillStyle = '#f00'; x.beginPath(); x.arc(cx, cy, R * 0.26, 0, Math.PI * 2); x.fill();
      x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.arc(cx, cy, R * 0.26, 0, Math.PI * 2); x.stroke();
      x.lineWidth = 1.5; x.beginPath(); x.arc(cx, cy, R * 0.1, 0, Math.PI * 2); x.stroke();
    };
    const leaf = (cx, cy, L, a) => {
      x.save(); x.translate(cx, cy); x.rotate(a);
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(L / 2, 0, L / 2, L * 0.2, 0, 0, Math.PI * 2); x.fill();
      x.strokeStyle = '#f00'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(L * 0.1, 0); x.lineTo(L * 0.85, 0); x.stroke();
      x.restore();
    };
    const scroll = (pts, w) => {
      x.strokeStyle = '#fff'; x.lineWidth = w; x.lineCap = 'round';
      x.beginPath(); x.moveTo(pts[0], pts[1]); x.bezierCurveTo(pts[2], pts[3], pts[4], pts[5], pts[6], pts[7]); x.stroke();
    };
    wrapX(() => {
      for (const [cx, cy, R] of [[128, 250, 46], [384, 300, 40]]) {
        scroll([cx - 90, cy + 110, cx - 70, cy + 20, cx - 20, cy + 60, cx, cy], 5);
        scroll([cx, cy, cx + 40, cy - 70, cx + 100, cy - 40, cx + 120, cy - 110], 5);
        for (let k = 0; k < 5; k++) leaf(cx - 80 + k * 38 + r() * 8, cy + 70 - k * 34 + r() * 8, 34 + r() * 10, -0.9 + r() * 1.8 + (k % 2 ? 2.4 : 0));
        flower(cx, cy, R);
        flower(cx + 105, cy - 120, R * 0.55);
        flower(cx - 95, cy + 125, R * 0.5);
      }
    });
    // the heading: a solid band, where it is gathered and sewn
    x.fillStyle = '#fff';
    x.fillRect(0, 0, S, 16);
    x.fillStyle = '#000';
    for (let i = 0; i < S; i += 8) x.fillRect(i + 2, 6, 3, 4);
    // the hem: scallops edged in cord, picots standing off each
    const SC = 64, depth = 30;
    x.fillStyle = '#000';
    x.beginPath(); x.moveTo(0, S);
    for (let i = 0; i <= S / SC; i++) x.arc(i * SC, S - depth + 4, SC / 2, Math.PI, 0, true);
    x.lineTo(S, S); x.closePath();
    // cut away everything below the scallop curve
    for (let i = 0; i < S / SC; i++) {
      const cx = i * SC + SC / 2;
      x.beginPath(); x.rect(i * SC, S - depth, SC, depth);
      x.arc(cx, S - depth, SC / 2, 0, Math.PI, false);
      x.fill('evenodd');
    }
    x.strokeStyle = '#fff'; x.lineWidth = 4;
    for (let i = 0; i < S / SC; i++) {
      const cx = i * SC + SC / 2;
      x.beginPath(); x.arc(cx, S - depth, SC / 2 - 2, 0.05, Math.PI - 0.05); x.stroke();
      x.lineWidth = 2;
      for (let k = 1; k < 6; k++) {
        const a = (k / 6) * Math.PI;
        x.beginPath(); x.arc(cx + Math.cos(a) * (SC / 2 + 2), S - depth + Math.sin(a) * (SC / 2 + 2), 2.6, 0, Math.PI * 2); x.stroke();
      }
      x.lineWidth = 4;
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  });
}

// Lace drawn with alpha to coverage, its edges resolved by the multisampling.
// Mip-mapping averages the open net toward nothing in the distance, so the
// coverage is lifted with the mip level: the lace keeps its density instead
// of breaking up into dots.
// A shell cameo on the choker: a lady's head in profile carved in the white
// layer, standing in low relief on the brown sardonyx beneath (thinning to
// translucence at its edges), in a gold bezel.
function cameoTexture() {
  return cached(matCache, 'cameoTex', () => {
    const S = 256;
    const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return [c, c.getContext('2d')]; };
    // a lady's head facing left, a ribbon in her dressed hair, a little of
    // the bust: a smooth closed curve through the outline's points
    const OUT = [[100, 36], [92, 56], [89, 74], [93, 84], [80, 98], [73, 106], [84, 111], [83, 116], [89, 120], [85, 125], [91, 131],
      [87, 141], [98, 150], [111, 160], [113, 186], [98, 208], [90, 236], [178, 236], [173, 206], [168, 178], [176, 160], [196, 146],
      [214, 122], [214, 94], [198, 66], [170, 40], [132, 28]];
    const profile = (x) => {
      x.beginPath();
      const n = OUT.length, mid = (i) => [(OUT[i % n][0] + OUT[(i + 1) % n][0]) / 2, (OUT[i % n][1] + OUT[(i + 1) % n][1]) / 2];
      x.moveTo(...mid(0));
      for (let i = 1; i <= n; i++) x.quadraticCurveTo(OUT[i % n][0], OUT[i % n][1], ...mid(i));
      x.closePath();
    };
    const [cc, c] = mk();
    const g = c.createRadialGradient(118, 110, 10, 128, 128, 150);
    g.addColorStop(0, '#8a4632'); g.addColorStop(1, '#4a2018');
    c.fillStyle = g; c.fillRect(0, 0, S, S);
    // the white layer, thinning toward its edges
    c.filter = 'blur(3px)'; c.fillStyle = 'rgba(236,226,212,0.55)'; profile(c); c.fill();
    c.filter = 'blur(1px)'; c.fillStyle = '#f2ebe0'; c.save(); c.translate(128, 128); c.scale(0.95, 0.96); c.translate(-128, -128); profile(c); c.fill(); c.restore();
    c.filter = 'none';
    // the hair dressed up into a knot, cut in fine lines
    c.strokeStyle = 'rgba(140,110,92,0.5)'; c.lineWidth = 1.3;
    for (let k = 0; k < 8; k++) { c.beginPath(); c.arc(184, 100, 8 + k * 3.4, Math.PI * 0.75, Math.PI * 1.95); c.stroke(); }
    for (let k = 0; k < 5; k++) { c.beginPath(); c.moveTo(108 + k * 12, 40 + k * 2); c.quadraticCurveTo(130 + k * 10, 60, 150 + k * 6, 92 + k * 6); c.stroke(); }
    // the eye, the ear, the ribbon through the hair
    c.lineWidth = 1.6; c.beginPath(); c.moveTo(94, 87); c.quadraticCurveTo(100, 84, 104, 88); c.stroke();
    c.beginPath(); c.arc(140, 112, 6, -1.2, 1.9); c.stroke();
    c.lineWidth = 2.2; c.beginPath(); c.moveTo(118, 34); c.quadraticCurveTo(160, 60, 206, 74); c.stroke();
    const [hc, h] = mk();
    h.fillStyle = '#000'; h.fillRect(0, 0, S, S);
    h.filter = 'blur(6px)'; h.fillStyle = '#a0a0a0'; profile(h); h.fill();
    h.filter = 'blur(2px)'; h.fillStyle = '#ffffff'; h.save(); h.translate(132, 128); h.scale(0.8, 0.84); h.translate(-132, -128); profile(h); h.fill(); h.restore();
    h.filter = 'none';
    const map = new THREE.CanvasTexture(cc); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    const bump = new THREE.CanvasTexture(hc);
    return { map, bump };
  });
}
function cameoBrooch(gold) {
  const grp = new THREE.Group();
  const { map, bump } = cameoTexture();
  const face = new THREE.Mesh(geo('cameoFace', () => {
    const rx = 0.0082, ry = 0.0105, d = 0.0022;
    const g = gridSurface((u, v) => {
      const a = u * Math.PI * 2;
      return new THREE.Vector3(-Math.cos(a) * rx * v, Math.sin(a) * ry * v, d * Math.sqrt(Math.max(0, 1 - v * v)));
    }, 32, 8, { uvFn: (u, v) => [0.5 - 0.5 * v * Math.cos(u * Math.PI * 2), 0.5 + 0.5 * v * Math.sin(u * Math.PI * 2)] });
    return g;
  }), cached(matCache, 'cameo2', () => new THREE.MeshPhysicalMaterial({
    map, bumpMap: bump, bumpScale: 3, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25, sheen: 0.3, sheenColor: new THREE.Color(0xffffff),
  })));
  grp.add(face);
  const bezel = new THREE.Mesh(geo('cameoBezel', () => new THREE.TorusGeometry(1, 0.11, 8, 40).scale(0.0089, 0.0112, 0.012)), gold);
  grp.add(bezel);
  return grp;
}

// (down: the way a ruffle of its own hangs, in the world, swung off the
// plumb by the arm's movements: swingingLace)
const LACE_DOWN = { value: new THREE.Vector3(0, -1, 0) };
// (origin: where the band's centre is, for a ruffle baked into the mesh of
// the forearm that carries it, whose frame the ruffle's is otherwise; the
// ruffle turned about the elbow, a lever the length of the forearm, and
// round a level wrist stood out in a bell a foot across)
const LACE_O = { value: new THREE.Vector3() };
function laceMaterial(hang = false, down = null, origin = null) {
  const make = () => {
    const m = new THREE.MeshPhysicalMaterial({
      // (old linen thread, ivory rather than paper white: in candlelight a
      // near-white lace was the brightest thing on a figure)
      color: 0xe2dacb, alphaMap: laceTexture(), roughness: 0.85,
      sheen: 0.8, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.6, side: THREE.DoubleSide,
      // Blended, not cut out: cut at a threshold, the open work of lace
      // seen from a few paces broke into a speckle of holes over an
      // opaque white blob. Blended, its threads thin into a veil the cloth
      // under it shows through, as lace does. (One colour, so the order its
      // layers are drawn in hardly shows; it writes no depth.)
      transparent: true, depthWrite: false, alphaTest: 0.03,
      vertexColors: hang,
    });
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        // The net ground, a honeycomb of twisted thread a millimetre across:
        // the distance (in cells) from a point to the nearest side of its
        // cell (pointy-topped hexagons a cell wide between their flats)
        float laceHex(vec2 p) {
          const vec2 s = vec2(1.0, 1.7320508);
          vec4 hc = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
          vec4 h = vec4(p - hc.xy * s, p - (hc.zw + 0.5) * s);
          vec2 g = abs(dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw);
          return 0.5 - max(dot(g, s * 0.5), g.x);
        }`).replace('#include <alphamap_fragment>', `#define LACE_LIFT ${hang ? '0.1' : '0.22'}
        {
          // (the threads, averaged away in the far mips, still hold the eye:
          // lace reads denser than its share of thread)
          vec2 tx = dFdx(vAlphaMapUv * 512.0), ty = dFdy(vAlphaMapUv * 512.0);
          float mip = max(0.0, 0.5 * log2(max(dot(tx, tx), dot(ty, ty))));
          vec3 lt = texture2D(alphaMap, vAlphaMapUv).rgb;
          float motif = min(1.0, lt.g * (1.0 + mip * LACE_LIFT));
          // the net, drawn thread by thread and antialiased by the pixel's
          // own footprint; where a cell shrinks to a few pixels its threads
          // give way to their average, an even milky veil (sampled from a
          // texture, the threads beat with the pixels into scanlines)
          vec2 q = vAlphaMapUv * vec2(512.0 / ${(globalThis.__laceCell ?? [7, 8.5])[0].toFixed(2)}, 512.0 / ${(globalThis.__laceCell ?? [7, 8.5])[1].toFixed(2)});
          float fw = max(length(dFdx(q)), length(dFdy(q)));
          const float W = ${(globalThis.__laceThread ?? 0.06).toFixed(3)};
          float net = 1.0 - smoothstep(W - 0.6 * fw, W + 0.6 * fw, laceHex(q));
          float mean = 1.0 - (1.0 - 2.0 * W) * (1.0 - 2.0 * W);
          net = mix(net, mean, smoothstep(0.18, 0.45, fw));
          #ifndef LACE_NET_K
          #define LACE_NET_K 1.0
          #endif
          net *= ${(globalThis.__laceNetA ?? 1).toFixed(3)} * LACE_NET_K * (1.0 + mip * LACE_LIFT) * lt.r;
          diffuseColor.a *= min(0.95, max(motif, net));
        }`);
      // a ruffle's lace is limp: whichever way the arm points, it falls
      // toward the floor, the lace below the arm hanging away from it and
      // the lace above folding over it rather than sinking in
      //
      // In the ruffle's own frame (the band round y = 0, the lace hanging
      // down -y): the lace swings from its band toward where it would hang,
      // the floor's way drawn back toward the arm by the starch in it, the
      // hem the whole way and the lace at the band not at all, so that it
      // curves; turned, not stretched. Lace swung into the forearm lies on
      // the glove. (A ruffle merged into a figure's body has the body's
      // frame: there the arm hangs, gravity is down the lace, and only its
      // length changes.)
      if (hang) { sh.uniforms.uLaceDown = down || LACE_DOWN; sh.uniforms.uLaceO = origin || LACE_O; }
      if (hang) sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        ${(globalThis.__laceFlute ?? 1) ? '#define LACE_FLUTE' : ''}
        uniform vec3 uLaceDown, uLaceO;
        vec3 gLaceP;
        vec3 laceTurn(vec3 v, vec3 k, float c, float s) { return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }`).replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        {
          vec3 p = position - uLaceO;
          float t = clamp(1.0 - uv.y, 0.0, 1.0);
          vec3 dn = normalize(transpose(mat3(modelMatrix)) * uLaceDown);
          // (merged into a figure's body, a metre and more above its feet,
          // the ruffle's own frame is lost: swung, its lace is carried
          // aside and up from where it hangs, the more toward the hem)
          float bodyFrame = step(0.3, p.y);
          vec3 swing = vec3(dn.x, 1.0 + dn.y, dn.z) * 0.09 * pow(t, 1.3) * bodyFrame;
          dn = mix(dn, vec3(0.0, -1.0, 0.0), bodyFrame);
          vec3 h = normalize(vec3(0.0, -0.6, 0.0) + dn);
          vec3 k = vec3(-h.z, 0.0, h.x);
          float kl = length(k);
          k = kl > 1e-4 ? k / kl : vec3(1.0, 0.0, 0.0);
          float th = min(2.0, acos(clamp(-h.y, -1.0, 1.0))) * smoothstep(0.0, 0.7, t);
          float c = cos(th), s = sin(th);
          // Fallen to one side, the lace gathers in under the band toward
          // where it hangs and falls there in a narrow cascade: turned
          // whole, the ruffle stood out from a raised arm as a stiff fan of
          // straight flutes, a dry palm frond.
          float laceRot = 0.0;
          {
            float hl = length(h.xz);
            if (hl > 1e-3) {
              float ah = atan(h.z, h.x), ap = atan(p.z, p.x), rp = length(p.xz);
              float da = atan(sin(ap - ah), cos(ap - ah));
              float g = ${(globalThis.__laceGather ?? 0.4).toFixed(3)} * smoothstep(0.05, 0.9, t) * smoothstep(0.15, 0.8, hl) * (1.0 - bodyFrame);
              laceRot = -da * g;
              ap += laceRot;
              p.xz = rp * vec2(cos(ap), sin(ap));
            }
          }
          float y = p.y + dn.y * 0.012 * t * t;
        #ifdef LACE_FLUTE
          // Each flute falls by itself, hinged at the band and turning in
          // its own plane through the arm: under a raised forearm and at
          // its sides the lace falls back over the cuff toward the elbow,
          // lying in toward the sleeve; above, it falls onto the back of
          // the hand. (Turned whole toward where the lace hangs, the
          // ruffle round a raised wrist stood out from it in a stiff disc.)
          float rp = length(p.xz);
          vec3 rh = rp > 1e-5 ? vec3(p.x, 0.0, p.z) / rp : vec3(1.0, 0.0, 0.0);
          // (the flutes fall by the arm's pose under gravity itself; the
          // swinging lace's pendulum only sways the ruffle, a little: free
          // to turn wherever the pendulum pointed, the ruffle of an arm
          // swung in the walk flew out round the wrist in a plate. The
          // nudge outward keeps the flutes at the sides from flipping
          // between along the hand and back over the cuff)
          vec3 g0 = normalize(transpose(mat3(modelMatrix)) * vec3(0.0, -1.0, 0.0));
          float gr = dot(g0, rh), ga = -g0.y;
          // (limp lace cannot stand up the back of a raised hand: with the
          // hand above the wrist, it all falls back; with the forearm level
          // it still lies on the back of the hand, where half fallen back
          // it stood up off it in a crest)
          float phi = mix(atan(max(gr, 0.0) + 0.1, ga), -0.4, smoothstep(0.0, 0.6, -gr) * smoothstep(${(globalThis.__laceTop ?? [-0.45, -0.1]).map((v) => v.toFixed(3)).join(", ")}, ga));
          // (limp, lace falling back over the cuff turns right at the band
          // it is sewn to; turned along its length, as lace hanging
          // forward curves, it stood round the wrist in a puffed collar)
          phi = min(phi, 2.9);
          // Gravity across the flute's own plane (at the side of a level
          // forearm it is all across it) leans the flute round the arm
          // toward the floor, the more as less of it lies in the plane:
          // turned only in its plane, toward the arm or away, the lace at
          // the sides of a wrist swung forward in the walk stood straight
          // out from it, a collar seen from the front.
          vec3 tg = vec3(-rh.z, 0.0, rh.x);
          vec3 dl = normalize((vec3(0.0, -cos(phi), 0.0) + rh * sin(phi)) * (length(vec2(ga, gr)) + 0.15) + tg * dot(g0, tg) * ${(globalThis.__laceLean ?? 1).toFixed(3)});
          vec3 kd = vec3(-dl.z, 0.0, dl.x);
          float kdl = length(kd);
          vec3 kf = kdl > 1e-4 ? kd / kdl : cross(rh, vec3(0.0, 1.0, 0.0));
          phi = acos(clamp(-dl.y, -1.0, 1.0));
          phi *= smoothstep(0.0, mix(0.7, ${(globalThis.__laceHinge ?? 0.15).toFixed(3)}, smoothstep(0.8, 2.2, phi)), t) * (1.0 - bodyFrame);
          float cf = cos(phi), sf = sin(phi);
          float fold = max(0.0, -cf) * ${(globalThis.__laceFold ?? 0.6).toFixed(3)};
          rp = mix(rp, 0.038 + (rp - 0.038) * (1.0 - fold), step(0.038, rp));
          p = rh * rp + laceTurn(vec3(0.0, y, 0.0), kf, cf, sf);
          // the sway, about the band
          vec3 ks = cross(g0, dn);
          float ksl = length(ks);
          float sw = min(asin(min(ksl, 1.0)) * ${(globalThis.__laceSway ?? [0.6, 0.6])[0].toFixed(3)}, ${(globalThis.__laceSway ?? [0.6, 0.6])[1].toFixed(3)}) * smoothstep(0.0, 0.7, t) * (1.0 - bodyFrame);
          if (ksl > 1e-4) {
            vec3 hb = rh * 0.038;
            p = hb + laceTurn(p - hb, ks / ksl, cos(sw), sin(sw));
          }
          float rm = 0.034 + 0.006 * smoothstep(-0.005, 0.02, p.y), rq = length(p.xz);
          if (rq < rm) p.xz *= rm / max(rq, 1e-4);
        #else
          p = vec3(p.x, 0.0, p.z) + laceTurn(vec3(0.0, y, 0.0), k, c, s);
          float rm = 0.034, rq = length(p.xz);
          if (p.y < 0.0 && rq < rm) p.xz *= rm / max(rq, 1e-4);
        #endif
          // (lit as the soft, half-transparent froth it is: the shading of
          // each flute's two sides shared out with the round of the ruffle,
          // or each flute reads as a crisp fold of paper)
          vec3 rn = normalize(vec3(position.x - uLaceO.x, -0.35 * length(position.xz - uLaceO.xz), position.z - uLaceO.z));
          rn *= sign(dot(objectNormal, rn) + 1e-4);
          objectNormal = normalize(mix(objectNormal, rn, 0.55));
          objectNormal = laceTurn(objectNormal, vec3(0.0, 1.0, 0.0), cos(-laceRot), sin(-laceRot));
        #ifdef LACE_FLUTE
          objectNormal = laceTurn(objectNormal, kf, cf, sf);
          if (ksl > 1e-4) objectNormal = laceTurn(objectNormal, ks / ksl, cos(sw), sin(sw));
        #else
          objectNormal = laceTurn(objectNormal, k, c, s);
        #endif
          gLaceP = p + swing + uLaceO;
        }`).replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed = gLaceP;`);
    };
    m.customProgramCacheKey = () => 'lace-net' + (hang ? '-hang' : '') + [globalThis.__laceCell, globalThis.__laceThread, globalThis.__laceNetA].join('/');
    return m;
  };
  return down ? make() : cached(matCache, 'lace' + (hang ? '-hang' : ''), make);
}

// Lace that swings as the arm it hangs from moves: a ruffle's tiers share a
// hang direction of their own, a pendulum `len` long that the band's
// movements push off the plumb and that swings back, damped by the air in
// the open work. (Plumb whatever the arm did, a lady's engageantes and a
// gentleman's wrist ruffles hung as if starched while the arm swung.)
const LACE_G = new THREE.Vector3(0, -9.8, 0);
// (anchor, point: where the band is, for lace merged into a figure's body,
// whose own meshes are gone by the time it is drawn; the merged mesh that
// carries it is handed to the function returned, to step it as it draws)
function swingingLace(meshes, { len = 0.07, damping = 0.3, gain = 1, anchor = null, point = null, origin = null } = {}) {
  const down = { value: new THREE.Vector3(0, -1, 0) };
  const mat = laceMaterial(true, down, origin && { value: origin.clone() });
  for (const m of meshes) m.material = mat;
  const K = 9.8 / len, C = 2 * damping * Math.sqrt(K);
  const st = { t: -1, n: 0, p: new THREE.Vector3(), u: new THREE.Vector3(), h: new THREE.Vector3(0, -1, 0), w: new THREE.Vector3() };
  const P = new THREE.Vector3(), U = new THREE.Vector3(), A = new THREE.Vector3(), T = new THREE.Vector3(), F = new THREE.Vector3();
  let driver = meshes[0];
  const step = () => {
    // (once a frame, however many passes draw it)
    const t = charNow();
    if (t === st.t || !driver.parent) return;
    // (out of sight a while: start again from rest where it is now)
    if (st.t < 0 || t - st.t > 0.25) st.n = 0;
    const dt = st.n === 0 ? 0 : t - st.t;
    st.t = t;
    if (anchor) P.copy(point).applyMatrix4(anchor.matrixWorld);
    else driver.getWorldPosition(P);
    if (dt <= 0) { st.p.copy(P); st.n = 1; return; }
    U.copy(P).sub(st.p).multiplyScalar(1 / dt);
    st.p.copy(P);
    if (st.n++ < 2) { st.u.copy(U); return; }
    A.copy(U).sub(st.u).multiplyScalar(1 / dt);
    st.u.copy(U);
    if (A.lengthSq() > 400) A.setLength(20);
    const n = Math.ceil(dt * 240), h = dt / n;
    T.copy(LACE_G).addScaledVector(A, -gain).normalize();
    for (let i = 0; i < n; i++) {
      F.copy(T).sub(st.h).multiplyScalar(K).addScaledVector(st.w, -C);
      st.w.addScaledVector(F, h);
      st.h.addScaledVector(st.w, h).normalize();
      st.w.addScaledVector(st.h, -st.w.dot(st.h));
    }
    // (never swung up past the horizontal)
    if (st.h.y > -0.2) { st.h.y = -0.2; st.h.normalize(); }
    down.value.copy(st.h);
  };
  const attach = (d) => {
    driver = d;
    const own = d.onBeforeRender;
    d.onBeforeRender = function (...args) { step(); own.apply(this, args); };
  };
  if (!anchor) attach(driver);
  return { mat, attach };
}

// A lace ruffle gathered onto a band and falling open: radius r0 at the
// band (y = 0) to r1 at the hem, h below; gathered into `folds` flutes that
// deepen toward the hem, the hem itself rising and dipping with them and
// hanging lower on one side (`droop`, toward -z). The lace's hem (v = 0)
// along the bottom, `rep` repeats of it round.
//
// `irr` gathers it unevenly, as a hand gathers lace: flutes crowded in one
// place and spread in another, some deep and some shallow, and the hem
// rising and dipping by `hemv` of its length; `flare` turns the hem out
// where the starch has gone out of it; `hollow` is how dark the deep of
// a flute is.
//
// `twist` lets the flutes wander as they fall, so that they run aslant and
// lean on one another instead of hanging as straight organ pipes; `curl`
// rolls the hem outward in a soft lip, as fine lace turns at its edge;
// `gather` keeps that share of the flutes' depth right up to the band, where
// the lace is drawn in tight (without it the head of a ruffle is a smooth,
// glassy ring); `wave` is how far the hem rises and dips with each flute.
function ruffleGeometry(key, { r0, r1, h, folds = 16, amp = 0.12, rep = 4, droop = 0, seed = 0, irr = 0, hemv = 0, flare = 0, hollow = 0.4, twist = 0, curl = 0, gather = 0, wave = 0.005, lobe = 0 }) {
  return geo('ruffle-' + key, () => {
    const NA = folds * (irr ? 10 : 6), NT = irr ? (twist ? 18 : 12) : 8;
    const pos = [], uv = [], idx = [], col = [];
    for (let j = 0; j <= NT; j++) {
      const t = j / NT;
      for (let i = 0; i <= NA; i++) {
        const a = (i / NA) * Math.PI * 2;
        // (whole harmonics of the round, so the gathering closes on itself)
        const ph = a * folds + seed + irr * (1.1 * Math.sin(a * 2 + seed * 2.1) + 0.6 * Math.sin(a * 5 + seed * 3.7))
          + twist * t * (1.3 * Math.sin(a * 3 + seed * 1.7) + 0.7 * Math.sin(a * 7 + seed * 0.9));
        const depth = 1 + irr * (0.4 * Math.sin(a * 3 + seed * 1.3) + 0.25 * Math.sin(a * 7 + seed * 0.7));
        // (round crests: a strong second harmonic drew each flute to a point,
        // the hem a crown of spikes)
        // (lobe: cloth gathered onto a band falls in broad rounded crests
        // between narrow pinched hollows, a hem of soft lobes; an even
        // sine, seen from above, zigzagged the hem into paper points)
        const fs = Math.sin(ph) + 0.16 * Math.sin(ph * 2 + seed * 1.7);
        const fl = 2 * Math.pow(Math.abs(Math.cos((ph - Math.PI / 2) / 2)), 0.6) - 1.44;
        const f = (fs + (fl - fs) * lobe) * depth;
        const lip = curl * smooth(0.72, 1, t);
        const r = (r0 + (r1 - r0) * Math.pow(t, 0.75)) * (1 + amp * (gather + (1 - gather) * Math.pow(t, 0.8)) * f + flare * t * t * t + lip * (0.5 + 0.5 * f));
        const back = Math.max(0, -Math.sin(a));
        const len = 1 + hemv * (0.6 * Math.sin(a * 2 + seed * 2.9) + 0.4 * Math.sin(a * 5 + seed * 1.1));
        const y = -t * h * len * (1 + droop * back) - wave * t * Math.cos(ph) * depth - 0.003 * t * Math.sin(a * 3 + seed * 2.3)
          + lip * lip * h * 0.25;
        pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
        uv.push((i / NA) * rep, 1 - t);
        // in shadow in the hollow of each flute, and up under the cuff
        // where it is gathered onto its band
        const k = (1 - hollow + hollow * Math.pow(0.5 + 0.5 * Math.max(-1, Math.min(1, f)), 0.7)) * (0.5 + 0.5 * smooth(0, 0.45, t));
        col.push(k, k, k);
      }
    }
    for (let j = 0; j < NT; j++) {
      for (let i = 0; i < NA; i++) {
        const a = j * (NA + 1) + i, b = a + NA + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}

// the floor's shade about a hem: k is how far out the hem is, as a share of
// the disc's radius
function hemShadowMaterial(k) {
  return cached(matCache, 'hemShadow-' + k.toFixed(3), () => {
    const S = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    const fade = [[0, 0.72], [0.08, 0.56], [0.2, 0.38], [0.38, 0.21], [0.6, 0.09], [0.82, 0.025], [1, 0]];
    g.addColorStop(0, 'rgba(0,0,0,0.72)');
    for (const [u, a] of fade) g.addColorStop(k + (1 - k) * u, `rgba(0,0,0,${a})`);
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  });
}

// an engageante's tiers: gathered full and unevenly onto the band, the
// flutes running aslant as the lace falls and opening toward a hem that
// turns out a little and hangs lower behind (tier k of three, the lowest
// the fullest). Gathered evenly, the three read as a pleated lampshade.
// (The hollows only a little shaded: lace is thin, and each flute dark in
// its deep and light on its crest read as knife pleats in paper. Seen from
// behind and above, deep even flutes, strongly wandering, and a hem that
// rose and fell round the tier zigzagged every hem into paper points: the
// flutes shallow at the hem, round-crested between pinched hollows, so the
// tiers end in soft lobes, the scalloped edge running round them.)
const ENGAGE = (k) => ({ folds: 10 + k * 3, amp: 0.12, rep: 5 + k, droop: 0.8, irr: 0.35, hemv: 0.07, flare: 0.12, hollow: 0.3, twist: 0.3, curl: 0.05, gather: 0.55, wave: 0.0004, lobe: 1 });

// A lady's forearm in a long kid glove, elbow (y = 0) to wrist (y = -L): the
// swell of the muscles below the elbow, the taper to a narrow wrist a little
// wider than deep, and the leather bunched into soft, broken rings over the
// lower forearm and wrist where the glove is pushed down.
function gloveArmGeometry(L = 0.24) {
  return geo('gloveArm-' + L, () => {
    const NA = 32, NT = 110;
    const r = mulberry32(5);
    // kid crinkles where the glove is pushed down the arm: soft, broken,
    // slanting rings, crowded toward the wrist
    const wr = [];
    for (let k = 0; k < 26; k++) {
      const f = k / 25;
      // (a millimetre or three proud, a few millimetres across: at half that
      // the forearm read at speaking distance as a smooth black cylinder)
      wr.push({ t: 0.36 + 0.62 * Math.pow(f, 0.8) + (r() - 0.5) * 0.04, a0: r() * Math.PI * 2, span: 1.1 + r() * 1.9,
        amp: 0.0011 + r() * 0.0017, w: 0.0065 + r() * 0.0075, tilt: (r() - 0.5) * 0.06 });
    }
    return gridSurface((u, v) => {
      const a = u * Math.PI * 2, t = v;
      // the profile: full just below the elbow where the muscles lie,
      // tapering from there in a long curve to a slim wrist (held full down
      // half its length, the gloved forearm read thicker than the sleeved
      // arm above it: a hose, not a lady's arm)
      let rad = 0.0182 + 0.013 * Math.exp(-(((t - 0.12) / 0.36) ** 2));
      let bunch = 0;
      for (const w of wr) {
        const da = Math.atan2(Math.sin(a - w.a0), Math.cos(a - w.a0));
        const dt = t - w.t - w.tilt * Math.sin(a - w.a0);
        // a soft roll of leather with the crease tucked in under it
        const along = Math.exp(-((dt / w.w) ** 2)) - 0.45 * Math.exp(-(((dt + 1.15 * w.w) / (0.45 * w.w)) ** 2));
        const arc = smooth(w.span / 2, w.span / 2 - 0.7, Math.abs(da));
        bunch += w.amp * along * arc;
      }
      rad += bunch;
      // (at the wrist the hand's own size there, so that the glove runs on
      // into the hand without a step)
      // broader across than deep from the elbow down, flatter still at the
      // wrist
      const sq = 1.1 + 0.12 * smooth(0.3, 1, t);
      return new THREE.Vector3(Math.cos(a) * rad * sq, -t * L, Math.sin(a) * rad / sq);
    }, NA, NT, { uvScale: [2, 2] });
  });
}

// A coat's sleeve down the forearm under a robe's loose one, in the
// forearm's frame (the elbow at the origin, the wrist 0.27 down -y): fitted,
// creased where the arm bends and pushed into soft rings above the wrist,
// ending inside the shirt's ruffles.
function underSleeveGeometry() {
  return geo('underSleeve', () => {
    const r = mulberry32(17);
    const wr = [];
    for (let k = 0; k < 16; k++) {
      const f = k / 15;
      wr.push({ t: 0.08 + 0.86 * Math.pow(f, 0.75) + (r() - 0.5) * 0.05, a0: r() * Math.PI * 2, span: 1.4 + r() * 2.2,
        amp: 0.0016 + r() * 0.0022, w: 0.012 + r() * 0.012, tilt: (r() - 0.5) * 0.1 });
    }
    return gridSurface((u, v) => {
      const a = u * Math.PI * 2, t = v;
      let rad = 0.037 - 0.008 * smooth(0.15, 1, t) + 0.0012 * Math.sin(a * 3 + t * 5);
      for (const w of wr) {
        const da = Math.atan2(Math.sin(a - w.a0), Math.cos(a - w.a0));
        const dt = t - w.t - w.tilt * Math.sin(a - w.a0);
        rad += w.amp * Math.exp(-((dt / w.w) ** 2)) * smooth(w.span / 2, w.span / 2 - 0.8, Math.abs(da));
      }
      // (closed at the wrist, rounded in under the ruffles where the hand
      // comes out: open, the tube's far side, unlit from within, was a hole
      // seen down the forearm through the lace)
      const cap = Math.max(0, (t - 0.94) / 0.06);
      const sq = 1.06 + 0.08 * t;
      rad *= Math.sqrt(Math.max(0, 1 - cap * cap));
      return new THREE.Vector3(Math.cos(a) * rad * sq, 0.03 - Math.min(t, 0.94) * 0.27 - 0.012 * Math.sin(cap * Math.PI / 2), Math.sin(a) * rad / sq);
    }, 28, 56, { uvScale: [2, 3] });
  });
}

// kid gloves: fine-grained leather, a soft sheen across the knuckles
function gloveMaterial(white) {
  return cached(matCache, 'glove-' + white, () => new THREE.MeshPhysicalMaterial({
    // (kid: a soft satin lustre, not a polish; the grain's roughness map
    // averages a half, so these come to about 0.55 and 0.68)
    // (white kid is ivory, not paper: at a paper white, under a candle held
    // close or the dialogue's key, a raised hand burned out to a white
    // mitten with no fingers in it)
    // (black kid, dressed glossier than the white, keeps a gleam along the
    // knuckles and down the forearm in candlelight: at the white's dull
    // finish a black hand was a dark mitten with nothing to model it; but
    // a satin gleam, not a wet one: glossier still, the long gloves read
    // as latex)
    color: white ? 0xd8d1c3 : 0x141116, roughness: white ? 1.35 : 0.98, sheen: white ? 0.45 : 0.7, sheenColor: new THREE.Color(white ? 0xf1ebdf : 0x56505a),
    sheenRoughness: 0.6, normalMap: texView('leather_red_02', 'nor', 9), normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: texView('leather_red_02', 'rough', 9), envMapIntensity: white ? 0.3 : 0.45, specularIntensity: white ? 0.6 : 0.75,
  }));
}

// The same kid on the sculpted hands, with what the hands' own UV layout
// carries (tools/humans/glove_detail.py): the three points stitched down the
// back of each hand in silk, a little brighter and smoother than the kid,
// the leather creased across every knuckle and crinkled at the wrist. Its
// tangent frame is found as the normal map's is, from how the UVs change
// across the pixel, so the mirrored left hand needs nothing of its own.
function gloveHandMaterial(glove) {
  if (!A.gloveDetail || !A.hands) return glove;
  return cached(matCache, 'gloveHand-' + glove.uuid, () => {
    const g = glove.clone();
    g.onBeforeCompile = (sh) => {
      sh.uniforms.gloveDetail = { value: A.gloveDetail };
      sh.uniforms.handOccK = { value: globalThis.__handOccK ?? 1.5 };
      // (the occlusion baked for each of the hand's poses, tools/humans/
      // hand_ao.py, blended as the morphs blend the poses' shapes)
      sh.vertexShader = 'varying vec2 vGloveUv;\nattribute vec4 handOcc;\nvarying float vHandOcc;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        vGloveUv = uv;
        #if defined( USE_MORPHTARGETS ) && ! defined( USE_INSTANCING_MORPH ) && MORPHTARGETS_COUNT >= 3
          float hm0 = morphTargetInfluences[ 0 ], hm1 = morphTargetInfluences[ 1 ], hm2 = morphTargetInfluences[ 2 ];
          vHandOcc = handOcc.x * max( 0.0, 1.0 - hm0 - hm1 - hm2 ) + handOcc.y * hm0 + handOcc.z * hm1 + handOcc.w * hm2;
        #else
          vHandOcc = handOcc.x;
        #endif`);
      sh.fragmentShader = 'varying vec2 vGloveUv;\nvarying float vHandOcc;\nuniform float handOccK;\nuniform sampler2D gloveDetail;\n' + sh.fragmentShader
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        {
          // Between the fingers, in the crook of the thumb and under a
          // curled hand, the kid is shut in by the hand itself. A shadow
          // map is far too coarse to cast one finger on the next, so
          // without this the hand was lit evenly all over, a row of smooth
          // bright tubes: a shop dummy's. The room's light is shut out in
          // proportion; the candles' and the key's, which come from one
          // side, rather less.
          float hOcc = clamp( vHandOcc * handOccK, 0.0, 1.0 );
          float hAo = 1.0 - hOcc;
          reflectedLight.indirectDiffuse *= hAo;
          reflectedLight.indirectSpecular *= hAo * hAo;
          reflectedLight.directDiffuse *= 1.0 - 0.8 * hOcc;
          reflectedLight.directSpecular *= hAo * hAo;
          #ifdef USE_SHEEN
            sheenSpecularDirect *= hAo;
            sheenSpecularIndirect *= hAo;
          #endif
        }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          vec3 gDet = texture2D( gloveDetail, vGloveUv ).rgb;
          float gPts = max( 0.0, gDet.b * 2.0 - 1.0 ), gCav = max( 0.0, 1.0 - gDet.b * 2.0 );
          // the points' silk: smoother than the kid, catching the light
          roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.55, gPts );
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.8 + 0.035, gPts );
          diffuseColor.rgb *= 1.0 - 0.5 * gCav;`)
        .replace('#include <clearcoat_normal_fragment_begin>', `{
          vec3 gq0 = dFdx( -vViewPosition ), gq1 = dFdy( -vViewPosition );
          vec2 gs0 = dFdx( vGloveUv ), gs1 = dFdy( vGloveUv );
          vec3 gq1p = cross( gq1, normal ), gq0p = cross( normal, gq0 );
          vec3 gT = gq1p * gs0.x + gq0p * gs1.x, gB = gq1p * gs0.y + gq0p * gs1.y;
          float gdet = max( dot( gT, gT ), dot( gB, gB ) );
          float gsc = gdet == 0.0 ? 0.0 : faceDirection * inversesqrt( gdet );
          vec3 gN = vec3( gDet.rg * 2.0 - 1.0, 1.0 );
          normal = normalize( mat3( gT * gsc, gB * gsc, normal ) * gN );
        }
        #include <clearcoat_normal_fragment_begin>`);
    };
    g.customProgramCacheKey = () => 'gloveHand';
    return g;
  });
}

// Skirts, cloaks and coat tails that move: a vertex stage spliced into the
// fabric's physical material. Below the hip, weighted toward the hem, the
// cloth trails behind the figure's motion (lag.xy), flares outward in a turn
// (lag.z), carries a slow wave around the hem (ripple), is pushed forward by
// the knee on its side (legs.xy, gain legs.z), swings and twists with its own
// momentum (dyn, from cloth.js), folds and swings through each stride as a
// simulation of it did (vat, vatInfo: cloth.js), and is kept out of a dance
// partner standing in front (lag.w: the furthest the hem may reach).
const NO_ARMS = { value: new THREE.Vector3(0, 0, 0) };
const NO_THIGHS = { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) };
const NO_MIX = { value: 0 };
const NO_VAT = { get value() { return noCloth(); } };
let blankVat;
function noCloth() {
  if (!blankVat) {
    blankVat = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
    blankVat.needsUpdate = true;
  }
  return blankVat;
}

// A cape (band = [top, hem, share]) swings from its shoulders instead: from
// `top` down to `hem`, carried by `share` of the skirt's momentum, without
// the knees or the baked stride.
function swayMaterial(base, u, band = null) {
  const m = base.clone();
  const hook = base.onBeforeCompile, key = base.customProgramCacheKey();
  const uBand = { value: band ? new THREE.Vector3(...band) : new THREE.Vector3(0, 0, -1) };
  m.onBeforeCompile = (sh, r) => {
    hook.call(base, sh, r);
    Object.assign(sh.uniforms, { uLag: u.lag, uLegs: u.legs, uRipple: u.ripple, uHip: u.hip, uDyn: u.dyn, uVat: u.vat, uVatInfo: u.vatInfo, uVatRun: u.vatRun || NO_VAT, uVatMix: u.vatMix || NO_MIX, uBand, uArms: u.arms || NO_ARMS, uThigh: u.thighs || NO_THIGHS });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec4 uLag;
        uniform vec4 uLegs;
        uniform vec4 uRipple;
        uniform vec4 uDyn;
        uniform float uHip;
        uniform vec3 uBand; // a cape's top, hem and share of the motion; z < 0 for a skirt
        // the arms' swing (radians, + back), the +x arm's and the other's, and
        // z the depth of the folds they pull in a coat's body (0: none)
        uniform vec3 uArms;
        // the thighs, as tapered capsules in the body's frame, the hip end
        // then the knee end of each (xyz, w its radius; w = 0: none), set
        // by the gait (fitThighs): as posed, then as they stand at rest
        uniform vec4 uThigh[8];
        // how far a thigh presses into the cloth at p, and which way
        float thighPress(vec3 p, vec4 A, vec4 B, out vec3 dir) {
          vec3 ab = B.xyz - A.xyz;
          float t = clamp(dot(p - A.xyz, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
          vec3 dv = p - (A.xyz + ab * t);
          float dl = max(length(dv), 1e-4);
          dir = dv / dl;
          float x = mix(A.w, B.w, t) - dl;
          const float K = 0.02;
          return x >= K ? x : x > -K ? (x + K) * (x + K) / (4.0 * K) : 0.0;
        }
        vec3 foldN;
        float foldH;
        // As an arm goes back, the cloth of the back crowds into its armhole
        // in soft upright folds; as it comes forward, the back is drawn taut
        // from under it toward the waist in long diagonal pulls, and the
        // front crowds at the armpit instead. (In the body's own frame,
        // before it is skinned.)
        float fsq(float x) { return x * x; }
        float armFolds(vec3 p) {
          float h = 0.0;
          for (int i = 0; i < 2; i++) {
            float a = i == 0 ? uArms.x : uArms.y;
            float xs = i == 0 ? p.x : -p.x;
            float back = 1.0 - smoothstep(-0.07, 0.0, p.z), front = smoothstep(0.0, 0.07, p.z);
            float crowd = max(a, 0.0), pull = max(-a, 0.0);
            float near = exp(-fsq((xs - 0.145) / 0.045) - fsq((p.y - 1.27) / 0.075));
            h += crowd * back * near * sin((xs - 0.145) / 0.022 * 6.2832 + p.y * 4.0);
            vec2 d = normalize(vec2(-0.55, -1.0));
            vec2 q = vec2(xs - 0.155, p.y - 1.27);
            float along = dot(q, d), across = q.x * d.y - q.y * d.x;
            float env = smoothstep(-0.02, 0.04, along) * (1.0 - smoothstep(0.1, 0.24, along)) * exp(-fsq(across / 0.055));
            h += 0.8 * pull * back * env * sin(across / 0.028 * 6.2832);
            float nearF = exp(-fsq((xs - 0.14) / 0.04) - fsq((p.y - 1.25) / 0.06));
            h += 0.7 * pull * front * nearF * sin((p.y - 1.25) / 0.019 * 6.2832 + xs * 25.0);
          }
          return h * uArms.z;
        }
        // the stride the cloth simulation baked (cloth.js): a texture of
        // angle round the skirt across, and height down it by frame of the
        // stride; uVatInfo is the phase (0-1), its weight, rows and frames.
        // A coat has a run's stride too, laid out the same, which takes
        // over (uVatMix) as the walk becomes a run
        uniform sampler2D uVat;
        uniform sampler2D uVatRun;
        uniform float uVatMix;
        uniform vec4 uVatInfo;
        vec3 clothD;
        vec3 vatAt(float u, float jf) {
          float NV = uVatInfo.z, F = uVatInfo.w;
          jf = clamp(jf, 0.0, NV - 1.0);
          float fp = fract(uVatInfo.x) * F;
          float k0 = floor(fp), k1 = mod(k0 + 1.0, F);
          vec2 c0 = vec2(u, (k0 * NV + jf + 0.5) / (NV * F)), c1 = vec2(u, (k1 * NV + jf + 0.5) / (NV * F));
          vec3 d = mix(texture2D(uVat, c0).xyz, texture2D(uVat, c1).xyz, fp - k0);
          if (uVatMix > 0.0) d = mix(d, mix(texture2D(uVatRun, c0).xyz, texture2D(uVatRun, c1).xyz, fp - k0), uVatMix);
          return d * uVatInfo.y;
        }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        foldH = 0.0;
        foldN = objectNormal;
        if (uArms.z > 0.0 && position.y > 1.05 && position.y < 1.45 && abs(position.x) > 0.05) {
          // the folds' relief, and the normal tipped by its slope
          foldH = armFolds(position);
          const float E = 0.0015;
          vec3 g = vec3(armFolds(position + vec3(E, 0.0, 0.0)) - armFolds(position - vec3(E, 0.0, 0.0)),
                        armFolds(position + vec3(0.0, E, 0.0)) - armFolds(position - vec3(0.0, E, 0.0)),
                        armFolds(position + vec3(0.0, 0.0, E)) - armFolds(position - vec3(0.0, 0.0, E))) / (2.0 * E);
          objectNormal = normalize(objectNormal - (g - dot(g, objectNormal) * objectNormal));
        }
        clothD = vec3(0.0);
        if (uBand.z < 0.0 && uVatInfo.y > 0.0 && position.y < uHip) {
          // where the cloth has been carried this frame of the stride, and
          // the slope of that across the surface, round and down, which
          // turns the normal into the folds
          float NA = float(textureSize(uVat, 0).x);
          float u = atan(position.x, position.z) / (2.0 * PI) + 0.5 + 0.5 / NA;
          float rows = uVatInfo.z - 1.0;
          float dy = uHip / rows;
          float jf = (1.0 - position.y / uHip) * rows;
          clothD = vatAt(u, jf);
          float r = max(length(position.xz), 0.05);
          // (central differences a whole texel either side: the bake is
          // filtered linearly, so a one-sided slope is constant over each
          // texel and jumps at its edges, which faceted the folds into a
          // twisted rope of light; the slope taken across two texels is
          // continuous, and the light runs smoothly down each fold)
          vec3 dA = (vatAt(u + 1.0 / NA, jf) - vatAt(u - 1.0 / NA, jf)) / (r * 4.0 * PI / NA);
          float j0 = max(jf - 1.0, 0.0), j1 = min(jf + 1.0, rows);
          vec3 dV = (vatAt(u, j0) - vatAt(u, j1)) / (dy * max(j1 - j0, 1e-3));
          // carried along with the surface: two tangents of the cloth as it
          // lies (in a deep fold its wall faces sideways, not out from the
          // body), each moved by how the stride changes along it
          vec3 eT = normalize(vec3(position.z, 0.0, -position.x) + 1e-5);
          vec3 n0 = objectNormal;
          vec3 t1 = eT - dot(eT, n0) * n0;
          if (dot(t1, t1) < 1e-4) t1 = cross(vec3(0.0, 1.0, 0.0), n0);
          t1 = normalize(t1);
          vec3 t2 = cross(n0, t1);
          vec3 d1 = dot(t1, eT) * dA + t1.y * dV;
          vec3 d2 = dot(t2, eT) * dA + t2.y * dV;
          objectNormal = normalize(cross(t1 + d1, t2 + d2));
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed += clothD + foldN * foldH;
        {
          bool skirt = uBand.z < 0.0;
          // (the thighs press on the skirt from just under the waist)
          float w0 = skirt ? 1.0 - smoothstep(uHip - 0.01, uHip + 0.05, position.y) : 0.0;
          float w = skirt ? smoothstep(uHip, 0.0, transformed.y) : smoothstep(uBand.x, uBand.y, transformed.y);
          w *= skirt ? w : w * uBand.z;
          // the momentum of the cloth (cloth.js): the hem twisted about the
          // body, then carried off to one side and spread
          float tw = uDyn.z * w;
          float tc = cos(tw), ts = sin(tw);
          transformed.xz = vec2(transformed.x * tc + transformed.z * ts, -transformed.x * ts + transformed.z * tc);
          vec2 rxz = transformed.xz;
          float ang = atan(rxz.x, rxz.y);
          vec2 radial = rxz / max(length(rxz), 1e-4);
          vec2 off = (uLag.xy + uDyn.xy) * w + rxz * (uLag.z + uDyn.w) * w;
          off += radial * w * uRipple.x * sin(ang * 3.0 + uRipple.y + transformed.y * 3.0);
          off += radial * w * uRipple.z * sin(ang * 5.0 - uRipple.y * 1.7 + 1.3);
          // each knee, coming through, pushes out the cloth in front of it and
          // lifts the hem a little; trailing, it draws the cloth behind it back
          float lift = 0.0;
          for (int L = 0; L < 2; L++) {
            float d = L == 0 ? uLegs.x : uLegs.y;
            float c = cos(ang - (L == 0 ? -0.42 : 0.42));
            float k = d > 0.0 ? max(c, 0.0) : max(-c, 0.0);
            k *= k;
            k *= skirt ? 1.0 : 0.0;
            off.y += d * uLegs.z * w * k;
            lift += max(d, 0.0) * uLegs.z * w * k * 0.35;
          }
          transformed.xz += off;
          transformed.y += lift;
          // a cape over a walking figure is not carried level: each step
          // jolts it, so its hem bobs twice to the stride and flares a
          // little, and it swings from side to side behind the shoulders
          if (!skirt && uVatInfo.y > 0.0) {
            float wb = smoothstep(uBand.x, uBand.y, position.y);
            float ph = fract(uVatInfo.x) * 6.2832, a = min(uVatInfo.y, 1.5);
            transformed.x += wb * a * 0.016 * sin(ph - 0.6);
            transformed.y += wb * wb * a * 0.011 * cos(2.0 * ph);
            transformed.xz += radial * wb * a * 0.007 * (0.5 + 0.5 * cos(2.0 * ph - 1.2));
          }
          // the thighs bear the skirt out where they press against it: a leg
          // drawn back carries the cloth behind it out over the seat and the
          // back of the thigh, rather than through it (without, the dark
          // breeches broke through the coat's skirt at every stride), the
          // contact eased in over a couple of centimetres so the cloth
          // rounds over it instead of creasing at its edge
          // (only by as much more than the leg standing straight presses
          // into the coat as it was cut, so the coat at rest is as made)
          if (skirt && uThigh[0].w > 0.0) {
            for (int L = 0; L < 2; L++) {
              vec3 dir, dir0;
              float now = thighPress(transformed, uThigh[2 * L], uThigh[2 * L + 1], dir);
              float rest = thighPress(position, uThigh[4 + 2 * L], uThigh[5 + 2 * L], dir0);
              transformed += dir * max(0.0, now - rest) * w0;
            }
          }
          if (uLag.w > 0.0 && transformed.z > uLag.w) {
            float k = smoothstep(0.0, 0.25, w);
            transformed.z = mix(transformed.z, uLag.w + (transformed.z - uLag.w) * 0.25, k);
          }
        }`);
  };
  m.customProgramCacheKey = () => key + '|sway-' + base.type;
  return m;
}

// A figure that steps in front of the lens dissolves rather than vanishing
// in a single frame. In a multisampled target it fades through its pixels'
// samples (alpha to coverage, in quarters, every pixel alike): an even
// veil, the figure in front of itself still, with no pattern of holes.
// (Spread over 2x2 blocks to step in sixteenths, one pixel in four held a
// quarter more of the figure than the rest, and the sharpening in the
// grade drew that out into a fine grid of dots.) Anywhere else (the
// floor's mirror, the balanced setting) it falls back to discarding an
// ordered 4x4 dither of whole pixels. Each character gets its own copies
// of its materials, sharing the uniforms; the copies compile to the same
// programs as their originals plus the fade, so a second dissolving guest
// costs nothing new.
const DITHER = /* glsl */ `
  uniform float uDissolve, uDissolveMS;
  float ditherBayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
  void main() {
    if ( uDissolveMS < 0.5 && ditherBayer2(0.5 * gl_FragCoord.xy) * 0.25 + ditherBayer2(gl_FragCoord.xy) >= uDissolve) discard;
    float gDissolveQ = uDissolveMS < 0.5 ? 1.0 : clamp( floor( uDissolve * 4.0 + 0.5 ), 0.0, 4.0 ) * 0.25;
    if ( gDissolveQ <= 0.0 ) discard;`;

function ditherClone(orig, u) {
  // (shared, not copied: clone() deep-copies userData through JSON, and a
  // wig keeps its shader's uniforms there, textures and all, each one
  // drawn out to a data URL in the frame the figure began to dissolve)
  const ud = orig.userData;
  orig.userData = {};
  const m = orig.clone();
  orig.userData = m.userData = ud;
  m.alphaToCoverage = true;
  const hook = orig.onBeforeCompile, key = orig.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    hook.call(orig, sh, r);
    sh.uniforms.uDissolve = u;
    sh.uniforms.uDissolveMS = u.ms;
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', DITHER).replace(/\}\s*$/, '  gl_FragColor.a *= gDissolveQ;\n}\n');
  };
  m.customProgramCacheKey = () => key + '|dither';
  return m;
}

// (which way a dissolving figure fades is set as each of its meshes is
// drawn, from the target it is drawn into)
function dissolveTarget(renderer) {
  const t = renderer.getRenderTarget();
  this.userData.dissolveU.ms.value = t && t.samples > 1 ? 1 : 0;
}

// f = 1: drawn as usual on the shared materials; below 1, that much of the
// figure is left.
export function setDissolve(ch, f) {
  const d = (ch.dissolve ||= { u: { value: 1, ms: { value: 0 } }, on: false, saved: new Map(), hooks: new Map(), mats: new Map() });
  d.u.value = f;
  const want = f < 0.999;
  if (want === d.on) return;
  d.on = want;
  if (!want) {
    for (const [o, m] of d.saved) o.material = m;
    for (const [o, h] of d.hooks) o.onBeforeRender = h;
    d.saved.clear();
    d.hooks.clear();
    return;
  }
  // (the wigs draw with an array, the combed shell, the locks and the
  // fine hairs: passed over, they hung solid in the air, a wig without a
  // head, while the figure under them dissolved)
  const swap = (mat) => {
    if (!mat || mat.isShaderMaterial) return mat;
    let m = d.mats.get(mat);
    if (!m) d.mats.set(mat, (m = ditherClone(mat, d.u)));
    return m;
  };
  ch.root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const m = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    if (m === o.material) return;
    d.saved.set(o, o.material);
    o.material = m;
    const own = o.onBeforeRender;
    d.hooks.set(o, own);
    o.userData.dissolveU = d.u;
    o.onBeforeRender = function (r, ...rest) { dissolveTarget.call(this, r); own.call(this, r, ...rest); };
  });
}

// ---------------------------------------------------------------- reaching arms

// Arms for a cloaked figure who has to do something with their hands (the
// musicians): a sleeve from the shoulder to the elbow, another to the wrist,
// and a gloved hand, posed each frame by reachArm. Added after the body is
// baked, so they stay separate meshes. Index 0 is the right arm (-x).
export function reachingArms(ch, { white = true, gripping = false, gripSide = 0 } = {}) {
  const o = ch.opts, gown = o.build === 'gown';
  const cloth = fabric(o.robe, gown ? (o.brocade ? 'brocade' : 'damask') : 'velvet');
  const glove = gloveMaterial(gown ? new THREE.Color(o.robe).getHSL({}).l > 0.25 : white);
  // with a spine they hang from the chest, and what the hands do goes
  // round with the shoulders: a frame on it, in the body's own measures
  let frame = ch.body;
  if (ch.chest) {
    frame = new THREE.Group();
    frame.position.y = -SPINE[0];
    ch.chest.add(frame);
    ch.armFrame = frame;
  }
  return [-1, 1].map((s) => {
    const L1 = gown ? 0.27 : 0.3, L2 = gown ? 0.24 : 0.27;
    const shoulder = gown ? new THREE.Vector3(s * 0.14, 1.36, -0.01) : new THREE.Vector3(s * 0.17, 1.32, 0.07);
    // two bones, the upper arm at the shoulder and the forearm at the elbow,
    // set by reachArm; the sleeve is one skinned length of cloth over both,
    // so it bends at the elbow instead of breaking there
    const upper = new THREE.Group(), fore = new THREE.Group();
    upper.position.copy(shoulder);
    fore.position.copy(shoulder).y -= L1;
    frame.add(upper, fore);
    if (gown) {
      // a long glove under three tiers of lace, gathered at the elbow, each
      // longer and fuller than the one above, deepest at the back of the arm
      fore.add(new THREE.Mesh(gloveArmGeometry(0.24), glove));
      const tiers = [];
      for (let k = 0; k < 3; k++) {
        const tier = new THREE.Mesh(ruffleGeometry('engage3' + k, { r0: 0.037 + k * 0.002, r1: 0.056 + k * 0.011, h: 0.044 + k * 0.016, ...ENGAGE(k), seed: k * 1.9 }), laceMaterial(true));
        tier.position.y = 0.012 - k * 0.012;
        fore.add(tier);
        tiers.push(tier);
      }
      swingingLace(tiers, { len: 0.08 });
    } else {
      // the coat's sleeve inside the robe's: the loose sleeve's mouth is
      // wide, and with nothing in it, seen from the side it was a black
      // hole with the lace ring floating in it
      // (darker than the robe and dull: lit as broadcloth beside the
      // velvet, whose pile swallows the light, the coat sleeve was the
      // brightest red of the figure, a pink band at the wrist)
      fore.add(new THREE.Mesh(underSleeveGeometry(), fabric(new THREE.Color(o.robe).multiplyScalar(globalThis.__underK ?? 0.42).getHex(), 'wool')));
      // the shirt's lace ruffles falling from the cuff over the glove
      const ruffs = [];
      for (let k = 0; k < 2; k++) {
        const ruff = new THREE.Mesh(ruffleGeometry('reachRuffle2' + k, { r0: 0.036 + k * 0.004, r1: 0.047 + k * 0.008, h: 0.04 - k * 0.008, folds: 13, amp: 0.16, rep: 4, droop: 0.2, seed: k * 1.3, irr: 0.6, hemv: 0.18, flare: 0.1, hollow: 0.5, twist: 0.45, curl: 0.05, gather: 0.3, wave: 0.0025 }), laceMaterial(true));
        ruff.position.y = -0.228 - k * 0.014;
        fore.add(ruff);
        ruffs.push(ruff);
        if (k === 1) swingingLace(ruffs, { len: 0.05 });
      }
    }
    const sleeve = new THREE.SkinnedMesh(reachSleeveGeometry(gown, L1, s), gown ? cloth : hangingSleeve(cloth));
    sleeve.frustumCulled = false;
    sleeve.receiveShadow = true;
    upper.add(sleeve);
    // and a third that never turns, at the shoulder on the body: the
    // sleeve's head shares it, so that it stays in the armhole and the
    // cloth is drawn out of it as the arm rises, not swung through the
    // bodice as a stiff tube
    const anchor = new THREE.Group();
    anchor.position.copy(shoulder);
    frame.add(anchor);
    // and a fourth at the elbow turned half as far as the forearm, which
    // the cloth over the joint follows: the sleeve goes round the bend in
    // two shallow turns, not one sharp one that left a corner on the
    // outside of the elbow and a fold through it inside
    const mid = new THREE.Group();
    mid.position.copy(fore.position);
    frame.add(mid);
    (ch.root || ch.body).updateMatrixWorld(true);
    sleeve.bind(new THREE.Skeleton([upper, fore, anchor, mid]));
    // (where the elbow is, for those who follow it)
    const elbow = new THREE.Group();
    frame.add(elbow);
    const hand = new THREE.Mesh(handRig(s), gloveHandMaterial(glove));
    handShape(hand, gripping || gripSide === s ? 1 : 0);
    hand.scale.setScalar(gown ? 0.84 : 0.92);
    frame.add(hand);
    return { s, shoulder, upper, fore, mid, hand, elbow, L1, L2, wrist: new THREE.Vector3() };
  });
}

// The sleeve of a reaching arm, in the upper arm's frame (the shoulder at
// the origin, the arm down -y, the elbow L1 below), skinned to the upper arm
// and the forearm, its head shared with the body. A gown's: fitted to the elbow and a little past it, under
// the lace, bunched in ridges in the crook of the elbow and drawn taut over
// its point. A robe's: on down the forearm to the cuff, loose and flaring.
function reachSleeveGeometry(gown, L1, side = 1) {
  return geo('reachSleeve' + (gown ? 'G3' + side : 'R'), () => {
    const NU = gown ? 40 : 32, NV = gown ? 64 : 64;
    const y0 = 0.03, y1 = gown ? -(L1 + 0.035) : -(L1 + 0.25);
    const rad = new THREE.Vector3();
    const meta = [];
    const R = (y, a) => {
      if (gown) {
        const t = Math.min(1, (y0 - y) / (y0 + L1));
        const crook = Math.pow(Math.max(0, rad.z + 0.05) / 1.05, 1.6) * smooth(0.55, 0.85, t);
        const sx = rad.x * side;
        const ph = t * 55 + 3 * Math.sin(t * 17) + 4.5 * sx + 1.2 * sx * sx;
        const ridge = (Math.pow(Math.abs(Math.sin(ph)), 0.5) - 0.62) * (0.55 + 0.45 * Math.sin(ph * 0.5 + 1.3));
        // as the folded arms' sleeves: long soft folds down the outside of
        // the upper arm, and the silk dragged in diagonal folds from the
        // armpit toward the elbow
        const out = Math.max(0, sx);
        const pd = -0.97 * sx + 0.24 * rad.z;
        const pit = Math.pow(Math.max(0, pd + 0.2) / 1.2, 1.4) * smooth(0.0, 0.06, t) * (1 - smooth(0.15, 0.42, t));
        const drag = Math.pow(Math.abs(Math.sin(Math.atan2(rad.z * 0.97 + sx * 0.24, pd) * 3.5 - t * 40)), 0.6) - 0.6;
        const wob = 0.5 * Math.sin(t * 23 + a * 1.3 + side) + 0.3 * Math.sin(t * 47 - a * 2.1 + 1.7);
        const bunch = smooth(0.45, 0.68, t) * (1 - smooth(0.88, 0.97, t)) * (0.45 + 0.55 * Math.max(0, rad.z + 0.3) / 1.3);
        return 0.044 + 0.006 * Math.pow(t, 1.6) + 0.002 * Math.sin(a * 6 + t * 3) * t
          + 0.0065 * (0.25 + out) * foldProfile(a * 5 * side + t * 7 + 0.8 * wob) * (0.35 + t)
          + 0.0036 * bunch * foldProfile((t - 0.6) * 95 + 2.6 * sx + 1.3 * wob) * (0.8 + 0.2 * wob)
          + pit * 0.0095 * drag
          + crook * (0.003 + 0.012 * ridge) - 0.002 * Math.max(0, -rad.z) * smooth(0.6, 0.9, t);
      }
      // the upper sleeve full, narrowing a little at the elbow, flaring to the
      // cuff in broad soft folds (a loose sleeve's mouth, not a stovepipe's)
      const yu = (y0 - y) / (y0 + L1);
      const wf = Math.min(1, Math.max(0, (-L1 - y) / 0.25));
      const base = y > -L1 ? 0.058 + 0.002 * yu - 0.004 * smooth(0.7, 1, yu)
        : 0.054 + 0.017 * Math.pow(wf, 1.5);
      const v = (y0 - y) / (y0 - y1);
      return base + 0.006 * Math.sin(a * 6 + v * 3) * v + 0.006 * Math.sin(a * 4 + 1.3 + v * 2) * wf * wf;
    };
    // A robe's sleeve ends in a hem, not a cut: the cloth turned under at
    // the mouth (its thickness rolled round the lip and a few centimetres
    // back up inside), the edge longer behind than before, as a loose
    // sleeve is cut to fall, and wavering where the folds meet it.
    const TH = 0.005, VO = gown ? 1 : 56 / NV, VL = 61 / NV;
    const yEnd = (a) => y1 - 0.022 * (0.5 - 0.5 * Math.sin(a)) + 0.004 * Math.sin(a * 6 + 0.5) + 0.002 * Math.sin(a * 11 + 2.1);
    const at = (y, a, dr) => {
      const z = y < -L1 ? (-L1 - y) * 0.03 : 0;
      const r = R(y, a) + dr;
      meta.push(y);
      return new THREE.Vector3(rad.x * r, y, rad.z * r + z);
    };
    const g = gridSurface((u, v) => {
      const a = u * Math.PI * 2;
      rad.set(Math.cos(a), 0, Math.sin(a));
      // (the forearm comes a little forward of the upper arm)
      if (v <= VO) return at(y0 + ((gown ? y1 : yEnd(a)) - y0) * (v / VO), a, 0);
      const ye = yEnd(a);
      if (v <= VL) {
        // round the lip, outside to in
        const th = Math.PI * (v - VO) / (VL - VO);
        return at(ye - Math.sin(th) * TH * 0.5, a, -TH * 0.5 + Math.cos(th) * TH * 0.5);
      }
      // and back up inside
      return at(ye + 0.035 * (v - VL) / (1 - VL), a, -TH);
    }, NU, NV, { uvScale: [2, 2] });
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    // (for a robe: how free the cloth hangs, nothing at the elbow, where the
    // sleeve lies on the arm, to all of it at the hem; and which way round
    // the arm each point lies)
    const hang = new Float32Array(n), rads = new Float32Array(n * 3), P = g.attributes.position;
    for (let i = 0; i < n; i++) {
      // upper arm to the half-turned elbow over the last few centimetres
      // above the joint, and on from it to the forearm below
      const y = meta[i];
      hang[i] = gown ? 0 : Math.pow(Math.min(1, Math.max(0, (-L1 + 0.02 - y) / 0.27)), 1.4);
      const rx = P.getX(i), rz = P.getZ(i) - (y < -L1 ? (-L1 - y) * 0.03 : 0), rl = Math.hypot(rx, rz) || 1;
      rads.set([rx / rl, 0, rz / rl], i * 3);
      const wm = smooth(-L1 + 0.1, -L1 + 0.005, y) * (1 - smooth(-L1 - 0.005, -L1 - 0.1, y));
      const wf = smooth(-L1 - 0.005, -L1 - 0.1, y);
      // (the head, from a little below the shoulder up, partly the body's)
      const wb = 0.55 * smooth(-0.07, 0.03, y);
      si.set([0, 1, 2, 3], i * 4);
      sw.set([(1 - wb) * (1 - wm - wf), (1 - wb) * wf, wb, (1 - wb) * wm], i * 4);
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    if (!gown) {
      g.setAttribute('aHang', new THREE.Float32BufferAttribute(hang, 1));
      g.setAttribute('aRad', new THREE.Float32BufferAttribute(rads, 3));
    }
    g.computeBoundingSphere();
    return g;
  });
}

// A robe's loose sleeve under gravity. Posed, the forearm is a skinned tube
// that keeps its round mouth whichever way the arm points, so a forearm held
// level read as a stiff pipe ending in a flat cut. Here the cloth below the
// arm, free of it toward the hem, sags along the world's down by as much as
// the arm lies across it: a bag under a level forearm, nothing when the arm
// hangs. (The cloth on top of the arm lies on it and stays.)
const hangMats = new WeakMap();
function hangingSleeve(orig) {
  let m = hangMats.get(orig);
  if (m) return m;
  m = orig.clone();
  // (its inside drawn too: past the hem's few centimetres turned under,
  // looking into the mouth of a raised sleeve saw through its far wall to
  // the room behind)
  m.side = THREE.DoubleSide;
  const hook = orig.onBeforeCompile, key = orig.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    hook.call(orig, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aHang;\nattribute vec3 aRad;')
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
      #ifdef USE_SKINNING
      {
        vec3 rd = normalize( ( skinMatrix * vec4( aRad, 0.0 ) ).xyz );
        vec3 ax = normalize( ( skinMatrix * vec4( 0.0, -1.0, 0.0, 0.0 ) ).xyz );
        vec3 gd = normalize( ( vec4( 0.0, -1.0, 0.0, 0.0 ) * modelMatrix ).xyz );
        vec3 gp = gd - ax * dot( gd, ax );
        float across = length( gp );
        float under = 0.5 + 0.5 * dot( rd, gp / max( across, 1e-4 ) );
        // (and the hem, dragged down below the arm, swings back from the
        // hand there, the cloth's weight drawing it toward the elbow)
        transformed += ( gd * 0.036 * under * under - ax * 0.01 * under ) * aHang * across;
        // Nor does it stand off the arm all round, held open as a tube: on
        // top it lies on the arm, and what it has to spare hangs below. (Cut
        // full and posed round, a raised arm's sleeve was a smooth inflated
        // bolster, an oven glove, from the shoulder to the cuff.)
        vec3 COL = vec3( ${(globalThis.__col ?? [0.03, 0.5, 0.04]).map((v) => v.toFixed(4)).join(', ')} );
        float rr = length( vec2( position.x, position.z - max( 0.0, -0.3 - position.y ) * 0.03 ) );
        float loose = smoothstep( -0.03, -0.12, position.y );
        float top = max( 0.0, -dot( rd, gp / max( across, 1e-4 ) ) );
        // (down the forearm, no closer than the coat's sleeve inside it,
        // which showed through a red patch at the elbow)
        float rmin = mix( COL.x, 0.05, smoothstep( -0.23, -0.28, position.y ) );
        transformed -= rd * max( 0.0, rr - rmin ) * pow( top, COL.y ) * across * loose;
        transformed += gd * COL.z * under * under * across * loose * ( 1.0 - aHang );
        // The hanging cloth is not a smooth pouch (from in front, a dark
        // ball under the raised forearm): it falls in folds from the arm
        // to the lowest point, rings round the sleeve a few centimetres
        // apart, deepest at the sides and underneath, wavering as they go
        // round. Their slope along the sleeve tips the normal, so they
        // shade as folds.
        float phi = atan( aRad.z, aRad.x );
        float fk = 6.2832 / 0.048, fph = position.y * fk + 1.1 * sin( phi * 2.0 + 0.7 ) + 0.5 * sin( phi * 3.0 );
        float fw = aHang * across * ( 0.3 + 0.7 * under );
        transformed += rd * 0.0055 * sin( fph ) * fw;
        // A forearm raised: the loose cloth slides down it to the elbow,
        // as a wide sleeve does, the mouth falling back from the wrist
        // over the undersleeve and the length of it gathered up in deep
        // rings in the last few inches above the joint (held up, the
        // sleeve stood round the arm as a stiff tube, open at the top).
        // How far each point goes rises over those inches, so the cloth
        // crowds there and not at the hem.
        float lift = max( 0.0, -dot( ax, gd ) );
        float ht = pow( aHang, 0.714 );
        vec3 SLV = vec3( ${(globalThis.__slv ?? [0.075, 0.009, 0.7]).map((v) => v.toFixed(4)).join(', ')} );
        float zt = clamp( ht / SLV.z, 0.0, 1.0 );
        transformed -= ax * SLV.x * lift * zt * zt * ( 3.0 - 2.0 * zt );
        float bw = lift * sin( 3.1416 * zt ) * step( ht, SLV.z );
        // (not rings all round, a bellows: each gather runs part way round
        // and slants, broken where the next one crowds it, as cloth pushed
        // up a tube buckles)
        float bph = position.y * 6.2832 / 0.026 + 2.2 * sin( phi * 2.0 + 0.4 ) + 1.3 * sin( phi * 3.0 + 1.9 + position.y * 30.0 );
        float bam = 0.35 + 0.65 * smoothstep( -0.4, 0.8, sin( phi * 2.0 + position.y * 70.0 + 0.8 ) );
        bw *= bam;
        transformed += rd * SLV.y * bw * ( 0.55 + 0.45 * sin( bph ) );
        // Round a bent elbow the loose cloth does not stand off the joint
        // as a round bulb (an oven glove, with the forearm raised): what lies
        // under the elbow hangs from it, drawn down to a low point.
        vec3 ELB = vec3( ${(globalThis.__elb ?? [0.08, 0.085, 3.0]).map((v) => v.toFixed(4)).join(', ')} );
        float ew = exp( -pow( ( position.y + 0.3 ) / ELB.y, 2.0 ) );
        float eu = max( 0.0, dot( rd, gd ) );
        float ed = ew * pow( eu, ELB.z );
        transformed += gd * ELB.x * ed;
        // (falling in folds that run down to the low point, not a smooth
        // pouch: the cloth drawn down there is gathered from all round)
        float eph = phi * 7.0 + 1.7 * sin( position.y * 41.0 + phi * 2.0 );
        float ef = ew * smoothstep( 0.05, 0.6, eu ) * ${(globalThis.__elbF ?? 0.006).toFixed(4)};
        transformed += rd * ef * sin( eph );
        #ifndef FLAT_SHADED
          vec3 tgV = normalize( ( modelViewMatrix * vec4( cross( ax, rd ), 0.0 ) ).xyz );
          vNormal = normalize( vNormal - tgV * ( 7.0 * ef / 0.06 * cos( eph ) ) );
        #endif
        #ifndef FLAT_SHADED
          vec3 axV = normalize( ( modelViewMatrix * vec4( ax, 0.0 ) ).xyz );
          vNormal = normalize( vNormal + axV * ( 0.0055 * fk * cos( fph ) * fw + 0.3 * SLV.y * 6.2832 / 0.026 * cos( bph ) * bw ) );
        #endif
      }
      #endif`);
  };
  m.customProgramCacheKey = () => key + '|hang';
  hangMats.set(orig, m);
  return m;
}

const _ra = new THREE.Vector3(), _rb = new THREE.Vector3(), _rp = new THREE.Vector3(), _re = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
const Q_ID = new THREE.Quaternion();
// Two-bone reach in body space: the elbow bends toward `pole`; the hand's
// fingers run along `dir` with its back toward `up`. Returns the wrist,
// which falls short of `target` when it is out of reach.
export function reachArm(arm, target, pole, dir, up) {
  const S = arm.shoulder, { L1, L2 } = arm;
  _ra.subVectors(target, S);
  const d = Math.min(L1 + L2 - 1e-3, Math.max(Math.abs(L1 - L2) + 1e-3, _ra.length()));
  _ra.normalize();
  const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _rp.copy(pole).addScaledVector(_ra, -pole.dot(_ra)).normalize();
  _re.copy(S).addScaledVector(_ra, L1 * cosA).addScaledVector(_rp, L1 * sinA);
  arm.wrist.copy(S).addScaledVector(_ra, d);
  arm.upper.position.copy(S);
  arm.upper.quaternion.setFromUnitVectors(DOWN, _rb.subVectors(_re, S).normalize());
  arm.fore.position.copy(_re);
  if (arm.elbow) arm.elbow.position.copy(_re);
  arm.fore.quaternion.setFromUnitVectors(DOWN, _rb.subVectors(arm.wrist, _re).normalize());
  if (arm.mid) { arm.mid.position.copy(_re); arm.mid.quaternion.slerpQuaternions(arm.upper.quaternion, arm.fore.quaternion, 0.5); }
  orientHand(arm.hand, arm.wrist, dir, up);
  return arm.wrist;
}

// ---------------------------------------------------------------- assembly

const bakeCache = new Map();
const spineGeoCache = new WeakMap(), clavGeoCache = new WeakMap(), waistGeoCache = new WeakMap();

// The body under the clothes, skinned to the whole trunk as one (bone 0):
// where the clothes are drawn round from the hips to the chest over the
// waist, so is it, by a fifth bone at the pelvis. (Turning all with the
// chest inside a bodice that turned by degrees, it came out through the silk
// at the waist as a slit of bare skin.) Below the chest the jaw's place in
// the weights is always empty, and the pelvis takes it.
function waisted(g) {
  let out = waistGeoCache.get(g);
  if (out) return out;
  const pos = g.attributes.position, si = g.attributes.skinIndex.array.slice(), sw = g.attributes.skinWeight.array.slice();
  let any = false;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), w0 = sw[i * 4];
    if (y >= SPINE[1] || w0 <= 0 || sw[i * 4 + 2] > 0) continue;
    const w = smooth(SPINE[0], SPINE[1], y);
    si[i * 4 + 2] = 4;
    sw[i * 4] = w0 * w;
    sw[i * 4 + 2] = w0 * (1 - w);
    any = true;
  }
  out = g;
  if (any) {
    // (the shape and its morphs are shared, only the weights are its own)
    out = new THREE.BufferGeometry();
    for (const k in g.attributes) out.setAttribute(k, g.attributes[k]);
    out.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    out.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    out.setIndex(g.index);
    for (const gr of g.groups) out.addGroup(gr.start, gr.count, gr.materialIndex);
    out.morphAttributes = g.morphAttributes;
    out.morphTargetsRelative = g.morphTargetsRelative;
    out.boundingSphere = g.boundingSphere; out.boundingBox = g.boundingBox;
    out.userData = g.userData;
  }
  waistGeoCache.set(g, out);
  return out;
}
const _inv = new THREE.Matrix4();
const _rel = new THREE.Matrix4();

function normaliseForMerge(g, colors, extra) {
  let out = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(out.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv' && !(colors && k === 'color') && !(extra && extra.includes(k))) out.deleteAttribute(k);
  }
  if (!out.attributes.normal) out.computeVertexNormals();
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  if (colors && !out.attributes.color) {
    const c = new Float32Array(out.attributes.position.count * 3).fill(1);
    out.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  out.morphAttributes = {};
  out.clearGroups();
  return out;
}

const CHOKER_Y = globalThis.__chokerY ?? 1.506;

// The velvet ribbon round a lady's throat lies on the skin, standing off it
// by its own thickness: a little shade close under it, and a thinner line
// along its upper edge. Far too fine for the shadow maps; without it the
// ribbon was painted on the neck rather than tied round it. (In the
// skinned mesh's own frame, as the ribbon is laid: lower at the throat
// than at the nape, a centimetre and a half deep.)
function chokerShade(H) {
  const ring = neckRing(H, CHOKER_Y), f = (v) => v.toFixed(4);
  let rm = 0;
  for (let k = 0; k < ring.n; k++) rm += ring.r[k] / ring.n;
  const k = globalThis.__chokerShade ?? 1;
  return `{
    vec3 cq = vLipQ + vec3( 0.0, 1.64, 0.01 ) - vec3( ${f(ring.cx)}, ${f(CHOKER_Y)}, ${f(ring.cz)} );
    float cr = length( cq.xz );
    float cy = cq.y + 0.0045 * cq.z / max( cr, 1e-4 );
    float cdn = - cy - 0.0075, cup = cy - 0.0075;
    float csh = cy < 0.0 ? 1.0 - smoothstep( 0.0, 0.006, cdn ) : 1.0 - smoothstep( 0.0, 0.0028, cup );
    csh *= ( 1.0 - smoothstep( ${f(rm + 0.006)}, ${f(rm + 0.016)}, cr ) ) * ( cy > 0.0 ? 0.7 : 1.0 ) * ${f(k)};
    reflectedLight.indirectDiffuse *= 1.0 - 0.6 * csh;
    reflectedLight.indirectSpecular *= 1.0 - 0.7 * csh;
    reflectedLight.directDiffuse *= 1.0 - 0.3 * csh * step( cy, 0.0 ) - 0.12 * csh * step( 0.0, cy );
    reflectedLight.directSpecular *= 1.0 - 0.5 * csh;
  }`;
}

// What is worn close round the throat (a lady's velvet choker, its cameo)
// takes the neck's own skin weights, the body's, the head's and the jaw's
// from the nearest points of the sculpted skin under it: held to the
// shoulders, the ribbon stayed put as she turned her head toward her
// partner, and the throat rolled through it at the front.
const neckSkinCache = new Map();
function neckSkinned(mesh, body, H) {
  body.updateMatrixWorld(true);
  _rel.copy(body.matrixWorld).invert().multiply(mesh.matrixWorld);
  const key = mesh.geometry.uuid + '|' + H.key + '|' + _rel.elements.map((e) => e.toFixed(4)).join(',');
  let g = neckSkinCache.get(key);
  if (!g) {
    const HP = H.geometry.attributes.position, HW = H.geometry.attributes.skinWeight;
    const near = [];
    for (let i = 0; i < HP.count; i++) {
      const y = HP.getY(i);
      if (y > 1.43 && y < 1.59 && Math.abs(HP.getX(i)) < 0.1) near.push(i);
    }
    g = mesh.geometry.clone();
    const P = g.attributes.position, v = new THREE.Vector3();
    const si = new Uint16Array(P.count * 4), sw = new Float32Array(P.count * 4);
    const bd = new Float64Array(4), bj = new Int32Array(4);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(_rel);
      // the four nearest points of the skin, by inverse distance
      bd.fill(Infinity); bj.fill(-1);
      for (const j of near) {
        const d = (HP.getX(j) - v.x) ** 2 + (HP.getY(j) - v.y) ** 2 + (HP.getZ(j) - v.z) ** 2;
        if (d >= bd[3]) continue;
        let k = 3;
        while (k > 0 && bd[k - 1] > d) { bd[k] = bd[k - 1]; bj[k] = bj[k - 1]; k--; }
        bd[k] = d; bj[k] = j;
      }
      let t = 0, w0 = 0, w1 = 0, w2 = 0, w3 = 0;
      for (let k = 0; k < 4; k++) {
        if (bj[k] < 0) continue;
        const f = 1 / (Math.sqrt(bd[k]) + 1e-4);
        t += f;
        w0 += f * HW.getComponent(bj[k], 0); w1 += f * HW.getComponent(bj[k], 1); w2 += f * HW.getComponent(bj[k], 2); w3 += f * HW.getComponent(bj[k], 3);
      }
      si[i * 4 + 1] = 1; si[i * 4 + 2] = 2; si[i * 4 + 3] = 3;
      if (t > 0) { sw[i * 4] = w0 / t; sw[i * 4 + 1] = w1 / t; sw[i * 4 + 2] = w2 / t; sw[i * 4 + 3] = w3 / t; } else sw[i * 4] = 1;
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    neckSkinCache.set(key, g);
  }
  const sk = new THREE.SkinnedMesh(g, mesh.material);
  sk.name = mesh.name;
  sk.position.copy(mesh.position); sk.quaternion.copy(mesh.quaternion); sk.scale.copy(mesh.scale);
  const parent = mesh.parent, at = parent.children.indexOf(mesh);
  parent.remove(mesh);
  parent.add(sk);
  // (in the same place among its siblings)
  parent.children.splice(parent.children.indexOf(sk), 1);
  parent.children.splice(at, 0, sk);
  return sk;
}

function bake(group, keep) {
  group.updateMatrixWorld(true);
  _inv.copy(group.matrixWorld).invert();
  const byMat = new Map();
  const doomed = [];
  const visit = (o) => {
    for (const c of o.children) {
      if (keep.has(c)) continue;
      if (c.isMesh) {
        if (!byMat.has(c.material)) byMat.set(c.material, []);
        byMat.get(c.material).push(c);
      }
      if (c.children.length) visit(c);
    }
  };
  visit(group);
  for (const c of [...group.children]) if (!keep.has(c) && (c.isMesh || c.isGroup)) doomed.push(c);
  for (const c of doomed) group.remove(c);
  for (const [mat, meshes] of byMat) {
    const key = mat.uuid + '|' + meshes.map((m) => {
      _rel.multiplyMatrices(_inv, m.matrixWorld);
      return m.geometry.uuid + ':' + _rel.elements.map((e) => e.toFixed(4)).join(',');
    }).join('|');
    let g = bakeCache.get(key);
    if (!g) {
      // (the gloved hands keep their baked occlusion, when all of them
      // under this material have it)
      const extra = meshes.every((m) => m.geometry.attributes.handOcc) ? ['handOcc'] : null;
      const parts = meshes.map((m) => {
        _rel.multiplyMatrices(_inv, m.matrixWorld);
        return normaliseForMerge(m.geometry, mat.vertexColors, extra).applyMatrix4(_rel);
      });
      g = mergeGeometries(parts);
      bakeCache.set(key, g);
    }
    group.add(new THREE.Mesh(g, mat));
  }
}

// Eyes that look at something. The two balls stay baked into the head as one
// mesh; a material of the character's own turns each about its centre in the
// vertex shader. With a point to watch (ch.gaze, in world space) each eye
// finds it on its own, so near things draw them together, and they flick
// between the other's eyes and mouth; with nothing to watch they wander, a
// fixation every second or three. Either way they move as eyes do, in quick
// jumps that settle, ahead of the head that follows them round.
const _gInv = new THREE.Matrix4(), _gP = new THREE.Vector3(), _gM4 = new THREE.Matrix4(), _gE = new THREE.Euler(0, 0, 0, 'YXZ');
function gazeEyes(mesh, base, centres, seed, ch, gz) {
  const U = {
    gazeA: { value: new THREE.Matrix3() }, gazeB: { value: new THREE.Matrix3() },
    eyeA: { value: new THREE.Vector3().fromArray(centres[0]) }, eyeB: { value: new THREE.Vector3().fromArray(centres[1]) },
    eyeAge: { value: (ch.opts && ch.opts.age) || 0 },
  };
  const mat = base.clone();
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat3 gazeA, gazeB;\nuniform vec3 eyeA, eyeB;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        bool gzA = position.x > 0.5 * ( eyeA.x + eyeB.x );
        mat3 gzM = gzA ? gazeA : gazeB;
        vec3 gzC = gzA ? eyeA : eyeB;
        objectNormal = gzM * objectNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed = gzC + gzM * ( transformed - gzC );
        // the lids stay put while the ball turns under them: the upper one
        // shades the top of the eye, the corners and the lower rim less so
        vec3 gzN = normalize( transformed - gzC );
        vEyeAO = ( 1.0 - 0.62 * smoothstep( -0.08, 0.4, gzN.y ) ) * ( 1.0 - 0.4 * smoothstep( 0.3, 0.72, abs( gzN.x ) ) ) * ( 1.0 - 0.25 * smoothstep( 0.12, 0.42, -gzN.y ) );
        // the point on the unturned ball, and the camera in the same frame,
        // in units of the eye's radius
        float gzR = length( position - gzC );
        vEyeP = ( position - gzC ) / gzR;
        vec3 gzCam = ( inverse( modelMatrix ) * vec4( cameraPosition, 1.0 ) ).xyz;
        vEyeCam = transpose( gzM ) * ( gzCam - gzC ) / gzR;`)
      .replace('#include <common>', '#include <common>\nvarying float vEyeAO;\nvarying vec3 vEyeP, vEyeCam;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vEyeAO;\nvarying vec3 vEyeP, vEyeCam;\nuniform float eyeAge;')
      .replace('#include <map_fragment>', `
        vec2 eyeUv = vMapUv;
        vec3 eP = normalize( vEyeP );
        float eW = smoothstep( 0.845, 0.885, eP.z );
        if ( eW > 0.0 ) {
          vec3 eV = normalize( eP - vEyeCam );
          vec3 eR = refract( eV, eP, 1.0 / 1.336 );
          // the iris a plane some 0.6 mm behind the limbus, the cornea's dome over it
          float eT = ( 0.83 - eP.z ) / min( eR.z, -0.08 );
          vec3 eQ = eP + eR * eT;
          float eTh = asin( clamp( length( eQ.xy ), 0.0, 0.999 ) );
          float ePhi = atan( -eQ.y, -eQ.x ) / 6.2831853;
          vec2 eQuv = vec2( vMapUv.x + ( fract( ePhi - vMapUv.x + 0.5 ) - 0.5 ), 1.0 - eTh / 3.14159265 );
          eyeUv = mix( vMapUv, eQuv, eW );
        }
        vec4 sampledDiffuseColor = textureGrad( map, eyeUv, dFdx( vMapUv ), dFdy( vMapUv ) );
        diffuseColor *= sampledDiffuseColor;
        // the iris in the shade of the cornea's rim, the pupil a deep hole
        diffuseColor.rgb *= mix( 1.0, 0.82, eW * smoothstep( 0.95, 0.885, eP.z ) );
        // an old eye: the white yellowed and bloodshot toward the corners,
        // a pale ring of age at the rim of the iris
        float eOld = ( 1.0 - eW ) * eyeAge;
        diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.95, 0.85, 0.68 ), eOld );
        diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.0, 0.7, 0.64 ), eOld * smoothstep( 0.25, 0.7, abs( eP.x ) ) * 0.7 );
        float eArc = smoothstep( 0.86, 0.872, eP.z ) * smoothstep( 0.892, 0.878, eP.z ) * eyeAge;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.5, 0.52, 0.52 ), eArc * 0.45 );
        diffuseColor.rgb *= vEyeAO;`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb *= mix( 1.0, vEyeAO, 0.6 );');
  };
  mat.customProgramCacheKey = () => 'eyegaze';
  mesh.material = mat;
  const rnd = mulberry32(Math.floor(seed * 977) + 31);
  const C = [U.eyeA.value, U.eyeB.value];
  const mid = new THREE.Vector3().addVectors(C[0], C[1]).multiplyScalar(0.5);
  const cur = [[0, 0], [0, 0]];
  let last = -1, timer = 0, offY = 0, offP = 0, wY = 0, wP = -0.05, watching = false;
  mesh.onBeforeRender = () => {
    const now = performance.now() / 1000;
    const first = last < 0, dt = first ? 0 : Math.min(0.1, Math.max(0, now - last));
    last = now;
    // where is the thing to look at, as the head sees it
    let has = false;
    if (ch.gaze) {
      _gInv.copy(mesh.matrixWorld).invert();
      _gP.copy(ch.gaze).applyMatrix4(_gInv).sub(mid);
      // out of the eyes' reach behind the shoulder, the head must do it
      has = _gP.z > 0.05 && Math.abs(Math.atan2(_gP.x, _gP.z)) < 1.0;
    }
    if (has !== watching) { watching = has; timer = 0; }
    timer -= dt;
    if (timer <= 0) {
      if (has) {
        // about the face: one eye, the other, now and then the mouth
        const d = Math.max(0.5, _gP.length()), k = rnd();
        offY = (k < 0.42 ? 0.032 : k < 0.84 ? -0.032 : 0) / d;
        offP = (k < 0.84 ? 0.004 : -0.07) / d + (rnd() - 0.5) * 0.006;
        timer = 0.35 + rnd() * 1.3;
      } else {
        // an idle look about, mostly near ahead and a little down
        const back = rnd() < 0.3;
        wY = back ? (rnd() - 0.5) * 0.08 : (rnd() - 0.5) * 0.7;
        wP = back ? -0.04 : -0.16 + rnd() * 0.2;
        offY = offP = 0;
        timer = 0.8 + rnd() * 2.6;
      }
    }
    if (!has) _gP.set(Math.sin(wY) * Math.cos(wP), Math.sin(wP), Math.cos(wY) * Math.cos(wP)).multiplyScalar(1.6);
    // a saccade covers its arc in a few hundredths of a second
    const a = first ? 1 : 1 - Math.exp(-dt * 32);
    let pitch = 0;
    for (let i = 0; i < 2; i++) {
      const x = _gP.x + mid.x - C[i].x, y = _gP.y + mid.y - C[i].y, z = _gP.z + mid.z - C[i].z;
      const yaw = THREE.MathUtils.clamp(Math.atan2(x, z) + offY, -0.55, 0.55);
      const p = THREE.MathUtils.clamp(Math.atan2(y, Math.hypot(x, z)) + offP, -0.42, 0.3);
      cur[i][0] += (yaw - cur[i][0]) * a;
      cur[i][1] += (p - cur[i][1]) * a;
      _gE.set(-cur[i][1], cur[i][0], 0);
      _gM4.makeRotationFromEuler(_gE);
      (i ? U.gazeB : U.gazeA).value.setFromMatrix4(_gM4);
      pitch += cur[i][1] * 0.5;
    }
    gz.pitch = pitch;
  };
}

const HALF_MASKS = new Set(['colombina', 'feather', 'silver']);
let seedCounter = 0;

export function createCharacter(opts = {}) {
  const o = {
    robe: 0x111014,
    trim: null,
    mask: 'volto',
    headwear: 'hood',
    build: 'robe',
    hair: 0x1a1210,
    skin: 0xd8b8a0,
    scale: 1,
    arms: false,
    fold: true,
    staff: false,
    halo: false,
    ...opts,
  };
  const m = materials();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const seed = (seedCounter++ % 4) * 1.7 + 0.4;
  const cloth = fabric(o.robe, o.build === 'gown' ? (o.brocade ? 'brocade' : 'damask') : 'velvet');
  let garment = cloth;
  let petticoat = null, robing = null, coatTrim = null, capeMat = null, robeTrim = null, capeTrim = null, jabotMats = null;
  // worn round the throat, skinned to the neck with the head (neckSkinned)
  const neckWorn = [];
  const white = o.gloves === 'white' || (o.mask === 'bauta' && o.headwear === 'tricorn');
  const glove = gloveMaterial(white || (o.build === 'gown' && new THREE.Color(o.robe).getHSL({}).l > 0.25));
  const skin = skinMaterial(o.skin);
  // the sculpted head (and for a gown the shoulders and breast) where its
  // maps have loaded; under a robe's hood the old head, which nobody sees,
  // stays, but a hooded lady's gown still shows her breast and shoulders
  // (and under the hood of one who will lift his mask, a face)
  const H = o.headwear !== 'hood' || o.build === 'gown' || o.face ? A.humans[o.build === 'gown' ? 'f' : 'm'] || null : null;
  const cloakSeed = Math.round(seed * 10) % 4;

  if (o.build === 'gown') {
    const g = gownGeometry(Math.round(seed));
    garment = shaded(cloth);
    body.add(new THREE.Mesh(g.fab, garment));
    if (!H) body.add(new THREE.Mesh(g.skin, skinMaterial(o.skin, true)));
    body.add(new THREE.Mesh(g.trim, o.trim ? fabric(o.trim, 'satin') : galloonMaterial()));
    // the petticoat in a paler silk brocade, and the robings in the trimming
    petticoat = shaded(fabric(o.petticoat || PETTICOATS[Math.floor(seed * 7) % PETTICOATS.length], 'brocade'));
    // (gathered silk, its sheen broken by the creases: as glossy as the
    // smooth satin it read as an inflated tube)
    // (of the gown's own silk, as robings were, a shade lighter for the
    // light caught in its gathers: drawn toward tan, they were a brown
    // sausage laid along the neckline of a blue gown)
    const rc = o.trim || new THREE.Color(o.robe).lerp(new THREE.Color(0xd8c8b0), 0.1).getHex();
    robing = cached(matCache, 'robing-' + rc, () => {
      const r = cloneMat(fabric(rc, 'satin'));
      r.roughness = 0.42; r.anisotropy = 0.4; r.envMapIntensity = 0.5;
      r.vertexColors = true;
      return r;
    });
    body.add(new THREE.Mesh(g.pet, petticoat));
    body.add(new THREE.Mesh(g.robings, robing));
    body.add(new THREE.Mesh(g.bodiceRobings, robing));
    body.add(new THREE.Mesh(g.tucker, laceMaterial()));
    const stomF = (u, v) => {
      // up to the neckline, under its trim
      const top = neckline((u - 0.5) * 2 * 0.08 / 0.15) + 0.002;
      const y = 0.98 + v * (top - 0.98);
      const half = 0.02 + 0.06 * smooth(0.98, 1.3, y);
      const t = (u - 0.5) * 2 * half / 0.15;
      const p = gownPoint(t, y, Math.round(seed));
      return new THREE.Vector3(p.x * 1.012, p.y, p.z * 1.012 + 0.002);
    };
    // the embroidery laid out in metres, so it is cut by the panel's
    // tapering edges rather than squeezed between them
    const stomacher = new THREE.Mesh(geo('stomacher2-' + Math.round(seed), () => gridSurface(stomF, 16, 28,
      { uvFn: (u, v, p) => [0.5 + p.x / 0.17, (p.y - 0.98) / 0.17] })), stomacherMaterial(o.trim || 0x7a0c16));
    body.add(stomacher);
    // gold galloon down both edges of the panel
    body.add(new THREE.Mesh(geo('stomGalloon-' + Math.round(seed), () => mergeGeometries([0, 1].map((ue) => {
      const pts = [], nrm = [];
      for (let j = 0; j <= 48; j++) {
        const v = j / 48;
        const e = stomF(ue, v), i = stomF(ue ? 0.9 : 0.1, v);
        const a = stomF(ue, Math.min(1, v + 0.01)), b = stomF(ue, Math.max(0, v - 0.01));
        const inward = i.clone().sub(e).normalize();
        const n = new THREE.Vector3().subVectors(a, b).cross(inward).normalize();
        if (n.z < 0) n.negate();
        pts.push(e.addScaledVector(inward, 0.0038).addScaledVector(n, 0.0009));
        nrm.push(n);
      }
      return galloonBand(pts, nrm, 0.0085);
    }))), galloonMaterial()));
    // the échelle: a ladder of silk ribbon bows down the stomacher, each a
    // little smaller than the one above, tilted to lie on it
    // (in the gown's own silk, so they stand out on the embroidery)
    const ribbon = cached(matCache, 'ribbon-' + cloth.uuid, () => {
      const r2 = cloth.clone();
      r2.onBeforeCompile = cloth.onBeforeCompile;
      r2.customProgramCacheKey = cloth.customProgramCacheKey;
      r2.side = THREE.DoubleSide;
      return r2;
    });
    for (let i = 0; i < 4; i++) {
      const y = 1.27 - i * 0.075;
      const bow = new THREE.Mesh(ribbonBowGeometry(), ribbon);
      const p = gownPoint(0, y, Math.round(seed));
      const dz = (gownPoint(0, y + 0.01, Math.round(seed)).z - gownPoint(0, y - 0.01, Math.round(seed)).z) / 0.02;
      bow.position.set(0, y, p.z * 1.012 + 0.0085);
      bow.rotation.x = Math.atan(dz);
      bow.scale.setScalar(1 - i * 0.11);
      body.add(bow);
    }
    const choker = new THREE.Mesh(geo('choker2', () => {
      // a velvet ribbon drawn close round the throat: it rides out over
      // the cords of the neck either side of the front, and the neck
      // narrows a little from its lower edge to its upper
      const t = new THREE.TorusGeometry(1, 0.007, 6, 72);
      t.rotateX(Math.PI / 2);
      const p = t.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const a = Math.abs(Math.atan2(x, z));
        const r = 0.0522 + 0.0032 * Math.exp(-(((a - 0.6) / 0.28) ** 2)) - y * 0.13;
        p.setXYZ(i, x * r, y, z * r);
      }
      t.computeVertexNormals();
      return t;
    }), fabric(0x050405, 'velvet'));
    choker.position.set(0, 1.53, 0);
    if (H) {
      // round the sculpted throat, a little above its base (where the neck
      // is still a column: lower, its ring took in the slope of the
      // shoulders, and the ribbon stood out from the neck either side like
      // a collar stud's bar)
      const ring = neckRing(H, CHOKER_Y);
      // a flat velvet ribbon, a centimetre and a half deep, lying on the
      // skin: its section a thin rounded slab
      // (square to the neck, which leans forward: lower at the throat than
      // at the nape, from the girth at each height; level, it sat on the
      // neck like a ring on a post)
      const TILT = 0.0045;
      const lo = neckRing(H, CHOKER_Y - TILT), hi = neckRing(H, CHOKER_Y + TILT);
      choker.geometry = geo('chokerH3', () => {
        const pts = [];
        for (let k = 0; k < ring.n; k++) {
          const a = (k / ring.n) * Math.PI * 2;
          const w = 0.5 - 0.5 * Math.cos(a);
          const cx = lo.cx + (hi.cx - lo.cx) * w, cz = lo.cz + (hi.cz - lo.cz) * w;
          const r = lo.r[k] + (hi.r[k] - lo.r[k]) * w + 0.0008;
          pts.push(new THREE.Vector3(cx + Math.sin(a) * r, -TILT * Math.cos(a), cz + Math.cos(a) * r));
        }
        const curve = new THREE.CatmullRomCurve3(pts, true);
        const g = gridSurface((u, v) => {
          const p = curve.getPointAt(u % 1);
          const n = new THREE.Vector3(p.x - ring.cx, 0, p.z - ring.cz).normalize();
          const f = v * Math.PI * 2, c = Math.cos(f), sn = Math.sin(f);
          const dr = 0.0011 * (1 + Math.sign(c) * Math.pow(Math.abs(c), 0.3));
          const dy = 0.0075 * Math.sign(sn) * Math.pow(Math.abs(sn), 0.3);
          return p.clone().addScaledVector(n, dr).add(new THREE.Vector3(0, dy, 0));
        }, 144, 16, { uvScale: [10, 1] });
        return g;
      });
      choker.position.set(0, CHOKER_Y, 0);
    }
    body.add(choker);
    if (H) neckWorn.push(choker);
    const cameo = cameoBrooch(m.gold);
    cameo.position.set(0, 1.518, 0.052);
    if (H) {
      const ring = neckRing(H, CHOKER_Y - 0.0045);
      cameo.position.set(ring.cx, CHOKER_Y - 0.0045, ring.cz + ring.r[0] + 0.0045);
      neckWorn.push(cameo);
    }
    body.add(cameo);
  } else if (o.build === 'coat') {
    // the waistcoat: claret silk unless given
    const vestColor = o.vest ?? 0x2a080c;
    const wool = cached(matCache, 'coat-' + o.robe + '-' + vestColor, () => {
      const c = cloneMat(fabric(o.robe, 'wool'));
      c.side = THREE.DoubleSide;
      return coatSeams(c, new THREE.Color(vestColor));
    });
    garment = shaded(wool);
    body.add(new THREE.Mesh(coatGeometry(!!o.arms), garment));
    // the front opening, as in coatGeometry's skip, in radians from the front
    const opening = (y) => {
      const v = (y - 0.5) / 1.03;
      return (v < 0.42 ? 0.055 + (0.42 - v) * 0.12 : 0.055) * Math.PI * 2;
    };
    const ventW = (y) => 0.004 + 0.034 * smooth(COAT_VENT, 0.52, y);
    // the gilt braid swings with the skirts it edges
    coatTrim = galloonMaterial();
    const braid = new THREE.Mesh(geo('coatBraid', () => {
      const parts = [];
      for (const side of [-1, 1]) {
        // up the front edge from the hem to the collar
        const edge = [], en = [];
        // (inset a little from the edge, so that it lies on the cloth)
        const along = (t, y, off) => { const p = coatSurface(t, y, off); edge.push(p); en.push(coatSurface(t, y, off + 0.004).sub(p).normalize()); };
        for (let k = 0; k <= 60; k++) {
          const y = 0.508 + (k / 60) * 0.9;
          along(side * (opening(y) + 0.008 / Math.max(0.08, profileAt(COAT, y).a)), y, 0.0015);
        }
        parts.push(galloonBand(edge, en, 0.016));
        // round the hem, over the pleats, and up the edge of the vent
        const hem = [], hn = [];
        const t0 = opening(0.508), t1 = Math.PI - ventW(0.508);
        const put = (t, y, off) => { const p = coatSurface(t, y, off); hem.push(p); hn.push(coatSurface(t, y, off + 0.004).sub(p).normalize()); };
        for (let k = 0; k <= 160; k++) {
          const t = t0 + ((t1 - t0) * k) / 160;
          put(side * t, 0.516, 0.0015);
        }
        for (let k = 1; k <= 12; k++) {
          const y = 0.516 + ((COAT_VENT - 0.516) * k) / 12;
          put(side * (Math.PI - ventW(y) - 0.012), y, 0.0012);
        }
        parts.push(galloonBand(hem, hn, 0.016));
      }
      return mergeGeometries(parts);
    }), coatTrim);
    body.add(braid);
    // pocket flaps: scalloped, lined with braid, three buttons on the lobes
    const flapAt = (side, t, y, off) => coatSurface(side * (0.55 + t * 0.55), y, off);
    const flapBottom = (t) => 0.852 - 0.014 * Math.sin(Math.PI * ((t * 3) % 1));
    body.add(new THREE.Mesh(geo('coatFlaps', () => {
      const parts = [];
      for (const side of [-1, 1]) {
        const pos = [], idx = [];
        const NT = 36, NY = 4;
        for (let j = 0; j <= NY; j++) {
          for (let i = 0; i <= NT; i++) {
            const t = i / NT, f = j / NY;
            const y = 0.905 + (flapBottom(t) - 0.905) * f;
            const p = flapAt(side, t, y, 0.005 + 0.004 * f);
            pos.push(p.x, p.y, p.z);
          }
        }
        for (let j = 0; j < NY; j++) {
          for (let i = 0; i < NT; i++) {
            const a0 = j * (NT + 1) + i, b0 = a0 + 1, c0 = a0 + NT + 1, d0 = c0 + 1;
            if (side > 0) idx.push(a0, c0, b0, b0, c0, d0);
            else idx.push(a0, b0, c0, b0, d0, c0);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        parts.push(normaliseForMerge(g, false));
      }
      return mergeGeometries(parts);
    }), garment));
    body.add(new THREE.Mesh(geo('coatFlapBraid', () => {
      const parts = [];
      for (const side of [-1, 1]) {
        const pts = [], pn = [];
        for (let i = 0; i <= 72; i++) {
          const t = i / 72;
          const p = flapAt(side, t, flapBottom(t) + 0.005, 0.0105);
          pts.push(p); pn.push(flapAt(side, t, flapBottom(t) + 0.005, 0.0145).sub(p).normalize());
        }
        parts.push(galloonBand(pts, pn, 0.01));
      }
      return mergeGeometries(parts);
    }), coatTrim));
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const t = (i + 0.5) / 3;
        const b = new THREE.Mesh(geo('button', () => new THREE.SphereGeometry(0.0085, 10, 8)), m.gold);
        b.position.copy(flapAt(side, t, flapBottom(t) + 0.013, 0.014));
        body.add(b);
      }
      // a large button at the head of each fan of pleats, and one at the
      // top of the vent
      const hb = new THREE.Mesh(geo('hipButton', () => new THREE.SphereGeometry(0.012, 14, 10).scale(1, 1, 0.6)), m.gold);
      const th = Math.PI - side * (COAT_PLEAT + 0.02);
      hb.position.copy(coatSurface(th, 0.985, 0.004));
      hb.lookAt(hb.position.clone().add(new THREE.Vector3(Math.sin(th), 0, Math.cos(th))));
      body.add(hb);
    }
    // standing collar
    const collar = new THREE.Mesh(geo('coatCollar', () => {
      const g = new THREE.CylinderGeometry(0.066, 0.075, 0.05, 24, 1, true, Math.PI * 0.28, Math.PI * 1.44);
      g.translate(0, 1.52, -0.008);
      return g;
    }), wool);
    body.add(collar);
    // the linen stock round the throat, turning with the head
    if (H) {
      const stock = new THREE.Mesh(stockGeometry(H), cached(matCache, 'stockLinen', () => new THREE.MeshPhysicalMaterial({
        color: 0xd4cec0, roughness: 0.74, sheen: 0.7, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.45, vertexColors: true,
      })));
      stock.castShadow = true;
      body.add(stock);
      neckWorn.push(stock);
      // (the bag wig's solitaire, with the bag)
      if (o.headwear !== 'hood' && o.headwear !== 'bun' && !globalThis.__noSolitaire) {
        const sol = new THREE.Mesh(stockGeometry(H, true), blackRibbon());
        body.add(sol);
        neckWorn.push(sol);
      }
    }
    // waistcoat glimpsed between the coat skirts, brass buttons, lace jabot
    const vest = new THREE.Mesh(geo('vest', () => {
      const g = new THREE.CylinderGeometry(0.17, 0.182, 0.36, 48, 12, true, -0.62, 1.24);
      g.scale(1, 1, 0.76);
      g.translate(0, 0.9, 0);
      return g;
    }), vestMaterial(vestColor));
    body.add(vest);
    for (let i = 0; i < 9; i++) {
      const b = new THREE.Mesh(geo('button', () => new THREE.SphereGeometry(0.0085, 10, 8)), m.gold);
      const y = 1.38 - i * 0.07;
      const p = profileAt(COAT, y);
      b.position.set(0.018, y, (y > 1.0 ? p.b - VEST_SET * vestInside(0, y) : 0.142) + 0.004);
      body.add(b);
    }
    // the jabot: the shirt's frills, a pair either side of its opening,
    // falling from under the stock down the waistcoat front. Each is a strip
    // of lawn edged with lace, gathered along its seam so that the free edge,
    // two or three times as long, runs in soft round flutes, by turns turned
    // out to the light and back toward the chest, rising and falling, and
    // drooping under its own weight; the lower frill of each pair wider and
    // lying back toward the waistcoat, the upper one standing out from its
    // seam and falling outward over it. (Before, five tiers stacked one under
    // the other, fanned like folded paper: at game scale a white Christmas
    // tree. Seen from the front, an upper frill that lay back as the lower
    // one does made a flat white plank down the middle.)
    const JAB = globalThis.__jab ?? {};
    const JAB_TOP = 1.488, JAB_LEN = JAB.len ?? 0.16;
    const jabotSeed = (side, layer) => side * 1.7 + layer * 2.9;
    const jabotPhase = (side, layer, v) => {
      const seed = jabotSeed(side, layer);
      const n = (JAB.n ?? 5.0) + layer * 0.8;
      // (unevenly: the flutes crowd and spread as the gathers were drawn up)
      return (v * n + 0.16 * Math.sin(v * 7.3 + seed) + 0.07 * Math.sin(v * 17.9 + seed * 3.1)) * Math.PI * 2 + seed;
    };
    // (round crests, the hollows between them narrower)
    const jabotFlute = (ph) => { const c = Math.sin(ph); return Math.sign(c) * Math.pow(Math.abs(c), c > 0 ? 0.7 : 1.3); };
    const jabotPoint = (side, layer, v, t) => {
      const seed = jabotSeed(side, layer);
      const y0 = JAB_TOP - layer * 0.008 - v * JAB_LEN * (1 - layer * 0.1);
      const front = profileAt(COAT, Math.min(1.53, y0)).b;
      const w = (layer ? JAB.w1 ?? 0.042 : JAB.w0 ?? 0.056) * (0.62 + 0.38 * smooth(0, 0.3, v) - 0.22 * smooth(0.6, 1, v))
        * (1 + 0.12 * Math.sin(v * 13.7 + seed * 1.3));
      const ph = jabotPhase(side, layer, v);
      const c = jabotFlute(ph);
      const amp = (JAB.amp ?? 0.42) * (0.7 + 0.4 * Math.sin(v * 11.1 + seed * 2));
      // the frill leaves its seam standing out from the chest, the upper one
      // the more, and falls away outward, its edge curling to the front;
      // fluted from the seam, where it is gathered in fine close pleats
      const gather = (JAB.gather ?? 0.22) * Math.sin(ph * 3.1 + seed) * (1 - t);
      const th = (layer ? JAB.th1 ?? 1.25 : JAB.th0 ?? 0.5) - (layer ? JAB.dec1 ?? 0.9 : 0.1) * t + amp * c * ((JAB.amp0 ?? 0.65) + (1 - (JAB.amp0 ?? 0.65)) * Math.pow(t, 0.7)) + gather + 0.3 * t * t;
      const r = t * w;
      const x = side * (0.0012 + r * Math.cos(th));
      // (some flutes flopping lower than others)
      const droop = (JAB.droop ?? 0.42) * (1 + 0.45 * Math.sin(v * 9.7 + seed * 2.3));
      const y = y0 + r * 0.24 * Math.cos(ph) - w * droop * Math.pow(t, 1.4);
      const z = front + 0.004 + layer * 0.004 + r * Math.sin(th);
      return new THREE.Vector3(x, y, z);
    };
    const jabotShade = (side, layer, v, t) => {
      const c = jabotFlute(jabotPhase(side, layer, v));
      const open = Math.min(1, t * 1.6);
      // (the hollows turned to the chest in their own shade, the gathers
      // at the seam close and dark, the lower frill under the upper one,
      // the top under the stock)
      const hollow = 1 - open * (1 - (0.6 + 0.4 * Math.pow(0.5 + 0.5 * c, 0.75)));
      const seam = 0.42 + 0.58 * smooth(0, 0.38, t);
      const under = layer ? 1 : 0.62 + 0.38 * smooth(0.45, 0.95, t);
      return hollow * seam * under * (0.72 + 0.28 * smooth(0, 0.14, v));
    };
    const jabotFrills = (key, t0, t1, nt) => geo(key, () => {
      const parts = [];
      for (const side of [-1, 1]) {
        for (const layer of [0, 1]) {
          // the lace's pattern laid along the free edge by its length,
          // not stretched over the flutes' crests
          const NS = 240, arc = [0];
          let prev = jabotPoint(side, layer, 0, 1);
          for (let k = 1; k <= NS; k++) {
            const p = jabotPoint(side, layer, k / NS, 1);
            arc.push(arc[k - 1] + p.distanceTo(prev));
            prev = p;
          }
          const along = (v) => { const f = v * NS, k = Math.min(NS - 1, Math.floor(f)); return arc[k] + (arc[k + 1] - arc[k]) * (f - k); };
          parts.push(gridSurface((v, b) => jabotPoint(side, layer, v, t0 + (t1 - t0) * b), 96, nt, {
            uvFn: (v, b) => [along(v) / 0.032, 1 - b], shade: (v, b) => jabotShade(side, layer, v, t0 + (t1 - t0) * b) }));
        }
      }
      return mergeGeometries(parts.map((g) => normaliseForMerge(g, true)));
    });
    const lawn = cached(matCache, 'lawn', () => new THREE.MeshPhysicalMaterial({
      color: 0xd6d0c2, roughness: 0.72, sheen: 0.8, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.5, side: THREE.DoubleSide, vertexColors: true,
    }));
    // (a close net, a Brussels ground: the jabot's lace hangs clear of
    // anything to show through it, and its open net read as a glassy fin)
    const jabotLace = cached(matCache, 'lace-vc', () => {
      const c = cloneMat(laceMaterial()); c.vertexColors = true;
      c.defines = { LACE_NET_K: (JAB.net ?? 1.7).toFixed(2) };
      return c;
    });
    const jk = JAB.key ?? '';
    jabotMats = [lawn, jabotLace];
    // the shirt's opening behind the frills, its lawn where they part (on
    // the shirt, it does not swing with them)
    const shirt = cached(matCache, 'lawn-shirt', () => lawn.clone());
    body.add(new THREE.Mesh(geo('jabotShirt' + jk, () => gridSurface((u, v) => {
      const y = JAB_TOP + 0.004 - v * (JAB_LEN + 0.004), x = (u - 0.5) * 0.012;
      return new THREE.Vector3(x, y, profileAt(COAT, Math.min(1.53, y)).b + 0.0025 - x * x * 3);
    }, 4, 12, { shade: (u, v) => 0.42 * (0.7 + 0.3 * smooth(0, 0.1, v)) })), shirt));
    body.add(new THREE.Mesh(jabotFrills('jabotLawn3' + jk, 0, JAB.lw ?? 0.58, 10), lawn));
    body.add(new THREE.Mesh(jabotFrills('jabotLace3' + jk, (JAB.lw ?? 0.58) - 0.04, 1, 7), jabotLace));
  } else {
    const flare = o.scale > 1.04 ? 1.08 : 1;
    garment = shaded(cloth);
    body.add(new THREE.Mesh(A.drape ? drapeGeometry('cloak', cloakSeed, flare) : cloakGeometry(cloakSeed, flare), garment));
    // the cape on a material of its own, to swing from the shoulders (below);
    // one stand-in a cloth, so that figures alike still share baked meshes
    capeMat = cached(matCache, 'cape-' + garment.uuid, () => garment.clone());
    body.add(new THREE.Mesh(A.drape ? drapeGeometry('cape', cloakSeed) : capeGeometry(cloakSeed), capeMat));
  }

  // An uncovered head on a robed figure: a white stock round the throat,
  // and for a scholar the two starched bands of his gown falling from it.
  if (o.build === 'robe' && o.headwear === 'none') {
    // (not the jabot's 'lawn', which is shaded by its vertex colours: a
    // stock without them would have come out black after a coat was built)
    const lawn = cached(matCache, 'lawn-plain', () => new THREE.MeshPhysicalMaterial({
      color: 0xd6d0c2, roughness: 0.72, sheen: 0.8, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.5, side: THREE.DoubleSide,
    }));
    body.add(new THREE.Mesh(geo('stock', () => {
      const g = new THREE.CylinderGeometry(0.06, 0.07, 0.05, 28, 2, true);
      g.translate(0, 1.535, 0.004);
      return g;
    }), lawn));
    if (o.bands) {
      body.add(new THREE.Mesh(geo('bands-' + (A.drape ? cloakSeed : 0), () => {
        const parts = [];
        for (const side of [-1, 1]) {
          const g = gridSurface((u, v) => {
            const y = 1.515 - v * 0.115;
            const x = side * (0.004 + 0.018 * u + 0.006 * v * u + 0.003 * v);
            // lying on the cape's front, over the closure
            const z = (A.drape ? drapeFrontZ(cloakSeed, y) : capePoint(0, y, 0, 0).z) * Math.cos(x * 3) + 0.006 + 0.002 * Math.sin(u * Math.PI);
            return new THREE.Vector3(x, y, z);
          }, 4, 12, { uvScale: [0.2, 0.5] });
          parts.push(g);
        }
        return mergeGeometries(parts);
      }), lawn));
    }
  }

  // Trim: gilt or coloured edging down the front and around the hem.
  if (o.trim && o.build === 'robe') {
    let tm = o.trimMetal ? m.gold : fabric(o.trim, 'satin');
    if (A.drape) {
      // laid on the cloth, and moving with it. Gilt, it is a woven gold
      // galloon, not polished metal: as a smooth gold strip, lit by the
      // candles, it was a glowing ribbon round the cape.
      // (a gold-coloured silk trim is gold thread too, an older and duller
      // one: as satin it lit up the same glowing band)
      const hsl = new THREE.Color(o.trim).getHSL({});
      const goldHue = hsl.h > 0.07 && hsl.h < 0.16 && hsl.s > 0.4;
      const fl = o.scale > 1.04 ? 1.08 : 1, woven = !!o.trimMetal || goldHue;
      if (o.trimMetal) tm = galloonMaterial();
      else if (goldHue) {
        tm = cached(matCache, 'galloonOld', () => {
          const g = galloonMaterial().clone();
          g.color.setHex(0xa4823e);
          return g;
        });
      }
      robeTrim = cached(matCache, 'robeTrim-' + tm.uuid, () => tm.clone());
      capeTrim = cached(matCache, 'capeTrim-' + tm.uuid, () => tm.clone());
      body.add(new THREE.Mesh(drapeTrim(cloakSeed, fl, 'cloak', woven), robeTrim));
      body.add(new THREE.Mesh(drapeTrim(cloakSeed, fl, 'cape', woven), capeTrim));
    } else {
    const trim = new THREE.Mesh(geo('trim-' + cloakSeed, () => {
      const parts = [];
      const hem = [];
      for (let i = 0; i < 96; i++) hem.push(cloakPoint(i / 96, 0.008, cloakSeed).multiplyScalar(1.004));
      parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hem, true), 192, 0.011, 6, true));
      // round the cape's hem, just above its turned edge
      const capeEdge = [];
      for (let i = 0; i < 144; i++) {
        const t = (i / 144) * Math.PI * 2;
        const hy = capeHem(t);
        const q = capePoint(t, hy + 0.012, cloakSeed, 0.004);
        q.y += 0.01 * (folds(t, hy, cloakSeed + 2, 15) + 1);
        capeEdge.push(q);
      }
      parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(capeEdge, true), 288, 0.008, 6, true));
      // and down the cloak's front edges from beneath the cape
      for (const side of [-1, 1]) {
        const edge = [];
        for (let k = 0; k <= 24; k++) {
          const v = (k / 24) * 0.68;
          const u = (side > 0 ? 0.075 : -0.045) / (Math.PI * 2);
          edge.push(cloakPoint((u + 1) % 1, v, cloakSeed).multiplyScalar(1.008));
        }
        parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge), 64, 0.012, 6, false));
      }
      return mergeGeometries(parts.map((g) => g.toNonIndexed()));
    }), tm);
    body.add(trim);
    }
  }

  // The Marchese's clasp: a gilt wheel of five spokes closing the cape at
  // the throat, the arms of his house where the Order wears its Eye
  if (o.wheel && o.build === 'robe') {
    const clasp = new THREE.Mesh(geo('wheelClasp', () => wheelGeometry(0.05, { depth: 0.7, studs: 2 })), m.gold);
    clasp.position.set(0, 1.43, 0.176);
    clasp.rotation.x = -0.32;
    clasp.name = 'wheelClasp';
    body.add(clasp);
  }

  // Arms. The player's swing from the shoulder; ladies hold their hands
  // together at the waist; cloaked figures fold theirs in front.
  const arms = [];
  // (lace merged into the body below, its swing stepped as the merged mesh draws)
  const laceLater = [];
  if (o.arms) {
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.174, 1.39, -0.005);
      // the coat's own cloth, without the baked occlusion it carries in its
      // vertex colours (a sleeve has none: read as black, they left the
      // sleeves and cuffs far darker than the coat they were cut from)
      const coatMat = body.children[0].material;
      const wool = coatMat.vertexColors ? cached(matCache, 'sleeve-' + coatMat.uuid, () => {
        const c = cloneMat(coatMat);
        c.vertexColors = false;
        c.name = coatMat.name + '-sleeve';
        return c;
      }) : coatMat;
      const elbow = new THREE.Group();
      elbow.position.set(0, -0.26, 0.008);
      pivot.add(elbow);
      // and at the elbow a bone that turns half as far as the forearm, for
      // the sleeve over the joint (its turn taken from the forearm's each
      // time the figure's matrices are brought up to date, whoever set it)
      const elbowMid = new THREE.Group();
      elbowMid.position.copy(elbow.position);
      elbowMid.updateMatrix = function () {
        this.quaternion.slerpQuaternions(Q_ID, elbow.quaternion, 0.5);
        THREE.Object3D.prototype.updateMatrix.call(this);
      };
      pivot.add(elbowMid);
      pivot.userData.elbowMid = elbowMid;
      // the sleeve: one length of cloth from the sleeve head to the cuff,
      // skinned to the shoulder, the upper arm and the forearm (bound once
      // the figure is built, below)
      // (the sleeve carries its folds' occlusion in vertex colours of its
      // own, as the coat does; the cuff below has none)
      const sleeve = new THREE.SkinnedMesh(skinnedSleeveGeometry(s), cached(matCache, 'sleeveVC-' + coatMat.uuid, () => {
        const c = cloneMat(coatMat);
        c.vertexColors = true;
        c.name = coatMat.name + '-sleeve';
        // (the coat's crease map is drawn for cloth hanging from the
        // shoulders, its folds running down the tile: wound twice round the
        // arm they stood the sleeve in a corduroy of fine upright ribs. The
        // sleeve's folds are in its own shape; the map only breaks its
        // surface a little)
        const hook = c.onBeforeCompile;
        c.onBeforeCompile = (sh, r) => {
          hook.call(c, sh, r);
          if (sh.uniforms.uCrease) sh.uniforms.uCrease = { value: sh.uniforms.uCrease.value.clone().setY(0.07) };
        };
        return c;
      }));
      sleeve.frustumCulled = false;
      // the crook of the elbow gathers into folds as the arm bends
      sleeve.onBeforeRender = () => { sleeve.morphTargetInfluences[0] = Math.min(1, Math.max(0, -elbow.rotation.x / 1.5)); };
      pivot.add(sleeve);
      pivot.userData.sleeve = sleeve;
      // a deep turned-back cuff, flaring toward the elbow, edged in gold
      // and closed with three buttons on the outside of the arm
      elbow.add(new THREE.Mesh(geo('coatCuff', () => {
        const g = new THREE.LatheGeometry([[0.06, -0.245], [0.068, -0.24], [0.071, -0.2], [0.076, -0.16], [0.083, -0.128], [0.08, -0.122], [0.064, -0.13]]
          .map(([r, y]) => new THREE.Vector2(r, y)), 28);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i), z = p.getZ(i);
          // follow the forearm's forward lean; the cuff's top cut higher behind
          p.setZ(i, z + 0.012 + ((-y - 0.12) / 0.12) * 0.015);
          if (y > -0.14) p.setY(i, y + 0.012 * Math.max(0, -z / 0.08));
        }
        g.computeVertexNormals();
        return g;
      }), wool));
      // the galloon round the cuff, just below its rolled top edge, bent to
      // the cuff's lean as the cuff itself is
      const cuff = new THREE.Mesh(geo('cuffGalloon', () => {
        const pts = [], nrm = [];
        const y0 = -0.1375, r = 0.0812 + 0.0012;
        for (let k = 0; k <= 72; k++) {
          const a = (k / 72) * Math.PI * 2;
          const x = Math.cos(a) * r, z = Math.sin(a) * r;
          pts.push(new THREE.Vector3(x, y0 + 0.012 * Math.max(0, -z / 0.08), z + 0.012 + ((-y0 - 0.12) / 0.12) * 0.015));
          nrm.push(new THREE.Vector3(Math.cos(a), 0.12, Math.sin(a)).normalize());
        }
        return galloonBand(pts, nrm, 0.015);
      }), galloonMaterial());
      elbow.add(cuff);
      for (let k = 0; k < 3; k++) {
        const b = new THREE.Mesh(geo('cuffButton', () => new THREE.SphereGeometry(0.0075, 10, 8).scale(0.6, 1, 1)), m.gold);
        const y = -0.152 - k * 0.026;
        const r = 0.083 - (k * 0.026 + 0.024) * 0.12;
        b.position.set(s * r, y, 0.012 + ((-y - 0.12) / 0.12) * 0.015);
        elbow.add(b);
      }
      // the shirt's ruffle falling from under the cuff over the glove
      // in two tiers, gathered full and unevenly, the lower longer and
      // falling open over the back of the hand; the flutes wander and lean
      // on one another as they fall and the hem rolls out in a soft lip
      // (gathered straight and even, the two tiers read as paper fans;
      // deep, sharp-crested flutes whose hem rose and dipped with each one
      // ended every tier in a crown of sawtooth points across the room:
      // round crests between pinched hollows, shallower and gentler, end
      // it in soft scalloped lobes, as the ladies' engageantes do)
      const cuffLace = [];
      for (let k = 0; k < 2; k++) {
        const CLX = globalThis.__cuffLace || null;
        const lace = new THREE.Mesh(ruffleGeometry('cuffLace5-' + k + s + (CLX ? JSON.stringify(CLX) : ''), {
          r0: 0.04 + k * 0.002, r1: 0.056 + k * 0.006, h: 0.036 + k * 0.016, folds: 13 + k * 3, amp: 0.14, rep: 4 + k, droop: 0.3,
          seed: 0.7 + k * 2.3 + (s > 0 ? 1.4 : 0), irr: 0.35, hemv: 0.07, flare: 0.12, hollow: 0.3,
          twist: 0.3, curl: 0.05, gather: 0.55, wave: 0.0004, lobe: 1, ...(CLX || {}),
        }), laceMaterial(true));
        lace.position.set(0, -0.236 - k * 0.006, 0.027);
        elbow.add(lace);
        cuffLace.push(lace);
      }
      // (baked into the forearm's mesh with it: the band's place on the
      // forearm both swings the lace and is the ruffle's centre)
      const band = new THREE.Vector3(0, -0.236, 0.027);
      elbow.userData.lace = swingingLace(cuffLace, { len: 0.05, anchor: elbow, point: band, origin: band });
      // palm to the thigh, the thumb forward
      const hand = new THREE.Mesh(handRig(s), gloveHandMaterial(glove));
      hand.position.set(0, -0.27, 0.027);
      hand.rotation.y = s * (A.hands ? 1 : -1) * Math.PI / 2;
      elbow.add(hand);
      pivot.userData.elbow = elbow;
      // (kept whole, so the wrist can bend: gait.js)
      pivot.userData.hand = hand;
      // (out far enough that the hand hangs beside the coat's flared skirt:
      // nearer the body, the skirt swallowed it to the knuckles and what
      // showed of it read as a white mitten)
      pivot.rotation.z = s * 0.16;
      body.add(pivot);
      arms.push(pivot);
    }
  } else if (o.build === 'gown' && o.fold) {
    for (const s of [-1, 1]) {
      const pts = [[s * 0.11, 1.4, -0.012], [s * 0.168, 1.3, -0.02], [s * 0.185, 1.16, -0.025], [s * 0.19, 1.09, -0.012], [s * 0.15, 1.04, 0.08], [s * 0.065, 1.005, 0.165]];
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
      const tE = 0.5;
      // the silk falls in long soft folds down the outside of the upper arm,
      // is dragged in diagonal folds from the armpit, and is pushed up into
      // ridges in the crook of the elbow: puffed between sharp creases, and
      // fanning round the bend; over the point of the elbow it is drawn taut
      const t0 = curve.getTangentAt(0.4), t1 = curve.getTangentAt(0.7);
      const crookDir = t1.clone().sub(t0).normalize();
      const crookSide = new THREE.Vector3().crossVectors(curve.getTangentAt(0.5), crookDir).normalize();
      const pitDir = new THREE.Vector3(-s, -0.1, 0.25).normalize();
      const outDir = new THREE.Vector3(s, 0, -0.2).normalize();
      body.add(new THREE.Mesh(bentSleeveGeometry('gownSleeve4' + s, pts, (t, a, rad) => {
        const inner = rad.dot(crookDir), across = rad.dot(crookSide);
        const crook = Math.pow(Math.max(0, inner + 0.05) / 1.05, 1.6) * smooth(0.32, 0.47, t);
        // a few folds, unevenly spaced and of uneven depth, slanting round
        const ph = t * 100 + 5 * Math.sin(t * 31 + s) + 4.5 * across + 1.2 * across * across;
        const ridge = (Math.pow(Math.abs(Math.sin(ph)), 0.5) - 0.62) * (0.55 + 0.45 * Math.sin(ph * 0.5 + 1.3 + s));
        const pit = Math.pow(Math.max(0, rad.dot(pitDir) + 0.25) / 1.25, 1.4) * smooth(0.0, 0.04, t) * (1 - smooth(0.12, 0.32, t));
        const drag = Math.pow(Math.abs(Math.sin(Math.atan2(rad.dot(crookSide), rad.dot(pitDir)) * 3.5 - t * 70)), 0.6) - 0.6;
        const out = Math.max(0, rad.dot(outDir));
        // (and the silk worked down the arm and bunched above the elbow in
        // soft slanting ripples, all round but most in front: at a few
        // millimetres the folds above were lost in the satin's sheen, and
        // the sleeve read as a smooth tube)
        const wob = 0.5 * Math.sin(t * 23 + a * 1.3 + s) + 0.3 * Math.sin(t * 47 - a * 2.1 + 1.7);
        const bunch = smooth(0.2, 0.36, t) * (1 - smooth(0.44, 0.5, t)) * (0.45 + 0.55 * Math.max(0, inner + 0.3) / 1.3);
        return 0.048 - 0.006 * t
          + 0.0058 * (0.25 + out) * foldProfile(a * 5 + t * 9 + 0.8 * wob) * (0.4 + t)
          + 0.0036 * bunch * foldProfile((t - 0.36) * 150 + 2.6 * across + 1.3 * wob) * (0.8 + 0.2 * wob)
          + crook * (0.003 + 0.012 * ridge)
          - 0.0022 * Math.max(0, -inner) * smooth(0.3, 0.48, t)
          + pit * 0.0058 * drag;
      }, tE + 0.02, 48, 130), cloth));
      // the gloved forearm, straight from the elbow to the wrist
      const at = curve.getPointAt(tE), dir = curve.getTangentAt(tE);
      const fore = new THREE.Mesh(gloveArmGeometry(0.25), glove);
      orientHand(fore, at, new THREE.Vector3(...pts[5]).sub(at), new THREE.Vector3(s * 0.2, 1, 0.5));
      body.add(fore);
      // three tiers of lace falling from the elbow, longer behind
      const tiers = [];
      for (let k = 0; k < 3; k++) {
        const ruffle = new THREE.Mesh(ruffleGeometry('engageF3' + k, { r0: 0.041 + k * 0.0015, r1: 0.064 + k * 0.012, h: 0.06 + k * 0.022,
          ...ENGAGE(k), seed: k * 1.9 + 0.4 }), laceMaterial(true));
        tiers.push(ruffle);
        // (all three sewn to one band just inside the sleeve's mouth, so
        // that the lace comes from under the silk; stepped down the arm,
        // each tier's band showed through the one above as a glassy ring)
        ruffle.position.copy(at).addScaledVector(dir, -0.006 + k * 0.003);
        ruffle.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.clone().add(new THREE.Vector3(0, -0.6, -0.25)).normalize());
        body.add(ruffle);
      }
      laceLater.push(swingingLace(tiers, { len: 0.09, anchor: body, point: at.clone() }));
      const hand = new THREE.Mesh(handGeometry(0.45, s), gloveHandMaterial(glove));
      const wrist = new THREE.Vector3(...pts[5]);
      orientHand(hand, wrist.add(new THREE.Vector3(0, s * 0.004, 0)), new THREE.Vector3(-s * 0.7, -0.35, 0.55), new THREE.Vector3(s * 0.2, 1, 0.5));
      hand.scale.setScalar(0.88);
      body.add(hand);
    }
  } else if (o.fold) {
    // forearms emerging from the cloak, gloved hands folded at the waist
    for (const s of [-1, 1]) {
      const pts = [[s * 0.185, 1.3, 0.0], [s * 0.195, 1.13, 0.11], [s * 0.075, 1.035, 0.235]];
      const sl = new THREE.Mesh(foldedSleeveGeometry('fold' + s, pts, s), cloth);
      body.add(sl);
      if (A.drape) {
        // the wide sleeve's mouth: a rolled edge, and the dark inside of it
        const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
        const end = curve.getPointAt(1), dir = curve.getTangentAt(1);
        const lip = new THREE.Mesh(geo('sleeveLip', () => new THREE.TorusGeometry(0.0665, 0.0055, 8, 32)), cloth);
        lip.position.copy(end).addScaledVector(dir, -0.002);
        lip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
        body.add(lip);
        const inside = new THREE.Mesh(geo('sleeveInside', () => new THREE.CylinderGeometry(0.064, 0.06, 0.07, 24, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.035)),
          cached(matCache, 'sleeveInside', () => new THREE.MeshBasicMaterial({ color: 0x040202, side: THREE.BackSide })));
        inside.position.copy(end);
        inside.quaternion.copy(lip.quaternion);
        body.add(inside);
      }
      const hand = new THREE.Mesh(handGeometry(0.45, s), gloveHandMaterial(glove));
      orientHand(hand, new THREE.Vector3(s * 0.05, 1.03 + (s > 0 ? 0.012 : 0), 0.25 + (s > 0 ? 0.01 : 0)),
        new THREE.Vector3(-s * 0.85, -0.25, 0.25), new THREE.Vector3(0, 1, s > 0 ? 0.6 : 0.2));
      body.add(hand);
    }
  }

  // Legs for coat-wearers (the player): the realistic body's legs in
  // breeches, silk stockings and buckled shoes, one skinned mesh over the
  // joints (assets.js legsAsset), or, until it has loaded, jointed pieces.
  const legs = [];
  const LJ = o.build === 'coat' && A.legs ? A.legs.joints : null;
  const dims = LJ ? { thigh: LJ.thigh, shin: LJ.shin, ankle: LJ.ankle } : { thigh: THIGH, shin: SHIN, ankle: ANKLE };
  let legMesh = null;
  if (o.build === 'coat') {
    const breeches = fabric(0x0e0c10, 'wool');
    const bootMat = cached(matCache, 'boot', () => {
      const l = m.leather.clone();
      l.color = new THREE.Color(0x231a16);
      l.roughness = 0.6;
      return l;
    });
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * (LJ ? LJ.hipX : 0.095), dims.thigh + dims.shin + dims.ankle, 0);
      const knee = new THREE.Group();
      knee.position.y = -dims.thigh;
      pivot.add(knee);
      const ankle = new THREE.Group();
      ankle.position.y = -dims.shin;
      knee.add(ankle);
      if (!LJ) {
        pivot.add(new THREE.Mesh(thighGeometry(), breeches));
        knee.add(new THREE.Mesh(shinGeometry(), bootMat));
        ankle.add(new THREE.Mesh(footGeometry(), bootMat));
      }
      body.add(pivot);
      pivot.userData.knee = knee;
      pivot.userData.ankle = ankle;
      // the toes: a joint across the ball of the foot, on the sole, where
      // the shoe bends as the heel leaves the floor (gait.js)
      if (LJ) {
        const toe = new THREE.Group();
        toe.position.set(0, -dims.ankle, TOE_Z);
        ankle.add(toe);
        pivot.userData.toe = toe;
      }
      legs.push(pivot);
    }
    if (LJ) {
      const mats = legMaterials(breeches, m, LJ);
      // (the seat of the breeches, always under the coat's skirts, drawn in
      // a little: skinned whole to the thigh, it swung up and back with a
      // leg drawn behind into the coat's close-cut waist, where the skirt
      // cannot be pushed out of its way, and broke through it)
      const hipY = dims.thigh + dims.shin + dims.ankle;
      const legGeo = geo(globalThis.__fullSeat ? 'legsFull' : 'legsSeat', () => {
        const g = A.legs.geometry.clone();
        const p = g.attributes.position;
        const k = globalThis.__fullSeat ? 0 : globalThis.__seatK ?? 0.4;
        for (let i = 0; i < p.count; i++) {
          const z = p.getZ(i);
          if (z >= 0) continue;
          const f = k * smooth(hipY - 0.16, hipY - 0.02, p.getY(i));
          p.setZ(i, z * (1 - f));
        }
        // the shoe's fore part and the foot in it go with the toes, the
        // crease drawn over the ball a few fingers wide (the buckle, over
        // the instep, stays behind it on the foot)
        const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
        for (let i = 0; i < p.count; i++) {
          if (p.getY(i) > 0.12) continue;
          const side = p.getX(i) > 0 ? 0 : 1, ank = side ? 6 : 3, toe = 7 + side;
          const t = smooth(TOE_Z - 0.03, TOE_Z + 0.03, p.getZ(i));
          if (t <= 0) continue;
          let j = -1, free = -1, least = -1;
          for (let c = 0; c < 4; c++) {
            const b = si.getComponent(i, c), w = sw.getComponent(i, c);
            if (b === ank && w > 0) j = c;
            else if (w === 0 && free < 0) free = c;
            else if (least < 0 || w < sw.getComponent(i, least)) least = c;
          }
          if (j < 0) continue;
          if (free < 0) {
            // (no free slot: the least of the others goes to the foot)
            sw.setComponent(i, j, sw.getComponent(i, j) + sw.getComponent(i, least));
            free = least;
          }
          const w = sw.getComponent(i, j) * t;
          sw.setComponent(i, j, sw.getComponent(i, j) - w);
          si.setComponent(i, free, toe);
          sw.setComponent(i, free, w);
        }
        g.computeBoundingSphere();
        return g;
      });
      legMesh = new THREE.SkinnedMesh(legGeo, A.legs.parts.map((p) => mats[p] || breeches));
      legMesh.frustumCulled = false;
      body.add(legMesh);
      // a gilt buckle on each shoe, over the instep, and a smaller one on the
      // outside of each knee band, each riding on its bone
      // (worn pinchbeck, rubbed and a little dull: a polished mirror frame
      // this small flares in the bloom into a white glyph)
      const buckleMat = cached(matCache, 'buckle', () => { const c = m.gold.clone(); c.color.set(0x8f7034); c.roughness = 0.42; c.envMapIntensity = 0.6; return c; });
      for (const b of A.legs.buckles) {
        const leg = legs.find((l) => Math.sign(l.position.x) === b.side);
        const { knee, ankle } = leg.userData;
        const at = (p, n, bone, origin, long, w, h) => {
          const N = new THREE.Vector3().fromArray(n).normalize();
          const X = long.clone().addScaledVector(N, -long.dot(N)).normalize();
          const Y = new THREE.Vector3().crossVectors(N, X);
          const g = new THREE.Mesh(buckleGeometry(w, h), buckleMat);
          g.matrixAutoUpdate = true;
          g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, N));
          g.position.fromArray(p).sub(origin).addScaledVector(N, 0.0015);
          bone.add(g);
        };
        const hx = b.side * LJ.hipX;
        at(b.shoe, b.shoeN, ankle, new THREE.Vector3(hx, LJ.ankle, 0), new THREE.Vector3(1, 0, 0), 0.036, 0.027);
        at(b.knee, b.kneeN, knee, new THREE.Vector3(hx, LJ.ankle + LJ.shin, 0), new THREE.Vector3(0, 0, 1), 0.02, 0.014);
      }
    }
  }

  // Head
  const head = new THREE.Group();
  head.position.set(0, 1.64, 0.01);
  body.add(head);
  const shadowSkin = coifSilk();
  const hooded = o.headwear === 'hood';
  const veiled = o.headwear === 'tricorn' && o.build !== 'coat'; // silk zendale under the hat
  // what the head wears hangs from the old skull's centre; the sculpted
  // head sits further forward over the neck, its crown a little lower
  const dress = new THREE.Group();
  head.add(dress);
  let human = null, wig = null, jaw = null, bagPivot = null;
  // things hung from the head that swing: [pivot, swing options, finish]
  const swingers = [];
  if (H) {
    // the jaw turns about the hinge in front of the ear (assets.js
    // jawWeight); only a face whose lips are bare is seen to speak
    jaw = new THREE.Object3D();
    jaw.position.fromArray(JAW_PIVOT);
    head.add(jaw);
    let hg = o.build === 'gown' ? gownFit(H) : o.arms && o.build === 'coat' ? coatFit(H) : H.geometry;
    if (o.age) hg = agedFace(H, hg, o.age);
    // a face whose lips are seen can smile
    if (HALF_MASKS.has(o.mask) || o.mask === 'none') hg = withFace(hg, H);
    human = new THREE.SkinnedMesh(hg, humanSkin(H, o.skin, hooded || veiled ? null : o.hair, hooded, o.age || 0, o.mask !== 'none' && MASK_KIND[o.mask] ? o.mask : null, o.build === 'gown', !hooded && !veiled));
    human.castShadow = true;
    body.add(human);
    // an old bare face's brows, hair by hair
    if (o.age && o.face) head.add(new THREE.Mesh(browHairs(H, 7, hg), browMaterial()));
    const [dy, dz, k] = H.key === 'f' ? [-0.004, 0.034, 1.0] : [-0.004, 0.032, 1.0];
    dress.position.set(0, dy, dz);
    dress.scale.setScalar(k);
  } else {
    head.add(new THREE.Mesh(skullGeometry(), hooded || veiled ? shadowSkin : skin));
  }
  if (!H && !hooded && !veiled && o.build !== 'gown') {
    head.add(new THREE.Mesh(geo('neck', () => new THREE.CylinderGeometry(0.046, 0.054, 0.15, 20).translate(0, -0.14, -0.012)), skin));
  }
  if (!hooded && !veiled) {
    const hairMat = hairMaterial(o.hair);
    const swept = o.build === 'gown' || o.headwear === 'bun';
    if (H) {
      wig = new THREE.Mesh(H.hair, wigMaterials(H, o.hair));
      head.add(wig);
    } else {
      dress.add(new THREE.Mesh(hairGeometry(swept ? 'swept' : 'short'), hairShellMaterial(o.hair)));
      dress.add(new THREE.Mesh(sideCurls(swept ? 'swept' : 'short'), hairMat));
    }
    if (swept) {
      // a chignon: a coil of hair pinned high at the back
      const bun = H ? null : new THREE.Mesh(geo('chignon', () => {
        const pts = [];
        for (let i = 0; i <= 80; i++) {
          const t = i / 80;
          const a = t * Math.PI * 4.2;
          const r = 0.042 * (1 - t * 0.62);
          pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, t * 0.035));
        }
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.017, 10, false);
      }), hairMat);
      if (bun) {
        bun.position.set(0, 0.07, -0.098);
        bun.rotation.set(-0.5, Math.PI, 0);
        dress.add(bun);
      }
      if (o.build === 'gown') {
        // pearl drops on gilt wires through the lobes, free to swing: they
        // settle plumb, and every turn and nod of the head sets them going
        for (const side of [-1, 1]) {
          const ear = new THREE.Group();
          ear.position.set(side * 0.0805, -0.039, -0.002);
          dress.add(ear);
          const cap = new THREE.Mesh(geo('earCap', () => mergeGeometries([
            new THREE.CylinderGeometry(0.00045, 0.00045, 0.0028, 5).translate(0, -0.0014, 0),
            new THREE.SphereGeometry(0.0024, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1).translate(0, -0.0036, 0),
          ])), m.gold);
          ear.add(cap);
          const drop = new THREE.Mesh(geo('earDrop', () => new THREE.SphereGeometry(0.0075, 12, 10).scale(1, 1.3, 1)), pearlMaterial());
          drop.position.set(0, -0.0128, 0);
          ear.add(drop);
          swingers.push([ear, { mode: 'hang', len: 0.013, damping: 0.11 }]);
        }
      }
      const pin = new THREE.Mesh(geo('hairpin', () => new THREE.SphereGeometry(0.008, 10, 8)), pearlMaterial());
      for (let i = 0; i < 5; i++) {
        const pp = pin.clone();
        const a = -0.9 + i * 0.45;
        pp.position.set(Math.sin(a) * 0.05, 0.07 + Math.cos(a) * 0.05 - 0.02, -0.105 - Math.cos(a) * 0.01);
        dress.add(pp);
      }
    } else {
      // the hair gathered at the nape into a black silk bag, tied with a bow
      // (the ribbon of the masks' ties: a glossy satin pillow under two
      // squashed balls read as a black plastic toy)
      const silk = blackRibbon();
      const bag = new THREE.Mesh(geo('hairBag5', () => {
        // a square pillow of silk, drawn in at the top on its string where
        // the hair enters, the gathers running down into it and dying out
        const g = new THREE.SphereGeometry(1, 48, 28);
        const p = g.attributes.position;
        const sq = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.5);
        for (let i = 0; i < p.count; i++) {
          const x = sq(p.getX(i)), y = sq(p.getY(i)), z = p.getZ(i);
          const w = 0.62 + 0.38 * smooth(0.9, -0.3, y);
          // the gathers: soft flutes across the width, deepest under the
          // string, a little uneven, as drawn-up silk lies
          const gk = smooth(-0.35, 0.85, y);
          const fl = Math.sin(x * 21 + 0.6 * Math.sin(x * 7)) * 0.5 + 0.5;
          const zz = z * (1 - 0.35 * Math.abs(y)) * (1 + 0.3 * gk * (fl - 0.45));
          p.setXYZ(i, x * 0.043 * w * (1 - 0.06 * gk * fl), y * 0.04, zz * 0.014);
        }
        g.computeVertexNormals();
        // hung from its string under the bow and laid back over the coat's
        // collar, as a bag lies on the shoulders (hung plumb it fell inside
        // the standing collar, and only the bow showed above it)
        g.translate(0, -0.04, 0);
        g.rotateX(0.25);
        return g.translate(0, -0.054, -0.126);
      }), silk);
      // (hung from the bow, free to swing: gait.js swings it)
      bagPivot = new THREE.Group();
      bagPivot.position.set(0, -0.05, -0.104);
      dress.add(bagPivot);
      const hang = (m) => { m.position.sub(bagPivot.position); bagPivot.add(m); };
      hang(bag);
      // the bow over the string: two loops of a broad ribbon folded back on
      // themselves either side of its knot
      const bow = new THREE.Mesh(geo('bagBow2', () => {
        const parts = [];
        bowLoops(new THREE.Vector3(0, 0, 0), 2.2, (pts, side, nrm, width) => parts.push(ribbonStrip(pts, side, nrm, width)));
        const kn = new THREE.SphereGeometry(0.0055 * 2.1, 16, 12).scale(0.9, 1.05, 0.7).translate(0, 0, -0.0035 * 2);
        const m = mergeGeometries(parts.map((g) => g.toNonIndexed()).concat([kn.toNonIndexed()]));
        m.computeBoundingSphere();
        return m;
      }), silk);
      bow.position.set(0, -0.05, -0.12);
      hang(bow);
    }
  }
  if (hooded) {
    // (in the head's frame, the hood is hung 15 mm above its origin and
    // the masks 4 mm: the mask's back is 1.2 mm off the face's relief)
    const mk = MASK_KIND[o.mask];
    let clear = null;
    if (mk === 'full' || mk === 'bauta') {
      const { top, bottom, w } = maskSpan(mk);
      const [gap, K] = globalThis.__hoodClear ?? [0.008, 0.8];
      clear = { key: o.mask + (H ? '-' + H.key : ''), z: (x, y) => {
        const ym = y + 0.011, yc = Math.min(top, Math.max(bottom, ym)), wc = w(yc);
        const xc = Math.max(-wc, Math.min(wc, x));
        const e = Math.max(Math.abs(x) - wc, bottom - ym, ym - top);
        return faceRelief(xc, yc, o.mask, H) + 0.0012 - gap + K * Math.max(0, e);
      } };
    }
    const hood = new THREE.Mesh(hoodGeometry(0.15, 0.045, 'hood', clear), fabric(o.hoodColor || o.robe, 'velvet'));
    hood.position.set(0, 0.015, 0);
    dress.add(hood);
    const inner = new THREE.Mesh(geo('hoodInner', () => {
      const g = new THREE.SphereGeometry(0.14, 20, 14);
      g.scale(0.86, 1.12, 1.02);
      g.translate(0, 0.01, -0.02);
      return g;
    }), hoodLining(o.hoodColor || o.robe));
    dress.add(inner);
  }
  if (veiled) {
    // (a soft black silk, not the satin of the gowns: draped in folds, a
    // mirror-bright satin read as latex)
    const zsilk = cached(matCache, 'zendaleSilk', () => {
      const m = cloneMat(fabric(0x050405, 'satin'));
      m.roughness = 0.46; m.anisotropy = 0.45; m.specularIntensity = 0.55; m.envMapIntensity = 0.35;
      return m;
    });
    const z = new THREE.Mesh(hoodGeometry(0.126, 0, 'zendale-draped'), zsilk);
    z.position.set(0, 0.005, -0.004);
    dress.add(z);
  }
  if (o.headwear === 'tricorn') {
    const hatMat = cached(matCache, 'felt-' + (o.hatColor || 0x0a0a0c), () => new THREE.MeshPhysicalMaterial({
      color: o.hatColor || 0x0c0b0d, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(0x24222a), sheenRoughness: 0.5, side: THREE.DoubleSide,
    }));
    const hat = new THREE.Group();
    hat.add(new THREE.Mesh(tricornGeometry(), hatMat));
    hat.add(new THREE.Mesh(tricornTrim(), m.oldGold));
    // black silk cockade with a gilt button on the left flap
    const cockade = new THREE.Mesh(geo('cockade', () => {
      const g = new THREE.CylinderGeometry(0.026, 0.026, 0.006, 20);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const k = 1 + 0.12 * Math.sin(a * 14);
        p.setX(i, p.getX(i) * k);
        p.setZ(i, p.getZ(i) * k);
      }
      g.computeVertexNormals();
      g.rotateX(Math.PI / 2);
      return g;
    }), fabric(0x0a090b, 'satin'));
    const ca = Math.PI / 3;
    const cp = tricornPoint(ca, 0.8);
    cockade.position.set(cp.x * 1.02, cp.y - 0.008, cp.z * 1.02);
    cockade.lookAt(cp.x * 3, cp.y - 0.008, cp.z * 3);
    hat.add(cockade);
    const btn = new THREE.Mesh(geo('button', () => new THREE.SphereGeometry(0.0085, 10, 8)), m.gold);
    btn.position.copy(cockade.position).multiplyScalar(1.04);
    hat.add(btn);
    hat.position.set(0, 0.062, -0.008);
    hat.rotation.x = -0.06;
    if (veiled) hat.scale.setScalar(1.18);
    dress.add(hat);
  }
  if (o.headwear === 'crown' || o.halo) {
    const halo = new THREE.Group();
    const disc = new THREE.Mesh(geo('haloDisc', () => new THREE.TorusGeometry(0.3, 0.014, 8, 64)), m.gold);
    halo.add(disc);
    const ray = geo('ray', () => {
      const g = new THREE.ConeGeometry(0.02, 0.26, 4);
      g.scale(1, 1, 0.3);
      return g;
    });
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r = new THREE.Mesh(ray, m.gold);
      const len = i % 2 ? 0.75 : 1;
      r.scale.set(1, len, 1);
      r.position.set(Math.cos(a) * (0.32 + 0.13 * len), Math.sin(a) * (0.32 + 0.13 * len), 0);
      r.rotation.z = a - Math.PI / 2;
      halo.add(r);
    }
    halo.position.set(0, 0.05, -0.19);
    dress.add(halo);
  }

  // Eyes glinting in the dark behind the mask openings
  const lids = [];
  let eyeMat = null;
  const gz = { pitch: 0 };
  const lidMat = cached(matCache, 'lid-' + o.skin, () => new THREE.MeshStandardMaterial({
    color: new THREE.Color(o.skin ?? 0xd8b8a0).multiplyScalar(0.78), roughness: 0.55,
  }));
  if (o.mask !== 'sleeper') {
    const iris = Math.round((seed - 0.4) / 1.7) % IRISES.length;
    eyeMat = cached(matCache, 'eye-' + iris, () => {
      const m = new THREE.MeshPhysicalMaterial({
        map: eyeTexture(IRISES[iris]), roughness: 0.4, specularIntensity: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.6,
      });
      // An eye seen through a mask is in the mask's shade and its own
      // lid's: the room's light hardly reaches it and the upper lid and its
      // lashes throw a band of shadow across the top of it; only the wet
      // glint of a candle on its surface stays bright. Lit evenly, the
      // white of the eye shone out of the mask's holes like a painted doll's.
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uEyeShade = { value: new THREE.Vector2(globalThis.__eyeShade ?? 0.5, globalThis.__eyeLid ?? 0.65) };
        sh.vertexShader = 'varying float vEyeY;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vEyeY = position.y / 0.013;');
        sh.fragmentShader = 'varying float vEyeY;\nuniform vec2 uEyeShade;\n' + sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
  {
    float lidSh = smoothstep( -0.15, 0.5, vEyeY );
    reflectedLight.indirectDiffuse *= uEyeShade.x * ( 1.0 - 0.6 * lidSh );
    reflectedLight.directDiffuse *= 1.0 - uEyeShade.y * lidSh;
    reflectedLight.indirectSpecular *= 1.0 - 0.7 * lidSh;
  }`);
      };
      m.customProgramCacheKey = () => 'eye-shade';
      return m;
    });
    for (const side of [-1, 1]) {
      // the pole looks forward, so the iris and pupil are caps about it
      const eye = new THREE.Mesh(geo('eyeball2', () => new THREE.SphereGeometry(0.013, 28, 20).rotateX(Math.PI / 2)), eyeMat);
      eye.position.set(side * 0.034, 0.004, 0.084);
      head.add(eye);
      if (H) {
        // into the sculpt's sockets, under its own lids
        eye.position.fromArray(H.info.eyes[side > 0 ? 0 : 1]);
        eye.scale.setScalar(H.info.eyeR / 0.013);
        // and a lid that blinks: a shell of skin over the top of the eye,
        // drawn up out of sight under the sculpt's own lid when it is open
        const lid = new THREE.Mesh(geo('blinkLid', () => new THREE.SphereGeometry(0.0141, 24, 10, 0, Math.PI, 0, Math.PI / 2 + 0.6)), lidMat);
        lid.position.copy(eye.position);
        lid.scale.copy(eye.scale);
        lid.onBeforeRender = () => {
          // the upper lid rides down with a lowered gaze
          // (its edge keeps just over the top of the iris as that drops)
          const c = Math.max(blinkClosure(performance.now() / 1000, seed), THREE.MathUtils.clamp(0.07 - gz.pitch * (gz.pitch < 0 ? 1.2 : 0.25), 0, 0.5));
          lid.rotation.x = -1.35 * (1 - c);
          lid.updateMatrixWorld();
        };
        head.add(lid);
        lids.push(lid);
        continue;
      }
      // lids, so the eye shows as an almond and not a stare: the upper lid
      // over the top of the iris, the lower one at its rim
      const lid = new THREE.Mesh(geo('eyelids', () => mergeGeometries([
        new THREE.SphereGeometry(0.0137, 20, 8, 0, Math.PI, 0, Math.PI / 2 - 0.42),
        new THREE.SphereGeometry(0.0136, 20, 6, 0, Math.PI, Math.PI / 2 + 0.46, Math.PI / 2 - 0.46),
      ])), skin);
      lid.position.copy(eye.position);
      head.add(lid);
    }
  }

  // The mask
  const mask = new THREE.Mesh(maskGeometry(o.mask, H, !hooded && !veiled), maskMaterial(o.mask, H));
  mask.position.set(0, 0.004, 0.0);
  head.add(mask);
  if (H && HALF_MASKS.has(o.mask) && !hooded && !veiled) {
    // tied on behind, in black silk ribbon
    // (without the satin's grazing sheen: the band is seen edge-on round
    // the head, where the sheen lit the whole black ribbon a dull tan)
    const tie = new THREE.Mesh(maskRibbon(H), cached(matCache, 'maskTieBand', () => Object.assign(cloneMat(blackRibbon()), { sheen: 0 })));
    tie.position.copy(mask.position);
    head.add(tie);
    // its two ends, each a pendulum from the knot, a little out of step
    const kn = tie.geometry.userData.knot;
    if (kn) for (const sd of [-1, 1]) {
      const end = new THREE.Group();
      end.position.set(kn[0], kn[1] + mask.position.y, kn[2]);
      head.add(end);
      end.add(new THREE.Mesh(maskRibbonTail(sd), tie.material));
      swingers.push([end, { mode: 'hang', len: sd < 0 ? 0.034 : 0.04, damping: 0.14 }]);
    }
  }
  if (H) {
    // the sculpt is the face
  } else if (HALF_MASKS.has(o.mask) && !hooded && !veiled) {
    head.children[0].geometry = faceGeometry();
    head.children[0].material = cached(matCache, 'face-' + o.skin, () => {
      const f = withSkinScatter(skin.clone());
      f.map = faceTexture();
      f.vertexColors = true;
      return f;
    });
  } else if (HALF_MASKS.has(o.mask)) {
    // the half mask leaves the mouth and chin bare
    head.children[0].material = skin;
  }
  if (o.mask === 'feather') {
    // the barbs are finer than a pixel: blended rather than cut out, so the
    // plume reads as a soft white froth instead of a cut-paper fern
    const fm = cached(matCache, 'feather', () => featherFlutter(new THREE.MeshStandardMaterial({
      map: featherTexture(), color: 0xe6e6ec, transparent: true, depthWrite: false, alphaTest: 0.02, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.4,
      // (drawn a hair nearer than its own depth twin, never cut by it)
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    })));
    // each plume rises, arches back and droops at the tip, a little to one side
    const plume = geo('plume2', () => {
      const L = 0.42;
      const g = new THREE.PlaneGeometry(0.15, L, 2, 16);
      g.translate(0, L / 2, 0);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const k = p.getY(i) / L, x = p.getX(i);
        // the shaft bends back along an arc; the vanes cup round it
        const ang = k * 1.15;
        const y = Math.sin(ang) / 1.15 * L, z = -(1 - Math.cos(ang)) / 1.15 * L;
        p.setXYZ(i, x * (1 - k * 0.3) + k * k * k * 0.03, y, z - Math.abs(x) * 0.35 * (0.3 + k));
      }
      g.computeVertexNormals();
      return g;
    });
    // ...but the denser part of each plume still writes depth, so the depth
    // of field keeps it as sharp as the face it crowns
    const fd = cached(matCache, 'featherDepth', () => featherFlutter(new THREE.MeshBasicMaterial({
      map: featherTexture(), alphaTest: 0.22, colorWrite: false, side: THREE.DoubleSide,
    })));
    const rand = mulberry32(77);
    const plumes = [
      // [spread, tilt back, scale]
      [-0.5, 0.1, 1.0], [0.0, 0.2, 1.12], [0.5, 0.1, 0.98], [-0.25, -0.15, 0.8], [0.3, -0.12, 0.82], [0.85, 0.3, 0.7], [-0.85, 0.3, 0.7],
    ];
    // the quills set in one clasp: the spray bobs and lags as the head
    // moves, springing back, and each plume's tip stirs on its own
    const spray = new THREE.Group();
    spray.position.set(0.06, 0.055, 0.035);
    dress.add(spray);
    for (const [spread, tilt, sc] of plumes) {
      const f = new THREE.Mesh(plume, fm);
      f.rotation.set(-0.2 - tilt + (rand() - 0.5) * 0.08, 0.35 + spread * 0.25 + (rand() - 0.5) * 0.2, -0.15 - spread * 0.55);
      f.scale.setScalar(sc * (0.92 + rand() * 0.12));
      spray.add(f);
      const d = new THREE.Mesh(plume, fd);
      d.renderOrder = 1;
      d.rotation.copy(f.rotation);
      d.scale.copy(f.scale);
      spray.add(d);
    }
    swingers.push([spray, { mode: 'spring', len: 0.32, freq: 1.6, damping: 0.16, tip: [0, 0.2, 0] }, () => {
      // the plumes merged into one mesh and its depth twin; the clock that
      // stirs their tips is set by whichever draws first, so that the two
      // stir as one and the plume is not cut by its own depth
      bake(spray, new Set());
      for (const c of spray.children) {
        c.onBeforeRender = () => { FEATHER_T.value = charNow(); };
        // (the depth twin drawn after everything solid: sorted among it by
        // distance, it was drawn before the wig's loose locks where the
        // plume crossed the crown and hid them, leaving the bare combed
        // shell under the plume's haze, a frosted dome over the hair)
        if (c.material.colorWrite === false) c.renderOrder = 1;
      }
    }]);
  }
  if (o.mask === 'plague') {
    const beak = new THREE.Mesh(geo('beak', () => {
      const pts = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        pts.push(new THREE.Vector3(0, -0.04 - t * t * 0.09, 0.12 + t * 0.26));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      return gridSurface((u, v) => {
        const p = curve.getPointAt(v);
        const r = 0.034 * (1 - v * 0.92);
        const a = u * Math.PI * 2;
        return new THREE.Vector3(p.x + Math.sin(a) * r, p.y + Math.cos(a) * r * 0.9, p.z);
      }, 18, 16);
    }), cached(matCache, 'plagueLeather', () => new THREE.MeshPhysicalMaterial({ color: 0x3a2a1c, roughness: 0.6, clearcoat: 0.3 })));
    beak.position.z = faceRelief(0, -0.04, 'plague', H) - faceRelief(0, -0.04, 'plague');
    head.add(beak);
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(geo('lens', () => new THREE.CircleGeometry(0.019, 20)), cached(matCache, 'lens', () => new THREE.MeshPhysicalMaterial({ color: 0x1a2a20, roughness: 0.05, metalness: 0.2, transmission: 0, clearcoat: 1 })));
      lens.position.set(side * 0.034, 0.006, faceRelief(side * 0.034, 0.002, 'plague', H) + 0.006);
      head.add(lens);
      const ring = new THREE.Mesh(geo('lensRing', () => new THREE.TorusGeometry(0.02, 0.003, 6, 24)), m.brass);
      ring.position.copy(lens.position);
      head.add(ring);
    }
  }
  if (o.mask === 'scholar') {
    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(geo('specRim', () => new THREE.TorusGeometry(0.019, 0.0022, 6, 24)), m.brass);
      rim.position.set(side * 0.034, 0.004, faceRelief(side * 0.034, 0.002, 'scholar', H) + 0.012);
      head.add(rim);
    }
    const bridge = new THREE.Mesh(geo('specBridge', () => new THREE.TorusGeometry(0.012, 0.002, 4, 12, Math.PI)), m.brass);
    bridge.position.set(0, 0.006, faceRelief(0, 0.004, 'scholar', H) + 0.012);
    head.add(bridge);
  }

  if (o.staff) {
    const staff = new THREE.Group();
    const pole = new THREE.Mesh(geo('staff', () => new THREE.LatheGeometry([[0, 0], [0.024, 0], [0.018, 0.04], [0.016, 1.9], [0.024, 1.93], [0.016, 1.97], [0, 1.98]]
      .map(([r, y]) => new THREE.Vector2(r, y)), 10)), m.blackWood);
    staff.add(pole);
    const finial = new THREE.Mesh(geo('staffHead', () => {
      const eye = new THREE.TorusGeometry(0.06, 0.008, 6, 24);
      const pupil = new THREE.SphereGeometry(0.022, 12, 8);
      const spike = new THREE.ConeGeometry(0.012, 0.09, 8).translate(0, 0.105, 0);
      return mergeGeometries([eye.toNonIndexed(), pupil.toNonIndexed(), spike.toNonIndexed()]);
    }), o.staff === 'gold' ? m.gold : m.oldGold);
    finial.position.y = 2.05;
    staff.add(finial);
    staff.position.set(0.3, 0, 0.2);
    body.add(staff);
  }

  // Grounding shadow: about the feet or, under a skirt or a cloak, about
  // its hem, darkest just outside it where the cloth meets the floor and
  // fading over a hand's breadth or two. (A disc sized to the feet lay
  // wholly under a gown's panniers, and the ladies stood on the polished
  // marble as if pasted on it.)
  const hem = o.build === 'gown' ? [0.56, 0.46, 0.3] : o.build === 'robe' ? [0.45, 0.39, 0.26] : null;
  const blob = hem ? new THREE.Mesh(geo('hemShadow-' + hem.join(), () => {
    const g = new THREE.PlaneGeometry(2 * (hem[0] + hem[2]), 2 * (hem[1] + hem[2]));
    g.rotateX(-Math.PI / 2);
    return g;
  }), hemShadowMaterial(hem[0] / (hem[0] + hem[2])))
    : new THREE.Mesh(geo('blob', () => { const g = new THREE.PlaneGeometry(1.2, 1.2); g.rotateX(-Math.PI / 2); return g; }), m.blob);
  blob.position.y = 0.015;
  blob.renderOrder = 1;
  root.add(blob);

  // Collapse each rigid part (body, head) into one mesh per material: a
  // figure costs about a dozen draw calls instead of a hundred.
  bake(body, new Set([head, ...arms, ...legs, human, legMesh, ...neckWorn].filter(Boolean)));
  for (const { mat, attach } of laceLater) {
    const m = body.children.find((c) => c.material === mat);
    if (m) attach(m);
  }
  const neckSkins = [];
  for (const w of neckWorn) {
    const meshes = [];
    w.traverse((c) => { if (c.isMesh) meshes.push(c); });
    for (const c of meshes) neckSkins.push(neckSkinned(c, body, H));
  }
  // the garment's skirts get a material of their own that bends with the
  // figure's motion (see swayMaterial)
  const sway = {
    // (all at rest: a Vector4 starts with w = 1, which here would spread
    // the hem to twice its width until the cloth was first stepped)
    lag: { value: new THREE.Vector4(0, 0, 0, 0) },
    legs: { value: new THREE.Vector4(0, 0, o.build === 'coat' ? 1.3 : 0.7, 0) },
    ripple: { value: new THREE.Vector4(0, 0, 0, 0) },
    dyn: { value: new THREE.Vector4(0, 0, 0, 0) },
    vat: { value: noCloth() },
    vatInfo: { value: new THREE.Vector4(0, 0, 1, 1) },
    // a second baked stride, a run's, and how far toward it (a coat's)
    vatRun: { value: noCloth() },
    vatMix: { value: 0 },
    hip: { value: o.build === 'coat' ? 1.0 : o.build === 'gown' ? 1.02 : 1.15 },
    // a sleeved coat's body creased by the arms' swing (gait.js)
    arms: { value: new THREE.Vector3(0, 0, o.arms && o.build === 'coat' ? 0.007 : 0) },
    // the thighs the skirt rides over (gait.js fitThighs; none until set:
    // radius 0, not a Vector4's default w of 1)
    thighs: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },
  };
  const swayMat = swayMaterial(garment, sway);
  // a draped cloak's deep folds turn over as it swings: its cloth has two sides
  if (capeMat && A.drape) swayMat.side = THREE.DoubleSide;
  // and so does a draped gown's skirt, open in front
  if (o.build === 'gown' && gownDrape(Math.round(seed))) swayMat.side = THREE.DoubleSide;
  for (const c of body.children) if (c.isMesh && c.material === garment) c.material = swayMat;
  // the petticoat and robings swing with the robe
  for (const mat of [petticoat, robing, coatTrim, robeTrim]) {
    if (!mat) continue;
    const sm = swayMaterial(mat, sway);
    for (const c of body.children) if (c.isMesh && c.material === mat) c.material = sm;
  }
  // a robe's shoulder cape: still across the shoulders, its hem over the
  // folded arms swinging with a third of the cloak's momentum (it stands off
  // the cloak by only a few centimetres)
  if (capeMat) {
    const band = A.drape ? [1.4, 1.07, 0.35] : [1.4, 0.99, 0.35];
    const sm = swayMaterial(garment, sway, band);
    if (A.drape) sm.side = THREE.DoubleSide;
    for (const c of body.children) if (c.isMesh && c.material === capeMat) c.material = sm;
    if (capeTrim) {
      const st = swayMaterial(capeTrim, sway, band);
      for (const c of body.children) if (c.isMesh && c.material === capeTrim) c.material = st;
    }
  }
  // the jabot's frills are loose below their seam: they swing a little
  // with the coat's momentum and bob at each step, the more toward the foot
  // of the jabot (its hem a band set below it, so that the lowest flutes
  // move by about half what a cape's hem does)
  if (jabotMats && !globalThis.__jabStill) {
    for (const mat of jabotMats) {
      const sm = swayMaterial(mat, sway, globalThis.__jabBand ?? [1.49, 1.15, 0.3]);
      for (const c of body.children) if (c.isMesh && c.material === mat) c.material = sm;
    }
  }
  // (a mask that will be lifted away is kept whole, not merged into the head)
  // (the hair-bag swings on its own, one mesh hung from the head)
  if (bagPivot) {
    head.updateMatrixWorld(true);
    head.attach(bagPivot);
    bake(bagPivot, new Set());
    bagPivot.userData.rest = bagPivot.rotation.clone();
  }
  // (and whatever swings hangs from the head itself, not merged into it)
  head.updateMatrixWorld(true);
  for (const [p, so, finish] of swingers) {
    head.attach(p);
    if (finish) finish();
    swinging(p, p.children.filter((c) => c.isMesh), so);
  }
  bake(head, new Set([wig, bagPivot, ...lids, o.face ? mask : null, ...swingers.map((w) => w[0])].filter(Boolean)));
  const ch = { root, body, head, arms, legs, mask, sway, blob, jaw: null, opts: o, gaze: null, dims, bag: bagPivot };
  if (H && eyeMat) {
    const eyes = head.children.find((c) => c.isMesh && c.material === eyeMat);
    if (eyes) gazeEyes(eyes, eyeMat, H.info.eyes, seed, ch, gz);
  }
  for (const limb of [...arms, ...legs]) {
    const { elbow, knee, ankle, sleeve, elbowMid } = limb.userData;
    bake(limb, new Set([elbow || knee, sleeve, elbowMid].filter(Boolean)));
    if (elbow) bake(elbow, new Set([limb.userData.hand].filter(Boolean)));
    if (elbow && elbow.userData.lace) {
      const { mat, attach } = elbow.userData.lace;
      const m = elbow.children.find((c) => c.material === mat);
      if (m) attach(m);
    }
    if (knee) {
      bake(knee, new Set([ankle]));
      // (the toe joint is a bone of the skinned legs: merged away with the
      // ankle's meshes, it was left behind where the foot was bound, and
      // the fore part of each shoe stretched back to it from a lifted foot)
      bake(ankle, new Set([limb.userData.toe].filter(Boolean)));
    }
  }

  // A chandelier overhead throws a guest's outline on the floor: the gown or
  // cloak, the sleeves, the skull and whatever covers it. Eyes, buttons,
  // hands and the masks and hair lying inside that outline cast nothing, and
  // cost the shadow pass nothing. (The player, close to the lens, keeps all.)
  root.traverse((c) => {
    if (!c.isMesh || c === blob) return;
    if (o.build === 'coat') { c.castShadow = c.receiveShadow = true; return; }
    const g = c.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const r = g.boundingSphere.radius, tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    let inHead = false;
    for (let p = c.parent; p; p = p.parent) if (p === head) inHead = true;
    c.castShadow = inHead ? r >= 0.12 && tris < 10000 : r >= 0.2;
    // and everything takes the shadows that fall on it: a hood's over the
    // face, an arm's across the coat, a neighbour's across the gown
    c.receiveShadow = true;
  });
  root.scale.setScalar(o.scale);
  // The spine, for the player and those who walk: a chest above the waist that the walk turns
  // against the pelvis (gait.js), the shoulders swinging forward with the
  // arm that comes forward while the hips go the other way. The arms, the
  // head and the neck ride on it; the baked clothes above the waist are
  // skinned to the pelvis and the chest by height, the twist spread up the
  // back from the waist to under the arms, so the coat turns as cloth over
  // a body does and its skirts stay with the hips.
  let chest = null;
  const spined = [], clavs = [];
  // (and for the guests and guards who walk the halls: their arms are
  // baked into the body, so they are skinned to the spine with the rest)
  if ((o.arms && o.build === 'coat') || o.spine) {
    chest = new THREE.Group();
    chest.name = 'chest';
    chest.position.set(0, SPINE[0], 0);
    body.add(chest);
    root.updateMatrixWorld(true);
    chest.attach(head);
    for (const a of arms) chest.attach(a);
    // The shoulder girdle, for the figure whose arms swing free: a collar
    // bone each side from the top of the breastbone out to the point of the
    // shoulder, which carries the arm's socket. It rides forward as the arm
    // swings forward and back as it goes back, rises as the arm is lifted
    // and with the breath (gait.js shoulders()); the coat's shoulders and
    // the sleeve heads are skinned to it, so the shoulder line moves with
    // the arm rather than standing square and still over a swinging one.
    // (The arm hangs from the chest still, its socket set where the collar
    // bone carries it: its swing is the arm's own.)
    if (o.arms) {
      for (const a of arms) {
        const s = Math.sign(a.position.x);
        const clav = new THREE.Group();
        clav.name = 'clavicle';
        clav.position.set(s * CLAV[0], CLAV[1] - SPINE[0], CLAV[2]);
        chest.add(clav);
        clav.userData.off = a.position.clone().sub(clav.position);
        a.userData.clav = clav;
        clavs.push(clav);
      }
    }
    for (const c of [...body.children]) {
      if (!c.isMesh || c.isSkinnedMesh || c === blob) continue;
      const pos = c.geometry.attributes.position;
      let top = -Infinity;
      for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getY(i));
      if (top <= SPINE[0]) continue;
      // (the bake left these in the body's own frame; figures dressed alike
      // share their baked clothes, and so share the skinned copy too)
      const cache = clavs.length ? clavGeoCache : spineGeoCache;
      let g = cache.get(c.geometry);
      if (!g) {
        g = c.geometry.clone();
        const si = new Uint16Array(pos.count * 4), sw = new Float32Array(pos.count * 4);
        for (let i = 0; i < pos.count; i++) {
          const w = smooth(SPINE[0], SPINE[1], pos.getY(i));
          // (with collar bones: the shoulder, from the side of the neck out
          // over the point and down round the armhole, every layer alike,
          // the coat, its trimmings, the waistcoat under it; the right
          // collar bone is the third bone, the left the fourth)
          const x = pos.getX(i), wc = clavs.length ? clavWeight(x, pos.getY(i)) : 0;
          si[i * 4 + 1] = 1;
          if (clavs.length) si[i * 4 + 2] = x < 0 ? 2 : 3;
          sw[i * 4] = (1 - w) * (1 - wc); sw[i * 4 + 1] = w * (1 - wc); sw[i * 4 + 2] = wc;
        }
        g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
        g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
        cache.set(c.geometry, g);
      }
      const sk = new THREE.SkinnedMesh(g, c.material);
      sk.name = c.name;
      // (a guest's turns of the chest are small: the rest pose's bounds
      // serve for culling; the player, close to the lens, is never culled)
      sk.frustumCulled = !o.arms;
      sk.castShadow = c.castShadow; sk.receiveShadow = c.receiveShadow;
      body.remove(c);
      body.add(sk);
      spined.push(sk);
    }
    root.updateMatrixWorld(true);
    // (one skeleton for them all: its bones are read once a frame)
    const skel = new THREE.Skeleton(clavs.length ? [body, chest, ...clavs] : [body, chest]);
    for (const sk of spined) sk.bind(skel);
  }
  const trunk = chest || body;
  for (const arm of arms) {
    // the sleeve's head with the body, the rest with the arm's two bones and
    // the half-turned one at the elbow
    const { sleeve, elbow } = arm.userData;
    if (!sleeve) continue;
    // a bone at the shoulder joint turned half as far as the arm, beside it
    // (its place and turn taken from the arm's whenever the matrices update)
    const shoulderMid = new THREE.Group();
    shoulderMid.updateMatrix = function () {
      this.position.copy(arm.position);
      this.quaternion.slerpQuaternions(Q_ID, arm.quaternion, 0.5);
      THREE.Object3D.prototype.updateMatrix.call(this);
    };
    arm.parent.add(shoulderMid);
    arm.userData.shoulderMid = shoulderMid;
    root.updateMatrixWorld(true);
    sleeve.bind(new THREE.Skeleton([arm.userData.clav || trunk, arm, elbow, arm.userData.elbowMid, shoulderMid]));
  }
  if (legMesh) {
    // the pelvis, then each leg's thigh, shin and foot, left (+x) first
    root.updateMatrixWorld(true);
    const L = legs.find((l) => l.position.x > 0), R = legs.find((l) => l.position.x < 0);
    legMesh.bind(new THREE.Skeleton([body, L, L.userData.knee, L.userData.ankle, R, R.userData.knee, R.userData.ankle, L.userData.toe, R.userData.toe]));
  }
  if (human) {
    // the body, the head and the jaw, and between the body and the head
    // the neck, turned and bent half as far as the head whenever it is
    // drawn (assets.js humanGeometry)
    const neck = new THREE.Object3D();
    neck.name = 'neck';
    neck.position.copy(head.position);
    head.parent.add(neck);
    neck.updateMatrix = function () {
      this.position.copy(head.position);
      this.quaternion.identity().slerp(head.quaternion, 0.5);
      THREE.Object3D.prototype.updateMatrix.call(this);
    };
    ch.neck = neck;
    root.updateMatrixWorld(true);
    if (chest) for (const sk of [human, ...neckSkins]) sk.geometry = waisted(sk.geometry);
    human.bind(new THREE.Skeleton(chest ? [trunk, head, jaw, neck, body] : [trunk, head, jaw, neck]));
    for (const sk of neckSkins) sk.bind(human.skeleton);
    human.castShadow = true;
  }
  const speaks = !!jaw && (HALF_MASKS.has(o.mask) || o.mask === 'none');
  ch.jaw = speaks ? jaw : null;
  ch.face = speaks && human.morphTargetInfluences ? human : null;
  ch.chest = chest;
  // Every bone the skinned parts are bound to must hang from the figure: a
  // bone cut loose (merged away with the meshes round it) stays where the
  // figure was built, and drags its share of the skin back there.
  root.traverse((c) => {
    if (!c.isSkinnedMesh) return;
    for (const b of c.skeleton.bones) {
      let p = b;
      while (p && p !== root) p = p.parent;
      if (!p) console.error('rig: a bone of ' + (c.name || 'a skinned part') + ' (' + (b.name || b.type) + ') is not on the figure');
    }
  });
  return ch;
}
