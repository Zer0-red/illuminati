// Architectural mouldings: a profile swept along a path, mitred at every
// corner. One routine builds skirting, chair rails, cornices, gilt panel
// frames and door architraves.
//
// A profile is a list of [a, b] points in metres: `a` runs across the
// path, in the plane of the path (out from the wall, or in from a frame's
// edge), `b` runs along `up` (height, or how far the moulding stands proud
// of the wall). It starts and ends on the surface it is fixed to.
import * as THREE from 'three';

const _t = new THREE.Vector3();

// +1 if `point` lies to the left of the path's first segment (seen with
// `up` toward the viewer), -1 if to the right.
export function sideToward(path, up, point) {
  _t.subVectors(path[1], path[0]);
  const left = new THREE.Vector3().crossVectors(up, _t);
  return left.dot(new THREE.Vector3().subVectors(point, path[0])) >= 0 ? 1 : -1;
}

// Split a profile into smooth strips at its sharp corners, so a fillet
// reads as a crisp step and a cove as a soft curve.
function strips(profile, hard = 0.75) {
  const out = [[0]];
  for (let k = 1; k < profile.length - 1; k++) {
    const [a0, b0] = profile[k - 1], [a1, b1] = profile[k], [a2, b2] = profile[k + 1];
    const ux = a1 - a0, uy = b1 - b0, vx = a2 - a1, vy = b2 - b1;
    const c = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
    out[out.length - 1].push(k);
    if (c < hard) out.push([k]);
  }
  out[out.length - 1].push(profile.length - 1);
  return out;
}

export function sweep(profile, path, { up = new THREE.Vector3(0, 1, 0), closed = false, side = 1, caps = !closed, uv = 1 } = {}) {
  const n = path.length;
  const segs = closed ? n : n - 1;
  const U = up.clone().normalize();
  // in-plane normal of each segment, on the chosen side
  const S = [];
  for (let j = 0; j < segs; j++) {
    const t = new THREE.Vector3().subVectors(path[(j + 1) % n], path[j]).normalize();
    S.push(new THREE.Vector3().crossVectors(U, t).multiplyScalar(side).normalize());
  }
  // mitre vector at each vertex: reaches the corner of the offset path
  const M = [];
  for (let i = 0; i < n; i++) {
    const prev = closed ? S[(i - 1 + segs) % segs] : S[Math.max(0, i - 1)];
    const next = closed ? S[i % segs] : S[Math.min(segs - 1, i)];
    const mv = new THREE.Vector3().addVectors(prev, next);
    M.push(mv.divideScalar(1 + prev.dot(next)));
  }
  // signed area of the cross-section decides which way the faces wind
  const outline = outlineOf(profile);
  let area = 0;
  for (let k = 0; k < outline.length; k++) {
    const [a0, b0] = outline[k], [a1, b1] = outline[(k + 1) % outline.length];
    area += a0 * b1 - a1 * b0;
  }
  const flip = (area > 0) === (side > 0);
  const pos = [], uvs = [], idx = [];
  const plen = [0];
  for (let k = 1; k < profile.length; k++) plen.push(plen[k - 1] + Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]));
  const P = (i, k, out) => out.copy(path[i % n]).addScaledVector(M[i % n], profile[k][0]).addScaledVector(U, profile[k][1]);
  const v = new THREE.Vector3();
  let dist = 0;
  const groups = strips(profile);
  for (let j = 0; j < segs; j++) {
    const len = path[(j + 1) % n].distanceTo(path[j]);
    for (const g of groups) {
      const base = pos.length / 3;
      for (const i of [j, j + 1]) {
        for (const k of g) {
          P(i, k, v);
          pos.push(v.x, v.y, v.z);
          uvs.push((dist + (i === j ? 0 : len)) * uv, plen[k] * uv);
        }
      }
      const K = g.length;
      for (let q = 0; q < K - 1; q++) {
        const A = base + q, C = base + q + 1, B = base + K + q, D = base + K + q + 1;
        if (flip) idx.push(A, C, B, B, C, D);
        else idx.push(A, B, C, B, D, C);
      }
    }
    dist += len;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  if (!caps || closed) return geo;
  // end caps: the cross-section, facing out of each end
  const tri = THREE.ShapeUtils.triangulateShape(outline.map(([a, b]) => new THREE.Vector2(a, b)), []);
  const parts = [geo];
  for (const [i, dir] of [[0, -1], [n - 1, 1]]) {
    const seg = i === 0 ? 0 : segs - 1;
    const t = new THREE.Vector3().subVectors(path[(seg + 1) % n], path[seg]).normalize().multiplyScalar(dir);
    const cp = [];
    for (const [a, b] of outline) {
      v.copy(path[i]).addScaledVector(M[i], a).addScaledVector(U, b);
      cp.push(v.x, v.y, v.z);
    }
    const ci = [];
    for (const [x, y, z] of tri) ci.push(x, y, z);
    if (!ci.length) continue;
    const a0 = new THREE.Vector3().fromArray(cp, ci[0] * 3), a1 = new THREE.Vector3().fromArray(cp, ci[1] * 3), a2 = new THREE.Vector3().fromArray(cp, ci[2] * 3);
    const fn = new THREE.Vector3().crossVectors(a1.sub(a0), a2.sub(a0));
    if (fn.dot(t) < 0) for (let q = 0; q < ci.length; q += 3) { const s = ci[q + 1]; ci[q + 1] = ci[q + 2]; ci[q + 2] = s; }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
    cg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(cp.length / 3 * 2), 2));
    cg.setIndex(ci);
    cg.computeVertexNormals();
    parts.push(cg);
  }
  return mergeIndexed(parts);
}

// The full cross-section: the profile closed back along the surfaces it is
// fixed to, through their corner when it ends on the other one.
function outlineOf(profile) {
  const f = profile[0], l = profile[profile.length - 1];
  if (Math.abs(f[0] - l[0]) < 1e-6 || Math.abs(f[1] - l[1]) < 1e-6) return profile;
  return [...profile, [f[0], l[1]]];
}

function mergeIndexed(parts) {
  const pos = [], uv = [], nor = [], idx = [];
  let off = 0;
  for (const g of parts) {
    pos.push(...g.attributes.position.array);
    uv.push(...g.attributes.uv.array);
    nor.push(...g.attributes.normal.array);
    for (const i of g.index.array) idx.push(i + off);
    off += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

// ---------------------------------------------------------------- profiles

const arc = (cx, cy, r, a0, a1, steps = 8) => {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * (i / steps);
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
};

export const PROFILES = {
  // a moulded skirting: plinth face, a bead and an ogee top
  skirting: [[0, 0], [0.032, 0], [0.032, 0.16], [0.027, 0.165], ...arc(0.027, 0.175, 0.01, -Math.PI / 2, Math.PI / 2, 6), [0.02, 0.19],
    [0.019, 0.2], [0.016, 0.21], [0.011, 0.218], [0.007, 0.226], [0.004, 0.234], [0, 0.24]],
  // chair rail: a torus between two fillets
  rail: [[0, -0.045], [0.012, -0.045], [0.014, -0.034], ...arc(0.016, 0, 0.024, -Math.PI / 2 + 0.3, Math.PI / 2 - 0.3, 8), [0.014, 0.034], [0.012, 0.045], [0, 0.045]],
  // the room cornice, hanging from the ceiling: bead, fascia, a deep cove,
  // the corona and a cyma at the top
  cornice: [[0, -0.66], [0.022, -0.66], [0.022, -0.62], ...arc(0.032, -0.6, 0.016, -Math.PI / 2, Math.PI / 2, 6).slice(1), [0.05, -0.582],
    [0.06, -0.57], [0.06, -0.5], [0.08, -0.49], ...arc(0.34, -0.49, 0.26, Math.PI, Math.PI / 2, 12).slice(1),
    [0.37, -0.23], [0.37, -0.14], [0.39, -0.12], ...arc(0.39, -0.07, 0.05, -Math.PI / 2, 0, 6).slice(1), [0.46, -0.07], [0.46, 0]],
  // gilt frame round a wall panel: a raised ogee
  frame: [[0, 0], [0, 0.012], [0.006, 0.022], [0.016, 0.03], [0.028, 0.032], [0.04, 0.026], [0.048, 0.016], [0.056, 0.008], [0.066, 0.004], [0.072, 0]],
  // bolection moulding round a raised wainscot panel
  bolection: [[0, 0], [0, 0.018], [0.012, 0.03], [0.026, 0.034], [0.04, 0.028], [0.05, 0.016], [0.06, 0.01], [0.075, 0]],
  // architrave round a doorway, highest at its outer back-band
  architrave: [[0, 0], [0, 0.05], [0.012, 0.058], [0.03, 0.06], [0.1, 0.056], [0.106, 0.048], [0.16, 0.045], [0.17, 0.05], [0.185, 0.07],
    [0.205, 0.075], [0.225, 0.065], [0.235, 0.045], [0.24, 0.02], [0.245, 0]],
  // stone: a chamfered plinth course and a plain string course
  stonePlinth: [[0, 0], [0.12, 0], [0.12, 0.42], [0.06, 0.5], [0, 0.5]],
  stringCourse: [[0, 0], [0.1, 0], [0.12, 0.03], [0.12, 0.09], [0.08, 0.14], [0, 0.16]],
  stoneCornice: [[0, -0.75], [0.05, -0.75], [0.05, -0.6], [0.2, -0.42], [0.22, -0.42], [0.22, -0.3], [0.3, -0.3], [0.3, 0]],
};
