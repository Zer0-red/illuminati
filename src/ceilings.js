// Ceilings. The state rooms are coffered: a grid of moulded beams sunk with
// gilt-beaded panels and rosettes, and in the ballroom a painted sky opens
// in the middle of it. The panelled rooms have heavy beamed ceilings, the
// same construction run long. The crypt and the sanctum are vaulted in
// stone: groin vaults (two barrels crossing, the crease between them
// carried on chamfered ribs) springing from the pillars and from corbels
// along the walls.
import * as THREE from 'three';
import { worldBox, mtx, P } from './builder.js';
import { materials } from './materials.js';
import { sweep, sideToward } from './archi.js';
import { paintedSky } from './textures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const DOWN = V(0, -1, 0);

// the stepped, coved moulding round each coffer, hanging `D` below the
// ceiling at the beam and climbing to the sunk field
const cofferProfile = (D) => [
  [0, D], [0.03, D], [0.03, D - 0.035], [0.05, D - 0.05],
  ...Array.from({ length: 7 }, (_, i) => {
    const a = (Math.PI / 2) * (i / 6);
    return [0.05 + 0.13 * (1 - Math.cos(a)), D - 0.05 - (D - 0.17) * Math.sin(a)];
  }).slice(1),
  [0.2, 0.12], [0.22, 0.12], [0.22, 0.03], [0.25, 0],
];
const beadProfile = [[0.22, 0.105], [0.232, 0.1], [0.238, 0.085], [0.232, 0.07], [0.22, 0.065]];

function rosette() {
  return P('rosette', () => {
    const parts = [];
    const boss = new THREE.LatheGeometry([[0, -0.11], [0.05, -0.1], [0.075, -0.07], [0.08, -0.03], [0.07, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 16);
    parts.push(boss);
    for (let ring = 0; ring < 2; ring++) {
      const n = ring ? 12 : 8;
      for (let i = 0; i < n; i++) {
        const leaf = new THREE.SphereGeometry(1, 8, 5);
        const len = ring ? 0.17 : 0.12;
        leaf.scale(len, 0.03, ring ? 0.045 : 0.06);
        leaf.translate(len + (ring ? 0.07 : 0.03), -(ring ? 0.025 : 0.05), 0);
        leaf.rotateY((i / n) * Math.PI * 2 + (ring ? Math.PI / n : 0));
        parts.push(leaf);
      }
    }
    return mergeAll(parts);
  });
}

function boss(r = 0.22) {
  return P('boss' + r, () => {
    const g = new THREE.LatheGeometry([[0, -r * 1.1], [r * 0.45, -r], [r * 0.8, -r * 0.7], [r, -r * 0.3], [r * 0.95, 0], [r * 0.7, r * 0.15], [0, r * 0.15]].map(([a, b]) => new THREE.Vector2(a, b)), 20);
    return g;
  });
}

function mergeAll(parts) {
  const geos = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

// ------------------------------------------------------------ coffers

// A grid of coffers over [x0,x1]x[z0,z1] at height h. `cell` is the target
// size of a coffer along x and z; `panel` optionally reserves a block of
// cells [i0,i1)x[j0,j1) for a painted canvas.
function coffered(ctx, h, x0, x1, z0, z1, { cellX, cellZ, D = 0.42, beamW = 0.36, beamMat, fieldMat, beadMat, rose = true, panel = null }) {
  const b = ctx.b;
  const nx = Math.max(1, Math.round((x1 - x0) / cellX)), nz = Math.max(1, Math.round((z1 - z0) / cellZ));
  const xs = Array.from({ length: nx + 1 }, (_, i) => x0 + ((x1 - x0) * i) / nx);
  const zs = Array.from({ length: nz + 1 }, (_, j) => z0 + ((z1 - z0) * j) / nz);
  const inPanel = (i, j) => panel && i >= panel[0] && i < panel[1] && j >= panel[2] && j < panel[3];
  const prof = cofferProfile(D);
  const hw = beamW / 2;
  // beams: one length per cell edge, unless both its cells are canvas
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j < nz; j++) {
      if (inPanel(i - 1, j) && inPanel(i, j)) continue;
      const len = zs[j + 1] - zs[j] + beamW;
      b.add(worldBox(beamW, D, len, 1), beamMat, mtx(xs[i], h - D / 2, (zs[j] + zs[j + 1]) / 2));
    }
  }
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i < nx; i++) {
      if (inPanel(i, j - 1) && inPanel(i, j)) continue;
      const len = xs[i + 1] - xs[i] - beamW;
      b.add(worldBox(len, D, beamW, 1), beamMat, mtx((xs[i] + xs[i + 1]) / 2, h - D / 2, zs[j]));
    }
  }
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      if (inPanel(i, j)) continue;
      const a0 = xs[i] + hw, a1 = xs[i + 1] - hw, c0 = zs[j] + hw, c1 = zs[j + 1] - hw;
      const pts = [V(a0, h, c0), V(a1, h, c0), V(a1, h, c1), V(a0, h, c1)];
      const mid = V((a0 + a1) / 2, h, (c0 + c1) / 2);
      const side = sideToward(pts, DOWN, mid);
      b.add(sweep(prof, pts, { up: DOWN, closed: true, side }), beamMat);
      if (beadMat) b.add(sweep(beadProfile, pts, { up: DOWN, closed: true, side }), beadMat);
      if (rose) b.add(rosette(), beadMat || beamMat, mtx(mid.x, h, mid.z));
    }
  }
  // gilt fillets along the soffits of the beams
  if (beadMat) {
    const fil = P('fillet', () => new THREE.BoxGeometry(1, 0.012, 0.018));
    for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) {
      if (inPanel(i - 1, j) && inPanel(i, j)) continue;
      for (const s of [-1, 1]) b.add(fil, beadMat, mtx(xs[i] + s * (hw - 0.05), h - D - 0.004, (zs[j] + zs[j + 1]) / 2, 0, Math.PI / 2, 0, zs[j + 1] - zs[j] - beamW + 0.1, 1, 1));
    }
    for (let j = 0; j <= nz; j++) for (let i = 0; i < nx; i++) {
      if (inPanel(i, j - 1) && inPanel(i, j)) continue;
      for (const s of [-1, 1]) b.add(fil, beadMat, mtx((xs[i] + xs[i + 1]) / 2, h - D - 0.004, zs[j] + s * (hw - 0.05), 0, 0, 0, xs[i + 1] - xs[i] - beamW + 0.1, 1, 1));
    }
  }
  // a field of dark plaster above, and the frieze strip round the edge
  b.add(new THREE.PlaneGeometry(x1 - x0, z1 - z0), fieldMat, mtx((x0 + x1) / 2, h - 0.002, (z0 + z1) / 2, Math.PI / 2, 0, 0));
  return { xs, zs };
}

// ------------------------------------------------------------ vaults

// One groin vault over the bay [xa,xb]x[za,zb], springing at `s` and
// rising to `H`. Each of the four triangular cells belongs to one barrel,
// so the groins between them stay crisp.
function groinBay(geos, xa, xb, za, zb, s, H, N = 10) {
  const cx = (xa + xb) / 2, cz = (za + zb) / 2, ax = (xb - xa) / 2, az = (zb - za) / 2, rise = H - s;
  const hA = (dz) => s + rise * Math.sqrt(Math.max(0, 1 - (dz / az) ** 2)); // barrel along x
  const hB = (dx) => s + rise * Math.sqrt(Math.max(0, 1 - (dx / ax) ** 2)); // barrel along z
  const cells = [
    (r, q) => [cx + r * ax, cz + q * r * az, 'A'],
    (r, q) => [cx - r * ax, cz + q * r * az, 'A'],
    (r, q) => [cx + q * r * ax, cz + r * az, 'B'],
    (r, q) => [cx + q * r * ax, cz - r * az, 'B'],
  ];
  for (const f of cells) {
    const pos = [], uv = [], idx = [];
    const M = 2 * N;
    for (let i = 0; i <= N; i++) {
      // bunch rows toward the springing, where the curve turns fastest
      const r = Math.sin((i / N) * Math.PI / 2);
      for (let k = 0; k <= M; k++) {
        const q = -1 + (2 * k) / M;
        const [x, z, which] = f(r, q);
        const y = which === 'A' ? hA(z - cz) : hB(x - cx);
        pos.push(x, Math.min(y, H), z);
        // u along the barrel's axis, v up and round its curve
        if (which === 'A') uv.push(x / 2.5, (y + Math.abs(z - cz)) / 2.5);
        else uv.push(z / 2.5, (y + Math.abs(x - cx)) / 2.5);
      }
    }
    for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) {
      const a = i * (M + 1) + k, c = a + M + 1;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // face down into the room
    const mid = (Math.floor(N / 2) * (M + 1) + N) * 3;
    if (g.attributes.normal.array[mid + 1] > 0) {
      for (let t = 0; t < idx.length; t += 3) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; }
      g.setIndex(idx);
      g.computeVertexNormals();
    }
    geos.push(g);
  }
  return { hA, hB, cx, cz, ax, az };
}

const ribProfile = [[0, -0.085], [0.09, -0.085], [0.15, -0.045], [0.17, 0], [0.15, 0.045], [0.09, 0.085], [0, 0.085]];
const archProfile = [[0, -0.2], [0.14, -0.2], [0.2, -0.14], [0.2, 0.14], [0.14, 0.2], [0, 0.2]];

function arcPath(from, to, height, steps = 22) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const th = (i / steps) * Math.PI;
    const u = (1 - Math.cos(th)) / 2; // dense at the springing
    const p = from.clone().lerp(to, u);
    p.y = height(u);
    pts.push(p);
  }
  return pts;
}

// A vaulted ceiling over a grid of bays. `xs`/`zs` are the bay lines,
// `piers` says whether a pillar stands at an interior crossing.
function vaulted(ctx, xs, zs, s, H, { mat, ribMat, pendant = () => false, bosses = true, eyeBoss = null }) {
  const b = ctx.b;
  const geos = [];
  const edges = new Map();
  const addEdge = (p, q, h) => {
    const k = [p.x, p.z, q.x, q.z].map((v) => v.toFixed(2)).join(',');
    if (!edges.has(k)) edges.set(k, { p, q, h });
  };
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const xa = xs[i], xb = xs[i + 1], za = zs[j], zb = zs[j + 1];
      const v = groinBay(geos, xa, xb, za, zb, s, H - 0.02);
      const rise = H - 0.02 - s;
      // diagonal ribs on the groins
      for (const [p, q] of [[V(xa, 0, za), V(xb, 0, zb)], [V(xb, 0, za), V(xa, 0, zb)]]) {
        const path = arcPath(p, q, (u) => s + rise * Math.sqrt(Math.max(0, 1 - (1 - 2 * u) ** 2)));
        const up = V(-(q.z - p.z), 0, q.x - p.x).normalize();
        b.add(sweep(ribProfile, path, { up, side: sideToward(path, up, V(v.cx, s, v.cz)), caps: true, uv: 0.62 }), ribMat);
      }
      // transverse and wall arches on the four sides
      addEdge(V(xa, 0, za), V(xb, 0, za), rise);
      addEdge(V(xa, 0, zb), V(xb, 0, zb), rise);
      addEdge(V(xa, 0, za), V(xa, 0, zb), rise);
      addEdge(V(xb, 0, za), V(xb, 0, zb), rise);
      if (bosses) {
        const big = eyeBoss && eyeBoss(i, j);
        b.add(boss(big ? 0.42 : 0.2), ribMat, mtx(v.cx, H - 0.02, v.cz));
        // the great boss carries the Eye, gilded, looking down on the circle
        if (big) b.add(new THREE.CircleGeometry(0.4, 32), materials().eyeGold, mtx(v.cx, H - 0.02 - 0.468, v.cz, Math.PI / 2, 0, 0));
      }
    }
  }
  for (const { p, q, h } of edges.values()) {
    const path = arcPath(p, q, (u) => s + h * Math.sqrt(Math.max(0, 1 - (1 - 2 * u) ** 2)));
    const up = V(-(q.z - p.z), 0, q.x - p.x).normalize();
    const mid = p.clone().lerp(q, 0.5).setY(s);
    b.add(sweep(archProfile, path, { up, side: sideToward(path, up, mid), caps: true, uv: 0.62 }), ribMat);
  }
  for (const g of geos) b.add(g, mat);
  // springers: a capital-like corbel wherever ribs land on a wall, a
  // pendant boss where a pillar was left out
  const X0 = xs[0], X1 = xs[xs.length - 1], Z0 = zs[0], Z1 = zs[zs.length - 1];
  for (const x of xs) for (const z of zs) {
    const wall = x === X0 || x === X1 || z === Z0 || z === Z1;
    if (wall) {
      const nx = x === X0 ? 1 : x === X1 ? -1 : 0, nz = z === Z0 ? 1 : z === Z1 ? -1 : 0;
      b.add(P('corbel', () => corbelGeometry()), ribMat, mtx(x + nx * 0.02, s, z + nz * 0.02, 0, Math.atan2(nx || 0.0001, nz || 0.0001), 0));
    } else if (pendant(x, z)) {
      b.add(P('pendant', () => pendantGeometry()), ribMat, mtx(x, s, z));
    }
  }
}

function corbelGeometry() {
  // a moulded bracket, stepping out of the wall under the springing
  const pts = [[0, -0.75], [0.06, -0.72], [0.1, -0.6], [0.16, -0.5], [0.2, -0.34], [0.26, -0.2], [0.3, -0.12], [0.32, 0], [0.34, 0.06], [0, 0.06]];
  const shape = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false });
  g.translate(0, 0, -0.25);
  g.rotateY(-Math.PI / 2); // x (out of the wall) becomes +z
  return g;
}

// A carved pendant boss where the ribs meet in mid-air: an octagonal
// moulded crown, an astragal, a bulb cut into eight leaves curling out at
// their tips, and a small knob and finial.
function pendantGeometry() {
  const prof = [
    [0, 0.1], [0.34, 0.1], [0.34, 0.04], [0.3, 0], [0.31, -0.03], [0.26, -0.06], [0.2, -0.1], [0.17, -0.14], [0.19, -0.165], [0.19, -0.195], [0.15, -0.22],
    [0.16, -0.26], [0.21, -0.32], [0.23, -0.39], [0.21, -0.46], [0.16, -0.51], [0.1, -0.545],
    [0.07, -0.565], [0.09, -0.59], [0.09, -0.615], [0.06, -0.635], [0.05, -0.655], [0.062, -0.685], [0.045, -0.715], [0, -0.735],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(prof, 48);
  const p = g.attributes.position;
  const oct = Math.PI / 4;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(x, z);
    let f = 1;
    if (y > -0.21) {
      // the crown and its mouldings cut octagonal
      const da = ((a % oct) + oct) % oct - oct / 2;
      f = Math.cos(oct / 2) / Math.cos(da);
    } else if (y > -0.55) {
      // eight leaves with a deep groove between, swelling and turning out
      const t = (-0.22 - y) / 0.33;
      const lobe = Math.pow(Math.abs(Math.cos(a * 4)), 0.5);
      f = 0.9 + 0.16 * lobe + 0.12 * lobe * Math.pow(t, 3);
    }
    p.setXYZ(i, x * f, y, z * f);
  }
  g.computeVertexNormals();
  return g;
}

// --------------------------------------------------------- per room

export function buildCeiling(id, R, ctx, t) {
  const m = materials();
  const b = ctx.b;
  const x0 = R.x0 + t, x1 = R.x1 - t, z0 = R.z0 + t, z1 = R.z1 - t;
  const inset = 0.5; // clear of the cornice
  if (id === 'ballroom' || id === 'foyer') {
    const big = id === 'ballroom';
    const { xs, zs } = coffered(ctx, R.h, x0 + inset, x1 - inset, z0 + inset, z1 - inset, {
      cellX: big ? 2.35 : 2.3, cellZ: big ? 2.35 : 2.2, D: big ? 0.48 : 0.42, beamW: 0.38,
      beamMat: m.darkWood, fieldMat: m.cofferField, beadMat: m.oldGold,
      panel: big ? [2, 6, 2, 7] : null,
    });
    // the soffit band between the cornice and the coffers
    for (const [a, c, horiz] of [[x0, z0 + inset, true], [x0, z1 - inset, true], [x0 + inset, z0, false], [x1 - inset, z0, false]]) {
      if (horiz) b.add(worldBox(x1 - x0, 0.06, inset * 2, 1), m.darkWood, mtx((x0 + x1) / 2, R.h - 0.03, a === x0 && c === z0 + inset ? z0 + inset / 2 : z1 - inset / 2));
      else b.add(worldBox(inset * 2, 0.06, z1 - z0, 1), m.darkWood, mtx(a === x0 + inset ? x0 + inset / 2 : x1 - inset / 2, R.h - 0.03, (z0 + z1) / 2));
    }
    if (big) {
      // the painted sky in its deep gilt frame, the chandeliers hung through it
      const pa = xs[2] + 0.19, pb = xs[6] - 0.19, pc = zs[2] + 0.19, pd = zs[7] - 0.19;
      const sky = new THREE.MeshStandardMaterial({ map: paintedSky(), roughness: 0.8, metalness: 0, emissive: 0xffe2b0, emissiveMap: paintedSky(), emissiveIntensity: 0.05 });
      const geo = new THREE.PlaneGeometry(pb - pa, pd - pc);
      b.add(geo, sky, mtx((pa + pb) / 2, R.h - 0.004, (pc + pd) / 2, Math.PI / 2, 0, 0));
      const frame = [[0, 0.48], [0.04, 0.48], [0.04, 0.42], [0.08, 0.38], [0.1, 0.3], [0.16, 0.24], [0.2, 0.2], [0.26, 0.16], [0.3, 0.1], [0.3, 0.04], [0.34, 0]];
      const pts = [V(pa, R.h, pc), V(pb, R.h, pc), V(pb, R.h, pd), V(pa, R.h, pd)];
      b.add(sweep(frame, pts, { up: DOWN, closed: true, side: sideToward(pts, DOWN, V((pa + pb) / 2, R.h, (pc + pd) / 2)) }), m.gold);
    }
    return true;
  }
  if (id === 'library' || id === 'gallery' || id === 'study' || id === 'archive') {
    // beamed: long coffers across the short span
    const alongX = x1 - x0 < z1 - z0;
    const W = alongX ? x1 - x0 : z1 - z0, L = alongX ? z1 - z0 : x1 - x0;
    const cross = W - 2 * inset;
    coffered(ctx, R.h, x0 + inset, x1 - inset, z0 + inset, z1 - inset, {
      cellX: alongX ? cross : 1.7, cellZ: alongX ? 1.7 : cross, D: 0.34, beamW: 0.3,
      beamMat: m.blackWood, fieldMat: m.cofferField, beadMat: id === 'study' ? m.oldGold : null, rose: id === 'study',
    });
    for (const [a, horiz] of [[z0 + inset / 2, true], [z1 - inset / 2, true], [x0 + inset / 2, false], [x1 - inset / 2, false]]) {
      if (horiz) b.add(worldBox(x1 - x0, 0.05, inset, 1), m.blackWood, mtx((x0 + x1) / 2, R.h - 0.025, a));
      else b.add(worldBox(inset, 0.05, z1 - z0, 1), m.blackWood, mtx(a, R.h - 0.025, (z0 + z1) / 2));
    }
    void L;
    return true;
  }
  if (id === 'crypt') {
    vaulted(ctx, [x0, 56, 60, 64, x1], [z0, -42, -38, -34, z1], R.vault, R.h - 0.05, {
      mat: m.stoneWall, ribMat: m.ashlar || m.stoneWall,
      pendant: (x, z) => x === 56 && z === -42,
    });
    return true;
  }
  if (id === 'sanctum') {
    vaulted(ctx, [x0, x1], [z0, -38.5, -35, -31.5, z1], R.vault, R.h - 0.1, {
      mat: m.stoneWall, ribMat: m.ashlar || m.stoneWall, eyeBoss: (i, j) => j === 1,
    });
    return true;
  }
  return false;
}
