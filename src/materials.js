// Shared material palette for the château.
import * as THREE from 'three';
import * as T from './textures.js';

let M = null;

export function materials() {
  if (M) return M;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const stoneF = T.stoneFloor();
  const stoneW = T.stoneWall();
  const panel = T.woodPanel();
  const coffer = T.plasterCoffer();

  M = {
    marble: std({ map: T.marbleChecker(), roughness: 0.3, metalness: 0.0, envMapIntensity: 0.7 }),
    parquet: std({ map: T.parquet(), roughness: 0.45, metalness: 0.0, envMapIntensity: 0.5 }),
    stoneFloor: std({ map: stoneF.map, normalMap: stoneF.normal, roughness: 0.85, metalness: 0 }),
    stoneWall: std({ map: stoneW.map, normalMap: stoneW.normal, roughness: 0.9, metalness: 0 }),
    damaskRed: std({ map: T.damask(), roughness: 0.75, metalness: 0.05 }),
    damaskGreen: std({ map: T.damask('#0c1a12', 'rgba(150,120,60,0.28)', 'damask-green'), roughness: 0.75 }),
    damaskBlack: std({ map: T.damask('#120c0e', 'rgba(120,90,50,0.3)', 'damask-black'), roughness: 0.75 }),
    panel: std({ map: panel.map, normalMap: panel.normal, roughness: 0.5, metalness: 0.0, envMapIntensity: 0.6 }),
    coffer: std({ map: coffer.map, normalMap: coffer.normal, roughness: 0.8 }),
    darkWood: std({ color: 0x24120a, roughness: 0.45, metalness: 0.0, envMapIntensity: 0.6 }),
    blackWood: std({ color: 0x0d0706, roughness: 0.35, metalness: 0.0, envMapIntensity: 0.6 }),
    gold: std({ color: 0xc59a42, roughness: 0.28, metalness: 1.0, envMapIntensity: 1.2 }),
    oldGold: std({ color: 0x8a6a2c, roughness: 0.4, metalness: 1.0, envMapIntensity: 1.0 }),
    iron: std({ color: 0x1b1a1a, roughness: 0.55, metalness: 0.85, envMapIntensity: 0.6 }),
    brass: std({ color: 0xa07a3a, roughness: 0.35, metalness: 1.0 }),
    wax: std({ color: 0xe8dfc8, roughness: 0.6, emissive: 0x3a2a10, emissiveIntensity: 0.4 }),
    redWax: std({ color: 0x5a0a0c, roughness: 0.6 }),
    crystal: std({ color: 0xffffff, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.55, envMapIntensity: 2.0, emissive: 0x332211 }),
    velvet: std({ color: 0x4a0710, roughness: 0.95, metalness: 0 }),
    velvetBlack: std({ color: 0x0b0809, roughness: 0.95 }),
    leather: std({ color: 0x2a0e08, roughness: 0.55, metalness: 0.0 }),
    linen: std({ color: 0xd8d0bf, roughness: 0.9 }),
    marbleWhite: std({ color: 0xcfc8bc, roughness: 0.25, envMapIntensity: 0.7 }),
    marbleBlack: std({ color: 0x0e0c0d, roughness: 0.2, envMapIntensity: 0.9 }),
    plaster: std({ color: 0x2a2220, roughness: 0.9 }),
    books: std({ map: T.bookSpines(), roughness: 0.8 }),
    carpet: std({ map: T.carpet(), roughness: 1.0 }),
    rug: std({ color: 0x2e0a0c, roughness: 1.0 }),
    void: new THREE.MeshBasicMaterial({ color: 0x000000 }),
    ember: std({ color: 0x1a0500, emissive: 0xff4a10, emissiveIntensity: 1.6, roughness: 1 }),
    windowGlass: new THREE.MeshBasicMaterial({ map: T.windowGlass(), color: 0x9aa8d0, fog: true }),
    eyeGlow: new THREE.MeshBasicMaterial({ map: T.eyeEmblem(), transparent: true, color: 0xffd38a, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }),
    eyeGold: std({ map: T.eyeEmblem(), transparent: true, alphaTest: 0.3, metalness: 1, roughness: 0.3, color: 0xffe0a0, emissive: 0x3a2400, emissiveMap: T.eyeEmblem() }),
    banner: std({ map: T.banner(), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }),
    mosaic: std({ map: T.floorMosaic(), transparent: true, roughness: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 0.9 }),
    shaft: new THREE.MeshBasicMaterial({ map: T.lightShaft(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0.35, fog: false }),
    blob: new THREE.MeshBasicMaterial({ map: T.blobShadow(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
    paper: std({ color: 0xcfc1a0, roughness: 0.9, side: THREE.DoubleSide }),
    bone: std({ color: 0xb9ad94, roughness: 0.7 }),
    fabricDark: std({ color: 0x15101a, roughness: 0.9 }),
    green: std({ color: 0x0f3a24, roughness: 0.3, transparent: true, opacity: 0.85, emissive: 0x0a2a14, emissiveIntensity: 0.8 }),
    globe: std({ color: 0x5a4a2a, roughness: 0.6 }),
    vaultSteel: std({ color: 0x3a3632, roughness: 0.35, metalness: 0.9, envMapIntensity: 1.0 }),
    goldBar: std({ color: 0xd8a83a, roughness: 0.2, metalness: 1.0, envMapIntensity: 1.5 }),
  };
  return M;
}

const portraitCache = new Map();
export function portraitMaterial(opts) {
  if (!portraitCache.has(opts.seed)) {
    portraitCache.set(opts.seed, new THREE.MeshStandardMaterial({ map: T.portrait(opts), roughness: 0.55, metalness: 0 }));
  }
  return portraitCache.get(opts.seed);
}
