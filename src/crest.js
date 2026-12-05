// The Wheel: the arms of the House of Rotaldi, a gilt cart-wheel of five
// turned spokes on a field of red. Built in the XY plane, facing +z, centred
// on the origin, radius R: a broad rim with a bead to either side and a
// round of studs on its face, five baluster spokes, and a nave ringed with a
// collar about a domed boss.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const keep = (g) => {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  return g;
};

// a turned spoke, as a baluster: collared at the nave, a slender neck, a
// swelling vase, a second neck and a collar where it meets the rim
const SPOKE = [
  [0, 0], [0.05, 0], [0.05, 0.035], [0.034, 0.05], [0.03, 0.08], [0.046, 0.1], [0.03, 0.125],
  [0.026, 0.2], [0.034, 0.27], [0.052, 0.36], [0.06, 0.45], [0.054, 0.53], [0.038, 0.62],
  [0.026, 0.7], [0.024, 0.78], [0.04, 0.84], [0.026, 0.88], [0.03, 0.94], [0.05, 0.965], [0.05, 1], [0, 1],
];

export function wheelGeometry(R = 0.3, { spokes = 5, depth = 0.6, studs = 4 } = {}) {
  const parts = [];
  const flat = (g) => { g.scale(1, 1, depth); return g; };
  // the rim: a flat band between two beads
  const r0 = 0.83 * R, r1 = 0.98 * R;
  const band = new THREE.Shape();
  band.absarc(0, 0, r1 - 0.02 * R, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, r0 + 0.02 * R, 0, Math.PI * 2, true);
  band.holes.push(hole);
  const bg = new THREE.ExtrudeGeometry(band, { depth: 0.07 * R, bevelEnabled: true, bevelThickness: 0.012 * R, bevelSize: 0.012 * R, bevelSegments: 2, curveSegments: 72 });
  bg.translate(0, 0, -0.035 * R);
  parts.push(flat(bg));
  parts.push(flat(new THREE.TorusGeometry(r1, 0.035 * R, 8, 96)));
  parts.push(flat(new THREE.TorusGeometry(r0, 0.028 * R, 8, 96)));
  // studs on the face of the band, a round of them between each pair of spokes
  const stud = new THREE.SphereGeometry(0.03 * R, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
  const n = spokes * studs;
  for (let i = 0; i < n; i++) {
    const a = Math.PI / 2 + ((i + 0.5) / n) * Math.PI * 2;
    const s = stud.clone();
    s.translate(Math.cos(a) * 0.905 * R, Math.sin(a) * 0.905 * R, 0.045 * R);
    parts.push(flat(s));
  }
  // where each spoke meets the rim, a larger boss
  for (let i = 0; i < spokes; i++) {
    const a = Math.PI / 2 + (i / spokes) * Math.PI * 2;
    const b = new THREE.SphereGeometry(0.048 * R, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
    b.translate(Math.cos(a) * 0.905 * R, Math.sin(a) * 0.905 * R, 0.04 * R);
    parts.push(flat(b));
  }
  // the spokes, from the nave's collar to the rim, the first one upright
  const h0 = 0.2 * R, h1 = r0 + 0.01 * R, L = h1 - h0;
  const spoke = new THREE.LatheGeometry(SPOKE.map(([r, y]) => new THREE.Vector2(r * R * 1.05, y * L)), 14);
  spoke.translate(0, h0, 0);
  for (let i = 0; i < spokes; i++) {
    const g = spoke.clone();
    g.rotateZ((i / spokes) * Math.PI * 2);
    parts.push(flat(g));
  }
  // the nave: a collar, a fillet, and a domed boss with a turned button
  parts.push(flat(new THREE.TorusGeometry(0.2 * R, 0.04 * R, 8, 40)));
  const nave = new THREE.LatheGeometry([
    [0, 0], [0.18, 0], [0.17, 0.035], [0.14, 0.07], [0.09, 0.1], [0.045, 0.12], [0.05, 0.14], [0.03, 0.158], [0, 0.16],
  ].map(([r, y]) => new THREE.Vector2(r * R, y * R)), 28);
  nave.rotateX(Math.PI / 2);
  parts.push(flat(nave));
  return mergeGeometries(parts.map(keep));
}

// A shield-less roundel for small work (a morse, a seal): the wheel alone.
export function wheelSeal(R) {
  return wheelGeometry(R, { depth: 0.5, studs: 2 });
}
