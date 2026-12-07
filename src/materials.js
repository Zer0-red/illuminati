// Shared material palette for the château.
import * as THREE from 'three';
import * as T from './textures.js';
import { texView } from './assets.js';
import { parallax } from './pom.js';
import { windowMaterial } from './window.js';

let M = null;

export function materials() {
  if (M) return M;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const stoneF = T.stoneFloor();
  const stoneW = T.stoneWall();
  const panel = T.woodPanel();
  const coffer = T.plasterCoffer();

  // Scanned PBR set (Poly Haven, CC0) or the procedural fallback.
  // `col` is the colour map name; `rep` rescales the texture on world UVs.
  const pbr = (id, { col = 'diff', rep = 1, rot = 0, normalScale = 1, ...o }, fallback) => {
    const map = texView(id, col, rep, rot);
    if (!map) return std(fallback);
    const nor = texView(id, 'nor', rep, rot);
    const rough = texView(id, 'rough', rep, rot);
    const mat = std({ map, normalMap: nor, roughnessMap: rough, roughness: 1, ...o });
    if (nor) mat.normalScale.setScalar(normalScale);
    return mat;
  };
  const fabric = (id, col, color, sheenColor, o = {}, fallback = {}) => {
    const map = texView(id, col, o.rep || 1);
    if (!map) return std({ color, roughness: 0.9, ...fallback });
    return new THREE.MeshPhysicalMaterial({
      map, normalMap: texView(id, 'nor', o.rep || 1), color, roughness: 0.85, metalness: 0,
      sheen: 1, sheenColor, sheenRoughness: 0.45, envMapIntensity: 0.4,
    });
  };

  // silk damask on the walls: one weave, three colourways, ~1.6 m repeat
  const dam = T.damaskSet();
  // The figure is in the weave, not the dye: the satin floats run up the
  // wall and the ground's across, so the light finds the one or the other,
  // and the gloss of a dyed silk is coloured by the silk.
  const damask = (ground, motif, key) => {
    const silk = new THREE.Color(motif).getHSL({});
    const mat = new THREE.MeshPhysicalMaterial({
      map: T.damaskColor(ground, motif, key), normalMap: dam.normal, roughnessMap: dam.rough, roughness: 1,
      anisotropyMap: dam.aniso, anisotropy: 0.75,
      specularColor: new THREE.Color().setHSL(silk.h, Math.min(1, silk.s * 0.6), 0.7), specularIntensity: 0.85,
      envMapIntensity: 0.6,
    });
    mat.normalScale.setScalar(0.6);
    // (a repeat of 1.6 m: the figure as broad as a damask's for a great room)
    for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.anisotropyMap]) t.repeat.set(1.9, 1.9);
    return mat;
  };

  M = {
    marble: pbr('marble_checker', { color: 0xbab2a8, roughness: 2.4, envMapIntensity: 0.9, normalScale: 0.6 }, { map: T.marbleChecker(), roughness: 0.3, envMapIntensity: 0.7 }),
    parquet: pbr('herringbone_parquet', { color: 0xa47058, roughness: 2.1, envMapIntensity: 0.6, rep: 1.4 }, { map: T.parquet(), roughness: 0.45, envMapIntensity: 0.5 }),
    // honed limestone dalles in running courses, the floor of the offices
    dalle: pbr('floor_tiles_02', { color: 0x8a8274, envMapIntensity: 0.45, normalScale: 1.1 }, { map: stoneF.map, normalMap: stoneF.normal, roughness: 0.8 }),
    // Belgian bluestone in metre squares, honed, under the Sanctum's rite
    bluestone: pbr('large_floor_tiles_02', { color: 0x9a989c, envMapIntensity: 0.55, normalScale: 1.0 }, { map: stoneF.map, normalMap: stoneF.normal, roughness: 0.7 }),
    flagstone: pbr('monastery_stone_floor', { color: 0x8a8078, envMapIntensity: 0.4, normalScale: 2.2 }, { map: stoneF.map, normalMap: stoneF.normal, roughness: 0.85 }),
    // dressed limestone for the piers, ribs and arches below ground
    ashlar: pbr('large_sandstone_blocks_01', { color: 0x9a9184, envMapIntensity: 0.3, normalScale: 1.3 }, { color: 0x7a7068, roughness: 0.9 }),
    stoneWall: pbr('castle_wall_slates', { color: 0x9a928c, roughness: 2.4, envMapIntensity: 0.3, normalScale: 1.5 }, { map: stoneW.map, normalMap: stoneW.normal, roughness: 0.9 }),
    damaskRed: damask('#3c0a10', '#4e1019', 'red'),
    damaskGreen: damask('#0f2217', '#173022', 'green'),
    damaskBlack: damask('#161012', '#221a1d', 'black'),
    panel: pbr('dark_paneled_wood', { color: 0xb08878, envMapIntensity: 0.7, rep: 0.5 }, { map: panel.map, normalMap: panel.normal, roughness: 0.5, envMapIntensity: 0.6 }),
    coffer: std({ map: coffer.map, normalMap: coffer.normal, roughness: 0.8 }),
    darkWood: pbr('walnut_veneer', { color: 0x5a3a2c, envMapIntensity: 0.7, rep: 0.8 }, { color: 0x24120a, roughness: 0.45, envMapIntensity: 0.6 }),
    blackWood: pbr('walnut_veneer', { color: 0x231612, envMapIntensity: 0.7, rep: 0.8 }, { color: 0x0d0706, roughness: 0.35, envMapIntensity: 0.6 }),
    brick: pbr('castle_brick_07', { col: 'grey', color: 0x6a5c54, envMapIntensity: 0.3, normalScale: 1.3 }, { color: 0x3a2e2a, roughness: 0.9 }),
    gold: std({ color: 0xc59a42, roughness: 0.28, metalness: 1.0, envMapIntensity: 1.2 }),
    oldGold: std({ color: 0x8a6a2c, roughness: 0.4, metalness: 1.0, envMapIntensity: 1.0 }),
    iron: std({ color: 0x1b1a1a, roughness: 0.55, metalness: 0.85, envMapIntensity: 0.6 }),
    brass: std({ color: 0xa07a3a, roughness: 0.35, metalness: 1.0 }),
    wax: std({ color: 0xe8dfc8, roughness: 0.6, emissive: 0x3a2a10, emissiveIntensity: 0.4 }),
    redWax: std({ color: 0x5a0a0c, roughness: 0.6 }),
    crystal: std({ color: 0xffffff, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.55, envMapIntensity: 2.0, emissive: 0x332211 }),
    velvet: fabric('velour_velvet', 'grey', 0x5a0a14, new THREE.Color(0xc03048), { rep: 2 }, { color: 0x4a0710, roughness: 0.95 }),
    velvetBlack: fabric('velour_velvet', 'grey', 0x141012, new THREE.Color(0x3a3036), { rep: 2 }, { color: 0x0b0809, roughness: 0.95 }),
    leather: pbr('leather_red_02', { color: 0x7a4a3a, envMapIntensity: 0.6 }, { color: 0x2a0e08, roughness: 0.55 }),
    linen: fabric('rough_linen', 'grey', 0xd8d0bf, new THREE.Color(0xffffff), { rep: 3 }, { color: 0xd8d0bf, roughness: 0.9 }),
    // scanned statuary white and Nero Marquina (ambientCG); the colour factors
    // bring the scans to the tone of the room, the roughness factors scale the
    // polish map (≈0.11) to the finish wanted
    marbleWhite: pbr('marble021', { color: 0xbcb5aa, roughness: 2.2, envMapIntensity: 0.7, normalScale: 0.4 }, { map: T.marbleVeins(), color: 0xe4ddd2, roughness: 0.25, envMapIntensity: 0.7 }),
    agedMarble: std({ map: T.marbleVeins([176, 166, 150], [104, 94, 82], 'veins-aged', 23), color: 0xbab2a6, roughness: 0.5, envMapIntensity: 0.5 }),
    // carved limestone for the tombs below, and the shadow at the back of a niche
    limestone: std({ map: T.marbleVeins([168, 158, 140], [146, 136, 120], 'veins-lime', 31), color: 0xb2aa9c, roughness: 0.72, envMapIntensity: 0.35 }),
    limestoneDeep: std({ map: T.marbleVeins([168, 158, 140], [146, 136, 120], 'veins-lime', 31), color: 0x5e554c, roughness: 0.95, envMapIntensity: 0.08 }),
    marbleBlack: pbr('marble016', { color: 0x9c9a9a, roughness: 1.75, envMapIntensity: 0.9, normalScale: 0.4 }, { map: T.marbleVeins([16, 14, 15], [120, 104, 90], 'veins-black', 5), roughness: 0.2, envMapIntensity: 0.9 }),
    // honed, for tall architecture lit at grazing angles by nearby candles
    marbleHoned: pbr('marble016', { color: 0x9c9a9a, roughness: 4.4, envMapIntensity: 0.6, normalScale: 0.4 }, { map: T.marbleVeins([16, 14, 15], [120, 104, 90], 'veins-black', 5), roughness: 0.5, envMapIntensity: 0.6 }),
    // satin: a chimneypiece's faces and returns, close to a wall of lit
    // damask, mirrored it at a slant as bars of white paint
    marbleSatin: pbr('marble016', { color: 0x9c9a9a, roughness: 3.0, envMapIntensity: 0.55, normalScale: 0.4 }, { map: T.marbleVeins([16, 14, 15], [120, 104, 90], 'veins-black', 5), roughness: 0.34, envMapIntensity: 0.55 }),
    plaster: std({ color: 0x2a2220, roughness: 0.9 }),
    books: std({ map: T.bookSpines(), roughness: 0.8 }),
    fringe: std({ map: T.fringe(), alphaTest: 0.5, roughness: 0.95, side: THREE.DoubleSide }),
    void: new THREE.MeshBasicMaterial({ color: 0x000000 }),
    ember: std({ color: 0x1a0500, emissive: 0xff4a10, emissiveIntensity: 1.6, roughness: 1 }),
    windowGlass: windowMaterial(),
    eyeGlow: new THREE.MeshBasicMaterial({ map: T.halo(), transparent: true, color: 0xffd38a, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }),
    eyeGold: std({ map: T.eyeEmblem(), transparent: true, alphaTest: 0.3, metalness: 1, roughness: 0.3, color: 0xffe0a0, emissive: 0x3a2400, emissiveMap: T.eyeEmblem() }),
    // crimson silk with its Eye couched in gold thread (bannerSet)
    banner: (() => {
      const bs = T.bannerSet();
      return new THREE.MeshPhysicalMaterial({
        map: bs.map, alphaTest: 0.5, side: THREE.DoubleSide,
        roughnessMap: bs.orm, metalnessMap: bs.orm, roughness: 1, metalness: 1, normalMap: bs.normal,
        sheen: 0.6, sheenColor: new THREE.Color(0x8a2028), sheenRoughness: 0.45, envMapIntensity: 0.5,
      });
    })(),
    bullion: std({ map: T.bullionFringe(), alphaTest: 0.45, side: THREE.DoubleSide, metalness: 0.75, roughness: 0.42, envMapIntensity: 0.6 }),
    mosaic: std({ map: T.floorMosaic(), transparent: true, roughness: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 0.4 }),
    shaft: shaftMaterial(T.lightShaft(), 0.26),
    blob: new THREE.MeshBasicMaterial({ map: T.blobShadow(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
    paper: std({ color: 0xb9a888, roughness: 0.9, side: THREE.DoubleSide }),
    bone: std({ color: 0xb9ad94, roughness: 0.7 }),
    fabricDark: std({ color: 0x15101a, roughness: 0.9 }),
    green: std({ color: 0x0f3a24, roughness: 0.3, transparent: true, opacity: 0.85, emissive: 0x0a2a14, emissiveIntensity: 0.8 }),
    globe: std({ map: T.globeMap(), roughness: 0.32, envMapIntensity: 0.9 }),
    horizon: std({ map: T.horizonRing(), roughness: 0.6, envMapIntensity: 0.3 }),
    ledgerPaper: std({ map: T.scriptPage('ledger', 1), color: 0xc8bca6, roughness: 0.85, envMapIntensity: 0.2 }),
    letterPaper: std({ map: T.scriptPage('letter', 2), color: 0xc8bca6, roughness: 0.85, envMapIntensity: 0.2, side: THREE.DoubleSide }),
    inscription: std({ map: T.inscription('NIHIL \u00b7 SINE \u00b7 OCULO'), alphaTest: 0.45, metalness: 0.85, roughness: 0.32, color: 0xffe2a8, envMapIntensity: 1.3 }),
    inscriptionRotaldi: std({ map: T.inscription('DOMVS \u00b7 ROTALDI'), alphaTest: 0.45, metalness: 0.85, roughness: 0.32, color: 0xffe2a8, envMapIntensity: 1.3 }),
    inscriptionDecima: std({ map: T.inscription('DECIMA'), alphaTest: 0.45, metalness: 0.9, roughness: 0.4, color: 0x2a1c10, envMapIntensity: 0.6 }),
    // red lacquer under a hard varnish: the field of the Rotaldi arms
    crestRed: new THREE.MeshPhysicalMaterial({ color: 0x5e0a0e, roughness: 0.5, clearcoat: 0.7, clearcoatRoughness: 0.16, envMapIntensity: 0.7 }),
    inscriptionOrdo: std({ map: T.inscription('ORDO \u00b7 AB \u00b7 CHAO'), alphaTest: 0.45, metalness: 0.85, roughness: 0.32, color: 0xffe2a8, envMapIntensity: 1.3 }),
    inkGlass: std({ color: 0x0b0d12, roughness: 0.06, envMapIntensity: 1.4 }),
    paperRoll: std({ map: T.paperRoll(), roughness: 0.82, envMapIntensity: 0.2, side: THREE.DoubleSide }),
    mapSheet: std({ map: T.globeMap(), roughness: 0.8, envMapIntensity: 0.2, side: THREE.DoubleSide }),
    vaultSteel: pbr('metal_plate_02', { color: 0x8a847c, metalness: 0.85, envMapIntensity: 1.0 }, { color: 0x3a3632, roughness: 0.35, metalness: 0.9, envMapIntensity: 1.0 }),
    cofferField: pbr('white_plaster_02', { color: 0x3a2224, envMapIntensity: 0.25 }, { color: 0x24161a, roughness: 0.9 }),
    plasterCeil: pbr('white_plaster_02', { color: 0x3a302a, envMapIntensity: 0.3 }, { color: 0x2a2220, roughness: 0.9 }),
    goldBar: std({ color: 0xd0a03a, roughness: 0.32, metalness: 1.0, envMapIntensity: 1.3 }),
  };
  // Polished floors: keep their reflections of the room, but tame the
  // specular glint of nearby lamps, which otherwise blooms into orbs.
  const soften = (mat, specularIntensity, roughness) => {
    if (!mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) return mat;
    const p = new THREE.MeshPhysicalMaterial();
    THREE.MeshStandardMaterial.prototype.copy.call(p, mat);
    p.type = 'MeshPhysicalMaterial';
    p.defines = { STANDARD: '', PHYSICAL: '' };
    p.specularIntensity = specularIntensity;
    p.specularColor = new THREE.Color(1, 1, 1);
    if (roughness) p.roughness = roughness;
    return p;
  };
  M.parquet = soften(M.parquet, 0.35, 2.4);
  M.marble = soften(M.marble, 0.6);
  // stone that has depth: the relief of the joints, marched per pixel
  parallax(M.stoneWall, { depth: 0.028 });
  parallax(M.flagstone, { depth: 0.03 });
  parallax(M.ashlar, { depth: 0.014 });
  parallax(M.brick, { depth: 0.022, lo: 0.01, hi: 0.12 });
  return M;
}

const portraitCache = new Map();
// Additive moonlight shaft that fades when seen edge-on or from close by, so
// the crossed planes never stack into a white sheet in front of the camera.
function shaftMaterial(map, opacity) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, opacity: { value: opacity } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vView;
      varying vec3 vNormal;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float opacity;
      varying vec2 vUv;
      varying vec3 vView;
      varying vec3 vNormal;
      void main() {
        vec4 t = texture2D(map, vUv);
        float facing = abs(dot(normalize(-vView), normalize(vNormal)));
        float fade = smoothstep(0.12, 0.55, facing) * smoothstep(1.0, 4.5, -vView.z);
        gl_FragColor = vec4(t.rgb, t.a * opacity * fade);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

// Portraits start as their painted ground; portraits.js later renders each
// sitter and swaps in the finished painting.
// A knotted rug of `w` x `d` metres (a runner: one repeat of `d`), its pile
// a fine tiling normal over the painted design, with a soft woollen sheen.
const rugs = new Map();
export function rugMaterial(w, d, style = 'crimson', runner = false) {
  const key = `${w}-${d}-${style}-${runner}`;
  if (!rugs.has(key)) {
    const pile = T.pileNormal().clone();
    pile.repeat.set(w / 0.25, d / 0.25);
    pile.needsUpdate = true;
    const map = T.rugTexture(w, d, { style, runner });
    const mat = new THREE.MeshPhysicalMaterial({
      map, normalMap: pile, roughness: 0.92, metalness: 0, envMapIntensity: 0.3,
      sheen: 0.7, sheenColor: new THREE.Color(0x8a5a48), sheenRoughness: 0.55,
    });
    mat.normalScale.setScalar(0.6);
    rugs.set(key, mat);
  }
  return rugs.get(key);
}

export function portraitMaterial(opts) {
  if (!portraitCache.has(opts.seed)) {
    // a faint emissive lift stands in for the gallery's picture lights
    const map = T.portrait(opts);
    const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.42, metalness: 0, emissive: 0xfff0dc, emissiveMap: map, emissiveIntensity: 0.32 });
    mat.userData.portrait = opts;
    portraitCache.set(opts.seed, mat);
  }
  return portraitCache.get(opts.seed);
}

export function portraitMaterials() {
  return [...portraitCache.values()];
}
