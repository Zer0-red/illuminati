// Small shared helpers.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);

// Frame-rate independent exponential approach.
export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function dampAngle(current, target, lambda, dt) {
  const d = wrapAngle(target - current);
  return current + d * (1 - Math.exp(-lambda * dt));
}

// A critically damped spring, stepped exactly: `s` is {x, v}, drawn toward
// `target` at angular frequency `omega` (it covers ~90% of the way in
// 3.9/omega seconds). Unlike damp() it starts from rest and arrives at rest:
// a body set going eases into the motion instead of jerking into it at full
// rate, and eases out of it again. With `wrap`, x is an angle.
export function spring(s, target, omega, dt, wrap = false) {
  const x0 = wrap ? -wrapAngle(target - s.x) : s.x - target;
  const e = Math.exp(-omega * dt), k = (s.v + omega * x0) * dt;
  const x = (x0 + k) * e;
  s.v = (s.v - omega * k) * e;
  s.x = wrap ? wrapAngle(target + x) : target + x;
  return s.x;
}

// The same for a vector (THREE.Vector3 or alike): `x` and `v` are vectors.
export function springVec(x, v, target, omega, dt) {
  const e = Math.exp(-omega * dt);
  for (const c of ['x', 'y', 'z']) {
    const x0 = x[c] - target[c], k = (v[c] + omega * x0) * dt;
    x[c] = target[c] + (x0 + k) * e;
    v[c] = (v[c] - omega * k) * e;
  }
}

// Probability that 2d6 + stat >= dc.
export function checkChance(stat, dc) {
  const need = dc - stat;
  let ok = 0;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b >= need) ok++;
  return ok / 36;
}

export function rollCheck(stat, dc) {
  const a = 1 + Math.floor(Math.random() * 6);
  const b = 1 + Math.floor(Math.random() * 6);
  return { success: a + b + stat >= dc, dice: [a, b], total: a + b + stat };
}
