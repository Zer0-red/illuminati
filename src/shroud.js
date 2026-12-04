// A linen sheet drawn up to the waist of a figure lying in state. The sheet
// is draped rather than modelled: the figure's own geometry is rasterised
// into a height field over the bier, and the cloth relaxed over it, resting
// on the high points and sagging between them, before it falls over the
// bier's sides and foot in vertical folds that open toward the hem.
import * as THREE from 'three';
import { materials } from './materials.js';
import { mulberry32 } from './util.js';

const CELL = 0.0125;

// figure: the Object3D lying on the bier (its world matrices current).
// The bier runs along x from x0 (its foot) and spans z0 +- w; the sheet
// covers it to x1, its top at `top`, and hangs `hang` metres over the edges;
// meshes for which skip() is true (hands that rest on it) are not covered.
// feet: [{ x, z, y }] the points of the toes, which tent the cloth and send
// folds radiating from them across the sheet.
export function shroud(figure, { x0, x1, z0, w, top, hang = 0.22, seed = 7, skip = () => false, feet = [] }) {
  const nx = Math.ceil((x1 - x0) / CELL) + 1;
  const nz = Math.ceil((2 * w) / CELL) + 1;
  const idx = (i, k) => k * nx + i;
  // the figure's highest point over each cell
  const body = new Float32Array(nx * nz).fill(-Infinity);
  const v = new THREE.Vector3();
  figure.updateWorldMatrix(true, true);
  figure.traverse((o) => {
    if (!o.isMesh || !o.visible || skip(o)) return;
    const p = o.geometry.attributes.position;
    for (let n = 0; n < p.count; n++) {
      v.fromBufferAttribute(p, n).applyMatrix4(o.matrixWorld);
      const i = Math.round((v.x - x0) / CELL), k = Math.round((v.z - z0 + w) / CELL);
      if (i < 0 || i >= nx || k < 0 || k >= nz) continue;
      if (v.y > body[idx(i, k)]) body[idx(i, k)] = v.y;
    }
  });
  // close the gaps between vertices, then lift it clear of the cloth below
  const floor = new Float32Array(nx * nz);
  const R = 3;
  for (let k = 0; k < nz; k++) {
    for (let i = 0; i < nx; i++) {
      let m = -Infinity;
      for (let dk = -R; dk <= R; dk++) {
        for (let di = -R; di <= R; di++) {
          const a = i + di, b = k + dk;
          if (a < 0 || a >= nx || b < 0 || b >= nz || di * di + dk * dk > R * R) continue;
          m = Math.max(m, body[idx(a, b)]);
        }
      }
      let f = Math.max(top + 0.006, m + 0.014);
      // the feet, rounded under the cloth
      const x = x0 + i * CELL, z = z0 - w + k * CELL;
      for (const t of feet) {
        const d = ((x - t.x) / 0.055) ** 2 + ((z - t.z) / 0.045) ** 2;
        if (d < 1) f = Math.max(f, top + (t.y - top) * Math.sqrt(1 - d));
      }
      floor[idx(i, k)] = f;
    }
  }
  // relax: blur, but never sink through what lies beneath
  let h = Float32Array.from(floor), tmp = new Float32Array(nx * nz);
  for (let it = 0; it < 48; it++) {
    for (let k = 0; k < nz; k++) {
      for (let i = 0; i < nx; i++) {
        let s = 0, c = 0;
        for (let d = -2; d <= 2; d++) {
          const a = Math.min(nx - 1, Math.max(0, i + d));
          s += h[idx(a, k)]; c++;
        }
        tmp[idx(i, k)] = s / c;
      }
    }
    for (let k = 0; k < nz; k++) {
      for (let i = 0; i < nx; i++) {
        let s = 0, c = 0;
        for (let d = -2; d <= 2; d++) {
          const b = Math.min(nz - 1, Math.max(0, k + d));
          s += tmp[idx(i, b)]; c++;
        }
        // at the edges the sheet lies on the bier itself
        const edge = k === 0 || k === nz - 1 || i === 0;
        h[idx(i, k)] = edge ? top + 0.006 : Math.max(s / c, floor[idx(i, k)]);
      }
    }
  }
  const height = (x, z) => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / CELL));
    const fz = Math.min(nz - 1.001, Math.max(0, (z - z0 + w) / CELL));
    const i = Math.floor(fx), k = Math.floor(fz), tx = fx - i, tz = fz - k;
    const a = h[idx(i, k)] * (1 - tx) + h[idx(i + 1, k)] * tx;
    const b = h[idx(i, k + 1)] * (1 - tx) + h[idx(i + 1, k + 1)] * tx;
    return a * (1 - tz) + b * tz;
  };

  // the cloth: a grid over the bier's top, extended past its foot and sides
  const rnd = mulberry32(seed);
  const ph = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
  const NA = 150, NB = 120;
  const a0 = x0 - hang, b0 = -(w + hang);
  const pos = new Float32Array((NA + 1) * (NB + 1) * 3);
  const uv = new Float32Array((NA + 1) * (NB + 1) * 2);
  const col = new Float32Array((NA + 1) * (NB + 1) * 3);
  const smooth = (e0, e1, t) => { const s = Math.min(1, Math.max(0, (t - e0) / (e1 - e0))); return s * s * (3 - 2 * s); };
  let n = 0;
  for (let j = 0; j <= NB; j++) {
    const b = b0 + (j / NB) * 2 * (w + hang);
    for (let i = 0; i <= NA; i++) {
      const a = a0 + (i / NA) * (x1 - a0);
      const da = Math.max(0, x0 - a), db = Math.max(0, Math.abs(b) - w);
      const xa = Math.max(a, x0), tb = Math.min(w, Math.max(-w, b));
      const drop = Math.hypot(da, db);
      let x = xa, z = z0 + tb, y = height(xa, z0 + tb) - drop;
      let shade = 1;
      if (drop > 0) {
        // hanging: a little out from the edge, the folds opening downward
        const ox = -da / drop, oz = (Math.sign(b) * db) / drop;
        const s = xa + tb; // runs on round the corner without a seam
        const k = smooth(0, 0.14, drop);
        const fold = Math.sin(s * 29 + ph[0]) * 0.6 + Math.sin(s * 61 + ph[1]) * 0.25 + Math.sin(s * 13 + ph[2]) * 0.45;
        const out = 0.012 + drop * 0.1 + fold * 0.03 * k;
        x += ox * out;
        z += oz * out;
        // the hem sags between the folds
        y -= 0.03 * k * (0.5 - 0.5 * fold);
        shade = 0.6 + 0.4 * (0.5 + 0.5 * fold) * k + 0.4 * (1 - k);
      } else {
        // creases laid in by the hands that smoothed it
        y += 0.0025 * Math.sin(xa * 23 + tb * 9 + ph[0]) * Math.sin(xa * 7 - tb * 31 + ph[1]);
        // folds pulled out from the toes, fanning toward the bier's edges
        let crease = 0;
        for (const t of feet) {
          const dx = xa - t.x, dz = z0 + tb - t.z, d = Math.hypot(dx, dz);
          const fan = Math.sin(Math.atan2(dz, dx) * 7 + ph[2] + t.z * 40);
          crease += fan * Math.exp(-d / 0.3) * smooth(0.05, 0.16, d);
        }
        y += 0.012 * crease;
        // darker where it lies in the hollows and the creases' valleys
        const rise = y - (top + 0.006);
        shade = (0.86 + 0.14 * smooth(0, 0.08, rise)) * (0.9 + 0.1 * crease);
      }
      pos[n * 3] = x; pos[n * 3 + 1] = y; pos[n * 3 + 2] = z;
      // UVs follow the cloth's own length, not the floor plan
      uv[n * 2] = (a - a0) * 1.6;
      uv[n * 2 + 1] = (b - b0) * 1.6;
      col[n * 3] = col[n * 3 + 1] = col[n * 3 + 2] = shade;
      n++;
    }
  }
  const index = [];
  for (let j = 0; j < NB; j++) {
    for (let i = 0; i < NA; i++) {
      const p = j * (NA + 1) + i;
      index.push(p, p + NA + 1, p + 1, p + 1, p + NA + 1, p + NA + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const mat = materials().linen.clone();
  mat.side = THREE.DoubleSide;
  mat.vertexColors = true;
  const sheet = new THREE.Mesh(g, mat);
  sheet.castShadow = sheet.receiveShadow = true;

  // the turned-down edge at the waist, rolled over on itself
  const edge = [];
  for (let j = 0; j <= NB; j += 2) {
    const p = (j * (NA + 1) + NA) * 3;
    edge.push(new THREE.Vector3(pos[p], pos[p + 1] + 0.004, pos[p + 2]));
  }
  const hem = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge), 120, 0.009, 8, false), materials().linen);
  hem.castShadow = hem.receiveShadow = true;
  const group = new THREE.Group();
  group.add(sheet, hem);
  return group;
}
