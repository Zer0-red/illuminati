// Furniture and architectural set dressing. Every factory writes static
// geometry into a Batcher and registers lights / flames / colliders.
import * as THREE from 'three';
import { P, worldBox, mtx } from './builder.js';
import { materials, portraitMaterial } from './materials.js';
import { addCollider, addOccluder } from './collision.js';
import { place, cloneModel, blobs, localTips, hideMaterial, bounds } from './models.js';
import { owlGeometry, gildedMaterial } from './sculpt.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Shared primitives
const G = {
  candle: () => P('candle', () => new THREE.CylinderGeometry(0.022, 0.025, 0.22, 8)),
  cup: () => P('cup', () => new THREE.CylinderGeometry(0.05, 0.03, 0.05, 10)),
  rod: () => P('rod', () => new THREE.CylinderGeometry(0.02, 0.02, 1, 6)),
  ball: () => P('ball', () => new THREE.SphereGeometry(1, 10, 8)),
  box: () => P('box', () => new THREE.BoxGeometry(1, 1, 1)),
  cyl: () => P('cyl', () => new THREE.CylinderGeometry(1, 1, 1, 16)),
  cyl8: () => P('cyl8', () => new THREE.CylinderGeometry(1, 1, 1, 8)),
  cone: () => P('cone', () => new THREE.ConeGeometry(1, 1, 12)),
  ring: () => P('ring', () => new THREE.TorusGeometry(1, 0.03, 6, 32)),
  drop: () => P('drop', () => new THREE.OctahedronGeometry(0.05, 0)),
  plane: () => P('plane', () => new THREE.PlaneGeometry(1, 1)),
};

export function candle(ctx, x, y, z, { tall = 0.22, red = false } = {}) {
  const m = materials();
  ctx.b.put(G.candle(), red ? m.redWax : m.wax, x, y + tall / 2, z, 0, 0, 0, 1, tall / 0.22, 1);
  ctx.lights.addFlame(ctx.room, V(x, y + tall + 0.045, z), 0.045);
}

export function chandelier(ctx, x, z, ceilingY, { radius = 1.6, tiers = 2, drop = 3.2, intensity = 30, range = 16 } = {}) {
  const m = materials();
  const b = ctx.b;
  const y = ceilingY - drop;
  const width = radius * 1.3;
  const probe = cloneModel('Chandelier_03', { width });
  if (probe) {
    // A real brass-and-crystal chandelier, hung on a chain from the ceiling.
    const hgt = bounds(probe).getSize(new THREE.Vector3()).y;
    const bottom = y - 0.6;
    const top = bottom + hgt;
    const obj = place(ctx, 'Chandelier_03', x, top, z, 0, { width }, { anchor: 'hang' });
    if (top < ceilingY - 0.05) b.put(G.rod(), m.oldGold, x, (top + ceilingY) / 2, z, 0, 0, 0, 1.6, ceilingY - top, 1.6);
    for (const p of localTips(obj, { cell: width * 0.011, reach: 2, minR: width * 0.12, band: [0.05, 0.72] })) {
      ctx.lights.addFlame(ctx.room, V(p.x, p.y + width * 0.018, p.z), 0.05);
    }
    ctx.lights.addSource(ctx.room, V(x, bottom + hgt * 0.35, z), { color: 0xffb060, intensity, range, flicker: 0.05, bias: 4 });
    return;
  }
  // chain
  b.put(G.rod(), m.oldGold, x, (ceilingY + y) / 2 + 0.5, z, 0, 0, 0, 1, ceilingY - y - 1, 1);
  b.put(G.ball(), m.gold, x, y, z, 0, 0, 0, 0.18, 0.28, 0.18);
  b.put(G.ball(), m.gold, x, y + 0.9, z, 0, 0, 0, 0.1);
  for (let t = 0; t < tiers; t++) {
    const r = radius * (1 - t * 0.42);
    const ty = y + t * 0.75;
    b.put(G.ring(), m.gold, x, ty, z, 0, Math.PI / 2, 0, r, r, r * 1.6);
    const n = Math.round(8 + r * 6);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const cx = x + Math.cos(a) * r, cz = z + Math.sin(a) * r;
      b.put(G.cup(), m.gold, cx, ty + 0.03, cz);
      candle(ctx, cx, ty + 0.05, cz, { tall: 0.16 });
    }
  }
  ctx.lights.addSource(ctx.room, V(x, y - 0.4, z), { color: 0xffb060, intensity, range, flicker: 0.05, bias: 4 });
}

// Candles on a model: flames from its flame mesh, or the tops of its candles.
function lightCandles(ctx, obj, size = 0.045) {
  const flames = blobs(obj, /flame/i, 0.01);
  if (flames.length) {
    hideMaterial(obj, /flame/i);
    for (const f of flames) ctx.lights.addFlame(ctx.room, f.centre, size);
    return flames.length;
  }
  const candles = blobs(obj, /candle/i, 0.01).filter((c) => c.n > 6);
  for (const c of candles) ctx.lights.addFlame(ctx.room, V(c.top.x, c.top.y + 0.035, c.top.z), size);
  return candles.length;
}

// A turned, gilded torchère stand for floor candelabra.
function standGeometry(h) {
  return P('stand-' + h.toFixed(2), () => {
    const pr = [[0, 0], [0.2, 0], [0.21, 0.03], [0.16, 0.06], [0.1, 0.12], [0.06, 0.2], [0.075, 0.26], [0.04, 0.32],
      [0.035, h * 0.45], [0.06, h * 0.5], [0.035, h * 0.55], [0.03, h - 0.12], [0.07, h - 0.06], [0.1, h - 0.02], [0.1, h], [0, h]];
    return new THREE.LatheGeometry(pr.map(([r, y]) => new THREE.Vector2(r, y)), 24);
  });
}

export function candelabra(ctx, x, z, { y = 0, arms = 5, height = 1.6, intensity = 4, range = 7, floor = true } = {}) {
  const m = materials();
  const b = ctx.b;
  const node = arms >= 5 ? 'brass_candleholder_03' : 'brass_candleholder_02';
  const size = floor ? 0.62 : Math.min(0.62, height + 0.15);
  const top = floor ? y + Math.max(0.6, height - size * 0.75) : y;
  if (cloneModel('brass_candleholders', { node })) {
    if (floor) b.add(standGeometry(top - y), m.oldGold, mtx(x, y, z));
    const obj = place(ctx, 'brass_candleholders', x, top, z, 0, { height: size }, { node });
    lightCandles(ctx, obj);
    ctx.lights.addSource(ctx.room, V(x, top + size + 0.15, z), { intensity, range, flicker: 0.1 });
    if (floor) addCollider(x - 0.22, z - 0.22, x + 0.22, z + 0.22, { tall: false });
    return;
  }
  if (floor) {
    b.put(G.cyl(), m.oldGold, x, y + 0.03, z, 0, 0, 0, 0.22, 0.06, 0.22);
    b.put(G.cone(), m.oldGold, x, y + 0.2, z, 0, 0, 0, 0.12, 0.3, 0.12);
  }
  b.put(G.rod(), m.oldGold, x, y + height / 2, z, 0, 0, 0, 1.2, height, 1.2);
  const t0 = y + height;
  const span = 0.18 + arms * 0.04;
  b.put(G.rod(), m.oldGold, x, t0, z, 0, 0, Math.PI / 2, 1, span * 2, 1);
  for (let i = 0; i < arms; i++) {
    const t = arms === 1 ? 0 : i / (arms - 1) - 0.5;
    const cx = x + t * span * 2;
    const cy = t0 + (arms > 1 ? (0.5 - Math.abs(t)) * 0.18 : 0);
    b.put(G.cup(), m.gold, cx, cy + 0.02, z);
    candle(ctx, cx, cy + 0.04, z, { tall: 0.22 });
  }
  ctx.lights.addSource(ctx.room, V(x, t0 + 0.3, z), { intensity, range, flicker: 0.1 });
  if (floor) addCollider(x - 0.2, z - 0.2, x + 0.2, z + 0.2, { tall: false });
}

export function sconce(ctx, x, y, z, ry, { intensity = 2.5, range = 6, light = true } = {}) {
  const m = materials();
  const b = ctx.b;
  const fx = Math.sin(ry), fz = Math.cos(ry);
  if (cloneModel('brass_candleholders', { node: 'brass_candleholder_02' })) {
    // backplate, scrolled bracket and a three-branch brass candleholder
    b.add(P('sconcePlate', () => new THREE.CylinderGeometry(0.09, 0.11, 0.035, 20).rotateX(Math.PI / 2)), m.oldGold, mtx(x + fx * 0.02, y, z + fz * 0.02, 0, ry, 0));
    b.add(P('sconceArm', () => new THREE.TorusGeometry(0.1, 0.014, 6, 16, Math.PI).rotateY(Math.PI / 2)), m.oldGold, mtx(x + fx * 0.1, y - 0.04, z + fz * 0.1, 0, ry, 0));
    b.add(P('sconceCup', () => new THREE.CylinderGeometry(0.07, 0.035, 0.05, 16)), m.oldGold, mtx(x + fx * 0.2, y - 0.12, z + fz * 0.2, 0, ry, 0));
    const obj = place(ctx, 'brass_candleholders', x + fx * 0.2, y - 0.1, z + fz * 0.2, ry, { height: 0.36 }, { node: 'brass_candleholder_02' });
    lightCandles(ctx, obj, 0.04);
    if (light) ctx.lights.addSource(ctx.room, V(x + fx * 0.45, y + 0.35, z + fz * 0.45), { intensity, range, flicker: 0.1 });
    return;
  }
  b.put(G.box(), m.oldGold, x, y, z, ry, 0, 0, 0.12, 0.3, 0.04);
  for (const s of [-1, 1]) {
    const cx = x + fx * 0.18 + Math.cos(ry) * s * 0.14;
    const cz = z + fz * 0.18 - Math.sin(ry) * s * 0.14;
    b.put(G.rod(), m.oldGold, (x + cx) / 2, y + 0.05, (z + cz) / 2, ry, Math.PI / 2.6, 0, 1, 0.3, 1);
    b.put(G.cup(), m.gold, cx, y + 0.12, cz);
    candle(ctx, cx, y + 0.14, cz, { tall: 0.18 });
  }
  if (light) ctx.lights.addSource(ctx.room, V(x + fx * 0.4, y + 0.35, z + fz * 0.4), { intensity, range, flicker: 0.1 });
}

export function column(ctx, x, z, h, { r = 0.35, mat } = {}) {
  const m = materials();
  const b = ctx.b;
  const material = mat || m.marbleBlack;
  const plinth = mat === m.stoneWall ? m.stoneWall : m.marbleWhite;
  b.put(G.box(), plinth, x, 0.2, z, 0, 0, 0, r * 2.6, 0.4, r * 2.6);
  b.put(G.cyl(), m.oldGold, x, 0.48, z, 0, 0, 0, r * 1.15, 0.16, r * 1.15);
  b.put(G.cyl(), material, x, h / 2, z, 0, 0, 0, r, h - 1.0, r);
  b.put(G.cyl(), m.oldGold, x, h - 0.55, z, 0, 0, 0, r * 1.2, 0.16, r * 1.2);
  b.put(G.box(), plinth, x, h - 0.3, z, 0, 0, 0, r * 2.6, 0.5, r * 2.6);
  addCollider(x - r * 1.3, z - r * 1.3, x + r * 1.3, z + r * 1.3);
  addOccluder(x - r, 0, z - r, x + r, h, z + r);
}

export function bookshelf(ctx, x, z, ry, { w = 2.4, h = 4, d = 0.5, ladder = false, collide = true } = {}) {
  const m = materials();
  const b = ctx.b;
  const fx = Math.sin(ry), fz = Math.cos(ry);
  // carcass
  b.add(worldBox(w, h, d, 1.5), m.darkWood, mtx(x, h / 2, z, 0, ry, 0));
  // books face (inset plane)
  const rows = Math.max(1, Math.round((h - 0.5) / 1.0));
  const face = new THREE.PlaneGeometry(w - 0.16, h - 0.4);
  const uv = face.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / 2.0), uv.getY(i) * rows / 4);
  b.add(face, m.books, mtx(x + fx * (d / 2 + 0.005), h / 2, z + fz * (d / 2 + 0.005), 0, ry, 0));
  // cornice
  b.add(worldBox(w + 0.2, 0.14, d + 0.14, 1), m.darkWood, mtx(x, h + 0.07, z, 0, ry, 0));
  if (ladder) {
    const lx = x + fx * (d / 2 + 0.35) + Math.cos(ry) * w * 0.3;
    const lz = z + fz * (d / 2 + 0.35) - Math.sin(ry) * w * 0.3;
    for (const s of [-1, 1]) {
      b.put(G.rod(), m.darkWood, lx + Math.cos(ry) * s * 0.22, h * 0.48, lz - Math.sin(ry) * s * 0.22, ry, 0, 0, 1.4, h * 0.98, 1.4);
    }
    for (let k = 1; k < h / 0.4; k++) {
      b.put(G.rod(), m.brass, lx + fx * (-0.12 + k * 0.02 * 0.4) * 0, k * 0.4, lz, ry, 0, Math.PI / 2, 0.8, 0.44, 0.8);
    }
  }
  if (collide) {
    const hw = Math.abs(Math.cos(ry)) * w / 2 + Math.abs(Math.sin(ry)) * d / 2;
    const hd = Math.abs(Math.sin(ry)) * w / 2 + Math.abs(Math.cos(ry)) * d / 2;
    addCollider(x - hw, z - hd, x + hw, z + hd);
    addOccluder(x - hw, 0, z - hd, x + hw, h, z + hd);
  }
}

export function table(ctx, x, z, ry, { w = 2, d = 1, h = 0.78, mat, cloth = false } = {}) {
  const m = materials();
  const b = ctx.b;
  const top = mat || m.darkWood;
  b.add(worldBox(w, 0.06, d, 1), top, mtx(x, h, z, 0, ry, 0));
  if (cloth) {
    b.add(worldBox(w + 0.04, h - 0.02, d + 0.04, 1), m.velvet, mtx(x, (h - 0.02) / 2, z, 0, ry, 0));
  } else {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const lx = sx * (w / 2 - 0.08), lz = sz * (d / 2 - 0.08);
      const c = Math.cos(ry), s = Math.sin(ry);
      b.put(G.cyl8(), m.darkWood, x + lx * c + lz * s, h / 2, z - lx * s + lz * c, 0, 0, 0, 0.04, h, 0.04);
    }
  }
  const hw = Math.abs(Math.cos(ry)) * w / 2 + Math.abs(Math.sin(ry)) * d / 2;
  const hd = Math.abs(Math.sin(ry)) * w / 2 + Math.abs(Math.cos(ry)) * d / 2;
  addCollider(x - hw, z - hd, x + hw, z + hd, { tall: false });
}

export function chair(ctx, x, z, ry, { mat, kind } = {}) {
  const m = materials();
  const b = ctx.b;
  const id = kind || (mat === m.leather ? 'dining_chair_02' : 'GreenChair_01');
  if (place(ctx, id, x, 0, z, ry, {})) {
    addCollider(x - 0.3, z - 0.3, x + 0.3, z + 0.3, { tall: false });
    return;
  }
  const fab = mat || m.velvet;
  const c = Math.cos(ry), s = Math.sin(ry);
  const loc = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  b.add(worldBox(0.55, 0.12, 0.55, 1), fab, mtx(x, 0.48, z, 0, ry, 0));
  const [bx, bz] = loc(0, -0.25);
  b.add(worldBox(0.55, 0.75, 0.08, 1), fab, mtx(bx, 0.9, bz, 0, ry, 0));
  b.add(worldBox(0.6, 0.06, 0.1, 1), m.oldGold, mtx(bx, 1.3, bz, 0, ry, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const [lx, lz] = loc(sx * 0.23, sz * 0.23);
    b.put(G.cyl8(), m.darkWood, lx, 0.22, lz, 0, 0, 0, 0.03, 0.44, 0.03);
  }
  addCollider(x - 0.3, z - 0.3, x + 0.3, z + 0.3, { tall: false });
}

export function sofa(ctx, x, z, ry, { w = 2.2, kind = 'Sofa_01' } = {}) {
  const m = materials();
  const b = ctx.b;
  const c = Math.cos(ry), s = Math.sin(ry);
  if (place(ctx, kind, x, 0, z, ry, { width: Math.min(w, 2.0) })) {
    const hw = Math.abs(c) * w / 2 + Math.abs(s) * 0.4;
    const hd = Math.abs(s) * w / 2 + Math.abs(c) * 0.4;
    addCollider(x - hw, z - hd, x + hw, z + hd, { tall: false });
    return;
  }
  const loc = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  b.add(worldBox(w, 0.45, 0.85, 1), m.velvet, mtx(x, 0.3, z, 0, ry, 0));
  const [bx, bz] = loc(0, -0.35);
  b.add(worldBox(w, 0.6, 0.18, 1), m.velvet, mtx(bx, 0.78, bz, 0, ry, 0));
  for (const sx of [-1, 1]) {
    const [ax, az] = loc(sx * (w / 2 - 0.08), 0);
    b.add(worldBox(0.16, 0.35, 0.85, 1), m.velvet, mtx(ax, 0.68, az, 0, ry, 0));
  }
  b.add(worldBox(w + 0.04, 0.05, 0.9, 1), m.oldGold, mtx(x, 0.08, z, 0, ry, 0));
  const hw = Math.abs(c) * w / 2 + Math.abs(s) * 0.45;
  const hd = Math.abs(s) * w / 2 + Math.abs(c) * 0.45;
  addCollider(x - hw, z - hd, x + hw, z + hd, { tall: false });
}

export function rug(ctx, x, z, w, d, ry = 0, mat) {
  const m = materials();
  ctx.b.add(new THREE.PlaneGeometry(w, d), mat || m.carpet, mtx(x, 0.012, z, -Math.PI / 2, ry, 0));
}

// Gold-framed painting on a wall. (x,z) is the wall surface point, ry faces into room.
export function painting(ctx, x, y, z, ry, opts, { w = 1.3, h = 1.7 } = {}) {
  const m = materials();
  const b = ctx.b;
  const fx = Math.sin(ry), fz = Math.cos(ry);
  const portraitFormat = h >= w;
  const id = portraitFormat ? 'fancy_picture_frame_02' : 'fancy_picture_frame_01';
  const frame = cloneModel(id);
  if (frame) {
    // Carved giltwood frame (scanned); stretch it to the canvas and hang the portrait in it.
    const box = bounds(frame).getSize(new THREE.Vector3());
    const border = portraitFormat ? 1.22 : 1.18;
    const sx = (w * border) / box.x, sy = (h * border) / box.y;
    frame.children[0].scale.multiply(new THREE.Vector3(sx, sy, (sx + sy) / 2));
    frame.traverse((o) => {
      if (o.isMesh && /canvas/i.test(o.material.name)) o.material = portraitMaterial(opts);
    });
    frame.rotation.y = ry;
    frame.updateMatrixWorld(true);
    const bb = bounds(frame);
    const c = bb.getCenter(new THREE.Vector3());
    let px = x - c.x, pz = z - c.z;
    if (Math.round(fx)) px = x - (fx > 0 ? bb.min.x : bb.max.x);
    if (Math.round(fz)) pz = z - (fz > 0 ? bb.min.z : bb.max.z);
    frame.position.set(px + fx * 0.02, y - c.y, pz + fz * 0.02);
    ctx.group.add(frame);
    return;
  }
  b.add(worldBox(w + 0.24, h + 0.24, 0.08, 1), m.gold, mtx(x + fx * 0.04, y, z + fz * 0.04, 0, ry, 0));
  b.add(worldBox(w + 0.08, h + 0.08, 0.1, 1), m.blackWood, mtx(x + fx * 0.05, y, z + fz * 0.05, 0, ry, 0));
  const plane = new THREE.PlaneGeometry(w, h);
  b.add(plane, portraitMaterial(opts), mtx(x + fx * 0.105, y, z + fz * 0.105, 0, ry, 0));
}

export function fireplace(ctx, x, z, ry, { w = 2.6, h = 2.0 } = {}) {
  const m = materials();
  const b = ctx.b;
  const fx = Math.sin(ry), fz = Math.cos(ry);
  const c = Math.cos(ry), s = Math.sin(ry);
  const loc = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  // surround
  for (const sx of [-1, 1]) {
    const [px, pz] = loc(sx * (w / 2 - 0.2), 0.25);
    b.add(worldBox(0.4, h, 0.5, 1), m.marbleWhite, mtx(px, h / 2, pz, 0, ry, 0));
  }
  const [tx, tz] = loc(0, 0.25);
  b.add(worldBox(w, 0.45, 0.55, 1), m.marbleWhite, mtx(tx, h + 0.1, tz, 0, ry, 0));
  const [mx, mz] = loc(0, 0.38);
  b.add(worldBox(w + 0.4, 0.1, 0.8, 1), m.marbleBlack, mtx(mx, h + 0.37, mz, 0, ry, 0));
  // firebox (black recess) and embers
  const [ix, iz] = loc(0, 0.05);
  b.add(new THREE.PlaneGeometry(w - 0.8, h - 0.1), m.void, mtx(ix, (h - 0.1) / 2, iz, 0, ry, 0));
  const [ex, ez] = loc(0, 0.3);
  b.add(worldBox(w - 1.0, 0.12, 0.35, 1), m.ember, mtx(ex, 0.08, ez, 0, ry, 0));
  for (let i = 0; i < 4; i++) {
    const [lx, lz] = loc((i - 1.5) * 0.28, 0.32);
    b.put(G.cyl8(), m.blackWood, lx, 0.18, lz, ry + 0.3 * (i % 2 ? 1 : -1), 0, Math.PI / 2, 0.07, 0.9, 0.07);
  }
  for (let i = 0; i < 7; i++) {
    const [fx2, fz2] = loc((Math.random() - 0.5) * (w - 1.3), 0.32);
    ctx.lights.addFlame(ctx.room, V(fx2, 0.32 + Math.random() * 0.2, fz2), 0.16 + Math.random() * 0.08);
  }
  // on the mantel: a clock between two candlesticks
  const [kx, kz] = loc(0, 0.42);
  place(ctx, 'mantel_clock_01', kx, h + 0.42, kz, ry, { width: 0.55 });
  for (const sx of [-1, 1]) {
    const [cx, cz] = loc(sx * (w / 2 - 0.15), 0.42);
    const o = place(ctx, 'brass_candleholders', cx, h + 0.42, cz, ry, { height: 0.42 }, { node: 'brass_candleholder_02' });
    if (o) lightCandles(ctx, o, 0.035);
  }
  // hearth slab
  const [hx, hz] = loc(0, 0.75);
  b.add(worldBox(w + 0.4, 0.06, 0.9, 1), m.marbleBlack, mtx(hx, 0.03, hz, 0, ry, 0));
  ctx.lights.addSource(ctx.room, V(x + fx * 1.2, 0.8, z + fz * 1.2), { color: 0xff6a20, intensity: 10, range: 9, flicker: 0.22, bias: 2 });
  const hw = Math.abs(c) * w / 2 + Math.abs(s) * 0.55;
  const hd = Math.abs(s) * w / 2 + Math.abs(c) * 0.55;
  const [ccx, ccz] = loc(0, 0.25);
  addCollider(ccx - hw, ccz - hd, ccx + hw, ccz + hd);
}

export function tallWindow(ctx, x, z, ry, { w = 2, h = 5, y0 = 1.2, shaft = true } = {}) {
  const m = materials();
  const b = ctx.b;
  const fx = Math.sin(ry), fz = Math.cos(ry);
  b.add(new THREE.PlaneGeometry(w, h), m.windowGlass, mtx(x + fx * 0.01, y0 + h / 2, z + fz * 0.01, 0, ry, 0));
  // frame
  b.add(worldBox(w + 0.3, 0.2, 0.25, 1), m.stoneWall, mtx(x, y0 - 0.1, z, 0, ry, 0));
  b.add(worldBox(w + 0.3, 0.2, 0.18, 1), m.stoneWall, mtx(x, y0 + h + 0.1, z, 0, ry, 0));
  const c = Math.cos(ry), s = Math.sin(ry);
  for (const sx of [-1, 1]) {
    b.add(worldBox(0.15, h, 0.18, 1), m.stoneWall, mtx(x + c * sx * (w / 2 + 0.07), y0 + h / 2, z - s * sx * (w / 2 + 0.07), 0, ry, 0));
  }
  // heavy drapes
  for (const sx of [-1, 1]) {
    b.add(worldBox(0.5, h + 1.2, 0.12, 1), m.velvet, mtx(x + c * sx * (w / 2 + 0.3) + fx * 0.15, y0 + (h + 1.2) / 2 - 0.6, z - s * sx * (w / 2 + 0.3) + fz * 0.15, 0, ry, 0));
  }
  if (shaft) {
    // A slanted shaft of moonlight falling into the room.
    const len = 7;
    const g = new THREE.PlaneGeometry(w * 0.9, len);
    const tilt = 0.75;
    const cx = x + fx * Math.sin(tilt) * len * 0.5;
    const cz = z + fz * Math.sin(tilt) * len * 0.5;
    const cy = y0 + h * 0.65 - Math.cos(tilt) * len * 0.5;
    b.add(g, m.shaft, mtx(cx, cy, cz, -tilt, ry, 0));
    b.add(g, m.shaft, mtx(cx, cy, cz, -tilt, ry, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)));
  }
}

export function banner(ctx, x, y, z, ry, { w = 1.4, h = 4.2 } = {}) {
  const m = materials();
  const fx = Math.sin(ry), fz = Math.cos(ry);
  ctx.b.add(new THREE.PlaneGeometry(w, h), m.banner, mtx(x + fx * 0.06, y, z + fz * 0.06, 0, ry, 0));
  ctx.b.put(G.rod(), m.gold, x + fx * 0.08, y + h / 2 + 0.05, z + fz * 0.08, ry, 0, Math.PI / 2, 1.2, w + 0.3, 1.2);
}

export function bust(ctx, x, z, { mat, ry = 0 } = {}) {
  const m = materials();
  const b = ctx.b;
  const marble = mat || m.marbleWhite;
  b.add(worldBox(0.5, 1.1, 0.5, 1), m.marbleBlack, mtx(x, 0.55, z));
  b.add(worldBox(0.6, 0.08, 0.6, 1), m.oldGold, mtx(x, 1.12, z));
  if (place(ctx, 'marble_bust_01', x, 1.16, z, ry, { height: 0.62 })) {
    addCollider(x - 0.3, z - 0.3, x + 0.3, z + 0.3, { tall: false });
    return;
  }
  b.put(G.ball(), marble, x, 1.32, z, 0, 0, 0, 0.26, 0.16, 0.16);
  b.put(G.cyl(), marble, x, 1.48, z, 0, 0, 0, 0.06, 0.15, 0.06);
  b.put(G.ball(), marble, x, 1.66, z, 0, 0, 0, 0.12, 0.15, 0.13);
  addCollider(x - 0.3, z - 0.3, x + 0.3, z + 0.3, { tall: false });
}

export function owl(ctx, x, y, z, ry = 0, scale = 1) {
  // the Order's gilded owl, a sculpted statuette on a branch
  const mesh = new THREE.Mesh(owlGeometry(), gildedMaterial());
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  mesh.scale.setScalar(scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  (ctx.group || ctx).add(mesh);
}

export function pedestalOwl(ctx, x, z, ry = 0) {
  const m = materials();
  ctx.b.add(worldBox(0.56, 1.1, 0.56, 1), m.marbleBlack, mtx(x, 0.55, z));
  ctx.b.add(worldBox(0.64, 0.06, 0.64, 1), m.oldGold, mtx(x, 1.13, z));
  ctx.b.add(worldBox(0.64, 0.08, 0.64, 1), m.oldGold, mtx(x, 0.04, z));
  owl(ctx, x, 1.16, z, ry, 1.25);
  addCollider(x - 0.32, z - 0.32, x + 0.32, z + 0.32, { tall: false });
}

export function stairsDecor(ctx, x, z, ry, { steps = 14, w = 2.2, rise = 0.3, run = 0.42 } = {}) {
  const m = materials();
  const c = Math.cos(ry), s = Math.sin(ry);
  for (let i = 0; i < steps; i++) {
    const lz = i * run;
    const px = x + lz * s, pz = z + lz * c;
    ctx.b.add(worldBox(w, rise * (i + 1), run, 1), m.marbleBlack, mtx(px, rise * (i + 1) / 2, pz, 0, ry, 0));
    ctx.b.add(new THREE.PlaneGeometry(w * 0.7, run), m.velvet, mtx(px, rise * (i + 1) + 0.005, pz, -Math.PI / 2, ry, 0));
  }
  // balustrades
  for (const sx of [-1, 1]) {
    for (let i = 0; i < steps; i += 1) {
      const lz = i * run;
      const px = x + lz * s + c * sx * (w / 2 - 0.08), pz = z + lz * c - s * sx * (w / 2 - 0.08);
      ctx.b.put(G.cyl8(), m.marbleWhite, px, rise * (i + 1) + 0.45, pz, 0, 0, 0, 0.05, 0.9, 0.05);
    }
    const len = steps * run;
    const midx = x + (len / 2) * s + c * sx * (w / 2 - 0.08), midz = z + (len / 2) * c - s * sx * (w / 2 - 0.08);
    const ang = Math.atan2(steps * rise, len);
    ctx.b.add(worldBox(0.14, 0.1, Math.hypot(len, steps * rise), 1), m.marbleBlack, mtx(midx, steps * rise / 2 + 0.95, midz, -ang, ry, 0));
  }
  const len = steps * run;
  const ex = x + (len / 2) * s, ez = z + (len / 2) * c;
  const hw = Math.abs(c) * w / 2 + Math.abs(s) * len / 2;
  const hd = Math.abs(s) * w / 2 + Math.abs(c) * len / 2;
  addCollider(ex - hw - 0.05 * Math.abs(s), ez - hd, ex + hw, ez + hd);
}

export function velvetRope(ctx, x0, z0, x1, z1) {
  const m = materials();
  const b = ctx.b;
  for (const [x, z] of [[x0, z0], [x1, z1]]) {
    b.put(G.cyl(), m.brass, x, 0.03, z, 0, 0, 0, 0.14, 0.06, 0.14);
    b.put(G.cyl8(), m.brass, x, 0.5, z, 0, 0, 0, 0.03, 1.0, 0.03);
    b.put(G.ball(), m.brass, x, 1.02, z, 0, 0, 0, 0.05);
  }
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  const len = Math.hypot(x1 - x0, z1 - z0);
  const ang = Math.atan2(x1 - x0, z1 - z0);
  b.put(G.cyl8(), m.velvet, mx, 0.82, mz, ang, Math.PI / 2, 0, 0.035, len, 0.035);
  const pad = 0.15;
  addCollider(Math.min(x0, x1) - pad, Math.min(z0, z1) - pad, Math.max(x0, x1) + pad, Math.max(z0, z1) + pad, { tall: false });
}

export function suitOfArmor(ctx, x, z, ry) {
  const m = materials();
  const b = ctx.b;
  if (cloneModel('gothic_statue')) {
    // An enthroned, gilded king on a black plinth (see EXAMINE.armour).
    b.add(worldBox(1.3, 0.5, 1.2, 1), m.marbleBlack, mtx(x, 0.25, z, 0, ry, 0));
    b.add(worldBox(1.36, 0.05, 1.26, 1), m.oldGold, mtx(x, 0.5, z, 0, ry, 0));
    place(ctx, 'gothic_statue', x, 0.52, z, ry, { height: 1.55 });
    addCollider(x - 0.65, z - 0.6, x + 0.65, z + 0.6, { tall: false });
    return;
  }
  b.add(worldBox(0.7, 0.2, 0.7, 1), m.marbleBlack, mtx(x, 0.1, z));
  b.put(G.cyl8(), m.iron, x, 0.75, z, ry, 0, 0, 0.18, 1.0, 0.14);
  b.put(G.cyl8(), m.iron, x, 1.4, z, ry, 0, 0, 0.26, 0.6, 0.18);
  b.put(G.ball(), m.iron, x, 1.85, z, ry, 0, 0, 0.14, 0.17, 0.15);
  b.put(G.ball(), m.iron, x + Math.cos(ry) * 0.3, 1.6, z - Math.sin(ry) * 0.3, 0, 0, 0, 0.11);
  b.put(G.ball(), m.iron, x - Math.cos(ry) * 0.3, 1.6, z + Math.sin(ry) * 0.3, 0, 0, 0, 0.11);
  b.put(G.rod(), m.iron, x + Math.cos(ry) * 0.38 + Math.sin(ry) * 0.1, 1.2, z - Math.sin(ry) * 0.38 + Math.cos(ry) * 0.1, 0, 0, 0, 1.4, 2.4, 1.4);
  b.put(G.cone(), m.iron, x + Math.cos(ry) * 0.38 + Math.sin(ry) * 0.1, 2.5, z - Math.sin(ry) * 0.38 + Math.cos(ry) * 0.1, 0, 0, 0, 0.06, 0.3, 0.02);
  addCollider(x - 0.38, z - 0.38, x + 0.38, z + 0.38, { tall: false });
}

export function sarcophagus(ctx, x, z, ry) {
  const m = materials();
  const b = ctx.b;
  b.add(worldBox(1.0, 0.9, 2.3, 1), m.stoneWall, mtx(x, 0.45, z, 0, ry, 0));
  b.add(worldBox(1.1, 0.15, 2.4, 1), m.marbleWhite, mtx(x, 0.97, z, 0, ry, 0));
  const c = Math.cos(ry), s = Math.sin(ry);
  // effigy
  b.put(G.ball(), m.marbleWhite, x, 1.15, z, ry, 0, 0, 0.3, 0.12, 0.9);
  b.put(G.ball(), m.marbleWhite, x - s * 0.85, 1.18, z - c * 0.85, 0, 0, 0, 0.13);
  const hw = Math.abs(c) * 0.55 + Math.abs(s) * 1.2;
  const hd = Math.abs(s) * 0.55 + Math.abs(c) * 1.2;
  addCollider(x - hw, z - hd, x + hw, z + hd, { tall: false });
}

export function globe(ctx, x, z) {
  const m = materials();
  ctx.b.put(G.cyl8(), m.darkWood, x, 0.4, z, 0, 0, 0, 0.05, 0.8, 0.05);
  ctx.b.put(G.ring(), m.brass, x, 1.05, z, 0, 0, 0.4, 0.36, 0.36, 0.36);
  ctx.b.put(G.ball(), m.globe, x, 1.05, z, 0, 0, 0.4, 0.32);
  addCollider(x - 0.35, z - 0.35, x + 0.35, z + 0.35, { tall: false });
}

export function deskLamp(ctx, x, y, z) {
  const m = materials();
  if (place(ctx, 'vintage_oil_lamp', x, y, z, 0, { height: 0.55 })) {
    ctx.lights.addFlame(ctx.room, V(x, y + 0.27, z), 0.03);
    ctx.lights.addSource(ctx.room, V(x, y + 0.35, z), { color: 0xffc070, intensity: 2.2, range: 4.5, flicker: 0.04 });
    return;
  }
  ctx.b.put(G.cyl(), m.brass, x, y + 0.02, z, 0, 0, 0, 0.09, 0.04, 0.09);
  ctx.b.put(G.rod(), m.brass, x, y + 0.2, z, 0, 0, 0, 1, 0.36, 1);
  ctx.b.put(G.ball(), m.green, x, y + 0.42, z, 0, 0, 0, 0.2, 0.08, 0.1);
  ctx.lights.addSource(ctx.room, V(x, y + 0.3, z), { color: 0xffc070, intensity: 2.2, range: 4.5, flicker: 0.02 });
}
