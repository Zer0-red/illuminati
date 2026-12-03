// Multisampled scene render, ground-truth ambient occlusion, a shallow depth
// of field for conversations, bloom for candle flames, then a film-like grade:
// vignette, grain, slight chromatic fringe, and a red pulse with suspicion.
// 'high' quality runs everything; 'balanced' drops the AO, DoF and MSAA.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    suspicion: { value: 0 },
    fade: { value: 0 },
    redFade: { value: 0 },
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
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      // chromatic fringe toward the edges, stronger under suspicion
      float ca = (0.0015 + suspicion * 0.004) * r2 * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * ca).b;

      // grade: crush shadows slightly, warm highlights, cool the lows
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, col * vec3(0.92, 0.95, 1.08), smoothstep(0.25, 0.0, l) * 0.5);
      col = mix(col, col * vec3(1.06, 0.98, 0.88), smoothstep(0.3, 0.9, l) * 0.5);
      col = pow(col, vec3(1.06));

      // vignette
      float vig = smoothstep(0.85, 0.18, length(c * vec2(1.0, 0.9)));
      col *= mix(0.35, 1.0, vig);

      // suspicion: a slow red pulse closing in from the edges
      float pulse = 0.5 + 0.5 * sin(time * (2.0 + suspicion * 4.0));
      float edge = smoothstep(0.15, 0.75, length(c));
      col = mix(col, col * vec3(1.4, 0.35, 0.3) + vec3(0.08, 0.0, 0.0), edge * suspicion * (0.35 + 0.25 * pulse));

      // film grain
      float g = hash(uv * resolution + fract(time * 7.13)) - 0.5;
      col += g * 0.045;

      // fades
      col = mix(col, vec3(0.25, 0.0, 0.01) * (0.6 + 0.4 * pulse), redFade);
      col *= 1.0 - fade;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export function createComposer(renderer, scene, camera, quality = 'high') {
  const size = renderer.getSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality === 'high' ? 4 : 0 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, size.x, size.y);
  ao.blendIntensity = 0.85;
  ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.2, scale: 1.0, samples: 12, distanceFallOff: 1.0 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  ao.enabled = quality === 'high';
  composer.addPass(ao);
  const dof = new BokehPass(scene, camera, { focus: 2.5, aperture: 0.004, maxblur: 0.008 });
  dof.enabled = false;
  composer.addPass(dof);
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.6, 0.5, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  return {
    composer,
    bloom,
    grade,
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
      if (on) dof.uniforms.focus.value += (dist - dof.uniforms.focus.value) * 0.2;
    },
    setQuality(q) {
      this.quality = q;
      ao.enabled = q === 'high';
      if (q !== 'high') dof.enabled = false;
      composer.renderTarget1.samples = composer.renderTarget2.samples = q === 'high' ? 4 : 0;
      composer.renderTarget1.dispose();
      composer.renderTarget2.dispose();
    },
  };
}
