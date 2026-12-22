// Multisampled scene render, ground-truth ambient occlusion, a shallow depth
// of field for conversations, bloom for candle flames, then a film-like grade:
// vignette, grain, slight chromatic fringe, and a red pulse with suspicion.
// 'high' quality runs everything; 'balanced' drops the AO, DoF and MSAA, and
// 'low' marches the air more coarsely still.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { TonePass } from './tone.js';
import { VOL_LIGHTS, VOL_SHAFTS, RELIGHT } from './lights.js';

// Participating media, from the scene's depth: the glow of air around every
// candle and chandelier (the closed-form integral of an inverse-square light
// along each view ray, clipped to the light's room so it never bleeds
// through walls), moonlight shafts through the windows, ray-marched through
// the leading of the panes, and a slow, low ground mist in the vaults.
const VolumeShader = /* glsl */ `
  #define NL ${VOL_LIGHTS}
  #define NS ${VOL_SHAFTS}
  #define NR ${RELIGHT}
  uniform sampler2D tDiffuse;
  uniform sampler2D tDepth;
  uniform mat4 projInv;
  uniform mat4 camWorld;
  uniform vec3 camPos;
  uniform float time;
  uniform int vCount;
  uniform vec4 vPos[NL];
  uniform vec3 vCol[NL];
  uniform vec4 vBox[NL];
  uniform float vRad[NL];
  uniform int sCount;
  uniform mat4 sInv[NS];
  uniform vec4 sCol[NS];
  uniform int rCount;
  uniform vec4 rPos[NR];
  uniform vec3 rCol[NR];
  uniform vec4 rBox[NR];
  uniform vec2 rPar[NR];
  uniform float relightGain;
  uniform vec4 media;   // halo density, mist density, mist height, mist ambient
  uniform vec3 mistTint;
  uniform float shaftGain;
  uniform float glowGain;
  varying vec2 vUv;

  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { return noise(p) * 0.62 + noise(p * 2.13 + 7.1) * 0.38; }

  vec2 slab(vec3 ro, vec3 inv, vec3 lo, vec3 hi) {
    vec3 a = (lo - ro) * inv, b = (hi - ro) * inv;
    vec3 mn = min(a, b), mx = max(a, b);
    return vec2(max(max(mn.x, mn.y), mn.z), min(min(mx.x, mx.y), mx.z));
  }
  vec3 safeInv(vec3 d) { return 1.0 / (sign(d) * max(abs(d), vec3(1e-5)) + vec3(equal(d, vec3(0.0))) * 1e-5); }

  // the window's leading, as the light carries it
  // The beam through a window, in its own frame: x across the opening, y up
  // it, z along the beam. The moon is a disc, not a point, so the edges blur
  // and the glazing bars' shadows fade the further the beam has run; and it
  // only gathers out of the air a little way in from the glass, which
  // leaves the view through the window clear.
  float panes(vec3 u) {
    float soft = 0.05 + 0.32 * u.z;
    float bw = 0.012 + 0.05 * u.z;
    float bars = max(smoothstep(bw * 2.5, bw, abs(u.x - 0.5)), smoothstep(bw * 2.2, bw * 0.8, abs(u.y - 0.67)));
    float edge = smoothstep(0.0, soft, u.x) * smoothstep(1.0, 1.0 - soft, u.x) * smoothstep(0.0, soft, u.y) * smoothstep(1.0, 1.0 - soft, u.y);
    return edge * (1.0 - 0.85 * bars * (1.0 - u.z)) * smoothstep(0.0, 0.2, u.z);
  }

  vec3 viewAt(vec2 uv) {
    vec4 q = projInv * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.0);
    return q.xyz / q.w;
  }

  void main() {
    vec3 col = texture2D(tDiffuse, vUv).rgb;
    // a candle's glint off a lacquered mask or an eye, caught exactly, can
    // overflow the half-float buffer; the bloom would then smear that one
    // pixel into a haze across half the frame
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    col = min(col, vec3(48.0));
    // A lone pixel far brighter than all four of its neighbours is a
    // firefly (a specular spike off a tangent that has lost its way at a
    // sleeve head, say), not a light: no highlight, a flame's or an eye's,
    // is a single pixel with dark all round it. Held to a few times the
    // brightest of them before the bloom can smear it into a glowing ball
    {
      vec2 tx = 1.0 / vec2(textureSize(tDiffuse, 0));
      float m = 0.0;
      for (int k = 0; k < 4; k++) {
        vec2 o = k == 0 ? vec2(tx.x, 0.0) : k == 1 ? vec2(-tx.x, 0.0) : k == 2 ? vec2(0.0, tx.y) : vec2(0.0, -tx.y);
        vec3 nb = texture2D(tDiffuse, vUv + o).rgb;
        if (!(any(isnan(nb)) || any(isinf(nb)))) m = max(m, dot(min(nb, vec3(48.0)), vec3(0.2126, 0.7152, 0.0722)));
      }
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722)), cap = 6.0 * m + 2.0;
      // (nor two or three together, caught on a hair or the edge of a mask,
      // with nothing of the kind a few pixels off)
      float ring = 0.0;
      for (int k = 0; k < 4; k++) {
        vec2 o = k == 0 ? vec2(2.0, 1.0) : k == 1 ? vec2(-1.0, 2.0) : k == 2 ? vec2(-2.0, -1.0) : vec2(1.0, -2.0);
        vec3 nb = texture2D(tDiffuse, vUv + o * tx * 1.6).rgb;
        if (!(any(isnan(nb)) || any(isinf(nb)))) ring = max(ring, dot(min(nb, vec3(48.0)), vec3(0.2126, 0.7152, 0.0722)));
      }
      cap = min(cap, 6.0 * ring + 4.0);
      if (l > cap) col *= cap / l;
    }
    float depth = texture2D(tDepth, vUv).x;
    vec4 v = projInv * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    v /= v.w;
    vec3 wp = (camWorld * vec4(v.xyz, 1.0)).xyz;
    vec3 rd = wp - camPos;
    float L = length(rd);
    rd /= L;
    L = min(L, 60.0);
    vec3 inv = safeInv(rd);

    // The far sources, those with no light of their own: each lights the
    // surfaces about it as a lightmap would, from the surface's position and
    // its normal (rebuilt from the depth, from whichever neighbour lies on
    // the same surface), within the source's own room. Without its albedo
    // the light is laid on as a gain to what the surface already shows, so
    // it keeps the damask's figure and the marble's veins. Not on a flame or
    // its glow (the brightest pixels), nor within a hand's breadth of the
    // source, where its own candles and brass are.
    if (rCount > 0 && depth < 1.0) {
      vec2 px = 1.0 / vec2(textureSize(tDepth, 0));
      vec3 p0 = v.xyz;
      vec3 pr = viewAt(vUv + vec2(px.x, 0.0)), pl = viewAt(vUv - vec2(px.x, 0.0));
      vec3 pu = viewAt(vUv + vec2(0.0, px.y)), pd = viewAt(vUv - vec2(0.0, px.y));
      vec3 dx = abs(pr.z - p0.z) < abs(p0.z - pl.z) ? pr - p0 : p0 - pl;
      vec3 dy = abs(pu.z - p0.z) < abs(p0.z - pd.z) ? pu - p0 : p0 - pd;
      vec3 nv = normalize(cross(dx, dy));
      if (dot(nv, p0) > 0.0) nv = -nv;
      vec3 nw = normalize((camWorld * vec4(nv, 0.0)).xyz);
      vec3 E = vec3(0.0);
      for (int i = 0; i < NR; i++) {
        if (i >= rCount) break;
        vec4 bx = rBox[i];
        if (wp.x < bx.x - 0.2 || wp.x > bx.z + 0.2 || wp.z < bx.y - 0.2 || wp.z > bx.w + 0.2 || wp.y > rPar[i].y + 0.3) continue;
        vec3 dl = rPos[i].xyz - wp;
        float d = length(dl);
        if (d > rPos[i].w) continue;
        float ndl = max(dot(nw, dl / d), 0.0);
        float cut = clamp(1.0 - pow(d / rPos[i].w, 4.0), 0.0, 1.0);
        E += rCol[i] * ndl * cut * cut / max(pow(d, rPar[i].x), 0.01) * smoothstep(0.12, 0.4, d);
      }
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col *= 1.0 + min(E * relightGain, vec3(3.0)) * (1.0 - smoothstep(1.5, 4.0, lum));
    }

    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + time * 0.618);
    vec3 scat = vec3(0.0);

    // halos: the analytic in-scattering of each source over the stretch of
    // the ray that lies inside its room
    for (int i = 0; i < NL; i++) {
      if (i >= vCount) break;
      vec4 bx = vBox[i];
      vec2 tt = slab(camPos, inv, vec3(bx.x, -0.5, bx.y), vec3(bx.z, vPos[i].w, bx.w));
      float a = max(tt.x, 0.0), b = min(tt.y, L);
      if (b <= a) continue;
      vec3 oc = vPos[i].xyz - camPos;
      float t0 = dot(oc, rd);
      float h2 = max(dot(oc, oc) - t0 * t0, 0.0);
      // a faint haze (1/d^2) and a tighter glow, 1/(d^2 + r^2)^2, whose
      // radius grows with the source
      float h = sqrt(h2 + 0.03);
      float haze = (atan((b - t0) / h) - atan((a - t0) / h)) / h;
      float I = dot(vCol[i], vec3(0.3, 0.5, 0.2));
      float r = max(0.14 + 0.035 * sqrt(I), vRad[i]);
      // seen from close by, a flame's glow would fill the view: let it go
      float near = length(oc);
      float nearHaze = smoothstep(0.25, 1.4, near), nearGlow = smoothstep(0.6, 3.0, near);
      float c = h2 + r * r, hc = sqrt(c);
      float sa = a - t0, sb = b - t0;
      float glow = (sb / (2.0 * c * (c + sb * sb)) + atan(sb / hc) / (2.0 * c * hc)) - (sa / (2.0 * c * (c + sa * sa)) + atan(sa / hc) / (2.0 * c * hc));
      vec3 pc = camPos + rd * clamp(t0, a, b);
      float n = noise(pc * 0.9 + vec3(0.0, -time * 0.18, time * 0.06));
      scat += vCol[i] * (haze * media.x * (0.6 + 0.8 * n) * nearHaze + glow * glowGain * (0.8 + 0.4 * n) * nearGlow);
    }

    // moonlight shafts
    for (int j = 0; j < NS; j++) {
      if (j >= sCount) break;
      vec3 o = (sInv[j] * vec4(camPos, 1.0)).xyz;
      vec3 d = (sInv[j] * vec4(rd, 0.0)).xyz;
      vec2 tt = slab(o, safeInv(d), vec3(0.0), vec3(1.0));
      float a = max(tt.x, 0.0), b = min(tt.y, L);
      if (b <= a) continue;
      float dt = (b - a) / float(SHAFT_STEPS);
      float acc = 0.0;
      for (int k = 0; k < SHAFT_STEPS; k++) {
        float t = a + (float(k) + jit) * dt;
        vec3 u = o + d * t;
        vec3 w = camPos + rd * t;
        float dust = 0.35 + 1.3 * fbm(w * vec3(1.6, 0.9, 1.6) + vec3(time * 0.05, time * 0.02, -time * 0.04));
        acc += panes(u) * (1.0 - 0.45 * u.z) * dust;
      }
      scat += sCol[j].rgb * acc * dt * shaftGain;
    }

    // ground mist: marched through the layer below its ceiling
    if (media.y > 0.0) {
      float H = media.z;
      float ta = 0.0, tb = L;
      if (camPos.y > H) {
        if (rd.y < -1e-4) ta = (H - camPos.y) / rd.y; else tb = -1.0;
      } else if (rd.y > 1e-4) tb = min(L, (H - camPos.y) / rd.y);
      if (tb > ta) {
        float dt = (tb - ta) / float(MIST_STEPS);
        float T = 1.0;
        vec3 ins = vec3(0.0);
        for (int k = 0; k < MIST_STEPS; k++) {
          float t = ta + (float(k) + jit) * dt;
          vec3 p = camPos + rd * t;
          float hgt = clamp(1.0 - p.y / H, 0.0, 1.0);
          float n = fbm(p * vec3(0.55, 1.6, 0.55) + vec3(time * 0.07, -time * 0.02, time * 0.04));
          float dens = media.y * hgt * hgt * smoothstep(0.38, 0.85, n + hgt * 0.15);
          vec3 Li = mistTint * media.w;
          for (int i = 0; i < NL; i++) {
            if (i >= vCount) break;
            vec4 bx = vBox[i];
            if (p.x < bx.x || p.x > bx.z || p.z < bx.y || p.z > bx.w) continue;
            vec3 dl = vPos[i].xyz - p;
            Li += vCol[i] / (dot(dl, dl) + 1.0) * 0.08;
          }
          float ext = dens * dt;
          ins += T * Li * ext;
          T *= exp(-ext);
        }
        col = col * T + ins;
      }
    }

    gl_FragColor = vec4(col + scat, 1.0);
  }
`;

class VolumePass extends Pass {
  constructor(camera, volume) {
    super();
    this.camera = camera;
    this.material = new THREE.ShaderMaterial({
      defines: { SHAFT_STEPS: 10, MIST_STEPS: 10 },
      uniforms: {
        ...volume,
        tDiffuse: { value: null },
        tDepth: { value: null },
        projInv: { value: new THREE.Matrix4() },
        camWorld: { value: new THREE.Matrix4() },
        camPos: { value: new THREE.Vector3() },
        time: { value: 0 },
        media: { value: new THREE.Vector4(0.0003, 0, 1, 0) },
        mistTint: { value: new THREE.Color(0x8090a8) },
        shaftGain: { value: 0.03 },
        glowGain: { value: 0.0006 },
        relightGain: { value: 0.35 },
      },
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: VolumeShader,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setSteps(n) {
    this.material.defines.SHAFT_STEPS = n;
    this.material.defines.MIST_STEPS = n;
    this.material.needsUpdate = true;
  }

  render(renderer, writeBuffer, readBuffer) {
    const u = this.material.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = readBuffer.depthTexture;
    // the scene's depth, for the passes after this one
    this.sceneDepth = readBuffer.depthTexture;
    u.projInv.value.copy(this.camera.projectionMatrixInverse);
    u.camWorld.value.copy(this.camera.matrixWorld);
    u.camPos.value.setFromMatrixPosition(this.camera.matrixWorld);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}

// Depth of field for close-ups. A gather over a golden-angle disc in which
// each sample counts only if its own circle of confusion reaches this pixel,
// so a blurred background never drags in the sharp figure in front of it
// (no bright rim round the speaker), and a sample behind this pixel may blur
// no more than this pixel does, so the background cannot smear over a sharp
// edge either. Out-of-focus foreground still spreads over what is behind it.
class DofPass extends Pass {
  constructor(camera) {
    super();
    this.camera = camera;
    this.depth = null;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        near: { value: 0.1 },
        far: { value: 100 },
        focus: { value: 2.5 },
        strength: { value: 1.4 },
        maxCoc: { value: 9 },
        texel: { value: new THREE.Vector2() },
        fill: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse, tDepth;
        uniform float near, far, focus, strength, maxCoc;
        uniform vec2 texel;
        uniform float fill;
        varying vec2 vUv;
        #define TAPS 56
        float dist(vec2 uv) {
          float d = texture2D(tDepth, uv).x;
          return near * far / (far - d * (far - near));
        }
        // circle of confusion in pixels, from the thin-lens falloff
        float coc(float z) { return min(maxCoc, maxCoc * strength * abs(z - focus) / max(z, 1e-3)); }
        void main() {
          // the nearest depth round the pixel: a pixel on the edge of a sharp
          // figure keeps its antialiased mix instead of being blurred away
          float z0 = dist(vUv);
          z0 = min(z0, min(dist(vUv + vec2(texel.x, 0.0)), dist(vUv - vec2(texel.x, 0.0))));
          z0 = min(z0, min(dist(vUv + vec2(0.0, texel.y)), dist(vUv - vec2(0.0, texel.y))));
          float c0 = coc(z0);
          vec3 acc = texture2D(tDiffuse, vUv).rgb;
          float wsum = 1.0;
          for (int i = 0; i < TAPS; i++) {
            // (the second time over, a few taps in the space between the
            // first pass's, to close the pattern they leave)
            float n = fill < 1.0 ? 18.0 : float(TAPS);
            if (float(i) >= n) break;
            float f = (float(i) + 0.5) / n;
            float r = sqrt(f) * maxCoc * fill;
            float a = float(i) * 2.39996323;
            vec2 uv = vUv + vec2(cos(a), sin(a)) * r * texel;
            float zs = dist(uv);
            float cs = coc(zs);
            if (zs > z0) cs = min(cs, c0);
            float w = smoothstep(r - 1.0, r + 0.5, cs * fill);
            // each tap the mean of a short arc of the disc, or a glint
            // between the taps breaks its blur up into a ring of dots
            vec2 arc = vec2(-sin(a), cos(a)) * maxCoc * 0.085 * fill * texel, out1 = vec2(cos(a), sin(a)) * maxCoc * 0.05 * fill * texel;
            vec3 tap = (texture2D(tDiffuse, uv + arc + out1).rgb + texture2D(tDiffuse, uv - arc + out1).rgb + texture2D(tDiffuse, uv - out1).rgb) / 3.0;
            // and the very brightest held in, by a little
            w *= 1.0 / (1.0 + 0.12 * max(tap.r, max(tap.g, tap.b)));
            acc += tap * w;
            wsum += w;
          }
          gl_FragColor = vec4(acc / wsum, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setSize(w, h) {
    this.material.uniforms.texel.value.set(1 / w, 1 / h);
    // the blur scales with the image, ~9 px at 720 lines
    this.material.uniforms.maxCoc.value = Math.max(4, Math.round(h / 80));
  }

  render(renderer, writeBuffer, readBuffer) {
    const u = this.material.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = this.depth;
    u.near.value = this.camera.near;
    u.far.value = this.camera.far;
    this.half ||= new THREE.WebGLRenderTarget(readBuffer.width, readBuffer.height, { type: THREE.HalfFloatType, depthBuffer: false });
    if (this.half.width !== readBuffer.width || this.half.height !== readBuffer.height) this.half.setSize(readBuffer.width, readBuffer.height);
    u.fill.value = 1;
    renderer.setRenderTarget(this.half);
    this.quad.render(renderer);
    u.tDiffuse.value = this.half.texture;
    u.fill.value = 0.26;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    suspicion: { value: 0 },
    fade: { value: 0 },
    redFade: { value: 0 },
    shadowTint: { value: new THREE.Vector3(0.93, 1.0, 1.1) },
    lightTint: { value: new THREE.Vector3(1.03, 1.0, 0.94) },
    vignette: { value: 0.42 },
    grain: { value: 0.022 },
    resolution: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float suspicion;
    uniform float fade;
    uniform float redFade;
    uniform vec2 resolution;
    uniform vec3 shadowTint, lightTint;
    uniform float vignette, grain;
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    #define SHARPEN 0.45

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      // chromatic fringe toward the edges, stronger under suspicion
      float ca = (0.0006 + suspicion * 0.004) * r2 * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * ca).b;

      // contrast-adaptive sharpening: the multisampled render and the
      // bloom leave edges a little soft. Each pixel pushed away from its
      // four neighbours, the more where the local contrast is low (fine
      // detail: weave, embroidery, hair) and the less where it is already
      // high, so silhouettes don't ring and flames don't halo
      {
        vec2 px = 1.0 / resolution;
        vec3 n = texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb;
        vec3 s = texture2D(tDiffuse, uv - vec2(0.0, px.y)).rgb;
        vec3 e = texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, uv - vec2(px.x, 0.0)).rgb;
        vec3 mn = min(col, min(min(n, s), min(e, w)));
        vec3 mx = max(col, max(max(n, s), max(e, w)));
        vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
        vec3 wt = -amp / mix(8.0, 5.0, SHARPEN);
        col = clamp((col + (n + s + e + w) * wt) / (1.0 + 4.0 * wt), 0.0, 1.0);
      }

      // grade: the lows lean to moonlight, the highs to candle flame
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col *= mix(shadowTint, lightTint, smoothstep(0.04, 0.62, l));

      // vignette
      col *= 1.0 - vignette * smoothstep(0.32, 0.8, length(c * vec2(1.0, 0.9)));

      // suspicion: a slow red pulse closing in from the edges
      float pulse = 0.5 + 0.5 * sin(time * (2.0 + suspicion * 4.0));
      float edge = smoothstep(0.15, 0.75, length(c));
      col = mix(col, col * vec3(1.4, 0.35, 0.3) + vec3(0.08, 0.0, 0.0), edge * suspicion * (0.35 + 0.25 * pulse));

      // film grain: in the mid-tones, where film carries it, and hardly at
      // all in the blacks, which it turned to a crawling grey weave
      float g = hash(uv * resolution + fract(time * 7.13)) - 0.5;
      col += g * grain * smoothstep(0.0, 0.25, l) * (1.0 - 0.6 * l);

      // fades
      col = mix(col, vec3(0.25, 0.0, 0.01) * (0.6 + 0.4 * pulse), redFade);
      col *= 1.0 - fade;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const VOL_STEPS = { high: 10, balanced: 5, low: 3 };

export function createComposer(renderer, scene, camera, quality = 'high', volume) {
  const size = renderer.getSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality === 'high' ? 4 : 0 });
  target.depthTexture = new THREE.DepthTexture(size.x, size.y);
  target.depthTexture.type = THREE.UnsignedIntType;
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const vol = new VolumePass(camera, volume);
  vol.setSteps(VOL_STEPS[quality]);
  composer.addPass(vol);
  const ao = new GTAOPass(scene, camera, size.x, size.y);
  ao.blendIntensity = 0.85;
  ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.2, scale: 1.0, samples: 12, distanceFallOff: 1.0 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  // A pixel that agrees with almost none of its neighbours (where the fine
  // hairs at a wig's edge, drawn through alpha-to-coverage, leave a lone
  // depth sample standing off the skin, or a lone pixel of skin among
  // them) gets a normal rebuilt from nonsense and an occlusion to match,
  // and the denoiser, weighing neighbours by how alike they are, left it
  // to itself: the hairlines were peppered with dark specks. Such a pixel
  // may only be lightened toward its neighbours' mean, never darkened.
  {
    const pd = ao.pdMaterial;
    const fs = pd.fragmentShader
      .replace('float totalWeight = 1.0;', 'float totalWeight = 1.0;\n\t\t\tvec3 plain = vec3( 0.0 );')
      .replace('denoiseSample(center, viewNormal, viewPos, sampleUv, denoised, totalWeight);',
        'denoiseSample(center, viewNormal, viewPos, sampleUv, denoised, totalWeight);\n\t\t\t\tplain += textureLod(tDiffuse, sampleUv, 0.0).rgb;')
      .replace('gl_FragColor = FRAGMENT_OUTPUT;',
        '{ vec3 plainMean = plain / float( SAMPLES ); denoised = mix( max( denoised, plainMean ), denoised, smoothstep( 0.4, 1.6, totalWeight - 1.0 ) ); }\n\t\t\tgl_FragColor = FRAGMENT_OUTPUT;');
    if (fs === pd.fragmentShader || !fs.includes('plain +=') || !fs.includes('plainMean')) console.warn('AO speck filter: denoiser source changed, not applied');
    else { pd.fragmentShader = fs; pd.needsUpdate = true; }
  }
  ao.enabled = quality === 'high';
  // no second pass over the scene for a normal buffer: the AO works from
  // the depth the scene was just drawn with, its normals rebuilt from it
  ao.setGBuffer(target.depthTexture);
  composer.addPass(ao);
  const dof = new DofPass(camera);
  dof.enabled = false;
  composer.addPass(dof);
  // the DoF reads the depth the scene was rendered with, which the volume
  // pass picks up from whichever buffer the scene went into
  const volRender = vol.render.bind(vol);
  vol.render = (r, w, rd, ...rest) => {
    volRender(r, w, rd, ...rest);
    const d = vol.sceneDepth;
    dof.depth = ao.depthTexture = d;
    ao.gtaoMaterial.uniforms.tDepth.value = ao.pdMaterial.uniforms.tDepth.value = ao.depthRenderMaterial.uniforms.tDepth.value = d;
  };
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.4, 0.5, 0.9);
  // halation: the wider the glow, the warmer and redder it runs, as light
  // scatters back through the film base
  const tints = [[1, 1, 1], [1, 0.93, 0.85], [1, 0.82, 0.66], [1, 0.68, 0.48], [1, 0.52, 0.34]];
  bloom.bloomTintColors.forEach((c, i) => c.set(...tints[i]));
  composer.addPass(bloom);
  const tone = new TonePass();
  composer.addPass(tone);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  return {
    composer,
    vol,
    bloom,
    grade,
    tone,
    ao,
    dof,
    quality,
    setSize(w, h, pr) {
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      grade.uniforms.resolution.value.set(w * pr, h * pr);
    },
    // Focus on a point (a speaker) for a shallow, filmic depth of field.
    focusOn(dist) {
      const on = this.quality === 'high' && dist > 0;
      dof.enabled = on;
      if (on) dof.material.uniforms.focus.value += (dist - dof.material.uniforms.focus.value) * 0.2;
    },
    setQuality(q) {
      this.quality = q;
      ao.enabled = q === 'high';
      vol.setSteps(VOL_STEPS[q]);
      if (q !== 'high') dof.enabled = false;
      composer.renderTarget1.samples = composer.renderTarget2.samples = q === 'high' ? 4 : 0;
      composer.renderTarget1.dispose();
      composer.renderTarget2.dispose();
    },
  };
}
