// Masked, cloaked figures assembled from lathe and primitive geometry.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { maskTexture, featherTexture } from './textures.js';
import { materials } from './materials.js';

const geoCache = new Map();
const matCache = new Map();

function geo(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}

function cloth(color) {
  const k = 'cloth-' + color;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.0 }));
  return matCache.get(k);
}

function maskMat(type) {
  const k = 'mask-' + type;
  if (!matCache.has(k)) {
    const metal = type === 'gold' || type === 'gm' || type === 'silver';
    matCache.set(k, new THREE.MeshStandardMaterial({
      map: maskTexture(type),
      alphaTest: 0.5,
      roughness: metal ? 0.25 : type === 'sentinel' || type === 'red' ? 0.15 : 0.35,
      metalness: metal ? 0.9 : 0.05,
      envMapIntensity: metal ? 1.4 : 0.8,
      side: THREE.DoubleSide,
    }));
  }
  return matCache.get(k);
}

function prep(g) {
  const out = g.index ? g.toNonIndexed() : g.clone();
  for (const n of Object.keys(out.attributes)) if (!['position', 'normal', 'uv'].includes(n)) out.deleteAttribute(n);
  return out;
}

function lathe(points, segs = 20) {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segs);
}

const PROFILES = {
  robe: [[0.0, 0], [0.46, 0], [0.45, 0.06], [0.38, 0.5], [0.31, 0.9], [0.27, 1.12], [0.26, 1.3], [0.23, 1.42], [0.13, 1.5], [0.07, 1.53], [0.0, 1.54]],
  gown: [[0.0, 0], [0.6, 0], [0.56, 0.08], [0.42, 0.55], [0.24, 0.95], [0.16, 1.06], [0.19, 1.2], [0.2, 1.34], [0.15, 1.43], [0.06, 1.5], [0.0, 1.51]],
  coat: [[0.0, 0.42], [0.36, 0.42], [0.34, 0.5], [0.3, 0.9], [0.26, 1.12], [0.26, 1.3], [0.23, 1.42], [0.13, 1.5], [0.07, 1.53], [0.0, 1.54]],
};

function bodyGeometry(build) {
  return geo('body-' + build, () => {
    const parts = [];
    const main = lathe(PROFILES[build] || PROFILES.robe);
    main.scale(1.12, 1, 0.8);
    parts.push(prep(main));
    if (build !== 'gown') {
      for (const s of [-1, 1]) {
        const sleeve = new THREE.CylinderGeometry(0.055, 0.11, 0.62, 10, 1, true);
        sleeve.rotateZ(s * 0.18);
        sleeve.translate(s * 0.3, 1.12, 0.02);
        parts.push(prep(sleeve));
        const cuff = new THREE.CircleGeometry(0.11, 10);
        cuff.rotateX(Math.PI / 2);
        cuff.rotateZ(s * 0.18);
        cuff.translate(s * 0.355, 0.815, 0.02);
        parts.push(prep(cuff));
      }
      // cape over the shoulders
      const cape = new THREE.SphereGeometry(0.3, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42);
      cape.scale(1.15, 0.8, 0.85);
      cape.translate(0, 1.32, 0);
      parts.push(prep(cape));
    } else {
      const shawl = new THREE.TorusGeometry(0.2, 0.06, 6, 16);
      shawl.rotateX(Math.PI / 2);
      shawl.scale(1.1, 1, 0.8);
      shawl.translate(0, 1.38, 0);
      parts.push(prep(shawl));
    }
    return mergeGeometries(parts, false);
  });
}

function armGeometry() {
  return geo('arm', () => {
    const a = new THREE.CapsuleGeometry(0.045, 0.5, 4, 8);
    a.translate(0, -0.3, 0);
    return a;
  });
}

function hoodGeometry() {
  return geo('hood', () => {
    const open = 1.0;
    const g = new THREE.SphereGeometry(0.17, 18, 12, Math.PI / 2 + open, Math.PI * 2 - open * 2, 0, Math.PI * 0.72);
    g.scale(1, 1.2, 1.08);
    g.translate(0, 0.02, -0.015);
    const tail = new THREE.ConeGeometry(0.12, 0.3, 10, 1, true);
    tail.rotateX(-2.3);
    tail.translate(0, -0.02, -0.2);
    return mergeGeometries([prep(g), prep(tail)], false);
  });
}

function maskGeometry(kind) {
  return geo('maskgeo-' + kind, () => {
    const full = kind !== 'half';
    const g = new THREE.SphereGeometry(0.128, 20, 14, Math.PI / 2 - 1.15, 2.3, full ? 0.42 : 0.6, full ? 1.45 : 0.75);
    g.scale(1, 1.08, 1.06);
    return g;
  });
}

const HALF_MASKS = new Set(['colombina', 'feather', 'silver']);

export function createCharacter(opts = {}) {
  const o = {
    robe: 0x111014,
    trim: null,
    mask: 'volto',
    headwear: 'hood',
    build: 'robe',
    hair: 0x1a1210,
    skin: 0xd8b8a0,
    scale: 1,
    arms: false,
    staff: false,
    halo: false,
    ...opts,
  };
  const m = materials();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const robeMat = cloth(o.robe);

  const torso = new THREE.Mesh(bodyGeometry(o.build), robeMat);
  body.add(torso);

  if (o.trim) {
    const trim = new THREE.Mesh(geo('trim', () => {
      const t = new THREE.TorusGeometry(0.16, 0.025, 6, 20);
      t.rotateX(Math.PI / 2);
      t.scale(1.15, 1, 0.85);
      t.translate(0, 1.47, 0);
      const hem = new THREE.TorusGeometry(0.46, 0.02, 6, 32);
      hem.rotateX(Math.PI / 2);
      hem.scale(1.12, 1, 0.8);
      hem.translate(0, 0.04, 0);
      const stole = new THREE.BoxGeometry(0.08, 1.2, 0.02);
      const stoleL = stole.clone(); stoleL.rotateX(-0.16); stoleL.translate(-0.09, 0.88, 0.262);
      const stoleR = stole.clone(); stoleR.rotateX(-0.16); stoleR.translate(0.09, 0.88, 0.262);
      return mergeGeometries([prep(t), prep(hem), prep(stoleL), prep(stoleR)], false);
    }), cloth(o.trim));
    if (o.trimMetal) trim.material = m.gold;
    body.add(trim);
  }

  // Arms (gowns show gloved arms; the player gets swinging arms too).
  const arms = [];
  if (o.arms || o.build === 'gown') {
    const armMat = o.build === 'gown' ? cloth(0x0a0a0a) : robeMat;
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * (o.build === 'gown' ? 0.21 : 0.27), 1.4, 0);
      const arm = new THREE.Mesh(armGeometry(), armMat);
      arm.rotation.z = s * 0.12;
      pivot.add(arm);
      body.add(pivot);
      arms.push(pivot);
    }
  }

  // Legs for coat-wearers (the player).
  const legs = [];
  if (o.build === 'coat') {
    const legMat = cloth(0x0b0a0c);
    const bootMat = m.leather;
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.1, 0.9, 0);
      const leg = new THREE.Mesh(geo('leg', () => { const g = new THREE.CapsuleGeometry(0.07, 0.62, 4, 8); g.translate(0, -0.42, 0); return g; }), legMat);
      pivot.add(leg);
      const boot = new THREE.Mesh(geo('boot', () => { const g = new THREE.BoxGeometry(0.12, 0.12, 0.26); g.translate(0, -0.84, 0.05); return g; }), bootMat);
      pivot.add(boot);
      body.add(pivot);
      legs.push(pivot);
    }
  }

  // Head
  const head = new THREE.Group();
  head.position.set(0, 1.64, 0.01);
  body.add(head);
  const skull = new THREE.Mesh(geo('skull', () => new THREE.SphereGeometry(0.118, 16, 12)), cloth(0x050404));
  skull.scale.set(1, 1.1, 1.05);
  head.add(skull);
  if (o.headwear === 'none' || o.headwear === 'bun' || o.headwear === 'tricorn' || o.headwear === 'crown') {
    const hair = new THREE.Mesh(geo('hair', () => {
      const g = new THREE.SphereGeometry(0.128, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
      g.scale(1.02, 1.1, 1.08);
      g.translate(0, 0.012, -0.012);
      return g;
    }), cloth(o.hair));
    head.add(hair);
    if (o.headwear === 'bun') {
      const bun = new THREE.Mesh(geo('bun', () => new THREE.SphereGeometry(0.075, 12, 8)), cloth(o.hair));
      bun.position.set(0, 0.08, -0.11);
      head.add(bun);
    }
    const neck = new THREE.Mesh(geo('neck', () => new THREE.CylinderGeometry(0.05, 0.06, 0.12, 8)), cloth(o.build === 'gown' ? o.skin : 0x0a0909));
    neck.position.set(0, -0.12, 0);
    head.add(neck);
  }
  if (o.headwear === 'hood') {
    const hood = new THREE.Mesh(hoodGeometry(), robeMat);
    hood.material = cloth(o.hoodColor || o.robe);
    head.add(hood);
    const inner = new THREE.Mesh(geo('hoodInner', () => {
      const g = new THREE.SphereGeometry(0.165, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.7);
      g.scale(1, 1.18, 1.06);
      g.translate(0, 0.02, -0.03);
      return g;
    }), m.velvetBlack);
    inner.material = new THREE.MeshBasicMaterial({ color: 0x020202, side: THREE.BackSide });
    head.add(inner);
  }
  if (o.headwear === 'tricorn') {
    const hatMat = cloth(o.hatColor || 0x0a0a0c);
    const brim = new THREE.Mesh(geo('brim', () => {
      const g = new THREE.CylinderGeometry(0.27, 0.27, 0.035, 3);
      g.rotateY(Math.PI / 6 + Math.PI);
      return g;
    }), hatMat);
    brim.position.set(0, 0.1, -0.01);
    head.add(brim);
    const crown = new THREE.Mesh(geo('crownHat', () => new THREE.CylinderGeometry(0.12, 0.135, 0.12, 14)), hatMat);
    crown.position.set(0, 0.16, -0.01);
    head.add(crown);
    const edge = new THREE.Mesh(geo('brimEdge', () => {
      const g = new THREE.TorusGeometry(0.155, 0.012, 4, 3);
      g.rotateX(Math.PI / 2);
      g.rotateY(Math.PI / 6 + Math.PI);
      return g;
    }), m.oldGold);
    edge.position.set(0, 0.125, -0.01);
    head.add(edge);
  }
  if (o.headwear === 'crown' || o.halo) {
    const halo = new THREE.Group();
    const disc = new THREE.Mesh(geo('haloDisc', () => new THREE.TorusGeometry(0.3, 0.018, 6, 40)), m.gold);
    halo.add(disc);
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const ray = new THREE.Mesh(geo('ray', () => new THREE.ConeGeometry(0.018, 0.24, 4)), m.gold);
      ray.position.set(Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0);
      ray.rotation.z = a - Math.PI / 2;
      halo.add(ray);
    }
    halo.position.set(0, 0.05, -0.18);
    head.add(halo);
  }

  // The mask
  const half = HALF_MASKS.has(o.mask);
  const mask = new THREE.Mesh(maskGeometry(half ? 'half' : 'full'), maskMat(o.mask));
  mask.position.set(0, 0.0, 0.006);
  head.add(mask);
  if (o.mask === 'feather') {
    const fm = new THREE.MeshStandardMaterial({ map: featherTexture(), alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9 });
    for (let i = 0; i < 5; i++) {
      for (const s of [-1, 1]) {
        const f = new THREE.Mesh(geo('feather', () => { const g = new THREE.PlaneGeometry(0.05, 0.2); g.translate(0, 0.1, 0); return g; }), fm);
        f.position.set(s * 0.08, 0.06, 0.06);
        f.rotation.set(-0.35, s * 0.35, -s * (0.15 + i * 0.2));
        head.add(f);
      }
    }
  }
  if (o.mask === 'plague') {
    const beak = new THREE.Mesh(geo('beak', () => { const g = new THREE.ConeGeometry(0.05, 0.3, 10); g.rotateX(Math.PI / 2 + 0.35); return g; }), cloth(0x2a1d14));
    beak.position.set(0, -0.05, 0.25);
    head.add(beak);
  }

  if (o.staff) {
    const staff = new THREE.Group();
    const pole = new THREE.Mesh(geo('staff', () => new THREE.CylinderGeometry(0.018, 0.022, 2.0, 6)), m.blackWood);
    pole.position.y = 1.0;
    staff.add(pole);
    const head2 = new THREE.Mesh(geo('staffHead', () => new THREE.OctahedronGeometry(0.06, 0)), o.staff === 'gold' ? m.gold : m.oldGold);
    head2.position.y = 2.04;
    staff.add(head2);
    staff.position.set(0.36, 0, 0.12);
    body.add(staff);
  }

  // Grounding shadow
  const blob = new THREE.Mesh(geo('blob', () => { const g = new THREE.PlaneGeometry(1.1, 1.1); g.rotateX(-Math.PI / 2); return g; }), m.blob);
  blob.position.y = 0.015;
  blob.renderOrder = 1;
  root.add(blob);

  root.scale.setScalar(o.scale);
  return { root, body, head, arms, legs, mask, opts: o };
}
