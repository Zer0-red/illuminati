// Preloads the scanned CC0 textures, the HDRI and the glTF models (all from
// Poly Haven, fetched by tools/fetch_assets.py) before the château is built.
// If anything fails to load the game still runs on its procedural fallbacks.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const BASE = './assets/';

export const A = { tex: {}, models: {}, hdri: null, humans: {} };

// texture set -> maps to load. 'diff'/'grey'/'pattern' are colour (sRGB) maps.
const TEXTURES = {
  marble_checker: ['diff', 'nor', 'rough'],
  marble016: ['diff', 'nor', 'rough'],
  marble021: ['diff', 'nor', 'rough'],
  herringbone_parquet: ['diff', 'nor', 'rough'],
  dark_paneled_wood: ['diff', 'nor', 'rough'],
  quatrefoil_jacquard_fabric: ['pattern', 'nor', 'rough'],
  velour_velvet: ['grey', 'nor'],
  castle_wall_slates: ['diff', 'nor', 'rough'],
  castle_brick_07: ['grey', 'nor', 'rough'],
  floor_tiles_02: ['diff', 'nor', 'rough'],
  large_floor_tiles_02: ['diff', 'nor', 'rough'],
  monastery_stone_floor: ['diff', 'nor', 'rough'],
  large_sandstone_blocks_01: ['diff', 'nor', 'rough'],
  leather_red_02: ['diff', 'nor', 'rough'],
  walnut_veneer: ['diff', 'nor', 'rough'],
  white_plaster_02: ['diff', 'nor'],
  metal_plate_02: ['diff', 'nor', 'rough'],
  rough_linen: ['grey', 'nor'],
};

export const MODEL_IDS = [
  'Chandelier_03', 'ArmChair_01', 'GreenChair_01', 'Sofa_01', 'sofa_02', 'ClassicConsole_01', 'GothicCabinet_01',
  'GothicCommode_01', 'vintage_cabinet_01', 'gothic_coffee_table', 'round_wooden_table_01', 'dining_chair_02',
  'brass_candleholders', 'brass_goblets', 'book_encyclopedia_set_01', 'chess_set', 'fancy_picture_frame_01',
  'fancy_picture_frame_02', 'ornate_mirror_01', 'marble_bust_01', 'lion_head', 'gothic_statue', 'horse_statue_01',
  'mantel_clock_01', 'vintage_grandfather_clock_01', 'large_iron_gate', 'treasure_chest', 'kite_shield',
  'antique_estoc', 'tea_set_01', 'lantern_chandelier_01', 'wooden_candlestick',
  'antique_ceramic_vase_01', 'brass_vase_01',
];

const COLOR_MAPS = new Set(['diff', 'grey', 'pattern']);

export async function loadAssets(onProgress = () => {}) {
  const manager = new THREE.LoadingManager();
  const texLoader = new THREE.TextureLoader(manager);
  const gltf = new GLTFLoader(manager);
  gltf.setMeshoptDecoder(MeshoptDecoder);
  const jobs = [];
  let done = 0;
  const tick = () => onProgress(++done / jobs.length);

  for (const [id, maps] of Object.entries(TEXTURES)) {
    A.tex[id] = {};
    for (const map of maps) {
      jobs.push(
        texLoader.loadAsync(`${BASE}tex/${id}/${map}.webp`).then((t) => {
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.colorSpace = COLOR_MAPS.has(map) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.anisotropy = 8;
          A.tex[id][map] = t;
        }).catch((e) => console.warn('texture', id, map, e)).finally(tick),
      );
    }
  }
  const hdr = new HDRLoader(manager).setDataType(THREE.FloatType);
  // the baked bounce light (src/gi.js), if it has been baked
  jobs.push(fetch(`${BASE}gi.json`).then((r) => (r.ok ? r.json() : null)).then((d) => { A.gi = d; }).catch(() => { A.gi = null; }).finally(tick));
  jobs.push(hdr.loadAsync(`${BASE}hdri/old_hall.hdr`).then((t) => { A.hdri = t; }).catch((e) => console.warn('hdri', e)).finally(tick));
  for (const id of MODEL_IDS) {
    jobs.push(
      gltf.loadAsync(`${BASE}models/${id}.glb`).then((g) => {
        g.scene.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
            glassWithoutTransmission(o);
          }
        });
        A.models[id] = g.scene;
      }).catch((e) => console.warn('model', id, e)).finally(tick),
    );
  }
  // the sculpted heads (tools/humans): a woman's, with the shoulders and
  // breast a low neckline bares, and a man's
  for (const key of ['f', 'm']) {
    const dir = `${BASE}humans/`;
    const tex = (name, srgb, repeat) => texLoader.loadAsync(dir + name).then((t) => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 8;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    });
    jobs.push(Promise.all([
      fetch(dir + key + '.bin').then((r) => r.arrayBuffer()),
      fetch(dir + key + '.json').then((r) => r.json()),
      fetch(dir + key + '_face.bin').then((r) => r.arrayBuffer()),
      tex(key + '_col.webp', true), tex(key + '_nrm.webp'), tex(key + '_rao.webp'), tex('skin_pores.webp', false, true), tex('skin_micro.webp', false, true),
      fetch(dir + 'hair_' + key + '.bin').then((r) => r.arrayBuffer()), tex('hair_lock.webp', true, true), tex('hair_shell.webp', true, true),
    ]).then(([bin, info, face, col, nrm, rao, pores, micro, hair, lock, shell]) => {
      const hg = hairGeometry(hair);
      A.humans[key] = {
        key, geometry: scalp(mouthInside(softenAlae(humanGeometry(bin, info), info), info, new Float32Array(face)), key, hg.userData.headShade), info, face: new Float32Array(face), col, nrm, rao, pores, micro,
        hair: hg, lock, shell,
      };
    }).catch((e) => console.warn('human', key, e)).finally(tick));
  }
  // the gloved hands (tools/humans/build_hands.py): one sculpt, two poses
  jobs.push(fetch(`${BASE}humans/hand.bin`).then((r) => r.arrayBuffer()).then((b) => { A.hands = handPoses(b); })
    .catch((e) => console.warn('hands', e)).finally(tick));
  // the kid gloves' points, creases and crinkles, in the hand's UV layout
  // (tools/humans/glove_detail.py)
  jobs.push(texLoader.loadAsync(`${BASE}humans/glove_detail.webp`).then((t) => { t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; A.gloveDetail = t; })
    .catch((e) => console.warn('glove detail', e)).finally(tick));
  // the gentleman's legs (tools/humans/build_legs.py): breeches, stockings
  // and shoes over the realistic body, skinned to the leg joints
  jobs.push(fetch(`${BASE}humans/legs.bin`).then((r) => r.arrayBuffer()).then((b) => { A.legs = legsAsset(b); })
    .catch((e) => console.warn('legs', e)).finally(tick));
  // the robed figures' cloak and cape, draped in Blender (tools/cloth/drape_robe.py)
  // and the gowns' skirts, hung over their hoops (tools/cloth/drape_gown.py)
  for (const f of ['robe_drape', 'gown_drape']) {
    jobs.push(fetch(`${BASE}cloth/${f}.bin`).then((r) => r.arrayBuffer()).then((b) => { A.drape = Object.assign(A.drape || {}, drapes(b)); })
      .catch((e) => console.warn('drape', f, e)).finally(tick));
  }
  await Promise.all(jobs);
  return A;
}

// 'RDRP': for each mesh its name, its columns round the body (wrapping, from
// the centre front) and rows (neck to hem), then positions, cloth uvs and
// occlusion. Returned by name, e.g. A.drape.cloak0.
function drapes(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x50524452) throw new Error('not a drape');
  const n = dv.getUint32(8, true);
  const out = {};
  let o = 12;
  for (let k = 0; k < n; k++) {
    const len = dv.getUint32(o, true);
    o += 4;
    const name = new TextDecoder().decode(new Uint8Array(buf, o, len));
    o += len + ((4 - (len % 4)) % 4);
    const NA = dv.getUint32(o, true), NR = dv.getUint32(o + 4, true);
    o += 8;
    const N = NA * NR;
    const pos = new Float32Array(buf, o, N * 3);
    o += N * 12;
    const uv = new Float32Array(buf, o, N * 2);
    o += N * 8;
    const ao = new Uint8Array(buf, o, N);
    o += N + ((4 - (N % 4)) % 4);
    out[name] = { name, NA, NR, pos, uv, ao };
  }
  return out;
}

// 'HAND': vertex, index and pose counts; per pose the positions (float) and
// normals (int16); then the UVs (uint16) and the triangles. The sculpt is a
// right hand with the fingers along -z and the palm toward +y; the game's
// hands run their fingers along -y with the back toward +z. geometry(pose,
// left) turns it into that frame, mirrored for a left hand.
// A header (its length, then JSON: counts, the parts' index ranges, the
// joints the legs were straightened to, where the buckles sit), then
// positions, uvs, four joint indices and weights per vertex, and triangles.
// Joints: 0 the pelvis, 1-3 the left thigh, shin, foot, 4-6 the right.
function legsAsset(buf) {
  const n = new Uint32Array(buf, 0, 1)[0];
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const nv = head.vertices;
  let o = 4 + n;
  const take = (T, count) => { const a = new T(buf.slice(o, o + count * T.BYTES_PER_ELEMENT)); o += count * T.BYTES_PER_ELEMENT; return a; };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(take(Float32Array, nv * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(take(Float32Array, nv * 2), 2));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(take(Uint8Array, nv * 4), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(take(Float32Array, nv * 4), 4));
  const I = take(Uint32Array, head.indices);
  g.setIndex(new THREE.BufferAttribute(I, 1));
  head.ranges.forEach((r, i) => g.addGroup(r.start, r.count, i));
  shoeLast(g.attributes.position, I, head.ranges);
  // the breeches were cut over the bare body; under a waistcoat and a coat
  // whose fronts lie close over the belly they are drawn in, so that their
  // waistband does not show through the coat as a belt
  const P = g.attributes.position;
  for (let i = 0; i < nv; i++) {
    const y = P.getY(i), z = P.getZ(i);
    const t = Math.min(1, Math.max(0, (y - 0.86) / 0.14));
    if (t > 0 && z > 0) P.setZ(i, z * (1 - 0.24 * t * t * (3 - 2 * t)));
  }
  g.computeVertexNormals();
  g.computeTangents();
  g.computeBoundingSphere();
  return { geometry: g, parts: head.ranges.map((r) => r.name), joints: head.joints, buckles: head.buckles };
}

// The shoes were made on a last taken from the body's foot, which is slender
// across the ball (some 5 cm) and wide only at the ankle bones: the shoe
// narrowed from the buckle to a point, a blade or a wedge seen from the
// third-person camera. A gentleman's shoe of the 1760s keeps its width, a
// third of its length, from the ball nearly to the end, where the toe is
// rounded off square. Each section in front of the buckle (the upper and the
// sole alike, so the welt stays round it) is widened about the foot's own
// line to that plan; behind it, and at the buckle's seat, nothing moves.
function shoeLast(P, I, ranges) {
  const inShoe = new Uint8Array(P.count);
  for (const r of ranges) if (r.name === 'shoe' || r.name === 'sole') for (let k = r.start; k < r.start + r.count; k++) inShoe[I[k]] = 1;
  const Z0 = -0.08, DZ = 0.01, NB = 32;
  for (const side of [1, -1]) {
    const lo = new Float32Array(NB).fill(1e9), hi = new Float32Array(NB).fill(-1e9);
    let zmax = -1e9;
    for (let i = 0; i < P.count; i++) {
      if (!inShoe[i] || P.getX(i) * side <= 0) continue;
      const x = P.getX(i) * side, z = P.getZ(i), b = Math.min(NB - 1, Math.max(0, Math.round((z - Z0) / DZ)));
      lo[b] = Math.min(lo[b], x); hi[b] = Math.max(hi[b], x); zmax = Math.max(zmax, z);
    }
    // each section's width and middle (a bin the rings missed takes its
    // neighbour's), smoothed along the foot
    let w = [], c = [];
    for (let b = 0, lw = 0, lc = 0; b < NB; b++) {
      if (hi[b] > lo[b]) { lw = hi[b] - lo[b]; lc = (hi[b] + lo[b]) / 2; }
      w.push(lw); c.push(lc);
    }
    for (let p = 0; p < 2; p++) {
      const sm = (a) => a.map((v, b) => (a[Math.max(0, b - 1)] + 2 * v + a[Math.min(NB - 1, b + 1)]) / 4);
      c = sm(c); w = sm(w);
    }
    const at = (a, z) => { const f = Math.min(NB - 1.001, Math.max(0, (z - Z0) / DZ)), b = Math.floor(f); return a[b] + (a[b + 1] - a[b]) * (f - b); };
    const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let i = 0; i < P.count; i++) {
      if (!inShoe[i] || P.getX(i) * side <= 0) continue;
      const z = P.getZ(i);
      const s = ss(0.065, 0.105, z);
      if (s <= 0) continue;
      // the plan: 7.7 cm across the ball, a little less toward the toe,
      // rounded off over the last 4 cm
      const zt = zmax - 0.04;
      const round = z > zt ? Math.sqrt(Math.max(0, 1 - ((z - zt) / 0.046) ** 2)) : 1;
      const want = (0.077 - 0.004 * ss(0.08, 0.16, z)) * round;
      const cw = Math.max(at(w, z), 1e-3);
      const k = 1 + (Math.max(1, want / cw) - 1) * s;
      const cx = at(c, z);
      P.setX(i, side * (cx + (P.getX(i) * side - cx) * k));
    }
  }
}

function handPoses(buf) {
  const [magic, nv, ni, np] = new Uint32Array(buf, 0, 4);
  if (magic !== 0x444e4148) throw new Error('not a HAND mesh');
  let o = 16;
  const take = (T, n, size) => { const a = new T(buf.slice(o, o + n * size)); o += n * size; return a; };
  const poses = [];
  for (let k = 0; k < np; k++) poses.push([take(Float32Array, nv * 3, 4), take(Int16Array, nv * 3, 2)]);
  const uv = take(Uint16Array, nv * 2, 2);
  const idx = take(Uint16Array, ni, 2);
  // (tools/humans/hand_ao.py) how shut in each point is by the rest of the
  // hand, a byte a vertex for every pose, if it was baked
  const occ = buf.byteLength >= o + nv * np ? new Uint8Array(buf, o, nv * np) : null;
  // the occlusion as an attribute of four, one a pose (a hand drawn in one
  // pose only has that pose's in all four)
  const occAttr = (pose) => {
    const a = new Float32Array(nv * 4);
    for (let i = 0; i < nv; i++) {
      for (let c = 0; c < 4; c++) a[i * 4 + c] = occ[Math.min(pose < 0 ? c : pose, np - 1) * nv + i] / 255;
    }
    return new THREE.BufferAttribute(a, 4);
  };
  // one pose into the game's frame, mirrored for a left hand
  const convert = (pose, left) => {
    const [P, N] = poses[Math.min(pose, np - 1)];
    const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3);
    // the sculpt is a large hand; the figures' are a size smaller
    const k = 0.86, m = left ? -k : k;
    for (let i = 0; i < nv; i++) {
      pos[i * 3] = m * P[i * 3]; pos[i * 3 + 1] = k * P[i * 3 + 2]; pos[i * 3 + 2] = -k * P[i * 3 + 1];
      // the stub of forearm above the wrist narrows into the sleeve or the
      // glove's arm, so that its cut edge stays inside them however the
      // wrist bends
      const yw = pos[i * 3 + 1];
      if (yw > 0) {
        const t = Math.min(1, yw / 0.03), f = 1 - 0.3 * t * t * (3 - 2 * t);
        pos[i * 3] *= f; pos[i * 3 + 2] = (pos[i * 3 + 2] + 0.001) * f - 0.001;
      }
      nrm[i * 3] = (left ? -1 : 1) * N[i * 3] / 32767; nrm[i * 3 + 1] = N[i * 3 + 2] / 32767; nrm[i * 3 + 2] = -N[i * 3 + 1] / 32767;
    }
    return [pos, nrm];
  };
  const build = (pos, nrm, left) => {
    const u = new Float32Array(nv * 2);
    for (let i = 0; i < nv * 2; i++) u[i] = uv[i] / 65535;
    const ix = new Uint16Array(idx);
    if (left) for (let t = 0; t < ix.length; t += 3) { const a = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = a; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(u, 2));
    g.setIndex(new THREE.BufferAttribute(ix, 1));
    return g;
  };
  return {
    poses: np,
    geometry(pose, left) {
      const g = build(...convert(pose, left), left);
      if (occ) g.setAttribute('handOcc', occAttr(Math.min(pose, np - 1)));
      g.computeBoundingSphere();
      return g;
    },
    // the relaxed hand, with the other poses (1 closed, 2 open, 3 the
    // pinch) as morph targets: a hand that moves between them
    morphGeometry(left) {
      const [pos, nrm] = convert(0, left);
      const g = build(pos, nrm, left);
      const mp = [], mn = [];
      for (let k = 1; k < np; k++) {
        const [p, n] = convert(k, left);
        for (let i = 0; i < p.length; i++) { p[i] -= pos[i]; n[i] -= nrm[i]; }
        mp.push(new THREE.BufferAttribute(p, 3));
        mn.push(new THREE.BufferAttribute(n, 3));
      }
      g.morphAttributes.position = mp;
      g.morphAttributes.normal = mn;
      if (occ) g.setAttribute('handOcc', occAttr(-1));
      g.morphTargetsRelative = true;
      // (bounds wide enough for the open hand's reach)
      g.computeBoundingSphere();
      g.boundingSphere.radius *= 1.15;
      return g;
    },
  };
}

// 'HAIR' (tools/humans/groom.py): the counts (and from version 2, how many
// of the indices draw the combed surface, the rest being locks; from 3,
// where among the locks the hairline's fine hairs start); positions,
// normals (int16), the strand's direction (int16), UVs along and across the
// hairs (float), shade and alpha (uint8 RGBA), then the triangles.
function hairGeometry(buf) {
  const [magic, version, nv, ni] = new Uint32Array(buf, 0, 4);
  if (magic !== 0x52494148) throw new Error('not a HAIR mesh');
  let o = 16;
  const first = version >= 2 ? new Uint32Array(buf.slice(16, 20))[0] : 0;
  if (version >= 2) o = 20;
  const fuzz = version >= 3 ? new Uint32Array(buf.slice(20, 24))[0] : ni;
  if (version >= 3) o = 24;
  const take = (T, n, size) => { const a = new T(buf.slice(o, o + n * size)); o += n * size; return a; };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(take(Float32Array, nv * 3, 4), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(take(Int16Array, nv * 3, 2), 3, true));
  g.setAttribute('strand', new THREE.BufferAttribute(take(Int16Array, nv * 3, 2), 3, true));
  g.setAttribute('uv', new THREE.BufferAttribute(take(Float32Array, nv * 2, 4), 2));
  g.setAttribute('color', new THREE.BufferAttribute(take(Uint8Array, nv * 4, 1), 4, true));
  g.setIndex(new THREE.BufferAttribute(nv < 65536 ? take(Uint16Array, ni, 2) : take(Uint32Array, ni, 4), 1));
  // (the combed surface, the locks, the hairline's fine hairs)
  if (first) g.addGroup(0, first, 0);
  g.addGroup(first, fuzz - first, 1);
  if (fuzz < ni) g.addGroup(fuzz, ni - fuzz, 2);
  // (from 4, the light the side rolls leave each of the head's vertices)
  if (version >= 4) {
    const nh = new Uint32Array(buf.slice(o, o + 4))[0];
    o += 4;
    g.userData.headShade = take(Uint8Array, nh, 1);
  }
  g.computeBoundingSphere();
  return g;
}

// 'HUMN': vertex count, index count; positions (float), normals and
// tangents (int16, the tangent's w its handedness), UVs (uint16), the weight
// each vertex takes from the head (uint8), then the triangles.
// How much of the jaw's turn a point of the sculpted head follows, in the
// head's frame (tools/humans: info.mouth is the parting of the lips, [y, z]):
// all of it below the lips (and the floor of the mouth inside them), easing
// off over the cheeks from the corners of the mouth, behind the angle of the
// jaw, and down the throat.
export const JAW_PIVOT = [0, -0.03, 0.025];
function jawWeight(x, y, z, info) {
  const m = info.mouth[0];
  const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const ax = Math.abs(x);
  const lip = sm(m + 0.0015, m - 0.0035, y);
  const cheek = sm(m + 0.008, m - 0.032, y - 0.25 * Math.max(0, ax - 0.03));
  const c = sm(0.016, 0.032, ax);
  return (lip * (1 - c) + cheek * c) * sm(-0.03, 0.045, z) * sm(-0.165, -0.115, y);
}

// The sculpt cuts the wings of the nose into the cheek in a sharp fold,
// their bases drawn to points that the light catches as two little fangs
// either side of the nostrils. Rounded off here: the mesh relaxed toward
// its neighbours in a narrow patch at the outer foot of each wing (found
// from the head's landmarks: a little above the base of the septum, about
// two centimetres out, in the groove between wing and cheek, clear of the
// nostril's rim), and its normals there taken again from the faces.
function softenAlae(g, info) {
  const P = g.attributes.position, N = g.attributes.normal, I = g.index.array, n = P.count;
  const yc = info.sn[0] + 0.0075;
  const w = new Float32Array(n);
  let any = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.abs(P.getX(i)), y = P.getY(i) - 1.64, z = P.getZ(i) - 0.01;
    if (z < 0.115 || x > 0.034 || Math.abs(y - yc) > 0.022) continue;
    w[i] = Math.exp(-(((x - 0.0198) / 0.0036) ** 2) - (((y - yc) / 0.006) ** 2)) * Math.min(1, Math.max(0, (z - 0.122) / 0.01));
    if (w[i] > 0.01) any++;
  }
  if (!any) return g;
  const nb = new Map();
  const link = (a, b) => { if (w[a] <= 0.002 && w[b] <= 0.002) return; (nb.get(a) || nb.set(a, new Set()).get(a)).add(b); };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    link(a, b); link(b, a); link(b, c); link(c, b); link(a, c); link(c, a);
  }
  const pos = P.array, tmp = new Float32Array(pos.length);
  const step = (k) => {
    tmp.set(pos);
    for (const [i, set] of nb) {
      if (w[i] <= 0.002) continue;
      let sx = 0, sy = 0, sz = 0;
      for (const j of set) { sx += tmp[j * 3]; sy += tmp[j * 3 + 1]; sz += tmp[j * 3 + 2]; }
      const m = set.size, f = k * Math.min(1, w[i] * 2.5);
      pos[i * 3] += (sx / m - tmp[i * 3]) * f; pos[i * 3 + 1] += (sy / m - tmp[i * 3 + 1]) * f; pos[i * 3 + 2] += (sz / m - tmp[i * 3 + 2]) * f;
    }
  };
  for (let it = 0; it < 24; it++) step(0.5);
  // the normals of the faces about each moved point, weighted by area
  const acc = new Float32Array(n * 3), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  const v = (k, out) => out.set(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (w[a] <= 0.002 && w[b] <= 0.002 && w[c] <= 0.002) continue;
    v(a, A); v(b, B); v(c, C);
    fn.crossVectors(e1.subVectors(B, A), e2.subVectors(C, A));
    for (const k of [a, b, c]) { acc[k * 3] += fn.x; acc[k * 3 + 1] += fn.y; acc[k * 3 + 2] += fn.z; }
  }
  const o = new THREE.Vector3(), r = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    if (w[i] <= 0.002) continue;
    r.set(acc[i * 3], acc[i * 3 + 1], acc[i * 3 + 2]);
    o.fromBufferAttribute(N, i);
    if (r.dot(o) < 0) r.negate();
    r.normalize();
    o.lerp(r, Math.min(1, w[i] * 3)).normalize();
    N.setXYZ(i, o.x, o.y, o.z);
  }
  P.needsUpdate = N.needsUpdate = true;
  g.computeBoundingSphere();
  return g;
}

// How dark each point of the sculpted head is for lying inside the mouth:
// the inner lips and the mouth behind them, found by how far they lie
// behind the face's frontal surface (info.depth, the relief the masks rest
// on, which bridges the parting of the lips). Seen when the jaw drops.
function mouthInside(g, info, face) {
  const d = info.depth, m = info.mouth[0], P = g.attributes.position;
  const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const grid = (x, y) => {
    const fx = Math.min(d.nx - 1.001, Math.max(0, (x - d.x0) / d.step)), fy = Math.min(d.ny - 1.001, Math.max(0, (y - d.y0) / d.step));
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, at = (a, b) => face[b * d.nx + a];
    return (at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - ty) + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * ty;
  };
  // (and in y, the lips' own inner faces, where they meet: the wet red
  // that rolls in from the vermilion at the parting, facing up and down
  // rather than out. The scan's was a pale pink that, bared as the jaw
  // dropped, read as the tip of a tongue.)
  const N = g.attributes.normal;
  const out = new Float32Array(P.count * 2);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i) - 1.64, z = P.getZ(i) - 0.01;
    // (all the way back: the cavity runs ten centimetres into the head,
    // and its back wall, lit as skin, showed as a pale band between the
    // parted lips)
    // (the cavity's walls lie within 3.5cm of the parting every way; any
    // wider, and the jaw's underside, under the mask's relief, went dark)
    // (save the cheeks' inner walls, which face back in toward the middle
    // and run out to four and a half: seen past the corners of the
    // parting from the side, lit as skin, they were a pale crescent in the
    // open mouth. Facing in, they are told from the jaw, which faces out.)
    const inward = N.getX(i) * Math.sign(x) < -0.2;
    if (Math.abs(x) > (inward ? 0.046 : 0.036) || Math.abs(y - m) > 0.036 || z < 0.03 || (Math.abs(y - m) > 0.025 && z > 0.125)) continue;
    const dd = grid(x, y) - z, side = Math.max(1 - sm(0.022, 0.034, Math.abs(x)), sm(0.008, 0.015, dd));
    out[i * 2] = (0.92 + 0.07 * sm(0.02, 0.05, dd)) * sm(0.003, 0.007, dd) * side;
    // (the parting is not level: it dips toward the corners, two
    // millimetres lower at two and a half centimetres out, and runs to
    // three; held to the line through the middle, the faces toward the
    // corners were left the scan's pale pink, a sliver in the open mouth)
    const yc = m - 0.0019 * sm(0.012, 0.027, Math.abs(x));
    out[i * 2 + 1] = sm(0.45, 0.85, Math.abs(N.getY(i))) * (1 - sm(0.0015, 0.0032, Math.abs(y - yc))) * (1 - sm(0.027, 0.033, Math.abs(x)));
  }
  g.setAttribute('mouth', new THREE.BufferAttribute(out, 2));
  return g;
}

// Where the hair grows on the sculpted head, and where a hood's coif
// covers it. 'scalp' x: 1 above the hairline the wig is groomed from
// (tools/humans/groom.py, hairline_elev), fading through the fine hairs
// below it, so that what shows between the combed strands is hair and not
// skin; y: 1 everywhere a full mask does not cover (a hood's black coif
// is worn under it), 0 on the face; z: the light the wig's side rolls
// leave the skin under them (groom.py roll_shade), 1 in the open.
const HAIRLINE = {
  f: [[0, 0.44], [0.25, 0.412], [0.5, 0.335], [0.9, 0.215], [1.08, 0.12], [1.2, 0.02], [1.3, -0.12], [1.37, -0.26], [1.43, -0.2], [1.5, -0.1], [1.65, -0.08], [1.8, -0.1], [1.95, -0.22], [2.05, -0.42], [2.3, -0.69], [2.58, -0.83], [2.85, -0.775], [Math.PI, -0.755]],
  m: [[0, 0.42], [0.5, 0.37], [0.9, 0.27], [1.15, 0.2], [1.55, 0.16], [1.85, 0.08], [2.05, -0.45], [2.35, -0.83], [2.8, -0.98], [Math.PI, -1.0]],
};
function hairlineElev(az, key) {
  const pts = HAIRLINE[key], a = Math.abs(az);
  for (let k = 1; k < pts.length; k++) {
    if (a <= pts[k][0]) { const t = (a - pts[k - 1][0]) / (pts[k][0] - pts[k - 1][0]); return pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t; }
  }
  return pts[pts.length - 1][1];
}
// (the hairline's small irregularities, as groom.py's jag)
function hairJag(a, key) {
  if (key === 'f') {
    const t = Math.min(1, Math.max(0, (Math.abs(a) - 2.2) / 0.4)), bk = t * t * (3 - 2 * t);
    const nape = bk * (0.016 * Math.sin(a * 13 + 1.1) + 0.011 * Math.sin(a * 27 + 0.3) + 0.007 * Math.sin(a * 49 + 2.4)) - 0.022 * Math.exp(-(((Math.abs(a) - Math.PI) / 0.3) ** 2));
    return 0.012 * Math.exp(-((a / 0.1) ** 2)) + 0.006 * Math.sin(a * 23 + 0.7) + 0.005 * Math.sin(a * 41 + 2.1) + 0.004 * Math.sin(a * 67) + nape;
  }
  return 0.035 * Math.exp(-((a / 0.12) ** 2)) - 0.012 * Math.exp(-(((Math.abs(a) - 0.75) / 0.18) ** 2)) + 0.016 * Math.sin(a * 23 + 0.7) + 0.011 * Math.sin(a * 41 + 2.1) + 0.007 * Math.sin(a * 67);
}
// The same root line (hairlineElev - 0.03 + hairJag, the elevation about
// the skull's centre where groom.py roots the combed hair) as a GLSL
// function, so the skin shader can place the fine hairs and the nape's
// fade against it per pixel rather than per vertex.
export function hairRootGLSL(key) {
  const pts = HAIRLINE[key], f = (v) => v.toFixed(4);
  let s = `float hairRoot( float az ) {\n  float a = abs( az ), e = ${f(pts[pts.length - 1][1])};\n`;
  for (let k = pts.length - 1; k >= 1; k--) {
    const [a0, e0] = pts[k - 1], [a1, e1] = pts[k];
    s += `  if ( a <= ${f(a1)} ) e = mix( ${f(e0)}, ${f(e1)}, ( a - ${f(a0)} ) / ${f(a1 - a0)} );\n`;
  }
  s += key === 'f'
    ? `  float bk = smoothstep( 2.2, 2.6, a );
  e += 0.012 * exp( - pow( az / 0.1, 2.0 ) ) + 0.006 * sin( az * 23.0 + 0.7 ) + 0.005 * sin( az * 41.0 + 2.1 ) + 0.004 * sin( az * 67.0 )
    + bk * ( 0.016 * sin( az * 13.0 + 1.1 ) + 0.011 * sin( az * 27.0 + 0.3 ) + 0.007 * sin( az * 49.0 + 2.4 ) ) - 0.022 * exp( - pow( ( a - 3.14159 ) / 0.3, 2.0 ) );\n`
    : `  e += 0.035 * exp( - pow( az / 0.12, 2.0 ) ) - 0.012 * exp( - pow( ( a - 0.75 ) / 0.18, 2.0 ) ) + 0.016 * sin( az * 23.0 + 0.7 ) + 0.011 * sin( az * 41.0 + 2.1 ) + 0.007 * sin( az * 67.0 );\n`;
  return s + '  return e - 0.03;\n}\n';
}
function scalp(g, key, shade) {
  const P = g.attributes.position, out = new Float32Array(P.count * 3);
  const sh = shade && shade.length === P.count ? shade : null;
  for (let i = 0; i < P.count; i++) out[i * 3 + 2] = sh ? sh[i] / 255 : 1;
  const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i) - 1.64, z = P.getZ(i) - 0.01;
    if (y < -0.3) continue;
    // about the skull's centre, as groom.py lays the hair
    const qx = x, qy = y - 0.02, qz = z - 0.035, r = Math.hypot(qx, qy, qz);
    const az = Math.atan2(qx, qz), el = Math.asin(Math.max(-1, Math.min(1, qy / r)));
    const root = hairlineElev(az, key) - 0.03 + hairJag(az, key);
    const ear = Math.abs(x) > 0.0855 && y > -0.085 && y < 0.055 && z > -0.04 && z < 0.085;
    // (from just above the roots: at the hairline itself the shell's
    // sparse fine hairs lie over bare skin, and the tint grows in under
    // them as they thicken, longest at the nape; below 0.3, where the skin
    // shader draws the fine short hairs in front of the hairline, no tint)
    const back = Math.max(0, -Math.cos(az));
    // (at a lady's nape, where her hair thins out over the skin gradually
    // and unevenly, the tint reaches further down the neck under its fine
    // hairs: groom.py's longer fade there)
    const nk = key === 'f' ? sm(2.2, 2.6, Math.abs(az)) : 0;
    out[i * 3] = ear || y < -0.16 ? 0 : sm(root - 0.07 - 0.02 * back - 0.05 * nk, root + 0.035 + 0.04 * back - 0.025 * nk, el);
    // a full mask's outline (characters.js maskOutline), a little inside its edge
    const e = Math.hypot(x / 0.078, (y + 0.0065) / 0.1155);
    out[i * 3 + 1] = Math.max(sm(0.9, 0.98, e), sm(0.075, 0.045, z));
  }
  g.setAttribute('scalp', new THREE.BufferAttribute(out, 3));
  return g;
}

function humanGeometry(buf, info) {
  const [magic, , nv, ni] = new Uint32Array(buf, 0, 4);
  if (magic !== 0x4e4d5548) throw new Error('not a HUMN mesh');
  let o = 16;
  const take = (T, n, size) => { const a = new T(buf.slice(o, o + n * size)); o += n * size; return a; };
  const pos = take(Float32Array, nv * 3, 4);
  const nrm = take(Int16Array, nv * 3, 2);
  const tan = take(Int16Array, nv * 4, 2);
  const uv = take(Uint16Array, nv * 2, 2);
  const w = take(Uint8Array, nv, 1);
  if (nv % 2) o++;
  const idx = nv < 65536 ? take(Uint16Array, ni, 2) : take(Uint32Array, ni, 4);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
  g.setAttribute('tangent', new THREE.BufferAttribute(tan, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  // four "bones": the body (0), the head (1), the jaw (2), which carries
  // the lower lip, the chin and the skin over the mandible, and the neck
  // (3), which turns half as far as the head: the neck's skin passes from
  // the body to the neck and from the neck to the head. (Passing straight
  // from the body to a head turned well round, the neck's skin was wrung
  // thin at the turn, a sixth of its girth gone at a head turned 70°)
  const si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4);
  for (let i = 0; i < nv; i++) {
    const h = w[i] / 255, j = info ? jawWeight(pos[i * 3], pos[i * 3 + 1] - 1.64, pos[i * 3 + 2] - 0.01, info) : 0;
    const lo = Math.min(1, 2 * h), hi = Math.max(0, 2 * h - 1);
    si[i * 4 + 1] = 1;
    si[i * 4 + 2] = 2;
    si[i * 4 + 3] = 3;
    sw[i * 4] = 1 - lo;
    sw[i * 4 + 1] = hi * (1 - j);
    sw[i * 4 + 2] = hi * j;
    sw[i * 4 + 3] = lo - hi;
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

// A single transmissive material anywhere in view makes three.js draw every
// opaque object a second time, into the texture the glass refracts. The
// crystal drops and the wine bottles are too small to show that refraction,
// so they become blended glass, the wine inside a deep tinted layer drawn
// before the glass over it, and the scene is drawn once.
function glassWithoutTransmission(o) {
  const m = o.material;
  if (!m || !(m.transmission > 0)) return;
  m.transmission = 0;
  m.transparent = true;
  m.depthWrite = false;
  if (/wine_(red|clear|light_red)/.test(m.name)) {
    m.opacity = 0.84;
    // the pale wines take the green-gold of the bottle they are seen through
    if (/clear/.test(m.name)) m.color.setRGB(0.6, 0.62, 0.3);
    else m.color.multiplyScalar(0.5);
    m.roughness = Math.min(m.roughness, 0.06);
    o.renderOrder = 1;
  } else {
    // thin glass: mostly the reflection of the room, a little of its tint
    const bottle = /glass/.test(m.name) && /wine/.test(m.name);
    m.opacity = Math.min(m.opacity, bottle ? 0.16 : 0.42);
    m.roughness = Math.min(m.roughness, 0.08);
    m.envMapIntensity = (m.envMapIntensity || 1) * (bottle ? 2.5 : 1.6);
    o.renderOrder = 2;
  }
  m.needsUpdate = true;
}

// A material-specific view of a shared texture (same image, own repeat).
export function texView(id, map, repeat = 1, rotation = 0) {
  const src = A.tex[id] && A.tex[id][map];
  if (!src) return null;
  if (repeat === 1 && rotation === 0) return src;
  const t = src.clone();
  t.repeat.set(repeat, repeat);
  t.rotation = rotation;
  t.needsUpdate = true;
  return t;
}

// A scaled, positioned copy of a loaded model, or null if it did not load.
// `height` (or `width`) fits the model to a real-world size in metres.
export function model(id, { height, width, depth } = {}) {
  const src = A.models[id];
  if (!src) return null;
  const obj = src.clone(true);
  if (height || width || depth) {
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const k = height ? height / size.y : width ? width / size.x : depth / size.z;
    obj.scale.multiplyScalar(k);
  }
  return obj;
}
