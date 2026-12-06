// Procedural locomotion for a figure with jointed legs: every frame the feet
// are placed on the floor along a stride (planted while they bear weight, so
// they never skate, lifted and rolled heel-to-toe while they swing) and the
// legs reach them with two-bone IK. The pelvis bobs and shifts over the
// standing foot, the arms counter-swing with bending elbows, and at rest the
// figure breathes, shifts its weight and follows the camera with its eyes.
import * as THREE from 'three';
import { damp, clamp, wrapAngle } from './util.js';

const TAU = Math.PI * 2;
const sm = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const _inv = new THREE.Matrix4();
const _t = new THREE.Vector3();

export class Gait {
  constructor(ch) {
    this.ch = ch;
    const d = ch.dims;
    this.a = d.thigh;
    this.b = d.shin;
    this.ankleH = d.ankle;
    this.hipY = d.thigh + d.shin + d.ankle;
    this.p = 0;
    this.w = 0;
    this.run = 0;
    this.crouch = 0;
    this.turn = 0;
    this.headYaw = 0;
    this.headPitch = 0;
    this.lastFacing = null;
    this.feet = [new THREE.Vector3(), new THREE.Vector3()];
    this.pitch = [0, 0];
    this.onStep = null;
    this.armBase = ch.arms.map((a) => a.position.clone());
  }

  // speed: ground speed (m/s); mode: 'walk' | 'hurry' | 'sneak';
  // look: {yaw, pitch} the head should turn toward, relative to the body
  update(dt, t, { speed, moving, mode, facing, look }) {
    const ch = this.ch;
    if (this.lastFacing === null) this.lastFacing = facing;
    const yawRate = wrapAngle(facing - this.lastFacing) / Math.max(dt, 1e-4);
    this.lastFacing = facing;
    this.turn = damp(this.turn, clamp(yawRate, -4, 4), 6, dt);
    // turning on the spot, the feet step round rather than spin in place
    const turnStep = clamp(Math.abs(this.turn) / 2.5, 0, 1) * (1 - clamp((moving ? speed : 0) / 0.8, 0, 1));
    const v = Math.max(moving ? speed : 0, turnStep * 1.1);
    this.w = damp(this.w, v > 0.15 ? 1 : 0, v > 0.15 ? 7 : 5, dt);
    this.run = damp(this.run, sm(2.6, 4.2, v), 4, dt);
    this.crouch = damp(this.crouch, mode === 'sneak' ? 1 : 0, 6, dt);

    const run = this.run, cr = this.crouch, w = this.w;
    // sneaking: long, slow, careful steps, each foot down a long while
    const S = lerp(clamp(0.35 + 0.25 * v, 0.45, 0.86), 0.92, run) * (1 + cr * 0.08) * (1 - turnStep * 0.8);
    const duty = lerp(lerp(0.6, 0.3, run), 0.68, cr);
    const freq = lerp(Math.max(0.55, (v * duty) / S), 1.7, turnStep);
    const prevP = this.p;
    this._freq = freq;
    if (w > 0.01) this.p = (this.p + dt * freq) % 1;
    // (the swing knee bends most just after the toe leaves the floor: the
    // foot rises early and high behind, then reaches forward low for the heel)
    const lift = lerp(0.15, 0.26, run) * (1 - 0.45 * cr);

    // ---- pelvis
    const p = this.p;
    const walkBob = -(0.03 + 0.028 * Math.cos(2 * TAU * p));
    const runBob = -(0.06 + 0.04 * Math.cos(2 * TAU * (p - duty / 2)));
    const breath = Math.sin(t * 1.35);
    // standing, the weight rests on one leg a good while, then shifts over
    // to the other: the hips over the standing foot, the other knee eased
    const hold = Math.tanh(2.6 * Math.sin(t * 0.36 + 0.6)) * (1 - cr);
    const shift = hold * 0.03 + Math.sin(t * 0.83 + 1.3) * 0.005;
    const body = ch.body;
    // the sneak bends at the hips, the pelvis staying over the feet; a run
    // leans the whole body from the ground
    const hipLean = cr * 0.3;
    body.position.y = w * lerp(walkBob, runBob, run) * (1 - cr * 0.5) - cr * 0.13 + this.hipY * (1 - Math.cos(hipLean)) + (1 - w) * (breath * 0.003 - Math.abs(hold) * 0.012);
    body.position.z = -this.hipY * Math.sin(hipLean);
    body.position.x = w * Math.sin(TAU * (p + 0.08)) * -0.022 * (1 - run * 0.6) + (1 - w) * shift;
    body.rotation.x = hipLean + w * lerp(0.04, 0.22, run) + (1 - w) * breath * 0.006;
    body.rotation.z = w * Math.sin(TAU * p) * 0.025 + (1 - w) * shift * -0.4 - this.turn * 0.035 * Math.min(1, v / 2);
    body.rotation.y = w * Math.sin(TAU * p) * lerp(0.05, 0.1, run);
    body.updateMatrix();
    _inv.copy(body.matrix).invert();

    // ---- feet: a phase each, half a cycle apart
    let struck = false;
    for (let i = 0; i < 2; i++) {
      const leg = ch.legs[i];
      const side = Math.sign(leg.position.x);
      const q = (p + i * 0.5) % 1;
      const qPrev = (prevP + i * 0.5) % 1;
      if (w > 0.3 && q < qPrev) struck = true;
      let z, y = 0, pitch;
      if (q < duty) {
        const u = q / duty;
        z = S * (0.5 - u);
        pitch = -0.3 * (1 - sm(0, 0.18, u)) * (1 - run * 0.7) + lerp(0.6, 0.9, run) * Math.pow(sm(0.55, 1, u), 1.5);
      } else {
        const u = (q - duty) / (1 - duty);
        z = S * (-0.5 + u - Math.sin(TAU * u) / TAU);
        y = lift * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, 0.75) * 1.1)), 1.3);
        pitch = lerp(lerp(0.6, 0.9, run), -0.3 * (1 - run * 0.7), sm(0, 0.85, u));
      }
      // heel and toe roll lift the ankle
      const rise = pitch > 0 ? 0.13 * Math.sin(pitch) : 0.07 * Math.sin(-pitch);
      const gx = side * (0.105 + run * 0.01 + cr * 0.03);
      // the leg not bearing the weight: foot a little forward, heel up
      const relax = (1 - w) * Math.max(0, -side * hold);
      const restX = side * (0.115 + relax * 0.015) + (1 - w) * shift * 0.2, restZ = (i ? -0.03 : 0.04) + relax * 0.06;
      const rp = relax * 0.3;
      const f = this.feet[i].set(lerp(restX, gx, w), lerp(0, y, w) + this.ankleH + w * rise + 0.13 * Math.sin(rp), lerp(restZ, z, w));
      this.pitch[i] = w * pitch + rp;
      // into body space, then reach
      _t.copy(f).applyMatrix4(_inv);
      this.reach(leg, _t, this.pitch[i]);
      leg.userData.ankle.rotation.y = side * 0.12;
    }
    if (struck && this.onStep) this.onStep();

    // ---- coat skirts: pushed by the knees, trailing in a run, swinging out in a turn
    const sw = ch.sway;
    if (sw) {
      const left = ch.legs[0].position.x < 0 ? 0 : 1;
      sw.legs.value.x = this.feet[left].z * 0.6;
      sw.legs.value.y = this.feet[1 - left].z * 0.6;
      // bent at the hips the skirts would swing out behind: they hang instead
      sw.lag.value.set(-this.turn * 0.12 * Math.min(1, v / 2), -(0.06 * w + 0.5 * run) + Math.sin(hipLean) * 0.4, 0.04 * run, 0);
      sw.ripple.value.set(0.012 * w + 0.05 * run, t * (2 + 4 * run), 0.006 * w + 0.02 * run, 0);
    }

    // ---- arms: counter-swing to the opposite foot, elbows bending as they come forward
    ch.arms.forEach((arm, i) => {
      const side = Math.sign(arm.position.x);
      const legI = ch.legs.findIndex((l) => Math.sign(l.position.x) === side);
      const fz = legI >= 0 ? this.feet[legI].z : 0;
      // the arms pump in a run; in a sneak they barely move, held a little
      // forward and out for balance
      const sw0 = (fz / (S * 0.5 + 1e-3)) * w * lerp(0.32, 0.85, run) * (1 - cr * 0.65);
      // (forward only to the chest in a run, the elbow doing the rest)
      const swing = sw0 < 0 ? sw0 * lerp(1, 0.7, run) : sw0;
      arm.rotation.x = swing - cr * 0.42 + (1 - w) * Math.sin(t * 1.35 + i) * 0.015;
      arm.rotation.z = side * (0.09 + run * 0.12 + cr * 0.14);
      arm.position.y = this.armBase[i].y + (1 - w) * breath * 0.0035;
      const elbow = arm.userData.elbow;
      if (elbow) elbow.rotation.x = -(0.18 + w * (0.12 + Math.max(0, -swing) * 0.6) + run * 1.25 + cr * 0.7);
      // the hand trails the swing at a loose wrist, and catches up as it turns
      const hand = arm.userData.hand;
      if (hand) {
        const u = arm.userData;
        const vel = u.prevSwing === undefined ? 0 : (arm.rotation.x - u.prevSwing) / Math.max(dt, 1e-3);
        u.prevSwing = arm.rotation.x;
        u.wrist = damp(u.wrist || 0, clamp(-vel * 0.07, -0.3, 0.3), 9, dt);
        hand.rotation.x = u.wrist;
      }
    });

    // the coat's body creased by the arms' swing
    if (sw && sw.arms) {
      for (const arm of ch.arms) {
        const k = arm.position.x > 0 ? 'x' : 'y';
        sw.arms.value[k] = arm.rotation.x + cr * 0.42;
      }
    }

    // ---- head: steadied against the bob, eyes on where the camera looks
    const lookYaw = look ? clamp(look.yaw, -1.1, 1.1) * (Math.abs(look.yaw) < 1.9 ? 1 : 0) : 0;
    this.headYaw = damp(this.headYaw, lookYaw * (1 - w * 0.6), 4, dt);

    // ---- the chest, where the figure has a spine: it turns against the
    // pelvis, the shoulder going forward with the arm that swings forward
    // (the arms' swing is the measure of it), and stays level while the
    // hips rock; at rest it rises and falls with the breath and takes a
    // share of a turn of the head, so that looking round is the body's as
    // well as the neck's
    const chest = ch.chest;
    let cx = 0, cy = 0, cz = 0;
    if (chest) {
      let twist = 0;
      ch.arms.forEach((arm) => { twist += Math.sign(arm.position.x) * arm.rotation.x; });
      this.chestLook = damp(this.chestLook || 0, this.headYaw * 0.3 * (1 - w * 0.5), 3, dt);
      cy = twist * lerp(0.1, 0.09, run) * (1 - cr * 0.5) - body.rotation.y + this.chestLook;
      cz = -w * Math.sin(TAU * p) * 0.025 * 1.3;
      cx = w * run * 0.05 + cr * 0.06 - (1 - w) * breath * 0.007;
      chest.rotation.set(cx, cy, cz, 'YXZ');
    }
    this.headPitch = damp(this.headPitch, (look ? clamp(look.pitch, -0.4, 0.5) * 0.45 : 0) - (body.rotation.x + cx) * 0.7, 4, dt);
    ch.head.rotation.set(this.headPitch + (1 - w) * breath * 0.012, this.headYaw - body.rotation.y - cy, -(body.rotation.z + cz) * 0.6, 'YXZ');

    // ---- the silk hair-bag at the nape: it hangs plumb whatever the head
    // does, is kicked back off the collar by each footfall and falls again,
    // swings side to side with the hips, and trails as the figure sets off
    const bag = ch.bag;
    if (bag) {
      const rest = bag.userData.rest;
      const pitch = body.rotation.x + cx + ch.head.rotation.x, roll = body.rotation.z + cz + ch.head.rotation.z;
      const kick = (0.5 + 0.5 * Math.sin(2 * TAU * p - 1.4)) ** 2 * w * lerp(0.1, 0.24, run);
      this.bagLag = damp(this.bagLag || 0, Math.min(0.25, Math.abs(v - (this._bagV || 0)) / Math.max(dt, 1e-3) * 0.02), 3, dt);
      this._bagV = v;
      bag.rotation.x = rest.x - pitch * 0.85 + kick + this.bagLag;
      bag.rotation.z = rest.z - roll * 0.85 + Math.sin(TAU * p - 1.1) * w * lerp(0.07, 0.12, run);
    }
  }

  // Two-bone IK: hip pivot to the ankle target (both in body space), the
  // knee bending forward; the foot is then pitched to `pitch` in the world.
  reach(leg, target, pitch) {
    const a = this.a, b = this.b;
    const dx = target.x - leg.position.x, dy = target.y - leg.position.y, dz = target.z - leg.position.z;
    const d = clamp(Math.hypot(dx, dy, dz), 0.25, a + b - 1e-4);
    const gamma = Math.atan2(dx, Math.hypot(dy, dz));
    const phi = Math.atan2(dz, -dy);
    const alpha = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
    const inner = Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
    leg.rotation.set(-(phi + alpha), 0, gamma);
    const knee = leg.userData.knee, ankle = leg.userData.ankle;
    knee.rotation.x = Math.PI - inner;
    ankle.rotation.x = pitch - this.ch.body.rotation.x - leg.rotation.x - knee.rotation.x;
  }
}
