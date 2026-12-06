// Traces the player's gait (src/gait.js) for the coat's cloth bake
// (bake_walk.py): the figure stands, sets off and settles into a steady
// pace, and every frame at 30 fps this records the pelvis's transform and
// each hip, knee and ankle, in the game's frame with the figure walking
// toward +z, with the phase of the left foot's stride (0 at its heel
// strike) and how far into the walk, and into a run, the figure is.
//
//   node tools/cloth/trace.mjs 1.6 > /tmp/coat-walk-trace.json
//   node tools/cloth/trace.mjs 4.6 > /tmp/coat-run-trace.json
//
// The legs are the player's (legs.bin's joints, as characters.js builds
// them for a coat).
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { Gait } from '../../src/gait.js';

const V = +(process.argv[2] || 1.6);
// (standing long enough at first for the cloth to have settled)
const FPS = 30, STAND = 4.0, RAMP = 0.6;
const CYCLES = 8; // strides after the ramp: some to settle, some to keep

const buf = readFileSync(new URL('../../public/assets/humans/legs.bin', import.meta.url));
const n = buf.readUInt32LE(0);
const J = JSON.parse(buf.subarray(4, 4 + n).toString()).joints;
const dims = { thigh: J.thigh, shin: J.shin, ankle: J.ankle };

const G = () => new THREE.Group();
const root = G(), body = G(), chest = G(), head = G();
root.add(body); body.add(chest); chest.position.y = 1.0; chest.add(head);
const legs = [-1, 1].map((s) => {
  const p = G(); p.position.set(s * J.hipX, dims.thigh + dims.shin + dims.ankle, 0);
  const k = G(); k.position.y = -dims.thigh; p.add(k);
  const a = G(); a.position.y = -dims.shin; k.add(a);
  p.userData = { knee: k, ankle: a };
  body.add(p);
  return p;
});
const arms = [-1, 1].map((s) => {
  const p = G(); p.position.set(s * 0.174, 1.39, 0);
  const e = G(); p.add(e); const h = G(); e.add(h);
  p.userData = { elbow: e, hand: h };
  chest.add(p);
  return p;
});
const gait = new Gait({ body, head, chest, legs, arms, dims, sway: null, bag: null });
const L = legs.findIndex((l) => l.position.x > 0);

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const dt = 1 / FPS;
const frames = [];
let dist = 0, t = 0, cycles = 0, prevQ = 0;
const r = (v) => Math.round(v * 1e5) / 1e5;
const P = (o) => o.getWorldPosition(new THREE.Vector3()).toArray().map(r);
for (let f = 0; ; f++) {
  const v = t < STAND ? 0 : V * sm(0, 1, (t - STAND) / RAMP);
  gait.update(dt, t, { speed: v, moving: v > 0, mode: 'walk', facing: 0, look: null });
  root.position.z = dist;
  root.updateMatrixWorld(true);
  const q = (gait.p + 0.5 * L) % 1;
  if (t > STAND + RAMP && q < prevQ) cycles++;
  prevQ = q;
  frames.push({
    t: r(t), v: r(v), q: r(q), w: r(gait.w), run: r(gait.run),
    body: body.matrixWorld.elements.map(r),
    legs: legs.map((l) => ({ side: Math.sign(l.position.x), hip: P(l), knee: P(l.userData.knee), ankle: P(l.userData.ankle) })),
  });
  if (cycles >= CYCLES) break;
  t += dt;
  dist += v * dt;
}
process.stdout.write(JSON.stringify({ V, FPS, STAND, RAMP, dims, hipX: J.hipX, frames }));
