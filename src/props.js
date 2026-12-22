// Furniture and architectural set dressing. Every factory writes static
// geometry into a Batcher and registers lights / flames / colliders.
import * as THREE from 'three';
import { P, worldBox, mtx } from './builder.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { materials, portraitMaterial, rugMaterial } from './materials.js';
import { addCollider, addOccluder } from './collision.js';
import { place, cloneModel, blobs, localTips, hideMaterial, bounds } from './models.js';
import { owlGeometry, gildedMaterial, effigyGeometry, effigyMaterial } from './sculpt.js';
import { sweep, sideToward, PROFILES } from './archi.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paintedSky, gownDamask, BANNER_POINT } from './textures.js';
import { mulberry32 } from './util.js';
import { createCharacter } from './characters.js';
import { wheelGeometry } from './crest.js';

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
    ctx.lights.addSource(ctx.room, V(x, bottom + hgt * 0.35, z), { color: 0xffb060, intensity, range, flicker: 0.05, bias: 4, shadow: true, glowR: width * 0.32 });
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
  ctx.lights.addSource(ctx.room, V(x, y - 0.4, z), { color: 0xffb060, intensity, range, flicker: 0.05, bias: 4, shadow: true });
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
    ctx.lights.addSource(ctx.room, V(x, top + size + 0.15, z), { intensity, range, flicker: 0.1, halo: 0.5 });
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

// A classical column: square plinth, an attic base (torus, scotia, torus),
// a shaft that tapers slightly towards the top, then astragal, necking,
// echinus and a square abacus carrying an impost block to the ceiling.
// Marble with gilt rings in the state rooms; plain stone below ground.
const lathe = (key, prof) => P(key, () => new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 40));
function columnBase(r) {
  const k = r.toFixed(3);
  return lathe('colBase-' + k, [
    [0, 0], [r * 1.32, 0], [r * 1.36, 0.03], [r * 1.36, 0.07], [r * 1.3, 0.1], [r * 1.2, 0.11], // lower torus
    [r * 1.12, 0.12], [r * 1.06, 0.15], [r * 1.07, 0.18], [r * 1.12, 0.19], // scotia
    [r * 1.17, 0.21], [r * 1.17, 0.24], [r * 1.1, 0.26], // upper torus
    [r * 1.04, 0.27], [r * 1.02, 0.3], [r, 0.32], [0, 0.32],
  ]);
}
function columnCapital(r) {
  const k = r.toFixed(3);
  return lathe('colCap-' + k, [
    [0, 0], [r * 0.9, 0], [r * 0.98, 0.015], [r * 1.0, 0.04], [r * 0.95, 0.06], [r * 0.9, 0.07], // astragal
    [r * 0.88, 0.07], [r * 0.88, 0.24], // necking
    [r * 0.94, 0.25], [r * 1.06, 0.29], [r * 1.2, 0.34], [r * 1.3, 0.4], [r * 1.34, 0.43], // echinus
    [r * 1.34, 0.44], [0, 0.44],
  ]);
}

export function column(ctx, x, z, h, { r = 0.35, mat } = {}) {
  const m = materials();
  const b = ctx.b;
  const stone = mat === m.stoneWall;
  const shaftMat = mat || m.marbleBlack;
  const trim = stone ? m.stoneWall : m.marbleWhite;
  const ring = stone ? m.stoneWall : m.oldGold;
  const pl = 0.34;
  b.add(worldBox(r * 2.9, pl, r * 2.9, 1), trim, mtx(x, pl / 2, z));
  b.add(worldBox(r * 3.0, 0.04, r * 3.0, 1), trim, mtx(x, pl - 0.02, z));
  b.add(columnBase(r), trim, mtx(x, pl, z));
  const s0 = pl + 0.32, impost = 0.32, s1 = h - impost - 0.18 - 0.44;
  b.add(P('colShaft', () => new THREE.CylinderGeometry(0.88, 1, 1, 40, 1, true).translate(0, 0.5, 0)), shaftMat, mtx(x, s0, z, 0, 0, 0, r, s1 - s0, r));
  if (!stone) {
    b.add(P('colRing', () => new THREE.TorusGeometry(1, 0.05, 8, 40).rotateX(Math.PI / 2)), ring, mtx(x, s0 + 0.03, z, 0, 0, 0, r * 1.01, r, r * 1.01));
  }
  b.add(columnCapital(r * 0.88 / 0.9), stone ? trim : m.marbleWhite, mtx(x, s1, z));
  if (!stone) b.add(P('colRing', () => new THREE.TorusGeometry(1, 0.05, 8, 40).rotateX(Math.PI / 2)), ring, mtx(x, s1 + 0.03, z, 0, 0, 0, r * 0.99, r, r * 0.99));
  const ab = r * 1.34 * (0.88 / 0.9) * 2 + 0.06;
  b.add(worldBox(ab, 0.18, ab, 1), trim, mtx(x, s1 + 0.44 + 0.09, z));
  if (!stone) b.add(worldBox(ab + 0.02, 0.025, ab + 0.02, 1), ring, mtx(x, s1 + 0.44 + 0.18, z));
  b.add(worldBox(ab - 0.08, impost, ab - 0.08, 1), trim, mtx(x, h - impost / 2, z));
  addCollider(x - r * 1.45, z - r * 1.45, x + r * 1.45, z + r * 1.45);
  addOccluder(x - r, 0, z - r, x + r, h, z + r);
}

// ------------------------------------------------------------ stone piers

// One repeat of the ashlar scan covers this many metres, so its coursing
// keeps the true size of the stones on every part cut from it.
const ASHLAR = 1.6;
// A lathe whose u wraps a whole number of tiles round the circumference and
// whose v follows the profile's length in metres (from `v0`), so drums,
// tori and fillets all show stone of the same grain. A point repeated in the
// profile makes a crisp arris there.
function stoneLathe(prof, { segs = 48, v0 = 0, u0 = 0 } = {}) {
  const rmax = Math.max(...prof.map((p) => p[0]));
  const n = Math.max(1, Math.round((2 * Math.PI * rmax) / ASHLAR));
  const L = [0];
  for (let j = 1; j < prof.length; j++) L.push(L[j - 1] + Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]));
  const pos = [], uv = [], idx = [];
  const Pn = prof.length;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
    for (let j = 0; j < Pn; j++) {
      pos.push(prof[j][0] * s, prof[j][1], prof[j][0] * c);
      uv.push(u0 + (i / segs) * n, (v0 + L[j]) / ASHLAR);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < Pn - 1; j++) {
    const a = i * Pn + j, b2 = a + Pn;
    if (L[j + 1] - L[j] < 1e-6) continue;
    idx.push(a, b2, a + 1, b2 + 1, a + 1, b2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // weld the seam's normals
  const nr = g.attributes.normal;
  for (let j = 0; j < Pn; j++) {
    const a = j, b2 = segs * Pn + j;
    const nx = nr.getX(a) + nr.getX(b2), ny = nr.getY(a) + nr.getY(b2), nz = nr.getZ(a) + nr.getZ(b2);
    const l = Math.hypot(nx, ny, nz) || 1;
    nr.setXYZ(a, nx / l, ny / l, nz / l);
    nr.setXYZ(b2, nx / l, ny / l, nz / l);
  }
  return g;
}

// A cushion capital: a cube whose lower corners are pared away by a sphere
// down to the round of the shaft, leaving a half-moon shield on each face.
function cushionCapital(r, a) {
  const H = Math.sqrt(Math.max(0.01, 2 * a * a - r * r));
  const R = a * Math.SQRT2;
  const K = 14, S = 64;
  const pos = [], uv = [], idx = [];
  const n = Math.max(1, Math.round((8 * a) / ASHLAR));
  for (let k = 0; k <= K; k++) {
    const y = H * (k / K);
    const rho = Math.sqrt(Math.max(0, R * R - (H - y) ** 2));
    for (let i = 0; i <= S; i++) {
      const th = (i / S) * Math.PI * 2 + Math.PI / 4;
      const c = Math.cos(th), s = Math.sin(th);
      const sq = a / Math.max(Math.abs(c), Math.abs(s));
      const rad = Math.min(rho, sq);
      pos.push(rad * s, y, rad * c);
      uv.push((i / S) * n, (y + 0.3) / ASHLAR);
    }
  }
  for (let k = 0; k < K; k++) for (let i = 0; i < S; i++) {
    const p = k * (S + 1) + i, q = p + S + 1;
    idx.push(p, q, p + 1, q + 1, p + 1, q);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { geo: g, H };
}

// A Romanesque pier for the vaults below ground: a drum shaft of dressed
// limestone on a moulded base and square plinth, an astragal, the cushion
// capital, and a chamfered abacus under the impost that takes the ribs.
export function stonePier(ctx, x, z, h, { r = 0.4, seed = 0 } = {}) {
  const m = materials();
  const b = ctx.b;
  const mat = m.ashlar || m.stoneWall;
  const a = r * 1.16; // half-width of the capital's top
  const ab = a + 0.035; // half-width of the abacus
  const plinthH = 0.26;
  const baseP = [[0, 0], [r * 1.34, 0], [r * 1.34, 0], [r * 1.34, 0.035], [r * 1.34, 0.035], [r * 1.3, 0.07], [r * 1.22, 0.1], [r * 1.13, 0.112],
    [r * 1.1, 0.13], [r * 1.07, 0.155], [r * 1.08, 0.175], [r * 1.12, 0.19], [r * 1.14, 0.205], [r * 1.12, 0.225], [r * 1.07, 0.24], [r * 1.02, 0.25], [r, 0.26]];
  const capH = Math.sqrt(2 * a * a - r * r);
  const abH = 0.1, chamf = 0.045, impost = 0.26, astr = 0.075;
  const shaft0 = plinthH + 0.26;
  const shaft1 = h - impost - abH - chamf - capH - astr;
  const k = `${r.toFixed(3)}`;
  const u0 = (seed * 0.37) % 1;
  b.add(worldBox(ab * 2 + 0.08, plinthH, ab * 2 + 0.08, ASHLAR), mat, mtx(x, plinthH / 2, z, 0, seed * 0.5 * Math.PI, 0));
  b.add(P('pierBase-' + k, () => stoneLathe(baseP)), mat, mtx(x, plinthH, z, 0, seed, 0));
  b.add(stoneLathe([[r, 0], [r, shaft1 - shaft0]], { v0: shaft0, u0 }), mat, mtx(x, shaft0, z));
  b.add(P('pierAstr-' + k, () => stoneLathe([[r, 0], [r * 1.05, 0.012], [r * 1.08, 0.035], [r * 1.06, 0.058], [r * 1.0, 0.07], [r, astr]])), mat, mtx(x, shaft1, z, 0, seed, 0));
  b.add(P('pierCap-' + k, () => cushionCapital(r, a).geo), mat, mtx(x, shaft1 + astr, z));
  const y2 = shaft1 + astr + capH;
  b.add(P('pierChamf-' + k, () => {
    const g = new THREE.CylinderGeometry(ab * Math.SQRT2, a * Math.SQRT2, chamf, 4, 1);
    g.rotateY(Math.PI / 4);
    g.translate(0, chamf / 2, 0);
    return g.toNonIndexed();
  }), mat, mtx(x, y2, z));
  b.add(worldBox(ab * 2, abH, ab * 2, ASHLAR), mat, mtx(x, y2 + chamf + abH / 2, z));
  const yI = y2 + chamf + abH;
  b.add(worldBox(ab * 2 - 0.06, h - yI + 0.02, ab * 2 - 0.06, ASHLAR), mat, mtx(x, (yI + h) / 2, z, 0, Math.PI / 2, 0));
  addCollider(x - ab - 0.04, z - ab - 0.04, x + ab + 0.04, z + ab + 0.04);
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

// A Louis XVI table: a top with a moulded thumbnail edge over a gilt-beaded
// apron, on four turned, tapering legs. With `cloth`, a velvet cloth falls
// over it to the floor in folds, cone-like at the corners, fringed in gold.
function tableGeometry(w, d, h) {
  return P(`table-${w}-${d}-${h}`, () => {
    const wood = [], gilt = [];
    const UP = V(0, 1, 0);
    const rect = (hw, hd, y) => [V(-hw, y, -hd), V(hw, y, -hd), V(hw, y, hd), V(-hw, y, hd)];
    const top = new THREE.BoxGeometry(w - 0.04, 0.03, d - 0.04);
    top.translate(0, h - 0.015, 0);
    wood.push(top);
    const edge = [[0, -0.035], [0.012, -0.035], [0.018, -0.03], [0.022, -0.02], [0.024, -0.008], [0.022, 0.0], [0.014, 0.004], [0, 0.004]];
    const ep = rect(w / 2 - 0.02, d / 2 - 0.02, h - 0.004);
    wood.push(sweep(edge, ep, { up: UP, closed: true, side: sideToward(ep, UP, V(0, h, -9)) }));
    const apron = new THREE.BoxGeometry(w - 0.16, 0.11, d - 0.16);
    apron.translate(0, h - 0.035 - 0.055, 0);
    wood.push(apron);
    const bead = [[0, -0.008], [0.006, -0.006], [0.008, 0], [0.006, 0.006], [0, 0.008]];
    const bp = rect(w / 2 - 0.08, d / 2 - 0.08, h - 0.15);
    gilt.push(sweep(bead, bp, { up: UP, closed: true, side: sideToward(bp, UP, V(0, h, -9)) }));
    const legH = h - 0.035;
    const leg = new THREE.LatheGeometry([[0, 0], [0.026, 0], [0.03, 0.012], [0.024, 0.03], [0.034, 0.06], [0.042, 0.085], [0.034, 0.11], [0.026, 0.13],
      [0.03, legH * 0.72], [0.038, legH * 0.74], [0.04, legH * 0.77], [0.034, legH * 0.79], [0.036, legH * 0.8], [0, legH * 0.8]].map(([r, y]) => new THREE.Vector2(r, y)), 16);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const lx = sx * (w / 2 - 0.1), lz = sz * (d / 2 - 0.1);
      const g = leg.clone();
      g.translate(lx, 0, lz);
      wood.push(g);
      const blk = new THREE.BoxGeometry(0.075, legH * 0.2, 0.075);
      blk.translate(lx, legH * 0.9, lz);
      wood.push(blk);
      const ros = new THREE.CylinderGeometry(0.022, 0.022, 0.006, 12).rotateX(Math.PI / 2);
      ros.translate(lx, legH * 0.9, lz + sz * 0.04);
      gilt.push(ros);
    }
    const strip = (list) => mergeGeometries(list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(name)) n.deleteAttribute(name);
      return n;
    }));
    return { wood: strip(wood), gilt: strip(gilt) };
  });
}

function clothGeometry(w, d, h) {
  return P(`cloth-${w}-${d}-${h}`, () => {
    const drop = h - 0.06;
    const W = w / 2 + drop, D = d / 2 + drop;
    const NU = 220, NV = Math.round(220 * D / W);
    // the creases it was folded and pressed in, a ridge or a groove a
    // millimetre high: in half and in quarters along its length, in half
    // across, each fold the other way to its neighbour
    const crease = (px, pz) => {
      const g = (v) => Math.exp(-((v / 0.007) ** 2));
      return 0.0011 * (g(px) - g(px - w / 4) - g(px + w / 4) - g(pz) * 0.8);
    };
    // (and, in the vertex colours, the light the folds keep from each
    // other: lit from the front by the candles on the table, the hanging
    // cloth's folds otherwise showed no shade at all, and the cloth read
    // as a white box)
    const pos = [], uv = [], idx = [], col = [];
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const px = -W + (2 * W * i) / NU, pz = -D + (2 * D * j) / NV;
      const qx = Math.max(-w / 2, Math.min(w / 2, px)), qz = Math.max(-d / 2, Math.min(d / 2, pz));
      const ox = px - qx, oz = pz - qz;
      const e = Math.hypot(ox, oz);
      if (e < 1e-6) { pos.push(px, h + 0.004 + crease(px, pz), pz); uv.push(px * 1.5, pz * 1.5); col.push(1, 1, 1); continue; }
      const nx = ox / e, nz = oz / e;
      // the cloth rolls over the table's edge, then falls in folds that
      // deepen toward the hem and die away along the corner cones
      const r = 0.02, arc = (r * Math.PI) / 2;
      let out, y, ao = 1;
      if (e < arc) {
        out = r * Math.sin(e / r);
        y = h + 0.004 - r * (1 - Math.cos(e / r));
      } else {
        const along = Math.abs(nx) > Math.abs(nz) ? pz : px;
        const k = 1 - Math.min(1, (Math.min(Math.abs(ox), Math.abs(oz)) / e) * 1.414);
        const hang = e - arc;
        // flutes some twenty centimetres apart, never evenly, rounded on the
        // ridge and pinched in the valley, growing from the table's edge
        // to the hem; the pressed creases run on down the sides
        const t = Math.min(1, hang / drop);
        const ph = (along * Math.PI * 2) / 0.21 + 3.0 * Math.sin(along * 2.3) + 1.2 * Math.sin(along * 6.1 + 1);
        const fl = Math.sin(ph);
        const shaped = Math.sign(fl) * Math.abs(fl) ** 0.7;
        const fold = (0.003 + 0.026 * t ** 0.8) * k * shaped * (0.6 + 0.4 * Math.sin(along * 1.7 + 2));
        const ramp = Math.min(1, hang / 0.12);
        const pressed = Math.abs(nx) > Math.abs(nz) ? crease(0, pz) : crease(px, 0);
        out = r + ramp * (0.03 + fold + 0.02 * t) + pressed * (1 - t * 0.6);
        y = h + 0.004 - r - hang;
        // deep in each fold the cloth either side shades it, the more as
        // the folds deepen toward the hem; low down, the floor and the
        // table's own shadow under its top darken it all a little; and
        // where the corners pile on the floor, most of all
        const valley = Math.max(0, -shaped) * k * Math.min(1, t * 1.4);
        ao = (1 - 0.5 * valley) * (1 - 0.12 * t * t) * (y < 0.06 ? 0.7 : 1);
      }
      pos.push(qx + nx * out, Math.max(0.05, y), qz + nz * out);
      uv.push(px * 1.5, pz * 1.5);
      col.push(ao, ao, ao);
    }
    const row = NU + 1;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const a = j * row + i, b2 = a + 1, c2 = a + row, d2 = c2 + 1;
      idx.push(a, c2, b2, b2, c2, d2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}

// Wine as it was kept in the 1740s: in hand-blown bottles of olive glass
// so dark it is nearly black, without labels. Two of the squat "mallets" of
// the day (straight-sided, a little wider at the base, a flat shoulder and a
// short neck finished with a string rim of applied glass) and an older
// "onion", bulbous, its neck long; each stoppered with a cork, one sealed
// over with red wax. Blown into no mould, none is quite true: each leans and
// swells a little its own way. (The glass is drawn opaque: the dark green
// shows only where light runs off its curves, which the sheen gives.)
let bottleMats;
function bottleMaterials() {
  if (!bottleMats) {
    bottleMats = {
      glass: new THREE.MeshPhysicalMaterial({
        color: 0x0b1307, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1, ior: 1.52,
        sheen: 0.5, sheenColor: new THREE.Color(0x355a12), sheenRoughness: 0.3, envMapIntensity: 1.8,
      }),
      cork: new THREE.MeshStandardMaterial({ color: 0x6e4e30, roughness: 0.92 }),
      wax: new THREE.MeshPhysicalMaterial({ color: 0x5c0b08, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.3 }),
    };
  }
  return bottleMats;
}
const BOTTLES = {
  // (radius, height) up the outside of the glass, metres
  mallet: [[0, 0.004], [0.05, 0], [0.055, 0.004], [0.056, 0.02], [0.054, 0.09], [0.052, 0.108], [0.048, 0.117], [0.034, 0.125],
    [0.018, 0.133], [0.0145, 0.143], [0.0138, 0.176], [0.0168, 0.179], [0.0168, 0.185], [0.0145, 0.187], [0.0145, 0.194], [0.0118, 0.196]],
  onion: [[0, 0.003], [0.045, 0], [0.064, 0.012], [0.073, 0.034], [0.071, 0.056], [0.06, 0.076], [0.04, 0.091], [0.022, 0.101],
    [0.0158, 0.112], [0.0136, 0.15], [0.0166, 0.153], [0.0166, 0.159], [0.0138, 0.161], [0.0122, 0.168]],
};
function bottleGeometry(kind, seed) {
  return P('bottle-' + kind + '-' + seed, () => {
    const g = new THREE.LatheGeometry(BOTTLES[kind].map(([r, y]) => new THREE.Vector2(r, y)), 28);
    // hand-blown: the body a touch out of round, swelling and leaning
    const r = mulberry32(seed);
    const ph = r() * 6.28, sw = 0.02 + r() * 0.025, lean = (r() - 0.5) * 0.05, la = r() * 6.28;
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const a = Math.atan2(z, x), k = 1 + sw * Math.sin(a + ph) * Math.min(1, y / 0.06) + 0.012 * Math.sin(2 * a + ph * 1.7);
      pos.setXYZ(i, x * k + Math.cos(la) * lean * y, y, z * k + Math.sin(la) * lean * y);
    }
    g.computeVertexNormals();
    return g;
  });
}
export function wineBottles(ctx, x, y, z, ry = 0) {
  const b = ctx.b, M = bottleMaterials();
  const c = Math.cos(ry), s = Math.sin(ry);
  [['mallet', 0, 0, 11, true], ['mallet', 0.125, 0.045, 12, false], ['onion', -0.13, 0.05, 13, false]].forEach(([kind, dx, dz, seed, sealed]) => {
    const px = x + c * dx + s * dz, pz = z - s * dx + c * dz;
    const prof = BOTTLES[kind], top = prof[prof.length - 1][1], rim = prof[prof.length - 1][0];
    const turn = ry + seed * 1.3;
    b.put(bottleGeometry(kind, seed), M.glass, px, y, pz, turn);
    // the cork, standing a little proud of the lip
    b.put(P('bottleCork', () => new THREE.CylinderGeometry(1, 0.96, 1, 14)), M.cork, px, y + top + 0.004, pz, 0, 0, 0, rim * 0.98, 0.012, rim * 0.98);
    // and the wax run down over the lip
    if (sealed) b.put(P('bottleWax', () => new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62)), M.wax, px, y + top - 0.004, pz, turn, 0, 0, rim * 1.45, 0.016, rim * 1.45);
  });
}

// Table linen: a white linen damask, as a great house laid its tables
// with. The figure is woven in satin floats that take the candlelight, the
// ground in a matte twill, so the flowers come and go across the cloth as
// the eye moves (a plain linen read as a white box). Shaded in its folds by
// clothGeometry's vertex colours.
function tableLinen(m) {
  return m.linenDamask ||= (() => {
    const dm = gownDamask();
    const rep = (t) => { const v = t.clone(); v.repeat.set(1.6, 1.6); v.needsUpdate = true; return v; };
    return new THREE.MeshPhysicalMaterial({
      // (an albedo no higher than the marble's: a metre from the candles a
      // true white burns out to a blank, and the figure with it)
      color: 0xa69f94,
      map: rep(dm.map),
      // (linen is duller than silk: the figure a soft gleam, not a mirror,
      // and faint where the cloth hangs, or it reads as stains)
      roughnessMap: rep(dm.rough),
      roughness: 1.3,
      anisotropyMap: rep(dm.aniso),
      anisotropy: 0.3,
      normalMap: m.linen.normalMap || null,
      normalScale: new THREE.Vector2(0.35, 0.35),
      // bleached linen's whiteness is in its sheen, seen across the table
      sheen: 1,
      sheenColor: new THREE.Color(0xfff8ee),
      sheenRoughness: 0.45,
      envMapIntensity: 0.5,
      vertexColors: true,
    });
  })();
}

export function table(ctx, x, z, ry, { w = 2, d = 1, h = 0.78, mat, cloth = false } = {}) {
  const m = materials();
  const b = ctx.b;
  const M = mtx(x, 0, z, 0, ry, 0);
  if (cloth) {
    b.add(clothGeometry(w, d, h), tableLinen(m), M);
  } else {
    const tg = tableGeometry(w, d, h);
    b.add(tg.wood, mat || m.darkWood, M);
    b.add(tg.gilt, m.oldGold, M);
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

// A knotted rug lying flat, with a cotton fringe at each short end.
export function rug(ctx, x, z, w, d, ry = 0, style = 'crimson') {
  const m = materials();
  // a slab of pile 12 mm thick; its sides show the dark overcast selvage
  const slab = new THREE.BoxGeometry(w, 0.012, d);
  const nrm = slab.attributes.normal, suv = slab.attributes.uv;
  for (let i = 0; i < suv.count; i++) if (Math.abs(nrm.getY(i)) < 0.5) suv.setXY(i, 0.002, 0.5);
  ctx.b.add(slab, rugMaterial(w, d, style), mtx(x, 0.006, z, 0, ry, 0));
  const at = mtx(x, 0.011, z, -Math.PI / 2, ry, 0);
  const L = 0.09;
  for (const end of [-1, 1]) {
    const g = new THREE.PlaneGeometry(w - 0.06, L);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setX(i, uv.getX(i) * (w - 0.06) / 0.6);
      if (end > 0) uv.setY(i, 1 - uv.getY(i));
    }
    g.translate(0, end * (d / 2 + L / 2 - 0.004), -0.001);
    ctx.b.add(g, m.fringe, at);
  }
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
    frame.updateMatrixWorld(true);
    frame.traverse((o) => {
      if (!o.isMesh || !/canvas/i.test(o.material.name)) return;
      // The scanned canvas is mapped glTF-style (v down) onto the middle of
      // its own texture; span the whole painted canvas, the right way up.
      const g = o.geometry.clone();
      const p = g.attributes.position, uv = g.attributes.uv;
      const v = new THREE.Vector3(), pts = [];
      for (let i = 0; i < p.count; i++) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).clone());
      const lo = pts.reduce((a, q) => a.min(q), pts[0].clone()), hi = pts.reduce((a, q) => a.max(q), pts[0].clone());
      pts.forEach((q, i) => uv.setXY(i, (q.x - lo.x) / (hi.x - lo.x), (q.y - lo.y) / (hi.y - lo.y)));
      uv.needsUpdate = true;
      o.geometry = g;
      o.material = portraitMaterial(opts);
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

let sootMat = null;
function sootBrick() {
  if (!sootMat) {
    sootMat = materials().brick.clone();
    sootMat.color = new THREE.Color(0x2a1e1a);
  }
  return sootMat;
}

// A carved marble chimneypiece in local space (x along the wall, y up, z
// out of the wall from its face): a surround with a serpentine opening and a
// tall frieze, console jambs, a moulded shelf, ormolu mounts, and inside it a
// brick firebox with canted cheeks, a cast-iron fireback, firedogs and logs.
function chimneypiece(W, h) {
  return P(`chimney-${W}-${h}`, () => {
    const OW = W - 1.0, OH = h * 0.62, TOP = h + 0.39, D = 0.38;
    const out = { marble: [], gilt: [], brick: [], iron: [], soot: [], logs: [] };
    const ext = (shape, depth, bevel = 0.02, seg = 3) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: seg, curveSegments: 18 });
    // the surround: one piece, the opening cut up into it
    const S = new THREE.Shape();
    S.moveTo(-W / 2, 0);
    S.lineTo(-W / 2, TOP);
    S.lineTo(W / 2, TOP);
    S.lineTo(W / 2, 0);
    S.lineTo(OW / 2, 0);
    S.lineTo(OW / 2, OH - 0.14);
    S.quadraticCurveTo(OW / 2, OH, OW / 2 - 0.16, OH);
    S.bezierCurveTo(OW * 0.2, OH, OW * 0.12, OH + 0.1, 0, OH + 0.1);
    S.bezierCurveTo(-OW * 0.12, OH + 0.1, -OW * 0.2, OH, -OW / 2 + 0.16, OH);
    S.quadraticCurveTo(-OW / 2, OH, -OW / 2, OH - 0.14);
    S.lineTo(-OW / 2, 0);
    S.closePath();
    out.marble.push(ext(S, D, 0.022));
    // console jambs: an S-curve in profile ending in a scroll under the shelf
    const C = new THREE.Shape();
    C.moveTo(D - 0.02, 0);
    C.lineTo(D + 0.13, 0);
    C.lineTo(D + 0.13, 0.1);
    C.quadraticCurveTo(D + 0.13, 0.14, D + 0.1, 0.15);
    C.bezierCurveTo(D + 0.06, 0.4, D + 0.06, 0.9, D + 0.1, TOP - 0.55);
    C.bezierCurveTo(D + 0.14, TOP - 0.38, D + 0.17, TOP - 0.3, D + 0.15, TOP - 0.24);
    C.quadraticCurveTo(D + 0.15, TOP - 0.2, D + 0.11, TOP - 0.2);
    C.lineTo(D - 0.02, TOP - 0.2);
    C.closePath();
    for (const sx of [-1, 1]) {
      const g = ext(C, 0.22, 0.014, 2);
      g.rotateY(-Math.PI / 2);
      g.translate(sx * (W / 2 - 0.2) + 0.11, 0, 0);
      out.marble.push(g);
      // a gilt rosette on the scroll
      const r = new THREE.CylinderGeometry(0.045, 0.05, 0.03, 16).rotateX(Math.PI / 2);
      r.translate(sx * (W / 2 - 0.2), TOP - 0.26, D + 0.17);
      out.gilt.push(r);
    }
    // the shelf: a slab with a moulded edge on the front and both returns
    const UP = new THREE.Vector3(0, 1, 0);
    const shelfPath = [new THREE.Vector3(-W / 2 - 0.06, TOP, 0), new THREE.Vector3(-W / 2 - 0.06, TOP, D + 0.02), new THREE.Vector3(W / 2 + 0.06, TOP, D + 0.02), new THREE.Vector3(W / 2 + 0.06, TOP, 0)];
    const cove = [];
    for (let i = 0; i <= 8; i++) { const a = Math.PI - (i / 8) * Math.PI / 2; cove.push([0.075 + Math.cos(a) * 0.06, -0.18 + Math.sin(a) * 0.06]); }
    const torus = [];
    for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + (i / 6) * Math.PI; torus.push([0.085 + Math.cos(a) * 0.022, -0.074 + Math.sin(a) * 0.022]); }
    const shelfProfile = [[0, -0.21], [0.015, -0.21], ...cove, [0.085, -0.12], [0.085, -0.096], ...torus.slice(1), [0.15, -0.046], [0.158, -0.036], [0.16, 0.012], [0.152, 0.028], [0, 0.028]];
    out.marble.push(sweep(shelfProfile, shelfPath, { up: UP, side: sideToward(shelfPath, UP, new THREE.Vector3(-W, TOP, 0.2)) }));
    const plate = new THREE.BoxGeometry(W + 0.12, 0.03, D + 0.02);
    plate.translate(0, TOP + 0.013, (D + 0.02) / 2);
    out.marble.push(plate);
    // an ormolu fillet round the frieze panel and a cartouche at its centre
    const fy0 = OH + 0.22, fy1 = TOP - 0.32, fx = OW / 2 - 0.05;
    const OUTZ = new THREE.Vector3(0, 0, 1);
    const fr = [new THREE.Vector3(-fx, fy0, D + 0.02), new THREE.Vector3(-fx, fy1, D + 0.02), new THREE.Vector3(fx, fy1, D + 0.02), new THREE.Vector3(fx, fy0, D + 0.02)];
    const fprof = PROFILES.frame.map(([a, b]) => [a * 0.55, b * 0.55]);
    out.gilt.push(sweep(fprof, fr, { up: OUTZ, closed: true, side: sideToward(fr, OUTZ, new THREE.Vector3(0, (fy0 + fy1) / 2, D)) }));
    const cy = (fy0 + fy1) / 2;
    const oval = new THREE.Shape().absellipse(0, 0, 0.2, 0.13, 0, Math.PI * 2, false);
    const cart = ext(oval, 0.012, 0.012, 2);
    cart.translate(0, cy, D + 0.02);
    out.gilt.push(cart);
    // within it, the eye in its triangle
    const tri = new THREE.Shape();
    tri.moveTo(-0.1, -0.06); tri.lineTo(0.1, -0.06); tri.lineTo(0, 0.1); tri.closePath();
    tri.holes.push(new THREE.Path().absellipse(0, -0.005, 0.042, 0.022, 0, Math.PI * 2, true));
    const tg = ext(tri, 0.01, 0.006, 1);
    tg.translate(0, cy, D + 0.052);
    out.marble.push(tg);
    const pupil = new THREE.SphereGeometry(0.014, 12, 8);
    pupil.translate(0, cy - 0.005, D + 0.05);
    out.gilt.push(pupil);
    // swags hanging from the cartouche: a chain of gilt beads
    for (const sx of [-1, 1]) {
      for (let i = 1; i <= 9; i++) {
        const t = i / 10;
        const bx = sx * (0.2 + t * (fx - 0.32));
        const by = cy + 0.02 - Math.sin(t * Math.PI) * 0.12;
        const bead = new THREE.SphereGeometry(0.016 + 0.01 * Math.sin(t * Math.PI), 10, 8);
        bead.scale(1.3, 1, 0.7);
        bead.translate(bx, by, D + 0.03);
        out.gilt.push(bead);
      }
    }
    // the firebox: canted brick cheeks, a brick back and hearth, a sooty throat
    // (its back stands clear of the room's wainscot, skirting and chair rail,
    // which run along the wall behind the chimneypiece and would otherwise
    // show through as panelled wood at the back of the fire)
    const bw = OW / 2 - 0.13, fz = D - 0.01, BZ = 0.075;
    for (const sx of [-1, 1]) {
      const g = new THREE.PlaneGeometry(1, OH + 0.12);
      const len = Math.hypot(OW / 2 - bw, fz - BZ);
      g.scale(len, 1, 1);
      g.rotateY(-sx * Math.atan2(fz - BZ, OW / 2 - bw));
      g.translate(sx * (OW / 2 + bw) / 2 - sx * 0.004, (OH + 0.12) / 2, (fz + BZ) / 2);
      out.brick.push(g);
    }
    const back = new THREE.PlaneGeometry(bw * 2, OH + 0.12);
    back.translate(0, (OH + 0.12) / 2, BZ);
    out.brick.push(back);
    const floorB = new THREE.PlaneGeometry(OW, fz - BZ).rotateX(-Math.PI / 2);
    floorB.translate(0, 0.008, (fz + BZ) / 2);
    out.brick.push(floorB);
    const throat = new THREE.PlaneGeometry(OW, fz - BZ).rotateX(Math.PI / 2);
    throat.translate(0, OH - 0.03, (fz + BZ) / 2);
    out.soot.push(throat);
    // the fireback: an arched iron plate with a raised border
    const FB = new THREE.Shape();
    const fw = bw * 0.82, fh = OH * 0.62;
    FB.moveTo(-fw, 0); FB.lineTo(fw, 0); FB.lineTo(fw, fh * 0.7);
    FB.quadraticCurveTo(fw, fh, 0, fh); FB.quadraticCurveTo(-fw, fh, -fw, fh * 0.7); FB.closePath();
    const fb = ext(FB, 0.015, 0.012, 2);
    fb.translate(0, 0.01, BZ + 0.006);
    out.iron.push(fb);
    const ring = new THREE.TorusGeometry(0.12, 0.012, 6, 32);
    ring.translate(0, fh * 0.55, BZ + 0.04);
    out.iron.push(ring);
    // firedogs: an iron billet running back from a brass-capped upright
    for (const sx of [-1, 1]) {
      const x = sx * OW * 0.3;
      const bar = new THREE.BoxGeometry(0.035, 0.035, fz - BZ - 0.04);
      bar.translate(x, 0.1, (fz + BZ) / 2);
      out.iron.push(bar);
      const post = new THREE.LatheGeometry([[0, 0], [0.05, 0], [0.05, 0.02], [0.025, 0.05], [0.02, 0.2], [0.035, 0.24], [0.02, 0.27], [0, 0.27]].map(([r, y]) => new THREE.Vector2(r, y)), 14);
      post.translate(x, 0, fz + 0.02);
      out.iron.push(post);
      const ball = new THREE.SphereGeometry(0.045, 16, 12);
      ball.translate(x, 0.31, fz + 0.02);
      out.gilt.push(ball);
      const urn = new THREE.LatheGeometry([[0, 0], [0.03, 0], [0.025, 0.03], [0.012, 0.05], [0, 0.06]].map(([r, y]) => new THREE.Vector2(r, y)), 12);
      urn.translate(x, 0.35, fz + 0.02);
      out.gilt.push(urn);
    }
    // logs: knotted, split, charred, laid across the dogs
    const logAt = [[-0.04, 0.19, 0.15, 0.12, 1.25], [0.06, 0.2, 0.28, -0.08, 1.15], [0.0, 0.31, 0.22, 0.25, 1.0]];
    logAt.forEach(([lx, ly, lz, yaw, len], k) => {
      const g = new THREE.CylinderGeometry(0.068, 0.075, len * OW * 0.62, 12, 6);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const a = Math.atan2(z, x);
        const r = 1 + 0.08 * Math.sin(a * 5 + k * 2 + y * 9) + 0.05 * Math.sin(a * 11 + y * 23) + (Math.abs(y) > 0.001 ? 0 : 0);
        p.setXYZ(i, x * r, y, z * r);
      }
      g.computeVertexNormals();
      g.rotateZ(Math.PI / 2);
      g.rotateY(yaw);
      g.translate(lx, ly, lz);
      out.logs.push(g);
    });
    const res = {};
    for (const [k, list] of Object.entries(out)) {
      res[k] = list.length ? mergeGeometries(list.map((g) => {
        const n = g.index ? g.toNonIndexed() : g;
        for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(name)) n.deleteAttribute(name);
        return n;
      })) : null;
    }
    return res;
  });
}

export function fireplace(ctx, x, z, ry, { w = 2.6, h = 2.0 } = {}) {
  const m = materials();
  const b = ctx.b;
  const fx = Math.sin(ry), fz = Math.cos(ry);
  const c = Math.cos(ry), s = Math.sin(ry);
  const loc = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  const cp = chimneypiece(w, h);
  const M = mtx(x, 0, z, 0, ry, 0);
  b.add(cp.marble, m.marbleSatin, M); // black Belgian marble, the ormolu bright against it
  b.add(cp.gilt, m.gold, M);
  b.add(cp.brick, sootBrick(), M);
  b.add(cp.iron, m.iron, M);
  b.add(cp.soot, m.void, M);
  b.add(cp.logs, m.blackWood, M);
  const OW = w - 1.0;
  // embers beneath the logs
  const [ex, ez] = loc(0, 0.22);
  b.add(worldBox(OW - 0.4, 0.03, 0.24, 1), m.ember, mtx(ex, 0.025, ez, 0, ry, 0));
  // the fire: noise-driven flame sheets turned to face the viewer, over a
  // bed of breathing coals
  const fm = fireMaterial(ctx.lights);
  for (let i = 0; i < 5; i++) {
    const [px, pz] = loc((i - 2) * OW * 0.14, 0.2 + (i % 2) * 0.05);
    const fw = OW * (i === 2 ? 0.42 : 0.3), fh = i === 2 ? 0.95 : 0.55 + 0.12 * (i % 2);
    const g = new THREE.PlaneGeometry(fw, fh);
    g.translate(0, fh / 2, 0);
    const seed = new Float32Array(g.attributes.position.count).fill(i * 3.7 + Math.random());
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const fire = new THREE.Mesh(g, fm);
    fire.position.set(px, 0.14, pz);
    fire.renderOrder = 4;
    ctx.group.add(fire);
  }
  const coals = new THREE.Mesh(new THREE.PlaneGeometry(OW - 0.2, 0.3, 1, 1), coalMaterial(ctx.lights));
  const [cx0, cz0] = loc(0, 0.2);
  coals.position.set(cx0, 0.045, cz0);
  coals.rotation.set(-Math.PI / 2, ry, 0, 'YXZ');
  ctx.group.add(coals);
// on the mantel: a clock between two candlesticks
  const [kx, kz] = loc(0, 0.42);
  place(ctx, 'mantel_clock_01', kx, h + 0.42, kz, ry, { width: 0.55 });
  for (const sx of [-1, 1]) {
    const [cx, cz] = loc(sx * (w / 2 - 0.15), 0.42);
    const o = place(ctx, 'brass_candleholders', cx, h + 0.42, cz, ry, { height: 0.42 }, { node: 'brass_candleholder_02' });
    if (o) lightCandles(ctx, o, 0.035);
  }
  // hearth slab
  const [hx, hz] = loc(0, 0.84);
  // (honed, not polished: a polished one threw the fire's light back as a
  // glowing ball lying on the floor)
  b.add(worldBox(w + 0.3, 0.04, 0.9, 1), m.marbleHoned, mtx(hx, 0.02, hz, 0, ry, 0));
  // the fire's light comes from the mouth of the firebox, low: hung out in
  // the room at head height it mirrored in the polished black marble as a
  // bulb floating over the grate, a light the fire could never have cast
  // (its size is that of the whole glowing mouth and the lit brick round it,
  // not the flames': at the flames' size the highlight on the boards in front
  // of the library's fire was a ball of light lying on the floor)
  ctx.lights.addSource(ctx.room, V(x + fx * 0.72, 0.78, z + fz * 0.72), { color: 0xff6a20, intensity: 10, range: 9, flicker: 0.22, bias: 2, shadow: V(fx * 4, -0.35, fz * 4), haloAt: V(x + fx * 0.35, 0.55, z + fz * 0.35), halo: 0.45, size: 2.6 });
  const hw = Math.abs(c) * w / 2 + Math.abs(s) * 0.55;
  const hd = Math.abs(s) * w / 2 + Math.abs(c) * 0.55;
  const [ccx, ccz] = loc(0, 0.25);
  addCollider(ccx - hw, ccz - hd, ccx + hw, ccz + hd);
}

// A curtain of pleated velvet `W` wide hanging from height `H`: regular
// pleats at the pole, gathered toward the outer edge (`side`) by a tie-back
// a third of the way up, falling free below it and pooling on the floor.
function curtainGeometry(W, H, side) {
  return P('curtain' + W + '-' + H.toFixed(2) + side, () => {
    const NU = 56, NV = 44;
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= NV; j++) {
      const v = j / NV; // 0 at the pole, 1 at the floor
      const y = H * (1 - v);
      const pinch = curtainPinch(1 - v);
      const width = W * pinch;
      for (let i = 0; i <= NU; i++) {
        const u = i / NU;
        const folds = 6;
        // deeper folds where the cloth is gathered, flaring again at the hem
        const amp = 0.035 + 0.075 * (1 - pinch) + 0.03 * Math.max(0, v - 0.85) / 0.15;
        const ph = u * folds * Math.PI * 2 + v * 0.8 + Math.sin(u * 9.0) * 0.3;
        const depth = amp * (0.5 + 0.5 * Math.sin(ph)) + 0.01 * Math.sin(ph * 2.3 + 1.1);
        // the outer edge stays at the wall end; the inner edge is drawn back to the tie
        const xu = side * (W * 0.5) - side * (u * width);
        const pool = Math.max(0, v - 0.95) / 0.05; // the hem spreading on the floor
        pos.push(xu - side * pool * 0.04 * u, Math.max(0.006, y - pool * 0.02), depth + pool * 0.1 * (0.6 + 0.4 * Math.sin(ph)));
        uv.push(u * width * 3, v * H * 0.7);
      }
    }
    const row = NU + 1;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const a = j * row + i, b2 = a + 1, c2 = a + row, d = c2 + 1;
      if (side > 0) idx.push(a, c2, b2, b2, c2, d);
      else idx.push(a, b2, c2, b2, d, c2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}

const CURTAIN_TIE = 0.36; // tie-back height as a fraction of the drop
// width of a curtain at height fraction `hf`: full at the pole, gathered at the tie-back, freer below
function curtainPinch(hf) {
  const T = CURTAIN_TIE;
  return hf > T ? 0.4 + 0.6 * Math.pow((hf - T) / (1 - T), 1.4) : 0.4 + 0.26 * Math.pow((T - hf) / T, 0.8);
}

// the cord that gathers it: a loop round the bunched cloth
function curtainCord(W, H, side) {
  return P('cord' + W + '-' + H.toFixed(2) + side, () => {
    const wt = W * curtainPinch(CURTAIN_TIE);
    const g = new THREE.TorusGeometry(1, 0.014, 6, 40);
    g.scale(wt / 2 + 0.02, 0.07, 1);
    g.rotateX(Math.PI / 2);
    g.scale(1, 1, 1);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) * 0.75 + 0.045);
    g.translate(side * (W / 2 - wt / 2), H * CURTAIN_TIE, 0);
    g.computeVertexNormals();
    return g;
  });
}

let curtainMat = null;
function curtainMaterial() {
  if (!curtainMat) {
    curtainMat = materials().velvet.clone();
    curtainMat.side = THREE.DoubleSide;
  }
  return curtainMat;
}

// a passementerie tassel: the cord's loop, a turned head, a whipped collar
// and a skirt of gold threads hanging in strands
function tasselGeometry() {
  const g = new THREE.LatheGeometry([
    [0, 0.002], [0.03, 0], [0.038, 0.012], [0.034, 0.05], [0.027, 0.09], [0.022, 0.104], [0.024, 0.108], [0.024, 0.118], [0.017, 0.124],
    [0.024, 0.138], [0.03, 0.158], [0.026, 0.178], [0.014, 0.19], [0.007, 0.196], [0.007, 0.215], [0, 0.216],
  ].map(([r, yy]) => new THREE.Vector2(r, yy)), 48);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y > 0.1) continue;
    const a = Math.atan2(x, z);
    // strands: fine flutes, loosening toward the ends
    const f = 1 + (0.05 + 0.12 * (1 - y / 0.1)) * Math.sin(a * 22) * Math.sin(a * 7 + 1.3);
    p.setXYZ(i, x * f, y, z * f);
  }
  g.computeVertexNormals();
  return g;
}

export function tallWindow(ctx, x, z, ry, { w = 2, h = 5, y0 = 1.2, shaft = true } = {}) {
  const m = materials();
  const b = ctx.b;
  const fx = Math.sin(ry), fz = Math.cos(ry);
  b.add(new THREE.PlaneGeometry(w, h), m.windowGlass, mtx(x + fx * 0.01, y0 + h / 2, z + fz * 0.01, 0, ry, 0));
  if (!ctx.lights.flameMaterials.includes(m.windowGlass)) ctx.lights.flameMaterials.push(m.windowGlass);
  // frame
  b.add(worldBox(w + 0.3, 0.2, 0.25, 1), m.stoneWall, mtx(x, y0 - 0.1, z, 0, ry, 0));
  b.add(worldBox(w + 0.3, 0.2, 0.18, 1), m.stoneWall, mtx(x, y0 + h + 0.1, z, 0, ry, 0));
  const c = Math.cos(ry), s = Math.sin(ry);
  for (const sx of [-1, 1]) {
    b.add(worldBox(0.15, h, 0.18, 1), m.stoneWall, mtx(x + c * sx * (w / 2 + 0.07), y0 + h / 2, z - s * sx * (w / 2 + 0.07), 0, ry, 0));
  }
  // heavy velvet drapes hung from a gilt pole, tied back, pooling on the floor
  const top = y0 + h + 0.45;
  const CW = 1.1;
  for (const sx of [-1, 1]) {
    const M = mtx(x + c * sx * (w / 2) + fx * 0.22, 0, z - s * sx * (w / 2) + fz * 0.22, 0, ry, 0);
    b.add(curtainGeometry(CW, top, sx), curtainMaterial(), M);
    b.add(curtainCord(CW, top, sx), m.oldGold, M);
    // the tie-back's tassel
    const ty = top * CURTAIN_TIE;
    const off = w / 2 + CW / 2 - CW * curtainPinch(CURTAIN_TIE) / 2;
    b.put(P('curtainTassel2', tasselGeometry), m.oldGold,
      x + c * sx * off + fx * 0.32, ty - 0.26, z - s * sx * off + fz * 0.32, ry);
  }
  b.add(P('curtainPole', () => new THREE.CylinderGeometry(0.03, 0.03, 1, 12).rotateZ(Math.PI / 2)), m.oldGold, mtx(x + fx * 0.22, top + 0.04, z + fz * 0.22, 0, ry, 0, w + 1.5, 1, 1));
  for (const sx of [-1, 1]) {
    b.put(P('poleFinial', () => new THREE.SphereGeometry(0.055, 12, 10)), m.oldGold, x + c * sx * (w / 2 + 0.78) + fx * 0.22, top + 0.04, z - s * sx * (w / 2 + 0.78) + fz * 0.22);
  }
  if (shaft) {
    // Moonlight: the window swept into the room as a volume the scattering
    // pass lights up, and the pool it leaves on the floor.
    const tilt = 0.72;
    const dir = V(fx * Math.sin(tilt), -Math.cos(tilt), fz * Math.sin(tilt));
    const across = V(c * w, 0, -s * w);
    const corner = V(x - c * w / 2 + fx * 0.05, y0, z + s * w / 2 + fz * 0.05);
    ctx.lights.addShaft(ctx.room, corner, across, V(0, h, 0), dir);
    const tn = Math.tan(tilt);
    const near = y0 * tn, far = (y0 + h) * tn;
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, 0.5); // z: 0 at the window bottom's image, 1 at the top's
    const patch = new THREE.Mesh(g, moonPatchMaterial());
    patch.scale.set(w, 1, far - near);
    patch.position.set(x + fx * (near + 0.05), 0.012, z + fz * (near + 0.05));
    patch.rotation.y = ry;
    patch.renderOrder = 2;
    ctx.group.add(patch);
  }
}

// Flame sheets: a cylindrical billboard (it turns about its upright axis to
// face the camera) shaded with two octaves of rising, turbulent noise
// through a black-body ramp. Named 'flame' so the reflection probes skip it.
let fireMat = null;
function fireMaterial(lights) {
  if (fireMat) return fireMat;
  fireMat = new THREE.ShaderMaterial({
    name: 'fireFlame',
    uniforms: { time: { value: 0 }, scale: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float seed;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = uv;
        vSeed = seed;
        vec3 c = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 toCam = cameraPosition - c;
        toCam.y = 0.0;
        vec3 f = normalize(toCam);
        vec3 r = vec3(f.z, 0.0, -f.x);
        vec3 wp = c + r * position.x + vec3(0.0, position.y, 0.0) + f * 0.02 * seed;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float time;
      varying vec2 vUv;
      varying float vSeed;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float a = 0.5, s = 0.0;
        for (int i = 0; i < 4; i++) { s += a * n(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
        return s;
      }
      void main() {
        float t = time + vSeed * 7.0;
        vec2 q = vec2(vUv.x - 0.5, vUv.y);
        // turbulence carried upward, faster higher up
        vec2 warp = vec2(fbm(vec2(q.x * 3.0, q.y * 2.0 - t * 1.3)), fbm(vec2(q.x * 3.0 + 5.2, q.y * 2.0 - t * 1.1)));
        float lick = fbm(vec2(q.x * 5.0 + warp.x * 1.4, q.y * 3.2 - t * 2.4) + warp * 0.8);
        // tongues: several narrow flames rising from the logs
        // (narrow, with dark air between them: five sheets of broad soft
        // flame laid over one another added up to a white blot filling the
        // firebox, in which no flame could be made out)
        float tongues = pow(0.5 + 0.5 * sin(q.x * 17.0 + vSeed * 3.0 + sin(t * 1.7 + q.y * 4.0) * 1.2), 2.2);
        float width = mix(0.42, 0.04, pow(vUv.y, 0.7));
        float body = smoothstep(width, width * 0.3, abs(q.x + (warp.x - 0.5) * 0.35 * vUv.y));
        float heat = body * (1.25 - vUv.y * 1.35) * mix(0.15, 1.25, tongues) + (lick - 0.5) * 1.1 - vUv.y * 0.2;
        heat = clamp(heat * 1.5, 0.0, 1.0) * smoothstep(0.0, 0.06, vUv.y);
        // deep orange through most of the flame, yellow in its body, and
        // only the hottest cores, low over the logs, near white
        // (the sheets add, so a core of white in each stacked to a row of
        // white-hot shards seen from across the room: the yellow is kept
        // yellow, and only the base of the middle flame goes pale)
        vec3 col = vec3(0.9, 0.13, 0.015) * smoothstep(0.1, 0.45, heat)
                 + vec3(1.0, 0.4, 0.05) * smoothstep(0.42, 0.8, heat)
                 + vec3(0.55, 0.36, 0.16) * smoothstep(0.86, 1.0, heat) * (1.0 - smoothstep(0.12, 0.35, vUv.y));
        gl_FragColor = vec4(col * 0.72, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  lights.flameMaterials.push(fireMat);
  return fireMat;
}

// Glowing coals: cells of embers that brighten and dim as air reaches them.
let coalMat = null;
function coalMaterial(lights) {
  if (coalMat) return coalMat;
  coalMat = new THREE.ShaderMaterial({
    name: 'coalFlame',
    uniforms: { time: { value: 0 }, scale: { value: 1 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float time;
      varying vec2 vUv;
      vec2 h2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
      void main() {
        vec2 p = vUv * vec2(14.0, 4.0);
        vec2 i = floor(p), f = fract(p);
        float d1 = 8.0, d2 = 8.0, id = 0.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(x, y), o = h2(i + g);
          float d = length(g + o - f);
          if (d < d1) { d2 = d1; d1 = d; id = o.x; } else if (d < d2) d2 = d;
        }
        float crack = smoothstep(0.02, 0.12, d2 - d1);
        float glow = 0.5 + 0.5 * sin(time * (0.6 + id * 1.4) + id * 30.0);
        float edge = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.7, vUv.y) * smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        float heat = mix(1.0 - crack, 0.35 * glow, crack * 0.8) * edge;
        vec3 col = vec3(1.4, 0.22, 0.03) * heat + vec3(1.0, 0.55, 0.15) * pow(heat, 3.0);
        gl_FragColor = vec4(col * 1.6 + vec3(0.02, 0.006, 0.004), 1.0);
      }`,
  });
  lights.flameMaterials.push(coalMat);
  return coalMat;
}

let moonPatch = null;
function moonPatchMaterial() {
  return (moonPatch ||= new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(0x8fa6e0).multiplyScalar(0.42) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = vec2(uv.x, 1.0 - uv.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      varying vec2 vUv;
      float bar(float x, float at, float w) { return smoothstep(w, w * 0.4, abs(x - at)); }
      void main() {
        // the window's leading and mullions, softened by the distance travelled
        vec2 uv = vUv;
        float edge = smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x) * smoothstep(0.0, 0.05, uv.y) * smoothstep(1.0, 0.92, uv.y);
        float lead = 1.0 - 0.85 * max(bar(uv.x, 0.5, 0.035), bar(uv.y, 0.67, 0.03));
        vec2 f = abs(fract(uv * vec2(8.0, 16.0)) - 0.5);
        lead *= 1.0 - 0.35 * smoothstep(0.42, 0.5, max(f.x, f.y));
        float fall = mix(0.65, 1.0, uv.y);
        gl_FragColor = vec4(color * edge * lead * fall, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  }));
}

// A silk banner hung from a gilt rod: the cloth held flat at the top by
// the rod through its sleeve and falling into a few soft rolls toward the
// foot, weighted by a bullion fringe along its pointed hem and a tassel at
// the point. (A flat plane read as a painted board nailed to the wall.)
function bannerGeometries(w, h) {
  return P(`banner-${w}-${h}`, () => {
    const NU = 30, NV = 48, pt = h * BANNER_POINT, FL = 0.13;
    const r = mulberry32(Math.round(w * 100 + h * 10));
    const ph = [r() * 6.3, r() * 6.3];
    // how far the cloth stands off the wall: flat under the rod, rolling
    // more as it falls (never into the wall)
    const fold = (u, v) => {
      const amp = 0.006 + 0.034 * Math.pow(v, 1.3);
      const f = 0.62 * Math.sin(Math.PI * 2 * 3.1 * u + ph[0]) + 0.38 * Math.sin(Math.PI * 2 * 5.3 * u + ph[1] + v * 0.9);
      // the selvedges turn back a little toward the wall
      const sel = 0.012 * v * (smooth01((Math.abs(u - 0.5) - 0.4) / 0.1));
      return amp * (1 + f) - sel + 0.004;
    };
    const yb = (u) => -h / 2 + pt * Math.abs(2 * u - 1);
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU, v = j / NV;
      const y = h / 2 + (yb(u) - h / 2) * v;
      pos.push((u - 0.5) * w, y, fold(u, v));
      uv.push(u, (y + h / 2) / h);
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const cloth = new THREE.BufferGeometry();
    cloth.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    cloth.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    cloth.setIndex(idx);
    cloth.computeVertexNormals();
    // the fringe hangs plumb from the hem, wherever the hem has rolled
    const fp = [], fu = [], fi = [];
    let s = 0;
    for (let i = 0; i <= NU; i++) {
      const u = i / NU, x = (u - 0.5) * w, y = yb(u), z = fold(u, 1) + 0.003;
      if (i) s += Math.hypot(w / NU, y - yb((i - 1) / NU));
      const sway = 0.004 * Math.sin(u * 23);
      fp.push(x, y + 0.012, z, x + sway, y - FL, z + 0.004);
      fu.push(s / 0.16, 1, s / 0.16, 0);
      if (i) { const a = (i - 1) * 2; fi.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    }
    const fr = new THREE.BufferGeometry();
    fr.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    fr.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2));
    fr.setIndex(fi);
    fr.computeVertexNormals();
    // a tassel at the point: a turned head, a waist bound in cord, a skirt
    // (the head turned in gilt wood, the skirt loose bullion cords)
    const v2 = (pts) => pts.map(([px, py]) => new THREE.Vector2(px, py));
    const tassel = new THREE.LatheGeometry(v2([[0.001, 0.02], [0.012, 0.016], [0.022, 0.0], [0.026, -0.022], [0.018, -0.044],
      [0.013, -0.052], [0.02, -0.058], [0.02, -0.066], [0.015, -0.074], [0.001, -0.076]]), 14);
    const skirt = new THREE.LatheGeometry(v2([[0.015, -0.064], [0.022, -0.09], [0.03, -0.15], [0.036, -0.2], [0.039, -0.245]]), 18);
    const su = skirt.attributes.uv;
    for (let i = 0; i < su.count; i++) su.setXY(i, su.getX(i) * 3, 1 - su.getY(i));
    for (const t of [tassel, skirt]) t.translate(0, -h / 2 - 0.02, fold(0.5, 1) + 0.03);
    return { cloth, fringe: mergeGeometries([fr, skirt.toNonIndexed()].map((g) => { g.deleteAttribute('normal'); g.computeVertexNormals(); return g.index ? g.toNonIndexed() : g; })), tassel };
  });
}
const smooth01 = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export function banner(ctx, x, y, z, ry, { w = 1.4, h = 4.2 } = {}) {
  const m = materials();
  const fx = Math.sin(ry), fz = Math.cos(ry);
  const g = bannerGeometries(w, h);
  const at = mtx(x + fx * 0.05, y, z + fz * 0.05, 0, ry, 0);
  ctx.b.add(g.cloth, m.banner, at);
  ctx.b.add(g.fringe, m.bullion, at);
  ctx.b.add(g.tassel, m.gold, at);
  // the rod, through the sleeve, with a turned finial at either end
  ctx.b.put(G.rod(), m.gold, x + fx * 0.075, y + h / 2 + 0.035, z + fz * 0.075, ry, 0, Math.PI / 2, 1.1, w + 0.22, 1.1);
  for (const sd of [-1, 1]) {
    const ox = Math.cos(ry) * sd * (w / 2 + 0.13), oz = -Math.sin(ry) * sd * (w / 2 + 0.13);
    ctx.b.put(G.ball(), m.gold, x + fx * 0.075 + ox, y + h / 2 + 0.035, z + fz * 0.075 + oz, 0, 0, 0, 0.038, 0.038, 0.038);
  }
}

// A classical pedestal: plinth block, torus and cove, a plain die, a cyma
// cap and an abacus, all on a square section. Built as a four-sided lathe
// whose normals follow the profile but stay crisp at the corners.
function plinthGeometry(h, a) {
  const key = `plinth-${h.toFixed(3)}-${a.toFixed(3)}`;
  return P(key, () => {
    const prof = [[0, 0], [a + 0.05, 0], [a + 0.05, 0.11]];
    const arc = (y0, y1, a0, a1, convex, n = 6) => {
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const e = convex ? Math.sin((t * Math.PI) / 2) : 1 - Math.cos((t * Math.PI) / 2);
        prof.push([a0 + (a1 - a0) * e, y0 + (y1 - y0) * t]);
      }
    };
    arc(0.11, 0.16, a + 0.05, a + 0.035, false, 3);
    arc(0.16, 0.2, a + 0.035, a + 0.005, true, 4); // torus
    prof.push([a - 0.01, 0.205]);
    arc(0.205, 0.25, a - 0.01, a - 0.035, true, 4); // cove
    prof.push([a - 0.035, h - 0.2]);
    arc(h - 0.2, h - 0.15, a - 0.035, a - 0.005, false, 4);
    arc(h - 0.15, h - 0.08, a - 0.005, a + 0.04, true, 5); // cyma
    prof.push([a + 0.055, h - 0.075], [a + 0.055, h], [0, h]);
    const pts = prof.map(([r, y]) => new THREE.Vector2(r * Math.SQRT2, y));
    const lg = new THREE.LatheGeometry(pts, 4, Math.PI / 4);
    const idx = lg.index.array, np = prof.length;
    const g = lg.toNonIndexed();
    // Normals: each face of the square takes its own horizontal direction;
    // along the profile, normals are shared across gentle bends (so the
    // mouldings read round) but split at sharp corners (so edges stay crisp).
    const seg = [];
    for (let k = 0; k < np - 1; k++) {
      const dr = prof[k + 1][0] - prof[k][0], dy = prof[k + 1][1] - prof[k][1];
      const l = Math.hypot(dr, dy) || 1;
      seg.push([dy / l, -dr / l]);
    }
    const vertexNormal = (j, k) => {
      const other = j === k ? k - 1 : k + 1;
      if (other < 0 || other >= seg.length) return seg[k];
      const a = seg[k], b = seg[other];
      if (a[0] * b[0] + a[1] * b[1] < 0.75) return a;
      const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y) || 1;
      return [x / l, y / l];
    };
    const nrm = new Float32Array(idx.length * 3);
    for (let t = 0; t < idx.length; t += 3) {
      const tri = [idx[t], idx[t + 1], idx[t + 2]];
      const js = tri.map((v) => v % np), is = tri.map((v) => Math.floor(v / np));
      const k = Math.min(...js);
      let sI = Math.min(...is);
      if (Math.max(...is) - sI > 1) sI = Math.max(...is); // wrapped seam
      const phi = Math.PI / 4 + ((sI % 4) + 0.5) * (Math.PI / 2);
      const hx = Math.sin(phi), hz = Math.cos(phi);
      for (let q = 0; q < 3; q++) {
        const [nr, ny] = vertexNormal(js[q], Math.min(k, seg.length - 1));
        const o = (t + q) * 3;
        nrm[o] = hx * nr; nrm[o + 1] = ny; nrm[o + 2] = hz * nr;
      }
    }
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    return g;
  });
}

// A moulded black-marble pedestal with gilt fillets; returns its top height.
export function plinth(ctx, x, z, { h = 1.1, a = 0.25, ry = 0, mat } = {}) {
  const m = materials();
  // honed: a polished top seen edge-on at eye level mirrors every candle down
  // the room into one white-hot bar across the plinth
  ctx.b.add(plinthGeometry(h, a), mat || m.marbleHoned, mtx(x, 0, z, 0, ry, 0));
  for (const y of [0.255, h - 0.205]) {
    ctx.b.add(worldBox((a - 0.03) * 2, 0.014, (a - 0.03) * 2, 1), m.oldGold, mtx(x, y, z, 0, ry, 0));
  }
  return h;
}

export function bust(ctx, x, z, { mat, ry = 0 } = {}) {
  const m = materials();
  const b = ctx.b;
  const marble = mat || m.marbleWhite;
  plinth(ctx, x, z, { h: 1.14, a: 0.24 });
  if (place(ctx, 'marble_bust_01', x, 1.14, z, ry, { height: 0.62 })) {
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
  plinth(ctx, x, z, { h: 1.14, a: 0.27, ry });
  void m;
  owl(ctx, x, 1.14, z, ry, 1.25);
  addCollider(x - 0.32, z - 0.32, x + 0.32, z + 0.32, { tall: false });
}

// A ceremonial flight in black and white marble: nosed treads, a crimson
// runner held by brass rods, closed strings carrying a balustrade of turned
// balusters under a mahogany rail, and newel posts with gilt finials.
// Built in the flight's own frame (x across, z up the run), then placed.
const BALUSTER = () => P('baluster', () => {
  const prof = [[0, 0], [0.05, 0], [0.05, 0.05], [0.038, 0.06], [0.034, 0.09], [0.05, 0.2], [0.056, 0.3], [0.045, 0.4], [0.026, 0.5],
    [0.022, 0.58], [0.034, 0.61], [0.034, 0.64], [0.024, 0.66], [0.026, 0.72], [0.05, 0.74], [0.05, 0.78], [0, 0.78]];
  return new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 14);
});
const FINIAL = () => P('finial', () => {
  const prof = [[0, 0], [0.09, 0], [0.09, 0.03], [0.05, 0.05], [0.04, 0.09], [0.08, 0.16], [0.085, 0.2], [0.06, 0.26], [0.02, 0.3], [0.035, 0.33], [0.012, 0.4], [0, 0.42]];
  return new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 18);
});

export function stairsDecor(ctx, x, z, ry, { steps = 14, w = 2.2, rise = 0.3, run = 0.42, rope = false } = {}) {
  const m = materials();
  const c = Math.cos(ry), s = Math.sin(ry);
  const place = mtx(x, 0, z, 0, ry, 0);
  const at = (geo, mat, lx, ly, lz, rx = 0, rry = 0, rz = 0) => {
    const g = geo.clone();
    g.applyMatrix4(mtx(lx, ly, lz, rx, rry, rz));
    ctx.b.add(g, mat, place);
  };
  const len = steps * run;
  const runner = w * 0.62;
  for (let i = 0; i < steps; i++) {
    const z0 = i * run, top = rise * (i + 1);
    // the step's black body, a white tread with a rounded nosing
    at(worldBox(w, rise, run, 1), m.marbleBlack, 0, top - rise / 2, z0 + run / 2);
    at(worldBox(w + 0.02, 0.045, run + 0.04, 1), m.marbleWhite, 0, top - 0.0225, z0 + run / 2 - 0.02);
    at(new THREE.CylinderGeometry(0.0225, 0.0225, w + 0.02, 10), m.marbleWhite, 0, top - 0.0225, z0 - 0.04, 0, 0, Math.PI / 2);
    // crimson runner over tread and riser, held by a brass rod
    at(new THREE.PlaneGeometry(runner, run - 0.02), m.velvet, 0, top + 0.004, z0 + run / 2 + 0.01, -Math.PI / 2);
    at(new THREE.PlaneGeometry(runner, rise - 0.03), m.velvet, 0, top - rise / 2 - 0.015, z0 - 0.006, 0, Math.PI);
    at(new THREE.CylinderGeometry(0.009, 0.009, runner + 0.12, 8), m.brass, 0, top - rise + 0.012, z0 - 0.016, 0, 0, Math.PI / 2);
    for (const e of [-1, 1]) at(new THREE.SphereGeometry(0.016, 8, 6), m.brass, e * (runner / 2 + 0.06), top - rise + 0.012, z0 - 0.016);
  }
  // closed strings, a balustrade, a rail
  const slope = rise / run;
  const ang = Math.atan(slope);
  const stringTop = (lz) => rise + 0.14 + lz * slope;
  for (const sx of [-1, 1]) {
    const ex = sx * (w / 2 + 0.06);
    const shape = new THREE.Shape();
    shape.moveTo(-0.12, 0);
    shape.lineTo(len, 0);
    shape.lineTo(len, stringTop(len));
    shape.lineTo(-0.12, stringTop(-0.12));
    shape.closePath();
    const str = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 });
    str.translate(0, 0, -0.06);
    str.rotateY(-Math.PI / 2);
    at(str, m.darkWood, ex, 0, 0);
    // a gilt fillet along the top of the string
    const fl = Math.hypot(len + 0.12, (len + 0.12) * slope);
    at(new THREE.BoxGeometry(0.15, 0.022, fl), m.oldGold, ex, stringTop((len - 0.12) / 2) + 0.005, (len - 0.12) / 2, -ang);
    // balusters, two to a step
    for (let k = 0; k < steps * 2; k++) {
      const lz = (k + 0.5) * (run / 2);
      at(BALUSTER(), m.marbleWhite, ex, stringTop(lz), lz);
    }
    // the rail: a moulded mahogany bar riding the balusters
    const railY = (lz) => stringTop(lz) + 0.78;
    const rl = Math.hypot(len + 0.3, (len + 0.3) * slope);
    at(new THREE.BoxGeometry(0.11, 0.05, rl), m.darkWood, ex, railY((len - 0.3) / 2) + 0.025, (len - 0.3) / 2, -ang);
    at(new THREE.CylinderGeometry(0.045, 0.045, rl, 14), m.darkWood, ex, railY((len - 0.3) / 2) + 0.06, (len - 0.3) / 2, Math.PI / 2 - ang);
    // newel post at the foot, with a gilt finial
    const ny = 1.12;
    at(worldBox(0.26, ny, 0.26, 1), m.marbleWhite, ex, ny / 2, -0.22);
    at(worldBox(0.32, 0.07, 0.32, 1), m.marbleWhite, ex, 0.035, -0.22);
    at(worldBox(0.32, 0.06, 0.32, 1), m.marbleWhite, ex, ny + 0.03, -0.22);
    at(worldBox(0.28, 0.02, 0.28, 1), m.oldGold, ex, ny - 0.08, -0.22);
    at(FINIAL(), m.gold, ex, ny + 0.06, -0.22);
    // the spandrel under the flight, panelled as the walls are: a dado of
    // gilt-framed panels, and raking panels above that follow the stair
    // (on the string's outer face: a raised gilt ogee mitred round each
    // panel, and inside it a fielded panel standing proud on its bevels)
    const fx = sx * (w / 2 + 0.06 + 0.072);
    const PF = PROFILES.frame.map(([a, c]) => [a * 0.75, c * 0.8]), FW = 0.072 * 0.75;
    const frame = (pts) => {
      const P3 = pts.map(([z0, y0]) => V(fx, y0, z0));
      const n = V(sx, 0, 0);
      const mid = P3.reduce((acc, q) => acc.add(q), V(0, 0, 0)).multiplyScalar(1 / P3.length);
      at(sweep(PF, P3, { up: n, closed: true, side: sideToward(P3, n, mid) }), m.oldGold, 0, 0, 0);
      // the field: the panel's outline inset past the frame
      const k = pts.length, inset = [];
      const line = (i) => {
        const [z0, y0] = pts[i], [z1, y1] = pts[(i + 1) % k];
        const L = Math.hypot(z1 - z0, y1 - y0), tz = (z1 - z0) / L, ty = (y1 - y0) / L;
        let nz = -ty, ny = tz;
        const cz = pts.reduce((a2, q) => a2 + q[0], 0) / k, cy = pts.reduce((a2, q) => a2 + q[1], 0) / k;
        if ((cz - z0) * nz + (cy - y0) * ny < 0) { nz = -nz; ny = -ny; }
        const d = FW + 0.018;
        return [z0 + nz * d, y0 + ny * d, tz, ty];
      };
      for (let i = 0; i < k; i++) {
        const [az, ay, atz, aty] = line((i + k - 1) % k), [bz, by, btz, bty] = line(i);
        const den = atz * bty - aty * btz;
        const t = ((bz - az) * bty - (by - ay) * btz) / den;
        inset.push([az + atz * t, ay + aty * t]);
      }
      const shape = new THREE.Shape(inset.map(([z0, y0]) => new THREE.Vector2(-sx * z0, y0)));
      const field = new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.022, bevelSegments: 1 });
      field.rotateY(sx * Math.PI / 2);
      at(field, m.blackWood || m.darkWood, fx - sx * 0.004, 0, 0);
    };
    const top = (lz) => stringTop(lz) - 0.24;
    const reach = (y) => (y + 0.24 - rise - 0.14) / slope; // where top() rises to y
    const gap = 0.12;
    // under the first steps, one panel raked to the stair
    const zs = Math.max(-0.05, reach(0.45)), zd = Math.max(0, reach(1.0));
    if (zd - gap - zs > 0.15) frame([[zs, 0.2], [zd - gap, 0.2], [zd - gap, top(zd - gap)], [zs, top(zs)]]);
    const dado = 3, dl = (len - 0.05 - zd - gap * (dado - 1)) / dado;
    for (let k = 0; k < dado; k++) {
      const z0 = zd + k * (dl + gap);
      frame([[z0, 0.2], [z0 + dl, 0.2], [z0 + dl, 0.95], [z0, 0.95]]);
    }
    // a moulded rail capping the dado, from where it clears the stair
    const zr = (1.12 - rise - 0.14) / slope;
    {
      const path = [V(fx, 1.06, zr), V(fx, 1.06, len + 0.06)];
      at(sweep(PROFILES.rail.map(([a2, c2]) => [a2 * 0.8, c2 * 0.6]), path, { side: sideToward(path, V(0, 1, 0), V(fx + sx, 1.06, zr)) }), m.oldGold, 0, 0, 0);
    }
    const z0r = reach(1.5), span = len - 0.12 - z0r;
    const n = Math.max(1, Math.round(span / 1.1)), pl = (span - gap * (n - 1)) / n;
    for (let k = 0; k < n; k++) {
      const z0 = z0r + k * (pl + gap), z1 = z0 + pl;
      frame([[z0, 1.2], [z1, 1.2], [z1, top(z1)], [z0, top(z0)]]);
    }
  }
  // a velvet rope slung between the newels: the upper floor is closed
  if (rope) {
    const nx = w / 2 + 0.06;
    const curve = new THREE.CatmullRomCurve3([V(-nx, 0.92, -0.22), V(-nx * 0.5, 0.74, -0.22), V(0, 0.68, -0.22), V(nx * 0.5, 0.74, -0.22), V(nx, 0.92, -0.22)]);
    at(new THREE.TubeGeometry(curve, 32, 0.022, 8, false), m.velvet, 0, 0, 0);
    for (const e of [-1, 1]) at(new THREE.TorusGeometry(0.03, 0.008, 6, 12), m.brass, e * (nx - 0.13), 0.9, -0.22, 0, Math.PI / 2);
  }
  const ex = x + (len / 2) * s, ez = z + (len / 2) * c;
  const hw = Math.abs(c) * (w / 2 + 0.14) + Math.abs(s) * len / 2;
  const hd = Math.abs(s) * (w / 2 + 0.14) + Math.abs(c) * len / 2;
  addCollider(ex - hw - 0.25 * Math.abs(s), ez - hd - 0.25 * Math.abs(c), ex + hw + 0.25 * Math.abs(s), ez + hd + 0.25 * Math.abs(c));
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

// A rectangular pedestal in black marble: a moulded base, a cornice under
// the top, a gilt bead and gilt-framed panels on every face. Spans w along
// x, d along z, h tall.
function statueBaseGeometry(w, d, h) {
  return P(`statueBase-${w}-${d}-${h}`, () => {
    const stone = [], gilt = [];
    const UP = V(0, 1, 0);
    const core = new THREE.BoxGeometry(w, h, d);
    core.translate(0, h / 2, 0);
    stone.push(core);
    const rect = (y) => [V(-w / 2, y, -d / 2), V(w / 2, y, -d / 2), V(w / 2, y, d / 2), V(-w / 2, y, d / 2)];
    const round = (prof, y, list) => {
      const path = rect(y);
      list.push(sweep(prof, path, { up: UP, closed: true, side: sideToward(path, UP, V(0, y, -40)) }));
    };
    const torus = [];
    for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI; torus.push([0.05 + Math.cos(a) * 0.028, 0.06 + Math.sin(a) * 0.028]); }
    round([[0, 0], [0.07, 0], [0.07, 0.032], ...torus.slice(1), [0.035, 0.1], [0.02, 0.115], [0.012, 0.14], [0, 0.145]], 0, stone);
    round(PROFILES.cornice.map(([a, c]) => [a * 0.15, c * 0.15]), h, stone);
    const bead = [[0, -0.01], [0.007, -0.008], [0.01, 0], [0.007, 0.008], [0, 0.01]];
    round(bead, h - 0.115, gilt);
    round(bead, 0.165, gilt);
    const py0 = 0.21, py1 = h - 0.16;
    const panel = (pw, place) => {
      const loop = [V(-pw / 2, py0, 0), V(pw / 2, py0, 0), V(pw / 2, py1, 0), V(-pw / 2, py1, 0)];
      const g = sweep(PROFILES.bolection.map(([a, b]) => [a * 0.3, b * 0.3]), loop, { up: V(0, 0, 1), closed: true, side: sideToward(loop, V(0, 0, 1), V(0, -5, 0)) });
      place(g);
      gilt.push(g);
    };
    panel(w - 0.26, (g) => g.translate(0, 0, d / 2));
    panel(w - 0.26, (g) => g.rotateY(Math.PI).translate(0, 0, -d / 2));
    panel(d - 0.26, (g) => g.rotateY(Math.PI / 2).translate(w / 2, 0, 0));
    panel(d - 0.26, (g) => g.rotateY(-Math.PI / 2).translate(-w / 2, 0, 0));
    return { stone: stripAttrs(stone), gilt: stripAttrs(gilt) };
  });
}

export function suitOfArmor(ctx, x, z, ry) {
  const m = materials();
  const b = ctx.b;
  if (cloneModel('gothic_statue')) {
    // An enthroned, gilded king on a black plinth (see EXAMINE.armour).
    const sb = statueBaseGeometry(1.24, 1.14, 0.52);
    // honed, not polished: seen edge-on across its top, the polished marble
    // flared into a white-hot bar under the statue's feet
    b.add(sb.stone, m.marbleHoned, mtx(x, 0, z, 0, ry, 0));
    b.add(sb.gilt, m.oldGold, mtx(x, 0, z, 0, ry, 0));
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

// A tomb on a stepped plinth: a carved limestone chest under a moulded lid
// with a recumbent effigy — or, for a bier, a black-marble chest panelled in
// gilt bronze under a velvet pall with a gold fringe.
// The chest of a tomb, wid across x and len along z: a moulded base and a
// cornice run round it, pilasters stand at the corners, and the faces carry
// gilt bolection-moulded panels (two on each long side, one at each end).
function tombChestGeometry(wid, len) {
  return P(`tombChest-${wid}-${len}`, () => {
    const stone = [], gilt = [];
    const UP = V(0, 1, 0);
    const y0 = 0.185, y1 = 0.775;
    const core = new THREE.BoxGeometry(wid, y1 - y0, len);
    core.translate(0, (y0 + y1) / 2, 0);
    stone.push(core);
    const rect = (y, o = 0) => [V(-wid / 2 - o, y, -len / 2 - o), V(wid / 2 + o, y, -len / 2 - o), V(wid / 2 + o, y, len / 2 + o), V(-wid / 2 - o, y, len / 2 + o)];
    const round = (prof, y, list) => {
      const path = rect(y);
      list.push(sweep(prof, path, { up: UP, closed: true, side: sideToward(path, UP, V(0, y, -40)) }));
    };
    const torus = [];
    for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI; torus.push([0.036 + Math.cos(a) * 0.021, 0.027 + Math.sin(a) * 0.021]); }
    round([[0, 0], [0.036, 0], ...torus.slice(1), [0.03, 0.048], [0.018, 0.06], [0.013, 0.078], [0.007, 0.09], [0, 0.093]], y0, stone);
    round(PROFILES.cornice.map(([a, c]) => [a * 0.14, c * 0.14]), y1, stone);
    const bead = [[0, -0.009], [0.006, -0.007], [0.009, 0], [0.006, 0.007], [0, 0.009]];
    round(bead, y1 - 0.11, gilt);
    round(bead, y0 + 0.11, gilt);
    // pilasters at the corners
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const pl = new RoundedBoxGeometry(0.075, y1 - y0 - 0.22, 0.075, 2, 0.01);
      pl.translate(sx * (wid / 2 - 0.01), (y0 + y1) / 2 - 0.02, sz * (len / 2 - 0.01));
      stone.push(pl);
    }
    // gilt bolection panels
    const py0 = y0 + 0.15, py1 = y1 - 0.2;
    const panel = (pw, c, place) => {
      const loop = [V(c - pw / 2, py0, 0), V(c + pw / 2, py0, 0), V(c + pw / 2, py1, 0), V(c - pw / 2, py1, 0)];
      const g = sweep(PROFILES.bolection.map(([a, b]) => [a * 0.32, b * 0.32]), loop, { up: V(0, 0, 1), closed: true, side: sideToward(loop, V(0, 0, 1), V(c, -5, 0)) });
      place(g);
      gilt.push(g);
    };
    for (const c of [-len * 0.22, len * 0.22]) {
      panel(len * 0.34, c, (g) => g.rotateY(Math.PI / 2).translate(wid / 2, 0, 0));
      panel(len * 0.34, c, (g) => g.rotateY(-Math.PI / 2).translate(-wid / 2, 0, 0));
    }
    panel(wid * 0.58, 0, (g) => g.translate(0, 0, len / 2));
    panel(wid * 0.58, 0, (g) => g.rotateY(Math.PI).translate(0, 0, -len / 2));
    return { stone: stripAttrs(stone), gilt: stripAttrs(gilt) };
  });
}

// A pleurant, one of the little hooded mourners who walk in procession round
// the old ducal tombs: a robe falling in deep vertical folds, the hood drawn
// forward over the face, the hands lost in the sleeves. One unit tall,
// standing on y = 0 and facing +z. Variants bow, turn, or carry a book.
function pleurantGeometry(variant) {
  return P('pleurant-' + variant, () => {
    const rnd = mulberry32(17 + variant * 31);
    const bow = 0.06 + rnd() * 0.16; // how far the head is bowed
    const turn = (rnd() - 0.5) * 0.5;
    const ph = rnd() * 6.28, ph2 = rnd() * 6.28;
    // radius of the figure (x) at height y; depth is a little less
    const prof = [[0, 0.17], [0.03, 0.172], [0.12, 0.152], [0.3, 0.13], [0.5, 0.118], [0.62, 0.122], [0.72, 0.13], [0.78, 0.126],
      [0.83, 0.1], [0.87, 0.094], [0.93, 0.088], [0.97, 0.066], [0.995, 0.03], [1, 0]];
    const radAt = (y) => {
      for (let i = 1; i < prof.length; i++) if (y <= prof[i][0]) {
        const [y0, r0] = prof[i - 1], [y1, r1] = prof[i];
        const t = (y - y0) / (y1 - y0);
        return r0 + (r1 - r0) * (t * t * (3 - 2 * t));
      }
      return 0;
    };
    const K = 26, S = 32;
    const pos = [], idx = [];
    for (let k = 0; k <= K; k++) {
      const y = k / K;
      const base = radAt(y);
      // folds: deep below the arms, fading up into the hood
      const fw = y < 0.78 ? Math.min(1, (0.8 - y) / 0.25) * (0.6 + 0.4 * (1 - y)) : 0;
      // the hood, and the head within it, lean forward as the figure bows
      const lean = y > 0.7 ? (y - 0.7) / 0.3 : 0;
      const fz = lean * lean * bow * 0.9 + (y > 0.8 ? 0.02 : 0);
      for (let i = 0; i <= S; i++) {
        const a = (i / S) * Math.PI * 2;
        const s = Math.sin(a), c = Math.cos(a);
        let r = base * (1 + fw * (0.085 * Math.cos(7 * a + ph + y * 0.6) + 0.04 * Math.cos(12 * a + ph2)));
        // the hem breaks on the ground a little in front
        if (y < 0.05) r *= 1 + 0.08 * Math.max(0, c);
        // sleeves gathered over the belly
        if (y > 0.5 && y < 0.68) r *= 1 + 0.16 * Math.max(0, c) ** 3 * Math.sin(((y - 0.5) / 0.18) * Math.PI);
        // the hood's point folds down the back
        if (y > 0.9) r *= 1 + 0.25 * Math.max(0, -c) * (y - 0.9) * 8;
        const ax = a + turn * lean;
        pos.push(r * Math.sin(ax), y, r * 0.86 * Math.cos(ax) + fz);
      }
    }
    for (let k = 0; k < K; k++) for (let i = 0; i < S; i++) {
      const p = k * (S + 1) + i, q = p + S + 1;
      idx.push(p, q, p + 1, q + 1, p + 1, q);
    }
    const robe = new THREE.BufferGeometry();
    robe.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    robe.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    robe.setIndex(idx);
    robe.computeVertexNormals();
    const parts = [robe];
    // the shadow inside the hood
    const shade = new THREE.SphereGeometry(0.05, 12, 8);
    shade.scale(1, 1.25, 0.5);
    shade.translate(Math.sin(turn) * 0.04, 0.9 - bow * 0.12, 0.072 + bow * 0.75);
    if (variant % 3 === 2) {
      // a book held to the breast
      const bk = new THREE.BoxGeometry(0.13, 0.16, 0.035);
      bk.rotateX(-0.35);
      bk.translate(0, 0.62, 0.15);
      parts.push(bk);
    }
    const strip = (g) => {
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      return g;
    };
    return { robe: mergeGeometries(parts.map(strip)), shade: strip(shade) };
  });
}

// A pointed arch from (x0, y) to (x1, y), struck from two centres `k` spans
// apart, as a list of points in the xy plane.
function pointedArch(x0, x1, y, k = 0.72, steps = 10) {
  const span = x1 - x0, R = span * k;
  const ta = Math.acos((span / 2 - R) / R);
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const th = Math.PI - (Math.PI - ta) * (i / steps);
    pts.push(new THREE.Vector3(x0 + R + R * Math.cos(th), y + R * Math.sin(th), 0));
  }
  for (let i = steps - 1; i >= 0; i--) {
    const p = pts[i];
    pts.push(new THREE.Vector3(x1 - (p.x - x0), p.y, 0));
  }
  return pts;
}

// The chest of a mediaeval tomb in carved limestone: a moulded plinth and
// cornice, buttresses at the corners, and round the sides an open arcade of
// pointed arches on slender colonnettes, a mourner standing in each bay. The
// ends carry a quatrefoil with a blank shield.
function carvedTombGeometry(wid, len) {
  return P(`carvedTomb-${wid}-${len}`, () => {
    const stone = [], deep = [], figs = [];
    const UP = V(0, 1, 0);
    const y0 = 0.185, y1 = 0.775;
    const core = new THREE.BoxGeometry(wid, y1 - y0, len);
    core.translate(0, (y0 + y1) / 2, 0);
    stone.push(core);
    const rect = (y, o = 0) => [V(-wid / 2 - o, y, -len / 2 - o), V(wid / 2 + o, y, -len / 2 - o), V(wid / 2 + o, y, len / 2 + o), V(-wid / 2 - o, y, len / 2 + o)];
    const round = (prof, y, o = 0) => {
      const path = rect(y, o);
      stone.push(sweep(prof, path, { up: UP, closed: true, side: sideToward(path, UP, V(0, y, -40)) }));
    };
    const torus = [];
    for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI; torus.push([0.05 + Math.cos(a) * 0.024, 0.03 + Math.sin(a) * 0.024]); }
    round([[0, 0], [0.05, 0], ...torus.slice(1), [0.05, 0.06], [0.05, 0.075], [0.03, 0.08], [0, 0.085]], y0);
    round(PROFILES.cornice.map(([a, c]) => [a * 0.16, c * 0.16]), y1 - 0.02);
    // corner buttresses, stepped
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const bt = new THREE.BoxGeometry(0.11, y1 - y0 - 0.1, 0.11);
      bt.translate(sx * (wid / 2 - 0.0), (y0 + y1) / 2 - 0.03, sz * (len / 2 - 0.0));
      stone.push(bt);
      const cap = new THREE.CylinderGeometry(0.0, 0.085, 0.07, 4, 1);
      cap.rotateY(Math.PI / 4);
      cap.translate(sx * (wid / 2), y1 - 0.085, sz * (len / 2));
      stone.push(cap);
    }
    // one face of the arcade, built in a local frame (x along the face, y
    // up, z out of it) then turned onto the chest
    const sill = y0 + 0.08, P0 = 0.075; // P0: how far the arcade stands proud
    const topY = y1 - 0.05; // underside of the frieze
    const face = (span, bays, place, withFigures, seed) => {
      const loc = { stone: [], deep: [] };
      const x0 = -span / 2, bw = span / bays;
      const K = 0.62, half = (bw - 0.032) / 2, R = (bw - 0.032) * K;
      const rise = Math.sqrt(R * R - (R - half) ** 2);
      const spring = withFigures ? topY - rise - 0.012 : y1 - 0.2;
      // the sill they stand on, and the frieze over the arches
      const sl = new THREE.BoxGeometry(span, 0.03, P0 + 0.01); sl.translate(0, sill + 0.015, P0 / 2); loc.stone.push(sl);
      const top = new THREE.BoxGeometry(span, y1 - 0.02 - topY, 0.03); top.translate(0, (y1 - 0.02 + topY) / 2, P0 - 0.015); loc.stone.push(top);
      for (let i = 0; i <= bays && withFigures; i++) {
        const cx = x0 + i * bw;
        const col = new THREE.CylinderGeometry(0.013, 0.013, spring - sill - 0.06, 8); col.translate(cx, (sill + spring) / 2, P0 - 0.02); loc.stone.push(col);
        const cb = new THREE.BoxGeometry(0.036, 0.022, 0.036); cb.translate(cx, spring - 0.02, P0 - 0.02); loc.stone.push(cb);
        const bb = new THREE.BoxGeometry(0.032, 0.026, 0.032); bb.translate(cx, sill + 0.043, P0 - 0.02); loc.stone.push(bb);
      }
      for (let i = 0; i < bays && withFigures; i++) {
        const a = x0 + i * bw + 0.016, c = x0 + (i + 1) * bw - 0.016;
        const arch = pointedArch(a, c, spring - 0.01, K, 8);
        for (const p of arch) p.z = P0 - 0.02;
        const up = V(0, 0, 1);
        loc.stone.push(sweep([[0, -0.018], [0.012, -0.016], [0.02, -0.006], [0.022, 0.006], [0.014, 0.016], [0, 0.02]], arch, { up, side: sideToward(arch, up, V((a + c) / 2, spring - 0.3, P0)) }));
        // the spandrel between this arch and the frieze, solid
        const sh = new THREE.Shape();
        const apexY = arch[Math.floor(arch.length / 2)].y;
        sh.moveTo(a - 0.016, spring - 0.01);
        for (const p of arch) sh.lineTo(p.x, p.y);
        sh.lineTo(c + 0.016, spring - 0.01); sh.lineTo(c + 0.016, Math.max(topY, apexY + 0.02)); sh.lineTo(a - 0.016, Math.max(topY, apexY + 0.02)); sh.closePath();
        const sp = new THREE.ShapeGeometry(sh); sp.translate(0, 0, P0 - 0.03); loc.stone.push(sp);
        // the shadowed back of the niche
        const nb = new THREE.Shape();
        nb.moveTo(a, sill + 0.03);
        nb.lineTo(c, sill + 0.03);
        for (let j = arch.length - 1; j >= 0; j--) nb.lineTo(arch[j].x, arch[j].y);
        nb.closePath();
        const back = new THREE.ShapeGeometry(nb); back.translate(0, 0, 0.003); loc.deep.push(back);
        {
          const v = (seed + i * 5) % 6;
          const fh = spring - sill - 0.045;
          const mt = new THREE.Matrix4().makeTranslation((a + c) / 2, sill + 0.03, P0 * 0.42).multiply(new THREE.Matrix4().makeRotationY((((seed * 7 + i * 3) % 5) - 2) * 0.12)).multiply(new THREE.Matrix4().makeScale(fh * 1.2, fh, fh * 1.15));
          // carry the placement onto the chest the same way the stone goes
          const probe = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], 3));
          probe.applyMatrix4(mt);
          place(probe);
          const q = probe.attributes.position;
          const o = V(q.getX(0), q.getY(0), q.getZ(0));
          const ax = V(q.getX(1), q.getY(1), q.getZ(1)).sub(o), ay = V(q.getX(2), q.getY(2), q.getZ(2)).sub(o), az = V(q.getX(3), q.getY(3), q.getZ(3)).sub(o);
          figs.push({ v, m: new THREE.Matrix4().makeBasis(ax, ay, az).setPosition(o) });
        }
      }
      if (!withFigures) {
        // a quatrefoil roundel carrying a plain shield
        const cy = (sill + spring) / 2 + 0.02, rr = Math.min(span * 0.28, (spring - sill) * 0.42);
        const loop = [];
        for (let i = 0; i <= 64; i++) {
          const t = (i / 64) * Math.PI * 2;
          const rad = rr * (0.78 + 0.22 * Math.abs(Math.cos(2 * t)));
          loop.push(V(Math.cos(t) * rad, cy + Math.sin(t) * rad, P0 - 0.02));
        }
        const up = V(0, 0, 1);
        loc.stone.push(sweep([[0, -0.016], [0.012, -0.012], [0.018, 0], [0.012, 0.014], [0, 0.018]], loop, { up, closed: true, side: sideToward(loop, up, V(0, cy, P0)) }));
        const shp = new THREE.Shape();
        const sw = rr * 0.55, sh0 = rr * 0.7;
        shp.moveTo(-sw, sh0 * 0.6); shp.lineTo(sw, sh0 * 0.6); shp.lineTo(sw, -sh0 * 0.05);
        shp.quadraticCurveTo(sw * 0.9, -sh0 * 0.7, 0, -sh0); shp.quadraticCurveTo(-sw * 0.9, -sh0 * 0.7, -sw, -sh0 * 0.05); shp.closePath();
        const shield = new THREE.ExtrudeGeometry(shp, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 2 });
        shield.translate(0, cy - 0.01, P0 - 0.045);
        loc.stone.push(shield);
        const disc = new THREE.CircleGeometry(rr * 1.02, 32); disc.translate(0, cy, 0.003); loc.deep.push(disc);
      }
      for (const key of ['stone', 'deep']) for (const g of loc[key]) { place(g); ({ stone, deep })[key].push(g); }
    };
    const inner = (n) => n - 0.11;
    const bays = Math.max(3, Math.round(inner(len) / 0.26));
    face(inner(len), bays, (g) => g.rotateY(Math.PI / 2).translate(wid / 2, 0, 0), true, 1);
    face(inner(len), bays, (g) => g.rotateY(-Math.PI / 2).translate(-wid / 2, 0, 0), true, 4);
    face(inner(wid), 1, (g) => g.translate(0, 0, len / 2), false, 0);
    face(inner(wid), 1, (g) => g.rotateY(Math.PI).translate(0, 0, -len / 2), false, 0);
    const strip = (list) => mergeGeometries(list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((n.attributes.position.count) * 2), 2));
      if (!n.attributes.normal) n.computeVertexNormals();
      for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(name)) n.deleteAttribute(name);
      return n;
    }));
    return { stone: strip(stone), deep: strip(deep), figs };
  });
}

export function sarcophagus(ctx, x, z, ry, { pall = false, len = 2.2, wid = 1.0 } = {}) {
  const m = materials();
  const b = ctx.b;
  const at = (geo, mat, lx, ly, lz, rx = 0, rry = 0) => b.add(geo, mat, mtx(x, 0, z, 0, ry, 0).multiply(mtx(lx, ly, lz, rx, rry, 0)));
  const plinth = pall ? m.marbleBlack : m.limestone;
  const o = pall ? 0 : 0.12; // the carved chest's arcade stands further out
  at(P(`tombBase-${wid}-${len}-${o}`, () => new RoundedBoxGeometry(wid + 0.2 + o, 0.14, len + 0.2 + o, 3, 0.02)), plinth, 0, 0.07, 0);
  at(P(`tombBase2-${wid}-${len}-${o}`, () => new RoundedBoxGeometry(wid + 0.1 + o, 0.05, len + 0.1 + o, 3, 0.018)), plinth, 0, 0.16, 0);
  if (pall) {
    const chest = tombChestGeometry(wid, len);
    at(chest.stone, m.marbleBlack, 0, 0, 0);
    at(chest.gilt, m.oldGold, 0, 0, 0);
  } else {
    const t = carvedTombGeometry(wid, len);
    at(t.stone, m.limestone, 0, 0, 0);
    at(t.deep, m.limestoneDeep, 0, 0, 0);
    const base = mtx(x, 0, z, 0, ry, 0);
    ctx.pleurants = ctx.pleurants || [];
    for (const f of t.figs) ctx.pleurants.push({ v: f.v, m: base.clone().multiply(f.m) });
  }
  if (pall) {
    // velvet pall over the top, falling in folds down each side
    at(worldBox(wid + 0.17, 0.05, len + 0.12, 1), m.velvet, 0, 0.805, 0);
    const drop = P('pallSide-' + len, () => {
      const g = new THREE.PlaneGeometry(len + 0.1, 0.3, 64, 3);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i), v = (0.15 - p.getY(i)) / 0.3;
        p.setZ(i, 0.012 * Math.sin(u * 22) * v + 0.006);
      }
      g.computeVertexNormals();
      return g;
    });
    for (const sd of [-1, 1]) {
      at(drop, m.velvet, sd * (wid / 2 + 0.085), 0.68, 0, 0, sd * Math.PI / 2);
      for (let i = 0; i < 30; i++) {
        const lz = -len / 2 + (i + 0.5) * (len / 30);
        at(P('tassel', () => new THREE.CylinderGeometry(0.006, 0.011, 0.07, 6)), m.gold, sd * (wid / 2 + 0.095), 0.5, lz);
      }
    }
  } else {
    // the lid: a bevelled slab over a moulded plinth
    at(P(`lidA-${wid}-${len}`, () => new RoundedBoxGeometry(wid + 0.16, 0.07, len + 0.16, 3, 0.022)), m.limestone, 0, 0.81, 0);
    at(P(`lidB-${wid}-${len}`, () => new RoundedBoxGeometry(wid + 0.06, 0.06, len + 0.06, 3, 0.025)), m.limestone, 0, 0.865, 0);
    const eff = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(9, 3)), effigyMaterial());
    effigyGeometry().then((g) => { eff.geometry = g; });
    eff.matrixAutoUpdate = false;
    eff.matrix.copy(mtx(x, 0, z, 0, ry, 0).multiply(mtx(0, 0.89, 0)));
    eff.castShadow = eff.receiveShadow = true;
    (ctx.group || ctx).add(eff);
  }
  const c = Math.cos(ry), s = Math.sin(ry);
  const hw = Math.abs(c) * (wid / 2 + 0.1) + Math.abs(s) * (len / 2 + 0.1);
  const hd = Math.abs(s) * (wid / 2 + 0.1) + Math.abs(c) * (len / 2 + 0.1);
  addCollider(x - hw, z - hd, x + hw, z + hd, { tall: false });
}

// The mourners of every tomb in the room, drawn as one instanced mesh per
// carving (and one for the shadow in their hoods).
export function flushPleurants(ctx) {
  const list = ctx.pleurants || [];
  ctx.pleurants = [];
  const m = materials();
  const by = new Map();
  for (const f of list) { if (!by.has(f.v)) by.set(f.v, []); by.get(f.v).push(f.m); }
  for (const [v, mats] of by) {
    const g = pleurantGeometry(v);
    for (const [geo, mat, shadow] of [[g.robe, m.limestone, true], [g.shade, m.void, false]]) {
      const im = new THREE.InstancedMesh(geo, mat, mats.length);
      mats.forEach((mt, i) => im.setMatrixAt(i, mt));
      im.castShadow = shadow;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      (ctx.group || ctx).add(im);
    }
  }
}

// A library floor globe of the 1780s: three cabriole legs on brass toes, a
// turned column, four quadrant brackets carrying the horizon ring with its
// printed calendar, and the brass meridian holding the sphere on its axis,
// tilted to the latitude of Paris.
const GLOBE_R = 0.3, GLOBE_Y = 0.9;
// a swept tube whose radius follows `rad(t)` along the curve
function taperedTube(curve, rad, seg = 28, sides = 10) {
  const g = new THREE.TubeGeometry(curve, seg, 1, sides, false);
  const p = g.attributes.position;
  for (let i = 0; i <= seg; i++) {
    const c = curve.getPointAt(i / seg), r = rad(i / seg);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      p.setXYZ(k, c.x + (p.getX(k) - c.x) * r, c.y + (p.getY(k) - c.y) * r, c.z + (p.getZ(k) - c.z) * r);
    }
  }
  return g;
}
function globeGeometry() {
  return P('globe-stand', () => {
    const wood = [], brass = [];
    const lat = (pts, n = 32) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);
    // cabriole legs: knee out, ankle in, a scroll toe on a brass cap
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2 + Math.PI / 6;
      const ca = Math.cos(a), sa = Math.sin(a);
      const at = (r, y) => new THREE.Vector3(ca * r, y, sa * r);
      const curve = new THREE.CatmullRomCurve3([at(0.05, 0.46), at(0.13, 0.43), at(0.21, 0.33), at(0.235, 0.21), at(0.25, 0.1), at(0.31, 0.045), at(0.36, 0.04)]);
      wood.push(taperedTube(curve, (t) => 0.034 - 0.016 * t + 0.008 * Math.sin(t * Math.PI) - (t > 0.8 ? (t - 0.8) * 0.02 : 0)));
      const toe = lat([[0, 0], [0.026, 0], [0.03, 0.012], [0.022, 0.03], [0, 0.034]], 14);
      toe.translate(ca * 0.36, 0, sa * 0.36);
      brass.push(toe);
    }
    // the hub where the legs meet, and the vase-turned column above it
    wood.push(lat([[0, 0.36], [0.05, 0.36], [0.075, 0.38], [0.08, 0.42], [0.07, 0.47], [0.05, 0.49], [0.04, 0.51], [0.055, 0.55], [0.068, 0.6],
      [0.058, 0.64], [0.035, 0.67], [0.03, 0.69], [0.05, 0.705], [0.05, 0.72], [0, 0.72]]));
    brass.push(lat([[0, 0.345], [0.03, 0.345], [0.036, 0.36], [0.02, 0.37], [0, 0.37]], 16));
    // four quadrant brackets from the column head up to the horizon ring
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * Math.PI * 2 + Math.PI / 4;
      const ca = Math.cos(a), sa = Math.sin(a);
      const at = (r, y) => new THREE.Vector3(ca * r, y, sa * r);
      const curve = new THREE.CatmullRomCurve3([at(0.04, 0.69), at(0.12, 0.7), at(0.24, 0.74), at(0.33, 0.8), at(0.36, GLOBE_Y - 0.03)]);
      wood.push(taperedTube(curve, (t) => 0.016 + 0.006 * Math.sin(t * Math.PI), 20, 8));
    }
    // the horizon ring, its moulded rim in wood; the printed face is separate
    const hr = lat([[0.318, GLOBE_Y + 0.012], [0.318, GLOBE_Y - 0.014], [0.39, GLOBE_Y - 0.014], [0.405, GLOBE_Y - 0.01], [0.41, GLOBE_Y],
      [0.405, GLOBE_Y + 0.01], [0.4, GLOBE_Y + 0.013]], 72);
    wood.push(hr);
    // the brass meridian, a flat ring standing in the x-y plane
    const ring = new THREE.Shape();
    ring.absarc(0, 0, 0.33, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.314, 0, Math.PI * 2, true);
    ring.holes.push(hole);
    const mer = new THREE.ExtrudeGeometry(ring, { depth: 0.012, bevelEnabled: false, curveSegments: 72 });
    mer.translate(0, GLOBE_Y, -0.006);
    brass.push(mer);
    // the cradle under the meridian, and the axis pins and hour circle
    brass.push(lat([[0, 0.565], [0.03, 0.565], [0.024, 0.585], [0.012, 0.6], [0, 0.6]], 12));
    const tilt = (90 - 48.85) * Math.PI / 180;
    const ax = new THREE.Vector3(Math.sin(tilt), Math.cos(tilt), 0);
    for (const s of [-1, 1]) {
      const pin = new THREE.CylinderGeometry(0.007, 0.007, 0.05, 8);
      pin.applyMatrix4(new THREE.Matrix4().makeRotationZ(-tilt));
      pin.translate(ax.x * s * 0.322, GLOBE_Y + ax.y * s * 0.322, 0);
      brass.push(pin);
    }
    const hour = new THREE.CylinderGeometry(0.04, 0.04, 0.004, 32);
    hour.applyMatrix4(new THREE.Matrix4().makeRotationZ(-tilt));
    hour.translate(ax.x * 0.344, GLOBE_Y + ax.y * 0.344, 0);
    brass.push(hour);
    // the paper face of the horizon ring
    const face = new THREE.RingGeometry(0.318, 0.4, 96, 1);
    face.rotateX(-Math.PI / 2);
    face.translate(0, GLOBE_Y + 0.0132, 0);
    // the sphere, its pole raised to the latitude
    const sphere = new THREE.SphereGeometry(GLOBE_R, 72, 48);
    sphere.rotateY(2.2);
    sphere.rotateZ(-tilt);
    sphere.translate(0, GLOBE_Y, 0);
    return { wood: stripAttrs(wood), brass: stripAttrs(brass), face, sphere };
  });
}

export function globe(ctx, x, z, ry = 0) {
  const m = materials();
  const g = globeGeometry();
  const at = mtx(x, 0, z, 0, ry, 0);
  ctx.b.add(g.wood, m.darkWood, at);
  ctx.b.add(g.brass, m.brass, at);
  ctx.b.add(g.face, m.horizon, at);
  ctx.b.add(g.sphere, m.globe, at);
  addCollider(x - 0.42, z - 0.42, x + 0.42, z + 0.42, { tall: false });
}

// A writing desk's light: in the 1740s a candle in a brass stick (the oil
// lamp under a glass chimney is forty years off).
export function deskLamp(ctx, x, y, z) {
  const m = materials();
  const obj = place(ctx, 'brass_candleholders', x, y, z, 0, { height: 0.3 }, { node: 'brass_candleholder_01' });
  if (obj) {
    lightCandles(ctx, obj, 0.04);
    ctx.lights.addSource(ctx.room, V(x, y + 0.42, z), { color: 0xffb060, intensity: 2.2, range: 4.2, flicker: 0.08, halo: 0.5 });
    return;
  }
  ctx.b.put(G.cyl(), m.brass, x, y + 0.02, z, 0, 0, 0, 0.09, 0.04, 0.09);
  ctx.b.put(G.rod(), m.brass, x, y + 0.2, z, 0, 0, 0, 1, 0.36, 1);
  ctx.b.put(G.ball(), m.green, x, y + 0.42, z, 0, 0, 0, 0.2, 0.08, 0.1);
  ctx.lights.addSource(ctx.room, V(x, y + 0.3, z), { color: 0xffc070, intensity: 2.2, range: 4.5, flicker: 0.02 });
}

// ---------------------------------------------------------------- the vault

// A cast ingot: a bevelled block whose top face is smaller than its base.
export function ingotGeometry() {
  return P('ingot', () => {
    const g = new RoundedBoxGeometry(0.26, 0.05, 0.09, 2, 0.008);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = (p.getY(i) + 0.025) / 0.05; // 0 at the base, 1 on top
      p.setX(i, p.getX(i) * (1 - 0.12 * k));
      p.setZ(i, p.getZ(i) * (1 - 0.22 * k));
    }
    g.computeVertexNormals();
    return g;
  });
}

// Ingots stacked as a bank stacks them: each course crosswise on the one
// below, narrowing toward the top.
export function goldStack(ctx, x, y, z, courses = 3, seed = 1) {
  const m = materials();
  const g = ingotGeometry();
  let r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (let c = 0; c < courses; c++) {
    const along = c % 2 === 0; // long axis across the shelf on even courses
    const n = 4 - c;
    if (n <= 0) break;
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * 0.1;
      const j = (rnd() - 0.5) * 0.01;
      if (along) ctx.b.put(g, m.goldBar, x + o + j, y + 0.025 + c * 0.05, z + j, Math.PI / 2 + (rnd() - 0.5) * 0.04);
      else ctx.b.put(g, m.goldBar, x + j, y + 0.025 + c * 0.05, z + o + j, (rnd() - 0.5) * 0.04);
    }
  }
}

// A strongbox for deeds: a leather-covered body with a lid that overhangs
// it on a seam, brass bands strapped over lid and body, corner caps, a hasp
// with a padlock at the front and drop handles at the ends.
function deedBoxGeometry(w, h, d) {
  return P(`deed-${w}-${h}-${d}`, () => {
    const body = [], brass = [], iron = [];
    const lidH = h * 0.32;
    const core = new RoundedBoxGeometry(w, h - lidH, d, 2, 0.01);
    core.translate(0, (h - lidH) / 2, 0);
    body.push(core);
    const lid = new RoundedBoxGeometry(w + 0.012, lidH - 0.004, d + 0.012, 2, 0.014);
    lid.translate(0, h - lidH / 2 + 0.002, 0);
    body.push(lid);
    // two bands over the top, down the front and the back
    for (const bx of [-w * 0.3, w * 0.3]) {
      const top = new THREE.BoxGeometry(0.03, 0.004, d + 0.02);
      top.translate(bx, h + 0.005, 0);
      brass.push(top);
      for (const sz of [-1, 1]) {
        const side = new THREE.BoxGeometry(0.03, h - 0.012, 0.004);
        side.translate(bx, (h - 0.012) / 2 + 0.006, sz * (d / 2 + 0.008));
        brass.push(side);
      }
    }
    // corner caps on the lid
    for (const cx of [-1, 1]) for (const cz of [-1, 1]) {
      const cap = new THREE.BoxGeometry(0.04, lidH * 0.8, 0.04);
      cap.translate(cx * (w / 2 - 0.012), h - lidH * 0.42, cz * (d / 2 - 0.012));
      brass.push(cap);
    }
    // hasp and padlock
    const hasp = new THREE.BoxGeometry(0.035, lidH + 0.05, 0.005);
    hasp.translate(0, h - lidH / 2 - 0.02, d / 2 + 0.01);
    brass.push(hasp);
    const lockBody = new RoundedBoxGeometry(0.05, 0.045, 0.018, 2, 0.006);
    lockBody.translate(0, h - lidH - 0.05, d / 2 + 0.022);
    iron.push(lockBody);
    const shackle = new THREE.TorusGeometry(0.016, 0.004, 6, 12, Math.PI);
    shackle.translate(0, h - lidH - 0.028, d / 2 + 0.022);
    iron.push(shackle);
    // drop handles at the ends
    for (const sx of [-1, 1]) {
      const ring = new THREE.TorusGeometry(0.035, 0.005, 6, 16, Math.PI);
      ring.rotateZ(Math.PI).rotateY(Math.PI / 2).translate(sx * (w / 2 + 0.01), h * 0.55, 0);
      iron.push(ring);
      const plate = new THREE.BoxGeometry(0.004, 0.03, 0.09);
      plate.translate(sx * (w / 2 + 0.003), h * 0.55, 0);
      brass.push(plate);
    }
    return { body: stripAttrs(body), brass: stripAttrs(brass), iron: stripAttrs(iron) };
  });
}

export function deedBox(ctx, x, y, z, ry = 0, { w = 0.42, h = 0.24, d = 0.3, mat } = {}) {
  const m = materials();
  const g = deedBoxGeometry(w, h, d);
  const M = mtx(x, y, z, 0, ry, 0);
  ctx.b.add(g.body, mat || m.leather, M);
  ctx.b.add(g.brass, m.brass, M);
  ctx.b.add(g.iron, m.iron, M);
}

// Strongroom racking of riveted wrought iron: angle-iron standards on ball
// feet, oak shelves laid on iron bearers with brass label holders, crossed
// braces at the ends, a lattice at the back and a cresting of C-scrolls
// with gilt finials along the top.
function vaultRackGeometry(W, D, levels, H) {
  return P(`vaultRack-${W}-${D}-${H}-${levels.join(',')}`, () => {
    const iron = [], wood = [], brass = [], gilt = [], paper = [];
    const a = 0.055, t = 0.007;
    const rivet = () => new THREE.SphereGeometry(0.0065, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2);
    // rivet pointing along n at p
    const putRivet = (x, y, z, n) => {
      const r = rivet();
      if (n === 'z') r.rotateX(Math.PI / 2);
      else if (n === '-z') r.rotateX(-Math.PI / 2);
      else if (n === 'x') r.rotateZ(-Math.PI / 2);
      else if (n === '-x') r.rotateZ(Math.PI / 2);
      r.translate(x, y, z);
      iron.push(r);
    };
    const angleShape = () => {
      const s = new THREE.Shape();
      s.moveTo(0, 0); s.lineTo(a, 0); s.lineTo(a, t); s.lineTo(t, t); s.lineTo(t, a); s.lineTo(0, a); s.closePath();
      return s;
    };
    const teeShape = () => {
      const s = new THREE.Shape();
      s.moveTo(-a / 2, 0); s.lineTo(a / 2, 0); s.lineTo(a / 2, t); s.lineTo(t / 2, t); s.lineTo(t / 2, a * 0.8);
      s.lineTo(-t / 2, a * 0.8); s.lineTo(-t / 2, t); s.lineTo(-a / 2, t); s.closePath();
      return s;
    };
    const y0 = 0.045;
    const post = (shape, x, z, ry) => {
      const g = new THREE.ExtrudeGeometry(shape, { depth: H - y0, bevelEnabled: false });
      g.rotateX(-Math.PI / 2).rotateY(ry).translate(x, y0, z);
      iron.push(g);
    };
    const xs = [-W / 2, 0, W / 2];
    // standards: angles at the four corners, tees between the bays
    post(angleShape(), -W / 2, D / 2, 0);
    post(angleShape(), W / 2, D / 2, Math.PI / 2);
    post(angleShape(), W / 2, -D / 2, Math.PI);
    post(angleShape(), -W / 2, -D / 2, -Math.PI / 2);
    post(teeShape(), 0, D / 2, 0);
    post(teeShape(), 0, -D / 2, Math.PI);
    // ball feet and rivets up the face of every front standard
    for (const x of xs) for (const z of [-D / 2, D / 2]) {
      const fx = x === 0 ? 0 : x < 0 ? a / 2 : -a / 2;
      const f = new THREE.SphereGeometry(0.03, 10, 6);
      f.scale(1, 0.8, 1).translate(x + fx * 0.6, 0.024, z - Math.sign(z) * 0.02);
      iron.push(f);
    }
    for (const x of xs) {
      const fx = x === 0 ? 0 : x < 0 ? a / 2 : -a / 2;
      for (let y = 0.16; y < H - 0.05; y += 0.16) putRivet(x + fx, y, D / 2, 'z');
    }
    // shelves: bearers front and back, three oak boards on top
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (const ly of levels) {
      const top = ly + 0.025;
      const front = new THREE.BoxGeometry(W - 0.004, 0.05, t);
      front.translate(0, top - 0.025 - 0.02, D / 2 + t / 2);
      iron.push(front);
      const back = new THREE.BoxGeometry(W - 0.004, 0.05, t);
      back.translate(0, top - 0.045, -D / 2 - t / 2 + 0.012);
      iron.push(back);
      for (const z of [D / 2 - 0.03, -D / 2 + 0.03]) {
        const ledge = new THREE.BoxGeometry(W - 0.02, t, 0.05);
        ledge.translate(0, top - 0.03 - t / 2, z);
        iron.push(ledge);
      }
      // ends: a bearer across the depth
      for (const x of [-W / 2 + 0.02, W / 2 - 0.02]) {
        const e = new THREE.BoxGeometry(0.04, t, D - 0.02);
        e.translate(x, top - 0.03 - t / 2, 0);
        iron.push(e);
      }
      const boards = 3, bd = (D - 0.02) / boards;
      for (let k = 0; k < boards; k++) {
        const g = new RoundedBoxGeometry(W - 0.03, 0.03, bd - 0.008, 1, 0.004);
        g.translate((rnd() - 0.5) * 0.01, top - 0.015, -D / 2 + 0.01 + bd * (k + 0.5));
        wood.push(g);
      }
      // rivets along the front bearer, and a brass card frame per bay half
      for (let x = -W / 2 + 0.1; x < W / 2 - 0.05; x += 0.2) putRivet(x, top - 0.045, D / 2 + t, 'z');
      for (const cx of [-W * 0.375, -W * 0.125, W * 0.125, W * 0.375]) {
        const fr = new THREE.BoxGeometry(0.075, 0.034, 0.003);
        fr.translate(cx, top - 0.045, D / 2 + t + 0.0015);
        brass.push(fr);
        const card = new THREE.PlaneGeometry(0.062, 0.022);
        card.translate(cx, top - 0.045, D / 2 + t + 0.0032);
        paper.push(card);
      }
    }
    // crossed braces at the two ends, between each pair of shelves
    const lv = [0.12, ...levels];
    for (const x of [-W / 2, W / 2]) {
      const off = x < 0 ? -0.004 : 0.004;
      for (let i = 0; i + 1 < lv.length; i++) {
        const ya = lv[i] + 0.02, yb = lv[i + 1] - 0.06;
        const dz = D - 0.08, dy = yb - ya;
        const len = Math.hypot(dz, dy), ang = Math.atan2(dy, dz);
        for (const s of [-1, 1]) {
          const g = new THREE.BoxGeometry(0.005, 0.03, len);
          g.rotateX(-s * ang).translate(x + off, (ya + yb) / 2, 0);
          iron.push(g);
        }
        putRivet(x + off * 2, (ya + yb) / 2, 0, x < 0 ? '-x' : 'x');
      }
    }
    // a lattice of flat straps at the back
    const bx0 = -W / 2 + 0.05, bx1 = W / 2 - 0.05, by0 = 0.12, by1 = H - 0.04;
    const zb = -D / 2 + 0.004, step = 0.32;
    const strap = (p, q) => {
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.02) return;
      const g = new THREE.BoxGeometry(len, 0.022, 0.005);
      g.rotateZ(Math.atan2(q[1] - p[1], q[0] - p[0])).translate((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, zb);
      iron.push(g);
    };
    const clip = (c, sgn) => {
      // line y = sgn * x + c clipped to the back rectangle
      const pts = [];
      for (const x of [bx0, bx1]) { const y = sgn * x + c; if (y >= by0 && y <= by1) pts.push([x, y]); }
      for (const y of [by0, by1]) { const x = (y - c) * sgn; if (x > bx0 && x < bx1) pts.push([x, y]); }
      pts.sort((p, q) => p[0] - q[0]);
      return pts.length >= 2 ? [pts[0], pts[pts.length - 1]] : null;
    };
    const span = (bx1 - bx0) + (by1 - by0);
    for (const sgn of [1, -1]) {
      for (let c = -span; c <= span; c += step) {
        const seg = clip(c, sgn);
        if (seg) strap(seg[0], seg[1]);
      }
    }
    // the frame round the lattice
    strap([bx0, by1], [bx1, by1]);
    strap([bx0, by0], [bx1, by0]);
    // cresting: a top rail, pairs of C-scrolls meeting at a gilt boss in each bay
    const rail = new THREE.BoxGeometry(W, 0.04, t);
    rail.translate(0, H - 0.02, D / 2 + t / 2);
    iron.push(rail);
    for (let x = -W / 2 + 0.1; x < W / 2 - 0.05; x += 0.2) putRivet(x, H - 0.02, D / 2 + t, 'z');
    const scroll = (x0, x1) => {
      // starts on the rail at x0, rises and curls inward over x1
      const s = Math.sign(x1 - x0), R0 = 0.11, cx = x1, cy = H + R0;
      const pts = [new THREE.Vector3(x0, H + 0.008, D / 2 + 0.004)];
      for (let i = 0; i <= 40; i++) {
        const u = i / 40, ang = -Math.PI / 2 + s * u * Math.PI * 1.7, r = R0 * (1 - 0.75 * u);
        pts.push(new THREE.Vector3(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r + 0.008 * (1 - u), D / 2 + 0.004));
      }
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.008, 6, false);
      iron.push(g);
    };
    for (const [l, r] of [[-W / 2, 0], [0, W / 2]]) {
      const mid = (l + r) / 2, half = (r - l) / 2;
      scroll(l + 0.06, mid - half * 0.32);
      scroll(r - 0.06, mid + half * 0.32);
      const boss = new THREE.SphereGeometry(0.04, 16, 10);
      boss.scale(1, 1.25, 0.5).translate(mid, H + 0.07, D / 2 + 0.006);
      gilt.push(boss);
      const stem = new THREE.CylinderGeometry(0.008, 0.012, 0.07, 8);
      stem.translate(mid, H + 0.03, D / 2 + 0.006);
      iron.push(stem);
    }
    // finials over the front standards
    const finial = [[0, 0], [0.016, 0], [0.018, 0.01], [0.01, 0.022], [0.007, 0.03], [0.022, 0.05], [0.026, 0.065], [0.02, 0.085], [0.006, 0.1], [0.004, 0.115], [0.012, 0.125], [0.0, 0.17]];
    for (const x of xs) {
      const fx = x === 0 ? 0 : x < 0 ? a / 2 : -a / 2;
      const g = new THREE.LatheGeometry(finial.map(([r, y]) => new THREE.Vector2(r, y)), 12);
      g.translate(x + fx * 0.5, H, D / 2 - 0.01);
      gilt.push(g);
    }
    return { iron: stripAttrs(iron), wood: stripAttrs(wood), brass: stripAttrs(brass), gilt: stripAttrs(gilt), paper: stripAttrs(paper) };
  });
}

export function vaultRack(ctx, x, z, ry, { w = 3.2, d = 0.6, levels = [0.6, 1.4, 2.2], h = 2.45 } = {}) {
  const m = materials();
  const g = vaultRackGeometry(w, d, levels, h);
  const M = mtx(x, 0, z, 0, ry, 0);
  ctx.b.add(g.iron, m.iron, M);
  ctx.b.add(g.wood, m.darkWood, M);
  ctx.b.add(g.brass, m.brass, M);
  ctx.b.add(g.gilt, m.oldGold, M);
  ctx.b.add(g.paper, m.paper, M);
}

// A riveted iron strap from a to b, standing proud of a wall whose
// face points along n ('x', '-x', 'z' or '-z').
export function rivetedStrap(ctx, a, b, n, { w = 0.13, t = 0.02, pitch = 0.2 } = {}) {
  const m = materials();
  const d = b.clone().sub(a), len = d.length();
  const vertical = Math.abs(d.y) > Math.abs(d.x) + Math.abs(d.z);
  const nx = n === 'x' ? 1 : n === '-x' ? -1 : 0, nz = n === 'z' ? 1 : n === '-z' ? -1 : 0;
  const c = a.clone().add(b).multiplyScalar(0.5);
  const sx = vertical ? (nx ? t : w) : (nx ? t : len);
  const sy = vertical ? len : w;
  const sz = vertical ? (nz ? t : w) : (nz ? t : len);
  ctx.b.add(new RoundedBoxGeometry(sx, sy, sz, 1, 0.006), m.iron, mtx(c.x + nx * t / 2, c.y, c.z + nz * t / 2));
  const rv = P('rivetHead', () => new THREE.SphereGeometry(0.015, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1));
  const rx = nz ? (nz > 0 ? Math.PI / 2 : -Math.PI / 2) : 0, rz = nx ? (nx > 0 ? -Math.PI / 2 : Math.PI / 2) : 0;
  const count = Math.max(1, Math.floor(len / pitch));
  const across = vertical ? (nx ? V(0, 0, 1) : V(1, 0, 0)) : V(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const p = a.clone().lerp(b, (i + 0.5) / count);
    for (const o of [-1, 1]) {
      const q = p.clone().addScaledVector(across, w * 0.3 * o);
      ctx.b.add(rv, m.iron, mtx(q.x + nx * t, q.y, q.z + nz * t, rx, 0, rz));
    }
  }
}

// A moulded stone corbel tying a pier's capital back to the wall: square
// on top, deepening toward the wall in an ogee, with a fillet and a
// roll running round its face. Spans x 0..len (len at the wall), top at y 0.
export function corbelGeometry(len, h0, h1, w) {
  return P(`corbel-${len}-${h0}-${h1}-${w}`, () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(len, 0);
    s.lineTo(len, -h1);
    // ogee underside from the wall back to the pier
    const n = 16;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const x = len - u * (len - 0.08);
      const k = 0.5 - 0.5 * Math.cos(u * Math.PI);
      const y = -h1 + (h1 - h0) * (k + 0.12 * Math.sin(u * Math.PI * 2));
      s.lineTo(x, y);
    }
    s.lineTo(0, -h0);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: w - 0.04, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2, curveSegments: 4 });
    g.translate(0, 0, -(w - 0.04) / 2);
    // a roll moulding across the top of the face, and a fillet over it
    const parts = [g];
    const roll = new THREE.CylinderGeometry(0.035, 0.035, w + 0.03, 12);
    roll.rotateX(Math.PI / 2).translate(0.035, -0.06, 0);
    parts.push(roll);
    const fillet = new THREE.BoxGeometry(0.06, 0.04, w + 0.06);
    fillet.translate(0.01, 0.0, 0);
    parts.push(fillet);
    // the abacus slab it sits under
    const slab = new THREE.BoxGeometry(len + 0.1, 0.05, w + 0.1);
    slab.translate(len / 2 - 0.05, 0.025, 0);
    parts.push(slab);
    return stripAttrs(parts);
  });
}

// The strongroom door, in the leaf's own frame: hinge on the z = 0 edge,
// the leaf running to z = -2.2, its outer face toward -x. A riveted raised
// frame, a turned boss of stepped rings with brass bolt caps, a spoked
// wheel with knobbed ends, heavy strap hinges on barrels, locking bolts
// standing out of the free edge, a keyhole escutcheon and a maker's plate.
export function vaultDoorGeometry() {
  return P('vaultDoor', () => {
    const steel = [], brass = [], iron = [], dark = [];
    const T = 0.3, H = 2.7, W = 2.2, fx = -T / 2;
    const slab = new RoundedBoxGeometry(T, H, W, 3, 0.03);
    slab.translate(0, H / 2, -W / 2);
    steel.push(slab);
    const rivet = (y, z, r = 0.014, out = 0.04) => {
      const g = new THREE.SphereGeometry(r, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
      g.scale(1, 0.75, 1).rotateZ(Math.PI / 2).translate(fx - out, y, z);
      iron.push(g);
    };
    // raised frame round the face, riveted
    const b = 0.14, inset = 0.07;
    const y0 = inset, y1 = H - inset, z0 = -inset, z1 = -W + inset;
    const bar = (h, w, y, z) => { const g = new RoundedBoxGeometry(0.04, h, w, 1, 0.008); g.translate(fx - 0.02, y, z); steel.push(g); };
    bar(b, W - 2 * inset, y0 + b / 2, -W / 2);
    bar(b, W - 2 * inset, y1 - b / 2, -W / 2);
    bar(H - 2 * inset - 2 * b, b, H / 2, z0 - b / 2);
    bar(H - 2 * inset - 2 * b, b, H / 2, z1 + b / 2);
    for (let z = z0 - 0.07; z > z1 + 0.05; z -= 0.13) { rivet(y0 + b / 2, z); rivet(y1 - b / 2, z); }
    for (let y = y0 + b + 0.06; y < y1 - b - 0.03; y += 0.13) { rivet(y, z0 - b / 2); rivet(y, z1 + b / 2); }
    // the turned boss, its axis out of the face
    const cy = 1.35, cz = -W / 2;
    const prof = [[0.86, 0], [0.86, 0.03], [0.83, 0.05], [0.79, 0.05], [0.77, 0.08], [0.62, 0.08], [0.6, 0.1], [0.56, 0.1], [0.55, 0.12],
      [0.36, 0.12], [0.34, 0.15], [0.3, 0.15], [0.29, 0.13], [0.14, 0.13], [0.12, 0.17], [0, 0.17]];
    const boss = new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), 64);
    boss.rotateZ(Math.PI / 2).translate(fx, cy, cz);
    steel.push(boss);
    // bolt caps on the outer step
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const g = new THREE.CylinderGeometry(0.03, 0.034, 0.025, 6);
      g.rotateZ(Math.PI / 2).translate(fx - 0.09, cy + Math.sin(a) * 0.695, cz + Math.cos(a) * 0.695);
      brass.push(g);
    }
    // the wheel: rim, six spokes, knobs, hub
    const wx = fx - 0.3;
    const rim = new THREE.TorusGeometry(0.44, 0.032, 12, 64);
    rim.rotateY(Math.PI / 2).translate(wx, cy, cz);
    brass.push(rim);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const sp = new THREE.CylinderGeometry(0.02, 0.026, 0.44, 10);
      sp.translate(0, 0.22, 0).rotateX(-a).translate(wx, cy, cz);
      brass.push(sp);
      const knob = new THREE.LatheGeometry([[0, 0], [0.022, 0], [0.026, 0.04], [0.02, 0.07], [0.035, 0.1], [0.03, 0.13], [0, 0.135]].map(([r, h]) => new THREE.Vector2(r, h)), 12);
      knob.translate(0, 0.46, 0).rotateX(-a).translate(wx, cy, cz);
      brass.push(knob);
    }
    const hub = new THREE.LatheGeometry([[0, 0], [0.1, 0], [0.1, 0.03], [0.08, 0.05], [0.07, 0.14], [0.09, 0.16], [0.06, 0.2], [0, 0.21]].map(([r, h]) => new THREE.Vector2(r, h)), 24);
    hub.rotateZ(Math.PI / 2).translate(fx - 0.15, cy, cz);
    brass.push(hub);
    // strap hinges on barrels at the hinge edge
    for (const hy of [0.42, 1.35, 2.28]) {
      const barrel = new THREE.CylinderGeometry(0.07, 0.07, 0.34, 16);
      barrel.translate(fx - 0.02, hy, 0.02);
      iron.push(barrel);
      for (const e of [-1, 1]) {
        const cap = new THREE.SphereGeometry(0.07, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
        if (e < 0) cap.rotateX(Math.PI);
        cap.scale(1, 0.4, 1).translate(fx - 0.02, hy + e * 0.17, 0.02);
        iron.push(cap);
      }
      // the strap runs across the leaf from the barrel, ending in a rounded spear
      if (hy === 1.35) continue;
      const strap = new THREE.Shape();
      strap.moveTo(0, -0.07); strap.lineTo(-0.62, -0.05); strap.quadraticCurveTo(-0.74, 0, -0.62, 0.05); strap.lineTo(0, 0.07); strap.closePath();
      const sg = new THREE.ExtrudeGeometry(strap, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
      sg.rotateY(-Math.PI / 2).translate(fx, hy, 0);
      iron.push(sg);
      for (let k = 0; k < 4; k++) rivet(hy, -0.12 - k * 0.14, 0.016, 0.054);
    }
    // locking bolts standing out of the free edge
    for (const by of [0.35, 0.9, 1.8, 2.35]) {
      const g = new THREE.CylinderGeometry(0.045, 0.045, 0.14, 16);
      g.rotateX(Math.PI / 2).translate(0, by, -W - 0.06);
      brass.push(g);
    }
    // keyhole escutcheon and maker's plate
    const esc = new THREE.LatheGeometry([[0, 0], [0.09, 0], [0.09, 0.012], [0.075, 0.022], [0, 0.024]].map(([r, h]) => new THREE.Vector2(r, h)), 24);
    esc.rotateZ(Math.PI / 2).translate(fx, 1.0, -W + 0.32);
    brass.push(esc);
    const kh = new THREE.Shape();
    kh.absarc(0, 0.015, 0.016, 0, Math.PI * 2, false);
    const keyhole = new THREE.ExtrudeGeometry(kh, { depth: 0.004, bevelEnabled: false });
    const slot = new THREE.BoxGeometry(0.012, 0.04, 0.004);
    slot.translate(0, -0.012, 0.002);
    for (const g of [keyhole, slot]) { g.rotateY(-Math.PI / 2).translate(fx - 0.024, 1.0, -W + 0.32); dark.push(g); }
    const plate = new RoundedBoxGeometry(0.014, 0.11, 0.56, 1, 0.005);
    plate.translate(fx - 0.006, 2.38, cz);
    brass.push(plate);
    return { steel: stripAttrs(steel), brass: stripAttrs(brass), iron: stripAttrs(iron), dark: stripAttrs(dark) };
  });
}

// A bound volume lying flat: two boards a little proud of the page block,
// a rounded spine along one long edge. Spans w x t x d about its centre,
// spine on the -x side.
function bookGeometry(w, t, d) {
  return P(`book-${w}-${t}-${d}`, () => {
    const cover = [], pages = [];
    const bt = Math.min(0.006, t * 0.12);
    for (const y of [-t / 2 + bt / 2, t / 2 - bt / 2]) {
      const g = new RoundedBoxGeometry(w, bt, d, 1, bt * 0.45);
      g.translate(0, y, 0);
      cover.push(g);
    }
    const block = new THREE.BoxGeometry(w - 0.012, t - 2 * bt, d - 0.012);
    block.translate(0.004, 0, 0);
    pages.push(block);
    const spine = new THREE.CylinderGeometry(t / 2, t / 2, d, 12, 1, false, Math.PI, Math.PI);
    spine.rotateX(Math.PI / 2).scale(0.45, 1, 1).translate(-w / 2 + 0.002, 0, 0);
    cover.push(spine);
    // raised bands across the spine
    for (const k of [-0.3, -0.1, 0.1, 0.3]) {
      const band = new THREE.CylinderGeometry(t / 2 + 0.002, t / 2 + 0.002, 0.008, 12, 1, false, Math.PI, Math.PI);
      band.rotateX(Math.PI / 2).scale(0.5, 1, 1).translate(-w / 2 + 0.002, 0, k * d);
      cover.push(band);
    }
    return { cover: stripAttrs(cover), pages: stripAttrs(pages) };
  });
}

export function book(ctx, x, y, z, ry = 0, { w = 0.3, t = 0.06, d = 0.42, mat } = {}) {
  const m = materials();
  const g = bookGeometry(w, t, d);
  const M = mtx(x, y + t / 2, z, 0, ry, 0);
  ctx.b.add(g.cover, mat || m.leather, M);
  ctx.b.add(g.pages, m.paper, M);
}

// An iron lantern hung on a chain: a hexagonal cage of bars round glass
// panes, a pierced cap with a ring, a drip pan and a candle burning inside.
function lanternGeometry() {
  return P('lantern', () => {
    const iron = [], glass = [], wax = [];
    const r = 0.13, h = 0.34;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bar = new THREE.BoxGeometry(0.014, h, 0.014);
      bar.rotateY(-a).translate(Math.cos(a) * r, h / 2, Math.sin(a) * r);
      iron.push(bar);
    }
    const pan = new THREE.LatheGeometry([[0, 0.0], [0.11, 0], [0.15, 0.02], [0.15, 0.035], [0.12, 0.04], [0, 0.04]].map(([a, b]) => new THREE.Vector2(a, b - 0.04)), 6);
    pan.rotateY(Math.PI / 6);
    iron.push(pan);
    const tip = new THREE.LatheGeometry([[0, -0.1], [0.012, -0.09], [0.03, -0.05], [0.05, 0.0], [0, 0]].map(([a, b]) => new THREE.Vector2(a, b - 0.04)), 12);
    iron.push(tip);
    const cap = new THREE.LatheGeometry([[0.15, 0], [0.16, 0.015], [0.12, 0.05], [0.06, 0.11], [0.03, 0.14], [0.035, 0.16], [0, 0.17]].map(([a, b]) => new THREE.Vector2(a, b + h)), 6);
    cap.rotateY(Math.PI / 6);
    iron.push(cap);
    const ring = new THREE.TorusGeometry(0.035, 0.007, 6, 16);
    ring.translate(0, h + 0.2, 0);
    iron.push(ring);
    for (const y of [0.0, h * 0.5, h]) {
      const band = new THREE.TorusGeometry(r + 0.004, 0.006, 4, 6);
      band.rotateX(Math.PI / 2).rotateY(Math.PI / 6).translate(0, y, 0);
      iron.push(band);
    }
    const pane = new THREE.CylinderGeometry(r - 0.006, r - 0.006, h - 0.01, 6, 1, true);
    pane.rotateY(Math.PI / 6).translate(0, h / 2, 0);
    glass.push(pane);
    const candleG = new THREE.CylinderGeometry(0.022, 0.024, 0.16, 10);
    candleG.translate(0, 0.08, 0);
    wax.push(candleG);
    return { iron: stripAttrs(iron), glass: stripAttrs(glass), wax: stripAttrs(wax), h };
  });
}

export function lantern(ctx, x, z, ceilingY, { drop = 1.0, intensity = 3, range = 6 } = {}) {
  const m = materials();
  const g = lanternGeometry();
  const y = ceilingY - drop - g.h - 0.2;
  const M = mtx(x, y, z);
  ctx.b.add(g.iron, m.iron, M);
  ctx.b.add(g.glass, m.crystal, M);
  ctx.b.add(g.wax, m.wax, M);
  // chain of alternating links up to a ceiling rose
  const link = P('chainLink', () => new THREE.TorusGeometry(0.022, 0.0055, 5, 12).scale(0.75, 1.3, 1));
  const top = y + g.h + 0.23;
  let k = 0;
  for (let cy = top; cy < ceilingY - 0.02; cy += 0.05, k++) ctx.b.put(link, m.iron, x, cy, z, (k % 2) * Math.PI / 2);
  ctx.b.put(P('ceilRose', () => new THREE.CylinderGeometry(0.06, 0.09, 0.03, 16)), m.iron, x, ceilingY - 0.015, z);
  ctx.lights.addFlame(ctx.room, V(x, y + 0.2, z), 0.04);
  ctx.lights.addSource(ctx.room, V(x, y + 0.2, z), { color: 0xffb46a, intensity, range, flicker: 0.06, shadow: true });
}

// A sanctuary lamp: a gadrooned brass bowl holding a cup of ruby glass with
// a flame inside, hung by three chains from a crown, and by one long chain
// from the vault. Its glow is the red light over the circle.
let rubyGlass = null;
export function sanctuaryLamp(ctx, x, y, z, ceilingY) {
  const m = materials();
  const g = P('sanctuaryLamp', () => {
    const brass = [], glass = [];
    const lathe = (prof, segs = 40) => new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), segs);
    // the bowl, its belly lobed into gadroons
    const bowl = lathe([[0, -0.2], [0.03, -0.2], [0.035, -0.17], [0.06, -0.15], [0.14, -0.11], [0.2, -0.05], [0.215, 0.0], [0.2, 0.02], [0.205, 0.035], [0.19, 0.04]], 64);
    const p = bowl.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
      const a = Math.atan2(px, pz);
      const lobe = py < -0.01 && py > -0.16 ? 1 + 0.06 * Math.abs(Math.sin(a * 8)) * Math.sin(Math.PI * (py + 0.16) / 0.15) : 1;
      p.setX(i, px * lobe); p.setZ(i, pz * lobe);
    }
    bowl.computeVertexNormals();
    brass.push(bowl);
    // a finial dropping from the foot
    brass.push(lathe([[0, -0.2], [0.03, -0.2], [0.025, -0.24], [0.035, -0.27], [0.012, -0.31], [0.018, -0.33], [0, -0.36]], 20));
    // the ruby cup
    glass.push(lathe([[0, -0.1], [0.05, -0.1], [0.085, -0.04], [0.1, 0.03], [0.105, 0.08], [0.098, 0.08], [0.092, 0.03], [0.078, -0.035], [0, -0.09]], 32));
    // three chains to the crown
    const link = () => new THREE.TorusGeometry(0.016, 0.004, 5, 10).scale(0.75, 1.3, 1);
    const crown = 0.62;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const a0 = V(Math.sin(a) * 0.2, 0.03, Math.cos(a) * 0.2), a1 = V(0, crown, 0);
      const n = Math.round(a0.distanceTo(a1) / 0.035);
      const dir = a1.clone().sub(a0).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir);
      for (let i = 0; i <= n; i++) {
        const l = link();
        if (i % 2) l.rotateY(Math.PI / 2);
        l.applyQuaternion(q);
        const at = a0.clone().lerp(a1, i / n);
        l.translate(at.x, at.y, at.z);
        brass.push(l);
      }
      // a cast mount on the rim
      brass.push(new THREE.SphereGeometry(0.018, 10, 8).translate(a0.x, 0.035, a0.z));
    }
    brass.push(new THREE.TorusGeometry(0.045, 0.01, 8, 20).rotateX(Math.PI / 2).translate(0, crown, 0));
    brass.push(lathe([[0, crown - 0.02], [0.04, crown], [0.03, crown + 0.06], [0.012, crown + 0.09], [0, crown + 0.1]], 16));
    return { brass: stripAttrs(brass), glass: stripAttrs(glass), top: crown + 0.1 };
  });
  if (!rubyGlass) {
    rubyGlass = new THREE.MeshPhysicalMaterial({
      color: 0x7a0608, emissive: 0xff1a08, emissiveIntensity: 1.6, roughness: 0.12, metalness: 0,
      transparent: true, opacity: 0.88, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide,
    });
  }
  const M = mtx(x, y, z);
  ctx.b.add(g.brass, m.oldGold, M);
  ctx.b.add(g.glass, rubyGlass, M);
  // the long chain to the vault
  const link = P('chainLinkHeavy', () => new THREE.TorusGeometry(0.026, 0.0065, 5, 12).scale(0.75, 1.3, 1));
  let k = 0;
  for (let cy = y + g.top + 0.03; cy < ceilingY; cy += 0.058, k++) ctx.b.put(link, m.oldGold, x, cy, z, (k % 2) * Math.PI / 2);
  ctx.lights.addFlame(ctx.room, V(x, y + 0.03, z), 0.035);
}

// The House's ledger: boards bound in red morocco over a block of pages,
// with gilt corners and a clasp.
export function ledgerModel() {
  const m = materials();
  const g = new THREE.Group();
  const W = 0.5, D = 0.36, T = 0.1;
  const board = new RoundedBoxGeometry(W, 0.012, D, 2, 0.004);
  const leather = m.leather;
  for (const y of [-T / 2 + 0.006, T / 2 - 0.006]) {
    const b = new THREE.Mesh(board, leather);
    b.position.y = y;
    g.add(b);
  }
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(T / 2, T / 2, D, 24, 1, false, Math.PI, Math.PI), leather);
  spine.rotation.x = Math.PI / 2;
  spine.position.x = -W / 2 + 0.01;
  g.add(spine);
  const pages = new THREE.Mesh(new THREE.BoxGeometry(W - 0.03, T - 0.026, D - 0.02),
    new THREE.MeshStandardMaterial({ color: 0xd6c8a6, roughness: 0.9 }));
  pages.position.x = 0.008;
  g.add(pages);
  // raised bands on the spine and gilt corner pieces
  for (const z of [-0.1, 0, 0.1]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(T / 2 + 0.002, 0.004, 6, 24, Math.PI), m.oldGold);
    band.position.set(-W / 2 + 0.01, 0, z);
    band.rotation.z = Math.PI / 2;
    g.add(band);
  }
  const corner = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.05, 0), new THREE.Vector2(0, 0.05)]), { depth: 0.004, bevelEnabled: false });
  corner.rotateX(-Math.PI / 2);
  for (const sz of [-1, 1]) {
    const c = new THREE.Mesh(corner, m.oldGold);
    c.position.set(W / 2 - 0.001, T / 2 + 0.0005, sz * (D / 2 - 0.001));
    c.rotation.y = sz > 0 ? Math.PI / 2 : Math.PI;
    g.add(c);
  }
  const clasp = new THREE.Mesh(new RoundedBoxGeometry(0.05, T + 0.008, 0.035, 2, 0.006), m.oldGold);
  clasp.position.set(W / 2 - 0.01, 0, 0);
  g.add(clasp);
  return g;
}

// A key cut from obsidian: a ring bow, a collar, a long shank and the bit.
export function obsidianKey() {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x040406, roughness: 0.06, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.2 });
  const g = new THREE.Group();
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 16, 48), mat);
  g.add(bow);
  const inner = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 12, 32), mat);
  g.add(inner);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 20), mat);
  collar.position.y = -0.062;
  g.add(collar);
  const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.17, 16), mat);
  shank.position.y = -0.15;
  g.add(shank);
  for (const [y, w] of [[-0.2, 0.03], [-0.222, 0.022], [-0.178, 0.018]]) {
    const tooth = new THREE.Mesh(new RoundedBoxGeometry(w, 0.014, 0.008, 1, 0.002), mat);
    tooth.position.set(w / 2 + 0.006, y, 0);
    g.add(tooth);
  }
  return g;
}

// The Eye in its glory, in gilt relief: a triangle frame, the eye with its
// lids, iris and pupil, and a burst of rays behind, after the emblem the
// order paints on its banners. Laid out on a square of side `S` (the
// emblem's canvas), in the wall's plane, standing out toward +z.
function gloireGeometry(S) {
  return P('gloire-' + S, () => {
    const gold = [], dark = [];
    const ext = (shape, depth, bevel, seg = 2) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: seg, curveSegments: 16 });
    const ey = -0.06 * S; // the eye's centre, where the rays come from
    // rays: long and short in turn, each a slender gilt wedge
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const long = i % 2 === 0;
      const r0 = 0.27 * S, r1 = (long ? 0.48 : 0.4) * S * (1 + 0.03 * Math.sin(i * 2.7));
      const w = (long ? 0.016 : 0.01) * S;
      const sh = new THREE.Shape();
      sh.moveTo(-w, 0); sh.lineTo(w, 0); sh.lineTo(0, r1 - r0); sh.closePath();
      const g = ext(sh, 0.004 * S, 0.003 * S, 1);
      g.translate(0, r0, 0);
      g.rotateZ(a);
      g.translate(0, ey, 0);
      gold.push(g);
    }
    // the triangle: a moulded frame
    const A = [0, 0.38 * S], B = [0.4 * S, -0.32 * S], C = [-0.4 * S, -0.32 * S];
    const la = Math.hypot(B[0] - C[0], B[1] - C[1]), lb = Math.hypot(A[0] - C[0], A[1] - C[1]), lc = Math.hypot(A[0] - B[0], A[1] - B[1]);
    const P0 = (la + lb + lc);
    const I = [(la * A[0] + lb * B[0] + lc * C[0]) / P0, (la * A[1] + lb * B[1] + lc * C[1]) / P0];
    const s2 = P0 / 2;
    const rin = Math.sqrt((s2 - la) * (s2 - lb) * (s2 - lc) / s2);
    const k = (rin - 0.04 * S) / rin;
    const inner = [A, B, C].map(([x, y]) => [I[0] + (x - I[0]) * k, I[1] + (y - I[1]) * k]);
    const tri = new THREE.Shape([A, B, C].map(([x, y]) => new THREE.Vector2(x, y)));
    tri.holes.push(new THREE.Path(inner.slice().reverse().map(([x, y]) => new THREE.Vector2(x, y))));
    const tg = ext(tri, 0.014 * S, 0.008 * S, 2);
    tg.translate(0, 0, 0.008 * S);
    gold.push(tg);
    // the eye: lids round an almond, the ball swelling within
    const almond = (sx, sy) => {
      const p = new THREE.Shape();
      p.moveTo(-0.2 * S * sx, ey);
      p.quadraticCurveTo(0, ey + 0.17 * S * sy, 0.2 * S * sx, ey);
      p.quadraticCurveTo(0, ey - 0.15 * S * sy, -0.2 * S * sx, ey);
      return p;
    };
    const lids = almond(1, 1);
    const hole = almond(0.84, 0.68);
    lids.holes.push(new THREE.Path(hole.getPoints(24).reverse()));
    const lg = ext(lids, 0.012 * S, 0.008 * S, 2);
    lg.translate(0, 0, 0.012 * S);
    gold.push(lg);
    const ball = ext(almond(0.86, 0.7), 0.004 * S, 0.014 * S, 4);
    ball.translate(0, 0, 0.008 * S);
    gold.push(ball);
    const iris = new THREE.CylinderGeometry(0.055 * S, 0.06 * S, 0.012 * S, 32).rotateX(Math.PI / 2);
    iris.translate(0, ey, 0.03 * S);
    gold.push(iris);
    const pupil = new THREE.CircleGeometry(0.026 * S, 24);
    pupil.translate(0, ey, 0.0365 * S);
    dark.push(pupil);
    const strip = (list) => mergeGeometries(list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(name)) n.deleteAttribute(name);
      return n;
    }));
    return { gold: strip(gold), dark: strip(dark) };
  });
}

export function gloire(ctx, x, y, z, ry, S) {
  const m = materials();
  const g = gloireGeometry(S);
  const M = mtx(x, y, z, 0, ry, 0);
  ctx.b.add(g.gold, m.gold, M);
  ctx.b.add(g.dark, m.marbleBlack, M);
}

// A festooned pelmet `W` wide and `H` deep: the cloth gathered into swags
// that billow out and dip between their tails, a gold fringe at the hem.
function pelmetGeometry(W, H, swags) {
  return P(`pelmet-${W}-${H}-${swags}`, () => {
    const NU = 160, NV = 12;
    const pos = [], uv = [], idx = [];
    const hem = (u) => {
      const f = (u * swags) % 1;
      return H * (0.55 + 0.45 * Math.sin(Math.PI * f));
    };
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU, v = j / NV;
      const f = (u * swags) % 1;
      const x = -W / 2 + u * W;
      const y = -v * hem(u);
      // swags billow toward their low point; the cloth pleats where they meet
      const billow = 0.11 * Math.sin(Math.PI * f) * Math.sin(Math.PI * Math.min(1, v * 1.1)) * v;
      const pleat = 0.018 * Math.sin(u * W * 38 + v * 2) * (1 - Math.sin(Math.PI * f) * 0.7);
      pos.push(x, y, 0.06 + billow + pleat);
      uv.push(u * W * 2.5, v * H * 1.5);
    }
    const row = NU + 1;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const a = j * row + i, b2 = a + 1, c2 = a + row, d = c2 + 1;
      idx.push(a, c2, b2, b2, c2, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // the fringe: a row of short gold cords along the hem
    const cords = [];
    const n = Math.round(W * 26);
    for (let i = 0; i <= n; i++) {
      const u = i / n, f = (u * swags) % 1;
      const x = -W / 2 + u * W;
      const y = -hem(u);
      const z = 0.06 + 0.11 * Math.sin(Math.PI * f) * Math.sin(Math.PI * Math.min(1, 1.1)) * 1 + 0.018 * Math.sin(u * W * 38 + 2) * (1 - Math.sin(Math.PI * f) * 0.7);
      const c = new THREE.CylinderGeometry(0.006, 0.01, 0.12, 5);
      c.translate(x, y - 0.06, z);
      cords.push(c.toNonIndexed());
    }
    for (const c of cords) for (const name of Object.keys(c.attributes)) if (!['position', 'normal', 'uv'].includes(name)) c.deleteAttribute(name);
    return { cloth: g, fringe: mergeGeometries(cords) };
  });
}

// Velvet hangings framing a doorway `w` wide: two curtains tied back to the
// sides, under a festooned pelmet with a gold fringe, on the wall plane at
// (x, z) facing along `ry`.
export function drapes(ctx, x, z, ry, { w = 3, top = 6, cw = 1.3, swags = 3 } = {}) {
  const m = materials();
  const b = ctx.b;
  const c = Math.cos(ry), s = Math.sin(ry), fx = Math.sin(ry), fz = Math.cos(ry);
  for (const sx of [-1, 1]) {
    const M = mtx(x + c * sx * (w / 2) + fx * 0.12, 0, z - s * sx * (w / 2) + fz * 0.12, 0, ry, 0);
    b.add(curtainGeometry(cw, top, sx), curtainMaterial(), M);
    b.add(curtainCord(cw, top, sx), m.oldGold, M);
    const off = w / 2 + cw / 2 - cw * curtainPinch(CURTAIN_TIE) / 2;
    b.put(P('curtainTassel', () => new THREE.LatheGeometry([[0, 0], [0.03, 0.01], [0.045, 0.05], [0.04, 0.12], [0.02, 0.16], [0.012, 0.2], [0, 0.21]].map(([r, yy]) => new THREE.Vector2(r, yy)), 12)), m.oldGold,
      x + c * sx * off + fx * 0.22, top * CURTAIN_TIE - 0.26, z - s * sx * off + fz * 0.22, ry);
  }
  const W = w + cw * 2 + 0.3;
  const pg = pelmetGeometry(W, 0.9, swags);
  const M = mtx(x + fx * 0.14, top + 0.25, z + fz * 0.14, 0, ry, 0);
  b.add(pg.cloth, curtainMaterial(), M);
  b.add(pg.fringe, m.gold, M);
  // the gilt cornice board the pelmet hangs from
  const UP = V(0, 1, 0);
  const lp = [V(-W / 2 - 0.05, top + 0.25, 0), V(-W / 2 - 0.05, top + 0.25, 0.3), V(W / 2 + 0.05, top + 0.25, 0.3), V(W / 2 + 0.05, top + 0.25, 0)];
  const board = sweep(PROFILES.cornice.map(([a, cc]) => [a * 0.28, cc * 0.28 + 0.19]), lp, { up: UP, side: sideToward(lp, UP, V(-W, top, 0.15)) });
  b.add(board, m.oldGold, mtx(x, 0, z, 0, ry, 0));
  b.add(worldBox(W + 0.1, 0.18, 0.3, 1), m.oldGold, mtx(x + fx * 0.15, top + 0.345, z + fz * 0.15, 0, ry, 0));
}

// A bureau plat: the Louis XVI table in ebony with gilt mounts, its top
// inset with tooled leather.
export function bureauPlat(ctx, x, z, ry, { w = 2.2, d = 1.05, h = 0.8 } = {}) {
  const m = materials();
  const M = mtx(x, 0, z, 0, ry, 0);
  const tg = tableGeometry(w, d, h);
  ctx.b.add(tg.wood, m.blackWood, M);
  ctx.b.add(tg.gilt, m.gold, M);
  const inset = new THREE.PlaneGeometry(w - 0.24, d - 0.24).rotateX(-Math.PI / 2);
  inset.translate(0, h + 0.0015, 0);
  ctx.b.add(inset, m.leather, M);
  const hw = Math.abs(Math.cos(ry)) * w / 2 + Math.abs(Math.sin(ry)) * d / 2;
  const hd = Math.abs(Math.sin(ry)) * w / 2 + Math.abs(Math.cos(ry)) * d / 2;
  addCollider(x - hw, z - hd, x + hw, z + hd, { tall: false });
}

// A reading lectern: a turned baluster on a moulded plinth carrying a
// sloped desk with a ledge, an open codex on it.
function lecternGeometry() {
  return P('lectern', () => {
    const wood = [], leather = [], paper = [];
    const plinth = new THREE.BoxGeometry(0.5, 0.08, 0.5);
    plinth.translate(0, 0.04, 0);
    wood.push(plinth);
    const UP = V(0, 1, 0);
    const pp = [V(-0.25, 0.08, -0.25), V(0.25, 0.08, -0.25), V(0.25, 0.08, 0.25), V(-0.25, 0.08, 0.25)];
    wood.push(sweep([[0, 0], [0.02, 0], [0.02, 0.012], [0.012, 0.03], [0.004, 0.04], [0, 0.045]], pp, { up: UP, closed: true, side: sideToward(pp, UP, V(0, 0.08, -9)) }));
    const bal = new THREE.LatheGeometry([[0, 0.08], [0.12, 0.08], [0.12, 0.11], [0.09, 0.13], [0.1, 0.2], [0.07, 0.3], [0.045, 0.4], [0.05, 0.55],
      [0.04, 0.68], [0.06, 0.72], [0.045, 0.76], [0.045, 0.86], [0.09, 0.9], [0.09, 0.94], [0, 0.94]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
    wood.push(bal);
    // the desk, tilted toward the reader
    const desk = new THREE.Group();
    const board = new THREE.BoxGeometry(0.72, 0.04, 0.54);
    const ledge = new THREE.BoxGeometry(0.72, 0.05, 0.03);
    ledge.translate(0, 0.035, 0.27);
    const cover = new THREE.BoxGeometry(0.6, 0.012, 0.42);
    cover.translate(0, 0.026, 0.0);
    const pages = [];
    for (const sx of [-1, 1]) {
      const g = new THREE.PlaneGeometry(0.28, 0.4, 14, 1).rotateX(-Math.PI / 2);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = (p.getX(i) + 0.14) / 0.28; // 0 at the gutter side after the shift
        const k = sx > 0 ? u : 1 - u;
        p.setY(i, 0.012 * Math.sin(Math.PI * Math.min(1, k * 1.15)) + 0.022 * (1 - Math.exp(-k * 10)));
      }
      g.translate(sx * 0.145, 0.032, 0);
      g.computeVertexNormals();
      pages.push(g);
      const block = new THREE.BoxGeometry(0.27, 0.014, 0.39);
      block.translate(sx * 0.145, 0.026, 0);
      paper.push(block);
    }
    const tilt = new THREE.Matrix4().makeRotationX(0.38).setPosition(0, 1.0, 0);
    for (const g of [board, ledge]) { g.applyMatrix4(tilt); wood.push(g); }
    cover.applyMatrix4(tilt); leather.push(cover);
    for (const g of pages) { g.applyMatrix4(tilt); paper.push(g); }
    paper[0].applyMatrix4(tilt);
    paper[1].applyMatrix4(tilt);
    const strip = (list) => mergeGeometries(list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(name)) n.deleteAttribute(name);
      return n;
    }));
    return { wood: strip(wood), leather: strip(leather), paper: strip(paper) };
  });
}

export function lectern(ctx, x, z, ry = 0) {
  const m = materials();
  const g = lecternGeometry();
  const M = mtx(x, 0, z, 0, ry, 0);
  ctx.b.add(g.wood, m.darkWood, M);
  ctx.b.add(g.leather, m.leather, M);
  ctx.b.add(g.paper, m.paper, M);
}

// ---------------------------------------------------------------- the orchestra

const stripAttrs = (list) => mergeGeometries(list.map((g) => {
  const n = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(name)) n.deleteAttribute(name);
  return n;
}));

// A moulded platform: a skirting at its foot, panelled faces, a gilt bead
// and a rounded nosing, with two steps up at the front.
function daisGeometry(w, d, h) {
  return P(`dais-${w}-${d}-${h}`, () => {
    const wood = [], gilt = [];
    const UP = V(0, 1, 0);
    const rect = (hw, hd, y) => [V(-hw, y, -hd), V(hw, y, -hd), V(hw, y, hd), V(-hw, y, hd)];
    const core = new THREE.BoxGeometry(w - 0.06, h - 0.03, d - 0.06);
    core.translate(0, (h - 0.03) / 2, 0);
    wood.push(core);
    const out = (path) => sideToward(path, UP, V(0, h, -40));
    const nosing = [[0, -0.05], [0.014, -0.05], [0.024, -0.042], [0.032, -0.028], [0.035, -0.012], [0.032, 0.002], [0.02, 0.006], [0, 0.006]];
    const np = rect(w / 2 - 0.03, d / 2 - 0.03, h - 0.006);
    wood.push(sweep(nosing, np, { up: UP, closed: true, side: out(np) }));
    const skirt = PROFILES.skirting.map(([a, b]) => [a * 0.7, b * 0.45]);
    const sp = rect(w / 2 - 0.03, d / 2 - 0.03, 0);
    wood.push(sweep(skirt, sp, { up: UP, closed: true, side: out(sp) }));
    const bead = [[0, -0.007], [0.005, -0.005], [0.007, 0], [0.005, 0.005], [0, 0.007]];
    const bp = rect(w / 2 - 0.03, d / 2 - 0.03, h - 0.075);
    gilt.push(sweep(bead, bp, { up: UP, closed: true, side: out(bp) }));
    // bolection panels along each face
    const panelRow = (len, nPanels, place) => {
      const pw = (len - 0.12 * (nPanels + 1)) / nPanels, ph = h - 0.26;
      for (let k = 0; k < nPanels; k++) {
        const c = -len / 2 + 0.12 + pw / 2 + k * (pw + 0.12);
        const loop = [V(c - pw / 2, 0.14, 0), V(c + pw / 2, 0.14, 0), V(c + pw / 2, 0.14 + ph, 0), V(c - pw / 2, 0.14 + ph, 0)];
        const g = sweep(PROFILES.bolection.map(([a, b]) => [a * 0.5, b * 0.5]), loop, { up: V(0, 0, 1), closed: true, side: sideToward(loop, V(0, 0, 1), V(c, -5, 0)) });
        place(g);
        wood.push(g);
      }
    };
    panelRow(w - 0.06, 4, (g) => g.translate(0, 0, d / 2 - 0.03));
    panelRow(w - 0.06, 4, (g) => g.rotateY(Math.PI).translate(0, 0, -(d / 2 - 0.03)));
    panelRow(d - 0.06, 3, (g) => g.rotateY(Math.PI / 2).translate(w / 2 - 0.03, 0, 0));
    panelRow(d - 0.06, 3, (g) => g.rotateY(-Math.PI / 2).translate(-(w / 2 - 0.03), 0, 0));
    // two steps at the front
    for (let k = 0; k < 2; k++) {
      const sh = (h * (k + 1)) / 3, sd = 0.3 * (2 - k);
      const st = new THREE.BoxGeometry(1.3, sh, sd);
      st.translate(0, sh / 2, d / 2 + sd / 2 - 0.01);
      wood.push(st);
      const sn = [V(-0.65, sh - 0.004, d / 2 + sd - 0.01), V(0.65, sh - 0.004, d / 2 + sd - 0.01)];
      wood.push(sweep(nosing.map(([a, b]) => [a * 0.7, b * 0.7]), sn, { up: UP, side: sideToward(sn, UP, V(0, sh, 40)) }));
    }
    return { wood: stripAttrs(wood), gilt: stripAttrs(gilt) };
  });
}

// A harpsichord in the French manner: a black-lacquered case on turned legs,
// its bentside sweeping in to the tail, gilt bands, a spruce soundboard, the
// keyboard with ebony naturals and bone sharps, and the long lid propped
// open on its stick to show the sky painted inside it.
function harpsichordGeometry() {
  return P('harpsichord', () => {
    const lac = [], gilt = [], board = [], ebony = [], bone = [], sky = [];
    const W = 0.94, L = 2.25, H0 = 0.64, HC = 0.27; // width, length, case bottom, case depth
    // outline seen from above, in (x, length into the case)
    const outline = [];
    outline.push([-W / 2, 0], [W / 2, 0], [W / 2, 0.24]);
    for (let k = 1; k <= 24; k++) {
      const t = k / 24;
      // the bentside: a long concave curve in to the tail
      const x = W / 2 - (W * 0.62) * (1 - Math.cos(t * Math.PI / 2)) ** 1.25;
      outline.push([x, 0.24 + (L - 0.3) * t]);
    }
    outline.push([-W / 2 + 0.06, L], [-W / 2, L]);
    const shapeOf = (pts) => {
      const s = new THREE.Shape();
      pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
      s.closePath();
      return s;
    };
    // inward offset of the outline, for the walls' inner face
    const inset = (pts, e) => pts.map((p, i) => {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
      const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
      // the outline runs anticlockwise, so inward is to the left
      return [p[0] - (ty / l) * e, p[1] + (tx / l) * e];
    });
    const toWorld = (g, y) => { g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g; };
    const walls = shapeOf(outline);
    walls.holes.push(shapeOf(inset(outline, 0.018).reverse()));
    lac.push(toWorld(new THREE.ExtrudeGeometry(walls, { depth: HC, bevelEnabled: false, curveSegments: 4 }), H0));
    lac.push(toWorld(new THREE.ExtrudeGeometry(shapeOf(outline), { depth: 0.02, bevelEnabled: false }), H0));
    const boardPts = inset(outline, 0.017).filter(([, y]) => y > 0.2).concat([[-W / 2 + 0.02, 0.2], [W / 2 - 0.02, 0.2]]);
    board.push(toWorld(new THREE.ShapeGeometry(shapeOf(boardPts)), H0 + HC - 0.07));
    // gilt bands at the top and bottom of the case
    const loop3 = (y) => outline.map(([x, l]) => V(x, y, -l));
    const UP = V(0, 1, 0);
    const band = [[0, -0.009], [0.004, -0.007], [0.006, 0], [0.004, 0.007], [0, 0.009]];
    for (const y of [H0 + 0.012, H0 + HC - 0.012]) {
      const p = loop3(y);
      gilt.push(sweep(band, p, { up: UP, closed: true, side: sideToward(p, UP, V(0, y, 40)) }));
    }
    // the keyboard, in the front of the case between its cheeks
    const KW = W - 0.12, nat = 35, nw = KW / nat;
    const bed = new THREE.BoxGeometry(KW, 0.03, 0.2);
    bed.translate(0, H0 + 0.12, 0.08);
    lac.push(bed);
    for (let k = 0; k < nat; k++) {
      const key = new THREE.BoxGeometry(nw - 0.0018, 0.014, 0.15);
      key.translate(-KW / 2 + nw * (k + 0.5), H0 + 0.142, 0.1);
      ebony.push(key);
      const n = k % 7; // C D E F G A B: sharps after C, D, F, G, A
      if (k < nat - 1 && [0, 1, 3, 4, 5].includes(n)) {
        const sh = new THREE.BoxGeometry(nw * 0.55, 0.014, 0.09);
        sh.translate(-KW / 2 + nw * (k + 1), H0 + 0.156, 0.065);
        bone.push(sh);
      }
    }
    for (const sx of [-1, 1]) {
      const cheek = new THREE.BoxGeometry(0.06, HC - 0.06, 0.2);
      cheek.translate(sx * (W / 2 - 0.03), H0 + (HC - 0.06) / 2 + 0.02, 0.1);
      lac.push(cheek);
    }
    const name = new THREE.BoxGeometry(KW, 0.07, 0.02);
    name.translate(0, H0 + 0.19, -0.01);
    lac.push(name);
    // music desk on the soundboard
    const desk = new THREE.BoxGeometry(0.56, 0.24, 0.012);
    desk.rotateX(-0.32);
    desk.translate(0, H0 + HC + 0.08, -0.32);
    lac.push(desk);
    // the lid, hinged along the spine and propped open
    const lidPts = outline.filter(([, y]) => y >= 0.3).concat([[-W / 2, 0.3], [W / 2, 0.3]]);
    const lid = toWorld(new THREE.ExtrudeGeometry(shapeOf(lidPts), { depth: 0.014, bevelEnabled: false }), 0);
    // the sky painted on its underside (a double-sided card just beneath it)
    const inner = toWorld(new THREE.ShapeGeometry(shapeOf(lidPts)), -0.002);
    const iu = inner.attributes.uv, ip = inner.attributes.position;
    for (let i = 0; i < iu.count; i++) iu.setXY(i, (ip.getX(i) + W / 2) / W, -ip.getZ(i) / L);
    // hinged on the spine (x = -W/2): turned about that edge, the bentside up
    const hingeSpine = (g) => { g.translate(W / 2, 0, 0); g.rotateZ(Math.PI * 0.3); g.translate(-W / 2, 0, 0); g.translate(0, H0 + HC, 0); return g; };
    lac.push(hingeSpine(lid));
    sky.push(hingeSpine(inner));
    // the prop stick, from the bentside rim up to the lid
    const stick = new THREE.CylinderGeometry(0.008, 0.008, 1, 6);
    const a = V(W / 2 - 0.12, H0 + HC, -1.0);
    const lidAngle = Math.PI * 0.3;
    const reach = W - 0.12;
    const b = V(-W / 2 + Math.cos(lidAngle) * reach, H0 + HC + Math.sin(lidAngle) * reach - 0.02, -1.0);
    const mid = a.clone().add(b).multiplyScalar(0.5), dir = b.clone().sub(a);
    stick.scale(1, dir.length(), 1);
    stick.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize()));
    stick.translate(mid.x, mid.y, mid.z);
    lac.push(stick);
    // turned legs and a stretcher frame
    const leg = new THREE.LatheGeometry([[0, 0], [0.024, 0], [0.028, 0.02], [0.02, 0.05], [0.022, 0.2], [0.036, 0.32], [0.04, 0.38], [0.03, 0.46],
      [0.026, 0.54], [0.034, 0.58], [0.034, H0], [0, H0]].map(([r, y]) => new THREE.Vector2(r, y)), 14);
    const legAt = [[-W / 2 + 0.06, -0.08], [W / 2 - 0.06, -0.08], [-W / 2 + 0.06, -1.1], [W / 2 - 0.2, -1.1], [-W / 2 + 0.06, -L + 0.12], [-W / 2 + 0.2, -L + 0.12]];
    for (const [x, z] of legAt) lac.push(leg.clone().translate(x, 0, z));
    for (let k = 0; k < legAt.length; k++) {
      const [x0, z0] = legAt[k], [x1, z1] = legAt[[1, 3, 0, 5, 2, 4][k]];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const s = new THREE.BoxGeometry(0.03, 0.03, len);
      s.rotateY(Math.atan2(x1 - x0, z1 - z0));
      s.translate((x0 + x1) / 2, 0.12, (z0 + z1) / 2);
      lac.push(s);
    }
    return { lac: stripAttrs(lac), gilt: stripAttrs(gilt), board: stripAttrs(board), ebony: stripAttrs(ebony), bone: stripAttrs(bone), sky: stripAttrs(sky), W, L };
  });
}

// A music stand: tripod feet, a turned column, a lyre-topped desk tilted
// back, and a candle on an arm either side.
function musicStandGeometry() {
  return P('musicStand', () => {
    const wood = [], gilt = [], paper = [];
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const c = new THREE.CatmullRomCurve3([V(0, 0.3, 0), V(0.07, 0.16, 0), V(0.19, 0.04, 0), V(0.25, 0.012, 0)].map((p) => p.applyAxisAngle(V(0, 1, 0), a)));
      wood.push(new THREE.TubeGeometry(c, 16, 0.013, 6, false));
      const foot = new THREE.SphereGeometry(0.02, 8, 6);
      const fp = V(0.25, 0.012, 0).applyAxisAngle(V(0, 1, 0), a);
      gilt.push(foot.translate(fp.x, fp.y, fp.z));
    }
    wood.push(new THREE.LatheGeometry([[0, 0.26], [0.035, 0.26], [0.03, 0.32], [0.04, 0.38], [0.022, 0.46], [0.016, 0.9], [0.024, 0.93], [0.02, 0.98], [0.016, 1.02], [0, 1.02]]
      .map(([r, y]) => new THREE.Vector2(r, y)), 12));
    // the lyre desk
    const s = new THREE.Shape();
    s.moveTo(-0.26, 0);
    s.lineTo(0.26, 0);
    s.lineTo(0.26, 0.26);
    s.bezierCurveTo(0.2, 0.36, 0.1, 0.28, 0.06, 0.34);
    s.quadraticCurveTo(0, 0.4, -0.06, 0.34);
    s.bezierCurveTo(-0.1, 0.28, -0.2, 0.36, -0.26, 0.26);
    s.closePath();
    const desk = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1, curveSegments: 10 });
    desk.translate(0, 0, -0.006).rotateX(-0.35).translate(0, 1.02, 0);
    wood.push(desk);
    const ledge = new THREE.BoxGeometry(0.54, 0.018, 0.05);
    ledge.translate(0, 1.02, 0.03);
    gilt.push(ledge);
    const sheet = new THREE.PlaneGeometry(0.4, 0.27);
    sheet.translate(0, 0.15, 0.011).rotateX(-0.35).translate(0, 1.035, 0.006);
    paper.push(sheet);
    for (const sd of [-1, 1]) {
      const arm = new THREE.CatmullRomCurve3([V(sd * 0.24, 1.03, 0.0), V(sd * 0.3, 1.02, 0.05), V(sd * 0.34, 1.05, 0.08)]);
      gilt.push(new THREE.TubeGeometry(arm, 8, 0.006, 5, false));
      gilt.push(new THREE.CylinderGeometry(0.025, 0.014, 0.025, 10).translate(sd * 0.34, 1.06, 0.08));
    }
    return { wood: stripAttrs(wood), gilt: stripAttrs(gilt), paper: stripAttrs(paper) };
  });
}

let skyMat = null;
export function orchestra(ctx, cx, cz, { w = 4.6, d = 3.0, h = 0.4 } = {}) {
  const m = materials();
  const b = ctx.b;
  const dg = daisGeometry(w, d, h);
  b.add(dg.wood, m.darkWood, mtx(cx, 0, cz));
  b.add(dg.gilt, m.oldGold, mtx(cx, 0, cz));
  addCollider(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, { tall: false });
  // the harpsichord across the back, its keyboard to the west, its lid
  // raised toward the room
  const hg = harpsichordGeometry();
  if (!skyMat) {
    skyMat = new THREE.MeshStandardMaterial({ map: paintedSky(), roughness: 0.7, side: THREE.DoubleSide });
  }
  const hx = cx - w / 2 + 0.8, hz = cz - 0.35, ry = -Math.PI / 2;
  const at = mtx(hx, h, hz, 0, ry, 0);
  b.add(hg.lac, m.blackWood, at);
  b.add(hg.gilt, m.gold, at);
  b.add(hg.board, m.paper, at);
  b.add(hg.ebony, m.blackWood, at);
  b.add(hg.bone, m.bone, at);
  b.add(hg.sky, skyMat, at);
  // stands and chairs for the strings, before the harpsichord's tail
  const sg = musicStandGeometry();
  const stands = [[cx - 0.9, cz + 1.25, 0.35], [cx + 0.5, cz + 1.2, 0.1], [cx + 1.8, cz + 0.6, 0.5]];
  for (const [x, z, a] of stands) {
    const mt = mtx(x, h, z, 0, a + Math.PI, 0);
    b.add(sg.wood, m.darkWood, mt);
    b.add(sg.gilt, m.oldGold, mt);
    b.add(sg.paper, m.paper, mt);
    for (const sd of [-1, 1]) {
      const p = V(sd * 0.34, 0, 0.08).applyAxisAngle(V(0, 1, 0), a + Math.PI);
      candle(ctx, x + p.x, h + 1.072, z + p.z, { tall: 0.12 });
    }
  }
}

// ---------------------------------------------------------------- the archive
// merge a part list, or null when a seed left it empty
const merged = (list) => (list.length ? stripAttrs(list) : null);
const addAll = (b, M, pairs) => { for (const [g, mat] of pairs) if (g) b.add(g, mat, M); };
const rbox = (w, h, d, r = 0.006) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
const at = (list, g, x, y, z, ry = 0, rx = 0, rz = 0) => { g.applyMatrix4(mtx(x, y, z, rx, ry, rz)); list.push(g); return g; };
// a square leg that tapers towards the floor
function taperLeg(w, h, foot = 0.7) {
  const g = new THREE.BoxGeometry(w, h, w);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) { p.setX(i, p.getX(i) * foot); p.setZ(i, p.getZ(i) * foot); }
  g.translate(0, h / 2, 0);
  g.computeVertexNormals();
  return g;
}

// An open ledger: boards, and two page blocks dipping to the gutter.
function openLedger(list, paper, w, d, open = 0.08) {
  at(list, rbox(w + 0.02, 0.008, d + 0.02, 0.003), 0, 0.004, 0);
  for (const s of [-1, 1]) {
    at(paper, rbox(w / 2 - 0.008, 0.016, d - 0.012, 0.004), s * (w / 4 + 0.002), 0.016, 0, 0, 0, s * open);
  }
}

// The inkwell (glass, a brass cap) with a goose quill standing in it.
function inkwellQuill(glass, brass, quill, x, y, z) {
  at(glass, new THREE.LatheGeometry([[0, 0], [0.032, 0], [0.036, 0.008], [0.036, 0.034], [0.024, 0.046], [0.014, 0.05], [0.014, 0.058], [0, 0.058]].map(([r, h]) => new THREE.Vector2(r, h)), 16), x, y, z);
  at(brass, new THREE.LatheGeometry([[0, 0.058], [0.017, 0.058], [0.018, 0.064], [0.012, 0.068], [0, 0.068]].map(([r, h]) => new THREE.Vector2(r, h)), 12), x, y, z);
  // shaft, then a vane drawn along it, the whole leaning back
  const sh = new THREE.CylinderGeometry(0.0022, 0.0035, 0.3, 6);
  sh.translate(0, 0.15, 0);
  const vane = new THREE.Shape();
  vane.moveTo(0, 0.08);
  vane.bezierCurveTo(0.03, 0.14, 0.035, 0.26, 0.004, 0.33);
  vane.bezierCurveTo(-0.012, 0.26, -0.016, 0.16, 0, 0.08);
  const vg = new THREE.ShapeGeometry(vane, 8);
  const qq = stripAttrs([sh, vg]);
  qq.applyMatrix4(mtx(x + 0.01, y + 0.03, z, -0.42, 0.6, 0.12));
  quill.push(qq);
}

function clerkDeskGeometry(W) {
  return P('clerkDesk-' + W, () => {
    const wood = [], top = [], paper = [], sheets = [], cover = [], glass = [], brass = [], quill = [];
    const D = 0.62, legH = 0.86, front = 1.0, back = 1.13, shelf = 0.15;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) at(wood, taperLeg(0.06, legH), sx * (W / 2 - 0.05), 0, sz * (D / 2 - 0.05));
    // stretchers low between the legs
    at(wood, rbox(W - 0.1, 0.04, 0.035), 0, 0.16, -(D / 2 - 0.05));
    for (const sx of [-1, 1]) at(wood, rbox(0.035, 0.04, D - 0.1), sx * (W / 2 - 0.05), 0.16, 0);
    // the box, and a wedge carcass under the sloping lid
    at(wood, rbox(W, front - legH, D, 0.01), 0, (legH + front) / 2, 0);
    const wedge = new THREE.Shape();
    const zf = D / 2, zb = -D / 2 + shelf;
    wedge.moveTo(-zf, 0); wedge.lineTo(-zb, 0); wedge.lineTo(-zb, back - front); wedge.lineTo(-zf, 0.0);
    const wg = new THREE.ExtrudeGeometry(wedge, { depth: W - 0.01, bevelEnabled: false });
    wg.rotateY(Math.PI / 2); wg.translate(-(W - 0.01) / 2, front, 0);
    wood.push(wg);
    // back shelf with a low gallery board
    at(top, rbox(W + 0.03, 0.025, shelf + 0.02), 0, back + 0.0125, -D / 2 + shelf / 2);
    at(wood, rbox(W + 0.03, 0.06, 0.02), 0, back + 0.055, -D / 2 + 0.01);
    // the sloping lid and the pen ledge at its foot
    const L = Math.hypot(D - shelf, back - front), th = Math.atan2(back - front, D - shelf);
    const ym = (front + back) / 2 + 0.013, zm = (zf + zb) / 2;
    at(top, rbox(W + 0.03, 0.025, L + 0.02, 0.008), 0, ym, zm, 0, th);
    at(wood, rbox(W + 0.03, 0.035, 0.022), 0, front + 0.03, zf + 0.005);
    // things on the slope, in its own frame
    const onSlope = (list, g, x, z, ry = 0) => {
      g.applyMatrix4(mtx(x, 0, z, 0, ry, 0));
      g.applyMatrix4(mtx(0, ym + 0.013, zm, th, 0, 0));
      list.push(g);
    };
    const ledgerCover = [], ledgerPages = [];
    openLedger(ledgerCover, ledgerPages, 0.5, 0.36);
    onSlope(cover, stripAttrs(ledgerCover), -W / 4, 0.02, 0.04);
    onSlope(paper, stripAttrs(ledgerPages), -W / 4, 0.02, 0.04);
    if (W > 1.4) {
      const c2 = [], p2 = [];
      openLedger(c2, p2, 0.46, 0.34, 0.05);
      onSlope(cover, stripAttrs(c2), W / 4, 0.0, -0.05);
      onSlope(paper, stripAttrs(p2), W / 4, 0.0, -0.05);
    }
    for (const [x, z, r] of [[0.02, 0.06, 0.2], [W / 2 - 0.24, 0.08, -0.15]]) {
      const s = new THREE.PlaneGeometry(0.21, 0.29); s.rotateX(-Math.PI / 2); s.translate(0, 0.002, 0);
      onSlope(sheets, s, x, z, r);
    }
    inkwellQuill(glass, brass, quill, -0.12, back + 0.025, -D / 2 + 0.08);
    if (W > 1.4) inkwellQuill(glass, brass, quill, W / 2 - 0.3, back + 0.025, -D / 2 + 0.08);
    return { wood: stripAttrs(wood), top: stripAttrs(top), paper: stripAttrs(paper), sheets: stripAttrs(sheets), cover: stripAttrs(cover), glass: stripAttrs(glass), brass: stripAttrs(brass), quill: stripAttrs(quill), h: back + 0.025, D };
  });
}

export function clerkDesk(ctx, x, z, ry, { w = 2.0 } = {}) {
  const m = materials();
  const g = clerkDeskGeometry(w);
  const M = mtx(x, 0, z, 0, ry, 0);
  ctx.b.add(g.wood, m.darkWood, M);
  ctx.b.add(g.top, m.blackWood, M);
  ctx.b.add(g.paper, m.ledgerPaper, M);
  ctx.b.add(g.sheets, m.letterPaper, M);
  ctx.b.add(g.cover, m.leather, M);
  ctx.b.add(g.glass, m.inkGlass, M);
  ctx.b.add(g.brass, m.brass, M);
  ctx.b.add(g.quill, m.bone, M);
  const c = Math.cos(ry), s = Math.sin(ry);
  const hw = Math.abs(c) * w / 2 + Math.abs(s) * g.D / 2, hd = Math.abs(s) * w / 2 + Math.abs(c) * g.D / 2;
  addCollider(x - hw, z - hd, x + hw, z + hd, { tall: false });
  // a candle on the back shelf
  const lx = 0.12, lz = -g.D / 2 + 0.08;
  candle(ctx, x + lx * c + lz * s, g.h, z - lx * s + lz * c, { tall: 0.16 });
  return { top: g.h };
}

// A cartonnier: a cupboard base and, above, a grid of pigeonholes holding
// leather document boxes with brass label plates and ring pulls, tied
// bundles and rolled papers, a few boxes drawn out, a few holes empty.
function cartonnierGeometry(W, H, cols, rows, seed) {
  return P(`cartonnier-${W}-${H}-${cols}-${rows}-${seed}`, () => {
    const wood = [], boxA = [], boxB = [], brass = [], paper = [], ribbon = [], dark = [], rolls = [];
    const D = 0.46, t = 0.022;
    const r = mulberry32(seed);
    // base cupboard
    at(wood, rbox(W + 0.04, 0.1, D + 0.04), 0, 0.05, 0);
    at(wood, rbox(W, 0.78, D, 0.01), 0, 0.49, 0);
    for (const sx of [-1, 1]) {
      at(wood, rbox(W / 2 - 0.05, 0.66, 0.02, 0.008), sx * W / 4, 0.49, D / 2 + 0.01);
      at(wood, rbox(W / 2 - 0.15, 0.5, 0.012, 0.01), sx * W / 4, 0.49, D / 2 + 0.024);
      at(brass, rbox(0.025, 0.05, 0.006, 0.002), sx * 0.06, 0.56, D / 2 + 0.023);
    }
    at(wood, rbox(W + 0.05, 0.045, D + 0.05), 0, 0.9, 0);
    // the pigeonhole case
    const y0 = 0.925, y1 = H - 0.12, CH = (y1 - y0) / rows, CW = (W - t) / cols;
    at(dark, new THREE.BoxGeometry(W, y1 - y0, 0.012), 0, (y0 + y1) / 2, -D / 2 + 0.006);
    for (const sx of [-1, 1]) at(wood, rbox(t + 0.01, y1 - y0 + 0.02, D, 0.004), sx * (W / 2 - t / 2), (y0 + y1) / 2, 0);
    for (let i = 0; i <= rows; i++) at(wood, rbox(W, t, D, 0.003), 0, y0 + i * CH, 0);
    for (let j = 1; j < cols; j++) at(wood, rbox(t * 0.8, y1 - y0, D - 0.01, 0.003), -W / 2 + t / 2 + j * CW, (y0 + y1) / 2, -0.005);
    // cornice
    at(wood, rbox(W + 0.06, 0.05, D + 0.05), 0, y1 + 0.035, 0);
    at(wood, rbox(W + 0.1, 0.045, D + 0.08), 0, y1 + 0.08, 0.005);
    at(wood, rbox(W + 0.02, 0.03, 0.02), 0, y1 + 0.005, D / 2 + 0.005);
    // the contents of each hole
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const cx = -W / 2 + t / 2 + (j + 0.5) * CW, cy = y0 + i * CH + t / 2;
      const iw = CW - t, ih = CH - t, k = r();
      if (k < 0.08) continue;
      if (k < 0.2) {
        // tied bundles of papers, stacked
        let y = cy;
        for (let n = 0; n < 3 && y < cy + ih - 0.07; n++) {
          const bh = 0.05 + r() * 0.025, bw = iw * (0.78 + r() * 0.15), off = (r() - 0.5) * 0.02;
          at(paper, rbox(bw, bh, D * 0.8, 0.008), cx + off, y + bh / 2, 0.02 + r() * 0.03, (r() - 0.5) * 0.12);
          at(ribbon, new THREE.BoxGeometry(0.025, bh + 0.004, D * 0.8 + 0.004), cx + off, y + bh / 2, 0.02, 0);
          y += bh + 0.002;
        }
        continue;
      }
      if (k < 0.3) {
        // rolled papers lying in the hole
        for (let n = 0; n < 3; n++) {
          const rr = 0.022 + r() * 0.012, px = cx + (n - 1) * (iw / 3.2), pz = 0.04 + r() * 0.06;
          const roll = at(rolls, rolledSheet(rr, D * (0.85 + r() * 0.3), seed * 13 + i * 31 + j * 7 + n, { turns: 5, seg: 16, rings: 2 }), px, cy, pz, Math.PI / 2);
          const f = roll.userData.flat, band = new THREE.CylinderGeometry(rr + 0.0012, rr + 0.0012, 0.02, 14);
          band.rotateX(Math.PI / 2);
          band.scale(1, f, 1);
          at(ribbon, band, px, cy + rr * f, 0.1);
        }
        continue;
      }
      const pull = k > 0.86 ? 0.06 + r() * 0.1 : r() * 0.012;
      const bw = iw - 0.012, bh = ih - 0.014, bd = D - 0.05;
      const bz = -D / 2 + 0.02 + bd / 2 + pull;
      at(k < 0.6 ? boxA : boxB, rbox(bw, bh, bd, 0.006), cx, cy + bh / 2 + 0.002, bz);
      const fz = bz + bd / 2;
      at(brass, rbox(Math.min(0.085, bw * 0.55), 0.038, 0.004, 0.0015), cx, cy + bh * 0.62, fz + 0.002);
      at(paper, new THREE.PlaneGeometry(Math.min(0.07, bw * 0.45), 0.026), cx, cy + bh * 0.62, fz + 0.0045);
      const ring = new THREE.TorusGeometry(0.014, 0.0025, 4, 12);
      at(brass, ring, cx, cy + bh * 0.3, fz + 0.004);
    }
    return { wood: merged(wood), boxA: merged(boxA), boxB: merged(boxB), brass: merged(brass), paper: merged(paper), ribbon: merged(ribbon), dark: merged(dark), rolls: merged(rolls), D };
  });
}

export function cartonnier(ctx, x, z, ry, { w = 1.7, h = 2.7, cols = 5, rows = 6, seed = 1 } = {}) {
  const m = materials();
  const g = cartonnierGeometry(w, h, cols, rows, seed);
  const M = mtx(x, 0, z, 0, ry, 0);
  addAll(ctx.b, M, [[g.wood, m.darkWood], [g.boxA, m.leather], [g.boxB, m.blackWood], [g.brass, m.brass], [g.paper, m.paper], [g.ribbon, m.redWax], [g.dark, m.void], [g.rolls, m.paperRoll]]);
  const c = Math.cos(ry), s = Math.sin(ry);
  const hw = Math.abs(c) * w / 2 + Math.abs(s) * g.D / 2, hd = Math.abs(s) * w / 2 + Math.abs(c) * g.D / 2;
  addCollider(x - hw, z - hd, x + hw, z + hd);
}

// A sheet rolled on itself, lying along x: an Archimedean spiral of paper
// from a hollow core out to the free edge, which lifts a little off the turn
// beneath; the inner turns telescope out of one end, the roll settles a
// little flat under its own weight, and the cut edge of the paper shows as
// a pale spiral across each open end. Sits on y = 0. UVs for paperRoll().
function rolledSheet(rOut, len, seed, { turns = 4, seg = 22, rings = 6 } = {}) {
  const r = mulberry32(seed);
  const ri = rOut * (0.45 + r() * 0.15), pitch = (rOut - ri) / turns, th = Math.min(0.0012, pitch * 0.35);
  const n = Math.ceil(turns * seg) + 1, tele = (0.004 + r() * 0.012) * (r() < 0.5 ? -1 : 1);
  // the free edge lies along the top, where the eye finds the seam
  const a0 = Math.PI / 2 + (r() - 0.5) * 1.4 - turns * Math.PI * 2;
  const ph = r() * 6.28, flat = 0.9 + r() * 0.05, sOut = 1 - 1 / turns;
  const loose = pitch * (0.5 + r() * 0.6), wob = r() * 6.28;
  const pos = [], nor = [], uv = [], idx = [];
  const ring = [];
  for (let i = 0; i < n; i++) {
    const s = i / (n - 1), a = a0 + s * turns * Math.PI * 2;
    const lift = Math.pow(Math.max(0, (s - 0.96) / 0.04), 2) * pitch * 0.6;
    const rad = ri + (rOut - ri) * s + lift + 0.12 * pitch * Math.sin(a * 2 + ph);
    const u = s < sOut ? 0.24 * s / sOut : 0.25 + 0.75 * (s - sOut) / (1 - sOut);
    ring.push({ c: Math.cos(a), sn: Math.sin(a), rad, dx: tele * (1 - s), u });
  }
  const P3 = (p, rad, x) => [x, rOut * flat + rad * p.sn * flat, rad * p.c];
  // the outer turn has loosened towards the ends and swells a little here
  // and there along the roll; the turns inside stay tight
  const swell = (p, v) => {
    const o = Math.max(0, (p.u - 0.25) / 0.75), end = Math.pow(Math.abs(2 * v - 1), 6);
    return o * (loose * end + 0.25 * pitch * Math.sin(v * 9 + wob) * Math.sin(v * Math.PI));
  };
  // the sheet: one surface, both faces shaded
  const R = rings + 1;
  for (const p of ring) {
    for (let k = 0; k < R; k++) {
      const v = k / rings;
      pos.push(...P3(p, p.rad + swell(p, v), (v - 0.5) * len + p.dx));
      nor.push(0, p.sn, p.c);
      uv.push(p.u, v);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < rings; k++) {
      const a = i * R + k, b = a + 1, c = a + R, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  // the cut edge across each open end: a spiral band one paper thick
  for (const e of [-1, 1]) {
    const o = pos.length / 3;
    for (const p of ring) {
      const x = e * len / 2 + p.dx, rad = p.rad + swell(p, e < 0 ? 0 : 1);
      pos.push(...P3(p, rad, x), ...P3(p, rad - th, x));
      nor.push(e, 0, 0, e, 0, 0);
      uv.push(0.6, e < 0 ? 0.004 : 0.996, 0.6, e < 0 ? 0.004 : 0.996);
    }
    for (let i = 0; i < n - 1; i++) {
      const a = o + i * 2, b = a + 1, c = a + 2, d = a + 3;
      if (e > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.userData.flat = flat;
  return g;
}

// A plan chest of six shallow drawers with bail pulls and label frames; on
// top, rolled maps and one spread out under brass weights.
function planChestGeometry(W, D, H) {
  return P(`planChest-${W}-${D}-${H}`, () => {
    const wood = [], top = [], brass = [], paper = [], ribbon = [], map = [], rolls = [];
    at(wood, rbox(W + 0.02, 0.09, D + 0.02), 0, 0.045, 0);
    at(wood, rbox(W, H - 0.13, D, 0.01), 0, 0.09 + (H - 0.13) / 2, 0);
    at(top, rbox(W + 0.06, 0.04, D + 0.06, 0.012), 0, H - 0.02, 0);
    const n = 6, y0 = 0.11, dh = (H - 0.06 - y0) / n;
    for (let i = 0; i < n; i++) {
      const yc = y0 + (i + 0.5) * dh;
      at(wood, rbox(W - 0.05, dh - 0.014, 0.022, 0.005), 0, yc, D / 2 + 0.008);
      for (const sx of [-1, 1]) {
        const px = sx * W * 0.3;
        at(brass, rbox(0.1, 0.01, 0.01, 0.003), px, yc - 0.008, D / 2 + 0.034);
        for (const e of [-1, 1]) at(brass, rbox(0.012, 0.022, 0.012, 0.003), px + e * 0.045, yc + 0.002, D / 2 + 0.026);
      }
      at(brass, rbox(0.1, 0.045, 0.004, 0.0015), 0, yc, D / 2 + 0.021);
      at(paper, new THREE.PlaneGeometry(0.085, 0.032), 0, yc, D / 2 + 0.0235);
    }
    // a map spread on the top, held by four brass weights
    // it was rolled along its length and wants to roll up again: the long
    // edges lift between the weights at the corners, the short ones less
    const sheet = new THREE.PlaneGeometry(0.9, 0.5, 36, 20);
    sheet.rotateX(-Math.PI / 2);
    {
      const p = sheet.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const sx = p.getX(i), sz = p.getZ(i);
        const free = Math.pow(Math.sin(Math.PI * (sx + 0.45) / 0.9), 1.4);
        const e = 0.25 - Math.abs(sz), lip = Math.max(0, 0.11 - e);
        const ends = Math.max(0, 0.05 - (0.45 - Math.abs(sx))) * Math.pow(Math.sin(Math.PI * (sz + 0.25) / 0.5), 1.4);
        const y = 2.6 * lip * lip * free * (sz < 0 ? 0.8 : 1) + 3 * ends * ends + 0.0015 * Math.sin(sx * 17 + sz * 9) * free;
        p.setY(i, y);
        // what lifts is drawn in a little from the edge
        p.setZ(i, sz - Math.sign(sz) * 1.6 * lip * lip * lip * free * 4);
      }
      sheet.computeVertexNormals();
    }
    at(map, sheet, -0.12, H + 0.002, 0.08, 0.06);
    for (const [wx, wz] of [[-0.52, -0.13], [0.3, -0.14], [-0.55, 0.3], [0.28, 0.32]]) {
      at(brass, new THREE.LatheGeometry([[0, 0], [0.028, 0], [0.03, 0.01], [0.022, 0.03], [0.01, 0.05], [0.014, 0.058], [0, 0.062]].map(([r, h]) => new THREE.Vector2(r, h)), 12), wx, H, wz);
    }
    // rolled maps along the back
    const r = mulberry32(5);
    for (let i = 0; i < 4; i++) {
      const rr = 0.03 + r() * 0.015, len = 0.8 + r() * 0.35;
      // the fourth lies in the saddle between two of the others
      const y = H + (i === 3 ? 0.055 : 0), z = -D / 2 + 0.08 + (i % 3) * 0.075 + (i === 3 ? 0.037 : 0);
      const rx = 0.05 + (r() - 0.5) * 0.2, ry = (r() - 0.5) * 0.15;
      const roll = at(rolls, rolledSheet(rr, len, 11 + i * 7, { turns: 7 + i % 2 }), rx, y, z, ry);
      // a tape tied round it, off-centre
      const f = roll.userData.flat, band = new THREE.CylinderGeometry(rr + 0.0012, rr + 0.0012, 0.022, 18);
      band.rotateZ(Math.PI / 2);
      band.scale(1, f, 1);
      at(ribbon, band, rx + Math.cos(ry) * len * 0.18, y + rr * f, z - Math.sin(ry) * len * 0.18, ry);
    }
    return { wood: stripAttrs(wood), top: stripAttrs(top), brass: stripAttrs(brass), paper: stripAttrs(paper), ribbon: stripAttrs(ribbon), map: stripAttrs(map), rolls: stripAttrs(rolls) };
  });
}

export function planChest(ctx, x, z, ry, { w = 1.5, d = 0.95, h = 0.9 } = {}) {
  const m = materials();
  const g = planChestGeometry(w, d, h);
  const M = mtx(x, 0, z, 0, ry, 0);
  ctx.b.add(g.wood, m.darkWood, M);
  ctx.b.add(g.top, m.blackWood, M);
  ctx.b.add(g.brass, m.brass, M);
  ctx.b.add(g.paper, m.paper, M);
  ctx.b.add(g.ribbon, m.redWax, M);
  ctx.b.add(g.map, m.mapSheet, M);
  ctx.b.add(g.rolls, m.paperRoll, M);
  const c = Math.cos(ry), s = Math.sin(ry);
  const hw = Math.abs(c) * w / 2 + Math.abs(s) * d / 2, hd = Math.abs(s) * w / 2 + Math.abs(c) * d / 2;
  addCollider(x - hw, z - hd, x + hw, z + hd, { tall: false });
}

// Tied bundles and ledgers stacked on the floor, and a few loose sheets.
export function paperStack(ctx, x, z, ry, { n = 5, seed = 1, sheets = 3 } = {}) {
  const m = materials();
  const g = P(`paperStack-${n}-${seed}-${sheets}`, () => {
    const paper = [], ribbon = [], cover = [], sheets = [];
    const r = mulberry32(seed);
    let y = 0;
    for (let i = 0; i < n; i++) {
      const ledger = r() < 0.4;
      const w = 0.3 + r() * 0.08, d = 0.22 + r() * 0.08, h = ledger ? 0.06 + r() * 0.02 : 0.07 + r() * 0.05;
      const ox = (r() - 0.5) * 0.05, oz = (r() - 0.5) * 0.05, rot = (r() - 0.5) * 0.5;
      if (ledger) {
        at(cover, rbox(w, h, d, 0.008), ox, y + h / 2, oz, rot);
        at(paper, new THREE.BoxGeometry(w - 0.012, h - 0.014, d - 0.006), ox + 0.004 * Math.cos(rot), y + h / 2, oz, rot);
      } else {
        at(paper, rbox(w, h, d, 0.01), ox, y + h / 2, oz, rot);
        at(ribbon, new THREE.BoxGeometry(0.02, h + 0.004, d + 0.004), ox, y + h / 2, oz, rot);
        at(ribbon, new THREE.BoxGeometry(w + 0.004, h + 0.004, 0.02), ox, y + h / 2, oz, rot);
      }
      y += h;
    }
    for (let i = 0; i < sheets; i++) {
      const s = new THREE.PlaneGeometry(0.21, 0.29);
      s.rotateX(-Math.PI / 2);
      const a = r() * Math.PI * 2, rad = 0.3 + r() * 0.35;
      at(sheets, s, Math.cos(a) * rad, 0.002 + i * 0.001, Math.sin(a) * rad, r() * Math.PI);
    }
    return { paper: merged(paper), ribbon: merged(ribbon), cover: merged(cover), sheets: merged(sheets) };
  });
  const M = mtx(x, 0, z, 0, ry, 0);
  addAll(ctx.b, M, [[g.paper, m.paper], [g.ribbon, m.redWax], [g.cover, m.leather], [g.sheets, m.letterPaper]]);
  addCollider(x - 0.22, z - 0.22, x + 0.22, z + 0.22, { tall: false });
}

// ---------------------------------------------------------------- the front doors
// The great doorway of the foyer, built against the wall in its own frame
// (wall face at z = 0, the room towards +z): a black-marble doorcase cut
// with an arched opening, a gilt-beaded architrave following the arch, a
// sunburst fanlight over a transom, reeded pilasters on pedestals with gilt
// capitals, an entablature with an inscribed frieze under a cornice, an Eye
// on the keystone, and the doors barred with an oak beam in iron staples.
export const DOORWAY = { W: 1.64, Hd: 4.8, D: 0.28 };
function grandDoorwayGeometry() {
  return P('grandDoorway', () => {
    const stone = [], gilt = [], wood = [], iron = [], glass = [], brass = [], ins = [], eye = [];
    const { W, Hd, D } = DOORWAY;
    const OUT = 2.0, TOP = Hd + W + 0.31;
    const put = (list, g, x, y, z, rz = 0) => { g.applyMatrix4(mtx(x, y, z, 0, 0, rz)); list.push(g); return g; };
    const rb = (w, h, d, r = 0.01) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
    // the doorcase
    const o = new THREE.Shape();
    o.moveTo(-OUT, 0); o.lineTo(-W, 0); o.lineTo(-W, Hd);
    o.absarc(0, Hd, W, Math.PI, 0, true);
    o.lineTo(W, 0); o.lineTo(OUT, 0); o.lineTo(OUT, TOP); o.lineTo(-OUT, TOP); o.closePath();
    // its face in marble; the reveals, seen edge-on, in matte oak (polished
    // stone at that grazing angle mirrors every candle as a hard white line)
    const slab = new THREE.ExtrudeGeometry(o, { depth: D, bevelEnabled: false, curveSegments: 48 });
    for (const [gi, list] of [[0, stone], [1, wood]]) {
      const grp = slab.groups[gi], part = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv']) {
        const a = slab.attributes[name];
        part.setAttribute(name, new THREE.BufferAttribute(a.array.slice(grp.start * a.itemSize, (grp.start + grp.count) * a.itemSize), a.itemSize));
      }
      list.push(part);
    }
    // the architrave and its gilt bead, up one jamb, round the arch, down the other
    const path = [V(-W, 0, D), V(-W, Hd, D)];
    for (let i = 1; i < 32; i++) { const a = Math.PI - (i / 32) * Math.PI; path.push(V(Math.cos(a) * W, Hd + Math.sin(a) * W, D)); }
    path.push(V(W, Hd, D), V(W, 0, D));
    const n = V(0, 0, 1), side = sideToward(path, n, V(-3, 2, D));
    stone.push(sweep(PROFILES.architrave.map(([a, c]) => [a * 1.25, c * 1.25]), path, { up: n, side }));
    gilt.push(sweep([[0, 0.055], [0, 0.07], [0.008, 0.08], [0.018, 0.074], [0.022, 0.06]], path, { up: n, side }));
    // transom and fanlight: glass, a gilt fan at the hub, radiating bars
    put(stone, rb(2 * W, 0.2, 0.24), 0, Hd - 0.1, 0.14);
    for (const y of [Hd - 0.19, Hd - 0.01]) put(gilt, rb(2 * W, 0.018, 0.02, 0.006), 0, y, 0.262);
    put(glass, new THREE.CircleGeometry(W, 48, 0, Math.PI), 0, Hd, 0.05);
    const hub = new THREE.CircleGeometry(0.36, 24, 0, Math.PI);
    put(gilt, hub, 0, Hd, 0.075);
    for (let k = 1; k <= 9; k++) {
      const a = (k / 10) * Math.PI, r0 = 0.36, r1 = W, len = r1 - r0;
      const bar = rb(len, 0.036, 0.05, 0.008);
      bar.translate(r0 + len / 2, 0, 0);
      put(wood, bar, 0, Hd, 0.08, a);
    }
    put(gilt, new THREE.TorusGeometry(0.37, 0.022, 6, 24, Math.PI), 0, Hd, 0.085);
    put(wood, new THREE.TorusGeometry(W - 0.03, 0.03, 6, 48, Math.PI), 0, Hd, 0.08);
    put(wood, new THREE.TorusGeometry(W * 0.68, 0.016, 6, 40, Math.PI), 0, Hd, 0.08);
    // reeded pilasters on pedestals, gilt capitals with small volutes
    for (const sx of [-1, 1]) {
      const x = sx * 2.32;
      put(stone, rb(0.68, 0.14, 0.52), x, 0.07, 0.26);
      put(stone, rb(0.6, 0.38, 0.46), x, 0.33, 0.23);
      put(stone, rb(0.68, 0.08, 0.52), x, 0.56, 0.26);
      put(gilt, rb(0.62, 0.02, 0.47, 0.006), x, 0.51, 0.235);
      const sh0 = 0.6, sh1 = 6.4;
      put(stone, rb(0.5, sh1 - sh0, 0.4, 0.008), x, (sh0 + sh1) / 2, 0.2);
      for (let i = -2; i <= 2; i++) {
        const reed = new THREE.CylinderGeometry(0.024, 0.024, sh1 - sh0 - 0.5, 10, 1, false, -Math.PI / 2, Math.PI);
        put(stone, reed, x + i * 0.085, (sh0 + sh1) / 2, 0.4);
      }
      put(gilt, rb(0.54, 0.035, 0.43, 0.01), x, sh1 + 0.02, 0.215);
      put(gilt, rb(0.6, 0.16, 0.46, 0.02), x, sh1 + 0.13, 0.23);
      for (const vx of [-1, 1]) put(gilt, new THREE.TorusGeometry(0.055, 0.02, 6, 18), x + vx * 0.24, sh1 + 0.14, 0.47);
      put(stone, rb(0.66, 0.07, 0.52), x, sh1 + 0.245, 0.26);
    }
    // the entablature: architrave band, inscribed frieze, cornice
    const E0 = 6.8;
    put(stone, rb(5.3, 0.2, 0.44), 0, E0 + 0.1, 0.22);
    put(gilt, rb(5.3, 0.02, 0.02, 0.006), 0, E0 + 0.19, 0.445);
    put(stone, rb(5.16, 0.32, 0.38), 0, E0 + 0.36, 0.19);
    const fr = new THREE.PlaneGeometry(3.6, 0.2);
    put(ins, fr, 0, E0 + 0.36, 0.381);
    const cy = E0 + 0.52 + 0.33;
    const cpath = [V(-2.65, cy, 0), V(-2.65, cy, 0.4), V(2.65, cy, 0.4), V(2.65, cy, 0)];
    stone.push(sweep(PROFILES.cornice.map(([a, c]) => [a * 0.5, c * 0.5]), cpath, { up: V(0, 1, 0), side: sideToward(cpath, V(0, 1, 0), V(-5, cy, 0.2)) }));
    // the keystone, bearing the Eye
    const k = new THREE.Shape();
    k.moveTo(-0.17, 0); k.lineTo(0.17, 0); k.lineTo(0.25, 0.62); k.lineTo(-0.25, 0.62); k.closePath();
    const kg = new THREE.ExtrudeGeometry(k, { depth: D + 0.2, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 });
    put(stone, kg, 0, Hd + W - 0.08, 0);
    put(eye, new THREE.PlaneGeometry(0.3, 0.3), 0, Hd + W + 0.24, D + 0.2 + 0.018);
    // the bar: an oak beam housed in the jambs and dropped into iron staples
    put(wood, rb(3.9, 0.2, 0.15, 0.025), 0, 2.2, 0.245);
    for (const x of [-0.95, 0.95]) {
      put(iron, rb(0.13, 0.035, 0.2, 0.006), x, 2.085, 0.25);
      put(iron, rb(0.13, 0.26, 0.022, 0.006), x, 2.2, 0.335);
      for (const by of [2.12, 2.28]) put(iron, new THREE.SphereGeometry(0.012, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), x, by, 0.346);
    }
    // ring pulls on chased roses
    for (const x of [-0.26, 0.26]) {
      const rose = new THREE.LatheGeometry([[0, 0.035], [0.07, 0.035], [0.075, 0.025], [0.06, 0.015], [0.03, 0.008], [0.012, 0], [0, 0]].map(([r, h]) => new THREE.Vector2(r, h)), 20);
      rose.rotateX(Math.PI / 2);
      put(brass, rose, x, 1.55, 0.16);
      put(brass, new THREE.TorusGeometry(0.1, 0.014, 8, 24), x, 1.45, 0.205);
    }
    return { stone: stripAttrs(stone), gilt: stripAttrs(gilt), wood: stripAttrs(wood), iron: stripAttrs(iron), glass: stripAttrs(glass), brass: stripAttrs(brass), ins: ins[0], eye: eye[0], crown: E0 + 0.85 };
  });
}

export function grandDoorway(ctx, x, z, ry) {
  const m = materials();
  const g = grandDoorwayGeometry();
  const M = mtx(x, 0, z, 0, ry, 0);
  ctx.b.add(g.stone, m.marbleHoned, M);
  ctx.b.add(g.gilt, m.oldGold, M);
  ctx.b.add(g.wood, m.blackWood, M);
  ctx.b.add(g.iron, m.iron, M);
  ctx.b.add(g.glass, m.windowGlass, M);
  ctx.b.add(g.brass, m.brass, M);
  ctx.b.add(g.ins, m.inscription, M);
  ctx.b.add(g.eye, m.eyeGold, M);
  return g.crown;
}

// The reredos behind the sanctum's altar: a predella; four fluted columns of
// black marble on gilt bases, with gilt Corinthian capitals; an entablature
// whose frieze is lettered in gold; and between the inner pair a
// round-headed niche lined in crimson, where a black obelisk capped in gold
// bears the Eye. Flaming urns crown the outer columns. Local frame: the wall
// face is z = 0, the room toward +z.
const REREDOS = { W: 6.2, PD: 1.45, E0: 4.5, depth: 0.66 };
function reredosGeometry() {
  return P('reredos', () => {
    const stone = [], gilt = [], red = [], ins = [], eye = [], honed = [];
    const { W, PD, E0 } = REREDOS;
    const put = (list, g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(mtx(x, y, z, rx, ry, rz)); list.push(g); return g; };
    const rb = (w, h, d, r = 0.012) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
    const lathe = (prof, segs = 32) => new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), segs);
    const N = V(0, 0, 1);
    // the predella, moulded at foot and head
    put(stone, rb(W + 0.1, 0.14, 0.66), 0, 0.07, 0.33);
    put(stone, rb(W, PD - 0.24, 0.58), 0, 0.14 + (PD - 0.24) / 2, 0.29);
    put(gilt, rb(W + 0.02, 0.018, 0.6, 0.006), 0, PD - 0.115, 0.3);
    put(stone, rb(W + 0.12, 0.1, 0.66), 0, PD - 0.05, 0.33);
    // the back panel, the niche cut through it
    const NW = 1.0, SPR = 3.2, PANEL_D = 0.2;
    const CI = 1.6, CO = 2.5; // inner and outer columns
    const outer = new THREE.Shape();
    outer.moveTo(-W / 2 + 0.1, PD); outer.lineTo(W / 2 - 0.1, PD); outer.lineTo(W / 2 - 0.1, E0); outer.lineTo(-W / 2 + 0.1, E0); outer.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-NW, PD + 0.04); hole.lineTo(-NW, SPR); hole.absarc(0, SPR, NW, Math.PI, 0, true); hole.lineTo(NW, PD + 0.04); hole.closePath();
    outer.holes.push(hole);
    stone.push(new THREE.ExtrudeGeometry(outer, { depth: PANEL_D, bevelEnabled: false, curveSegments: 40 }));
    // crimson lining at the back of the niche
    const lining = new THREE.Shape();
    lining.moveTo(-NW, PD + 0.04); lining.lineTo(-NW, SPR); lining.absarc(0, SPR, NW, Math.PI, 0, true); lining.lineTo(NW, PD + 0.04); lining.closePath();
    put(red, new THREE.ShapeGeometry(lining, 40), 0, 0, 0.02);
    // a gilt moulding round the niche, and a keystone
    const arch = [V(-NW, PD + 0.04, PANEL_D), V(-NW, SPR, PANEL_D)];
    for (let i = 1; i < 32; i++) { const a = Math.PI - (i / 32) * Math.PI; arch.push(V(Math.cos(a) * NW, SPR + Math.sin(a) * NW, PANEL_D)); }
    arch.push(V(NW, SPR, PANEL_D), V(NW, PD + 0.04, PANEL_D));
    gilt.push(sweep(PROFILES.frame.map(([a, c]) => [a * 1.3, c * 1.3]), arch, { up: N, side: sideToward(arch, N, V(-3, 2, PANEL_D)) }));
    const ks = new THREE.Shape();
    ks.moveTo(-0.09, 0); ks.lineTo(0.09, 0); ks.lineTo(0.13, 0.26); ks.lineTo(-0.13, 0.26); ks.closePath();
    put(stone, new THREE.ExtrudeGeometry(ks, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 }), 0, SPR + NW - 0.06, PANEL_D);
    // the side bays: crimson panels in gilt frames
    for (const sx of [-1, 1]) {
      const cx = sx * (CI + CO) / 2, hw = 0.2, y0 = PD + 0.3, y1 = E0 - 0.4;
      put(red, new THREE.PlaneGeometry(hw * 2, y1 - y0), cx, (y0 + y1) / 2, PANEL_D + 0.004);
      const rect = [V(cx - hw, y0, PANEL_D), V(cx + hw, y0, PANEL_D), V(cx + hw, y1, PANEL_D), V(cx - hw, y1, PANEL_D)];
      gilt.push(sweep(PROFILES.frame, rect, { up: N, closed: true, side: sideToward(rect, N, V(cx, -5, PANEL_D)) }));
      // a gilt rosette above each
      put(gilt, lathe([[0, 0.03], [0.05, 0.025], [0.07, 0.012], [0.075, 0], [0, 0]], 20).rotateX(Math.PI / 2), cx, y1 + 0.17, PANEL_D);
    }
    // columns
    const R = 0.165, CZ = 0.42;
    const shaft = (() => {
      const h = E0 - 0.3 - (PD + 0.16);
      const g = new THREE.CylinderGeometry(R * 0.9, R, h, 144, 6, true);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i), y = p.getY(i);
        const a = Math.atan2(x, z);
        const f = ((a / (Math.PI * 2)) * 24 + 1000) % 1;
        // concave flutes between narrow fillets, stopped short of each end
        const ends = Math.min(1, (h / 2 - Math.abs(y)) / 0.12);
        const k = 1 - 0.07 * Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (f - 0.12) / 0.76))))) * Math.max(0, ends);
        p.setX(i, x * k); p.setZ(i, z * k);
      }
      g.computeVertexNormals();
      g.translate(0, PD + 0.16 + h / 2, 0);
      return g;
    })();
    const base = lathe([[0, 0], [R * 1.45, 0], [R * 1.45, 0.025], [R * 1.38, 0.04], [R * 1.3, 0.055], [R * 1.18, 0.065], [R * 1.12, 0.08], [R * 1.18, 0.095], [R * 1.12, 0.11], [R * 1.02, 0.12], [R, 0.135], [0, 0.135]]);
    const bell = lathe([[0, 0], [R * 0.95, 0], [R * 1.0, 0.012], [R * 0.95, 0.025], [R * 0.92, 0.04], [R * 0.98, 0.12], [R * 1.12, 0.2], [R * 1.28, 0.24], [0, 0.24]]);
    for (const sx of [-1, 1]) {
      for (const cx of [sx * CI, sx * CO]) {
        put(stone, rb(R * 3.0, 0.06, R * 3.0, 0.008), cx, PD + 0.03, CZ);
        put(gilt, base.clone(), cx, PD + 0.03, CZ);
        put(stone, shaft.clone(), cx, 0, CZ);
        put(gilt, new THREE.TorusGeometry(R * 0.92, 0.012, 6, 32).rotateX(Math.PI / 2), cx, E0 - 0.31, CZ);
        put(gilt, bell.clone(), cx, E0 - 0.3, CZ);
        // two rows of acanthus leaves curling out from the bell
        for (let row = 0; row < 2; row++) {
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2 + (row ? Math.PI / 8 : 0);
            const lh = row ? 0.17 : 0.12, lw = row ? 0.08 : 0.09;
            const leaf = new THREE.PlaneGeometry(lw, lh, 2, 5);
            const lp = leaf.attributes.position;
            for (let i = 0; i < lp.count; i++) {
              const t = (lp.getY(i) + lh / 2) / lh, u = lp.getX(i) / (lw / 2);
              lp.setZ(i, 0.045 * t * t * t - 0.012 * u * u + 0.004 * Math.sin(u * 6));
              lp.setX(i, lp.getX(i) * (1 - 0.35 * t * t));
            }
            leaf.computeVertexNormals();
            leaf.translate(0, lh / 2, R * (row ? 0.96 : 1.02));
            leaf.rotateY(a);
            put(gilt, leaf, cx, E0 - 0.28, CZ);
          }
        }
        // corner volutes under the abacus
        for (let k = 0; k < 4; k++) {
          const a = Math.PI / 4 + (k * Math.PI) / 2;
          put(gilt, new THREE.TorusGeometry(0.028, 0.011, 6, 14), cx + Math.sin(a) * R * 1.32, E0 - 0.1, CZ + Math.cos(a) * R * 1.32, 0, a + Math.PI / 2, 0);
        }
        put(gilt, rb(R * 2.9, 0.055, R * 2.9, 0.01), cx, E0 - 0.035, CZ);
      }
    }
    // the entablature
    put(stone, rb(W + 0.06, 0.16, 0.6), 0, E0 + 0.08, 0.3);
    put(gilt, rb(W + 0.07, 0.016, 0.605, 0.005), 0, E0 + 0.165, 0.3);
    put(stone, rb(W - 0.04, 0.24, 0.52), 0, E0 + 0.29, 0.26);
    put(ins, new THREE.PlaneGeometry(3.4, 0.19), 0, E0 + 0.29, 0.523);
    put(stone, rb(W - 0.04, 0.32, 0.52), 0, E0 + 0.56, 0.26);
    const cy = E0 + 0.72;
    const cpath = [V(-W / 2, cy, 0), V(-W / 2, cy, 0.52), V(W / 2, cy, 0.52), V(W / 2, cy, 0)];
    stone.push(sweep(PROFILES.cornice.map(([a, c]) => [a * 0.42, c * 0.42]), cpath, { up: V(0, 1, 0), side: sideToward(cpath, V(0, 1, 0), V(-5, cy, 0.2)) }));
    // flaming urns over the outer columns
    const urn = lathe([[0, 0], [0.11, 0], [0.11, 0.025], [0.06, 0.05], [0.045, 0.1], [0.1, 0.16], [0.14, 0.23], [0.135, 0.3], [0.09, 0.34], [0.11, 0.36], [0.11, 0.38], [0, 0.38]]);
    const flame = (() => {
      const g = lathe([[0, 0], [0.08, 0], [0.09, 0.06], [0.07, 0.14], [0.04, 0.24], [0.015, 0.32], [0, 0.36]], 40);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const a = Math.atan2(x, z) + y * 5;
        const k = 1 + 0.35 * Math.sin(a * 5) * Math.min(1, y / 0.12);
        p.setXYZ(i, Math.sin(a) * Math.hypot(x, z) * k, y, Math.cos(a) * Math.hypot(x, z) * k);
      }
      g.computeVertexNormals();
      return g;
    })();
    for (const sx of [-1, 1]) {
      put(stone, rb(0.4, 0.12, 0.4), sx * CO, cy + 0.06, CZ);
      put(gilt, urn.clone().scale(1.15, 1.15, 1.15), sx * CO, cy + 0.12, CZ);
      put(gilt, flame.clone().scale(1.15, 1.15, 1.15), sx * CO, cy + 0.12 + 0.38 * 1.15, CZ);
    }
    // the obelisk in the niche, on a pedestal, capped in gold
    const OZ = 0.3;
    put(stone, rb(0.66, 0.08, 0.5), 0, PD + 0.04 + 0.04, OZ);
    put(stone, rb(0.58, 0.22, 0.44), 0, PD + 0.08 + 0.11, OZ);
    put(gilt, rb(0.6, 0.016, 0.46, 0.005), 0, PD + 0.3, OZ);
    put(stone, rb(0.62, 0.06, 0.48), 0, PD + 0.33, OZ);
    const ob0 = PD + 0.36, obH = 2.05, hw0 = 0.2, hw1 = 0.125;
    const ob = new THREE.CylinderGeometry(hw1 * Math.SQRT2, hw0 * Math.SQRT2, obH, 4, 1, false, Math.PI / 4).toNonIndexed();
    ob.computeVertexNormals();
    put(honed, ob, 0, ob0 + obH / 2, OZ);
    const py = new THREE.ConeGeometry(hw1 * Math.SQRT2, 0.24, 4, 1, false, Math.PI / 4).toNonIndexed();
    py.computeVertexNormals();
    put(gilt, py, 0, ob0 + obH + 0.12, OZ);
    // gilt bands and the Eye on its face
    put(gilt, rb(hw0 * 2 + 0.012, 0.03, hw0 * 2 + 0.012, 0.004), 0, ob0 + 0.015, OZ);
    put(eye, new THREE.PlaneGeometry(0.2, 0.2), 0, ob0 + obH - 0.36, OZ + (hw1 + (hw0 - hw1) * 0.22) + 0.006, -Math.atan((hw0 - hw1) / obH));
    return {
      stone: stripAttrs(stone), gilt: stripAttrs(gilt), red: stripAttrs(red), honed: stripAttrs(honed), ins: ins[0], eye: eye[0],
    };
  });
}

export function reredos(ctx, x, z, ry = 0) {
  const m = materials();
  const g = reredosGeometry();
  const M = mtx(x, 0, z, 0, ry, 0);
  ctx.b.add(g.stone, m.marbleBlack, M);
  ctx.b.add(g.gilt, m.oldGold, M);
  ctx.b.add(g.red, m.velvet, M);
  ctx.b.add(g.honed, m.marbleHoned, M);
  ctx.b.add(g.ins, m.inscriptionOrdo, M);
  ctx.b.add(g.eye, m.eyeGold, M);
  const { W, depth } = REREDOS;
  addCollider(x - W / 2 - 0.1, z, x + W / 2 + 0.1, z + depth);
  return REREDOS;
}

// A cowled guardian carved in aged marble: a robed figure's own geometry
// turned to stone, hands clasped, standing for ever on its plinth.
export function statueFigure(ctx, x, y, z, ry, scale = 1.3) {
  const m = materials();
  const c = createCharacter({ build: 'robe', headwear: 'hood', mask: 'volto', arms: true });
  c.root.position.set(x, y, z);
  c.root.rotation.y = ry;
  c.root.scale.setScalar(scale);
  // carved in one piece with its plinth: no soft shadow pooled at its feet
  c.blob.removeFromParent();
  c.root.traverse((o) => {
    if (o.isMesh) { o.material = m.limestone; o.castShadow = true; o.receiveShadow = true; }
  });
  (ctx.group || ctx).add(c.root);
  return c;
}

// The doors no one in the house opens: a pair of tall leaves in the vault's
// far wall, behind the Ledger, lacquered red and each bearing a five-spoked
// gilt wheel, under a black marble doorcase whose frieze names the house the
// Order answers to. A brass tithe slot is let into the right leaf. Local
// frame: the wall face is z = 0, the room toward +z.
const WHEEL_DOORS = { W: 1.76, Hd: 2.45, F: 0.2 };
function wheelDoorsGeometry() {
  return P('wheelDoors', () => {
    const stone = [], gilt = [], wood = [], red = [], brass = [], dark = [], ins = [], dec = [];
    const { W, Hd, F } = WHEEL_DOORS;
    const put = (list, g, x, y, z) => { g.translate(x, y, z); list.push(g); return g; };
    const rb = (w, h, d, r = 0.01) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
    // the doorcase: an architrave run up one jamb, over the head and down
    // the other, a gilt bead inside it, then a lettered frieze and a cornice
    const path = [V(-W / 2, 0, 0), V(-W / 2, Hd, 0), V(W / 2, Hd, 0), V(W / 2, 0, 0)];
    const n = V(0, 0, 1), side = sideToward(path, n, V(-3, 1, 0));
    stone.push(sweep(PROFILES.architrave.map(([a, c]) => [a * 1.15, c * 1.5]), path, { up: n, side }));
    gilt.push(sweep([[0, 0.0], [0, 0.03], [0.009, 0.04], [0.019, 0.034], [0.024, 0.02], [0.024, 0]], path.map((p) => p.clone().setZ(0.005)), { up: n, side: -side }));
    const fy = Hd + F + 0.02;
    put(stone, rb(W + 2 * F + 0.1, 0.3, 0.1, 0.01), 0, fy + 0.15, 0.05);
    put(ins, new THREE.PlaneGeometry(W + 0.2, 0.17), 0, fy + 0.15, 0.101);
    put(gilt, rb(W + 2 * F + 0.1, 0.014, 0.014, 0.005), 0, fy + 0.008, 0.1);
    const cy = fy + 0.3 + 0.66 * 0.36;
    const cw = (W + 2 * F + 0.3) / 2;
    const cpath = [V(-cw, cy, 0), V(-cw, cy, 0.17), V(cw, cy, 0.17), V(cw, cy, 0)];
    stone.push(sweep(PROFILES.cornice.map(([a, c]) => [a * 0.26, c * 0.36]), cpath, { up: V(0, 1, 0), side: sideToward(cpath, V(0, 1, 0), V(-5, cy, 0.1)) }));
    // the two leaves, set back in the opening: an ebonised frame of stiles
    // and rails, a raised red field above and below the lock rail, each
    // field ringed with a gilt bead; the wheel on the upper field
    const lw = W / 2 - 0.006, T = 0.06, z0 = 0.002;
    const wheel = wheelGeometry(0.25, { depth: 0.55 });
    for (const s of [-1, 1]) {
      const cx = s * (lw / 2 + 0.003);
      const st = 0.12, top = 0.13, bot = 0.22, lock = [0.86, 1.02];
      put(wood, rb(st, Hd, T, 0.008), cx - lw / 2 + st / 2, Hd / 2, z0 + T / 2);
      put(wood, rb(st, Hd, T, 0.008), cx + lw / 2 - st / 2, Hd / 2, z0 + T / 2);
      put(wood, rb(lw - 2 * st + 0.01, top, T, 0.008), cx, Hd - top / 2, z0 + T / 2);
      put(wood, rb(lw - 2 * st + 0.01, bot, T, 0.008), cx, bot / 2, z0 + T / 2);
      put(wood, rb(lw - 2 * st + 0.01, lock[1] - lock[0], T, 0.008), cx, (lock[0] + lock[1]) / 2, z0 + T / 2);
      const pw = lw - 2 * st;
      for (const [y0, y1] of [[bot, lock[0]], [lock[1], Hd - top]]) {
        const ph = y1 - y0;
        put(red, rb(pw, ph, T * 0.7, 0.004), cx, (y0 + y1) / 2, z0 + T * 0.35);
        // the raised field, bevelled to the frame
        put(red, rb(pw - 0.09, ph - 0.09, 0.03, 0.012), cx, (y0 + y1) / 2, z0 + T * 0.7 + 0.004);
        // gilt bead where the field meets the frame
        for (const yy of [y0 + 0.008, y1 - 0.008]) put(gilt, rb(pw, 0.016, 0.016, 0.006), cx, yy, z0 + T * 0.72);
        for (const xx of [cx - pw / 2 + 0.008, cx + pw / 2 - 0.008]) put(gilt, rb(0.016, ph, 0.016, 0.006), xx, (y0 + y1) / 2, z0 + T * 0.72);
      }
      const wy = (lock[1] + Hd - top) / 2;
      put(gilt, wheel.clone(), cx, wy, z0 + T * 0.7 + 0.026);
      // a ring pull on a gilt rose at the meeting stiles
      const rx = s * 0.09;
      const rose = new THREE.LatheGeometry([[0, 0], [0.012, 0], [0.03, 0.008], [0.06, 0.015], [0.075, 0.025], [0.07, 0.035], [0, 0.035]].map(([r, h]) => new THREE.Vector2(r, h)), 20);
      rose.rotateX(Math.PI / 2);
      // (above the Ledger's pedestal, which stands before the doors)
      put(gilt, rose, rx, 1.46, z0 + T);
      const ring = new THREE.TorusGeometry(0.085, 0.012, 8, 28);
      put(gilt, ring, rx, 1.46 - 0.085, z0 + T + 0.045);
      // the tithe slot: a brass plate on the right leaf's lock rail, lettered DECIMA
      if (s > 0) {
        put(brass, rb(0.3, 0.1, 0.012, 0.004), cx + 0.03, (lock[0] + lock[1]) / 2, z0 + T + 0.006);
        put(dark, rb(0.2, 0.014, 0.004, 0.002), cx + 0.03, (lock[0] + lock[1]) / 2 + 0.012, z0 + T + 0.0125);
        put(dec, new THREE.PlaneGeometry(0.2, 0.026), cx + 0.03, (lock[0] + lock[1]) / 2 - 0.022, z0 + T + 0.0127);
      }
    }
    // the meeting stiles' astragal, and a dark shadow gap behind the leaves
    put(gilt, rb(0.022, Hd - 0.04, 0.02, 0.008), 0, Hd / 2, z0 + T + 0.008);
    put(dark, new THREE.PlaneGeometry(W, Hd), 0, Hd / 2, -0.004);
    return { stone: stripAttrs(stone), gilt: stripAttrs(gilt), wood: stripAttrs(wood), red: stripAttrs(red), brass: stripAttrs(brass), dark: stripAttrs(dark), ins: ins[0], dec: dec[0] };
  });
}

export function wheelDoors(ctx, x, z, ry) {
  const m = materials();
  const g = wheelDoorsGeometry();
  const M = mtx(x, 0, z, 0, ry, 0);
  ctx.b.add(g.stone, m.marbleBlack, M);
  ctx.b.add(g.gilt, m.gold, M);
  ctx.b.add(g.wood, m.blackWood, M);
  ctx.b.add(g.red, m.crestRed, M);
  ctx.b.add(g.brass, m.brass, M);
  ctx.b.add(g.dark, m.fabricDark, M);
  ctx.b.add(g.ins, m.inscriptionRotaldi, M);
  ctx.b.add(g.dec, m.inscriptionDecima, M);
  return WHEEL_DOORS;
}
