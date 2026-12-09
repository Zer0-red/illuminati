// Dancing couples holding hands: the gentleman's left and the lady's right
// raised palm to palm at her eye level, his right offered palm up beneath
// her left at the waist, as in the turning figures of a minuet. The joints
// are found each frame in world space from where the two bodies stand, so
// the hold follows the turn, the rise and fall and each partner's lean.
import * as THREE from 'three';
import { reachingArms, reachArm, handShape } from './characters.js';

const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Vector3(), _f = new THREE.Vector3(), _l = new THREE.Vector3();
const _j = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3(), _u = new THREE.Vector3(), _p = new THREE.Vector3();
const _q = new THREE.Quaternion();

export function rigCouple(p) {
  p.arms = { a: reachingArms(p.a.char), b: reachingArms(p.b.char) };
  // the raised hands flat, palm to palm, the fingers long; below, his open
  // palm, and her fingers lying over it, a little closed round his
  const [aR, aL] = p.arms.a, [bR, bL] = p.arms.b;
  handShape(aL.hand, 0, 0.8);
  handShape(bR.hand, 0, 0.8);
  handShape(aR.hand, 0, 0.6);
  handShape(bL.hand, 0.3, 0.3);
}

// reach `arm` of `ch` to a world point, with world-space pole and hand axes
function reach(ch, arm, at, pole, dir, up) {
  ch.body.getWorldQuaternion(_q).invert();
  ch.body.worldToLocal(_t.copy(at));
  reachArm(arm, _t, _p.copy(pole).applyQuaternion(_q), _d.copy(dir).applyQuaternion(_q), _u.copy(up).applyQuaternion(_q));
}

export function holdHands(p, rise = 0) {
  const A = p.a.char, B = p.b.char;
  A.root.updateMatrixWorld(true);
  B.root.updateMatrixWorld(true);
  const pa = A.root.position, pb = B.root.position;
  _m.addVectors(pa, pb).multiplyScalar(0.5);
  _f.subVectors(pb, pa).setY(0).normalize(); // from him to her
  _l.set(_f.z, 0, -_f.x); // his left, her right
  const [aR, aL] = p.arms.a, [bR, bL] = p.arms.b;
  // raised: palm to palm, fingers up
  // (out to the side of her face at the height of her temple, the arms in
  // an open arch: at her eye level and nearer the middle, her forearm
  // crossed in front of her mask as if she were shading her eyes)
  _j.copy(_m).addScaledVector(_l, 0.4);
  _j.y = 1.45 + rise;
  const poleHi = new THREE.Vector3().copy(UP).negate().addScaledVector(_l, 0.7);
  reach(A, aL, _j.clone().addScaledVector(_f, -0.035), poleHi, UP.clone().multiplyScalar(0.85).addScaledVector(_f, 0.4), _f.clone().negate());
  reach(B, bR, _j.clone().addScaledVector(_f, 0.035), poleHi, UP.clone().multiplyScalar(0.85).addScaledVector(_f, -0.4), _f);
  // low: his palm up beneath hers
  _j.copy(_m).addScaledVector(_l, -0.29);
  _j.y = 1.07 + rise;
  const poleLo = new THREE.Vector3().copy(UP).multiplyScalar(-0.6).addScaledVector(_l, -0.8);
  reach(A, aR, _j.clone().addScaledVector(_f, -0.05).addScaledVector(UP, -0.012), poleLo, _f.clone().addScaledVector(UP, -0.1), UP.clone().negate());
  reach(B, bL, _j.clone().addScaledVector(_f, 0.05).addScaledVector(UP, 0.012), poleLo, _f.clone().negate().addScaledVector(UP, -0.15), UP);
}

// A dancer's body through the bar (beats counted from the start of the
// figure; sgn 1 the gentleman, -1 the lady). Down on the first beat, the
// knees giving under the skirts, rising through the second and onto the
// toes on the third; carried upright, as the minuet is danced (leant back
// against the partner, as in a waltz, the shoulders drew back from the
// joined hands and pulled both arms out straight, the elbows locked); the
// shoulders turned a little toward the raised hands, more and less over the
// two bars of each turn, and the head turned back over them to the partner
// and tilted, hers more than his. Returns the rise, for the hold.
export function danceBody(ch, sgn, beats, spin) {
  const inBar = (beats / 3) % 1;
  const rise = inBar < 1 / 3 ? -0.028 * Math.sin(inBar * 3 * Math.PI) : 0.026 * Math.sin((inBar - 1 / 3) * 1.5 * Math.PI);
  const phrase = Math.sin(beats / 6 * Math.PI * 2 + (sgn > 0 ? 0 : 0.6));
  const b = ch.body;
  b.position.y = rise;
  // (the plié bows the figure a touch forward over the knees; the rise
  // lifts the chest)
  b.rotation.x = -0.018 + 0.25 * Math.min(0, rise);
  const yaw = sgn * (0.11 + 0.06 * phrase);
  b.rotation.y = yaw;
  b.rotation.z = sgn * Math.sin(spin * 2) * 0.025 - 0.03;
  const tilt = -sgn * (sgn > 0 ? 0.05 : 0.13) * (0.75 + 0.25 * phrase);
  ch.head.rotation.set((sgn > 0 ? 0.06 : -0.08) - 0.6 * rise, -yaw * 0.85 + (sgn > 0 ? 0.06 : -0.05), tilt);
  return rise;
}
