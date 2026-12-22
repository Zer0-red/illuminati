// Placing the scanned glTF models (see assets.js) into the rooms.
import * as THREE from 'three';
import { A } from './assets.js';

const _box = new THREE.Box3();
const _v = new THREE.Vector3();

// Clone a model (or one named node of it) and scale it to a real-world size.
// A set of candlesticks modelled together may keep every flame of the set in
// one mesh, hung on one of them: its bounds then lie about where it stands
// (the candelabrum is set down beside its pedestal) and the others' flames
// burn in mid-air next to it. Only those over the stick itself are kept.
function ownFlames(node) {
  const flames = [], box = new THREE.Box3();
  node.updateMatrixWorld(true);
  node.traverse((o) => {
    if (!o.isMesh) return;
    if (/flame/i.test(o.material?.name || '')) flames.push(o);
    else box.expandByObject(o);
  });
  if (box.isEmpty()) return;
  box.expandByScalar(0.02);
  for (const m of flames) {
    if (m.userData.own) continue;
    m.userData.own = true;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
    const pos = g.attributes.position, keep = [];
    for (let i = 0; i < pos.count; i += 3) {
      _v.set(0, 0, 0);
      for (let k = 0; k < 3; k++) _v.add(new THREE.Vector3().fromBufferAttribute(pos, i + k));
      _v.divideScalar(3).applyMatrix4(m.matrixWorld);
      if (_v.x > box.min.x && _v.x < box.max.x && _v.z > box.min.z && _v.z < box.max.z) keep.push(i, i + 1, i + 2);
    }
    if (!keep.length || keep.length === pos.count) continue;
    const out = new THREE.BufferGeometry();
    const p = new Float32Array(keep.length * 3);
    keep.forEach((i, j) => { p[j * 3] = pos.getX(i); p[j * 3 + 1] = pos.getY(i); p[j * 3 + 2] = pos.getZ(i); });
    out.setAttribute('position', new THREE.BufferAttribute(p, 3));
    m.geometry = out;
  }
}

export function cloneModel(id, { node, height, width, depth, maxDim, stretch } = {}) {
  const src = A.models[id];
  if (!src) return null;
  let obj;
  if (node) {
    const n = src.getObjectByName(node);
    if (!n) return null;
    ownFlames(n);
    obj = n.clone(true);
    obj.position.set(0, 0, 0);
  } else {
    obj = src.clone(true);
  }
  const holder = new THREE.Group();
  holder.add(obj);
  if (height || width || depth || maxDim) {
    holder.updateMatrixWorld(true);
    _box.setFromObject(obj);
    const s = _box.getSize(_v);
    if (stretch && width && height) {
      obj.scale.multiply(new THREE.Vector3(width / s.x, height / s.y, depth ? depth / s.z : width / s.x));
    } else {
      const k = height ? height / s.y : width ? width / s.x : depth ? depth / s.z : maxDim / Math.max(s.x, s.y, s.z);
      obj.scale.multiplyScalar(k);
    }
  }
  return holder;
}

// Put a model into a room.
//  anchor 'floor': (x, y, z) is the centre of the base.
//  anchor 'wall' : (x, z) is a point on the wall surface, ry faces into the
//                  room; the back of the model sits on the wall, centred at y.
//  anchor 'hang' : the top of the model is at y.
export function place(ctx, id, x, y, z, ry = 0, size = {}, { anchor = 'floor', node } = {}) {
  const obj = cloneModel(id, { ...size, node });
  if (!obj) return null;
  obj.rotation.y = ry;
  obj.updateMatrixWorld(true);
  _box.setFromObject(obj);
  const c = _box.getCenter(new THREE.Vector3());
  if (anchor === 'wall') {
    const fx = Math.round(Math.sin(ry)), fz = Math.round(Math.cos(ry));
    let px = x - c.x, pz = z - c.z;
    if (fx) px = x - (fx > 0 ? _box.min.x : _box.max.x);
    if (fz) pz = z - (fz > 0 ? _box.min.z : _box.max.z);
    obj.position.set(px + fx * 0.01, y - c.y, pz + fz * 0.01);
  } else if (anchor === 'hang') {
    obj.position.set(x - c.x, y - _box.max.y, z - c.z);
  } else {
    obj.position.set(x - c.x, y - _box.min.y, z - c.z);
  }
  (ctx.group || ctx).add(obj);
  obj.updateMatrixWorld(true);
  return obj;
}

export function bounds(obj) {
  return new THREE.Box3().setFromObject(obj);
}

function meshesOf(obj, match) {
  const out = [];
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const name = (o.material && o.material.name) || '';
    if (!match || match.test(name)) out.push(o);
  });
  return out;
}

export function hideMaterial(obj, re) {
  for (const m of meshesOf(obj, re)) m.visible = false;
}

export function retint(obj, re, color) {
  for (const m of meshesOf(obj, re)) {
    m.material = m.material.clone();
    m.material.color.multiply(new THREE.Color(color));
  }
}

// Group the vertices of the matched meshes into separate blobs (by a coarse
// grid flood-fill in plan view) and return each blob's highest point and
// centroid in world space — e.g. one per candle or flame.
export function blobs(obj, match, cell = 0.02) {
  const pts = [];
  obj.updateMatrixWorld(true);
  for (const m of meshesOf(obj, match)) {
    const pos = m.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 6000));
    for (let i = 0; i < pos.count; i += step) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      pts.push(_v.x, _v.y, _v.z);
    }
  }
  const cells = new Map();
  for (let i = 0; i < pts.length; i += 3) {
    const k = Math.floor(pts[i] / cell) + ',' + Math.floor(pts[i + 2] / cell);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(i);
  }
  const seen = new Set();
  const out = [];
  for (const k of cells.keys()) {
    if (seen.has(k)) continue;
    const stack = [k];
    seen.add(k);
    const idx = [];
    while (stack.length) {
      const cur = stack.pop();
      idx.push(...cells.get(cur));
      const [cx, cz] = cur.split(',').map(Number);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const nk = cx + dx + ',' + (cz + dz);
        if (cells.has(nk) && !seen.has(nk)) { seen.add(nk); stack.push(nk); }
      }
    }
    let top = -Infinity, tx = 0, tz = 0, sx = 0, sy = 0, sz = 0;
    for (const i of idx) {
      sx += pts[i]; sy += pts[i + 1]; sz += pts[i + 2];
      if (pts[i + 1] > top) { top = pts[i + 1]; tx = pts[i]; tz = pts[i + 2]; }
    }
    const n = idx.length;
    out.push({ top: new THREE.Vector3(tx, top, tz), centre: new THREE.Vector3(sx / n, sy / n, sz / n), n });
  }
  return out;
}

// Candle tips on a single-mesh fixture: local height maxima in plan view,
// away from the central stem.
export function localTips(obj, { cell = 0.03, reach = 2, minR = 0.1, band = [0, 1] } = {}) {
  obj.updateMatrixWorld(true);
  const box = bounds(obj);
  const ctr = box.getCenter(new THREE.Vector3());
  const h = box.max.y - box.min.y;
  const cells = new Map();
  for (const m of meshesOf(obj)) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const k = Math.floor(_v.x / cell) + ',' + Math.floor(_v.z / cell);
      const c = cells.get(k);
      if (!c || _v.y > c.y) cells.set(k, { x: _v.x, y: _v.y, z: _v.z });
    }
  }
  const tips = [];
  for (const [k, p] of cells) {
    const r = Math.hypot(p.x - ctr.x, p.z - ctr.z);
    const fy = (p.y - box.min.y) / h;
    if (r < minR || fy < band[0] || fy > band[1]) continue;
    const [cx, cz] = k.split(',').map(Number);
    let isMax = true;
    for (let dx = -reach; dx <= reach && isMax; dx++) for (let dz = -reach; dz <= reach; dz++) {
      if (!dx && !dz) continue;
      const q = cells.get(cx + dx + ',' + (cz + dz));
      if (q && q.y >= p.y) { isMax = false; break; }
    }
    if (isMax) tips.push(new THREE.Vector3(p.x, p.y, p.z));
  }
  return tips;
}
