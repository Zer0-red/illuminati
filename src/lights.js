// Candlelight: a fixed pool of point lights is assigned each moment to the
// light sources nearest the player, and every flame in the castle is drawn as
// a single flickering point sprite batch per room.
import * as THREE from 'three';
import { lightDecay, pointRoom, POINT_ROOM_MAX } from './arealight.js';

// Soft shadows without the per-pixel noise. three's PCF turns a five-tap
// disc by an interleaved-gradient noise for a temporal AA to average away;
// with none here, every penumbra (and a far pillar's whole shadow, its
// penumbra widened by the distance) read as a dot screen. A fixed
// twelve-tap disc, each tap a hardware 2x2 comparison, is smooth alone.
{
  const C = THREE.ShaderChunk;
  const s0 = C.shadowmap_pars_fragment;
  let s = s0.replace(/float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;\s*shadow = \(([\s\S]*?)\) \* 0\.2;/,
    `shadow = 0.0;
				for ( int i = 0; i < 12; i ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 12, 0.0 ) * radius, shadowCoord.z ) );
				shadow /= 12.0;`);
  if (s === s0) console.warn('shadow filter: PCF chunk not patched');
  s = s.replace(/float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;/g, 'float phi = 0.0;')
    .replace(/for \( int i = 0; i < 5; i \+\+ \) \{(\s*)vec2 offset = vogelDiskSample\( i, 5, phi \);/, 'for ( int i = 0; i < 12; i ++ ) {$1vec2 offset = vogelDiskSample( i, 12, phi );')
    .replace(/shadow \*= 0\.2;/, 'shadow /= 12.0;');
  C.shadowmap_pars_fragment = s;
}

const flameVert = /* glsl */ `
  attribute float size;
  attribute float phase;
  uniform float time;
  uniform float scale;
  varying float vFlick;
  varying float vDist;
  varying float vPhase;
  void main() {
    vec3 p = position;
    float f = sin(time * 13.0 + phase) * 0.5 + sin(time * 7.3 + phase * 2.1) * 0.35 + sin(time * 23.0 + phase * 0.7) * 0.15;
    vFlick = 0.88 + 0.12 * f;
    vPhase = phase;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vDist = -mv.z;
    gl_PointSize = min(size * 6.0 * vFlick * scale / max(-mv.z, 0.1), 0.14 * scale);
    gl_Position = projectionMatrix * mv;
  }
`;

// A candle flame drawn in its sprite: a tapering envelope that leans and
// licks in the draught, a white-hot core, a blue root by the wick, and a
// soft glow around it all.
const flameFrag = /* glsl */ `
  uniform vec3 tint;
  uniform float time;
  varying float vFlick;
  varying float vDist;
  varying float vPhase;
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float y = -uv.y;
    float lean = sin(time * 4.7 + vPhase) * 0.05 + sin(time * 10.3 + vPhase * 1.7) * 0.025;
    vec2 c = vec2(uv.x - lean * (y + 0.6), y + 0.05);
    float taper = 1.0 + max(c.y, 0.0) * (2.4 + 0.6 * sin(time * 9.0 + vPhase));
    float e = length(vec2(c.x * 4.4 * taper, c.y * (c.y < 0.0 ? 3.2 : 1.85) / vFlick));
    float env = smoothstep(1.0, 0.3, e);
    float core = smoothstep(0.55, 0.05, e * 1.15);
    float root = smoothstep(0.45, 0.0, length(vec2(c.x * 6.0, (c.y + 0.28) * 7.0))) * (1.0 - core);
    float halo = exp(-length(uv) * 5.0) * 0.5 * vFlick;
    vec3 col = tint * env * 1.3 + vec3(1.0, 0.92, 0.72) * core * 2.6 + vec3(0.12, 0.2, 0.8) * root * 0.7 + tint * halo;
    float fade = clamp(1.0 - (vDist - 30.0) / 40.0, 0.0, 1.0);
    gl_FragColor = vec4(col * fade, 1.0);
  }
`;

// Global brightness knob for every candle, sconce and chandelier.
const LIGHT_GAIN = 2.6;

// How many sources and moonlit windows the participating-media shaders see.
export const VOL_LIGHTS = 16;
export const VOL_SHAFTS = 4;
// How many of the sources without a light of their own still throw their
// pool on the walls and floor (src/postfx.js).
export const RELIGHT = 24;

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
    this.active = count;
    this.timer = 0;
    this.spot = null;
    this.rooms = {};
    this.shafts = [];
    // Uniforms shared by the volumetric pass and the dust: the sources nearest
    // the camera (position, colour x intensity, the room box that bounds
    // their light) and the window shafts (world -> unit-box matrices).
    const arr = (n, f) => Array.from({ length: n }, f);
    this.volume = {
      vCount: { value: 0 },
      vPos: { value: arr(VOL_LIGHTS, () => new THREE.Vector4()) },
      vCol: { value: arr(VOL_LIGHTS, () => new THREE.Vector3()) },
      vBox: { value: arr(VOL_LIGHTS, () => new THREE.Vector4()) },
      // the least radius of each source's glow in the air (0: by its strength)
      vRad: { value: new Float32Array(VOL_LIGHTS) },
      sCount: { value: 0 },
      sInv: { value: arr(VOL_SHAFTS, () => new THREE.Matrix4()) },
      sCol: { value: arr(VOL_SHAFTS, () => new THREE.Vector4()) },
      // the far sources' light on the surfaces about them: position and
      // range, colour x intensity x the share of it no light carries, the
      // room box, and the decay and the room's ceiling
      rCount: { value: 0 },
      rPos: { value: arr(RELIGHT, () => new THREE.Vector4()) },
      rCol: { value: arr(RELIGHT, () => new THREE.Vector3()) },
      rBox: { value: arr(RELIGHT, () => new THREE.Vector4()) },
      rPar: { value: arr(RELIGHT, () => new THREE.Vector2()) },
    };
    this.volSrc = [];
    this.volShafts = [];
    this.relSrc = [];
  }

  // How many of the pool really light the scene. Each costs every pixel of
  // every surface; the sources that lose theirs are laid on by the volume
  // pass instead, as the far ones always are. (Hidden, not merely dark: the
  // shaders are then compiled for fewer lights.)
  setActive(n) {
    this.active = Math.min(n, this.pool.length);
    this.pool.forEach((slot, i) => {
      slot.light.visible = i < this.active;
      if (i >= this.active) slot.src = null;
    });
    this.timer = 0;
  }

  // The room's shadow map is drawn again only every so many frames: the
  // light stands still, and the guests turn slowly under it.
  tickShadow(every) {
    const sh = this.spot.light.shadow;
    sh.autoUpdate = false;
    this.shadowAge = (this.shadowAge || 0) + 1;
    if (this.shadowAge >= every && this.spot.light.intensity > 0) sh.needsUpdate = true;
    if (sh.needsUpdate) this.shadowAge = 0;
  }

  // A shaft of moonlight: the window rectangle (corner, edge across, edge up)
  // swept along the light's direction until it reaches the floor.
  addShaft(room, corner, across, up, dir, { color = 0x8fa6e0, strength = 1, panes = [2, 4] } = {}) {
    const len = (corner.y + up.y) / Math.max(0.2, -dir.y) + 0.5;
    const along = dir.clone().normalize().multiplyScalar(len);
    const m = new THREE.Matrix4().makeBasis(across, up, along).setPosition(corner);
    this.shafts.push({ room, inv: m.clone().invert(), color: new THREE.Color(color), strength, panes, center: corner.clone().addScaledVector(across, 0.5).addScaledVector(up, 0.5) });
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
      sh.needsUpdate = true;
    }
  }

  // `shadow`: this source may take the shadow-casting spot — true to shine
  // straight down (a chandelier), or a direction to aim along (a hearth).
  //
  // `glowR`: a source spread wide, as a chandelier's crown of candles is,
  // glows in the air over that radius rather than in one hot point at its
  // middle, where there is only the brass stem.
  //
  // `size`: the radius of the flame or cluster of flames, which softens the
  // highlight it lights on polish close by (src/arealight.js).
  addSource(room, pos, { color = 0xffa04a, intensity = 6, range = 10, flicker = 0.08, bias = 0, shadow = null, haloAt = null, halo = 1, glowR = 0, size = glowR || 0.1 } = {}) {
    const s = {
      shadow,
      room,
      pos: pos.clone(),
      // where its glow hangs in the air (a hearth's light is placed out in
      // the room, but the fire is in the grate)
      haloPos: (haloAt || pos).clone(),
      halo,
      glowR,
      decay: lightDecay(size),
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
      this.volSrc = cands.slice(0, VOL_LIGHTS).map((c) => c[1]);
      this.relSrc = cands.slice(0, this.pool.length + RELIGHT).map((c) => c[1]);
      this.volShafts = this.shafts.filter((sh) => visibleRooms.has(sh.room))
        .sort((a, b) => a.center.distanceTo(focus) - b.center.distanceTo(focus)).slice(0, VOL_SHAFTS);
      const chosen = new Set(cands.slice(0, this.active).map((c) => c[1]));
      // Keep slots whose source is still chosen.
      for (const slot of this.pool) {
        if (slot.src && chosen.has(slot.src)) chosen.delete(slot.src);
        else slot.src = null;
      }
      for (let i = 0; i < this.active; i++) {
        const slot = this.pool[i];
        if (slot.src) continue;
        const next = chosen.values().next();
        if (next.done) break;
        chosen.delete(next.value);
        slot.src = next.value;
        slot.level = 0;
        slot.light.position.copy(slot.src.pos);
        slot.light.color.copy(slot.src.color);
        slot.light.distance = slot.src.range;
        slot.light.decay = slot.src.decay;
      }
      // each lamp lights its own room (arealight.js)
      this.pool.forEach((slot, i) => {
        if (i >= POINT_ROOM_MAX) return;
        const R = slot.src && this.rooms[slot.src.room];
        if (R) pointRoom.set([R.x0, R.z0, R.x1, R.z1], i * 4);
        else pointRoom.set([-1e4, -1e4, 1e4, 1e4], i * 4);
      });
    }
    const flick = (s) => {
      const p = s.phase;
      return 1 + s.flicker * (Math.sin(t * 11 + p) * 0.6 + Math.sin(t * 23.7 + p * 1.7) * 0.3 + Math.sin(t * 5.1 + p * 0.3) * 0.4);
    };
    const SPLIT = this.split ?? 0.6;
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
            l.decay = s.decay;
            l.shadow.camera.far = s.range * 1.2;
            if (s.shadow === true) {
              l.target.position.set(s.pos.x, 0, s.pos.z);
              l.angle = 1.25;
            } else {
              l.target.position.copy(s.pos).add(s.shadow);
              l.angle = 1.15;
            }
            l.target.updateMatrixWorld();
            // only what stands in the light's own room casts into its map
            l.shadow.camera.layers.set(this.shadowLayers?.[s.room] ?? 0);
            l.shadow.needsUpdate = true;
          }
        }
      } else if (sp.src) sp.level = Math.min(1, sp.level + dt * 1.5);
      sp.light.intensity = sp.src ? sp.src.intensity * flick(sp.src) * SPLIT * sp.level : 0;
    }
    const v = this.volume;
    v.vCount.value = this.volSrc.length;
    this.volSrc.forEach((s, i) => {
      const R = this.rooms[s.room];
      const k = s.intensity * flick(s) * s.halo;
      v.vPos.value[i].set(s.haloPos.x, s.haloPos.y, s.haloPos.z, R ? R.h : 50);
      v.vCol.value[i].set(s.color.r * k, s.color.g * k, s.color.b * k);
      v.vRad.value[i] = s.glowR;
      if (R) v.vBox.value[i].set(R.x0, R.z0, R.x1, R.z1);
      else v.vBox.value[i].set(-1e4, -1e4, 1e4, 1e4);
    });
    v.sCount.value = this.volShafts.length;
    this.volShafts.forEach((sh, i) => {
      v.sInv.value[i].copy(sh.inv);
      v.sCol.value[i].set(sh.color.r * sh.strength, sh.color.g * sh.strength, sh.color.b * sh.strength, sh.panes[0] + sh.panes[1] * 16);
    });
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
    // Every source a light does not (or not yet, or no longer wholly)
    // carry is still lit on the surfaces round it, in the volume pass: the
    // sconces and candelabra down a long room each throw their warm pool on
    // the damask and the floor, as they would in a baked lightmap, where
    // otherwise only the eight nearest did and the rest were bare flames.
    const real = (this._real ||= new Map());
    real.clear();
    for (const slot of this.pool) {
      if (slot.src) real.set(slot.src, (real.get(slot.src) || 0) + slot.level * (sp && sp.src === slot.src ? 1 - SPLIT * sp.level : 1));
    }
    if (sp && sp.src) real.set(sp.src, (real.get(sp.src) || 0) + SPLIT * sp.level);
    let n = 0;
    for (const s of this.relSrc) {
      const w = 1 - Math.min(1, real.get(s) || 0);
      if (w < 0.01 || n >= RELIGHT) continue;
      const R = this.rooms[s.room];
      const k = s.intensity * flick(s) * w;
      v.rPos.value[n].set(s.pos.x, s.pos.y, s.pos.z, s.range);
      v.rCol.value[n].set(s.color.r * k, s.color.g * k, s.color.b * k);
      if (R) v.rBox.value[n].set(R.x0, R.z0, R.x1, R.z1);
      else v.rBox.value[n].set(-1e4, -1e4, 1e4, 1e4);
      v.rPar.value[n].set(s.decay, R ? R.h : 50);
      n++;
    }
    v.rCount.value = n;
  }
}
