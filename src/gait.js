// Locomotion for a figure with jointed legs: every frame the feet are placed
// on the floor along a stride and the legs reach them with two-bone IK. The
// walk and the run are captured ones (walkcycle.js, runcycle.js): the path of
// each ankle and the pitch of each foot, the pelvis's bob, sway, surge, turn
// and roll, the chest turning against it and the arms' swing and bend, all
// as they were measured, the stride and cadence stretched to the pace as
// people's are, the one passing into the other as the pace rises. The sneak
// and stepping round on the spot are procedural, and blend with them; at
// rest the figure breathes, shifts its weight and follows the camera with
// its eyes.
import * as THREE from 'three';
import { damp, clamp, wrapAngle } from './util.js';
import { handShape } from './characters.js';
import { WALK } from './walkcycle.js';
import { RUN } from './runcycle.js';

const TAU = Math.PI * 2;
const sm = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const _inv = new THREE.Matrix4();
const _t = new THREE.Vector3();
const _h = new THREE.Vector3();
const _e = new THREE.Euler();
const WN = WALK.footZ.length;
// a channel of the captured stride at phase q (0 to 1, from the heel strike),
// on a periodic Catmull-Rom spline through its samples
function cyc(a, q) {
  const x = (((q % 1) + 1) % 1) * WN, i = Math.floor(x), t = x - i;
  const p0 = a[(i + WN - 1) % WN], p1 = a[i % WN], p2 = a[(i + 1) % WN], p3 = a[(i + 2) % WN];
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}
const ELBOW0 = WALK.armE.reduce((a, b) => a + b, 0) / WN;
// a channel of the captured walk and run, mixed by how far the walk has
// become a run, each scaled by its own gain
let _run = 0;
const cap = (k, q, aw = 1, ar = 1) => lerp(cyc(WALK[k], q) * aw, cyc(RUN[k], q) * ar, _run);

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
    this.free = [0, 0];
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
    // the captured cycles' share: all of a walk or a run, none of a sneak or
    // a shuffle round on the spot. A walk's cadence rises with the pace as
    // about the 0.42 power, the stride making up the rest (past a brisk walk
    // the stride lengthens no further, the steps only come quicker, and soon
    // it is a run); a run's as the 0.3 power
    _run = run;
    const mw = (1 - cr) * (1 - turnStep);
    const g = Math.min(Math.max(v, 0.25) / WALK.speed, 1.6);
    const gS = Math.min(g, 1.35);
    const fW = Math.max(v, 0.25) / ((WALK.speed * gS) / (Math.pow(gS, 0.42) / WALK.T));
    const gR = Math.max(v, 1.5) / RUN.speed;
    const fM = lerp(fW, Math.pow(gR, 0.3) / RUN.T, run);
    // (one stride for both while one becomes the other: the planted foot
    // keeps pace with the ground)
    const strideM = Math.max(v, 0.25) / fM;
    const kL = (this.a + this.b) / WALK.leg;
    const freq = lerp(lerp(Math.max(0.55, (v * duty) / S), 1.7, turnStep), fM, mw);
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
    // standing, the weight rests on one leg a good while (eight to eighteen
    // seconds), then passes to the other in a second and a half: the light
    // foot is drawn back under the body, the hips go over onto it, and the
    // foot they leave is set forward and turned out. Over the standing leg
    // the hip rides high and the other drops, the pelvis turning a little
    // toward the free side and the shoulders tilting against it
    // (`hold` is +1 with the weight on the leg on the +x side)
    const st = (this.stance ||= { on: 1, from: 1, u: 1, wait: 5, seed: 7 });
    if (w > 0.3) st.wait = Math.max(st.wait, 3);
    else st.wait -= dt;
    if (st.wait <= 0 && st.u >= 1) {
      st.seed = (st.seed * 16807) % 2147483647;
      st.from = st.on; st.on = -st.on; st.u = 0; st.wait = 8 + 10 * (st.seed / 2147483647);
    }
    st.u = Math.min(1, st.u + dt / 1.5);
    const hold = lerp(st.from, st.on, sm(0.2, 0.75, st.u)) * (1 - cr);
    const shift = hold * 0.045 + Math.sin(t * 0.83 + 1.3) * 0.004;
    const rollR = hold * 0.05;
    const body = ch.body;
    // the sneak bends at the hips, the pelvis staying over the feet; a run
    // leans the whole body from the ground
    const hipLean = cr * 0.3;
    // (the captured pelvis's channels run from the LEFT heel's strike)
    const iL = ch.legs.findIndex((l) => l.position.x > 0);
    const qL = (p + Math.max(0, iL) * 0.5) % 1;
    // the hips lower a little through the walk (the knees never quite
    // straighten), bob twice a stride, lowest as each heel strikes, and the
    // pelvis surges, sways over the standing foot, turns with the stepping
    // leg and drops on the side of the swinging one
    // (running, the hips are lowest as the foot bears the weight, and rise
    // through the flight)
    const bobM = lerp(WALK.hipH - WALK.leg, RUN.hipH - RUN.leg, run) * kL + cap('pelY', qL, kL * g, kL);
    const swayM = cap('pelX', qL, kL, kL);
    const surgeM = cap('pelZ', qL, kL * g, kL);
    const yawM = cap('pelYaw', qL, Math.pow(g, 0.6), Math.pow(gR, 0.5)), rollM = cap('pelRoll', qL), tiltM = cap('pelPitch', qL);
    body.position.y = w * lerp(lerp(walkBob, runBob, run) * (1 - cr * 0.5), bobM, mw) - cr * 0.13 + this.hipY * (1 - Math.cos(hipLean)) + (1 - w) * (breath * 0.003 - Math.abs(hold) * 0.012);
    body.position.z = -this.hipY * Math.sin(hipLean) + w * mw * surgeM;
    // (at rest the pelvis rolls about the hips, not the floor)
    body.position.x = w * lerp(Math.sin(TAU * (p + 0.08)) * -0.022 * (1 - run * 0.6), swayM, mw) + (1 - w) * (shift + this.hipY * Math.sin(rollR));
    const lean = w * lerp(0.04, lerp(0.22, 0.16, mw), run);
    const rx0 = hipLean + lean + (1 - w) * breath * 0.006;
    const rz0 = w * (1 - mw) * Math.sin(TAU * p) * 0.025 + (1 - w) * rollR - this.turn * 0.035 * Math.min(1, v / 2);
    const ry0 = w * (1 - mw) * Math.sin(TAU * p) * lerp(0.05, 0.1, run) + (1 - w) * hold * 0.07;
    body.rotation.set(rx0 + w * mw * tiltM, ry0 + w * mw * yawM, rz0 + w * mw * rollM);
    // (the pelvis turns, rolls and tilts about the hips, not the floor: a
    // roll about the feet would carry the hips a hand's breadth sideways;
    // and in the captured cycles the lean too, the feet's paths being
    // measured from the hips)
    if (mw > 0) {
      _h.set(0, this.hipY, 0).applyEuler(_e.set(rx0 - mw * lean, ry0, rz0));
      body.position.add(_h).sub(_t.set(0, this.hipY, 0).applyEuler(body.rotation));
    }
    body.updateMatrix();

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
      let rise = pitch > 0 ? 0.13 * Math.sin(pitch) : 0.07 * Math.sin(-pitch);
      let gx = side * (0.105 + run * 0.01 + cr * 0.03);
      if (mw > 0) {
        // the captured ankle, which rolls over the heel as it strikes and
        // rises over the toes as it pushes off, the foot pitched with it
        // (the feet set a little closer than the hips, nearly in one line)
        const zM = cap('footZ', q) * strideM, yM = cap('footY', q) * kL, pM = cap('footP', q);
        const xM = side * (Math.max(0.065, Math.abs(leg.position.x) - 0.03) + cap('footX', q) * kL);
        z = lerp(z, zM, mw); y = lerp(y, yM, mw); rise *= 1 - mw; pitch = lerp(pitch, pM, mw); gx = lerp(gx, xM, mw);
      }
      // at rest the standing foot is under the body, the free one set
      // forward and out and its heel light; while the weight passes over,
      // each is lifted and set down in its turn (the light one first, drawn
      // back, the other last, sent forward). Crouched, the feet are planted
      // apart, one a little ahead
      let free = side === st.on ? 0 : 1, raise = 0;
      if (st.u < 1) {
        const k = side === st.on ? clamp(st.u / 0.42, 0, 1) : clamp((st.u - 0.58) / 0.42, 0, 1);
        free = side === st.on ? 1 - sm(0, 1, k) : sm(0, 1, k);
        raise = Math.sin(Math.PI * k) * (side === st.on ? 0.03 : 0.022);
      }
      free *= 1 - cr;
      this.free[i] = free;
      const restX = side * lerp(0.072 + free * 0.07, 0.115, cr), restZ = lerp(free * 0.15 - 0.01, i ? -0.03 : 0.04, cr);
      const rp = (1 - w) * (free * 0.1 + raise * 3);
      const f = this.feet[i].set(lerp(restX, gx, w), lerp(raise, y, w) + this.ankleH + w * rise + 0.13 * Math.sin(rp), lerp(restZ, z, w));
      this.pitch[i] = w * pitch + rp;
    }
    // where a stretched stride would need a longer leg than this one, the
    // hips sink to let it reach (as they do at the heel strike of a long step)
    let sink = 0;
    const R = (this.a + this.b) * 0.997;
    for (let i = 0; i < 2; i++) {
      _h.copy(ch.legs[i].position).applyMatrix4(body.matrix);
      const f = this.feet[i], hz = Math.hypot(f.x - _h.x, f.z - _h.z);
      if (hz < R) sink = Math.max(sink, (_h.y - f.y) - Math.sqrt(R * R - hz * hz));
    }
    this._sink = sink;
    if (sink > 0) { body.position.y -= sink; body.updateMatrix(); }
    _inv.copy(body.matrix).invert();
    for (let i = 0; i < 2; i++) {
      // into body space, then reach
      const leg = ch.legs[i];
      _t.copy(this.feet[i]).applyMatrix4(_inv);
      // (standing, the legs turned out from the hips, the free one most)
      const side = Math.sign(leg.position.x);
      this.reach(leg, _t, this.pitch[i], side * (1 - w) * (1 - cr) * (0.06 + 0.26 * this.free[i]));
      leg.userData.ankle.rotation.y = side * 0.12;
    }
    if (struck && this.onStep) this.onStep();

    // ---- coat skirts: pushed by the knees, trailing in a run, swinging out in a turn
    const sw = ch.sway;
    if (sw) {
      fitThighs(ch);
      const left = ch.legs[0].position.x < 0 ? 0 : 1;
      sw.legs.value.x = this.feet[left].z * 0.6;
      sw.legs.value.y = this.feet[1 - left].z * 0.6;
      // bent at the hips the skirts would swing out behind: they hang instead
      // (where the coat's own stride is baked, walking and running, it
      // trails and streams out behind as the simulation of it did, and
      // only a turn is left to the gait)
      // (a little more streaming than the simulation gave, at a run: its
      // air is stiller than a gallery's draughts)
      const own = sw.baked ? 0 : 1;
      sw.lag.value.set(-this.turn * 0.12 * Math.min(1, v / 2), -(0.06 * w * own + 0.5 * run * (0.4 + 0.6 * own)) + Math.sin(hipLean) * 0.4, 0.04 * run * own, 0);
      sw.ripple.value.set((0.012 * w + 0.05 * run) * (0.3 + 0.7 * own), t * (2 + 4 * run), (0.006 * w + 0.02 * run) * (0.3 + 0.7 * own), 0);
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
      let swing = sw0 < 0 ? sw0 * lerp(1, 0.7, run) : sw0;
      // the captured arm: it swings with the opposite leg, from the shoulder
      // a little more than it measured (a coat's sleeve is no hindrance to
      // a man in a hurry), the elbow bending more as it comes forward
      const qa = legI >= 0 ? (p + legI * 0.5) % 1 : 0;
      // (running, the elbows held bent near a right angle, pumping well
      // forward and back, the upper arm behind the plumb on the whole: one
      // hand at the chest as the other passes the hip)
      const gA = 1.5 * g;
      const swM = -cap('armS', qa, gA, 1.8) + 0.12 * run;
      const elM = lerp(ELBOW0 + (cyc(WALK.armE, qa) - ELBOW0) * gA, cyc(RUN.armE, qa), run);
      swing = lerp(swing, swM * w, mw);
      // (at rest the arm over the standing leg hangs a little back, the one
      // over the free leg comes a little forward, its elbow eased)
      const ka = (1 - w) * hold * side;
      // (at rest the arms hang in to the coat and a little forward of the
      // plumb, the elbows soft, the hands before the skirt's flare rather
      // than out beside it: held out at the walk's carry they stood the
      // figure in an A, a mannequin's arms)
      const rest = 1 - w;
      arm.rotation.x = swing - cr * 0.42 + rest * (Math.sin(t * 1.35 + i) * 0.015 - 0.05) + (ka > 0 ? 0.05 : 0.06) * ka;
      // (and swinging back, it is carried out round the skirt's flare: the
      // capture, taken in breeches, draws the arm in to the hip as it goes
      // back, which sank the gloved hand into a coat's flared skirt)
      const clear = w * (1 - run) * Math.max(0, swing) * (globalThis.__armClear ?? 0.45);
      arm.rotation.z = side * (0.16 - rest * 0.055 * (1 - cr) + run * 0.08 + cr * 0.1 + w * mw * cap('armA', qa, g, 1) + clear);
      arm.position.y = this.armBase[i].y + (1 - w) * breath * 0.0035;
      const elbow = arm.userData.elbow;
      const elP = 0.18 + rest * 0.12 * (1 - cr) + w * (0.12 + Math.max(0, -swing) * 0.6) + run * 1.25 + cr * 0.7;
      if (elbow) elbow.rotation.x = -lerp(elP, lerp(0.3, elM, w), mw) - Math.max(0, -ka) * 0.14;
      // the hand trails the swing at a loose wrist, and catches up as it turns
      const hand = arm.userData.hand;
      if (hand) {
        const u = arm.userData;
        const vel = u.prevSwing === undefined ? 0 : (arm.rotation.x - u.prevSwing) / Math.max(dt, 1e-3);
        u.prevSwing = arm.rotation.x;
        u.wrist = damp(u.wrist || 0, clamp(-vel * 0.07, -0.3, 0.3), 9, dt);
        hand.rotation.x = u.wrist;
        // the fingers: loosely closed in a run, a little open and ready in a
        // sneak, curling a touch at each end of the swing
        handShape(hand, clamp(0.04 + 0.5 * run + 0.12 * w * Math.abs(swing), 0, 1), cr * 0.35);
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
      // (walking, as it was captured: the thorax turns against the pelvis
      // twice as far as the pelvis turns, and rolls against its drop)
      const cyM = cap('chYaw', qL, Math.pow(g, 0.6), 1), czM = cap('chRoll', qL);
      cy = lerp(twist * lerp(0.1, 0.09, run) * (1 - cr * 0.5) - body.rotation.y, w * cyM, mw) + this.chestLook - (1 - w) * hold * 0.07;
      // (at rest the shoulders tilt against the hips, low over the standing
      // leg, and square to the front again)
      cz = lerp(-w * Math.sin(TAU * p) * 0.025 * 1.3, w * czM, mw) - (1 - w) * rollR * 1.6;
      cx = w * (1 - mw) * run * 0.05 + cr * 0.06 + w * mw * cap('chPitch', qL) - (1 - w) * breath * 0.007;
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
  // With `yaw`, the leg is turned out about the hip's vertical by that
  // much (the knee goes over the toes) and still reaches the target.
  reach(leg, target, pitch, yaw = 0) {
    const a = this.a, b = this.b;
    const ox = target.x - leg.position.x, dy = target.y - leg.position.y, oz = target.z - leg.position.z;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const dx = ox * cy - oz * sy, dz = ox * sy + oz * cy;
    const d = clamp(Math.hypot(dx, dy, dz), 0.25, a + b - 1e-4);
    const gamma = Math.atan2(dx, Math.hypot(dy, dz));
    const phi = Math.atan2(dz, -dy);
    const alpha = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
    const inner = Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
    leg.rotation.set(-(phi + alpha), yaw, gamma, 'YXZ');
    const knee = leg.userData.knee, ankle = leg.userData.ankle;
    knee.rotation.x = Math.PI - inner;
    ankle.rotation.x = pitch - this.ch.body.rotation.x - leg.rotation.x - knee.rotation.x;
  }
}

// The thighs for the skirt to ride over (characters.js swayMaterial): for
// each leg a capsule from the seat, behind and a little above the hip's
// pivot, to the back of the knee, in the body's frame, as posed and as it
// stands at rest. (Only a coat's
// skirt hangs close enough over the seat to need it.)
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Matrix4();
export function fitThighs(ch) {
  const th = ch.sway && ch.sway.thighs;
  if (!th || ch.opts.build !== 'coat') return;
  const [back, rH, rK, up] = globalThis.__thigh || [0.06, 0.13, 0.085, 0.05];
  ch.legs.forEach((leg, i) => {
    const knee = leg.userData.knee;
    if (!knee) return;
    leg.updateMatrix();
    for (const rest of [0, 1]) {
      // (at rest: hung straight from the hip)
      const M = rest ? _m.makeTranslation(leg.position) : leg.matrix;
      _a.set(0, up, -back).applyMatrix4(M);
      _b.copy(knee.position).add(_t.set(0, 0.02, -0.01)).applyMatrix4(M);
      th.value[4 * rest + 2 * i].set(_a.x, _a.y, _a.z, rH);
      th.value[4 * rest + 2 * i + 1].set(_b.x, _b.y, _b.z, rK);
    }
  });
}
