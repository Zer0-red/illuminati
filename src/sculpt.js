// Sculpted statuary built from signed distance fields and polygonised with
// marching cubes: the Order's gilded owl, perched on a branch, with carved
// facial discs, ear tufts, folded wings and rows of overlapping feathers.
// The cavities are darkened with a bronze patina baked into vertex colours.
import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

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
        mc.field[ix + iy * res + iz * res * res] = -sdf(x, y, z) * 100;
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
