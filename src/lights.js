// Candlelight: a fixed pool of point lights is assigned each moment to the
// light sources nearest the player, and every flame in the castle is drawn as
// a single flickering point sprite batch per room.
import * as THREE from 'three';

const flameVert = /* glsl */ `
  attribute float size;
  attribute float phase;
  uniform float time;
  uniform float scale;
  varying float vFlick;
  varying float vDist;
  void main() {
    vec3 p = position;
    float f = sin(time * 13.0 + phase) * 0.5 + sin(time * 7.3 + phase * 2.1) * 0.35 + sin(time * 23.0 + phase * 0.7) * 0.15;
    vFlick = 0.88 + 0.12 * f;
    p.x += sin(time * 4.0 + phase) * 0.006 * size * 20.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vDist = -mv.z;
    gl_PointSize = min(size * 6.0 * vFlick * scale / max(-mv.z, 0.1), 0.14 * scale);
    gl_Position = projectionMatrix * mv;
  }
`;

const flameFrag = /* glsl */ `
  uniform vec3 tint;
  varying float vFlick;
  varying float vDist;
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    // teardrop core, narrower toward the top of the sprite
    vec2 c = uv;
    c.y += 0.04;
    c.x *= 3.6 + (1.0 - gl_PointCoord.y) * 3.0;
    c.y *= 2.1;
    float core = smoothstep(0.42, 0.0, length(c));
    float d = length(uv);
    float halo = exp(-d * 5.0) * 0.55 * vFlick;
    vec3 col = mix(tint, vec3(1.0, 0.95, 0.8), core) * (core * 2.4 + halo);
    float fade = clamp(1.0 - (vDist - 30.0) / 40.0, 0.0, 1.0);
    gl_FragColor = vec4(col * fade, 1.0);
  }
`;

// Global brightness knob for every candle, sconce and chandelier.
const LIGHT_GAIN = 2.6;

export class LightManager {
  constructor(scene, count = 8) {
    this.scene = scene;
    this.sources = [];
    this.flamesByRoom = new Map();
    this.flameMaterials = [];
    this.pool = [];
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 12, 2);
      l.castShadow = false;
      scene.add(l);
      this.pool.push({ light: l, src: null, level: 0 });
    }
    this.timer = 0;
    this.spot = null;
  }

  // One shadow-casting spot, handed to the nearest chandelier, hearth or
  // ritual fire. It takes over part of that source's light, cross-fading
  // when it moves on, so figures cast true shadows across the floor.
  enableShadows(size) {
    if (!this.spot) {
      const l = new THREE.SpotLight(0xffaa55, 0, 20, 1.2, 0.7, 2);
      l.castShadow = true;
      l.shadow.bias = -0.0006;
      l.shadow.normalBias = 0.04;
      l.shadow.radius = 3;
      l.shadow.camera.near = 0.3;
      this.scene.add(l, l.target);
      this.spot = { light: l, src: null, want: null, level: 0 };
    }
    const sh = this.spot.light.shadow;
    if (sh.mapSize.x !== size) {
      sh.mapSize.set(size, size);
      if (sh.map) {
        sh.map.dispose();
        sh.map = null;
      }
    }
  }

  // `shadow`: this source may take the shadow-casting spot — true to shine
  // straight down (a chandelier), or a direction to aim along (a hearth).
  addSource(room, pos, { color = 0xffa04a, intensity = 6, range = 10, flicker = 0.08, bias = 0, shadow = null } = {}) {
    const s = {
      shadow,
      room,
      pos: pos.clone(),
      color: new THREE.Color(color),
      intensity: intensity * LIGHT_GAIN,
      range: range * 1.35,
      flicker,
      bias,
      phase: Math.random() * 100,
      on: true,
    };
    this.sources.push(s);
    return s;
  }

  addFlame(room, pos, size = 0.05) {
    if (!this.flamesByRoom.has(room)) this.flamesByRoom.set(room, []);
    this.flamesByRoom.get(room).push({ pos: pos.clone(), size });
  }

  buildFlames(roomGroups, tint = 0xff8a2a) {
    for (const [room, flames] of this.flamesByRoom) {
      const n = flames.length;
      const pos = new Float32Array(n * 3);
      const size = new Float32Array(n);
      const phase = new Float32Array(n);
      flames.forEach((f, i) => {
        pos[i * 3] = f.pos.x; pos[i * 3 + 1] = f.pos.y; pos[i * 3 + 2] = f.pos.z;
        size[i] = f.size;
        phase[i] = Math.random() * 100;
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('size', new THREE.BufferAttribute(size, 1));
      g.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
      const mat = new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, scale: { value: 400 }, tint: { value: new THREE.Color(tint) } },
        vertexShader: flameVert,
        fragmentShader: flameFrag,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.flameMaterials.push(mat);
      const pts = new THREE.Points(g, mat);
      pts.frustumCulled = false;
      pts.renderOrder = 5;
      const parent = roomGroups[room] || this.scene;
      parent.add(pts);
    }
  }

  setViewport(height, fov) {
    const scale = height / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    for (const m of this.flameMaterials) m.uniforms.scale.value = scale;
  }

  // Jump straight to the steady state for a new viewpoint (no fades).
  settle(t, focus, visibleRooms) {
    this.timer = 0;
    this.update(1, t, focus, visibleRooms);
    this.update(1, t, focus, visibleRooms);
  }

  update(dt, t, focus, visibleRooms) {
    for (const m of this.flameMaterials) m.uniforms.time.value = t;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.2;
      const cands = [];
      for (const s of this.sources) {
        if (!s.on || !visibleRooms.has(s.room)) continue;
        const d = s.pos.distanceTo(focus) - s.bias;
        cands.push([d, s]);
      }
      cands.sort((a, b) => a[0] - b[0]);
      if (this.spot) {
        const sc = cands.filter((c) => c[1].shadow);
        this.spot.want = sc.length && sc[0][0] < sc[0][1].range ? sc[0][1] : null;
      }
      const chosen = new Set(cands.slice(0, this.pool.length).map((c) => c[1]));
      // Keep slots whose source is still chosen.
      for (const slot of this.pool) {
        if (slot.src && chosen.has(slot.src)) chosen.delete(slot.src);
        else slot.src = null;
      }
      for (const slot of this.pool) {
        if (slot.src) continue;
        const next = chosen.values().next();
        if (next.done) break;
        chosen.delete(next.value);
        slot.src = next.value;
        slot.level = 0;
        slot.light.position.copy(slot.src.pos);
        slot.light.color.copy(slot.src.color);
        slot.light.distance = slot.src.range;
      }
    }
    const flick = (s) => {
      const p = s.phase;
      return 1 + s.flicker * (Math.sin(t * 11 + p) * 0.6 + Math.sin(t * 23.7 + p * 1.7) * 0.3 + Math.sin(t * 5.1 + p * 0.3) * 0.4);
    };
    const SPLIT = 0.6;
    const sp = this.spot;
    if (sp) {
      if (sp.src !== sp.want) {
        sp.level = Math.max(0, sp.level - dt * 2);
        if (sp.level === 0) {
          sp.src = sp.want;
          const s = sp.src;
          if (s) {
            const l = sp.light;
            l.position.copy(s.pos);
            l.color.copy(s.color);
            l.distance = s.range * 1.2;
            l.shadow.camera.far = s.range * 1.2;
            if (s.shadow === true) {
              l.target.position.set(s.pos.x, 0, s.pos.z);
              l.angle = 1.25;
            } else {
              l.target.position.copy(s.pos).add(s.shadow);
              l.angle = 1.15;
            }
            l.target.updateMatrixWorld();
          }
        }
      } else if (sp.src) sp.level = Math.min(1, sp.level + dt * 1.5);
      sp.light.intensity = sp.src ? sp.src.intensity * flick(sp.src) * SPLIT * sp.level : 0;
    }
    for (const slot of this.pool) {
      const s = slot.src;
      if (!s) {
        slot.light.intensity = 0;
        continue;
      }
      slot.level = Math.min(1, slot.level + dt * 2.5);
      const share = sp && sp.src === s ? 1 - SPLIT * sp.level : 1;
      slot.light.intensity = s.intensity * flick(s) * slot.level * share;
    }
  }
}
