// White lilies laid on a sheet, their stems gathered under the folded hands
// of the figure lying beneath it: long stems resting on the linen, narrow
// leaves, open trumpets of six recurved tepals with their stamens, and a
// closed bud. Everything is built in place over the sheet's height field,
// and whatever would sink into the cloth is laid flat on it instead.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './util.js';

// a grid surface from fn(u, v) -> [x, y, z], u, v in [0, 1]
function surface(fn, nu, nv, tint) {
  const pos = [], col = [], index = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      pos.push(...fn(u, v));
      col.push(...tint(u, v));
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  return g;
}

const WHITE = [0.95, 0.93, 0.88], THROAT = [0.72, 0.8, 0.5];
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

// One open lily in its own frame: axis +x from the top of the stem.
function bloom(rnd) {
  const parts = [];
  for (let k = 0; k < 6; k++) {
    const inner = k % 2 === 0;
    const phi = (k / 6) * Math.PI * 2 + (rnd() - 0.5) * 0.15;
    const L = (inner ? 0.088 : 0.084) * (0.94 + rnd() * 0.12);
    const W = inner ? 0.0145 : 0.011;
    const d = new THREE.Vector3(0, Math.cos(phi), Math.sin(phi));
    const t = new THREE.Vector3(0, -Math.sin(phi), Math.cos(phi));
    const curl = 0.28 + rnd() * 0.08;
    parts.push(surface((u, v) => {
      const s = v * 2 - 1;
      // the tube flares into the trumpet, and the tips roll back
      const ax = L * (u - curl * u * u * u);
      const rad = 0.004 + 0.016 * u + 0.05 * Math.pow(u, 2.4);
      const w = W * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 0.75);
      // a groove down the midrib, the margins a little waved
      const r = rad + 0.35 * w * s * s * (1 - 0.5 * u) + 0.0015 * Math.sin(u * 26 + phi * 3) * s * s;
      return [ax, d.y * r + t.y * s * w, d.z * r + t.z * s * w];
    }, 18, 6, (u) => mix(THROAT, WHITE, Math.min(1, u / 0.35))));
  }
  // the stamens: filaments curving out of the throat, the anthers across their tips
  const stamen = [];
  for (let k = 0; k < 6; k++) {
    const phi = (k / 6) * Math.PI * 2 + Math.PI / 6;
    const d = new THREE.Vector3(0, Math.cos(phi), Math.sin(phi));
    const pts = [0, 0.33, 0.66, 1].map((u) => new THREE.Vector3(0.006 + 0.062 * u, 0, 0).addScaledVector(d, 0.003 + 0.016 * u * u));
    const fil = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.0007, 4, false);
    // (each anther lies across its filament's tip, round the flower's axis)
    const anther = new THREE.CapsuleGeometry(0.0016, 0.007, 2, 6);
    anther.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -Math.sin(phi), Math.cos(phi))));
    anther.translate(...pts[3].clone().addScaledVector(d, 0.0015).toArray());
    stamen.push(paint(fil, [0.78, 0.82, 0.62]), paint(anther, [0.42, 0.14, 0.04]));
  }
  // the pistil, a little longer, and its three-lobed stigma
  const pis = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.004, 0, 0), new THREE.Vector3(0.05, 0.002, 0), new THREE.Vector3(0.078, 0.006, 0)]), 8, 0.0011, 5, false);
  const stig = new THREE.SphereGeometry(0.0032, 8, 6).translate(0.08, 0.0065, 0);
  // the green base the tepals spring from
  const base = new THREE.CylinderGeometry(0.0045, 0.0034, 0.014, 10, 1, true).rotateZ(-Math.PI / 2).translate(0.002, 0, 0);
  return {
    petals: mergeGeometries(parts),
    detail: mergeGeometries([...stamen, paint(pis, [0.8, 0.85, 0.66]), paint(stig, [0.5, 0.56, 0.3]), paint(base, [0.4, 0.5, 0.22])]),
  };
}

function paint(g, c) {
  g = g.index ? g.toNonIndexed() : g;
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set(c, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'color') g.deleteAttribute(k);
  return g;
}

// stems: [{ from: [x, z], to: [x, z], bend, bud }] in world plan; from is
// where the stem is cut (under the hands), to where the flower opens
export function lilies(height, stems, { seed = 11, lift = 0.004 } = {}) {
  const rnd = mulberry32(seed);
  const green = [], white = [], detail = [];
  const onCloth = (x, z) => height(x, z) + lift;
  // lay whatever dips below the cloth flat upon it
  const settle = (g) => {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, Math.max(p.getY(i), onCloth(p.getX(i), p.getZ(i)) + 0.001));
    return g;
  };
  for (const s of stems) {
    const a = new THREE.Vector2(...s.from), b = new THREE.Vector2(...s.to);
    const dir = b.clone().sub(a).normalize(), side = new THREE.Vector2(-dir.y, dir.x);
    const at = (t) => a.clone().lerp(b, t).addScaledVector(side, (s.bend || 0) * Math.sin(Math.PI * t));
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const p = at(i / 12);
      pts.push(new THREE.Vector3(p.x, onCloth(p.x, p.y) + 0.0035 + 0.012 * Math.pow(i / 12, 3), p.y));
    }
    const stem = new THREE.CatmullRomCurve3(pts);
    green.push(paint(new THREE.TubeGeometry(stem, 40, 0.0034, 6, false), [0.26, 0.36, 0.14]));
    // the leaves, alternate along the stem, lying out on the linen
    for (let k = 0; k < 5; k++) {
      const t = 0.18 + k * 0.15 + rnd() * 0.04;
      const o = stem.getPointAt(t), tan = stem.getTangentAt(t);
      const ang = (k % 2 ? 1 : -1) * (0.45 + rnd() * 0.25);
      const ld = new THREE.Vector2(tan.x, tan.z).normalize().rotateAround(new THREE.Vector2(), ang);
      const lp = new THREE.Vector2(-ld.y, ld.x);
      const Lf = 0.07 + rnd() * 0.035, Wf = 0.0075 + rnd() * 0.002;
      green.push(settle(surface((u, v) => {
        const sv = v * 2 - 1, w = Wf * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.7)), 0.8);
        const x = o.x + ld.x * Lf * u + lp.x * sv * w, z = o.z + ld.y * Lf * u + lp.y * sv * w;
        // springing from the stem, then lying down along the cloth, its edges curled
        const y = o.y * (1 - u) ** 2 + (onCloth(x, z) + 0.001) * (1 - (1 - u) ** 2) + 0.0025 * sv * sv;
        return [x, y, z];
      }, 10, 2, (u) => mix([0.2, 0.3, 0.1], [0.3, 0.42, 0.16], u))));
    }
    // the flower, its trumpet raised a little off the cloth
    const tip = pts[pts.length - 1], tan = stem.getTangentAt(1);
    const axis = new THREE.Vector3(tan.x, 0, tan.z).normalize();
    axis.y = 0.42;
    axis.normalize();
    const side3 = new THREE.Vector3(-axis.z, 0, axis.x).normalize();
    const up = new THREE.Vector3().crossVectors(side3, axis).normalize();
    const m = new THREE.Matrix4().makeBasis(axis, up, side3).setPosition(tip.x, tip.y + 0.006, tip.z);
    const f = bloom(rnd);
    white.push(settle(f.petals.applyMatrix4(m)));
    detail.push(f.detail.applyMatrix4(m));
    if (s.bud) {
      // a closed bud on a short pedicel from just below the flower
      const t = 0.84, o = stem.getPointAt(t), tn = stem.getTangentAt(t);
      const bd = new THREE.Vector3(tn.x, 0, tn.z).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), s.bud * 0.55);
      const bp = o.clone().addScaledVector(bd, 0.035);
      bp.y = onCloth(bp.x, bp.z) + 0.011;
      green.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([o, o.clone().lerp(bp, 0.5).setY(o.y + 0.004), bp]), 6, 0.0022, 5, false), [0.28, 0.38, 0.15]));
      const bud = new THREE.SphereGeometry(1, 14, 10).rotateZ(-Math.PI / 2);
      const p = bud.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        // a club, swelling toward its tip, three ridged where the tepals meet
        const along = (x + 1) / 2, rib = 1 + 0.08 * Math.cos(Math.atan2(z, y) * 3);
        const r = 0.0085 * Math.pow(Math.sin(Math.PI * Math.min(0.999, 0.12 + along * 0.88)), 0.7) * rib;
        const h = Math.hypot(y, z) || 1;
        p.setXYZ(i, along * 0.05, (y / h) * r, (z / h) * r);
      }
      const col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) col.set(mix([0.42, 0.52, 0.24], [0.86, 0.86, 0.74], Math.min(1, p.getX(i) / 0.05)), i * 3);
      bud.setAttribute('color', new THREE.BufferAttribute(col, 3));
      bud.deleteAttribute('normal');
      bud.deleteAttribute('uv');
      const ba = bd.clone().setY(0.25).normalize(), bs = new THREE.Vector3(-ba.z, 0, ba.x).normalize();
      bud.applyMatrix4(new THREE.Matrix4().makeBasis(ba, new THREE.Vector3().crossVectors(bs, ba), bs).setPosition(bp));
      white.push(settle(bud.toNonIndexed()));
    }
  }
  const group = new THREE.Group();
  const mk = (geos, mat) => {
    const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };
  mk(green, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide, envMapIntensity: 0.4 }));
  mk(white, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, sheen: 0.6, sheenColor: new THREE.Color(0xfff6e8), sheenRoughness: 0.4, side: THREE.DoubleSide, envMapIntensity: 0.4 }));
  mk(detail, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, envMapIntensity: 0.3 }));
  return group;
}
