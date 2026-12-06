// Momentum for the clothes. Each figure's skirts hang from the hips like a
// pendulum on a spring: the hem is left behind when the hips set off, runs
// on when they stop and settles in a swing or two, sways out against the
// side-to-side of a walk, and twists behind the body when it turns, trailing
// in a spin. Two damped springs a figure (the hem's offset in the figure's
// own frame, and its twist about the vertical), driven by the acceleration of
// the hips in the world, write the `dyn` uniform that swayMaterial bends the
// cloth by, on top of whatever pose the animation has already given it.
//
// Under that, a gown's skirt, a cloak or a coat plays back one stride of a
// real cloth simulation (tools/cloth/bake_walk.py, run in Blender): how the
// bell swings against the hips, the hem rolling round it, the folds each
// knee pushes through, a coat's fronts kicked by the thighs, all as offsets
// from the rest shape by angle, height and the phase of the step, read by
// the sway shader from a texture. The walk sets the phase and how much of it
// shows (clothWalk); standing, it fades.

import * as THREE from 'three';

// natural frequency (rad/s), damping ratio and how hard the hips' motion
// drives it, for the hem's swing and for its twist; `flare` is the outward
// spread a turn of one radian a second throws the hem into
const PARAMS = {
  // a gown on its panniers: heavy silk on a wide frame, slow and loose
  gown: { w: 4.4, z: 0.22, gain: 1.25, tw: 3.8, tz: 0.2, tgain: 1.1, tdrag: 0.9, flare: 0.045, max: 0.2 },
  // a robe or cloak to the floor
  robe: { w: 5.0, z: 0.26, gain: 1.0, tw: 4.4, tz: 0.24, tgain: 0.9, tdrag: 0.7, flare: 0.04, max: 0.17 },
  // a coat's skirts: shorter, stiffer, quicker
  coat: { w: 6.8, z: 0.3, gain: 0.6, tw: 6.0, tz: 0.28, tgain: 0.55, tdrag: 0.4, flare: 0.03, max: 0.12 },
};

// the baked strides, by build, and a run's (the player's coat, walked and
// run by the game's own gait: tools/cloth/trace.mjs)
const BAKES = { gown: 'gown_walk.bin', robe: 'robe_walk.bin', coat: 'coat_walk.bin' };
const RUN_BAKES = { coat: 'coat_run.bin' };
const bakes = {};
// how far (in the bake's columns round the body) each stride is softened
const BLUR = { robe: 2.5, gown: 2.5 };

function bake(build, table = BAKES) {
  const file = table[build];
  if (!file) return null;
  let b = bakes[file];
  if (b) return b;
  b = bakes[file] = { tex: null, NV: 0, F: 0, waiting: [] };
  fetch('./assets/cloth/' + file)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
    .then((buf) => {
      const dv = new DataView(buf);
      if (dv.getUint32(0, true) !== 0x48544c43) throw new Error('not a cloth bake'); // 'CLTH'
      const NA = dv.getUint32(4, true), NV = dv.getUint32(8, true), F = dv.getUint32(12, true);
      const q = new Int16Array(buf, 16, NA * NV * F * 3);
      const data = new Uint16Array(NA * NV * F * 4);
      // A draped cloak's or gown's folds are deeper and closer than anything
      // the proxy's knees push through: its stride is softened round the
      // body, so that no two of the folds are carried across each other.
      const sig = BLUR[build] || 0;
      const ker = [];
      if (sig) for (let d = -Math.ceil(sig * 2.5); d <= Math.ceil(sig * 2.5); d++) ker.push([d, Math.exp(-0.5 * (d / sig) ** 2)]);
      const kw = ker.reduce((a, [, w]) => a + w, 0);
      for (let r = 0, rows = NV * F; r < rows; r++) {
        for (let a = 0; a < NA; a++) {
          const i = r * NA + a;
          for (let c = 0; c < 3; c++) {
            let v = q[i * 3 + c];
            if (sig) {
              v = 0;
              for (const [d, w] of ker) v += w * q[(r * NA + ((a + d + NA) % NA)) * 3 + c];
              v /= kw;
            }
            data[i * 4 + c] = THREE.DataUtils.toHalfFloat(v / 8192);
          }
          data[i * 4 + 3] = 0;
        }
      }
      const tex = new THREE.DataTexture(data, NA, NV * F, THREE.RGBAFormat, THREE.HalfFloatType);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.magFilter = tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      Object.assign(b, { tex, NV, F });
      for (const ch of b.waiting) if (table === BAKES) fit(ch, b);
      b.waiting.length = 0;
    })
    .catch((e) => console.warn('cloth bake', file, e));
  return b;
}

function fit(ch, b) {
  ch.sway.vat.value = b.tex;
  ch.sway.vatInfo.value.z = b.NV;
  ch.sway.vatInfo.value.w = b.F;
}

// how strongly the baked stride shows on each build at a full walk
const VAT_GAIN = { gown: 1.3, robe: 1.0, coat: 0.9 };

// Each frame of a walk: the phase of the stride (radians, the left foot
// forward as its cosine peaks), how far into the walk the figure is
// (0 standing, 1 striding out) and how far the walk has become a run.
// Standing or dancing, call it with the figure's own rhythm, or with w = 0
// to let the cloth settle. True once the figure's cloth is playing a baked
// stride. (sway.baked says whether its run is baked too, so that the gait
// leaves the coat's streaming out behind to it.)
export function clothWalk(ch, ph, w, run = 0) {
  const sw = ch.sway;
  if (!sw || !sw.vatInfo) return;
  if (!ch.clothBake) {
    const b = bake(ch.opts.build);
    ch.clothBake = b || 'none';
    if (b) {
      if (b.tex) fit(ch, b);
      else b.waiting.push(ch);
    }
    ch.clothRun = bake(ch.opts.build, RUN_BAKES) || 'none';
  }
  const R = ch.clothRun !== 'none' && ch.clothRun.tex && ch.clothBake.tex && ch.clothRun.NV === ch.clothBake.NV && ch.clothRun.F === ch.clothBake.F;
  if (sw.vatRun) {
    if (R) sw.vatRun.value = ch.clothRun.tex;
    sw.vatMix.value = R ? run : 0;
  }
  sw.baked = !!R;
  const vi = sw.vatInfo.value;
  vi.x = (((ph / (Math.PI * 2)) % 1) + 1) % 1;
  // (with no run of its own, the walk's stride is played more softly in a run)
  vi.y = ch.clothBake === 'none' ? 0 : w * (R ? 1 : 1 - 0.35 * run) * (VAT_GAIN[ch.opts.build] || 1);
  return ch.clothBake !== 'none' && !!ch.clothBake.tex;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Call once a frame for a figure that is being animated, after its pose is
// set: x, z and facing are where the figure stands in the world, t the game
// clock (a gap in it, or a jump in position, starts the cloth afresh).
export function clothStep(ch, dt, x, z, facing, t) {
  const sw = ch.sway;
  if (!sw || !sw.dyn) return;
  const P = PARAMS[ch.opts.build] || PARAMS.robe;
  const b = ch.body;
  // the hips in the world
  const c = Math.cos(facing), s = Math.sin(facing);
  const hx = x + c * b.position.x + s * b.position.z;
  const hz = z - s * b.position.x + c * b.position.z;
  const yaw = facing + b.rotation.y;
  let S = ch.cloth;
  if (!S || t - S.t > 0.25 || dt <= 0 || Math.hypot(hx - S.hx, hz - S.hz) > 0.6) {
    S = ch.cloth = { t, hx, hz, vx: 0, vz: 0, yaw, yr: 0, px: 0, pz: 0, ux: 0, uz: 0, th: 0, tv: 0, flare: 0, fresh: 2 };
    sw.dyn.value.set(0, 0, 0, 0);
    return;
  }
  dt = Math.min(dt, 0.05);
  // velocity and acceleration of the hips, and the rate of turn
  const vx = (hx - S.hx) / dt, vz = (hz - S.hz) / dt;
  const yr = wrap(yaw - S.yaw) / dt;
  let ax = (vx - S.vx) / dt, az = (vz - S.vz) / dt, ya = (yr - S.yr) / dt;
  if (S.fresh > 0) { ax = az = ya = 0; S.fresh--; } // no velocity history yet
  S.t = t; S.hx = hx; S.hz = hz; S.vx = vx; S.vz = vz; S.yaw = yaw; S.yr = yr;
  // a snap from a collision or a scripted placement is not a swing
  const am = Math.hypot(ax, az);
  if (am > 30) { ax *= 30 / am; az *= 30 / am; }
  ya = clamp(ya, -40, 40);
  // into the figure's frame: +x its left, +z ahead
  const lx = ax * c - az * s, lz = ax * s + az * c;
  // two half steps keep the stiffer springs steady at a slow frame rate
  const h = dt / 2;
  for (let i = 0; i < 2; i++) {
    const fx = -P.w * P.w * S.px - 2 * P.z * P.w * S.ux - P.gain * lx;
    const fz = -P.w * P.w * S.pz - 2 * P.z * P.w * S.uz - P.gain * lz;
    S.ux += fx * h; S.uz += fz * h;
    S.px += S.ux * h; S.pz += S.uz * h;
    const ft = -P.tw * P.tw * S.th - 2 * P.tz * P.tw * S.tv - P.tgain * ya - P.tdrag * yr;
    S.tv += ft * h;
    S.th += S.tv * h;
  }
  const pm = Math.hypot(S.px, S.pz);
  if (pm > P.max) { S.px *= P.max / pm; S.pz *= P.max / pm; S.ux *= 0.5; S.uz *= 0.5; }
  S.th = clamp(S.th, -0.4, 0.4);
  // a turn throws the hem outward
  const want = Math.min(0.1, Math.abs(yr) * P.flare);
  S.flare += (want - S.flare) * (1 - Math.exp(-dt * 5));
  sw.dyn.value.set(S.px, S.pz, S.th, S.flare);
}
