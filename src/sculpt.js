// Sculpted statuary built from signed distance fields and polygonised with
// marching cubes: the Order's gilded owl, perched on a branch, with carved
// facial discs, ear tufts, folded wings and rows of overlapping feathers.
// The cavities are darkened with a bronze patina baked into vertex colours.
import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';

const cache = new Map();

// ---- SDF toolkit (metres)
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
function ellipsoid(px, py, pz, rx, ry, rz) {
  const k0 = len3(px / rx, py / ry, pz / rz);
  const k1 = len3(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
function capsule(px, py, pz, ax, ay, az, bx, by, bz, ra, rb = ra) {
  const pax = px - ax, pay = py - ay, paz = pz - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
  return len3(pax - bax * h, pay - bay * h, paz - baz * h) - (ra + (rb - ra) * h);
}
const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a, b, k) => -smin(-a, -b, k);
const fract = (x) => x - Math.floor(x);
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Overlapping scalloped feather rows: a sawtooth that rises toward each
// feather's rounded lower edge.
function feathers(x, y, w, h) {
  const row = Math.floor(y / h);
  const v = y / h + 0.32 * Math.cos(Math.PI * 2 * (x / w + 0.5 * row));
  return fract(v);
}

function owlSDF(x, y, z) {
  const ax = Math.abs(x);
  // body and head
  let d = ellipsoid(x, y - 0.2, z - 0.005 * (y < 0.2 ? 1 : 0), 0.108, 0.15, 0.098);
  d = smin(d, ellipsoid(x, y - 0.17, z - 0.03, 0.095, 0.1, 0.08), 0.04); // full breast
  const head = ellipsoid(x, y - 0.365, z - 0.004, 0.098, 0.083, 0.088);
  d = smin(d, head, 0.045);
  // ear tufts
  const tuft = ellipsoid(ax - 0.07, y - 0.435, z + 0.005, 0.02, 0.042, 0.015);
  d = smin(d, tuft, 0.025);
  // facial discs: hollows around the eyes, a ruff around them
  d = smax(d, -(len3(ax - 0.042, y - 0.372, z - 0.112) - 0.046), 0.016);
  d = smin(d, len3(ax - 0.041, y - 0.373, z - 0.068) - 0.027, 0.006); // eyeballs
  d = smax(d, -(len3(ax - 0.039, y - 0.373, z - 0.099) - 0.009), 0.003); // pupils
  d = smin(d, capsule(ax, y, z, 0.066, 0.41, 0.068, 0.008, 0.392, 0.096, 0.005, 0.004), 0.02); // brow
  d = smin(d, capsule(x, y, z, 0, 0.38, 0.098, 0, 0.334, 0.108, 0.013, 0.004), 0.008); // beak
  // folded wings, a crease where they meet the body
  const wy = y - 0.2;
  const wing = ellipsoid(ax - 0.094 + wy * 0.08, wy, z + 0.012, 0.042, 0.142, 0.084);
  d = smin(d, wing, 0.008);
  // tail
  d = smin(d, ellipsoid(x, y - 0.075, z + 0.078, 0.05, 0.06, 0.026), 0.02);
  // branch and talons
  const bark = 0.003 * Math.sin(x * 90 + Math.sin(z * 60) * 2) + 0.002 * Math.sin(Math.atan2(y - 0.032, z - 0.015) * 7 + x * 30);
  d = Math.min(d, capsule(x, y + 0.006 * Math.sin(x * 14), z, -0.16, 0.035, 0.02, 0.17, 0.028, 0.01, 0.022, 0.017) - bark);
  for (const s of [-1, 1]) {
    for (const t of [-1, 0, 1]) {
      const fx = s * 0.045 + t * 0.016;
      d = smin(d, capsule(x, y, z, fx, 0.085, 0.045, fx + t * 0.006, 0.06, 0.06, 0.009, 0.006), 0.01);
      d = smin(d, capsule(x, y, z, fx + t * 0.006, 0.06, 0.06, fx + t * 0.008, 0.035, 0.05, 0.006, 0.003), 0.004);
    }
  }
  // carved plumage
  if (y > 0.07 && y < 0.44) {
    const front = smooth(0.0, 0.05, z) * (1 - smooth(0.3, 0.33, y)) * smooth(0.08, 0.11, y);
    const onWing = smooth(0.055, 0.085, ax) * (1 - smooth(0.3, 0.34, y));
    const crown = smooth(0.4, 0.44, y + z * 0.4) * (1 - smooth(0.06, 0.1, z));
    let f = 0;
    if (front > 0) f += front * feathers(x, y, 0.036, 0.027);
    if (onWing > 0) f += onWing * (y < 0.16 ? feathers(z, y * 0.5, 0.026, 0.024) : feathers(z, y, 0.032, 0.026));
    if (crown > 0) f += crown * feathers(x, -z, 0.028, 0.02) * 0.6;
    d -= 0.0034 * f;
  }
  return d;
}

function polygonise(sdf, { res, min, max }) {
  const size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const mc = new MarchingCubes(res, new THREE.MeshBasicMaterial(), false, false, 400000);
  mc.isolation = 0;
  const half = res / 2;
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2, cz = (min[2] + max[2]) / 2;
  const k = size / 2 / 0.9; // leave a margin inside the cube
  for (let iz = 0; iz < res; iz++) {
    for (let iy = 0; iy < res; iy++) {
      for (let ix = 0; ix < res; ix++) {
        const x = cx + ((ix - half) / half) * k, y = cy + ((iy - half) / half) * k, z = cz + ((iz - half) / half) * k;
        const out = x < min[0] || y < min[1] || z < min[2] || x > max[0] || y > max[1] || z > max[2];
        mc.field[ix + iy * res + iz * res * res] = out ? -1 : -sdf(x, y, z) * 100;
      }
    }
  }
  mc.update();
  const n = mc.count;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = cx + mc.positionArray[i * 3] * k;
    pos[i * 3 + 1] = cy + mc.positionArray[i * 3 + 1] * k;
    pos[i * 3 + 2] = cz + mc.positionArray[i * 3 + 2] * k;
  }
  mc.geometry.dispose();
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g = mergeVertices(g, 1e-5);
  g.computeVertexNormals();
  return g;
}

// Bronze in the hollows, burnished gold on the high points.
function patina(g, sdf, depth = 0.012) {
  const p = g.attributes.position, nrm = g.attributes.normal;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
    let occ = 0;
    for (let s = 1; s <= 3; s++) {
      const t = (depth * s) / 3;
      occ += (t - Math.max(0, sdf(x + nx * t, y + ny * t, z + nz * t))) / t / s;
    }
    const a = Math.min(1, Math.max(0, 1 - occ * 1.2));
    col[i * 3] = 0.3 + 0.7 * a;
    col[i * 3 + 1] = 0.2 + 0.8 * a;
    col[i * 3 + 2] = 0.1 + 0.9 * a;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

// A recumbent effigy for a tomb lid: a noble in a belted robe, crowned,
// head on a tasselled cushion, hands joined in prayer over the hilt of a
// sword, feet upright. Lies along +z (head at -z), resting on y = 0. The head
// is sculpted on its own finer grid so the face survives polygonisation.
function roundBox(px, py, pz, bx, by, bz, r) {
  const qx = Math.abs(px) - bx + r, qy = Math.abs(py) - by + r, qz = Math.abs(pz) - bz + r;
  return len3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
}
function effigyHeadSDF(x, y, z) {
  const ax = Math.abs(x);
  // skull, face up; the jaw toward the feet
  let d = ellipsoid(x, y - 0.14, z + 0.755, 0.078, 0.09, 0.1);
  d = smin(d, ellipsoid(x, y - 0.158, z + 0.678, 0.05, 0.056, 0.042), 0.03);
  // brow, closed eyes in their sockets, cheekbones
  d = smin(d, capsule(ax, y, z, 0.04, 0.212, -0.744, 0.0, 0.222, -0.748, 0.011), 0.012);
  d = smax(d, -(len3(ax - 0.03, y - 0.236, z + 0.724) - 0.018), 0.008);
  d = smin(d, ellipsoid(ax - 0.03, y - 0.214, z + 0.723, 0.015, 0.008, 0.011), 0.004);
  d = smin(d, ellipsoid(ax - 0.042, y - 0.2, z + 0.703, 0.019, 0.02, 0.024), 0.02);
  // nose, mouth, chin
  d = smin(d, capsule(x, y, z, 0, 0.228, -0.738, 0, 0.247, -0.703, 0.006, 0.011), 0.01);
  d = smax(d, -capsule(x, y, z, -0.017, 0.222, -0.682, 0.017, 0.222, -0.682, 0.0028), 0.003);
  d = smin(d, ellipsoid(x, y - 0.205, z + 0.662, 0.022, 0.018, 0.016), 0.012);
  // hair to the shoulders, combed in strands
  const hair = ellipsoid(ax - 0.055, y - 0.13, z + 0.73, 0.034, 0.072, 0.085);
  d = smin(d, hair - 0.0025 * Math.abs(Math.sin(y * 260 + z * 90)), 0.02);
  // a coronet with fleurons about the brow
  const ex = x / 0.074, ey = (y - 0.14) / 0.086;
  const ring = Math.sqrt(ex * ex + ey * ey) * 0.08;
  d = Math.min(d, Math.max(Math.abs(ring - 0.081) - 0.007, Math.abs(z + 0.79) - 0.017));
  for (let i = 0; i < 7; i++) {
    const a = -0.25 + (i / 6) * (Math.PI + 0.5);
    d = smin(d, ellipsoid(x - Math.cos(a) * 0.082, y - 0.14 - Math.sin(a) * 0.093, z + 0.815, 0.012, 0.012, 0.022), 0.004);
  }
  return Math.max(d, 0.03 - y);
}
function effigyBodySDF(x, y, z) {
  const ax = Math.abs(x);
  // cushion, a tassel knotted at each corner
  let d = roundBox(x, y - 0.045, z + 0.8, 0.2, 0.045, 0.13, 0.035);
  d = smin(d, len3(ax - 0.19, y - 0.05, Math.abs(z + 0.8) - 0.12) - 0.02, 0.01);
  d = Math.min(d, capsule(x, y, z, 0, 0.115, -0.69, 0, 0.11, -0.6, 0.046)); // neck
  // the robe: chest, waist, legs; a belt, and folds falling from it
  const body = smin(smin(ellipsoid(x, y - 0.1, z + 0.42, 0.22, 0.1, 0.2), ellipsoid(x, y - 0.095, z + 0.12, 0.19, 0.095, 0.25), 0.08),
    ellipsoid(x, y - 0.075, z - 0.32, 0.17, 0.075, 0.42), 0.08);
  const folds = smooth(-0.14, 0.05, z) * 0.013 * Math.pow(1 - Math.abs(Math.sin(x * 34 + Math.sin(z * 5) * 0.8)), 2);
  let robe = body - folds;
  robe = smin(robe, Math.max(body - 0.009, Math.abs(z + 0.17) - 0.017), 0.004);
  // the mantle's collar at the shoulders
  robe = smin(robe, capsule(ax, y, z, 0.0, 0.17, -0.6, 0.15, 0.14, -0.56, 0.022, 0.016), 0.02);
  d = smin(d, robe, 0.03);
  // forearms drawn to the chest, palms together pointing up
  for (const s of [-1, 1]) {
    d = smin(d, capsule(x, y, z, s * 0.19, 0.13, -0.4, s * 0.04, 0.2, -0.38, 0.035, 0.028), 0.03);
    d = smin(d, capsule(x, y, z, s * 0.012, 0.2, -0.375, s * 0.008, 0.3, -0.33, 0.022, 0.014), 0.012);
  }
  // a sword laid along the body, its hilt under the hands
  const yb = 0.205 - 0.06 * (z + 0.22) / 0.74;
  const taper = 1 - 0.75 * smooth(0.36, 0.52, z);
  d = smin(d, roundBox(x, y - yb, z - 0.15, 0.026 * taper, 0.008, 0.37, 0.006), 0.006);
  d = smin(d, capsule(x, y, z, -0.09, 0.218, -0.235, 0.09, 0.218, -0.235, 0.016), 0.006);
  d = smin(d, capsule(x, y, z, 0, 0.22, -0.25, 0, 0.222, -0.31, 0.013), 0.004);
  d = smin(d, len3(x, y - 0.222, z + 0.322) - 0.022, 0.004);
  // feet, upright under the hem
  for (const s of [-1, 1]) d = smin(d, capsule(x, y, z, s * 0.06, 0.05, 0.72, s * 0.065, 0.16, 0.79, 0.035, 0.028), 0.02);
  return Math.max(d, -y); // flat on the lid
}
const effigySDF = (x, y, z) => Math.min(effigyHeadSDF(x, y, z), effigyBodySDF(x, y, z));

// Built asynchronously: each part is polygonised finely, then decimated
// where the surface is flat (four tombs share the result).
export function effigyGeometry() {
  if (!cache.has('effigy')) {
    cache.set('effigy', (async () => {
      const thin = async (g, keep) => {
        const t = await new SimplifyModifier().modify(g, Math.floor(g.attributes.position.count * (1 - keep)));
        g.dispose();
        t.deleteAttribute('normal');
        return t;
      };
      const head = await thin(polygonise(effigyHeadSDF, { res: 96, min: [-0.115, 0.03, -0.9], max: [0.115, 0.27, -0.62] }), 0.4);
      const body = await thin(polygonise(effigyBodySDF, { res: 140, min: [-0.3, -0.02, -0.97], max: [0.3, 0.35, 0.92] }), 0.6);
      const g = mergeGeometries([head, body]);
      head.dispose();
      body.dispose();
      g.computeVertexNormals();
      patina(g, effigySDF, 0.02);
      return g;
    })());
  }
  return cache.get('effigy');
}

export function effigyMaterial() {
  if (!cache.has('effigyMat')) {
    cache.set('effigyMat', new THREE.MeshStandardMaterial({ color: 0xa69e91, roughness: 0.6, vertexColors: true, envMapIntensity: 0.5 }));
  }
  return cache.get('effigyMat');
}

export function owlGeometry() {
  if (!cache.has('owl')) {
    const g = polygonise(owlSDF, { res: 128, min: [-0.19, 0, -0.12], max: [0.19, 0.48, 0.13] });
    patina(g, owlSDF);
    cache.set('owl', g);
  }
  return cache.get('owl');
}

export function gildedMaterial() {
  if (!cache.has('gilt')) {
    cache.set('gilt', new THREE.MeshStandardMaterial({ color: 0xd2a24c, metalness: 1, roughness: 0.32, vertexColors: true, envMapIntensity: 1.2 }));
  }
  return cache.get('gilt');
}

// A skull without its jaw, as they are stacked in an ossuary: facing +z,
// resting on y = 0, about 0.23 m from brow to occiput.
function skullSDF(x, y, z) {
  const ax = Math.abs(x);
  // braincase, the occiput bulging behind, the temples pressed flat
  let d = ellipsoid(x, y - 0.088, z + 0.012, 0.068, 0.07, 0.088);
  d = smin(d, ellipsoid(x, y - 0.068, z + 0.06, 0.056, 0.05, 0.046), 0.03);
  d = smax(d, ax - 0.064 - 0.01 * smooth(0.06, 0.12, y), 0.02);
  // the face: upper jaw, cheekbones and their arches, the brow ridge
  d = smin(d, roundBox(x, y - 0.042, z - 0.056, 0.038, 0.03, 0.03, 0.017), 0.024);
  d = smin(d, ellipsoid(ax - 0.044, y - 0.054, z - 0.066, 0.016, 0.016, 0.014), 0.012);
  d = smin(d, capsule(ax, y, z, 0.05, 0.052, 0.062, 0.066, 0.05, 0.012, 0.009, 0.006), 0.012);
  d = smin(d, capsule(ax, y, z, 0.0, 0.098, 0.086, 0.048, 0.097, 0.068, 0.011, 0.009), 0.014);
  // orbits, nasal aperture, a hollow under each cheekbone
  d = smax(d, -ellipsoid(ax - 0.027, y - 0.073, z - 0.094, 0.0185, 0.0165, 0.032), 0.005);
  d = smax(d, -ellipsoid(x, y - 0.044 + 0.25 * ax, z - 0.092, 0.009 + 0.25 * (0.062 - y) * (y < 0.062 ? 1 : 0), 0.017, 0.02), 0.004);
  d = smax(d, -ellipsoid(ax - 0.064, y - 0.03, z - 0.02, 0.012, 0.022, 0.03), 0.01);
  // upper teeth along the arch, worn and separated
  const arch = Math.atan2(x, z - 0.035);
  const teeth = roundBox(x, y - 0.013, z - 0.07 + 0.25 * x * x / 0.03, 0.03, 0.011, 0.012, 0.006);
  d = smin(d, teeth + 0.0025 * Math.pow(Math.abs(Math.cos(arch * 9)), 6) * smooth(0.0, 0.02, 0.024 - y), 0.004);
  // the sutures and a little damage
  d += 0.0012 * smooth(0.13, 0.15, y) * Math.pow(1 - Math.abs(Math.sin(x * 180 + Math.sin(z * 90) * 1.4)), 8);
  return Math.max(d, -y);
}

export function skullGeometry() {
  if (!cache.has('skull')) {
    const g = polygonise(skullSDF, { res: 52, min: [-0.08, -0.005, -0.12], max: [0.08, 0.17, 0.125] });
    patina(g, skullSDF, 0.016);
    cache.set('skull', g);
  }
  return cache.get('skull');
}

// The same skull decimated to two fifths of its vertices: an ossuary holds
// dozens, so the marching-cubes mesh is thinned where it is flat.
export async function skullGeometryLow() {
  if (!cache.has('skullLow')) {
    const g = skullGeometry().clone();
    g.deleteAttribute('color');
    const s = await new SimplifyModifier().modify(g, Math.floor(g.attributes.position.count * 0.6));
    g.dispose();
    s.computeVertexNormals();
    patina(s, skullSDF, 0.016);
    cache.set('skullLow', s);
  }
  return cache.get('skullLow');
}

// Old bone: chalky, dark with grime where the patina pass found hollows.
export function boneMaterial() {
  if (!cache.has('boneMat')) {
    cache.set('boneMat', new THREE.MeshStandardMaterial({ color: 0xc9bc9f, roughness: 0.78, vertexColors: true, envMapIntensity: 0.4 }));
  }
  return cache.get('boneMat');
}
