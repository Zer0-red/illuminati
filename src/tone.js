// From scene light to screen: how the camera and the print would see it.
//
// A candlelit room spans far more light than a screen can show. A single
// exposure either blows the flames out or drops the walls, the ceiling and
// every dark coat into black. So the picture is exposed as a photographer
// would print it, by eye and by region: the log-luminance of the frame,
// blurred wide, says how dark each part of it lies, and part of that is given
// back (the dodge) or held down (the burn), with a little of the whole
// frame's own adaptation. Contrast within a region is untouched, so nothing
// goes flat. Then the eye's partial adaptation to candlelight (white marble
// reads as warm white, not salmon), and a filmic curve with a true toe, a
// straight middle and a long shoulder.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const vert = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const DIV = 8; // the exposure map's size against the frame's

const material = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader, uniforms, depthTest: false, depthWrite: false });

export class TonePass extends Pass {
  constructor() {
    super();
    const opts = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.a = new THREE.WebGLRenderTarget(1, 1, opts);
    this.b = new THREE.WebGLRenderTarget(1, 1, opts);
    this.mean = new THREE.WebGLRenderTarget(1, 1, opts);
    this.down = material(/* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 texel;
      varying vec2 vUv;
      void main() {
        float s = 0.0;
        for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
          vec3 c = texture2D(tDiffuse, vUv + (vec2(float(x), float(y)) - 1.5) * 2.0 * texel).rgb;
          s += log2(clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0008, 4.0));
        }
        gl_FragColor = vec4(s / 16.0, 0.0, 0.0, 1.0);
      }`, { tDiffuse: { value: null }, texel: { value: new THREE.Vector2() } });
    this.blur = material(/* glsl */ `
      uniform sampler2D tMap;
      uniform vec2 dir;
      varying vec2 vUv;
      void main() {
        float s = 0.0, w = 0.0;
        for (int i = -10; i <= 10; i++) {
          float f = float(i) / 10.0, k = exp(-3.0 * f * f);
          s += texture2D(tMap, vUv + dir * f).r * k;
          w += k;
        }
        gl_FragColor = vec4(s / w, 0.0, 0.0, 1.0);
      }`, { tMap: { value: null }, dir: { value: new THREE.Vector2() } });
    this.average = material(/* glsl */ `
      uniform sampler2D tMap;
      void main() {
        float s = 0.0;
        for (int y = 0; y < 8; y++) for (int x = 0; x < 12; x++) s += texture2D(tMap, (vec2(float(x), float(y)) + 0.5) / vec2(12.0, 8.0)).r;
        gl_FragColor = vec4(s / 96.0, 0.0, 0.0, 1.0);
      }`, { tMap: { value: null } });
    this.material = material(/* glsl */ `
      uniform sampler2D tDiffuse, tLocal, tMean;
      uniform float exposure, key, dodge, burn, adapt, maxGain, contrast, hueKeep, saturation;
      uniform vec3 balance;
      varying vec2 vUv;

      // a toe, a straight line and a shoulder (after H. Uchimura's curve)
      vec3 curve(vec3 x) {
        const float P = 1.0, m = 0.20, l = 0.34;
        float a = contrast;
        float l0 = (P - m) * l / a, S0 = m + l0, S1 = m + a * l0, C2 = a * P / (P - S1);
        vec3 w0 = 1.0 - smoothstep(vec3(0.0), vec3(m), x);
        vec3 w2 = step(vec3(m + l0), x);
        vec3 w1 = 1.0 - w0 - w2;
        vec3 T = m * pow(max(x, vec3(0.0)) / m, vec3(1.28));
        vec3 L = m + a * (x - m);
        vec3 S = P - (P - S1) * exp(-C2 * (x - S0) / P);
        return T * w0 + L * w1 + S * w2;
      }

      void main() {
        vec3 c = texture2D(tDiffuse, vUv).rgb * balance;
        float local = texture2D(tLocal, vUv).r, mean = texture2D(tMean, vec2(0.5)).r;
        float k = log2(key);
        float ev = adapt * (k - mean);
        float rest = k - (local + ev);
        ev += rest > 0.0 ? rest * dodge : rest * burn;
        c *= exposure * exp2(min(ev, maxGain));

        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = max(mix(vec3(lum), c, saturation), vec3(0.0));
        // each channel through the curve alone turns a red gown orange and a
        // blue one violet as they brighten; the luminance alone never lets a
        // flame burn to white. Some of each
        vec3 each = curve(c);
        vec3 whole = c * (curve(vec3(lum)).r / max(lum, 1e-5));
        float top = max(whole.r, max(whole.g, whole.b));
        whole = mix(whole, vec3(1.0), clamp((top - 1.0) / max(top, 1.0), 0.0, 1.0));
        c = clamp(mix(each, min(whole, vec3(1.0)), hueKeep), 0.0, 1.0);
        gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)), 1.0);
      }`, {
      tDiffuse: { value: null }, tLocal: { value: this.a.texture }, tMean: { value: this.mean.texture },
      exposure: { value: 1.8 },
      key: { value: 0.055 },      // the luminance a region is drawn toward
      dodge: { value: 0.4 },
      burn: { value: 0.28 },
      adapt: { value: 0.3 },
      maxGain: { value: 2.6 },    // stops
      contrast: { value: 1.3 },
      hueKeep: { value: 0.5 },
      saturation: { value: 1.05 },
      balance: { value: new THREE.Vector3(0.84, 1.02, 1.32) },
    });
    this.quad = new FullScreenQuad(this.down);
  }

  setSize(w, h) {
    const W = Math.max(1, Math.round(w / DIV)), H = Math.max(1, Math.round(h / DIV));
    this.a.setSize(W, H);
    this.b.setSize(W, H);
    this.down.uniforms.texel.value.set(1 / w, 1 / h);
    this.aspect = w / h;
  }

  draw(renderer, mat, target) {
    this.quad.material = mat;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  render(renderer, writeBuffer, readBuffer) {
    this.down.uniforms.tDiffuse.value = readBuffer.texture;
    this.draw(renderer, this.down, this.a);
    this.average.uniforms.tMap.value = this.a.texture;
    this.draw(renderer, this.average, this.mean);
    const R = 0.16, u = this.blur.uniforms;
    for (const r of [R, R * 0.45]) {
      u.tMap.value = this.a.texture;
      u.dir.value.set(r / this.aspect, 0);
      this.draw(renderer, this.blur, this.b);
      u.tMap.value = this.b.texture;
      u.dir.value.set(0, r);
      this.draw(renderer, this.blur, this.a);
    }
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    this.draw(renderer, this.material, this.renderToScreen ? null : writeBuffer);
  }

  dispose() {
    for (const t of [this.a, this.b, this.mean]) t.dispose();
    for (const m of [this.down, this.blur, this.average, this.material]) m.dispose();
    this.quad.dispose();
  }
}
