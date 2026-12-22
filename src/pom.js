// Parallax occlusion mapping spliced into a standard material: the colour
// map's luminance stands in for height (mortar and cracks dark and low,
// stone faces light and high), and each fragment marches its view ray down
// through that relief to find the texel it really sees. The colour, normal
// and roughness lookups then use the displaced coordinate, so the joints
// between stones read as cut back into the wall from any angle.
// The tangent frame comes from screen-space derivatives, as three's own
// normal mapping does, so no tangent attribute is needed.
import * as THREE from 'three';

export const POM = { steps: 20 };
const pomMaterials = [];

// 'high' marches 20 layers, 'balanced' 8; 'low' leaves the walls flat.
export function setParallaxQuality(q) {
  const steps = q === 'high' ? 20 : q === 'low' ? 0 : 8;
  if (steps === POM.steps) return;
  POM.steps = steps;
  for (const m of pomMaterials) m.needsUpdate = true;
}

const swap = (chunk, from) => THREE.ShaderChunk[chunk].replace(new RegExp(from, 'g'), `(${from} + pomOff)`);

export function parallax(mat, { depth = 0.03, lo = 0.015, hi = 0.22 } = {}) {
  if (!mat.map) return mat;
  pomMaterials.push(mat);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.pomDepth = { value: depth };
    sh.uniforms.pomRange = { value: new THREE.Vector2(lo, hi) };
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', /* glsl */ `
        #define POM_STEPS ${POM.steps}
        uniform float pomDepth;
        uniform vec2 pomRange;
        float pomH(vec2 uv, vec2 gx, vec2 gy) {
          vec3 c = textureGrad(map, uv, gx, gy).rgb;
          return smoothstep(pomRange.x, pomRange.y, dot(c, vec3(0.3, 0.55, 0.15)));
        }
        #if POM_STEPS == 0
        vec2 pomOffset(vec2 uv) { return vec2(0.0); }
        #else
        vec2 pomOffset(vec2 uv) {
          vec3 V = normalize(vViewPosition);
          vec3 N = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
          vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
          vec2 gx = dFdx(uv), gy = dFdy(uv);
          vec3 q1p = cross(q1, N), q0p = cross(N, q0);
          vec3 T = q1p * gx.x + q0p * gy.x;
          vec3 B = q1p * gx.y + q0p * gy.y;
          float det = max(dot(T, T), dot(B, B));
          if (det == 0.0) return vec2(0.0);
          float s = inversesqrt(det);
          vec3 vt = vec3(dot(V, T * s), dot(V, B * s), dot(V, N));
          // fade out where the texture is minified to a blur or seen edge-on
          float fade = smoothstep(0.12, 0.3, vt.z) * (1.0 - smoothstep(0.004, 0.012, length(fwidth(uv))));
          if (fade <= 0.0) return vec2(0.0);
          float n = mix(float(POM_STEPS), float(POM_STEPS) * 0.4, vt.z);
          vec2 P = vt.xy / vt.z * pomDepth * fade;
          vec2 dUV = P / n;
          float layer = 1.0 / n;
          float cur = 0.0;
          vec2 cuv = uv;
          float d = 1.0 - pomH(cuv, gx, gy);
          for (int i = 0; i < POM_STEPS; i++) {
            if (cur >= d) break;
            cuv -= dUV;
            cur += layer;
            d = 1.0 - pomH(cuv, gx, gy);
          }
          vec2 prev = cuv + dUV;
          float after = d - cur;
          float before = (1.0 - pomH(prev, gx, gy)) - cur + layer;
          float w = after / (after - before + 1e-5);
          return mix(cuv, prev, clamp(w, 0.0, 1.0)) - uv;
        }
        #endif
        void main() {`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  vec2 pomOff = pomOffset(vMapUv);')
      .replace('#include <map_fragment>', swap('map_fragment', 'vMapUv'))
      .replace('#include <roughnessmap_fragment>', swap('roughnessmap_fragment', 'vRoughnessMapUv'))
      .replace('#include <normal_fragment_maps>', swap('normal_fragment_maps', 'vNormalMapUv'));
  };
  mat.customProgramCacheKey = () => 'pom' + POM.steps;
  return mat;
}
