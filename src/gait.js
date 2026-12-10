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
import { damp, clamp, wrapAngle, spring, springVec } from './util.js';
import { handShape, TOE_Z } from './characters.js';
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
// from the ball of the foot to the end of the shoe
const TOE_LEN = 0.077, HEEL_Z = -0.06;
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
    this.hipLag = 0;
    this.headYaw = 0;
    this.headPitch = 0;
    this.lastFacing = null;
    this.feet = [new THREE.Vector3(), new THREE.Vector3()];
    this.pitch = [0, 0];
    this.free = [0, 0];
    this.down = [false, false];
    this.low = [true, true];
    this.locks = [0, 1].map(() => ({ on: false, torn: false, hop: false, u: 1, x: 0, z: 0, yaw: 0, ox: 0, oz: 0, oy: 0, ox0: 0, oz0: 0, oy0: 0, land: false, sx: 0, sz: 0, tx: 0, tz: 0, vx: 0, vz: 0 }));
    this.onStep = null;
    this.armBase = ch.arms.map((a) => a.position.clone());
  }

  // speed: ground speed (m/s); mode: 'walk' | 'hurry' | 'sneak';
  // look: {yaw, pitch} the head should turn toward, relative to the body
  update(dt, t, { speed, mode, facing, look }) {
    const ch = this.ch;
    if (this.lastFacing === null) this.lastFacing = facing;
    const yawRate = wrapAngle(facing - this.lastFacing) / Math.max(dt, 1e-4);
    this.lastFacing = facing;
    this.turn = damp(this.turn, clamp(yawRate, -4, 4), 6, dt);
    // the hips come round after the heading only as fast as the feet can
    // carry them, the head turning first and the shoulders after it; walking,
    // they keep up with it (the whole figure turned at the heading's rate,
    // ten radians a second at the height of a turn about from a stand, the
    // feet had to be stepped round faster than a foot can be lifted and set
    // down, and were dragged and crossed). The figure is turned by the hips'
    // lag, the chest and head turned back from it (below)
    // (a heading set outright, as by a teleport, is taken at once)
    const kH = lerp(5, 20, sm(0.3, 1.2, speed));
    const lag0 = this.hipLag;
    this.hipLag = Math.abs(yawRate * dt) > 1 ? 0 : clamp((this.hipLag - yawRate * dt) * Math.exp(-kH * dt), -1.2, 1.2);
    // (and how fast the hips themselves are turning)
    const om = Math.abs(yawRate * dt) > 1 ? 0 : clamp(yawRate + (this.hipLag - lag0) / Math.max(dt, 1e-4), -6, 6);
    ch.root.rotation.y = facing + this.hipLag;
    // turning on the spot, the feet step round rather than spin in place
    // (the pace as the body actually goes: let go of, it still carries on a
    // step or two, the stride shortening as it slows; taken as nothing the
    // moment the key was let go, the stride shrank by a hand's breadth in a
    // frame and the planted foot was torn from where it stood)
    const turnStep = clamp(Math.abs(this.turn) / 2.5, 0, 1) * (1 - clamp(speed / 0.8, 0, 1));
    const v = Math.max(speed, turnStep * 1.1);
    // (the stride eased in and out: set going at its full rate of change,
    // the feet leapt from where they stood into the stride)
    const w0 = this.w;
    const ws = this.ws || (this.ws = { x: this.w, v: 0 });
    const wT = clamp((v - 0.06) / 0.3, 0, 1);
    this.w = clamp(spring(ws, wT, wT > ws.x ? 9 : 7, dt), 0, 1);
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
    // setting off from a stand, the first step is the free foot's or,
    // turning, the foot on the side turned to: it opens the turn and the other
    // comes round after it (the stride taken up wherever it had stopped, the
    // outside foot could lead, swung across in front of the planted one and
    // set down on top of it)
    if (w0 <= 0.01 && this.w > 0.01) {
      const side = Math.abs(yawRate) > 1 ? Math.sign(yawRate) : -(this.stance ? this.stance.on : 1);
      const k = ch.legs.findIndex((l) => Math.sign(l.position.x) === side);
      if (k >= 0) this.p = (duty - 0.02 - k * 0.5 + 2) % 1;
    }
    const prevP = this.p;
    this._freq = freq;
    if (w > 0.01) this.p = (this.p + dt * freq) % 1;
    // (the swing knee bends most just after the toe leaves the floor: the
    // foot rises early and high behind, then reaches forward low for the heel)
    // (and a slow step, as coming to a stand, lifts the foot less)
    const lift = lerp(0.15, 0.26, run) * (1 - 0.45 * cr);
    const liftK = lerp(0.4, 1, sm(0.2, 1.3, v));

    // ---- pelvis
    const p = this.p;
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
    const lean = w * lerp(0.04, lerp(0.22, 0.16, mw), run);
    const R = (this.a + this.b) * 0.997;

    // The body's pose at a point `pp` of the stride: the pelvis, and where
    // the stride puts each foot (in the figure's own frame) and how it is
    // pitched. Worked out for the stride's point now, and for a little way
    // either side of it, to see the hips' sink coming (below).
    const place = (pp) => {
      const qq = ((pp % 1) + 1) % 1;
      const qL = (qq + Math.max(0, iL) * 0.5) % 1;
      const walkBob = -(0.03 + 0.028 * Math.cos(2 * TAU * qq));
      const runBob = -(0.06 + 0.04 * Math.cos(2 * TAU * (qq - duty / 2)));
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
      body.position.x = w * lerp(Math.sin(TAU * (qq + 0.08)) * -0.022 * (1 - run * 0.6), swayM, mw) + (1 - w) * (shift + this.hipY * Math.sin(rollR));
      const rx0 = hipLean + lean + (1 - w) * breath * 0.006;
      const rz0 = w * (1 - mw) * Math.sin(TAU * qq) * 0.025 + (1 - w) * rollR - this.turn * 0.035 * Math.min(1, v / 2);
      const ry0 = w * (1 - mw) * Math.sin(TAU * qq) * lerp(0.05, 0.1, run) + (1 - w) * hold * 0.07;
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
      for (let i = 0; i < 2; i++) {
        const leg = ch.legs[i];
        const side = Math.sign(leg.position.x);
        const q = (qq + i * 0.5) % 1;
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
        // (the swinging foot clears the floor from the first step: lifted only
        // as far as the stride had come in, it skimmed over the floor as
        // the figure set off and as it came to a stand)
        const yy = raise * (1 - w) + y * Math.sqrt(w) * liftK;
        this.feet[i].set(lerp(restX, gx, w), yy + this.ankleH + w * rise + 0.13 * Math.sin(rp), lerp(restZ, z, w));
        // turning, each foot is put where the body will be over it, half way
        // through the foot's time on the floor: along the curve the hips are
        // turning through, not straight ahead (set down as if the walk went
        // straight on, the foot on the inside of a turn was left under the
        // other hip by the time the weight came onto it, ten or fifteen
        // centimetres across, and torn up with the other still in the air;
        // turning on the spot, the stepping foot is set down where the
        // turn will bring the body round to it)
        // (a foot in the air is aimed from the last time it stood to the next
        // over the first part of its swing, not switched in a frame)
        if (om !== 0 && w > 0) {
          const fx = this.feet[i].x;
          let cx = 0, cz = 0;
          for (const [tc, k] of q < duty ? [[duty / 2 - q, 1]] : [[duty / 2 - q, 1 - sm(duty, 1 - 0.4 * (1 - duty), q)], [1 + duty / 2 - q, sm(duty, 1 - 0.4 * (1 - duty), q)]]) {
            const tau = tc / Math.max(freq, 0.3), a = clamp(om * tau, -1.2, 1.2), d = v * tau;
            cx += k * (d * Math.sin(a / 2) + fx * Math.cos(a) - fx);
            cz += k * (d * Math.cos(a / 2) - d - fx * Math.sin(a));
          }
          const K = 0.75;
          this.feet[i].x += K * w * clamp(cx, -0.2, 0.2);
          this.feet[i].z += K * w * clamp(cz, -0.15, 0.15);
        }
        this.pitch[i] = w * pitch + rp;
        // (on the floor, by the stride, in the first part of it: the heel or
        // the ball of the foot down, as it rolls from the one to the other)
        const ay = yy + w * rise + 0.13 * Math.sin(rp), pz = this.pitch[i];
        // (and low enough to be standing on it, whatever the stride's phase)
        this.low[i] = ay + this.ankleH * (1 - Math.cos(pz)) - Math.max(TOE_Z * Math.sin(pz), HEEL_Z * Math.sin(pz)) < 0.014;
        this.down[i] = q < 0.6 && this.low[i];
      }
    };
    // where a stretched stride would need a longer leg than this one, the
    // hips sink to let it reach (as they do at the heel strike of a long step)
    const legSink = (i, x, y, z) => {
      _h.copy(ch.legs[i].position).applyMatrix4(body.matrix);
      const hz = Math.hypot(x - _h.x, z - _h.z);
      return hz < R ? Math.max(0, (_h.y - y) - Math.sqrt(R * R - hz * hz)) : 1;
    };
    const sinkOf = () => Math.max(legSink(0, this.feet[0].x, this.feet[0].y, this.feet[0].z), legSink(1, this.feet[1].x, this.feet[1].y, this.feet[1].z));
    // (seen coming a little way ahead and felt a little way after: the
    // hips go down into each long step and come up out of it on a smooth
    // curve. Taken only as each step demanded it, they dropped three or
    // four centimetres in two frames at every heel strike, a jolt at each
    // step)
    let ahead = 0;
    if (w > 0.01) {
      for (let k = 1; k <= 4; k++) {
        const kk = Math.cos((Math.PI * k) / 10) ** 2;
        place(p + k * 0.025); ahead = Math.max(ahead, sinkOf() * kk);
        place(p - k * 0.025); ahead = Math.max(ahead, sinkOf() * kk);
      }
    }
    place(p);

    // ---- feet held where they are set down: while the stride has a foot
    // on the floor it stays where it was put down, whatever the body does
    // over it: turning, slowing, setting off. Lifted, it is carried from
    // there to where the stride next sets it down. Coming to a stand, a
    // foot left out of place is stepped in to its rest, one foot at a time.
    // (Placed by the stride alone, in the figure's frame, a foot on the
    // floor swung round with the body as it turned and slid as it set off
    // or stopped.)
    const root = ch.root, fy = root.rotation.y, cf = Math.cos(fy), sf = Math.sin(fy);
    const rx = root.position.x, rz = root.position.z;
    if (this._rx !== undefined && Math.hypot(rx - this._rx, rz - this._rz) > 0.5) for (const L of this.locks) { L.on = L.torn = L.hop = L.land = false; L.u = 1; L.ox = L.oz = L.oy = 0; }
    this._rx = rx; this._rz = rz;
    for (let i = 0; i < 2; i++) {
      const L = this.locks[i], f = this.feet[i];
      const other = this.locks[1 - i];
      // (standing: a foot held out of its place waits for the other to be
      // stepped in first)
      // (a foot torn from its hold is not caught again till it has lifted)
      if (!this.down[i]) L.torn = false;
      // (a foot held on the floor is not let go by the stride's phase alone
      // while the stride is still too slight to lift it off: setting off or
      // turning from a stand, the foot whose phase stood in the swing was
      // carried round over the floor with the hips, skating)
      let keep = !L.torn && (this.down[i] && w > 0.02 || L.on && this.low[i] && w < 0.3);
      // (and standing, each foot stays where it stands while the body turns
      // or shifts over it; left out of its place by more than a few
      // centimetres, or turned a fifth of a right angle, it is stepped back
      // in, one foot at a time, the other holding the floor. Let go at a
      // stand, both feet were carried round with the hips: turned on the
      // spot, the figure spun on its soles like a turntable)
      if (w <= 0.02 && !L.torn && this.low[i]) {
        if (L.on) keep = !(Math.hypot(L.ox, L.oz) + 0.15 * Math.abs(L.oy) > 0.04 && other.on && other.u >= 1);
        else if (L.u >= 1) keep = true;
      }
      let held = false;
      if (keep) {
        // (set down again while still easing back from the last hold: it
        // is held where it is, not where the stride alone would put it)
        // (what is held is the sole on the floor, not the ankle: the ankle
        // still rolls forward over the heel as it strikes and over the ball
        // of the foot as it pushes off, as the stride has it. Held by the
        // ankle, the foot was kept from rolling and the leg left too short
        // for the step, the hips dropping deep into every one)
        const pz = this.pitch[i], roll = (pz >= 0 ? TOE_Z : HEEL_Z) * (1 - Math.cos(pz)) + this.ankleH * Math.sin(pz);
        if (!L.on) {
          const r = L.u < 1, hx = f.x + (r ? L.ox : 0), hz = f.z + (r ? L.oz : 0) - roll;
          L.on = true; L.x = rx + hx * cf + hz * sf; L.z = rz - hx * sf + hz * cf; L.yaw = fy + (r ? L.oy : 0);
        }
        const dx = L.x - rx, dz = L.z - rz;
        // (the body turning far round over it, the foot pivots on its sole
        // rather than be torn round and dragged)
        let oy = wrapAngle(L.yaw - fy);
        if (Math.abs(oy) > 0.7) { oy = Math.sign(oy) * 0.7; L.yaw = fy + oy; }
        const lx = dx * cf - dz * sf + roll * Math.sin(oy), lz = dx * sf + dz * cf + roll * Math.cos(oy);
        // (left too far behind or aside by the body, the foot is lifted: as
        // soon as the leg could only keep it down by the hips sinking deeper
        // than the stride itself takes them, as setting off into a run)
        // (nor carried by the body turning over it to the line between the
        // feet: there it is picked up and stepped round while the other holds
        // the floor. Held on, it was swung across in front of or behind the
        // other and the legs went through each other)
        const across = Math.sign(ch.legs[i].position.x) * lx < 0.02 && other.on;
        if (!across && Math.hypot(lx - f.x, lz - f.z) < 0.32 && legSink(i, lx, f.y, lz) < Math.max(ahead, legSink(i, f.x, f.y, f.z)) + 0.03) {
          L.ox = lx - f.x; L.oz = lz - f.z; L.oy = oy;
          f.x = lx; f.z = lz;
          held = true;
        } else L.torn = L.hop = true;
      }
      if (!held) {
        // (the stride's place for the foot, on the floor)
        const tx = rx + f.x * cf + f.z * sf, tz = rz - f.x * sf + f.z * cf;
        if (L.on) {
          L.on = false; L.u = 0; L.ox0 = L.ox; L.oz0 = L.oz; L.oy0 = L.oy;
          if (L.hop) { L.sx = tx + L.ox * cf + L.oz * sf; L.sz = tz - L.ox * sf + L.oz * cf; L.vx = L.vz = 0; }
        } else if (L.hop && L.u < 1) {
          const a = Math.min(1, dt * 12);
          L.vx += ((tx - L.tx) / Math.max(dt, 1e-4) - L.vx) * a; L.vz += ((tz - L.tz) / Math.max(dt, 1e-4) - L.vz) * a;
        }
        L.tx = tx; L.tz = tz;
        L.u = Math.min(1, L.u + dt / 0.32);
        const k = 1 - sm(0, 1, L.u);
        L.oy = L.oy0 * k;
        if (L.hop && L.u < 1) {
          // (a foot picked up is carried through the air to where the stride
          // will want it as it lands, and comes to rest there: led only by
          // the stride's place as it moved on under the turning body, it
          // came down still travelling and skidded the last few centimetres)
          const tau = (1 - L.u) * 0.32;
          const ex = clamp(L.vx * tau, -0.25, 0.25), ez = clamp(L.vz * tau, -0.25, 0.25);
          const px = L.sx + (tx + ex - L.sx) * (1 - k) - rx, pz = L.sz + (tz + ez - L.sz) * (1 - k) - rz;
          const hx = px * cf - pz * sf, hz = px * sf + pz * cf;
          L.ox = hx - f.x; L.oz = hz - f.z;
        } else { L.ox = L.ox0 * k; L.oz = L.oz0 * k; }
        f.x += L.ox; f.z += L.oz;
        // (a step in to stand: the foot lifted on its way)
        // (and torn from its place mid-stride, it is picked up and set down
        // again, not dragged over the floor)
        // (a foot only turned on its sole is lifted to be turned back too)
        if (L.u < 1) f.y += (L.hop ? 1 : 1 - w) * Math.sin(Math.PI * L.u) * Math.min(L.hop ? 0.09 : 0.045, (Math.hypot(L.ox0, L.oz0) + 0.08 * Math.abs(L.oy0)) * 0.6);
        // (and once set down again it can be held where it stands: left torn
        // until the stride itself next lifted it, a foot hopped round in the
        // middle of its stance skated along the floor after the stride)
        else {
          if (L.hop) { L.torn = false; L.land = this.down[i]; }
          L.hop = false;
        }
      }
    }
    // ---- a foot in the air passes the standing one, never through it: drawn
    // out to its own side as it comes by (turning hard or about on the spot,
    // the swinging leg's path ran across the planted one and the shins went
    // through each other)
    for (let i = 0; i < 2; i++) {
      if (this.locks[i].on) continue;
      const f = this.feet[i], o = this.feet[1 - i], side = Math.sign(ch.legs[i].position.x);
      const need = 0.14 * (1 - sm(0.25, 0.55, Math.abs(f.z - o.z))) - side * (f.x - o.x);
      if (need > 0) f.x += side * need * (this.locks[1 - i].on ? 1 : 0.5);
    }
    // (a foot hopped round is caught where it is drawn as it lands, drawn
    // aside of the other leg as it may be: caught a frame later, or where the
    // stride alone had it, it was set down where the turning stride had moved
    // on to and skidded a few centimetres along the floor)
    for (let i = 0; i < 2; i++) {
      const L = this.locks[i];
      if (!L.land) continue;
      L.land = false;
      const f = this.feet[i], pz = this.pitch[i];
      const hz = f.z - ((pz >= 0 ? TOE_Z : HEEL_Z) * (1 - Math.cos(pz)) + this.ankleH * Math.sin(pz));
      L.on = true; L.x = rx + f.x * cf + hz * sf; L.z = rz - f.x * sf + hz * cf; L.yaw = fy; L.ox = L.oz = L.oy = 0;
    }
    let struck = false;
    for (let i = 0; i < 2; i++) {
      const q = (p + i * 0.5) % 1;
      const qPrev = (prevP + i * 0.5) % 1;
      if (w > 0.3 && q < qPrev) struck = true;
    }
    // the hips sink as far as the step now needs, or as the curve through
    // the steps either side has them, eased
    const sk = this.sk || (this.sk = { x: 0, v: 0 });
    // (going down as fast as a step needs it, coming up more gently)
    const need = sinkOf();
    spring(sk, Math.max(ahead, need), Math.max(ahead, need) > sk.x ? 30 : 14, dt);
    const sink = Math.max(need, sk.x);
    this._sink = sink;
    if (sink > 0) { body.position.y -= sink; body.updateMatrix(); }
    _inv.copy(body.matrix).invert();
    for (let i = 0; i < 2; i++) {
      // into body space, then reach
      const leg = ch.legs[i];
      _t.copy(this.feet[i]).applyMatrix4(_inv);
      // (standing, the legs turned out from the hips, the free one most;
      // a foot held on the floor keeps the way it was set down, the leg
      // turning at the hip over it; and every foot points the way the
      // figure goes, not the way the pelvis swings in the stride: turned
      // with the pelvis, each foot on the floor screwed to and fro on it)
      const side = Math.sign(leg.position.x);
      const yaw = side * (1 - w) * (1 - cr) * (0.06 + 0.26 * this.free[i]) + this.locks[i].oy - body.rotation.y;
      this.reach(leg, _t, this.pitch[i], yaw);
      leg.userData.ankle.rotation.y = side * 0.12;
      // the toes: as the heel rises the shoe bends over the ball of the
      // foot, the toe left flat on the floor until the foot is lifted off
      // it (the foot pitched whole, the toe-cap went down through the
      // marble at each push-off, or the foot rode up on its point)
      const toe = leg.userData.toe;
      if (toe) {
        const p = this.pitch[i], ball = this.feet[i].y - this.ankleH * Math.cos(p) - TOE_Z * Math.sin(p);
        const th = Math.min(p, Math.asin(clamp((ball - 0.004) / TOE_LEN, -0.5, 1)));
        toe.rotation.x = clamp(th - p, -0.8, 0);
      }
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
    // (each turn eased in and out as a spring: taken up at its full rate at
    // once, the head started round like a turret; the chest follows the
    // head a little later, and the head is held level against the body's
    // pitch at once, as the balance holds it, not a beat behind the bob)
    const lookYaw = look ? clamp(look.yaw, -1.1, 1.1) * (Math.abs(look.yaw) < 1.9 ? 1 : 0) : 0;
    const hs = this.headS || (this.headS = { y: { x: this.headYaw, v: 0 }, p: { x: 0, v: 0 }, c: { x: this.chestLook || 0, v: 0 } });
    this.headYaw = spring(hs.y, lookYaw * (1 - w * 0.6), 7, dt);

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
      this.chestLook = spring(hs.c, this.headYaw * 0.3 * (1 - w * 0.5), 4.5, dt);
      // (walking, as it was captured: the thorax turns against the pelvis
      // twice as far as the pelvis turns, and rolls against its drop)
      const cyM = cap('chYaw', qL, Math.pow(g, 0.6), 1), czM = cap('chRoll', qL);
      cy = lerp(twist * lerp(0.1, 0.09, run) * (1 - cr * 0.5) - body.rotation.y, w * cyM, mw) + this.chestLook - (1 - w) * hold * 0.07 - this.hipLag * 0.65;
      // (at rest the shoulders tilt against the hips, low over the standing
      // leg, and square to the front again)
      cz = lerp(-w * Math.sin(TAU * p) * 0.025 * 1.3, w * czM, mw) - (1 - w) * rollR * 1.6;
      cx = w * (1 - mw) * run * 0.05 + cr * 0.06 + w * mw * cap('chPitch', qL) - (1 - w) * breath * 0.007;
      chest.rotation.set(cx, cy, cz, 'YXZ');
    }
    this.headPitch = spring(hs.p, look ? clamp(look.pitch, -0.4, 0.5) * 0.45 : 0, 7, dt) - (body.rotation.x + cx) * 0.7;
    ch.head.rotation.set(this.headPitch + (1 - w) * breath * 0.012, this.headYaw - body.rotation.y - cy - this.hipLag, -(body.rotation.z + cz) * 0.6, 'YXZ');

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

  // The shoulder girdle (characters.js: the collar bones), once the arms
  // are posed for the frame, a reach included: each shoulder rides forward
  // with its arm as it swings forward and back as it swings back, and rises
  // as the arm is lifted past the level of the chest, as the shoulder blade
  // turns up under a raised arm; both rise a little with each breath, set
  // a touch forward and up in a run, forward and down in a sneak. It
  // follows the arm a moment behind, so the swing passes through it.
  shoulders(dt, t) {
    const ch = this.ch;
    for (const arm of ch.arms) {
      const clav = arm.userData.clav;
      if (!clav) continue;
      const u = clav.userData, side = Math.sign(clav.position.x);
      // the upper arm's way, in the chest
      _h.set(0, -1, 0).applyEuler(arm.rotation);
      const raise = Math.acos(clamp(-_h.y, -1, 1));
      const breath = 0.5 + 0.5 * Math.sin(t * 1.35);
      _t.set(
        0.15 * Math.max(0, raise - 0.45) + (1 - this.w) * 0.02 * breath + 0.035 * this.run - 0.02 * this.crouch,
        clamp(0.24 * _h.z, -0.12, 0.3) + 0.03 * this.run + 0.07 * this.crouch,
        0,
      );
      if (!u.at) { u.at = _t.clone(); u.vel = new THREE.Vector3(); }
      springVec(u.at, u.vel, _t, 14, dt);
      clav.rotation.set(0, -side * u.at.y, side * u.at.x);
      arm.position.copy(u.off).applyQuaternion(clav.quaternion).add(clav.position);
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
