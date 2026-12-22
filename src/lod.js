// Levels of detail. The figures and the scanned furniture are modelled for
// the close-up; across a ballroom, in the floor's half-size reflection or in
// a shadow map, most of their triangles are smaller than a pixel. So every
// heavy mesh gets a few lighter index lists over its own vertices, worked
// out in the background once the game is up (src/lodworker.js), and each
// time it is drawn the lightest list whose error would not be seen at that
// distance is put in its geometry's place for that one draw.
import * as THREE from 'three';
import { MIRROR_PASS } from './reflect.js';

const MIN_TRIS = 700;
// keep: the share of triangles aimed for; error: the most it may stray
// (metres). `shape` levels ignore shading and serve only the shadow maps.
const LEVELS = [
  { keep: 0.4, error: 0.004 },
  { keep: 0.1, error: 0.016 },
  { keep: 0.25, error: 0.002, shape: true },
  { keep: 0.08, error: 0.015, shape: true },
];

export const LOD = {
  enabled: true,
  pixels: 1, // how far, in pixels, a drawn edge may stray
  pxPerM: 900, // pixels to a metre, a metre from the lens
  closeShadow: null, // the camera of the light that shades the player close to
  done: false,
};

const _c = new THREE.Vector3();
let saved = null, savedRun = null, savedStart = 0, savedCount = 0;

function put(geometry, group, level) {
  saved = geometry.index;
  geometry.index = level.index;
  if (!group) return;
  savedRun = group;
  savedStart = group.start;
  savedCount = group.count;
  const run = level.runs[geometry.groups.indexOf(group)];
  group.start = run.start;
  group.count = run.count;
}

function restore(geometry) {
  if (saved) geometry.index = saved;
  if (savedRun) { savedRun.start = savedStart; savedRun.count = savedCount; }
  saved = savedRun = null;
}

function hook(mesh) {
  const before = mesh.onBeforeRender, after = mesh.onAfterRender;
  mesh.onBeforeRender = function (r, scene, camera, geometry, material, group) {
    before.call(this, r, scene, camera, geometry, material, group);
    const L = geometry.userData.lod;
    if (!L || !LOD.enabled || this.isInstancedMesh) return;
    const s = this.matrixWorld.getMaxScaleOnAxis(), b = geometry.boundingSphere;
    const d = _c.copy(b.center).applyMatrix4(this.matrixWorld).distanceTo(camera.position) - b.radius * s;
    if (d <= 0.3) return;
    // (the mirror is half the size, and blurred by the polish)
    const may = LOD.pixels * (MIRROR_PASS.value ? 4 : 1) * d / (LOD.pxPerM * s);
    const level = L[1].error <= may ? L[1] : L[0].error <= may ? L[0] : null;
    if (level) put(geometry, group, level);
  };
  mesh.onAfterRender = function (r, scene, camera, geometry, ...rest) {
    restore(geometry);
    after.call(this, r, scene, camera, geometry, ...rest);
  };
  mesh.onBeforeShadow = function (r, object, camera, shadowCamera, geometry, depthMaterial, group) {
    const L = geometry.userData.lod;
    if (!L || !LOD.enabled) return;
    const close = shadowCamera === LOD.closeShadow;
    // (cut-out cards need their texture coordinates, seams and all)
    if (depthMaterial.alphaTest > 0) { if (!close) put(geometry, group, L[1]); } else put(geometry, group, close ? L[2] : L[3]);
  };
  mesh.onAfterShadow = function (r, object, camera, shadowCamera, geometry) { restore(geometry); };
}

const floats = (a) => {
  const n = a.itemSize, out = new Float32Array(a.count * n);
  if (!a.isInterleavedBufferAttribute && !a.normalized && a.array instanceof Float32Array && a.array.length === out.length) out.set(a.array);
  else for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a.getComponent(i, k);
  return out;
};

// Hook every heavy mesh under `scene` now, and lighten their geometries one
// after another as the worker gets to them. `first`: roots to do first.
export function buildLods(scene, first = []) {
  const jobs = new Map();
  const visit = (o) => {
    if (!o.isMesh || !o.geometry || o.userData.lodHooked) return;
    const g = o.geometry, tris = (g.index || g.attributes.position).count / 3;
    if (tris < MIN_TRIS || g.isInstancedBufferGeometry || g.drawRange.count !== Infinity) return;
    // (a geometry rewritten as the game runs keeps its own triangles)
    if (g.attributes.position.usage === THREE.DynamicDrawUsage) return;
    if (!g.attributes.normal) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    o.userData.lodHooked = true;
    hook(o);
    const unit = o.matrixWorld.getMaxScaleOnAxis() || 1;
    const j = jobs.get(g) || { g, unit, split: false };
    j.unit = Math.max(j.unit, unit);
    j.split ||= Array.isArray(o.material);
    jobs.set(g, j);
  };
  scene.updateMatrixWorld(true);
  for (const r of first) r.traverse(visit);
  scene.traverse(visit);

  let worker;
  try {
    worker = new Worker(new URL('./lodworker.js', import.meta.url), { type: 'module' });
  } catch { LOD.done = true; return; }
  const queue = [...jobs.values()];
  let at = 0;
  const finish = () => { worker.terminate(); LOD.done = true; };
  const next = () => {
    if (at >= queue.length) return finish();
    const { g, unit, split } = queue[at];
    const n = g.attributes.position.count;
    const pos = floats(g.attributes.position), nor = floats(g.attributes.normal), uv = g.attributes.uv ? floats(g.attributes.uv) : null;
    const attr = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) {
      attr[i * 5] = nor[i * 3]; attr[i * 5 + 1] = nor[i * 3 + 1]; attr[i * 5 + 2] = nor[i * 3 + 2];
      if (uv) { attr[i * 5 + 3] = uv[i * 2]; attr[i * 5 + 4] = uv[i * 2 + 1]; }
    }
    const index = g.index ? Uint32Array.from(g.index.array) : null;
    const morphs = Object.values(g.morphAttributes).flat();
    const streams = index ? [] : [...Object.values(g.attributes), ...morphs].map((a) => ({ a: floats(a), n: a.itemSize }));
    const all = [{ start: 0, count: index ? index.length : n }];
    const groups = split ? g.groups.map(({ start, count }) => ({ start, count: Math.min(count, all[0].count - start) })) : all;
    worker.postMessage({ id: at, index, pos, attr, streams, groups, levels: LEVELS, unit }, [pos.buffer, attr.buffer, ...(index ? [index.buffer] : []), ...streams.map((s) => s.a.buffer)]);
  };
  worker.onmessage = (e) => {
    const { g } = queue[at];
    const { welded, levels } = e.data;
    if (welded) g.setIndex(new THREE.BufferAttribute(welded, 1));
    g.userData.lod = levels.map((l) => ({ index: new THREE.BufferAttribute(l.index, 1), runs: l.runs, error: l.error }));
    at++;
    next();
  };
  // (without it the game draws as it always did)
  worker.onerror = (e) => { console.warn('lod worker:', e.message); finish(); };
  next();
}
