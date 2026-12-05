// The Château de Vauclair: room shells, doors, furnishing and navigation.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Batcher, worldBox, worldPlane, mtx, P } from './builder.js';
import { materials, rugMaterial } from './materials.js';
import { addCollider, addOccluder } from './collision.js';
import * as F from './props.js';
import { place as placeModel } from './models.js';
import { skullGeometry, skullGeometryLow, boneMaterial } from './sculpt.js';
import { sweep, sideToward, PROFILES } from './archi.js';
import { buildCeiling } from './ceilings.js';
import { ledgerStone } from './textures.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const WALL_T = 0.3;

// the black-marble bier in the crypt, laid along x (its pall's top at y 0.83)
export const BIER = { x: 56.4, z: -42.6, len: 2.3, wid: 1.0, top: 0.83 };

export const ROOMS = {
  foyer: { name: 'The Grand Foyer', x0: -8, x1: 8, z0: -7, z1: 7, h: 9, floor: 'marble', floorTile: 8 / 3, wall: 'damaskBlack', wainscot: true, fog: 0.03 },
  ballroom: { name: 'The Solstice Ballroom', x0: -10, x1: 10, z0: -29, z1: -7, h: 11, floor: 'marble', floorTile: 8 / 3, wall: 'damaskRed', wainscot: true, fog: 0.026 },
  library: { name: "The Founder's Library", x0: -24, x1: -10, z0: -27, z1: -7, h: 7, floor: 'parquet', floorTile: 3, wall: 'panel', wallTile: 1.6, fog: 0.034 },
  study: { name: "The Baron's Study", x0: -20, x1: -8, z0: -7, z1: 5, h: 5.5, floor: 'parquet', floorTile: 3, wall: 'damaskGreen', wainscot: true, restricted: true, fog: 0.04 },
  gallery: { name: 'The Gallery of Ancestors', x0: 10, x1: 17, z0: -29, z1: -7, h: 7, floor: 'parquet', floorTile: 3, wall: 'damaskRed', wainscot: true, fog: 0.034 },
  archive: { name: 'The Counting House', x0: 8, x1: 20, z0: -7, z1: 5, h: 5.5, floor: 'dalle', floorTile: 3, wall: 'panel', wallTile: 1.6, restricted: true, fog: 0.04 },
  vault: { name: 'The Vault', x0: 20, x1: 24, z0: -4, z1: 2, h: 3.6, floor: 'dalle', floorTile: 3, wall: 'vaultSteel', restricted: true, fog: 0.03 },
  sanctum: { name: 'The Sanctum of the Eye', x0: -7, x1: 7, z0: -45, z1: -29, h: 12, floor: 'bluestone', floorTile: 3, wall: 'stoneWall', wallTile: 4, ceiling: 'stoneWall', vault: 7.2, restricted: true, fog: 0.05, fogColor: 0x0c0204, haze: 1.6, mist: 0.6, mistHeight: 0.5, mistGlow: 0.1 },
  crypt: { name: 'The Crypt', x0: 52, x1: 68, z0: -46, z1: -30, h: 4.6, floor: 'flagstone', floorTile: 3, wall: 'stoneWall', wallTile: 3, ceiling: 'stoneWall', vault: 2.8, restricted: true, fog: 0.07, fogColor: 0x020404, haze: 1.4, mist: 0.5, mistHeight: 0.55, mistGlow: 0.1 },
};

// axis 'z': wall perpendicular to z at z=at, door centred on x=pos.
// axis 'x': wall perpendicular to x at x=at, door centred on z=pos.
export const DOORS = [
  { id: 'foyer-ballroom', a: 'foyer', b: 'ballroom', axis: 'z', at: -7, pos: 0, w: 4, h: 5.2, open: true },
  { id: 'foyer-study', a: 'foyer', b: 'study', axis: 'x', at: -8, pos: 0, w: 2.2, h: 3.4, open: true },
  { id: 'foyer-archive', a: 'foyer', b: 'archive', axis: 'x', at: 8, pos: 0, w: 2.2, h: 3.4, open: true },
  { id: 'ballroom-library', a: 'ballroom', b: 'library', axis: 'x', at: -10, pos: -18, w: 3, h: 4.2, open: true },
  { id: 'ballroom-gallery', a: 'ballroom', b: 'gallery', axis: 'x', at: 10, pos: -18, w: 3, h: 4.2, open: true },
  { id: 'library-study', a: 'library', b: 'study', axis: 'z', at: -7, pos: -15, w: 2, h: 3.2, open: true },
  { id: 'gallery-archive', a: 'gallery', b: 'archive', axis: 'z', at: -7, pos: 13.5, w: 2, h: 3.2, open: true },
  { id: 'archive-vault', a: 'archive', b: 'vault', axis: 'x', at: 20, pos: -1, w: 2.0, h: 2.6, open: false },
  { id: 'ballroom-sanctum', a: 'ballroom', b: 'sanctum', axis: 'z', at: -29, pos: 0, w: 3, h: 5, open: false },
];

// Blind openings (no room behind): the crypt stair in the sanctum and its foot in the crypt.
const NICHES = [
  { room: 'sanctum', side: 'e', pos: -42.5, w: 1.8, h: 3.2, depth: 3.6 },
  { room: 'crypt', side: 's', pos: 65.5, w: 2.0, h: 3.2, depth: 3.6 },
];

export function roomAt(x, z) {
  for (const id in ROOMS) {
    const r = ROOMS[id];
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return id;
  }
  return null;
}

// the rooms that can be seen from this one: a shut door hides what is behind it
export function neighbours(id) {
  const out = new Set([id]);
  for (const d of DOORS) {
    if (!d.open) continue;
    if (d.a === id) out.add(d.b);
    if (d.b === id) out.add(d.a);
  }
  return out;
}

// ---------------------------------------------------------------- nav

function doorSides(d) {
  const off = 0.9;
  const p1 = d.axis === 'z' ? { x: d.pos, z: d.at - off } : { x: d.at - off, z: d.pos };
  const p2 = d.axis === 'z' ? { x: d.pos, z: d.at + off } : { x: d.at + off, z: d.pos };
  const r1 = roomAt(p1.x, p1.z);
  return r1 === d.a ? { [d.a]: p1, [d.b]: p2 } : { [d.a]: p2, [d.b]: p1 };
}

export function findPath(from, to) {
  const ra = roomAt(from.x, from.z), rb = roomAt(to.x, to.z);
  if (!ra || !rb || ra === rb) return [{ x: to.x, z: to.z }];
  const prev = new Map([[ra, null]]);
  const queue = [ra];
  while (queue.length) {
    const r = queue.shift();
    if (r === rb) break;
    for (const d of DOORS) {
      if (!d.open) continue;
      const n = d.a === r ? d.b : d.b === r ? d.a : null;
      if (!n || prev.has(n)) continue;
      prev.set(n, { room: r, door: d });
      queue.push(n);
    }
  }
  if (!prev.has(rb)) return [{ x: to.x, z: to.z }];
  const steps = [];
  let cur = rb;
  while (prev.get(cur)) {
    const { room, door } = prev.get(cur);
    const s = doorSides(door);
    steps.unshift(s[room], s[cur]);
    cur = room;
  }
  steps.push({ x: to.x, z: to.z });
  return steps;
}

// ----------------------------------------------------------- building

function openingsFor(id, R) {
  const res = { n: [], s: [], w: [], e: [] };
  for (const d of DOORS) {
    if (d.a !== id && d.b !== id) continue;
    let side;
    if (d.axis === 'z') side = Math.abs(d.at - R.z0) < 0.01 ? 'n' : 's';
    else side = Math.abs(d.at - R.x0) < 0.01 ? 'w' : 'e';
    res[side].push({ c: d.pos, w: d.w, h: d.h, door: d });
  }
  for (const n of NICHES) if (n.room === id) res[n.side].push({ c: n.pos, w: n.w, h: n.h, depth: n.depth, niche: true });
  return res;
}

function buildShell(id, R, ctx) {
  const m = materials();
  const b = ctx.b;
  const w = R.x1 - R.x0, d = R.z1 - R.z0, h = R.h;
  const cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2;
  b.add(worldPlane(w, d, R.floorTile), m[R.floor], mtx(cx, 0, cz, -Math.PI / 2, 0, 0));
  if (!buildCeiling(id, R, ctx, WALL_T)) b.add(worldPlane(w, d, 4), m[R.ceiling || 'coffer'], mtx(cx, h, cz, Math.PI / 2, 0, 0));
  const wallMat = m[R.wall];
  const tile = R.wallTile || 3;
  const ops = openingsFor(id, R);
  const t = WALL_T;

  const sides = {
    n: { u0: R.x0, u1: R.x1, alongX: true, fixed: R.z0 + t / 2, inner: R.z0 + t, ry: 0, nx: 0, nz: 1 },
    s: { u0: R.x0, u1: R.x1, alongX: true, fixed: R.z1 - t / 2, inner: R.z1 - t, ry: Math.PI, nx: 0, nz: -1 },
    w: { u0: R.z0 + t, u1: R.z1 - t, alongX: false, fixed: R.x0 + t / 2, inner: R.x0 + t, ry: Math.PI / 2, nx: 1, nz: 0 },
    e: { u0: R.z0 + t, u1: R.z1 - t, alongX: false, fixed: R.x1 - t / 2, inner: R.x1 - t, ry: -Math.PI / 2, nx: -1, nz: 0 },
  };

  const solidsBySide = {};
  for (const key of ['n', 's', 'w', 'e']) {
    const S = sides[key];
    // Place a slab running along the wall from ua..ub, height ya..yb, protruding `depth` from `offset`.
    const slab = (ua, ub, ya, yb, mat, depth = t, offset = null, collide = false, uvTile = tile) => {
      if (ub - ua < 0.01 || yb - ya < 0.01) return;
      const len = ub - ua;
      const mid = (ua + ub) / 2;
      const across = offset === null ? S.fixed : S.inner + (S.alongX ? S.nz : S.nx) * offset;
      const geo = S.alongX ? worldBox(len, yb - ya, depth, uvTile) : worldBox(depth, yb - ya, len, uvTile);
      const x = S.alongX ? mid : across;
      const z = S.alongX ? across : mid;
      b.add(geo, mat, mtx(x, (ya + yb) / 2, z));
      const hx = S.alongX ? len / 2 : depth / 2;
      const hz = S.alongX ? depth / 2 : len / 2;
      if (collide) addCollider(x - hx, z - hz, x + hx, z + hz);
      if (offset === null) addOccluder(x - hx, ya, z - hz, x + hx, yb, z + hz);
    };

    const list = ops[key].slice().sort((a, b2) => a.c - b2.c);
    let cursor = S.u0;
    const solids = [];
    for (const o of list) {
      const a = o.c - o.w / 2, e = o.c + o.w / 2;
      if (a > cursor) solids.push([cursor, a]);
      slab(a, e, o.h, h, wallMat);
      cursor = e;
    }
    if (S.u1 > cursor) solids.push([cursor, S.u1]);
    for (const [ua, ub] of solids) slab(ua, ub, 0, h, wallMat, t, null, true);

    // the wainscot's backing boards, below the chair rail
    if (R.wainscot) for (const [ua, ub] of solids) slab(ua, ub, 0, RAIL, m.darkWood, 0.022, 0.011, false, 1.6);
    solidsBySide[key] = solids;

    for (const o of list) {
      if (o.niche) {
        // A black void behind the opening and a collider across it.
        const depth = o.depth || t + 0.02;
        const x = S.alongX ? o.c : S.inner - S.nx * depth;
        const z = S.alongX ? S.inner - S.nz * depth : o.c;
        // it reaches below the floor too, for a stair that goes down
        const geo = new THREE.PlaneGeometry(o.w + 0.4, o.h + 3);
        b.add(geo, m.void, mtx(x, (o.h - 3) / 2, z, 0, S.ry, 0));
        const half = o.w / 2;
        if (S.alongX) addCollider(o.c - half, S.inner - S.nz * t - 0.05, o.c + half, S.inner + S.nz * 0.15);
        else addCollider(S.inner - S.nx * t - 0.05, o.c - half, S.inner + S.nx * 0.15, o.c + half);
      }
    }
  }
  dressRoom(id, R, ctx, ops, solidsBySide, sides);
}

// ---------------------------------------------------------- mouldings

const RAIL = 1.05;
const ARCH_W = 0.245;

function dressRoom(id, R, ctx, ops, solidsBySide, sides) {
  const m = materials();
  const b = ctx.b;
  const t = WALL_T;
  const stone = R.wall === 'stoneWall';
  const steel = R.wall === 'vaultSteel';
  const hung = R.wall.startsWith('damask');
  const wood = stone ? m.stoneWall : steel ? m.vaultSteel : m.darkWood;
  const x0 = R.x0 + t, x1 = R.x1 - t, z0 = R.z0 + t, z1 = R.z1 - t;
  const centre = V((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const UP = V(0, 1, 0);

  // ---- runs round the room at a given height, broken at the doorways
  const order = ['n', 'e', 's', 'w'];
  const corners = [V(x0, 0, z0), V(x1, 0, z0), V(x1, 0, z1), V(x0, 0, z1)];
  const dirs = [V(1, 0, 0), V(0, 0, 1), V(-1, 0, 0), V(0, 0, -1)];
  const lens = [x1 - x0, z1 - z0, x1 - x0, z1 - z0];
  const cum = [0, lens[0], lens[0] + lens[1], lens[0] + lens[1] + lens[2]];
  const L = cum[3] + lens[3];
  const param = (k, u) => [cum[0] + (u - x0), cum[1] + (u - z0), cum[2] + (x1 - u), cum[3] + (z1 - u)][k];
  const pointAt = (p) => {
    p = ((p % L) + L) % L;
    let k = 3;
    while (k > 0 && p < cum[k]) k--;
    return corners[k].clone().addScaledVector(dirs[k], p - cum[k]);
  };
  const cuts = [];
  order.forEach((key, k) => {
    for (const o of ops[key]) {
      const a = param(k, o.c - o.w / 2 - ARCH_W), e = param(k, o.c + o.w / 2 + ARCH_W);
      cuts.push([Math.min(a, e), Math.max(a, e)]);
    }
  });
  cuts.sort((a, c) => a[0] - c[0]);
  const runs = (y) => {
    if (!cuts.length) return [{ closed: true, pts: corners.map((c) => c.clone().setY(y)) }];
    const out = [];
    for (let i = 0; i < cuts.length; i++) {
      const from = cuts[i][1];
      let to = cuts[(i + 1) % cuts.length][0];
      if (to <= from) to += L;
      if (to - from < 0.06) continue;
      const pts = [pointAt(from)];
      for (const c of [...cum, ...cum.map((q) => q + L)]) if (c > from + 1e-4 && c < to - 1e-4) pts.push(pointAt(c));
      pts.push(pointAt(to));
      out.push({ closed: false, pts: pts.map((q) => q.setY(y)) });
    }
    return out;
  };
  const along = (profile, y, mat, uv = 1) => {
    for (const r of runs(y)) b.add(sweep(profile, r.pts, { closed: r.closed, side: sideToward(r.pts, UP, centre.clone().setY(y)), uv }), mat);
  };

  // ---- skirting / plinth, chair rail, cornice
  if (stone) along(PROFILES.stonePlinth, 0, m.stoneWall, 0.5);
  else along(PROFILES.skirting, 0, steel ? m.iron : m.blackWood);
  if (R.wainscot) along(PROFILES.rail, RAIL, m.darkWood);
  const loop = corners.map((c) => c.clone().setY(R.h));
  const inward = sideToward(loop, UP, centre.clone().setY(R.h));
  if (stone && R.vault) {
    const ring = corners.map((c) => c.clone().setY(R.vault - 0.62));
    b.add(sweep(PROFILES.stringCourse, ring, { closed: true, side: sideToward(ring, UP, centre.clone().setY(R.vault)), uv: 0.5 }), m.stoneWall);
  } else if (stone) b.add(sweep(PROFILES.stoneCornice, loop, { closed: true, side: inward, uv: 0.5 }), m.stoneWall);
  else if (!steel) {
    b.add(sweep(PROFILES.cornice, loop, { closed: true, side: inward }), m.darkWood);
    // a gilt bead under the corona and a gilt dentil course on the fascia
    const bead = [[0.37, -0.255], [0.381, -0.251], [0.386, -0.241], [0.381, -0.231], [0.37, -0.227]];
    b.add(sweep(bead, loop, { closed: true, side: inward }), m.gold);
    const dent = P('dentil', () => new THREE.BoxGeometry(0.045, 0.06, 0.04));
    for (let k = 0; k < 4; k++) {
      const len = lens[k] - 0.2;
      const n = Math.floor(len / 0.085);
      const nrm = V(-dirs[k].z, 0, dirs[k].x); // into the room
      const ry = Math.atan2(nrm.x, nrm.z);
      for (let i = 0; i < n; i++) {
        const p = corners[k].clone().addScaledVector(dirs[k], 0.1 + (i + 0.5) * (len / n)).addScaledVector(nrm, 0.08);
        b.put(dent, m.oldGold, p.x, R.h - 0.535, p.z, ry);
      }
    }
  }

  // ---- wall panels: gilt frames on the hangings, bolection moulded wainscot
  const wallFrame = (key, off = 0) => {
    const S = sides[key];
    const n = V(S.nx, 0, S.nz);
    const at = (u, y) => (S.alongX ? V(u, y, S.inner + S.nz * off) : V(S.inner + S.nx * off, y, u));
    return { n, at };
  };
  const rect = (key, u0, u1, y0, y1, profile, mat, field, off = 0) => {
    const { n, at } = wallFrame(key, off);
    const pts = [at(u0, y0), at(u1, y0), at(u1, y1), at(u0, y1)];
    const mid = at((u0 + u1) / 2, (y0 + y1) / 2);
    b.add(sweep(profile, pts, { up: n, closed: true, side: sideToward(pts, n, mid) }), mat);
    if (field) {
      const w = u1 - u0, h = y1 - y0;
      const geo = S_ALONG(sides[key]) ? worldBox(w - 0.1, h - 0.1, 0.016, 1) : worldBox(0.016, h - 0.1, w - 0.1, 1);
      b.add(geo, field, mtx(mid.x + n.x * 0.008, mid.y, mid.z + n.z * 0.008));
    }
  };
  if (hung || R.wainscot) {
    for (const key of order) {
      for (const [ua, ub] of solidsBySide[key] || []) {
        const len = ub - ua - 0.9;
        if (len < 0.8) continue;
        const nb = Math.max(1, Math.round(len / 2.4));
        const gap = 0.36;
        const bw = (len - gap * (nb - 1)) / nb;
        for (let i = 0; i < nb; i++) {
          const u0 = ua + 0.45 + i * (bw + gap), u1 = u0 + bw;
          if (R.wainscot) rect(key, u0, u1, 0.36, RAIL - 0.16, PROFILES.bolection, m.darkWood, m.blackWood, 0.022);
          if (hung) {
            const y0 = RAIL + 0.42, top = R.h - 0.66 - 0.4;
            const H = top - y0;
            if (H < 1) continue;
            if (H > 4.5) {
              const split = y0 + H * 0.68;
              rect(key, u0, u1, y0, split, PROFILES.frame, m.oldGold);
              rect(key, u0, u1, split + 0.36, top, PROFILES.frame, m.oldGold);
            } else rect(key, u0, u1, y0, top, PROFILES.frame, m.oldGold);
          }
        }
      }
    }
  }

  // ---- doorways: architraves, lined reveals, an entablature over the great doors
  for (const key of order) {
    const S = sides[key];
    const { n, at } = wallFrame(key);
    for (const o of ops[key]) {
      const l = o.c - o.w / 2, r = o.c + o.w / 2;
      const pts = [at(l, 0), at(l, o.h), at(r, o.h), at(r, 0)];
      const away = at(l - 1, o.h / 2);
      b.add(sweep(stone ? PROFILES.architrave.map(([a, c]) => [a * 1.4, c * 1.4]) : PROFILES.architrave, pts,
        { up: n, side: sideToward(pts, n, away) }), wood);
      // reveal linings through the wall, built once per doorway
      if (o.niche || o.door.a === id) {
        const d = t + 0.004;
        const mid = at(o.c, 0).addScaledVector(n, -t / 2);
        for (const u of [l + 0.012, r - 0.012]) {
          const c = at(u, o.h / 2).addScaledVector(n, -t / 2);
          b.add(S_ALONG(S) ? worldBox(0.024, o.h, d, 1) : worldBox(d, o.h, 0.024, 1), wood, mtx(c.x, c.y, c.z));
        }
        b.add(S_ALONG(S) ? worldBox(o.w, 0.024, d, 1) : worldBox(d, 0.024, o.w, 1), wood, mtx(mid.x, o.h - 0.012, mid.z));
      }
      if (o.w >= 3 && !stone) {
        const y = o.h + ARCH_W + 0.3;
        const frieze = at(o.c, o.h + ARCH_W + 0.15);
        b.add(S_ALONG(S) ? worldBox(o.w + 0.5, 0.3, 0.05, 1) : worldBox(0.05, 0.3, o.w + 0.5, 1), m.darkWood, mtx(frieze.x + n.x * 0.025, frieze.y, frieze.z + n.z * 0.025));
        const run = [at(l - 0.42, y + 0.33), at(r + 0.42, y + 0.33)];
        const half = PROFILES.cornice.map(([a, c]) => [a * 0.5, c * 0.5]);
        b.add(sweep(half, run, { side: sideToward(run, UP, centre.clone().setY(y)) }), m.darkWood);
        const gb = [[0.185, -0.128], [0.192, -0.125], [0.195, -0.118], [0.192, -0.111], [0.185, -0.108]];
        b.add(sweep(gb, run, { side: sideToward(run, UP, centre.clone().setY(y)) }), m.gold);
      }
    }
  }
}

const S_ALONG = (S) => S.alongX;

// Helpers for placing things flush against a wall.
function wallPoint(R, side, u, inset = 0) {
  const t = WALL_T + inset;
  switch (side) {
    case 'n': return { x: u, z: R.z0 + t, ry: 0 };
    case 's': return { x: u, z: R.z1 - t, ry: Math.PI };
    case 'w': return { x: R.x0 + t, z: u, ry: Math.PI / 2 };
    case 'e': return { x: R.x1 - t, z: u, ry: -Math.PI / 2 };
  }
}

function shelfOnWall(ctx, R, side, u, w, h = R.h - 1.2, opts = {}) {
  const p = wallPoint(R, side, u, 0.27);
  F.bookshelf(ctx, p.x, p.z, p.ry, { w, h, d: 0.5, ...opts });
}

// Pier mirrors, which later get a reflection probe captured in their room.
let MIRRORS = [];
function mirror(ctx, R, side, u, y, w, h) {
  const m = materials();
  const p = wallPoint(R, side, u, 0);
  const fx = Math.sin(p.ry), fz = Math.cos(p.ry);
  // Scanned gilt pier mirror, stretched to the pier between the columns.
  const o = placeModel(ctx, 'ornate_mirror_01', p.x, y, p.z, p.ry, { height: h + 0.4 }, { anchor: 'wall' });
  if (o) { MIRRORS.push(o); return; }
  ctx.b.add(worldBox(w + 0.3, h + 0.3, 0.08, 1), m.gold, mtx(p.x + fx * 0.04, y, p.z + fz * 0.04, 0, p.ry, 0));
  ctx.b.add(new THREE.PlaneGeometry(w, h), m.mirror, mtx(p.x + fx * 0.085, y, p.z + fz * 0.085, 0, p.ry, 0));
}

// --------------------------------------------------------- furnishing

// A scanned model standing on the floor (or on `y`), with a collider.
function prop(ctx, id, x, z, ry, size, { y = 0, solid = true, tall = false, node } = {}) {
  const o = placeModel(ctx, id, x, y, z, ry, size, { node });
  if (o && solid) {
    const bb = new THREE.Box3().setFromObject(o);
    addCollider(bb.min.x - 0.04, bb.min.z - 0.04, bb.max.x + 0.04, bb.max.z + 0.04, { tall });
  }
  return o;
}

// Re-cover a scanned chair: its pale upholstery (the bright texels of a
// texture it shares with the carved frame) takes the room's fabric, and the
// wood keeps its own colour.
const upholstery = new Map();
function upholster(obj, color) {
  if (!obj) return;
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const key = o.material.uuid + '|' + color;
    if (!upholstery.has(key)) {
      const m = o.material.clone();
      const tint = new THREE.Color(color);
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTint = { value: tint };
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uTint;')
          .replace('#include <map_fragment>', `#include <map_fragment>
            {
              // the cloth is pale and grey, the carved wood dark and brown
              vec3 c = diffuseColor.rgb;
              float lum = dot(c, vec3(0.299, 0.587, 0.114));
              float hi = max(c.r, max(c.g, c.b));
              float sat = (hi - min(c.r, min(c.g, c.b))) / max(hi, 1e-4);
              float cloth = smoothstep(0.05, 0.12, lum) * smoothstep(0.55, 0.35, sat);
              diffuseColor.rgb = mix(c, uTint * clamp(lum * 2.6, 0.3, 1.6), cloth);
            }`);
      };
      m.customProgramCacheKey = () => 'upholstered';
      upholstery.set(key, m);
    }
    o.material = upholstery.get(key);
  });
}

// A model against a wall: `depth` is how far its centre stands out.
function wallProp(ctx, R, side, u, depth, id, size, opts) {
  const p = wallPoint(R, side, u, depth);
  return prop(ctx, id, p.x, p.z, p.ry, size, opts);
}

// Top surface height of a placed model.
const topOf = (o) => (o ? new THREE.Box3().setFromObject(o).max.y : 0);

function furnishFoyer(ctx) {
  const R = ROOMS.foyer;
  const m = materials();
  const b = ctx.b;
  // eye mosaic and carpet runners
  b.add(new THREE.PlaneGeometry(5.2, 5.2), m.mosaic, mtx(0, 0.006, 0, -Math.PI / 2, 0, 0));
  F.rug(ctx, 0, 5.0, 2.4, 3.8);
  F.rug(ctx, 0, -5.0, 2.4, 3.8);
  F.chandelier(ctx, 0, 0, R.h, { radius: 1.8, tiers: 3, drop: 3.6, intensity: 24, range: 16 });
  // front doors (barred) in a monumental doorcase
  const leaf = doorLeafGeometry(1.6, 4.6, 0.14);
  for (const sx of [-1, 1]) {
    // hinged at the jambs, meeting in the middle
    const M = mtx(sx * 1.62, 0, R.z1 - WALL_T - 0.09, 0, sx > 0 ? Math.PI : 0, 0);
    b.add(leaf.frame, m.blackWood, M);
    b.add(leaf.field, m.blackWood, M);
    b.add(leaf.trim, m.oldGold, M);
  }
  const crown = F.grandDoorway(ctx, 0, R.z1 - WALL_T, Math.PI);
  // the doorcase stands proud of the wall: backed against the doors, you
  // stop at its face, and the camera in front of it rather than inside the
  // jamb (a head inside the occluder would leave the camera nowhere to go)
  addOccluder(-2.05, 0, R.z1 - WALL_T - 0.42, 2.05, crown, R.z1 - WALL_T);
  addCollider(-2.05, R.z1 - WALL_T - 0.42, 2.05, R.z1);
  F.gloire(ctx, 0, crown + 0.5, R.z1 - WALL_T - 0.22, Math.PI, 0.9);
  // twin staircases rising to a closed upper floor
  F.stairsDecor(ctx, 2.6, 6.1, Math.PI / 2, { steps: 12, w: 1.5, rise: 0.36, run: 0.4, rope: true });
  F.stairsDecor(ctx, -2.6, 6.1, -Math.PI / 2, { steps: 12, w: 1.5, rise: 0.36, run: 0.4, rope: true });
  // each arrives at a shut pair of doors to the floor above, in a moulded
  // architrave, over a marble landing
  const upper = doorLeafGeometry(0.7, 2.8, 0.08);
  for (const sx of [-1, 1]) {
    const xw = sx * (R.x1 - WALL_T);
    for (const z0 of [5.4, 6.1]) {
      // the leaf runs along +z on the east wall, along -z on the west
      const M = mtx(xw - sx * 0.03, 4.32, sx > 0 ? z0 : z0 + 0.7, 0, -sx * Math.PI / 2, 0);
      b.add(upper.frame, m.blackWood, M);
      b.add(upper.field, m.blackWood, M);
      b.add(upper.trim, m.oldGold, M);
      b.add(new THREE.SphereGeometry(0.03, 12, 8), m.brass, mtx(xw - sx * 0.1, 5.4, z0 === 5.4 ? 6.02 : 6.18));
    }
    const pts = [[4.32, 5.4], [7.12, 5.4], [7.12, 6.8], [4.32, 6.8]].map(([y, z]) => new THREE.Vector3(xw, y, z));
    const n = new THREE.Vector3(-sx, 0, 0);
    b.add(sweep(PROFILES.architrave, pts, { up: n, side: sideToward(pts, n, new THREE.Vector3(xw, 5.7, 4.2)) }), m.blackWood);
    const land = sx * (R.x1 - WALL_T - 0.16);
    b.add(worldBox(0.36, 0.3, 1.6, 1), m.marbleBlack, mtx(land, 4.32 - 0.15, 6.1));
    b.add(worldBox(0.38, 0.045, 1.62, 1), m.marbleWhite, mtx(land, 4.32 - 0.0225, 6.1));
  }
  // armour flanking the ballroom doors
  F.suitOfArmor(ctx, -3.2, -6.0, 0);
  F.suitOfArmor(ctx, 3.2, -6.0, 0);
  // eye above the ballroom door
  F.gloire(ctx, 0, 7.2, R.z0 + WALL_T + 0.03, 0, 2.6);
  b.add(new THREE.PlaneGeometry(3.4, 3.4), m.eyeGlow, mtx(0, 7.2, R.z0 + WALL_T + 0.012));
  // banners, sconces, seating
  for (const side of ['w', 'e']) {
    for (const u of [-4.2, 3.6]) {
      const p = wallPoint(R, side, u);
      F.banner(ctx, p.x, 5.6, p.z, p.ry);
    }
    for (const u of [-2, 2]) {
      const p = wallPoint(R, side, u);
      F.sconce(ctx, p.x, 2.7, p.z, p.ry, { intensity: 2.5 });
    }
    const p = wallPoint(R, side, -4.6, 0.55);
    F.sofa(ctx, p.x, p.z, p.ry, { w: 2.0 });
  }
  F.candelabra(ctx, -2.6, 4.6, { intensity: 2.5 });
  F.candelabra(ctx, 2.6, 4.6, { intensity: 2.5 });
  const pf = wallPoint(R, 'n', -5.2);
  F.painting(ctx, pf.x, 3.6, pf.z, pf.ry, { seed: 101, coat: '#0f0f14', hair: '#ddd6c8', wig: true, sash: '#6a0a10' }, { w: 1.4, h: 1.9 });
  const pf2 = wallPoint(R, 'n', 5.2);
  F.painting(ctx, pf2.x, 3.6, pf2.z, pf2.ry, { seed: 102, coat: '#2a0a10', hair: '#2a1a10', long: true, collar: '#e8e0d0', bg: '#2a2014' }, { w: 1.4, h: 1.9 });
  wallProp(ctx, R, 'e', 3.3, 0.26, 'vintage_grandfather_clock_01', { height: 2.35 }, { tall: true });
  for (const [u, vase] of [[-5.2, 'antique_ceramic_vase_01'], [5.2, 'brass_vase_01']]) {
    const c = wallProp(ctx, R, 'n', u, 0.31, 'ClassicConsole_01', { width: 1.5 });
    const p = wallPoint(R, 'n', u, 0.31);
    if (c) {
      placeModel(ctx, vase, p.x - 0.35 * Math.sign(u), topOf(c), p.z, 0.3, { height: vase === 'brass_vase_01' ? 0.5 : 0.42 });
      placeModel(ctx, 'brass_candleholders', p.x + 0.4 * Math.sign(u), topOf(c), p.z, 0, { height: 0.34 }, { node: 'brass_candleholder_01' });
    }
  }
  const cw = wallProp(ctx, R, 'w', 3.3, 0.31, 'GothicCommode_01', { width: 1.2 });
  if (cw) {
    const p = wallPoint(R, 'w', 3.3, 0.31);
    placeModel(ctx, 'mantel_clock_01', p.x, topOf(cw), p.z, p.ry, { width: 0.34 });
  }
}

function furnishBallroom(ctx) {
  const R = ROOMS.ballroom;
  const m = materials();
  const b = ctx.b;
  F.chandelier(ctx, 0, -12.5, R.h, { radius: 2.2, tiers: 3, drop: 4.2, intensity: 28, range: 17 });
  F.chandelier(ctx, 0, -23.5, R.h, { radius: 2.2, tiers: 3, drop: 4.2, intensity: 28, range: 17 });
  for (const x of [-8.5, 8.5]) for (const z of [-11, -15, -21, -25]) F.column(ctx, x, z, R.h - 0.48, { r: 0.38 });
  // mirrors between columns
  for (const side of ['w', 'e']) {
    for (const u of [-13, -23]) mirror(ctx, R, side, u, 3.2, 1.5, 4.2);
    for (const u of [-9, -27.2]) {
      const p = wallPoint(R, side, u);
      F.sconce(ctx, p.x, 2.8, p.z, p.ry, { intensity: 2.5 });
    }
  }
  // the sanctum doors' dressing on the north wall
  const n = wallPoint(R, 'n', 0);
  for (const sx of [-1, 1]) {
    F.banner(ctx, sx * 5, 6.2, n.z, 0, { w: 1.6, h: 5 });
    F.candelabra(ctx, sx * 2.6, n.z + 1.3, { intensity: 2.6, height: 1.8 });
  }
  F.drapes(ctx, 0, n.z, 0, { w: 3.5, top: 6.8 });
  F.gloire(ctx, 0, 8.6, n.z + 0.05, 0, 3.2);
  b.add(new THREE.PlaneGeometry(4.6, 4.6), m.eyeGlow, mtx(0, 8.6, n.z + 0.03));
  // the orchestra's dais in the north-west corner: a harpsichord, its lid
  // raised, and stands for the strings
  F.orchestra(ctx, -7.3, -27.2);
  ctx.lights.addSource(ctx.room, V(-7.3, 2.4, -26.5), { intensity: 1.5, range: 6 });
  // banquet tables along the south wall
  for (const sx of [-1, 1]) {
    const x = sx * 5.8;
    F.table(ctx, x, -8.4, 0, { w: 3.4, d: 1.0, h: 0.9, cloth: true });
    F.candelabra(ctx, x, -8.4, { y: 0.9, arms: 5, height: 0.6, floor: false, intensity: 3.5 });
    const top = 0.92;
    if (placeModel(ctx, 'wine_bottles_01', x - 1.15, top, -8.35, 0.2, { width: 0.5 })) {
      placeModel(ctx, 'brass_goblets', x - 0.55, top, -8.45, -0.3, { width: 0.36 });
      placeModel(ctx, 'brass_goblets', x + 0.55, top, -8.4, 1.2, { width: 0.36 });
      placeModel(ctx, 'tea_set_01', x + 1.15, top, -8.3, 0.15, { width: 0.6 });
    } else {
      for (let i = 0; i < 6; i++) {
        const gx = x - 1.4 + i * 0.56;
        if (Math.abs(gx - x) < 0.3) continue;
        b.put(P('decanter', () => new THREE.CylinderGeometry(0.06, 0.09, 0.3, 10)), m.crystal, gx, 1.05, -8.3 + (i % 2) * 0.2);
      }
    }
  }
  // over the banquet, two patrons of the house in full dress look down on
  // the dancing
  for (const [sx, opts] of [
    [-1, { seed: 501, coat: '#120c10', hair: '#e4ddd0', wig: true, sash: '#6a0a10', motif: true, bg: '#2a1a10' }],
    [1, { seed: 502, coat: '#1a0c12', hair: '#2a1a12', long: true, collar: '#e0d4c0', bg: '#201810' }],
  ]) {
    const p = wallPoint(R, 's', sx * 5.8);
    F.painting(ctx, p.x, 5.0, p.z, p.ry, opts, { w: 2.2, h: 2.9 });
  }
  // seating between columns
  for (const sx of [-1, 1]) {
    for (const z of [-13, -23]) {
      F.sofa(ctx, sx * 7.4, z, -sx * Math.PI / 2, { w: 2.0 });
    }
  }
  // a card table in the north-east corner
  const t = prop(ctx, 'round_wooden_table_01', 7.3, -26.6, 0, { width: 0.95 });
  if (t) {
    placeModel(ctx, 'chess_set', 7.3, topOf(t), -26.6, 0.4, { width: 0.42 });
    upholster(prop(ctx, 'ArmChair_01', 6.2, -26.6, Math.PI / 2, { width: 0.85 }), 0x5a1218);
    upholster(prop(ctx, 'ArmChair_01', 8.4, -26.6, -Math.PI / 2, { width: 0.85 }), 0x5a1218);
  }
}

function furnishLibrary(ctx) {
  const R = ROOMS.library;
  const m = materials();
  const b = ctx.b;
  const sh = 5.4;
  // west wall: windows and shelves
  for (const u of [-12, -22]) {
    const p = wallPoint(R, 'w', u);
    F.tallWindow(ctx, p.x, p.z, p.ry, { w: 1.8, h: 4.2, y0: 1.2 });
  }
  shelfOnWall(ctx, R, 'w', -17, 3.4, sh, { ladder: true });
  shelfOnWall(ctx, R, 'w', -8.8, 2.2, sh);
  shelfOnWall(ctx, R, 'w', -25.4, 2.2, sh);
  // north wall: fireplace between shelves
  const fpN = wallPoint(R, 'n', -17);
  F.fireplace(ctx, fpN.x, fpN.z, fpN.ry, { w: 2.8, h: 2.0 });
  F.painting(ctx, fpN.x, 4.1, fpN.z, fpN.ry, { seed: 201, coat: '#111', hair: '#e0d8ca', wig: true, sash: '#1a2a6a', motif: true }, { w: 1.3, h: 1.6 });
  shelfOnWall(ctx, R, 'n', -21.6, 3.6, sh);
  shelfOnWall(ctx, R, 'n', -12.4, 3.6, sh);
  // east wall
  shelfOnWall(ctx, R, 'e', -11.6, 5, sh, { ladder: true });
  shelfOnWall(ctx, R, 'e', -23.8, 4.6, sh);
  // south wall
  shelfOnWall(ctx, R, 's', -20.5, 5.4, sh);
  shelfOnWall(ctx, R, 's', -12.1, 3.2, sh);
  // reading table
  F.table(ctx, -17, -14.5, 0, { w: 3.2, d: 1.2, mat: m.blackWood });
  F.deskLamp(ctx, -18.1, 0.81, -14.5);
  F.deskLamp(ctx, -15.9, 0.81, -14.5);
  for (const x of [-18.2, -15.8]) {
    F.chair(ctx, x, -13.4, Math.PI, { mat: m.leather });
    F.chair(ctx, x, -15.6, 0, { mat: m.leather });
  }
  F.book(ctx, -17.2, 0.81, -14.4, 0.3, { w: 0.3, t: 0.06, d: 0.4 });
  F.book(ctx, -17.25, 0.87, -14.38, 0.55, { w: 0.24, t: 0.045, d: 0.32, mat: m.blackWood });
  b.add(new THREE.PlaneGeometry(0.5, 0.3), m.mapSheet, mtx(-16.6, 0.815, -14.7, -Math.PI / 2, -0.2, 0));
  // lectern with the chained Codex
  const lx = -17, lz = -21.5;
  F.lectern(ctx, lx, lz, 0);
  for (let i = 0; i < 6; i++) b.put(P('link', () => new THREE.TorusGeometry(0.03, 0.008, 4, 8)), m.iron, lx + 0.3, 1.1 - i * 0.05, lz + 0.2, 0, 0, i % 2 ? Math.PI / 2 : 0);
  addCollider(lx - 0.4, lz - 0.35, lx + 0.4, lz + 0.35, { tall: false });
  for (const sx of [-1, 1]) {
    F.candelabra(ctx, lx + sx * 1.1, lz - 0.2, { arms: 3, height: 1.4, intensity: 3.5 });
  }
  F.globe(ctx, -12.6, -15.5);
  F.rug(ctx, -17, -17.5, 5.5, 9, 0, 'indigo');
  F.pedestalOwl(ctx, -21.6, -18);
  const ct = prop(ctx, 'gothic_coffee_table', -17, -25.0, 0, { width: 1.0 }, { tall: false });
  if (ct) {
    prop(ctx, 'sofa_02', -17, -23.85, Math.PI, { width: 1.9 });
    placeModel(ctx, 'book_encyclopedia_set_01', -17.25, topOf(ct), -25.0, 0.5, { width: 0.4 });
    placeModel(ctx, 'brass_candleholders', -16.7, topOf(ct), -25.05, 0, { height: 0.26 }, { node: 'brass_candleholder_01' });
  }
  placeModel(ctx, 'book_encyclopedia_set_01', -17.7, 0.81, -14.85, 0.08, { width: 0.42 });
}

function furnishStudy(ctx) {
  const R = ROOMS.study;
  const m = materials();
  const b = ctx.b;
  F.rug(ctx, -14.5, -0.5, 6, 6.5, 0, 'oxblood');
  // the Baron's desk, facing the library door
  const dx = -15, dz = 1.4;
  F.bureauPlat(ctx, dx, dz, 0, { w: 2.3, d: 1.05, h: 0.82 });
  F.chair(ctx, dx, dz + 1.0, Math.PI, { mat: m.leather });
  F.deskLamp(ctx, dx - 0.8, 0.86, dz - 0.15);
  F.candelabra(ctx, dx + 0.7, dz - 0.2, { y: 0.86, arms: 3, height: 0.4, floor: false, intensity: 2.5 });
  b.add(new THREE.PlaneGeometry(0.3, 0.4), m.letterPaper, mtx(dx - 0.1, 0.865, dz, -Math.PI / 2, 0.4, 0));
  b.put(P('inkwell', () => new THREE.CylinderGeometry(0.04, 0.05, 0.07, 8)), m.blackWood, dx + 0.2, 0.9, dz - 0.3);
  // portrait of the Baron on the south wall
  const ps = wallPoint(R, 's', -15);
  F.painting(ctx, ps.x, 3.0, ps.z, ps.ry, { seed: 301, coat: '#0b0b0e', hair: '#5a5550', sash: '#7a0a10', collar: '#ddd', motif: true, bg: '#2a1a12' }, { w: 1.5, h: 2.0 });
  shelfOnWall(ctx, R, 's', -18.6, 2.2, 3.8);
  shelfOnWall(ctx, R, 's', -11.4, 2.2, 3.8);
  // fireplace on the west wall
  const fw = wallPoint(R, 'w', -1);
  F.fireplace(ctx, fw.x, fw.z, fw.ry, { w: 2.4, h: 1.8 });
  // the old Baron over the chimneypiece, the Eye in the corner of his
  // canvas; his lady and his confessor in the panels either side
  F.painting(ctx, fw.x, 3.6, fw.z, fw.ry, { seed: 303, coat: '#141018', hair: '#e6e0d4', wig: true, sash: '#1a3a1a', motif: true, bg: '#1a1410' }, { w: 1.25, h: 1.6 });
  for (const [u, opts] of [[-4.7, { seed: 304, coat: '#3a1020', hair: '#2a1a10', long: true, collar: '#e8e0d0', bg: '#1c160e' }], [2.7, { seed: 305, coat: '#0a0a0a', hair: '#bdb6aa', collar: '#ddd', bg: '#20160e' }]]) {
    const p = wallPoint(R, 'w', u);
    F.painting(ctx, p.x, 3.15, p.z, p.ry, opts, { w: 0.9, h: 1.2 });
  }
  // sconces either side of the chimneypiece, and one by the library door
  for (const u of [-3.1, 1.1]) {
    const p = wallPoint(R, 'w', u);
    F.sconce(ctx, p.x, 2.35, p.z, p.ry, { intensity: 1.4, range: 4.5 });
  }
  {
    const p = wallPoint(R, 'n', -16.7);
    F.sconce(ctx, p.x, 2.35, p.z, p.ry, { intensity: 1.2, range: 4 });
  }
  // two wing chairs drawn up to the fire, a low table between them with a
  // bottle and two goblets
  const fireAt = V(fw.x, 0, fw.z);
  for (const cz of [-2.75, 0.75]) {
    const cx = -17.75;
    upholster(prop(ctx, 'ArmChair_01', cx, cz, Math.atan2(fireAt.x - cx, fireAt.z - cz), { width: 0.85 }), 0x2e5a3a);
  }
  const lt = prop(ctx, 'gothic_coffee_table', -17.3, -1.0, Math.PI / 2, { width: 0.95 });
  if (lt) {
    const top = topOf(lt);
    placeModel(ctx, 'wine_bottles_01', -17.3, top, -1.15, 0.3, { height: 0.33 });
    placeModel(ctx, 'brass_goblets', -17.25, top, -0.75, -0.6, { width: 0.2 });
  }
  F.pedestalOwl(ctx, -9.0, -6.0, -Math.PI / 4);
  F.globe(ctx, -9.2, 3.9);
  const pn = wallPoint(R, 'n', -11.2);
  F.painting(ctx, pn.x, 2.8, pn.z, pn.ry, { seed: 302, coat: '#1a0a0a', hair: '#1a1410', long: true, bg: '#14100a' }, { w: 1.0, h: 1.3 });
  for (const u of [-5.0, 3.0]) {
    const p = wallPoint(R, 'e', u);
    F.sconce(ctx, p.x, 2.5, p.z, p.ry, { intensity: 2 });
  }
  wallProp(ctx, R, 'n', -18.3, 0.36, 'vintage_cabinet_01', { width: 1.9 }, { tall: true });
  const cm = wallProp(ctx, R, 'e', -3.2, 0.31, 'GothicCommode_01', { width: 1.2 });
  if (cm) {
    const p = wallPoint(R, 'e', -3.2, 0.31);
    placeModel(ctx, 'antique_ceramic_vase_01', p.x, topOf(cm), p.z - 0.3, 0, { height: 0.4 });
    placeModel(ctx, 'horse_statue_01', p.x, topOf(cm), p.z + 0.25, p.ry, { height: 0.32 });
  }
}

function furnishGallery(ctx) {
  const R = ROOMS.gallery;
  const m = materials();
  const b = ctx.b;
  const runner = new THREE.PlaneGeometry(2.0, 21);
  const uv = runner.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 5);
  b.add(runner, rugMaterial(2.0, 4.2, 'crimson', true), mtx(13.5, 0.012, -18, -Math.PI / 2, 0, 0));
  const people = [
    { seed: 401, coat: '#141018', hair: '#e2dccf', wig: true, sash: '#7a0a10' },
    { seed: 402, coat: '#3a0a12', hair: '#2a1a10', long: true, collar: '#efe8da', bg: '#241a10' },
    { seed: 403, coat: '#0d1a14', hair: '#d9d4c8', wig: true },
    { seed: 404, coat: '#1a1a22', hair: '#4a3a2a', sash: '#0a2a5a', masked: '#d8b25a' },
    { seed: 405, coat: '#2a1a30', hair: '#1a1210', long: true, collar: '#d8c0a0', motif: true },
    { seed: 406, coat: '#101010', hair: '#6a6560', sash: '#7a0a10' },
  ];
  const zs = [-9.6, -12.6, -15.4, -20.6, -23.4, -26.4];
  zs.forEach((z, i) => {
    const p = wallPoint(R, 'w', z);
    F.painting(ctx, p.x, 3.3, p.z, p.ry, people[i], { w: 1.4, h: 1.9 });
    F.sconce(ctx, p.x, 5.0, p.z + 0.01, p.ry, { intensity: 1.6, range: 5, light: i % 2 === 0 });
  });
  for (const z of [-11, -18, -25]) {
    const p = wallPoint(R, 'e', z);
    F.tallWindow(ctx, p.x, p.z, p.ry, { w: 1.6, h: 4.0, y0: 1.4 });
  }
  F.bust(ctx, 16.1, -14.5);
  F.bust(ctx, 16.1, -21.5);
  // the Founder, at the end of the gallery
  const pf = wallPoint(R, 'n', 13.5);
  F.painting(ctx, pf.x, 3.6, pf.z, pf.ry, { seed: 400, coat: '#0b0b10', hair: '#e8e2d4', wig: true, sash: '#7a0a10', motif: true, bg: '#3a2410' }, { w: 1.9, h: 2.5 });
  b.add(worldBox(1.6, 0.25, 0.06, 1), m.brass, mtx(pf.x, 2.05, pf.z + 0.05));
  F.candelabra(ctx, 11.6, -27.9, { intensity: 4 });
  F.candelabra(ctx, 15.4, -27.9, { intensity: 4 });
  F.pedestalOwl(ctx, 13.5, -18, 0);
  const s = wallPoint(R, 's', 13.5);
  placeModel(ctx, 'lion_head', s.x, 3.9, s.z, s.ry, { height: 0.5 }, { anchor: 'wall' });
  for (const z of [-11, -25]) {
    const p = wallPoint(R, 'e', z, 0.5);
    F.plinth(ctx, p.x, p.z, { h: 0.94, a: 0.23 });
    if (!placeModel(ctx, z < -20 ? 'antique_ceramic_vase_01' : 'brass_vase_01', p.x, 0.94, p.z, 0, { height: 0.6 })) continue;
    addCollider(p.x - 0.3, p.z - 0.3, p.x + 0.3, p.z + 0.3, { tall: false });
  }
}

function furnishArchive(ctx) {
  const R = ROOMS.archive;
  const m = materials();
  shelfOnWall(ctx, R, 's', 10.6, 3.6, 3.8);
  shelfOnWall(ctx, R, 's', 14.2, 3.2, 3.8);
  shelfOnWall(ctx, R, 's', 17.8, 3.6, 3.8);
  shelfOnWall(ctx, R, 'n', 10.0, 2.8, 3.8);
  shelfOnWall(ctx, R, 'n', 17.4, 4.2, 3.8);
  // clerks' slant-top standing desks, ledgers open, quills in the ink
  for (const z of [-2.6, 1.6]) {
    F.clerkDesk(ctx, 11.6, z, -Math.PI / 2, { w: 2.0 });
    ctx.lights.addSource(ctx.room, V(11.7, 1.7, z + 0.1), { intensity: 2.2, range: 5, flicker: 0.12 });
  }
  // pigeonholed cartonniers on the west wall, a plan chest, and papers
  // stacked wherever there was floor
  F.cartonnier(ctx, wallPoint(R, 'w', 0, 0.3).x, -4.4, Math.PI / 2, { w: 1.8, h: 2.8, cols: 5, rows: 7, seed: 3 });
  F.cartonnier(ctx, wallPoint(R, 'w', 0, 0.3).x, 3.1, Math.PI / 2, { w: 1.6, h: 2.6, cols: 4, rows: 6, seed: 8 });
  F.planChest(ctx, 16.6, 2.5, Math.PI);
  F.paperStack(ctx, 13.1, 4.25, 0.3, { n: 6, seed: 2 });
  F.paperStack(ctx, 16.0, 4.3, -0.4, { n: 4, seed: 5, sheets: 2 });
  F.paperStack(ctx, 9.0, -2.0, 1.1, { n: 5, seed: 9 });
  F.paperStack(ctx, 18.3, -3.6, 0.2, { n: 3, seed: 12, sheets: 4 });
  F.paperStack(ctx, 9.1, 1.9, 0.7, { n: 2, seed: 15, sheets: 2 });
  // a worn Ushak under the counting table, its pile flattened by the
  // clerks' chairs
  F.rug(ctx, 15.0, -0.5, 3.0, 4.4, Math.PI / 2, 'umber');
  F.table(ctx, 15.0, -0.5, 0, { w: 2.6, d: 1.4, mat: m.blackWood });
  // ledgers stacked on the counting table
  for (let i = 0; i < 5; i++) {
    const stack = i < 3 ? 0 : 1, k = i < 3 ? i : i - 3;
    F.book(ctx, 14.0 + stack * 0.55, 0.81 + k * 0.07, -0.6 + (k % 2) * 0.03, (k - 1) * 0.12 + stack * 0.4, { w: 0.34, t: 0.07, d: 0.48, mat: k % 2 ? m.blackWood : m.leather });
  }
  F.candelabra(ctx, 15.6, -0.5, { y: 0.81, arms: 3, height: 0.45, floor: false, intensity: 3 });
  // vault door surround
  const p = wallPoint(R, 'e', -1);
  // a riveted steel surround: jambs on plinth blocks, a lintel and a
  // keystone bearing the Eye
  const jamb = P('vaultJamb', () => new RoundedBoxGeometry(0.25, 2.82, 0.45, 2, 0.02));
  const block = P('vaultJambBase', () => new RoundedBoxGeometry(0.3, 0.32, 0.53, 2, 0.025));
  for (const z of [-2.35, 0.35]) {
    ctx.b.add(jamb, m.vaultSteel, mtx(p.x - 0.12, 1.41, z));
    ctx.b.add(block, m.vaultSteel, mtx(p.x - 0.145, 0.16, z));
    F.rivetedStrap(ctx, V(p.x - 0.245, 0.36, z), V(p.x - 0.245, 2.78, z), '-x', { w: 0.16, t: 0.02 });
  }
  ctx.b.add(P('vaultLintel', () => new RoundedBoxGeometry(0.32, 0.44, 3.4, 2, 0.025)), m.vaultSteel, mtx(p.x - 0.16, 3.04, -1));
  F.rivetedStrap(ctx, V(p.x - 0.32, 3.04, -2.65), V(p.x - 0.32, 3.04, 0.65), '-x', { w: 0.2, t: 0.02 });
  ctx.b.add(P('vaultKeystone', () => {
    const k = new THREE.Shape();
    k.moveTo(-0.2, 0); k.lineTo(0.2, 0); k.lineTo(0.27, 0.62); k.lineTo(-0.27, 0.62); k.closePath();
    const g = new THREE.ExtrudeGeometry(k, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 });
    return g.rotateY(-Math.PI / 2);
  }), m.vaultSteel, mtx(p.x - 0.3, 2.74, -1));
  ctx.b.add(new THREE.PlaneGeometry(0.34, 0.34), m.eyeGold, mtx(p.x - 0.42, 3.07, -1, 0, -Math.PI / 2, 0));
  F.sconce(ctx, p.x, 2.6, -3.2, p.ry, { intensity: 2.2 });
  F.sconce(ctx, p.x, 2.6, 1.2, p.ry, { intensity: 2.2, light: false });
  prop(ctx, 'treasure_chest', 18.8, -5.45, -Math.PI / 2 + 0.15, { width: 0.95 });
  wallProp(ctx, R, 'e', 2.9, 0.6, 'GothicCabinet_01', { width: 1.6 }, { tall: true });
}

function furnishVault(ctx) {
  const R = ROOMS.vault;
  const m = materials();
  const t = WALL_T;
  const levels = [0.6, 1.4, 2.2];
  for (const side of [-1, 1]) {
    const z = side < 0 ? R.z0 + 0.6 : R.z1 - 0.6;
    F.vaultRack(ctx, 22.2, z, side < 0 ? 0 : Math.PI, { levels });
    levels.forEach((y, lvl) => {
      if (lvl === 0) {
        // deeds and bonds in strongboxes on the lowest shelf
        for (let i = 0; i < 5; i++) F.deedBox(ctx, 21.0 + i * 0.58 + (i % 2) * 0.04, y + 0.025, z, (side > 0 ? Math.PI : 0) + (i % 3 - 1) * 0.05, { mat: i % 2 ? m.blackWood : m.leather });
      } else {
        for (let i = 0; i < 5; i++) F.goldStack(ctx, 21.0 + i * 0.6, y + 0.025, z, lvl === 1 ? 3 : 2 + (i % 2), i + lvl * 7 + (side > 0 ? 3 : 0));
      }
    });
    addCollider(20.4, z - 0.35, 23.8, z + 0.35);
  }
  // riveted straps over the plate walls: standards on the end walls and
  // bands at the dado and under the ceiling
  const xe = R.x1 - t, xw = R.x0 + t, zn = R.z0 + t, zs = R.z1 - t;
  for (const z of [-2.75, 0.75]) F.rivetedStrap(ctx, V(xe, 0.12, z), V(xe, R.h - 0.05, z), '-x');
  for (const z of [-2.75, 0.75]) F.rivetedStrap(ctx, V(xw, 0.12, z), V(xw, R.h - 0.05, z), 'x');
  F.rivetedStrap(ctx, V(xe, R.h - 0.3, zn), V(xe, R.h - 0.3, zs), '-x', { w: 0.1, t: 0.03 });
  for (const [za, zb] of [[zn, -2.2], [0.2, zs]]) F.rivetedStrap(ctx, V(xe, 1.0, za), V(xe, 1.0, zb), '-x', { w: 0.1, t: 0.03 });
  // and in the far wall, behind the Ledger, the doors of the house the
  // Order itself answers to: red leaves, each bearing a gilt wheel
  F.wheelDoors(ctx, xe, -1, -Math.PI / 2);
  for (const y of [1.0, R.h - 0.3]) for (const [za, zb] of [[zn, -2.3], [0.3, zs]]) F.rivetedStrap(ctx, V(xw, y, za), V(xw, y, zb), 'x', { w: 0.1, t: 0.03 });
  for (const z of [zn, zs]) F.rivetedStrap(ctx, V(xw, R.h - 0.3, z), V(xe, R.h - 0.3, z), z < 0 ? 'z' : '-z', { w: 0.1, t: 0.03 });
  // pedestal for the Ledger and the key
  F.plinth(ctx, 23.2, -1, { h: 1.06, a: 0.42 });
  addCollider(22.75, -1.55, 23.7, -0.45, { tall: false });
  // an iron lantern over the middle of the room, and the ledger's candles
  const lan = placeModel(ctx, 'lantern_chandelier_01', 22.0, R.h - 0.14, -1, 0.3, { height: 0.72 }, { anchor: 'hang' });
  if (lan) {
    ctx.b.put(P('rod'), m.iron, 22.0, R.h - 0.07, -1, 0, 0, 0, 0.6, 0.14, 0.6);
    const c = new THREE.Box3().setFromObject(lan).getCenter(new THREE.Vector3());
    ctx.lights.addFlame(ctx.room, V(c.x, c.y - 0.05, c.z), 0.05);
    ctx.lights.addSource(ctx.room, V(c.x, c.y - 0.2, c.z), { color: 0xffb46a, intensity: 3.5, range: 6, flicker: 0.06, shadow: true });
  } else F.lantern(ctx, 22.0, -1, R.h, { drop: 0.55, intensity: 3.5, range: 6 });
  F.candelabra(ctx, 23.3, 0.6, { arms: 3, height: 1.2, intensity: 1.5 });
}

function furnishSanctum(ctx) {
  const R = ROOMS.sanctum;
  const m = materials();
  const b = ctx.b;
  const cz = -37;
  // circle inlay
  b.put(P('circle', () => new THREE.RingGeometry(4.1, 4.35, 64)), m.gold, 0, 0.01, cz, 0, -Math.PI / 2);
  b.put(P('circle2', () => new THREE.RingGeometry(2.0, 2.08, 64)), m.oldGold, 0, 0.01, cz, 0, -Math.PI / 2);
  b.add(new THREE.PlaneGeometry(3.6, 3.6), m.mosaic, mtx(0, 0.012, cz, -Math.PI / 2, 0, 0));
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const r = 4.6 + (i % 2) * 0.15;
    F.candle(ctx, Math.cos(a) * r, 0, cz + Math.sin(a) * r, { tall: 0.25 + (i % 3) * 0.12, red: i % 2 === 0 });
  }
  ctx.lights.addSource(ctx.room, V(0, 2.72, cz), { color: 0xff3a2a, intensity: 18, range: 12, flicker: 0.12, bias: 6, shadow: true, halo: 0.45 });
  // its source: a ruby sanctuary lamp hung over the circle
  F.sanctuaryLamp(ctx, 0, 3.15, cz, R.h - 0.15);
  // altar
  {
    // black marble on two steps, a moulded cornice under a white mensa, and
    // a crimson frontal embroidered with the Eye, fringed in gold
    const az = -43.2, w = 3.2, d = 1.1, h = 1.14;
    const slab = (sw, sh, sd, y, mat) => b.add(worldBox(sw, sh, sd, 1), mat, mtx(0, y, az));
    slab(w + 0.6, 0.12, d + 0.6, 0.06, m.marbleBlack);
    slab(w + 0.3, 0.1, d + 0.3, 0.17, m.marbleBlack);
    slab(w, h - 0.29, d, 0.22 + (h - 0.29) / 2, m.marbleBlack);
    // a base and a cornice run round the block, gilt beads above and below the dado
    const UP = V(0, 1, 0);
    const ring = (y) => [V(-w / 2, y, az - d / 2), V(w / 2, y, az - d / 2), V(w / 2, y, az + d / 2), V(-w / 2, y, az + d / 2)];
    const runRound = (prof, y, mat) => {
      const path = ring(y);
      b.add(sweep(prof, path, { closed: true, side: sideToward(path, UP, V(0, y, az - 5)) }), mat);
    };
    const torus = [];
    for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI; torus.push([0.06 + Math.cos(a) * 0.035, 0.045 + Math.sin(a) * 0.035]); }
    runRound([[0, 0], [0.06, 0], ...torus.slice(1), [0.05, 0.08], [0.03, 0.1], [0.022, 0.13], [0.012, 0.15], [0, 0.155]], 0.22, m.marbleBlack);
    const bead = [[0, -0.012], [0.007, -0.01], [0.011, -0.005], [0.012, 0], [0.011, 0.005], [0.007, 0.01], [0, 0.012]];
    runRound(bead, 0.42, m.oldGold);
    runRound(bead, h - 0.285, m.oldGold);
    runRound(PROFILES.cornice.map(([a, c]) => [a * 0.3, c * 0.3]), h - 0.07, m.marbleBlack);
    slab(w + 0.3, 0.07, d + 0.3, h - 0.035, m.agedMarble);
    const fw = 1.5, fh = h - 0.76, fz = az + d / 2 + 0.014;
    b.add(P('frontal', () => {
      const g = new THREE.PlaneGeometry(fw, fh, 48, 4);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i);
        p.setZ(i, 0.008 * Math.sin(x * 26) * (0.4 + 0.6 * (0.5 - y / fh)));
      }
      g.computeVertexNormals();
      return g;
    }), m.velvet, mtx(0, h - 0.31 - fh / 2, fz));
    b.add(new THREE.PlaneGeometry(0.36, 0.36), m.eyeGold, mtx(0, h - 0.31 - fh * 0.5, fz + 0.012));
    b.add(worldBox(fw + 0.04, 0.035, 0.03, 1), m.oldGold, mtx(0, h - 0.325, fz));
    b.add(worldBox(fw + 0.04, 0.02, 0.025, 1), m.oldGold, mtx(0, h - 0.31 - fh, fz + 0.004));
    for (let i = 0; i < 40; i++) {
      const x = -fw / 2 + (i + 0.5) * (fw / 40);
      b.put(P('tassel', () => new THREE.CylinderGeometry(0.006, 0.011, 0.07, 6)), m.gold, x, h - 0.31 - fh - 0.045, fz + 0.006);
    }
  }
  addCollider(-1.9, -44.1, 1.9, -42.3);
  b.put(P('chaliceLathe', () => new THREE.LatheGeometry([[0, 0], [0.07, 0], [0.07, 0.01], [0.03, 0.03], [0.012, 0.06], [0.02, 0.1], [0.012, 0.13], [0.03, 0.15], [0.075, 0.2], [0.085, 0.27], [0.08, 0.27], [0.07, 0.21], [0.028, 0.16], [0, 0.155]].map(([r, y]) => new THREE.Vector2(r, y)), 24)), m.gold, 0, 1.14, -43.1);
  for (const sx of [-1, 1]) F.candelabra(ctx, sx * 1.4, -43.2, { y: 1.14, arms: 5, height: 0.6, floor: false, intensity: 4 });
  // two cowled guardians in aged marble keep the altar
  for (const sx of [-1, 1]) {
    const x = sx * 3.5, z = -43.3;
    F.plinth(ctx, x, z, { h: 0.62, a: 0.4 });
    F.statueFigure(ctx, x, 0.62, z, -sx * 0.3, 1.32);
    addCollider(x - 0.5, z - 0.5, x + 0.5, z + 0.5);
  }
  // the reredos behind the altar, and the great eye in glory above it
  F.reredos(ctx, 0, R.z0 + WALL_T);
  F.gloire(ctx, 0, 7.05, R.z0 + WALL_T + 0.03, 0, 5);
  b.add(new THREE.PlaneGeometry(8, 8), m.eyeGlow, mtx(0, 7.75, R.z0 + WALL_T + 0.012));
  ctx.lights.addSource(ctx.room, V(0, 6.4, R.z0 + 1.6), { color: 0xffb050, intensity: 10, range: 9, flicker: 0.04, halo: 0.08 });
  // pillars and banners
  for (const sx of [-1, 1]) {
    for (const z of [-31.5, -35, -38.5]) {
      // the piers carry the vault's transverse arches, tied back to the wall
      F.stonePier(ctx, sx * 5.7, z, R.vault, { r: 0.42, seed: z * sx });
      b.add(F.corbelGeometry(1.15, 0.36, 1.05, 0.62), m.stoneWall, mtx(sx * 5.55, R.vault - 0.05, z, 0, sx < 0 ? Math.PI : 0, 0));
    }
    for (const z of [-33.2, -36.8]) {
      const p = wallPoint(R, sx < 0 ? 'w' : 'e', z);
      F.banner(ctx, p.x, 6.5, p.z, p.ry, { w: 1.4, h: 5 });
    }
  }
  for (const sx of [-1, 1]) {
    const p = wallPoint(R, sx < 0 ? 'w' : 'e', -40.5);
    F.sconce(ctx, p.x, 2.6, p.z, p.ry, { intensity: 2 });
  }
  // the stair to the crypt: iron gate in the east niche
  const gx = R.x1 - WALL_T - 0.05;
  if (!placeModel(ctx, 'large_iron_gate', gx, 0, -42.5, -Math.PI / 2, { width: 1.85, height: 3.15, stretch: true })) {
    for (let i = 0; i < 9; i++) {
      b.put(P('rod'), m.iron, gx, 1.55, -43.3 + i * 0.2, 0, 0, 0, 1.4, 3.1, 1.4);
    }
    b.add(worldBox(0.08, 0.1, 1.9, 1), m.iron, mtx(gx, 3.05, -42.5));
    b.add(worldBox(0.08, 0.1, 1.9, 1), m.iron, mtx(gx, 1.5, -42.5));
  }
  // a stair descending into darkness beyond the gate
  for (let i = 0; i < 8; i++) {
    const top = -0.2 * (i + 1);
    b.add(worldBox(0.4, 2, 1.8, 1.6), m.ashlar || m.stoneWall, mtx(R.x1 + 0.2 + i * 0.4, top - 1, -42.5));
  }
  // and the glow of the crypt's torches coming up it
  ctx.lights.addSource(ctx.room, V(R.x1 + 3.0, -0.6, -42.5), { intensity: 1.0, range: 4, flicker: 0.1 });
  for (const sz of [-1, 1]) b.add(worldBox(3.6, 6, 0.3, 2), m.stoneWall, mtx(R.x1 + 1.8, 0, -42.5 + sz * 1.05));
  b.add(worldBox(3.6, 0.3, 2.4, 2), m.stoneWall, mtx(R.x1 + 1.8, 3.25, -42.5));
}

function furnishCrypt(ctx) {
  const R = ROOMS.crypt;
  const m = materials();
  const b = ctx.b;
  // stubby vault pillars
  for (const x of [56, 60, 64]) for (const z of [-34, -38, -42]) {
    if (x === 56 && z === -42) continue;
    F.stonePier(ctx, x, z, R.vault, { r: 0.4, seed: x + z });
  }
  // sarcophagi
  for (const [x, z, ry] of [[58, -32.4, Math.PI / 2], [62, -32.4, Math.PI / 2], [54.4, -36, 0], [66.2, -36, 0], [66.2, -40.5, 0], [62, -44.2, Math.PI / 2]]) {
    F.sarcophagus(ctx, x, z, ry);
  }
  F.flushPleurants(ctx);
  // ledger stones let into the floor of the aisles, read from the stair
  const LEDGERS = [
    [58, -36, 'arms', ['ICI REPOSE', 'HAUT ET PUISSANT', 'SEIGNEUR ARMAND', 'COMTE DE VAUCLAIR', '1689 \u00b7 1744', 'PRIEZ DIEU', 'POUR SON \u00c2ME']],
    [62, -36, 'skull', ['CI GIST', 'DAME H\u00c9L\u00c8NE', "D'ORSENNE", '\u00c9POUSE DU COMTE', '1701 \u00b7 1758', 'MEMENTO MORI']],
    [62, -40, 'eye', ['FRATER', 'OCULUS VIGILANS', 'QUI VIDIT', 'ET TACUIT', 'M \u00b7 DCC \u00b7 LX']],
    [58, -40, 'skull', ['HIC IACET', 'LUDOVICUS', 'DE VAUCLAIR', '\u00c6TATIS SU\u00c6 XIX', 'MDCCLXI', 'VIGILATE']],
  ];
  LEDGERS.forEach(([x, z, emblem, lines], i) => {
    const t = ledgerStone(lines, emblem, 5 + i);
    // a darker, damper stone than the faces of the tombs above
    const mat = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, roughnessMap: t.roughness, roughness: 1, color: 0xa09a8e, envMapIntensity: 0.3 });
    mat.normalScale.setScalar(1.2);
    b.add(new THREE.PlaneGeometry(0.9, 1.9), mat, mtx(x, 0.006, z, -Math.PI / 2, 0, 0));
  });
  // ossuary shelves: rows of skulls, and between them the long bones stacked
  // ends outward, as in the old charnel houses
  const skulls = [];
  // a thigh bone: the shaft, twin knuckles of the knee at one end, the
  // ball of the hip set out on its neck beside the trochanter at the other
  const bone = P('longbone2', () => {
    const shaft = new THREE.LatheGeometry([
      [0.012, 0.02], [0.019, 0.034], [0.013, 0.07], [0.0105, 0.2], [0.012, 0.3], [0.016, 0.34], [0.015, 0.36],
    ].map(([r, y]) => new THREE.Vector2(r, y - 0.193)), 10);
    shaft.scale(1, 1, 0.85);
    const parts = [shaft];
    for (const sx of [-1, 1]) {
      const c = new THREE.SphereGeometry(0.0165, 10, 8);
      c.scale(1, 1.15, 1.1);
      c.translate(sx * 0.0125, 0.02 - 0.193, 0.003);
      parts.push(c);
    }
    const head = new THREE.SphereGeometry(0.02, 10, 8);
    head.translate(0.017, 0.378 - 0.193, 0);
    const neck = new THREE.CylinderGeometry(0.01, 0.013, 0.035, 8);
    neck.rotateZ(-0.8);
    neck.translate(0.009, 0.362 - 0.193, 0);
    const troch = new THREE.SphereGeometry(0.013, 8, 6);
    troch.translate(-0.011, 0.36 - 0.193, 0);
    parts.push(head, neck, troch);
    return mergeGeometries(parts.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
      return n;
    }));
  });
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const [side, u] of [['w', -33], ['w', -39], ['e', -44]]) {
    const p = wallPoint(R, side, u, 0.2);
    const c = Math.cos(p.ry), s = Math.sin(p.ry);
    const local = (o, y, d, ry = 0, rx = 0, rz = 0) => mtx(p.x + c * o + s * d, y, p.z - s * o + c * d, rx, p.ry + ry, rz);
    for (let lvl = 0; lvl < 3; lvl++) {
      b.add(worldBox(2.4, 0.06, 0.4, 1), m.stoneWall, mtx(p.x, 0.7 + lvl * 0.8, p.z, 0, p.ry, 0));
      if (lvl === 1) {
        for (let row = 0; row < 4; row++) for (let i = 0; i < 26; i++) {
          const o = -1.12 + i * 0.088 + (row % 2) * 0.044 + (rnd() - 0.5) * 0.02;
          const flip = rnd() < 0.5 ? Math.PI : 0;
          b.add(bone, m.bone, local(o, 0.76 + lvl * 0.8 + row * 0.046, (rnd() - 0.5) * 0.05, (rnd() - 0.5) * 0.12, Math.PI / 2 + flip + (rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.08));
        }
      } else {
        for (let i = 0; i < 9; i++) {
          const o = -1.04 + i * 0.26 + (rnd() - 0.5) * 0.03;
          skulls.push(local(o, 0.73 + lvl * 0.8, (rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.6, (rnd() - 0.6) * 0.12, (rnd() - 0.5) * 0.1));
        }
      }
    }
  }
  const sk = new THREE.InstancedMesh(skullGeometry(), boneMaterial(), skulls.length);
  skulls.forEach((mt, i) => {
    sk.setMatrixAt(i, mt);
    const t = rnd();
    sk.setColorAt(i, new THREE.Color().setRGB(0.92 + 0.08 * t, 0.86 + 0.1 * t, 0.74 + 0.16 * t));
  });
  sk.castShadow = sk.receiveShadow = true;
  ctx.group.add(sk);
  skullGeometryLow().then((g) => { sk.geometry = g; });
  // the bier where Élise lies
  const bx = BIER.x, bz = BIER.z;
  F.sarcophagus(ctx, bx, bz, Math.PI / 2, { pall: true, len: BIER.len, wid: BIER.wid });
  for (const [x, z] of [[-1.5, -0.8], [1.5, -0.8], [-1.5, 0.8], [1.5, 0.8], [0, -1.0], [0, 1.0]]) {
    F.candle(ctx, bx + x, 0, bz + z, { tall: 0.5 + Math.random() * 0.3 });
  }
  ctx.lights.addSource(ctx.room, V(bx - 0.4, 2.7, bz + 1.3), { intensity: 7, range: 8, flicker: 0.12, bias: 3, shadow: true });
  // chains on the wall
  for (let i = 0; i < 10; i++) b.put(P('link'), m.iron, R.x0 + WALL_T + 0.05, 2.4 - i * 0.07, bz + 0.3, Math.PI / 2, 0, i % 2 ? Math.PI / 2 : 0, 2);
  // iron lanterns hung between the pillars
  for (const [x, z, lit] of [[58, -36, true], [62, -40, false], [62, -36, false]]) {
    const o = placeModel(ctx, 'lantern_chandelier_01', x, R.h - 0.6, z, 0.4, { height: 0.9 }, { anchor: 'hang' });
    if (!o) break;
    b.put(P('rod'), m.iron, x, R.h - 0.3, z, 0, 0, 0, 0.6, 0.62, 0.6);
    const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
    ctx.lights.addFlame(ctx.room, V(c.x, c.y - 0.05, c.z), 0.05);
    if (lit) ctx.lights.addSource(ctx.room, V(c.x, c.y - 0.2, c.z), { intensity: 2.4, range: 7, flicker: 0.1 });
  }
  // torches
  for (const [side, u] of [['e', -33], ['w', -36], ['n', 60], ['e', -38.4]]) {
    const p = wallPoint(R, side, u);
    F.sconce(ctx, p.x, 2.3, p.z, p.ry, { intensity: 2.6, range: 7 });
  }
  // the stair you came down, rising back toward the sanctum
  for (let i = 0; i < 8; i++) {
    const hgt = 0.2 * (i + 1);
    b.add(worldBox(2.0, hgt, 0.4, 1.6), m.ashlar || m.stoneWall, mtx(65.5, hgt / 2, R.z1 + 0.2 + i * 0.4));
  }
  // a candle on the stair wall, so the steps show out of the dark
  F.sconce(ctx, 64.52, 2.3, R.z1 + 1.1, Math.PI / 2, { intensity: 1.8, range: 4.5 });
  for (const sx of [-1, 1]) b.add(worldBox(0.3, 6, 3.6, 2), m.stoneWall, mtx(65.5 + sx * 1.15, 1.5, R.z1 + 1.8));
  b.add(worldBox(2.6, 0.3, 3.6, 2), m.stoneWall, mtx(65.5, 3.35, R.z1 + 1.8));
  // a little of the Sanctum's red light spills down the stair
  ctx.lights.addSource(ctx.room, V(65.5, 2.6, R.z1 + 3.0), { color: 0xff6a3a, intensity: 1.6, range: 4.5, flicker: 0.08 });
}

// ------------------------------------------------------------ doors

// A panelled door leaf, hinged at x = 0 and `w` wide: stiles and rails
// framing three raised, fielded panels on each face (a short one at the top,
// a tall one in the middle, one at the foot), each held by a bolection
// moulding. Returns geometries for the frame, the fields and the mouldings.
function doorLeafGeometry(w, h, d = 0.12) {
  return P(`leaf-${w}-${h}-${d}`, () => {
    const frame = [], field = [], trim = [];
    const slab = new THREE.BoxGeometry(w, h, d);
    slab.translate(w / 2, h / 2, 0);
    frame.push(slab);
    const st = Math.min(0.2, w * 0.13);
    // three fields on a tall leaf; a short one has a low field and a tall one
    const rows = h >= 3 ? [[0.32, 1.25], [1.52, h - 1.25], [h - 1.0, h - 0.22]] : [[0.24, h * 0.36], [h * 0.36 + 0.2, h - 0.2]];
    for (const [y0, y1] of rows) {
      const x0 = st, x1 = w - st;
      const pw = x1 - x0, ph = y1 - y0;
      for (const face of [1, -1]) {
        // the field: a slab chamfered up from the frame
        const sh = new THREE.Shape();
        sh.moveTo(-pw / 2 + 0.11, -ph / 2 + 0.11); sh.lineTo(pw / 2 - 0.11, -ph / 2 + 0.11); sh.lineTo(pw / 2 - 0.11, ph / 2 - 0.11); sh.lineTo(-pw / 2 + 0.11, ph / 2 - 0.11); sh.closePath();
        const g = new THREE.ExtrudeGeometry(sh, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.06, bevelSegments: 1 });
        if (face < 0) g.rotateY(Math.PI);
        g.translate(x0 + pw / 2, y0 + ph / 2, face * d / 2);
        field.push(g);
        // the bolection moulding round it, standing proud of the frame
        const z = face * d / 2;
        const path = [new THREE.Vector3(x0, y0, z), new THREE.Vector3(x1, y0, z), new THREE.Vector3(x1, y1, z), new THREE.Vector3(x0, y1, z)];
        const up = new THREE.Vector3(0, 0, face);
        trim.push(sweep(PROFILES.bolection.map(([a, b]) => [a * 0.8, b * 0.8]), path, { up, closed: true, side: sideToward(path, up, new THREE.Vector3(x0 + pw / 2, y0 + ph / 2, z)) }));
      }
    }
    const strip = (list) => mergeGeometries(list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(name)) n.deleteAttribute(name);
      return n;
    }));
    return { frame: strip(frame), field: strip(field), trim: strip(trim) };
  });
}

function makeDoorLeaf(w, h, mat, fieldMat, trimMat) {
  const g = new THREE.Group();
  const geo = doorLeafGeometry(w, h);
  g.add(new THREE.Mesh(geo.frame, mat), new THREE.Mesh(geo.field, fieldMat), new THREE.Mesh(geo.trim, trimMat));
  return g;
}

export function buildWorld(scene, lights) {
  const m = materials();
  MIRRORS = [];
  m.mirror = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.32, metalness: 0.7, envMapIntensity: 0.3 });
  const roomGroups = {};
  const furnish = {
    foyer: furnishFoyer, ballroom: furnishBallroom, library: furnishLibrary, study: furnishStudy,
    gallery: furnishGallery, archive: furnishArchive, vault: furnishVault, sanctum: furnishSanctum, crypt: furnishCrypt,
  };
  for (const id in ROOMS) {
    const g = new THREE.Group();
    g.name = id;
    scene.add(g);
    roomGroups[id] = g;
    const ctx = { b: new Batcher(), room: id, lights, group: g };
    buildShell(id, ROOMS[id], ctx);
    furnish[id](ctx);
    ctx.b.finalize(g);
  }
  lights.buildFlames(roomGroups);

  // --- Dynamic doors.
  const sanctumDoor = { leaves: [], open: 0, target: 0, collider: null, door: DOORS.find((d) => d.id === 'ballroom-sanctum') };
  {
    const w = 1.5, h = 5;
    for (const sx of [-1, 1]) {
      const leaf = makeDoorLeaf(w, h, m.blackWood, m.velvet, m.gold);
      const pivot = new THREE.Group();
      pivot.position.set(sx * 1.5, 0, -29 + 0.15);
      if (sx > 0) leaf.scale.x = -1;
      pivot.add(leaf);
      pivot.userData.sx = sx;
      roomGroups.ballroom.add(pivot);
      sanctumDoor.leaves.push(pivot);
    }
    sanctumDoor.collider = addCollider(-1.5, -29.3, 1.5, -28.9);
    // shut, the leaves stop the camera as the wall does
    sanctumDoor.occluder = addOccluder(-1.5, 0, -29.3, 1.5, 5, -28.8);
  }
  const vaultDoor = { leaves: [], open: 0, target: 0, collider: null, door: DOORS.find((d) => d.id === 'archive-vault') };
  {
    const pivot = new THREE.Group();
    pivot.position.set(19.55, 0, 0.1);
    const vd = F.vaultDoorGeometry();
    for (const [g, mat] of [[vd.steel, m.vaultSteel], [vd.brass, m.brass], [vd.iron, m.iron], [vd.dark, m.void]]) {
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      pivot.add(mesh);
    }
    roomGroups.archive.add(pivot);
    vaultDoor.leaves.push(pivot);
    vaultDoor.collider = addCollider(19.6, -2.1, 20.0, 0.1);
    vaultDoor.occluder = addOccluder(19.5, 0, -2.1, 20.0, 2.6, 0.1);
  }

  const animateDoors = (dt) => {
    for (const D of [sanctumDoor, vaultDoor]) {
      if (D.open === D.target) continue;
      D.open += Math.sign(D.target - D.open) * dt * 0.45;
      D.open = Math.max(0, Math.min(1, D.open));
      // the camera may look through once the leaves have swung most of the way
      D.occluder.active = D.open < 0.6;
      const e = D.open * D.open * (3 - 2 * D.open);
      if (D === sanctumDoor) {
        for (const p of D.leaves) p.rotation.y = -p.userData.sx * e * 1.45;
      } else {
        D.leaves[0].rotation.y = e * 1.6;
      }
    }
  };

  const openDoor = (D) => {
    D.target = 1;
    D.collider.active = false;
    D.door.open = true;
    if (D === vaultDoor) addCollider(17.3, -0.05, 19.7, 0.3);
  };

  return {
    roomGroups,
    mirrors: MIRRORS,
    sanctumDoor,
    vaultDoor,
    openDoor,
    animateDoors,
  };
}
