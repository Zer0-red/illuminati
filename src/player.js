// Input handling, the player's body and the third-person camera.
import * as THREE from 'three';
import { createCharacter, setDissolve } from './characters.js';
import { Gait } from './gait.js';
import { moveCircle, raycastOccluders } from './collision.js';
import { clamp, damp, spring, wrapAngle } from './util.js';
import { ROOMS, roomAt } from './world.js';
import { clothStep, clothWalk } from './cloth.js';

const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.pressed = new Set();
    this.mdx = 0;
    this.mdy = 0;
    this.canvas = canvas;
    this.locked = false;
    this.dragging = false;
    this.lockFailed = false;
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
    });
    document.addEventListener('pointerlockerror', () => {
      this.lockFailed = true;
    });
    addEventListener('mousemove', (e) => {
      if (this.locked || this.dragging) {
        this.mdx += e.movementX || 0;
        this.mdy += e.movementY || 0;
      }
    });
    canvas.addEventListener('mousedown', (e) => {
      this.dragging = true;
      if (this.wantLock && !this.locked && !this.lockFailed) this.requestLock();
      e.preventDefault();
    });
    addEventListener('mouseup', () => (this.dragging = false));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.wantLock = false;
  }

  requestLock() {
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => (this.lockFailed = true));
    } catch {
      this.lockFailed = true;
    }
  }

  releaseLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  down(code) { return this.keys.has(code); }
  hit(code) { return this.pressed.has(code); }

  endFrame() {
    this.pressed.clear();
    this.mdx = 0;
    this.mdy = 0;
  }
}

export class Player {
  constructor(scene) {
    this.char = createCharacter({ build: 'coat', robe: 0x1c1a22, mask: 'player', headwear: 'tricorn', arms: true, hair: 0x2a1a12 });
    scene.add(this.char.root);
    this.pos = new THREE.Vector3(0, 0, 4.0);
    this.facing = Math.PI; // facing -z (north)
    this.speed = 0;
    this.mode = 'walk';
    this.phase = 0;
    this.radius = 0.32;
    this.moving = false;
    this.stepCallback = null;
    this.lastStep = 0;
    this.room = 'foyer';
    this.crouch = 0;
    this.t = 0;
    this.gait = new Gait(this.char);
    this.gait.onStep = () => this.stepCallback && this.stepCallback(this);
    this.look = { yaw: 0, pitch: 0 };
  }

  teleport(x, z, facing) {
    this.pos.set(x, 0, z);
    if (facing !== undefined) this.facing = facing;
    this.room = roomAt(x, z) || this.room;
    this.sp = this.fa = null;
  }

  update(dt, input, camYaw, canMove, camPitch = 0.2) {
    let fx = 0, fz = 0;
    if (canMove) {
      if (input.down('KeyW') || input.down('ArrowUp')) fz -= 1;
      if (input.down('KeyS') || input.down('ArrowDown')) fz += 1;
      if (input.down('KeyA')) fx -= 1;
      if (input.down('KeyD')) fx += 1;
    }
    const sneaking = canMove && (input.down('KeyC') || input.down('ControlLeft') || input.down('ControlRight'));
    const hurrying = canMove && !sneaking && (input.down('ShiftLeft') || input.down('ShiftRight'));
    this.mode = sneaking ? 'sneak' : hurrying ? 'hurry' : 'walk';
    // (a brisk walk, at the pace and stride of a real one: any faster and a
    // walk is a run)
    const target = this.mode === 'sneak' ? 1.45 : this.mode === 'hurry' ? 4.6 : 1.6;
    const len = Math.hypot(fx, fz);
    this.moving = len > 0;
    // (the pace and the heading as springs, each with its rate of change;
    // anything that set them outright since is taken as it stands)
    const sp = this.sp || (this.sp = { x: this.speed, v: 0 }), fa = this.fa || (this.fa = { x: this.facing, v: 0 });
    if (sp.x !== this.speed) { sp.x = this.speed; sp.v = 0; }
    if (fa.x !== this.facing) { fa.x = this.facing; fa.v = 0; }
    if (len > 0) {
      fx /= len; fz /= len;
      // rotate input by camera yaw: forward = (sin, cos), right = (-cos, sin)
      const s = Math.sin(camYaw), c = Math.cos(camYaw);
      const wx = s * -fz - c * fx;
      const wz = c * -fz + s * fx;
      // The body turns toward where it is sent as a body does, easing into
      // the turn and out of it, and goes the way it faces (sent straight
      // off the way it was facing, it slid sideways or backwards for a
      // moment while it swung round); sent far round, it checks its pace
      // while it turns, and sets off again as it comes round
      const want = Math.atan2(wx, wz);
      const align = (1 + Math.cos(wrapAngle(want - this.facing))) / 2;
      spring(fa, want, this.mode === 'hurry' ? 9 : 8.5, dt, true);
      // (and the pace eases up from a stand and down again, rather than
      // starting at its full rate of change: a man sets off over a step)
      const goal = target * (0.2 + 0.8 * align ** 1.5);
      spring(sp, goal, goal > sp.x ? (this.mode === 'hurry' ? 5.5 : 6.5) : 7.5, dt);
      this.facing = fa.x;
      this.speed = Math.max(0, sp.x);
      moveCircle(this.pos, Math.sin(this.facing) * this.speed * dt, Math.cos(this.facing) * this.speed * dt, this.radius);
    } else {
      fa.v *= Math.exp(-12 * dt);
      fa.x = this.facing = wrapAngle(this.facing + fa.v * dt);
      // (and coming to a stand, it carries on a little and settles)
      spring(sp, 0, 8, dt);
      this.speed = Math.max(0, sp.x);
      if (this.speed > 1e-3) moveCircle(this.pos, Math.sin(this.facing) * this.speed * dt, Math.cos(this.facing) * this.speed * dt, this.radius);
    }
    this.room = roomAt(this.pos.x, this.pos.z) || this.room;
    // turning to whatever was just used, eyes on it; walking off ends it
    const G = this.gesture;
    if (G && (this.moving || G.t > G.dur)) this.gesture = null;
    else if (G) this.facing = spring(fa, G.yaw, 7, dt, true);
    this.look.yaw = this.gesture ? 0 : wrapAngle(camYaw - this.facing);
    this.look.pitch = this.gesture ? clamp((1.5 - G.h) / Math.max(G.d, 0.6), -0.3, 0.9) : camPitch - 0.2;
    this.animate(dt);
  }

  // Turn to a thing at (x, z) and, if it is within reach, put out a hand
  // to it at about `height`.
  gestureTo(x, z, { reach = true, height = 1.05 } = {}) {
    const dx = x - this.pos.x, dz = z - this.pos.z, d = Math.hypot(dx, dz);
    reach = reach && d < 1.3;
    this.gesture = { t: 0, dur: reach ? 1.6 : 1.1, yaw: Math.atan2(dx, dz), reach, h: height, d };
  }

  animate(dt) {
    const ch = this.char;
    this.t += dt;
    ch.root.position.copy(this.pos);
    ch.root.rotation.y = this.facing;
    this.gait.update(dt, this.t, { speed: this.speed, moving: this.moving, mode: this.mode, facing: this.facing, look: this.look });
    this.crouch = this.gait.crouch;
    // (the coat's skirts hang from the hips, which turn after the heading)
    clothStep(this.char, dt, this.pos.x, this.pos.z, ch.root.rotation.y, this.t);
    // the coat's skirts swing through each stride as the simulation of them
    // did (cloth.js), timed by the left foot: its cycle starts at heel strike
    const gt = this.gait, L = ch.legs.findIndex((l) => l.position.x > 0);
    const q = (gt.p + (L > 0 ? 0.5 * L : 0)) % 1;
    if (clothWalk(ch, q * Math.PI * 2, gt.w * (1 - 0.4 * gt.crouch), gt.run)) {
      ch.sway.legs.value.x *= 0.5;
      ch.sway.legs.value.y *= 0.5;
    }
    const G = this.gesture;
    if (G) {
      G.t += dt;
      if (G.reach) {
        // the right hand goes out, rests a moment, and comes back
        const u = G.t / G.dur;
        const e = smoothstep(0, 0.32, u) * (1 - smoothstep(0.72, 1, u));
        const arm = ch.arms.find((a) => a.position.x < 0);
        if (arm) {
          const up = clamp((G.h - 0.8) / 0.8, 0, 1);
          arm.rotation.x += (-(0.8 + 0.7 * up) - arm.rotation.x) * e;
          arm.rotation.z += (0.14 - arm.rotation.z) * e;
          const el = arm.userData.elbow;
          if (el) el.rotation.x += (-0.32 - el.rotation.x) * e;
        }
      }
    }
    // (the shoulders last, after the arms whatever moved them)
    this.gait.shoulders(dt, this.t);
  }

  headPos(out = new THREE.Vector3()) {
    return out.set(this.pos.x, 1.62 - (this.crouch || 0) * 0.2, this.pos.z);
  }
}

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.yaw = Math.PI; // camera behind player (looking -z)
    this.pitch = 0.22;
    this.dist = 3.3;
    this.curDist = 3.3;
    this.pivot = new THREE.Vector3();
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.focus = null; // dialogue focus point
    this.blend = 0;
    this.shake = 0;
    this.sensitivity = 0.0026;
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
  }

  handleInput(input, dt, enabled) {
    if (!enabled) return;
    this.yaw -= input.mdx * this.sensitivity;
    this.pitch += input.mdy * this.sensitivity * (this.invertY ? -1 : 1);
    if (input.down('KeyQ') || input.down('ArrowLeft')) this.yaw += dt * 2.0;
    if (input.down('ArrowRight')) this.yaw -= dt * 2.0;
    this.pitch = clamp(this.pitch, -0.45, 1.1);
    this.yaw = wrapAngle(this.yaw);
  }

  update(dt, player) {
    const head = player.headPos(this._a);
    this.blend = damp(this.blend, this.focus ? 1 : 0, 3.5, dt);
    // free orbit: yaw/pitch describe the camera's forward vector
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const fwd = this._b.set(Math.sin(this.yaw) * cp, -sp, Math.cos(this.yaw) * cp);
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const pivot = head.clone().addScaledVector(right, 0.42);
    pivot.y += 0.1;
    let desired = pivot.clone().addScaledVector(fwd, -this.dist);
    let look = pivot.clone().addScaledVector(fwd, 4);

    if (this.focus && this.blend > 0.001) {
      // Over-the-shoulder shot framing whoever we're speaking with.
      const toF = this.focus.clone().sub(head);
      toF.y = 0;
      const d = toF.length() || 1;
      toF.divideScalar(d);
      const side = new THREE.Vector3(toF.z, 0, -toF.x);
      // An over-the-shoulder shot on the long dialogue lens (25 degrees,
      // ~44 across): the speaker on one third and our own head at the far
      // edge, half out of frame, a soft dark shape that never crosses their
      // face. So the lens stands ~1.25 m from our head and swings round the
      // shoulder until the two sit ~28 degrees apart as it sees them -- the
      // closer they stand, the further round. (Swung a fixed metre out to
      // the side, the player fell wholly out of frame and the speaker stood
      // alone at one side of an empty room.)
      const shotAt = (R, sd, out) => {
        let lo = 0.15, hi = 1.45;
        for (let i = 0; i < 14; i++) {
          const a = (lo + hi) / 2;
          const sep = a - Math.atan2(R * Math.sin(a), d + R * Math.cos(a));
          if (sep < 0.49) lo = a; else hi = a;
        }
        const a = (lo + hi) / 2;
        out.copy(head).addScaledVector(toF, -R * Math.cos(a)).addScaledVector(side, R * Math.sin(a) * sd);
        out.y = head.y + 0.05;
        return out;
      };
      if (this.shotSide == null) {
        // stand on whichever shoulder has room and a clear view of them (a
        // wall or pillar on one side would push the lens into our own head,
        // or stand between us and them), drawing in to a tighter shot only
        // if neither has
        let best = -1;
        const c = new THREE.Vector3();
        for (const R of [1.25, 1.05]) for (const sd of [1, -1]) {
          shotAt(R, sd, c);
          const f = raycastOccluders(head, c) + 1.5 * raycastOccluders(c, this.focus) + (R > 1.1 ? 0.3 : 0);
          if (f > best + 0.05) { best = f; this.shotSide = sd; this.shotR = R; }
        }
      }
      const shot = shotAt(this.shotR ?? 1.25, this.shotSide, new THREE.Vector3());
      // the speaker on the third of the frame away from our shoulder, which
      // stays a soft shape at the edge: turn the lens ~9 degrees toward it
      // eyes on the upper third, the shoulders filling the band above the
      // dialogue panel rather than hiding behind it
      const shotLook = this.focus.clone();
      shotLook.y -= 0.19;
      const v = shotLook.clone().sub(shot);
      v.y = 0;
      const perp = new THREE.Vector3(v.z, 0, -v.x).normalize();
      if (perp.dot(side) * this.shotSide > 0) perp.negate(); // toward the player
      shotLook.addScaledVector(perp, v.length() * 0.12);
      if (this.lookDown) {
        // someone lying down: stand over them from our side of the bier,
        // square to the body, looking down at forty-five degrees, the face
        // kept above the dialogue panel
        const ax = this.lookDown;
        const across = new THREE.Vector3(-ax.z, 0, ax.x);
        if (across.dot(toF) > 0) across.negate(); // toward us
        // a medium shot: the face, the folded hands and the sheet's edge
        shot.copy(this.focus).addScaledVector(across, 1.1).addScaledVector(ax, 0.08);
        shot.y = this.focus.y + 1.05;
        shotLook.copy(this.focus).addScaledVector(ax, -0.24).addScaledVector(across, 0.06);
        shotLook.y -= 0.16;
      }
      desired.lerp(shot, this.blend);
      look.lerp(shotLook, this.blend);
    }
    if (!this.focus) this.shotSide = null;

    // occlusion: pull the camera in front of walls
    const from = head.clone();
    from.y += 0.08;
    // (the ray runs a hand's breadth past the lens, which keeps that much
    // clear of a wall behind it; in conversation a lens with open room
    // round it stands where it was put -- kept a flat 0.25 m short, as the
    // follow camera is, the dialogue shot sat crowded against our own head)
    const full = from.distanceTo(desired);
    const reach = this._c || (this._c = new THREE.Vector3());
    reach.copy(desired).sub(from).multiplyScalar((full + 0.25) / (full || 1)).add(from);
    const t = raycastOccluders(from, reach);
    const allowed = t >= 1 ? full - 0.25 * (1 - this.blend) : Math.max(0.35, (full + 0.25) * t - 0.25);
    const want = Math.min(full, allowed);
    this.curDist = want < this.curDist ? want : damp(this.curDist, want, 4, dt);
    const dir = desired.clone().sub(from).normalize();
    this.pos.copy(from).addScaledVector(dir, this.curDist);
    // pushed in by a wall, the camera cranes up to look over the hat
    if (!this.focus) this.pos.y += clamp(1 - this.curDist / this.dist, 0, 1) * 0.45 * (1 - this.blend);
    // a camera crowded against the player's head sees past them: the
    // figure dissolves out through the dither as the lens closes in, and
    // back as it draws away, but is never left standing half-drawn
    const lo = this.focus ? 0.9 : 0.72;
    this.crowded = this.curDist < lo + (this.crowded ? 0.24 : 0.12);
    this.fade = clamp((this.fade ?? 1) + (this.crowded ? -dt * 5 : dt * 3.5), 0, 1);
    player.char.root.visible = this.fade > 0.02;
    setDissolve(player.char, this.fade);
    // keep beneath the ceiling
    const room = ROOMS[player.room];
    if (room) this.pos.y = clamp(this.pos.y, 0.3, room.h - 0.3);
    this.look.copy(look);
    this.camera.position.copy(this.pos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.08;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.08;
    }
    // conversations tighten to a longer lens: the speaker fills more of
    // the frame and the background compresses into the depth-of-field blur
    const fov = 60 - 35 * this.blend;
    if (Math.abs(this.camera.fov - fov) > 0.02) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
      this.fovChanged = true;
    }
    this.camera.lookAt(this.look);
  }
}
