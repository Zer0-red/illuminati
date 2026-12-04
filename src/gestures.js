// Small business for idle hands: the Banker holds one gloved hand up before
// his chest and walks a gold louis across the knuckles; the other stays
// under the cloak.
import * as THREE from 'three';
import { reachingArms, reachArm } from './characters.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
let coinMat = null;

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
      // over the four knuckles and back under to the start, ~2 s a pass
      const ph = (t * 0.5) % 1;
      const s = Math.min(1, ph / 0.8); // 0..1 across, then it slips back beneath
      const k = s * 3, f = k - Math.floor(k);
      if (ph < 0.8) {
        coin.position.set(-0.03 + 0.059 * s, -0.088, 0.017 + 0.009 * Math.sin(f * Math.PI));
        coin.rotation.set(0, (Math.floor(k) + (f * f * (3 - 2 * f))) * Math.PI, 0);
      } else {
        const b = (ph - 0.8) / 0.2;
        coin.position.set(0.029 - 0.059 * b, -0.07, -0.02);
        coin.rotation.set(0, 0, 0);
      }
    },
  };
}
