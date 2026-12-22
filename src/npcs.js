// Every inhabitant of the château and how they behave.
import * as THREE from 'three';
import { createCharacter } from './characters.js';
import { cloneModel } from './models.js';
import { moveCircle, sightBlocked, pathClear } from './collision.js';
import { findPath, roomAt, ROOMS, BIER } from './world.js';
import { shroud, strap } from './shroud.js';
import { lilies } from './flora.js';
import { seatMusician } from './quartet.js';
import { rigCouple, holdHands, danceBody } from './hold.js';
import { coinTrick, talkingHands } from './gestures.js';
import { damp, dampAngle, wrapAngle, mulberry32, spring } from './util.js';
import { clothStep, clothWalk } from './cloth.js';

const clampAbs = (x, m) => Math.max(-m, Math.min(m, x));
// how far another guest's body or dress keeps you off: a hooped gown's
// half-width, a cloak's, a coat's
const SPACE = { gown: 0.62, robe: 0.36 };
const personalSpace = (n) => SPACE[n.char.opts.build] || 0.3;
const ease = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const ROBES = [0x1a1820, 0x3a1018, 0x141c30, 0x261a30, 0x2a2219, 0x4a0a10, 0x1e1e1e, 0x16261c];
// gowns are where the colour of the ball is: jewel tones under the candles
const GOWNS = [0x7a1020, 0x1a2c66, 0x144a2c, 0x6a4a16, 0x4a1c54, 0x121216, 0x7a2410, 0x24384a];
const MASKS = ['volto', 'gold', 'bauta', 'colombina', 'silver', 'plague', 'volto', 'bauta', 'gold'];

// A guest whose lips are bare is seen to speak: the jaw drops on each
// syllable, four or five to the second, in phrases with pauses between.
function speakJaw(n, t, speaking, dt) {
  const jaw = n.char.jaw;
  if (!jaw) return;
  let a = 0;
  if (speaking) {
    const k = n.phase;
    const syl = Math.max(0, Math.sin(t * 28.3 + k) * 0.6 + Math.sin(t * 12.7 + k * 1.7) * 0.4 + 0.2);
    const phrase = Math.min(1, Math.max(0, (Math.sin(t * 0.83 + k * 2.1) + 0.55) * 1.6));
    a = 0.075 * Math.min(1.2, syl) * phrase;
  }
  jaw.rotation.x = damp(jaw.rotation.x, a, 22, dt);
}

// A bare face is never quite still: each guest has a resting set of the
// mouth (a few a smirk, one corner drawn up), and in company a smile comes
// and goes, now and then, as they listen or as they make their point.
function faceExpr(n, t, speaking, social, dt) {
  const f = n.char.face;
  if (!f) return;
  const k = n.phase;
  const wave = Math.max(0, Math.sin(t * 0.37 + k) * 0.6 + Math.sin(t * 0.83 + k * 2.3) * 0.4 - 0.42) * 1.7;
  const lift = Math.min(0.6, wave * (0.25 + 0.75 * social) + (speaking ? 0.12 : 0));
  const m = f.morphTargetInfluences;
  for (let i = 0; i < 2; i++) m[i] = damp(m[i], Math.min(1, n.smile[i] + lift * (0.7 + 0.3 * n.smile[i])), 3, dt);
}

export class NPC {
  constructor(char, opts) {
    this.char = char;
    this.pos = new THREE.Vector3(opts.x, 0, opts.z);
    this.facing = opts.facing ?? 0;
    this.baseFacing = this.facing;
    this.kind = opts.kind || 'guest';
    this.id = opts.id || null;
    this.name = opts.name || null;
    this.room = opts.room || roomAt(opts.x, opts.z);
    this.watcher = opts.watcher ?? true;
    this.phase = Math.random() * 10;
    // the set of the mouth at rest: a faint smile, or one corner drawn up
    const sm = 0.05 + Math.random() * 0.15, side = Math.random();
    this.smile = opts.smile || (side < 0.2 ? [sm + 0.3, sm * 0.3] : side < 0.4 ? [sm * 0.3, sm + 0.3] : [sm, sm]);
    this.headYaw = 0;
    this.talking = false;
    this.lookTarget = null;
    this.pose = opts.pose || 'stand';
    this.speed = 0;
    char.root.position.copy(this.pos);
    char.root.rotation.y = this.facing;
  }

  headWorld(out = new THREE.Vector3()) {
    return out.set(this.pos.x, 1.62 * this.char.opts.scale + (this.pose === 'kneel' ? -0.55 : this.pose === 'sit' ? -0.42 : 0), this.pos.z);
  }

  // Turn the head (and eventually the body) toward a point.
  trackHead(dt, target, maxYaw = 1.2) {
    let want = this.idleYaw || 0;
    if (target) {
      const a = Math.atan2(target.x - this.pos.x, target.z - this.pos.z);
      want = wrapAngle(a - this.facing);
      if (Math.abs(want) > maxYaw) want = Math.sign(want) * maxYaw;
    }
    // (the head eased round, and eased to a stop)
    const hy = this.hy || (this.hy = { x: this.headYaw || 0, v: 0 });
    if (hy.x !== this.headYaw) hy.x = this.headYaw || 0;
    this.headYaw = spring(hy, want, 6, dt);
    // (the head rides on the chest, which turns against the stride: held
    // steady, it looks where the figure means to)
    this.char.head.rotation.y = this.headYaw - (this.chestNet || 0);
    const hp = this.hp || (this.hp = { x: this.headPitch || 0, v: 0 });
    if (hp.x !== this.headPitch) hp.x = this.headPitch || 0;
    this.headPitch = spring(hp, target ? 0.05 : this.idlePitch || 0, 5, dt);
    this.char.head.rotation.x = this.headPitch + (this.nod || 0);
  }

  sync() {
    this.char.root.position.copy(this.pos);
    this.char.root.rotation.y = this.facing;
  }
}

// the rite's bow: the kneeler's lean from the knees, the back's bow from the
// hips (upright, then the depth of the bow) and the head's on it
const BOW = { lean: 0.1, c0: 0.08, c1: 0.6, h0: 0.05, h1: 0.3 };

export class NPCManager {
  constructor(scene, roomGroups) {
    this.scene = scene;
    this.roomGroups = roomGroups;
    this.all = [];
    this.named = {};
    this.sentinels = [];
    this.dancers = [];
    this.ritual = [];
    this.strollers = [];
    this.rand = mulberry32(1337);
    this.populate();
  }

  add(charOpts, opts) {
    const ch = createCharacter(charOpts);
    const npc = new NPC(ch, opts);
    const parent = opts.global ? this.scene : this.roomGroups[npc.room] || this.scene;
    parent.add(ch.root);
    this.all.push(npc);
    if (opts.id) this.named[opts.id] = npc;
    this.applyPose(npc);
    return npc;
  }

  applyPose(npc) {
    const b = npc.char.body;
    if (npc.pose === 'kneel') {
      b.position.y = -0.55;
      b.rotation.x = 0.25;
    } else if (npc.pose === 'sit') {
      b.position.y = -0.42;
    }
    npc.baseBodyY = b.position.y;
    npc.baseLean = b.rotation.x;
    // each guest breathes and fidgets at a pace of their own
    const r = this.rand;
    npc.tempo = 0.8 + r() * 0.5;
    npc.glanceTimer = r() * 5;
  }

  randomGuest(r, extra = {}) {
    const gown = r() < 0.35;
    const mask = MASKS[Math.floor(r() * MASKS.length)];
    // a lady's hair is dressed and powdered: a cowl alone over a gown, with
    // no cloak under it, read from behind as a sack on a dressmaker's dummy
    // (the draw is kept, so every guest after keeps their looks)
    const headwear = gown ? (r(), 'bun') : r() < 0.62 ? 'hood' : 'tricorn';
    const o = {
      build: gown ? 'gown' : 'robe',
      robe: gown ? GOWNS[Math.floor(r() * GOWNS.length)] : ROBES[Math.floor(r() * ROBES.length)],
      mask: gown && r() < 0.5 ? (r() < 0.5 ? 'colombina' : 'feather') : mask,
      headwear,
      // most heads powdered, as the fashion was; a few left their own colour
      hair: [0xd6cfc4, 0xcac2b6, 0xbdb4a8, 0xd9d4cc, 0x1a1210, 0x3a2414, 0x5a4030][Math.floor(r() * 7)],
      scale: 0.94 + r() * 0.12,
      trim: r() < 0.2 ? 0x6a5020 : null,
      brocade: r() < 0.5,
      ...extra,
    };
    // the plumes of a feather mask stand out of a hood, or into a hat's
    // brim, like a wing: only a dressed head wears one
    if (o.mask === 'feather' && o.headwear !== 'bun') o.mask = 'colombina';
    return o;
  }

  populate() {
    const r = this.rand;
    const face = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);

    // ---------------- named characters
    this.add({ spine: true, build: 'robe', robe: 0x09090b, mask: 'bauta', headwear: 'tricorn', trim: 0x8a6a2a, fold: false }, { id: 'majordomo', name: 'The Majordomo', x: 0, z: 2.0, facing: 0, room: 'foyer' });
    const lady = this.add({ spine: true, build: 'gown', robe: 0x1a1a1e, mask: 'feather', headwear: 'bun', hair: 0xd2cabe, skin: 0xe0c8b0 }, { id: 'lady', name: 'The Lady in Feathers', smile: [0.55, 0.1], x: 5.6, z: -11.2, facing: face(5.6, -11.2, 3, -13), room: 'ballroom' });
    this.giveGoblet(lady, 'brass_goblet_02');
    this.add({ spine: true, build: 'robe', robe: 0x5a0508, mask: 'bauta', headwear: 'hood', hoodColor: 0x5a0508, trim: 0x9a7a2a, trimMetal: true, fold: false }, { id: 'cardinal', name: 'The Cardinal', x: -5.8, z: -12.4, facing: face(-5.8, -12.4, -3, -14), room: 'ballroom' });
    const banker = this.add({ spine: true, build: 'robe', robe: 0x0a0a0c, mask: 'gold', headwear: 'tricorn', trim: 0x8a6a2a, trimMetal: true, fold: false }, { id: 'banker', name: 'The Banker', x: 6.2, z: -24.2, facing: face(6.2, -24.2, 3, -22), room: 'ballroom' });
    banker.play = coinTrick(banker);
    this.add({ spine: true, build: 'robe', robe: 0x1a140e, mask: 'scholar', headwear: 'none', hair: 0xcfc8b8, bands: true, gloves: 'white', fold: false }, { id: 'librarian', name: 'The Librarian', x: -15.1, z: -16.3, facing: face(-15.1, -16.3, -17, -14.5), room: 'library' });
    // those you speak with talk with their hands while their lines play
    for (const id of ['majordomo', 'cardinal', 'librarian']) this.named[id].play = talkingHands(this.named[id]);
    this.add({ build: 'robe', robe: 0x0a0506, mask: 'red', headwear: 'hood', staff: true }, { id: 'warden', name: 'The Warden', x: 0, z: -27.3, facing: 0, room: 'ballroom', watcher: false });

    // ---------------- ballroom guests in conversation clusters
    const clusters = [
      [-4.5, -10.5, 3], [3.2, -9.8, 2], [-6.4, -16.8, 3], [6.4, -17.6, 2], [-3.6, -25.8, 3], [3.6, -26.4, 2], [-6.6, -21.5, 2],
    ];
    this.clusters = [];
    for (const [cx, cz, n] of clusters) {
      const cl = { members: [], speaker: 0, timer: 1 + r() * 4 };
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r();
        const x = cx + Math.cos(a) * 0.85, z = cz + Math.sin(a) * 0.85;
        // one or two in each group talk with their hands
        const talker = i < Math.max(1, n - 1);
        const g = this.add(this.randomGuest(r, talker ? { fold: false, spine: true } : { spine: true }), { x, z, facing: face(x, z, cx, cz), room: 'ballroom' });
        g.cluster = cl;
        cl.members.push(g);
        // (the goblet first: a talker holds it in the hand that rests)
        if (r() < 0.45) this.giveGoblet(g, ['brass_goblet_01', 'brass_goblet_02', 'brass_goblet_03'][i % 3]);
        if (talker) g.play = talkingHands(g);
      }
      this.clusters.push(cl);
    }
    // dancers
    for (let i = 0; i < 5; i++) {
      const a = this.add(this.randomGuest(r, { build: 'robe', headwear: r() < 0.5 ? 'tricorn' : 'hood', fold: false }), { x: 0, z: -18, room: 'ballroom', watcher: false });
      const b = this.add(this.randomGuest(r, { build: 'gown', headwear: 'bun', fold: false }), { x: 0, z: -18, room: 'ballroom', watcher: false });
      a.dancer = b.dancer = true;
      const couple = { a, b, offset: (i / 5) * Math.PI * 2 };
      rigCouple(couple);
      this.dancers.push(couple);
    }
    // the quartet, seated on the dais
    // (the harpsichordist at the keyboard, three behind the music stands;
    // see F.orchestra)
    for (const [x, z, facing, kind] of [[-9.32, -27.55, Math.PI / 2, 'harpsichord'], [-8.45, -26.62, 0.35, 'violin'], [-6.87, -26.72, 0.1, 'viola'], [-5.85, -27.23, 0.5, 'cello']]) {
      const n = this.add({ build: 'robe', robe: 0x0a0a0a, mask: 'sleeper', headwear: 'tricorn', fold: !kind }, { x, z, facing, room: 'ballroom', pose: 'sit', watcher: false, kind: 'musician' });
      n.musician = true;
      n.char.root.position.y = 0.4;
      n.baseY = 0.4;
      if (kind) n.play = seatMusician(n, kind, x * 0.37);
    }
    // sentinels standing in the ballroom corners
    this.addSentinel({ x: -9.2, z: -7.9, facing: face(-9.2, -7.9, 0, -18), room: 'ballroom', static: true });
    this.addSentinel({ x: 9.2, z: -28.2, facing: face(9.2, -28.2, 0, -18), room: 'ballroom', static: true });

    // ---------------- foyer
    for (const [x, z, tx, tz] of [[-5.2, -2.8, -4.4, -3.6], [-4.4, -3.6, -5.2, -2.8], [5.4, 2.5, 4.6, 3.1], [4.6, 3.1, 5.4, 2.5]]) {
      this.add(this.randomGuest(r, { spine: true }), { x, z, facing: face(x, z, tx, tz), room: 'foyer' });
    }

    // ---------------- library & gallery visitors
    this.add(this.randomGuest(r, { spine: true }), { x: -21.2, z: -20.2, facing: -Math.PI / 2, room: 'library' });
    this.add(this.randomGuest(r, { build: 'gown', headwear: 'bun', spine: true }), { x: -12.2, z: -22.6, facing: Math.PI / 2, room: 'library' });
    this.add(this.randomGuest(r, { spine: true }), { x: 11.6, z: -12.6, facing: -Math.PI / 2, room: 'gallery' });
    const s1 = this.add(this.randomGuest(r, { build: 'gown', headwear: 'bun', spine: true }), { x: 12, z: -24, facing: 0, room: 'gallery' });
    s1.stroll = { room: 'gallery', wait: 3 };
    this.strollers.push(s1);
    const s2 = this.add(this.randomGuest(r, { spine: true }), { x: 2, z: -14, facing: 0, room: 'ballroom' });
    s2.stroll = { room: 'ballroom', wait: 5 };
    this.strollers.push(s2);
    const s3 = this.add(this.randomGuest(r, { build: 'gown', headwear: 'bun', spine: true }), { x: -2, z: -22, facing: 0, room: 'ballroom' });
    s3.stroll = { room: 'ballroom', wait: 4 };
    this.strollers.push(s3);

    // ---------------- patrolling sentinels
    this.addSentinel({
      x: -21, z: -10.5, room: 'library', global: true,
      route: [
        { x: -21, z: -10.5, wait: 2, look: Math.PI / 2 },
        { x: -21, z: -24.2, wait: 3, look: Math.PI / 2 },
        { x: -12.8, z: -24.2, wait: 2, look: 0 },
        { x: -12.8, z: -10.2, wait: 1 },
        { x: -14.5, z: -3.2, wait: 3.5, look: Math.PI },
        { x: -12.8, z: -10.2, wait: 1 },
      ],
    });
    this.addSentinel({
      x: 13.5, z: -27, room: 'gallery', global: true,
      route: [
        { x: 13.5, z: -27, wait: 3, look: 0 },
        { x: 13.5, z: -9.2, wait: 1 },
        { x: 13.0, z: -4.2, wait: 3.5, look: 0 },
        { x: 13.5, z: -9.2, wait: 1, look: 0 },
      ],
    });
    this.addSentinel({
      x: 62, z: -32, room: 'crypt',
      route: [
        { x: 62, z: -32, wait: 2.5, look: Math.PI },
        { x: 62, z: -40, wait: 2.5, look: -Math.PI / 2 },
        { x: 58, z: -40, wait: 2, look: Math.PI },
        { x: 58, z: -32, wait: 2.5, look: Math.PI / 2 },
      ],
    });
    // sanctum guards inside the doors
    this.addSentinel({ x: -2.6, z: -30.6, facing: Math.PI, room: 'sanctum', static: true });
    this.addSentinel({ x: 2.6, z: -30.6, facing: Math.PI, room: 'sanctum', static: true });

    // ---------------- the rite
    const cz = -37;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
      const x = Math.cos(a) * 3.3, z = cz + Math.sin(a) * 3.3;
      // (with a spine, to bow from the hips: see update)
      const n = this.add({ build: 'robe', robe: 0x0a0809, hoodColor: 0x0a0809, mask: i % 3 === 0 ? 'gold' : 'volto', headwear: 'hood', spine: true }, { x, z, facing: face(x, z, 0, cz), room: 'sanctum', pose: 'kneel', watcher: false, kind: 'ritual' });
      this.ritual.push(n);
    }
    this.add({ build: 'robe', robe: 0x5c0408, mask: 'gm', headwear: 'hood', hoodColor: 0x5c0408, trim: 0xc59a42, trimMetal: true, halo: true, staff: 'gold', wheel: true, scale: 1.06 }, { id: 'gm_rite', name: 'The Grand Master', x: 0, z: cz, facing: 0, room: 'sanctum', watcher: false, kind: 'ritual' });

    // ---------------- the crypt
    const elise = this.add({ build: 'gown', robe: 0x1a2232, mask: 'sleeper', headwear: 'none', hair: 0x3a2214, skin: 0xe0c8b0 }, { id: 'elise', name: 'Élise', x: 55.55, z: -42.6, room: 'crypt', watcher: false, kind: 'elise' });
    const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0));
    elise.char.root.quaternion.setFromRotationMatrix(basis);
    elise.char.root.position.set(55.55, 1.07, -42.6);
    elise.char.root.children.forEach((c) => { if (c !== elise.char.body) c.visible = false; });
    // lying down, the hooped skirt would stand up like a fan: unhooped,
    // it falls flat and close about the legs, under the sheet
    const ramp = (y) => Math.min(1, Math.max(0, (y - 0.78) / 0.28)) ** 2;
    elise.char.body.traverse((o) => {
      // only what is cut in the body's own frame: the head, and the bows,
      // hands and jewels pinned on with a transform of their own, keep
      // their shape (they move in with the cloth they sit on)
      if (!o.isMesh || o.parent !== elise.char.body) return;
      if (o.position.lengthSq() > 1e-10 || Math.abs(o.quaternion.w) < 0.999999 || Math.abs(o.scale.x * o.scale.y * o.scale.z - 1) > 1e-6) {
        const r = ramp(o.position.y);
        o.position.x *= 0.36 + 0.64 * r;
        o.position.z *= 0.22 + 0.78 * r;
        return;
      }
      o.geometry.computeBoundingBox();
      if (o.geometry.boundingBox.min.y > 1.05) return;
      const g = o.geometry.clone();
      const p = g.attributes.position, n = g.attributes.normal;
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i), r = ramp(y), k = 0.22 + 0.78 * r, w = 0.36 + 0.64 * r;
        p.setXYZ(i, p.getX(i) * w, y, p.getZ(i) * k);
        if (n) n.setXYZ(i, ...v.set(n.getX(i) / w, n.getY(i), n.getZ(i) / k).normalize().toArray());
      }
      o.geometry = g;
    });
    elise.lying = true;
    // let her shoulders and head rest on the pall rather than float over it
    {
      const root = elise.char.root, v = new THREE.Vector3();
      root.updateWorldMatrix(true, true);
      let low = Infinity;
      elise.char.body.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        const p = o.geometry.attributes.position;
        for (let i = 0; i < p.count; i += 3) {
          v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
          if (v.x > root.position.x + 1.15) low = Math.min(low, v.y);
        }
      });
      if (low < Infinity) root.position.y += BIER.top + 0.008 - low;
    }
    // a linen sheet drawn up to her waist, her hands folded on its hem;
    // the pall overhangs the black marble by 6 cm at the foot, 8.5 at the sides
    const straps = [0.64, 0.24].map((at) => elise.char.root.position.x + at);
    const sheet = shroud(elise.char.body, {
      x0: BIER.x - BIER.len / 2 - 0.06, x1: elise.char.root.position.x + 0.99,
      z0: BIER.z, w: BIER.wid / 2 + 0.095, top: BIER.top,
      // the sleeves and gloves, and what is sewn on above the waist
      skip: (o) => o.geometry.boundingBox && o.geometry.boundingBox.min.y > 0.96,
      // her toes, standing up under the linen
      feet: [-1, 1].map((s) => ({ x: elise.char.root.position.x + 0.05, z: BIER.z + s * 0.07, y: BIER.top + 0.2 })),
      ties: straps,
    });
    (this.roomGroups.crypt || this.scene).add(sheet);
    // and two straps over the linen, across her thighs and her shins,
    // buckled to iron rings under the pall
    this.eliseStraps = new THREE.Group();
    for (const x of straps) this.eliseStraps.add(strap(elise.char.body, sheet, { x, z0: BIER.z, w: BIER.wid / 2 + 0.095, top: BIER.top }));
    (this.roomGroups.crypt || this.scene).add(this.eliseStraps);
    // white lilies laid over her lap, their stems gathered under her hands
    const R = elise.char.root.position.x;
    (this.roomGroups.crypt || this.scene).add(lilies(sheet.userData.height, [
      { from: [R + 0.985, BIER.z - 0.012], to: [R + 0.775, BIER.z - 0.078], bend: -0.012 },
      { from: [R + 0.99, BIER.z + 0.002], to: [R + 0.735, BIER.z + 0.008], bend: 0.008, bud: 1 },
      { from: [R + 0.985, BIER.z + 0.015], to: [R + 0.79, BIER.z + 0.088], bend: 0.014 },
    ]));

    const gm = this.add({ build: 'robe', robe: 0x5c0408, mask: 'gm', headwear: 'hood', hoodColor: 0x5c0408, trim: 0xc59a42, trimMetal: true, halo: true, staff: 'gold', wheel: true, face: true, age: 1, skin: 0x8a6248, scale: 1.06, spine: true }, { id: 'gm', name: 'The Grand Master', x: 65.5, z: -27.5, facing: Math.PI, room: 'crypt', watcher: false, kind: 'escort' });
    gm.char.root.visible = false;
    gm.hidden = true;
    this.escorts = [];
    for (const sx of [-1, 1]) {
      const e = this.add(this.sentinelLook(), { x: 65.5 + sx * 0.8, z: -27, facing: Math.PI, room: 'crypt', watcher: false, kind: 'escort' });
      e.char.root.visible = false;
      e.hidden = true;
      this.escorts.push(e);
    }
  }

  // a goblet of wine held in the folded hands
  giveGoblet(n, node) {
    const gown = n.char.opts.build === 'gown';
    const g = cloneModel('brass_goblets', { node, height: 0.16 });
    if (!g) return;
    g.position.set(gown ? 0.07 : 0.035, gown ? 0.985 : 1.005, gown ? 0.19 : 0.27);
    g.rotation.y = Math.random() * 6;
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.userData.goblet = true;
    n.char.body.add(g);
  }

  sentinelLook() {
    return { build: 'robe', robe: 0x050505, hoodColor: 0x050505, mask: 'sentinel', headwear: 'hood', staff: true, scale: 1.08, spine: true };
  }

  addSentinel(o) {
    const n = this.add(this.sentinelLook(), { x: o.x, z: o.z, facing: o.facing ?? 0, room: o.room, global: o.global, kind: 'sentinel', watcher: false });
    n.route = o.route || null;
    n.static = !!o.static;
    n.routeIndex = 0;
    n.path = [];
    n.wait = 0;
    n.state = 'patrol';
    n.awareness = 0;
    n.lostTimer = 0;
    n.lastSeen = null;
    n.lookPhase = Math.random() * 6;
    n.home = { x: o.x, z: o.z, facing: o.facing ?? 0 };
    this.sentinels.push(n);
    return n;
  }

  // ---------------------------------------------------------- behaviour

  // Walk toward a mark: turn to it first, ease into the pace and, at the
  // last mark of a path (`arrive`), ease out onto it, always moving the
  // way the figure faces rather than sliding sideways.
  // A walker keeps a civil distance from the other guests: a gown's hoops
  // stand a yard and a half across, and nobody walks through them. Returns a
  // steer away from, and round, whoever stands ahead along (ax, az).
  giveWay(n, ax, az) {
    const rn = personalSpace(n);
    let rx = 0, rz = 0;
    const sides = n.waySides || (n.waySides = new Map());
    for (const m of this.all) {
      if (m === n || m.room !== n.room || m.hidden || m.dancer || !m.char.root.visible) continue;
      const ox = n.pos.x - m.pos.x, oz = n.pos.z - m.pos.z;
      const od = Math.hypot(ox, oz), R = rn + personalSpace(m);
      if (od > R + 0.9 || od < 1e-4) { sides.delete(m); continue; }
      // (only those ahead, or alongside)
      const ahead = -(ox * ax + oz * az) / od;
      if (ahead < -0.3) { sides.delete(m); continue; }
      const w = Math.min(1.5, (R + 0.9 - od) / 0.9 * 1.2) * (0.4 + 0.6 * Math.max(0, ahead));
      // round them on the side the walker already favours, and once
      // chosen, keep to it till it is plainly the wrong one (chosen afresh
      // every frame, a walker coming straight at someone went one way and
      // the other by turns, and shuffled on the spot)
      const cr = (ox * az - oz * ax) / od;
      let side = sides.get(m);
      if (side === undefined || cr * side < -0.35) side = cr >= 0 ? 1 : -1;
      sides.set(m, side);
      rx += (ox / od) * w * 0.7 + az * side * w * 0.8;
      rz += (oz / od) * w * 0.7 - ax * side * w * 0.8;
    }
    return [rx, rz];
  }

  walkTo(n, target, speed, dt, arrive = true) {
    const dx = target.x - n.pos.x, dz = target.z - n.pos.z;
    const d = Math.hypot(dx, dz);
    // (coming to where they meant to stop, they slow into it and stand,
    // ready to set off again from a stand; passing a point on the way, they
    // go on without checking)
    // (and a spot they cannot quite reach, against a table or another
    // guest's skirts, they give up as soon as they stop getting any nearer
    // to it, rather than shuffle to and fro at it)
    let near0 = false;
    if (arrive) {
      const a = n.arr && n.arr.target === target ? n.arr : (n.arr = { target, best: d, t: 0 });
      if (d < a.best - 0.01) { a.best = d; a.t = 0; } else a.t += dt;
      near0 = d < 0.6 && a.t > 0.5;
    }
    if (d < (arrive ? 0.02 : 0.15) || near0) {
      if (arrive) { n.vel = 0; n.vs = null; n.arr = null; n.steer = null; }
      return true;
    }
    // the way to go, bent round whoever stands ahead
    let ax = dx / d, az = dz / d;
    if (!n.dancer) {
      const [rx, rz] = this.giveWay(n, ax, az);
      // (arriving beside someone on purpose, the bend fades out)
      const k = Math.min(1, d / 1.2);
      ax += rx * k; az += rz * k;
      const al = Math.hypot(ax, az) || 1;
      ax /= al; az /= al;
    }
    // (the last half metre to a stop is stepped straight on to the spot,
    // still facing the way they came: led by the facing all the way in, as
    // on the way, they circled round it, turning about to make it)
    const near = arrive ? Math.max(0, Math.min(1, (0.6 - d) / 0.45)) : 0;
    // (the way eased round, not taken up outright frame by frame)
    if (!n.dancer) {
      const st = n.steer || (n.steer = { x: ax, z: az });
      const ke = 1 - Math.exp(-dt * 10);
      st.x += (ax - st.x) * ke; st.z += (az - st.z) * ke;
      const sl = Math.hypot(st.x, st.z);
      if (sl > 1e-3) { ax = st.x / sl; az = st.z / sl; }
    }
    const want = Math.atan2(ax, az);
    n.facing = dampAngle(n.facing, want, 6 * (1 - near), dt);
    const off = Math.abs(wrapAngle(want - n.facing));
    let goal = speed * (Math.max(0.15, Math.min(1, 1.2 - off)) * (1 - near) + near);
    // (slowing at an even rate to a stand at the spot, and the pace eased
    // up and down as a spring: taken up at its full rate of change, the
    // figure jerked into motion, and it stopped dead from half a walking
    // pace on arriving)
    // (the braking held to outright, not through the spring, whose lag
    // brought them on to the spot still at a walk)
    const brake = arrive ? Math.sqrt(2 * 1.1 * d) : Infinity;
    const vs = n.vs || (n.vs = { x: n.vel || 0, v: 0 });
    if (vs.x !== (n.vel || 0)) { vs.x = n.vel || 0; vs.v = 0; }
    n.vel = Math.max(0, spring(vs, Math.min(goal, brake), goal > vs.x ? 6 : 8, dt));
    if (n.vel > brake) { n.vel = brake; vs.v = Math.min(vs.v, 0); }
    vs.x = n.vel;
    const step = Math.min(d, n.vel * dt);
    const lead = 0.6 * (1 - near);
    const mx = Math.sin(n.facing) * lead + ax * (1 - lead), mz = Math.cos(n.facing) * lead + az * (1 - lead);
    const ml = Math.hypot(mx, mz) || 1;
    const old = { x: n.pos.x, z: n.pos.z };
    moveCircle(n.pos, (mx / ml) * step, (mz / ml) * step, 0.3);
    n.speed = Math.hypot(n.pos.x - old.x, n.pos.z - old.z) / Math.max(dt, 1e-4);
    n.stuck = n.vel > 0.25 && n.speed < n.vel * 0.3 ? (n.stuck || 0) + dt : 0;
    return false;
  }

  followPath(n, speed, dt, arrive = true) {
    if (!n.path.length) return true;
    if (this.walkTo(n, n.path[0], speed, dt, arrive && n.path.length === 1)) n.path.shift();
    if (n.stuck > 0.5 && n.path.length) {
      // blocked: side-step along whatever is in the way, then the other way
      n.side ||= Math.random() < 0.5 ? -1 : 1;
      const tg = n.path[0];
      const a = Math.atan2(tg.x - n.pos.x, tg.z - n.pos.z) + n.side * Math.PI / 2;
      moveCircle(n.pos, Math.sin(a) * 0.8 * dt, Math.cos(a) * 0.8 * dt, 0.3);
      if (n.stuck > 2.5) { n.side = -n.side; n.stuck = 0.6; n.unstick = (n.unstick || 0) + 1; }
      if (n.unstick > 3) {
        n.pos.x += (Math.random() - 0.5) * 0.4;
        n.pos.z += (Math.random() - 0.5) * 0.4;
        n.unstick = 0;
      }
    } else if (!n.stuck) n.side = 0;
    return n.path.length === 0;
  }

  canSee(n, target, range, fov) {
    const dx = target.x - n.pos.x, dz = target.z - n.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > range) return false;
    const look = n.facing + n.headYaw;
    const ang = Math.abs(wrapAngle(Math.atan2(dx, dz) - look));
    if (ang > fov && d > 1.4) return false;
    return !sightBlocked(n.pos.x, n.pos.z, target.x, target.z);
  }

  // The body's pose carried over from one way of moving to the next and
  // let go of over a quarter of a second. (Walking and standing each set
  // the hips' sway and roll outright: passing from one to the other, the
  // figure jumped a couple of centimetres sideways in a frame.)
  crossfade(n, mode, dt, fn) {
    const P = n.char.body.position, R = n.char.body.rotation, C = n.char.chest ? n.char.chest.rotation : null;
    const pre = [P.x, P.y, R.x, R.z, C ? C.x : 0, C ? C.z : 0];
    fn();
    // (standing eases the chest round by itself, so only walking, which
    // sets it outright, needs it carried over)
    const cw = C && mode === 'walk';
    if (n.animMode !== undefined && n.animMode !== mode) n.poseOff = [pre[0] - P.x, pre[1] - P.y, pre[2] - R.x, pre[3] - R.z, cw ? pre[4] - C.x : 0, cw ? pre[5] - C.z : 0];
    n.animMode = mode;
    const o = n.poseOff;
    if (!o) return;
    const k = Math.exp(-dt * 9);
    for (let i = 0; i < 6; i++) o[i] *= k;
    P.x += o[0]; P.y += o[1]; R.x += o[2]; R.z += o[3];
    if (cw) { C.x += o[4]; C.z += o[5]; }
    if (Math.abs(o[0]) + Math.abs(o[1]) + Math.abs(o[2]) + Math.abs(o[3]) + Math.abs(o[4]) + Math.abs(o[5]) < 1e-4) n.poseOff = null;
  }

  // Robed and gowned figures walk without legs to show: the steps are
  // read in the body (a dip as each foot takes the weight, the hips over
  // the standing foot, the shoulders turning against the stride) and in
  // the hem, which each knee pushes out as it comes through. The steps are
  // paced by the ground covered, and a figure turning on the spot shuffles.
  animateWalk(n, dt) {
    const v = Math.min(n.speed || 0, 4);
    const turn = n.lastFacing === undefined ? 0 : Math.abs(wrapAngle(n.facing - n.lastFacing)) / Math.max(dt, 1e-4);
    n.lastFacing = n.facing;
    const shuffle = Math.min(0.5, turn * 0.3) * (1 - Math.min(1, v / 0.4));
    n.walkAmt = damp(n.walkAmt || 0, Math.max(Math.min(1, v / 1.1), shuffle), 6, dt);
    n.phase += ((v * dt) / (0.5 + 0.12 * Math.min(v, 2)) + Math.min(turn, 3) * dt * 0.35 * (1 - Math.min(1, v / 0.4))) * Math.PI;
    const ph = n.phase, w = n.walkAmt;
    const b = n.char.body;
    // in a gown the walk is a glide: hardly a rise and fall, but the hips
    // carried from side to side and turning with each step, which the
    // skirts on their panniers swing against
    const g = n.char.opts.build === 'gown' ? 1 : 0;
    b.position.y = (n.baseBodyY || 0) + (Math.abs(Math.sin(ph)) - 0.6) * (0.024 - 0.012 * g) * w;
    b.position.x = Math.sin(ph) * (0.016 + 0.018 * g) * w;
    b.rotation.z = -Math.sin(ph) * (0.018 + 0.01 * g) * w;
    b.rotation.y = Math.cos(ph) * (0.045 + 0.035 * g) * w;
    b.rotation.x = (n.baseLean || 0) + 0.03 * w;
    // the shoulders turn against the hips and stay nearly level as the hips
    // roll; the chest settles a touch forward as each foot takes the weight
    const chest = n.char.chest;
    if (chest) {
      const cy = -b.rotation.y * 1.5, cz = -b.rotation.z * 0.8;
      chest.rotation.set(0.012 * w * Math.abs(Math.sin(ph)), cy, cz, 'YXZ');
      n.chestNet = b.rotation.y + cy;
    }
    // the knees, felt through the cloth: the leading side of the hem pushed
    // out, the trailing side drawn back
    const sw = n.char.sway;
    const k = Math.cos(ph) * 0.17 * w;
    sw.legs.value.y = k;
    sw.legs.value.x = -k;
    sw.lag.value.set(0, -0.05 * Math.min(1, v / 1.1), 0, 0);
    sw.ripple.value.set(0.006 + 0.008 * w, ph * 0.5, 0.004 * w, 0);
    // a gown's or a cloak's skirt swings and folds as the simulation of it
    // did; the knees then need pressing through it only a little
    n.clothW = w;
    if (clothWalk(n.char, ph, w)) { sw.legs.value.x *= 0.45; sw.legs.value.y *= 0.45; }
  }

  // Standing guests breathe, shift their weight, glance about; in a
  // conversation the speaker nods and leans in while the others turn to them.
  idleSway(n, t, dt = 0.016) {
    const b = n.char.body;
    const k = n.phase, tp = n.tempo || 1;
    const breath = Math.sin(t * 1.3 * tp + k);
    // the weight is held on one leg a good while, then passed to the other
    // in a second or so (not rocked to and fro): the hips over the standing
    // foot, the free knee easing the cloth in front of it forward
    const st = (n.stance ||= { on: this.rand() < 0.5 ? 1 : -1, u: 1, wait: 2 + this.rand() * 14 });
    st.from ??= st.on;
    st.wait -= dt;
    if (st.wait <= 0 && st.u >= 1) { st.from = st.on; st.on = -st.on; st.u = 0; st.wait = 7 + this.rand() * 13; }
    st.u = Math.min(1, st.u + dt / (1.3 / tp));
    const hold = st.from + (st.on - st.from) * ease(0.15, 0.8, st.u);
    const shift = hold * 0.85 + Math.sin(t * 0.71 * tp + k * 2.3) * 0.15;
    // with a spine the hips go well over, the shoulders tilting back the
    // other way to keep the head above the feet (contrapposto); all of a
    // piece, any more than a touch of it was a skittle rocking
    const sup = n.char.chest && n.pose === 'stand' ? 1 : 0;
    b.rotation.z = shift * (0.016 + 0.012 * sup);
    b.rotation.y *= Math.exp(-dt * 4); // settling from the last stride
    b.position.x = shift * (0.018 + 0.012 * sup);
    b.position.y = (n.baseBodyY || 0) + breath * 0.0035;
    // the speaker leans in and beats out the phrase with small nods; a
    // listener nods slowly along. (The lean and each kind of nod eased in
    // and out as the floor passes from one to another: switched outright,
    // the whole figure jerked upright, or into a lean, in a frame.)
    let lean = 0, nodS = 0, nodL = 0;
    const cl = n.cluster;
    const pulse = (x) => { const s = Math.max(0, Math.sin(x)); return s * s * 1.3; };
    if (n.speakUntil > t) {
      lean = 0.03 + 0.015 * Math.sin(t * 2.1 + k);
      nodS = 0.06;
    } else if (cl) {
      const speaker = cl.members[cl.speaker];
      if (speaker === n) {
        lean = 0.035 + 0.02 * Math.sin(t * 2.1 + k);
        nodS = 0.07;
        n.idleYaw = Math.sin(t * 0.5 + k) * 0.35;
      } else if (speaker) {
        const a = Math.atan2(speaker.pos.x - n.pos.x, speaker.pos.z - n.pos.z);
        n.idleYaw = clampAbs(wrapAngle(a - n.facing), 1.0);
        nodL = 0.025;
      }
    }
    const es = n.eased || (n.eased = { lean: { x: 0, v: 0 }, nodS: { x: 0, v: 0 }, nodL: { x: 0, v: 0 } });
    lean = spring(es.lean, lean, 4, dt);
    n.nod = spring(es.nodS, nodS, 5, dt) * pulse(t * 4.3 + k) * (0.5 + 0.5 * Math.sin(t * 0.9 + k)) + spring(es.nodL, nodL, 4, dt) * pulse(t * 1.7 + k);
    if (!cl && !(n.speakUntil > t)) {
      n.glanceTimer -= dt;
      if (n.glanceTimer <= 0) {
        n.glanceTimer = 2.5 + this.rand() * 6;
        n.idleYaw = this.rand() < 0.35 ? 0 : (this.rand() - 0.5) * 1.4;
        n.idlePitch = (this.rand() - 0.6) * 0.25;
      }
    }
    b.rotation.x = (n.baseLean || 0) + lean + breath * 0.006;
    const chest = n.char.chest;
    if (chest) {
      const f = Math.exp(-dt * 4), g = 1 - f;
      if (sup) {
        // the shoulders come round after the eyes and the head, a third of
        // the way and late, as a listener turns to whoever has begun to
        // speak; the breath lifts them; and the one who speaks leans on the
        // phrase from the waist
        const cy = (n.chestY ||= { x: 0, v: 0 });
        spring(cy, clampAbs((n.headYaw || 0) * 0.34, 0.3) + Math.sin(t * 0.37 * tp + k * 1.9) * 0.025, 2.6, dt);
        const px = 0.014 * breath + 1.1 * n.nod * 0.5 + lean * 0.8;
        chest.rotation.set(
          chest.rotation.x * f + g * px,
          chest.rotation.y * f + g * cy.x,
          chest.rotation.z * f - g * (shift * 0.05 + Math.sin(t * 0.53 * tp + k) * 0.008), 'YXZ');
      } else {
        // (the shoulders tilting a little against the hips)
        chest.rotation.set(chest.rotation.x * f, chest.rotation.y * f, chest.rotation.z * f - g * shift * 0.035, 'YXZ');
      }
      n.chestNet = b.rotation.y + chest.rotation.y;
    }
    speakJaw(n, t, n.speakUntil > t || (cl && cl.members[cl.speaker] === n), dt);
    faceExpr(n, t, n.speakUntil > t || (cl && cl.members[cl.speaker] === n), cl || n.talking ? 1 : 0, dt);
    const sw = n.char.sway;
    // (legs.x is the knee on the -x side)
    sw.legs.value.x = Math.max(0, hold) * 0.05;
    sw.legs.value.y = Math.max(0, -hold) * 0.05;
    sw.lag.value.set(-shift * 0.02, 0, 0, 0);
    sw.ripple.value.set(0.004, t * 0.7 * tp + k, 0.002, 0);
    // the stride's swing dies out of the skirt, the springs carrying on
    n.clothW = damp(n.clothW || 0, 0, 4, dt);
    n.walkAmt = damp(n.walkAmt || 0, 0, 4, dt);
    clothWalk(n.char, n.phase, n.clothW);
  }

  update(dt, t, game) {
    const player = game.player;
    const ppos = player.pos;
    const pHead = player.headPos();
    // the player's own face, for the guests' eyes to meet
    const pEyes = player.char.head.getWorldPosition(this._pEyes || (this._pEyes = new THREE.Vector3()));
    const visible = game.visibleRooms;

    for (const cl of this.clusters) {
      cl.timer -= dt;
      if (cl.timer <= 0) {
        cl.timer = 3 + this.rand() * 5;
        cl.speaker = (cl.speaker + 1 + Math.floor(this.rand() * (cl.members.length - 1))) % cl.members.length;
      }
    }

    for (const n of this.all) {
      if (n.hidden) continue;
      if (n.kind === 'sentinel' || n.lying) continue;
      if (!n.global && !visible.has(n.room)) continue;
      if (n.dancing || n.stroll) continue;
      // idle guests: sway, and turn their heads to watch you pass
      this.idleSway(n, t, dt);
      if (n.musician) {
        n.char.body.rotation.x = Math.sin(t * Math.PI * 2 * (72 / 60) / 3 + n.phase) * (n.play ? n.play.sway : 0.06);
      }
      if (n.play) n.play.update(t);
      // the eyes go first: to you when you talk or pass close, otherwise to
      // whoever holds the floor (the speaker to one listener after another)
      let eyesOn = null;
      const cl = n.cluster;
      if (cl && cl.members.length > 1) {
        const sp = cl.members[cl.speaker];
        const who = sp !== n ? sp : cl.members[(cl.speaker + 1 + (Math.floor(t / 2.7 + n.phase) % (cl.members.length - 1))) % cl.members.length];
        if (who && !who.hidden) eyesOn = who.char.head.getWorldPosition(n.gazeAt || (n.gazeAt = new THREE.Vector3()));
      }
      if (n.talking && n.lookTarget) {
        n.facing = dampAngle(n.facing, Math.atan2(n.lookTarget.x - n.pos.x, n.lookTarget.z - n.pos.z), 3, dt);
        n.sync();
        n.trackHead(dt, null);
        eyesOn = pEyes;
      } else if (n.watcher) {
        const d = n.pos.distanceTo(ppos);
        const range = 3.5 + game.state.suspicion * 0.05;
        n.trackHead(dt, d < range ? ppos : null, 1.3);
        if (d < range) eyesOn = pEyes;
        if (!n.talking && n.facing !== n.baseFacing) {
          n.facing = dampAngle(n.facing, n.baseFacing, 1.2, dt);
          n.sync();
        }
      }
      n.char.gaze = eyesOn;
    }

    // dancers: couples in hold, turning a full circle every two bars while
    // they progress around the floor; down on the first beat, rising through
    // the second and third, the skirts swinging out with the turn
    if (visible.has('ballroom')) {
      const beat = 60 / 72;
      const bar = beat * 3;
      for (const p of this.dancers) {
        const orbit = t * (Math.PI * 2 / 70) + p.offset;
        const cx = Math.cos(orbit) * 4.0, cz = -18 + Math.sin(orbit) * 3.6;
        // the turn comes in steps, quickest as the feet pass on each beat
        const beats = (t + p.offset) / beat;
        const spin = -(t * (Math.PI * 2 / (bar * 2)) + p.offset * 3 + 0.09 * Math.sin(beats * Math.PI * 2));
        // (an arm's length between them, a little bent at the elbow; the
        // raised hands held out to the side, clear of their faces)
        const R = 0.38;
        const ox = Math.cos(spin) * R, oz = Math.sin(spin) * R;
        p.a.pos.set(cx + ox, 0, cz + oz);
        p.b.pos.set(cx - ox, 0, cz - oz);
        // each faces the other across the joined hands
        p.a.facing = Math.atan2(-ox, -oz) - 0.04;
        p.b.facing = Math.atan2(ox, oz) - 0.04;
        p.a.sync();
        p.b.sync();
        let rise = 0;
        for (const [n, sgn] of [[p.a, 1], [p.b, -1]]) {
          rise = danceBody(n.char, sgn, beats, spin);
          const sw = n.char.sway;
          // the turn carries the hem outward and behind
          sw.lag.value.set(0.05, -0.08, n.char.opts.build === 'gown' ? 0.09 : 0.05, n.char.opts.build === 'gown' ? 0.36 : 0.3);
          sw.ripple.value.set(0.012, -spin * 3, 0.006, 0);
          // one step a beat, the lead changing foot each time
          sw.legs.value.x = Math.sin(beats * Math.PI) * 0.09 * sgn;
          sw.legs.value.y = -sw.legs.value.x;
          // a stride every two beats, small steps on the turn
          clothWalk(n.char, beats * Math.PI + sgn * Math.PI / 2, 0.5);
        }
        holdHands(p, rise);
        p.a.char.gaze = p.b.char.head.getWorldPosition(p.a.gazeAt || (p.a.gazeAt = new THREE.Vector3()));
        p.b.char.gaze = p.a.char.head.getWorldPosition(p.b.gazeAt || (p.b.gazeAt = new THREE.Vector3()));
        p.a.dancing = p.b.dancing = true;
      }
    }

    // strollers
    for (const n of this.strollers) {
      if (!visible.has(n.room)) continue;
      const s = n.stroll;
      if (s.wait > 0) {
        s.wait -= dt;
        n.speed = 0;
        this.crossfade(n, 'stand', dt, () => this.idleSway(n, t, dt));
        n.trackHead(dt, n.pos.distanceTo(ppos) < 4 ? ppos : null);
        n.char.gaze = n.pos.distanceTo(ppos) < 4 ? pEyes : null;
        if (s.wait <= 0) {
          // somewhere in the room they can walk to straight, round nothing
          // (a spot behind a table or the quartet, walked at, ran them into
          // its edge and stopped them dead, or ground them along it)
          const R = ROOMS[s.room];
          for (let k = 0; k < 12; k++) {
            s.target = { x: R.x0 + 2 + this.rand() * (R.x1 - R.x0 - 4), z: R.z0 + 2 + this.rand() * (R.z1 - R.z0 - 4) };
            if (Math.hypot(s.target.x - n.pos.x, s.target.z - n.pos.z) > 1.5 && pathClear(n.pos.x, n.pos.z, s.target.x, s.target.z, 0.35)) break;
          }
          s.timeout = 14;
        }
      } else if (s.target) {
        s.timeout -= dt;
        // (wedged among the other guests, getting no nearer for a second
        // and a half, they give it up and stand where they are a while)
        if (this.walkTo(n, s.target, 1.0, dt) || s.timeout < 0 || (n.arr && n.arr.t > 1.5)) {
          s.target = null;
          n.vel = 0; n.vs = null; n.arr = null; n.steer = null;
          s.wait = 4 + this.rand() * 6;
        }
        this.crossfade(n, 'walk', dt, () => this.animateWalk(n, dt));
        n.trackHead(dt, null);
        n.char.gaze = null;
      }
      n.sync();
    }

    // the rite: the circle bows in unison with the chant
    if (visible.has('sanctum')) {
      const bowAt = (tt) => (Math.sin(tt * Math.PI * 2 / 4.2) + 1) / 2;
      const bow = bowAt(t);
      // The kneelers bow from the hips: the knees stay where they are on the
      // floor, the back goes down over them and the head follows it down and
      // up a moment behind, each of them a breath ahead of or behind the
      // others. (Tilted whole from under the floor, as they were, each
      // swung like a plank on a hinge, the robe sliding to and fro along
      // the floor with every bow.)
      for (const n of this.ritual) {
        const c = n.char, b = bowAt(t - (n.phase % 1) * 0.3);
        if (!c.chest) { c.body.rotation.x = 0.2 + b * 0.45; c.head.rotation.x = b * 0.3; continue; }
        const s = n.bowS || (n.bowS = { c: { x: b, v: 0 }, h: { x: b, v: 0 } });
        const bc = spring(s.c, b, 7, dt), bh = spring(s.h, b, 4.5, dt);
        c.body.rotation.x = BOW.lean;
        c.chest.rotation.x = BOW.c0 + bc * BOW.c1;
        c.head.rotation.x = BOW.h0 + bh * BOW.h1;
      }
      const gmr = this.named.gm_rite;
      gmr.char.body.rotation.z = Math.sin(t * 0.6) * 0.02;
      gmr.char.head.rotation.x = -0.15 + bow * 0.1;
    }

    // Élise breathes
    const el = this.named.elise;
    if (visible.has('crypt')) el.char.body.scale.z = 1 + Math.sin(t * 1.4) * 0.015;

    // scripted walkers (GM arrival)
    for (const n of [this.named.gm, ...this.escorts]) {
      if (n.hidden || !n.script) continue;
      if (n.script.path.length) {
        n.path = n.script.path;
        this.followPath(n, 1.1, dt);
        n.script.path = n.path;
        this.animateWalk(n, dt);
      } else {
        n.speed = 0;
        this.animateWalk(n, dt);
        n.facing = dampAngle(n.facing, Math.atan2(ppos.x - n.pos.x, ppos.z - n.pos.z), 3, dt);
        if (n.script.done) n.script.done = (n.script.done(), null);
      }
      n.sync();
    }

    this.updateSentinels(dt, t, game, pHead);

    // and the clothes follow through on all of it
    for (const n of this.all) {
      if (n.hidden || n.lying || n.musician) continue;
      if (!n.global && !visible.has(n.room)) continue;
      clothStep(n.char, dt, n.pos.x, n.pos.z, n.facing, t);
    }
  }

  updateSentinels(dt, t, game, pHead) {
    const player = game.player;
    const ppos = player.pos;
    const sneaking = player.mode === 'sneak';
    const violating = game.isViolating();
    const hurrying = player.mode === 'hurry' && player.moving;
    let anySeeing = false;
    let anyChasing = false;

    for (const n of this.sentinels) {
      const sameArea = (n.room === 'crypt') === (player.room === 'crypt');
      const range = sneaking ? 4.8 : 9.5;
      const fov = sneaking ? 0.75 : 0.95;
      const sees = !game.paused && sameArea && !game.inScene && this.canSee(n, ppos, range, fov);

      if (sees && (violating || hurrying)) {
        anySeeing = true;
        const d = n.pos.distanceTo(ppos);
        const prox = 1.6 - Math.min(1, d / range);
        const rate = violating ? 22 : 5;
        game.addSuspicion(rate * prox * game.perkDetect() * dt, null, true);
        n.awareness = Math.min(1.2, n.awareness + dt * (violating ? 0.9 : 0.25) * prox * game.perkDetect());
        n.lastSeen = { x: ppos.x, z: ppos.z };
        n.lostTimer = 0;
        if (violating && (n.awareness >= 1 || game.state.suspicion >= 65) && n.state !== 'chase' && !n.static) {
          n.state = 'chase';
          game.bark(n, ['"You there. Stop."', '"Halt!"', '"Who let you in here?"'][Math.floor(Math.random() * 3)]);
        }
        if (n.static && violating && n.awareness >= 1 && !game.inScene) {
          n.awareness = 0;
          game.caught('A Sentinel seizes you by the arm.');
        }
      } else {
        n.awareness = Math.max(0, n.awareness - dt * 0.25);
      }

      n.eyeLevel = n.state === 'chase' ? 1 : Math.min(1, n.awareness);

      if (n.static) {
        n.facing = n.home.facing;
        const look = Math.sin(t * 0.4 + n.lookPhase) * 0.6;
        n.headYaw = damp(n.headYaw, sees && (violating || hurrying) ? wrapAngle(Math.atan2(ppos.x - n.pos.x, ppos.z - n.pos.z) - n.facing) : look, 3, dt);
        n.char.head.rotation.y = n.headYaw - (n.chestNet || 0);
        n.sync();
        continue;
      }

      if (n.state === 'chase') {
        anyChasing = true;
        if (game.inScene) { n.state = 'return'; n.path = []; continue; }
        if (sees) {
          n.path = [{ x: ppos.x, z: ppos.z }];
        } else {
          n.lostTimer += dt;
          if (!n.path.length && n.lastSeen) n.path = findPath(n.pos, n.lastSeen);
          if (n.lostTimer > 5) {
            n.state = 'search';
            n.searchTime = 3;
            game.bark(n, '"…Gone."');
          }
        }
        this.followPath(n, 3.4, dt, false); // no slowing as he closes on you
        if (n.pos.distanceTo(ppos) < 0.95 && sees) {
          n.state = 'return';
          n.path = [];
          game.caught('A Sentinel catches you by the collar.');
        }
      } else if (n.state === 'search') {
        n.searchTime -= dt;
        n.speed = 0;
        n.headYaw = Math.sin(t * 2) * 0.9;
        n.char.head.rotation.y = n.headYaw - (n.chestNet || 0);
        if (n.searchTime <= 0) {
          n.state = 'return';
          n.path = [];
        }
      } else if (n.state === 'return') {
        if (!n.path.length) {
          const wp = n.route ? n.route[n.routeIndex] : n.home;
          n.path = findPath(n.pos, wp);
        }
        if (this.followPath(n, 1.5, dt)) n.state = 'patrol';
      } else if (n.route) {
        // patrol
        if (n.wait > 0) {
          n.wait -= dt;
          n.speed = 0;
          const wp = n.route[n.routeIndex];
          if (wp.look !== undefined) n.facing = dampAngle(n.facing, wp.look, 2, dt);
          const sweep = Math.sin(t * 0.9 + n.lookPhase) * 0.8;
          n.headYaw = damp(n.headYaw, sweep, 2, dt);
          n.char.head.rotation.y = n.headYaw - (n.chestNet || 0);
          if (n.wait <= 0) {
            n.routeIndex = (n.routeIndex + 1) % n.route.length;
            n.path = findPath(n.pos, n.route[n.routeIndex]);
          }
        } else {
          if (!n.path.length) n.path = findPath(n.pos, n.route[n.routeIndex]);
          n.headYaw = damp(n.headYaw, 0, 3, dt);
          n.char.head.rotation.y = n.headYaw - (n.chestNet || 0);
          if (this.followPath(n, 1.45, dt)) n.wait = n.route[n.routeIndex].wait || 1;
        }
      }
      this.animateWalk(n, dt);
      n.room = roomAt(n.pos.x, n.pos.z) || n.room;
      n.sync();
    }
    game.sentinelSeeing = anySeeing;
    game.sentinelChasing = anyChasing;
  }

  resetSentinels() {
    for (const n of this.sentinels) {
      n.state = n.route ? 'patrol' : 'idle';
      n.awareness = 0;
      n.path = [];
      n.wait = 0;
      if (n.route) {
        n.routeIndex = 0;
        n.pos.set(n.route[0].x, 0, n.route[0].z);
      } else {
        n.pos.set(n.home.x, 0, n.home.z);
      }
      n.room = roomAt(n.pos.x, n.pos.z) || n.room;
      n.sync();
    }
  }
}
