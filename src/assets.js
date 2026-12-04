// Preloads the scanned CC0 textures, the HDRI and the glTF models (all from
// Poly Haven, fetched by tools/fetch_assets.py) before the château is built.
// If anything fails to load the game still runs on its procedural fallbacks.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const BASE = './assets/';

export const A = { tex: {}, models: {}, hdri: null };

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
  'antique_estoc', 'wine_bottles_01', 'tea_set_01', 'lantern_chandelier_01', 'wooden_candlestick',
  'vintage_oil_lamp', 'antique_ceramic_vase_01', 'brass_vase_01',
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
  await Promise.all(jobs);
  return A;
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
