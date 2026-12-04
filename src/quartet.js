// The string players on the ballroom dais: each holds a violin, viola or
// cello, the left hand on the neck, the right drawing the bow across the
// strings in time with the waltz. Everything is posed in the player's body
// space (+z ahead, +x to their left), so the body's sway carries it all.
import * as THREE from 'three';
import { reachingArms, reachArm } from './characters.js';
import { instrumentMesh, bowMesh } from './instruments.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

const HOLDS = {
  // under the chin on the left shoulder, pointing ahead and to the left
  violin: { tail: V(0.05, 1.41, 0.15), dir: V(0.56, 0.1, 0.82), belly: V(-0.42, 0.9, 0.08), bow: 0.75, stroke: [0.08, 0.36], beats: 1, sway: 0.05, head: [-0.2, 0.3] },
  viola: { tail: V(0.055, 1.4, 0.15), dir: V(0.52, 0.08, 0.85), belly: V(-0.4, 0.9, 0.08), bow: 0.74, stroke: [0.08, 0.34], beats: 1.5, sway: 0.045, head: [-0.2, 0.28] },
  // between the knees, the endpin on the boards, leaning back past the left ear
  cello: { floor: V(-0.02, 0.42, 0.62), dir: V(0.1, 0.92, -0.36), belly: V(-0.08, 0.3, 1), bow: 0.71, stroke: [0.1, 0.4], beats: 3, sway: 0.015, head: [0.06, 0.2] },
};

const BEAT = 60 / 72;

// The harpsichordist: both hands on the keys (0.78 m above the dais, a
// forearm ahead), wandering up and down the keyboard and pressing in turn.
function seatKeyboard(npc, offset) {
  const ch = npc.char;
  const [right, left] = reachingArms(ch);
  const at = new THREE.Vector3(), dir = V(0, -0.7, 1), up = V(0, 1, 0.25);
  const play = {
    sway: 0.03,
    update(t) {
      const tt = t + offset;
      for (const [arm, s, k] of [[right, -1, 0], [left, 1, 1.7]]) {
        const run = Math.sin(tt * 0.9 + k) * 0.06 + Math.sin(tt * 2.3 + k * 2) * 0.025;
        const press = Math.max(0, Math.sin(tt * Math.PI * 2 * (72 / 60) * (s < 0 ? 2 : 1) + k)) * 0.012;
        at.set(s * 0.15 + run, 1.235 - press, 0.38);
        reachArm(arm, at, V(s * 0.7, -1, -0.2), dir, up);
      }
      ch.head.rotation.x = 0.18;
      ch.head.rotation.y = Math.sin(tt * 0.4) * 0.12;
    },
  };
  play.update(0);
  return play;
}

export function seatMusician(npc, kind, offset = 0) {
  if (kind === 'harpsichord') return seatKeyboard(npc, offset);
  const ch = npc.char, h = HOLDS[kind];
  const inst = instrumentMesh(kind), g = inst.userData;
  // the instrument's frame: y along the strings, z out of the belly
  const fy = h.dir.clone().normalize();
  const fz = h.belly.clone().addScaledVector(fy, -h.belly.dot(fy)).normalize();
  const fx = new THREE.Vector3().crossVectors(fy, fz);
  const origin = h.floor ? h.floor.clone().addScaledVector(fy, 0.3) : h.tail.clone();
  inst.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fx, fy, fz));
  inst.position.copy(origin);
  ch.body.add(inst);
  const bow = bowMesh(h.bow);
  ch.body.add(bow);
  const [right, left] = reachingArms(ch, { gripping: true });
  // where the hair meets the strings, and the line of the stroke, running
  // out toward the bow hand on the player's right
  const contact = origin.clone().addScaledVector(fy, g.bridgeY + g.length * 0.08).addScaledVector(fz, g.top + g.length * 0.075);
  const across = fx.clone();
  if (across.x > 0) across.negate();
  const bowY = across.clone().negate(), bowX = new THREE.Vector3().crossVectors(bowY, fz);
  bow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(bowX, bowY, fz));
  const cello = kind === 'cello';
  const neck = origin.clone().addScaledVector(fy, g.length + g.neck * (cello ? 0.18 : 0.8)).addScaledVector(fz, g.top + g.length * 0.03);
  // the left hand: under the neck for the fiddles, beside it for the cello
  const L = cello
    ? { at: neck.clone().addScaledVector(across, -0.065).addScaledVector(fz, -0.01), pole: V(1, -0.2, -0.3), dir: across.clone().multiplyScalar(0.8).addScaledVector(fz, 0.4), up: across.clone().multiplyScalar(-0.6).addScaledVector(fz, 0.5) }
    : { at: neck.clone().addScaledVector(fz, -0.06).addScaledVector(fy, -0.02), pole: V(-0.2, -1, -0.3), dir: fz.clone().addScaledVector(across, 0.35), up: fy.clone().addScaledVector(across, -0.3) };
  // the right: over the frog, fingers draped across the stick
  const R = {
    pole: cello ? V(-0.8, -0.6, -0.2) : V(-0.8, -0.9, 0),
    dir: fz.clone().multiplyScalar(-0.75).addScaledVector(across, -0.45),
    up: fz.clone().multiplyScalar(0.45).addScaledVector(across, 0.6).addScaledVector(fy, cello ? -0.2 : 0.2),
    lift: fz.clone().multiplyScalar(0.045).addScaledVector(across, 0.035),
  };
  const want = new THREE.Vector3();
  const play = {
    sway: h.sway,
    update(t) {
      reachArm(left, L.at, L.pole, L.dir, L.up);
      // up-bow and down-bow in turn, a stroke to each beat (or bar)
      const ph = (t + offset) / (BEAT * h.beats);
      const k = Math.floor(ph), f = ph - k;
      const e = f * f * (3 - 2 * f);
      const s = k % 2 ? 1 - e : e;
      const u = h.stroke[0] + (h.stroke[1] - h.stroke[0]) * s;
      want.copy(contact).addScaledVector(across, u).add(R.lift);
      const w = reachArm(right, want, R.pole, R.dir, R.up);
      // the bow goes where the hand could reach
      bow.position.copy(w).sub(R.lift);
      ch.head.rotation.z = h.head[0];
      ch.head.rotation.y = h.head[1];
    },
  };
  play.update(0);
  return play;
}
