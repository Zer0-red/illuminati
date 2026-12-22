// Dust in the air: a field of motes that wraps around the camera and drifts
// on slow eddies. Each mote is lit by the same sources the volumetric pass
// sees (only inside the room that holds the light) and by the moonlight
// shafts, so it is invisible in the dark and glitters where light falls.
import * as THREE from 'three';
import { VOL_LIGHTS, VOL_SHAFTS } from './lights.js';

const vert = /* glsl */ `
  #define NL ${VOL_LIGHTS}
  #define NS ${VOL_SHAFTS}
  attribute vec4 seed;
  uniform float time;
  uniform float scale;
  uniform vec3 box;
  uniform vec3 center;
  uniform int vCount;
  uniform vec4 vPos[NL];
  uniform vec3 vCol[NL];
  uniform vec4 vBox[NL];
  uniform int sCount;
  uniform mat4 sInv[NS];
  uniform vec4 sCol[NS];
  varying vec3 vLight;
  varying float vSoft;
  void main() {
    vec3 drift = vec3(sin(time * 0.05 + seed.w * 6.28) * 0.35, -0.03 - seed.w * 0.04, cos(time * 0.04 + seed.w * 4.0) * 0.3) * time;
    vec3 eddy = vec3(sin(time * 0.7 + seed.y * 9.0), sin(time * 0.53 + seed.z * 7.0) * 0.6, cos(time * 0.61 + seed.x * 8.0)) * 0.05;
    vec3 p = mod(seed.xyz * box + drift - center + box * 0.5, box) + center - box * 0.5 + eddy;
    vec3 L = vec3(0.0);
    for (int i = 0; i < NL; i++) {
      if (i >= vCount) break;
      vec4 bx = vBox[i];
      if (p.x < bx.x || p.x > bx.z || p.z < bx.y || p.z > bx.w || p.y > vPos[i].w) continue;
      vec3 d = vPos[i].xyz - p;
      L += vCol[i] / (dot(d, d) + 0.25);
    }
    for (int j = 0; j < NS; j++) {
      if (j >= sCount) break;
      vec3 u = (sInv[j] * vec4(p, 1.0)).xyz;
      if (all(greaterThan(u, vec3(0.03))) && all(lessThan(u, vec3(0.97)))) L += sCol[j].rgb * 14.0 * (1.0 - 0.5 * u.z);
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float dist = -mv.z;
    // motes nearer than ~1.2 m are drawn as out-of-focus discs, faint
    float size = 0.006 * scale / max(dist, 0.05);
    vSoft = smoothstep(1.4, 0.4, dist);
    size = mix(size, 0.02 * scale / max(dist, 0.05), vSoft);
    gl_PointSize = clamp(size, 1.0, 40.0);
    float fade = smoothstep(0.15, 0.6, dist) * smoothstep(box.x * 0.5, box.x * 0.3, length(p - center));
    float tw = 0.6 + 0.4 * sin(time * (1.5 + seed.w * 3.0) + seed.x * 40.0);
    vLight = L * 0.05 * fade * tw / (1.0 + vSoft * 6.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const frag = /* glsl */ `
  varying vec3 vLight;
  varying float vSoft;
  void main() {
    float d = length(gl_PointCoord * 2.0 - 1.0);
    float a = mix(smoothstep(1.0, 0.2, d), smoothstep(1.0, 0.8, d) * 0.7 + 0.3 * smoothstep(1.0, 0.0, d), vSoft);
    if (a <= 0.001) discard;
    gl_FragColor = vec4(min(vLight, vec3(4.0)) * a, 1.0);
  }
`;

export function createDust(volume, count = 3200) {
  const g = new THREE.BufferGeometry();
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...volume,
      time: { value: 0 },
      scale: { value: 600 },
      box: { value: new THREE.Vector3(12, 7, 12) },
      center: { value: new THREE.Vector3() },
    },
    vertexShader: vert,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  pts.name = 'dust';
  return {
    points: pts,
    setCount(n) { g.setDrawRange(0, Math.min(n, count)); },
    update(t, camera) {
      mat.uniforms.time.value = t;
      // centred ahead of the camera, so most motes are in view
      const c = mat.uniforms.center.value;
      camera.getWorldDirection(c).multiplyScalar(4).add(camera.position);
      c.y = 3.2;
    },
    setViewport(height, fov) {
      mat.uniforms.scale.value = height / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    },
  };
}
