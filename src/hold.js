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
  _j.copy(_m).addScaledVector(_l, 0.35);
  _j.y = 1.46 + rise;
  const poleHi = new THREE.Vector3().copy(UP).negate().addScaledVector(_l, 0.7);
  reach(A, aL, _j.clone().addScaledVector(_f, -0.035), poleHi, UP.clone().multiplyScalar(0.85).addScaledVector(_f, 0.4), _f.clone().negate());
  reach(B, bR, _j.clone().addScaledVector(_f, 0.035), poleHi, UP.clone().multiplyScalar(0.85).addScaledVector(_f, -0.4), _f);
  // low: his palm up beneath hers
  _j.copy(_m).addScaledVector(_l, -0.27);
  _j.y = 1.08 + rise;
  const poleLo = new THREE.Vector3().copy(UP).multiplyScalar(-0.6).addScaledVector(_l, -0.8);
  reach(A, aR, _j.clone().addScaledVector(_f, -0.05).addScaledVector(UP, -0.012), poleLo, _f.clone().addScaledVector(UP, -0.1), UP.clone().negate());
  reach(B, bL, _j.clone().addScaledVector(_f, 0.05).addScaledVector(UP, 0.012), poleLo, _f.clone().negate().addScaledVector(UP, -0.15), UP);
}
