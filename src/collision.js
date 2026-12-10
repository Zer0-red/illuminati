// 2D (XZ-plane) collision world made of axis-aligned rectangles, plus
// 3D boxes for camera occlusion and line-of-sight tests.

export const colliders = []; // {x0,z0,x1,z1,tall,active,tag}
export const occluders = []; // {x0,y0,z0,x1,y1,z1,active}

export function addCollider(x0, z0, x1, z1, opts = {}) {
  const c = {
    x0: Math.min(x0, x1), x1: Math.max(x0, x1),
    z0: Math.min(z0, z1), z1: Math.max(z0, z1),
    tall: opts.tall !== false,
    active: true,
    tag: opts.tag || null,
  };
  colliders.push(c);
  return c;
}

export function addOccluder(x0, y0, z0, x1, y1, z1) {
  const o = {
    x0: Math.min(x0, x1), x1: Math.max(x0, x1),
    y0: Math.min(y0, y1), y1: Math.max(y0, y1),
    z0: Math.min(z0, z1), z1: Math.max(z0, z1),
    active: true,
  };
  occluders.push(o);
  return o;
}

// Push a circle out of all colliders. Mutates pos {x,z}.
export function resolveCircle(pos, r) {
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.active) continue;
      if (pos.x < c.x0 - r || pos.x > c.x1 + r || pos.z < c.z0 - r || pos.z > c.z1 + r) continue;
      const cx = pos.x < c.x0 ? c.x0 : pos.x > c.x1 ? c.x1 : pos.x;
      const cz = pos.z < c.z0 ? c.z0 : pos.z > c.z1 ? c.z1 : pos.z;
      let dx = pos.x - cx, dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        const push = r - d;
        pos.x += (dx / d) * push;
        pos.z += (dz / d) * push;
      } else {
        // Centre inside the rectangle: push out along the shallowest axis.
        const l = pos.x - c.x0 + r, rr = c.x1 - pos.x + r;
        const t = pos.z - c.z0 + r, b = c.z1 - pos.z + r;
        const m = Math.min(l, rr, t, b);
        if (m === l) pos.x = c.x0 - r;
        else if (m === rr) pos.x = c.x1 + r;
        else if (m === t) pos.z = c.z0 - r;
        else pos.z = c.z1 + r;
      }
      moved = true;
    }
    if (!moved) break;
  }
}

export function moveCircle(pos, dx, dz, r) {
  // Sub-step to avoid tunnelling on frame hitches.
  const len = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(len / (r * 0.5)));
  for (let s = 0; s < steps; s++) {
    pos.x += dx / steps;
    pos.z += dz / steps;
    resolveCircle(pos, r);
  }
}

function segRect(ax, az, bx, bz, c) {
  // Liang–Barsky style slab test of segment against rect.
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  const p = [-dx, dx, -dz, dz];
  const q = [ax - c.x0, c.x1 - ax, az - c.z0, c.z1 - az];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-9) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
  }
  return true;
}

// True if a tall collider blocks the line of sight between a and b.
export function sightBlocked(ax, az, bx, bz) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.active || !c.tall) continue;
    // Ignore rects that contain an endpoint (e.g. standing against a wall).
    if (ax > c.x0 && ax < c.x1 && az > c.z0 && az < c.z1) continue;
    if (bx > c.x0 && bx < c.x1 && bz > c.z0 && bz < c.z1) continue;
    if (segRect(ax, az, bx, bz, c)) return true;
  }
  return false;
}

// Whether a circle of radius r can go straight from a to b and stand at b:
// no collider, low ones included (tables, plinths), in the way of the
// segment or under b, each grown by r. (A rect the circle already stands
// in at a, pressed against a wall, is no hindrance to leaving it.)
export function pathClear(ax, az, bx, bz, r) {
  const g = { x0: 0, x1: 0, z0: 0, z1: 0 };
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.active) continue;
    g.x0 = c.x0 - r; g.x1 = c.x1 + r; g.z0 = c.z0 - r; g.z1 = c.z1 + r;
    if (ax > g.x0 && ax < g.x1 && az > g.z0 && az < g.z1) continue;
    if (segRect(ax, az, bx, bz, g)) return false;
  }
  return true;
}

// Returns fraction t in [0,1] along segment a->b where it first hits an occluder.
export function raycastOccluders(a, b) {
  let best = 1;
  const d = [b.x - a.x, b.y - a.y, b.z - a.z];
  const o = [a.x, a.y, a.z];
  for (let i = 0; i < occluders.length; i++) {
    const box = occluders[i];
    if (!box.active) continue;
    const mn = [box.x0, box.y0, box.z0];
    const mx = [box.x1, box.y1, box.z1];
    let t0 = 0, t1 = best, hit = true;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-9) {
        if (o[k] < mn[k] || o[k] > mx[k]) { hit = false; break; }
      } else {
        let ta = (mn[k] - o[k]) / d[k];
        let tb = (mx[k] - o[k]) / d[k];
        if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) { hit = false; break; }
      }
    }
    if (hit && t0 < best) best = t0;
  }
  return best;
}
