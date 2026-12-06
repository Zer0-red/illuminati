// Small business for idle hands: the Banker holds one gloved hand up before
// his chest and walks a gold louis across the knuckles; the other stays
// under the cloak.
import * as THREE from 'three';
import { reachingArms, reachArm, handShape } from './characters.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
let coinMat = null;
const KNUCKLES = [-0.03, -0.01, 0.01, 0.029];

// a louis d'or: beaded rim, a laureate profile and the legend round it,
// drawn as a height map for the struck relief
function coinRelief() {
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#606060';
  g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  g.fillStyle = '#c0c0c0';
  g.beginPath(); g.arc(0, 0, 63, 0, Math.PI * 2); g.arc(0, 0, 57, 0, Math.PI * 2, true); g.fill();
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    g.beginPath(); g.arc(Math.cos(a) * 54, Math.sin(a) * 54, 1.6, 0, Math.PI * 2); g.fill();
  }
  // the legend: little raised letters as dashes of varying width
  g.fillStyle = '#9a9a9a';
  for (let i = 0; i < 26; i++) {
    const a = -Math.PI * 0.95 + (i / 25) * Math.PI * 1.55;
    g.save(); g.rotate(a); g.fillRect(-1.2, -48, 2.4 + (i * 7 % 3), 6); g.restore();
  }
  // the bust, facing right: skull, brow, nose, lips, chin, neck, queue
  g.fillStyle = '#e0e0e0';
  g.beginPath();
  g.moveTo(-8, -30); g.bezierCurveTo(8, -34, 18, -24, 17, -12);
  g.lineTo(23, -2); g.lineTo(17, 0); g.lineTo(19, 6); g.lineTo(15, 8); g.bezierCurveTo(16, 14, 12, 18, 6, 18);
  g.lineTo(6, 30); g.lineTo(-14, 32); g.bezierCurveTo(-12, 22, -22, 14, -24, 2); g.bezierCurveTo(-26, -14, -22, -26, -8, -30);
  g.fill();
  g.fillStyle = '#f4f4f4';
  for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(-16 + i * 4.5, -24 + Math.abs(i - 2.5) * 1.5, 3, 1.6, 0.6, 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

export function coinTrick(npc) {
  const ch = npc.char;
  const [right, left] = reachingArms(ch);
  for (const k of ['upper', 'fore', 'elbow', 'hand']) ch.body.remove(left[k]);
  coinMat ||= new THREE.MeshStandardMaterial({ color: 0xd8aa48, metalness: 1, roughness: 0.3, bumpMap: coinRelief(), bumpScale: 3 });
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.0024, 24).rotateX(Math.PI / 2), coinMat);
  right.hand.add(coin);
  // knuckles toward whoever he is talking to, fingers to his left
  const R = { at: V(-0.03, 1.41, 0.36), pole: V(-0.5, -1, -0.1), dir: V(1, 0.18, 0.12), up: V(0, 0.3, 1) };
  const at = new THREE.Vector3();
  return {
    update(t) {
      // the hand turns a little as the coin goes over, and rises to meet it
      at.copy(R.at).y += Math.sin(t * 1.3) * 0.01;
      reachArm(right, at, R.pole, R.dir, R.up);
      // it rests on each knuckle in turn and tips over to the next, then
      // slips back beneath the hand to the start: ~2 s a pass
      const ph = (t * 0.5) % 1, P = 0.86;
      if (ph < P) {
        const k = (ph / P) * 3, i = Math.min(2, Math.floor(k)), f = k - i;
        const e = f < 0.5 ? 0 : (f - 0.5) * (f - 0.5) * 4 * (3 - 4 * (f - 0.5));
        coin.position.set(KNUCKLES[i] + (KNUCKLES[i + 1] - KNUCKLES[i]) * e, -0.088, 0.0165 + 0.0125 * Math.sin(e * Math.PI));
        coin.rotation.set(0, (i + e) * Math.PI, 0);
      } else {
        const b = (ph - P) / (1 - P);
        coin.position.set(KNUCKLES[3] + (KNUCKLES[0] - KNUCKLES[3]) * b, -0.07, -0.02);
        coin.rotation.set(0, 0, 0);
      }
    },
  };
}

// Hands for a guest in conversation. While they listen the hands rest
// together at the waist, as the other guests' are folded; when it is their
// turn the right hand comes up and talks: an open palm offered to the
// others, the edge of the hand beating out the stressed words, a turn of
// the wrist out to the side. It sinks back when the talk passes on.
const P = (at, pole, dir, up) => ({ at, pole, dir, up });
const TALK = {
  robe: {
    rest: [
      P(V(-0.05, 1.03, 0.25), V(-0.8, -0.3, -0.6), V(0.85, -0.25, 0.25), V(0, 1, 0.2)),
      P(V(0.05, 1.042, 0.26), V(0.8, -0.3, -0.6), V(-0.85, -0.25, 0.25), V(0, 1, 0.6)),
    ],
    talk: [
      P(V(-0.15, 1.16, 0.42), V(-0.7, -1, -0.3), V(-0.2, 0.1, 1), V(-0.3, -1, 0)),
      P(V(-0.1, 1.24, 0.41), V(-0.6, -1, -0.2), V(0.1, 0.45, 1), V(-1, 0.2, 0)),
      P(V(-0.29, 1.15, 0.36), V(-0.4, -1, -0.5), V(-0.8, 0.15, 0.6), V(0.1, -1, 0.2)),
      P(V(-0.06, 1.2, 0.38), V(-0.7, -1, -0.1), V(0.45, 0.2, 0.9), V(-0.2, -1, 0.1)),
    ],
  },
  gown: {
    rest: [
      P(V(-0.065, 1.001, 0.165), V(-0.8, -0.3, -0.6), V(0.7, -0.35, 0.55), V(-0.2, 1, 0.5)),
      P(V(0.065, 1.009, 0.165), V(0.8, -0.3, -0.6), V(-0.7, -0.35, 0.55), V(0.2, 1, 0.5)),
    ],
    talk: [
      P(V(-0.13, 1.15, 0.33), V(-0.7, -1, -0.3), V(-0.15, 0.15, 1), V(-0.3, -1, 0)),
      P(V(-0.08, 1.24, 0.3), V(-0.6, -1, -0.2), V(0.1, 0.5, 1), V(-1, 0.2, 0)),
      P(V(-0.25, 1.15, 0.25), V(-0.4, -1, -0.5), V(-0.8, 0.2, 0.6), V(0.1, -1, 0.2)),
      P(V(-0.04, 1.27, 0.24), V(-0.7, -1, -0.1), V(0.3, 0.6, 0.7), V(-0.3, -0.8, 0.4)),
    ],
  },
};
// a goblet held by the stem in the left hand, before the waist: the fingers
// wrap round it from the side, thumb uppermost, the palm toward the body
const HOLD = {
  gown: P(V(0.085, 1.03, 0.2), V(0.8, -0.3, -0.6), V(-0.68, -0.22, 0.68), V(0.7, 0, 0.7)),
  robe: P(V(0.1, 1.06, 0.27), V(0.8, -0.3, -0.6), V(-0.68, -0.22, 0.68), V(0.7, 0, 0.7)),
};
// what the fingers do in each of the talking hand's gestures ([closed,
// open, pinch]; all 0 relaxed): the palm offered open, the edge of the hand
// half open, the turn out to the side opened wide, the orator's pinch
const SHAPES = [[0, 0.85, 0], [0.1, 0.4, 0], [0, 1, 0], [0, 0.1, 0.9]];
const OUT = V(-1, 0, 0);
const _box = new THREE.Box3();
const ease = (x) => x * x * (3 - 2 * x);

export function talkingHands(npc) {
  const ch = npc.char, o = ch.opts;
  const goblet = ch.body.children.find((c) => c.userData.goblet);
  const arms = reachingArms(ch, { white: o.gloves === 'white' || (o.mask === 'bauta' && o.headwear === 'tricorn'), gripSide: goblet ? 1 : 0 });
  for (const a of arms) for (const k of ['upper', 'fore', 'elbow', 'hand']) a[k].traverse((m) => { m.userData.inMirror = true; });
  const kind = o.build === 'gown' ? 'gown' : 'robe';
  const base = TALK[kind];
  // the left hand keeps the rest it was given; with a goblet, it holds it
  const set = goblet ? { ...base, rest: [base.rest[0], HOLD[kind]] } : base;
  const clone = (p) => P(p.at.clone(), p.pole.clone(), p.dir.clone(), p.up.clone());
  // the gesture the hand is moving toward, and where it has got to
  const cur = clone(set.talk[0]), out = clone(set.rest[0]);
  let w = 0, lift = 0, last = null, next = 0, pose = set.talk[0], shape = SHAPES[0], seed = npc.phase * 7.13;
  const fing = [0, 0, 0];
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = 0; i < 2; i++) reachArm(arms[i], set.rest[i].at, set.rest[i].pole, set.rest[i].dir, set.rest[i].up);
  if (goblet) {
    // the stem a third of the way up the goblet, in the curl of the fingers
    const hand = arms[1].hand;
    hand.updateMatrix();
    const grip = V(0, -0.07, -0.026).applyMatrix4(hand.matrix);
    // (measured on its own, so its height is in the body's units)
    const parent = goblet.parent;
    parent.remove(goblet);
    goblet.position.set(0, 0, 0);
    goblet.updateMatrixWorld(true);
    _box.setFromObject(goblet);
    parent.add(goblet);
    goblet.position.set(grip.x, grip.y - (_box.min.y + 0.32 * (_box.max.y - _box.min.y)), grip.z);
  }
  return {
    update(t) {
      const dt = last === null ? 0 : Math.min(0.1, Math.max(0, t - last));
      last = t;
      // speaking: their turn in a circle of guests, or their line to you
      const cl = npc.cluster, addressing = npc.speakUntil > t;
      const speaking = addressing || (!!cl && cl.members[cl.speaker] === npc);
      const target = speaking ? 1 : 0;
      // speaking to you, face to face, the hand comes higher, before the
      // chest where it is seen, rather than at the waist among a circle
      lift += ((addressing ? 1 : 0) - lift) * (1 - Math.exp(-dt * 3));
      w += (target - w) * (1 - Math.exp(-dt * (speaking ? 2.2 : 3)));
      if (w < 0.002 && !speaking) {
        if (w > 0) { w = 0; reachArm(arms[0], set.rest[0].at, set.rest[0].pole, set.rest[0].dir, set.rest[0].up); fing.fill(0); handShape(arms[0].hand); }
        return;
      }
      if (t > next) {
        // a new phrase: another gesture, sometimes held a while
        const pi = Math.floor(rnd() * set.talk.length);
        pose = set.talk[pi]; shape = SHAPES[pi];
        next = t + 0.8 + rnd() * 1.8;
      }
      const k = 1 - Math.exp(-dt * 4.5);
      cur.at.lerp(pose.at, k); cur.pole.lerp(pose.pole, k); cur.dir.lerp(pose.dir, k); cur.up.lerp(pose.up, k);
      const e = ease(Math.min(1, w)), r = set.rest[0];
      out.at.lerpVectors(r.at, cur.at, e);
      // the hand drops a little on each stressed word, with the nod
      out.at.y -= (npc.nod || 0) * 0.45 * e;
      out.at.y += lift * 0.18 * e;
      out.at.z += lift * 0.05 * e;
      out.at.x += Math.sin(t * 1.1 + npc.phase) * 0.012 * e;
      out.pole.lerpVectors(r.pole, cur.pole, e);
      out.dir.lerpVectors(r.dir, cur.dir, e);
      // the wrist turns over through thumb-up rather than through itself
      out.up.lerpVectors(r.up, cur.up, e).addScaledVector(OUT, Math.sin(Math.PI * e) * 0.9);
      reachArm(arms[0], out.at, out.pole, out.dir, out.up);
      // the fingers follow the gesture a beat behind the wrist, and never
      // quite still: they open a little on the stressed word
      const kf = 1 - Math.exp(-dt * 6);
      for (let j = 0; j < 3; j++) fing[j] += (shape[j] * e - fing[j]) * kf;
      const stir = 0.06 * Math.sin(t * 0.9 + npc.phase * 3.1) * e;
      handShape(arms[0].hand, Math.max(0, fing[0] + stir), Math.min(1, fing[1] + (npc.nod || 0) * 2.5 * e), fing[2]);
    },
  };
}
