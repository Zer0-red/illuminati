// The night outside the windows. Each pane is a little lens onto a moonlit
// park: the ray from the eye through the glass is followed outward, so the
// sky and moon sit at infinity, a line of trees stands forty metres off and
// a parterre of clipped hedges lies on the ground below, all of it shifting
// with parallax as you walk past. Old crown glass tilts and bulges each pane
// a little differently, the leading and mullions frame it, and the warm room
// glances off the glass at a slant.
import * as THREE from 'three';
import { MIRROR_PASS } from './reflect.js';

let mat = null;

export function windowMaterial() {
  if (mat) return mat;
  mat = new THREE.ShaderMaterial({
    name: 'nightWindow',
    fog: true,
    // `scale` is unused here, but the lights hand it to every animated material
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 }, scale: { value: 1 } }]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      varying vec3 vN;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float time;
      uniform float uMirror;
      varying vec3 vWorld;
      varying vec3 vN;
      varying vec2 vUv;
      #include <fog_pars_fragment>
      float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      vec2 h2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
      float n1(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float a = 0.5, s = 0.0;
        for (int i = 0; i < 5; i++) { s += a * n1(p); p = p * 2.07 + vec2(3.1, 1.7); a *= 0.5; }
        return s;
      }
      void main() {
        vec3 N = normalize(vN);              // into the room
        vec3 O = -N;                          // out into the night
        vec3 U = vec3(0.0, 1.0, 0.0);
        vec3 T = normalize(cross(U, N));      // along the glass
        vec3 d = normalize(vWorld - cameraPosition);

        // the glazing: four panes across the two casements, eight down
        vec2 grid = vec2(4.0, 8.0);
        vec2 cell = floor(vUv * grid), f = fract(vUv * grid);
        // crown glass: every pane tilts the view, and swells toward its middle
        vec2 tilt = h2(cell) - 0.5;
        vec2 bulge = (f - 0.5) * (0.8 + 0.4 * h1(cell + 7.0));
        vec3 dd = normalize(d + T * (tilt.x * 0.018 + bulge.x * 0.03) + U * (tilt.y * 0.018 + bulge.y * 0.03));
        float dx = dot(dd, T), dy = dd.y, dz = max(dot(dd, O), 0.04);

        // the sky: haze at the horizon, ink above, thin cloud drifting
        vec3 horizon = vec3(0.045, 0.06, 0.1), zenith = vec3(0.006, 0.01, 0.026);
        vec3 col = mix(horizon, zenith, smoothstep(-0.02, 0.7, dy));
        vec3 md = normalize(T * 0.12 + U * 0.52 + O);
        float mdot = max(dot(d, md), 0.0); // the moon unbent, so no pane splits it in two
        vec2 sp = vec2(dx, dy) / dz;
        float cloud = smoothstep(0.45, 0.85, fbm(sp * vec2(0.9, 2.4) + vec2(time * 0.004, 0.0)));
        // stars, sparse and faint, hidden by cloud and drowned near the moon
        vec2 sc = sp * 46.0;
        vec2 si = floor(sc), sf = fract(sc) - 0.5;
        float star = step(0.986, h1(si)) * exp(-dot(sf, sf) * 60.0) * (0.6 + 0.4 * sin(time * (1.0 + h1(si + 3.0) * 3.0) + h1(si) * 40.0));
        col += vec3(0.7, 0.75, 0.9) * star * 0.5 * (1.0 - cloud) * smoothstep(0.0, 0.2, dy) * (1.0 - pow(mdot, 30.0));
        // the moon and its halo
        float disk = smoothstep(0.99975, 0.99985, mdot);
        float halo = pow(mdot, 400.0) * 0.8 + pow(mdot, 24.0) * 0.07 + pow(mdot, 4.0) * 0.012;
        col += vec3(0.62, 0.7, 0.9) * halo;
        col = mix(col, col * 0.55 + vec3(0.05, 0.06, 0.09) * (0.3 + 2.5 * pow(mdot, 10.0)), cloud * 0.8);
        // in the polished floor, blurred by its roughness, a full-strength
        // moon would spread into a white blot: there it shows as a glimmer
        col += vec3(1.0, 0.97, 0.9) * mix(5.0, 0.6, uMirror) * disk * (1.0 - cloud * 0.85);

        // the park: a line of trees forty metres off, a parterre below
        float D = 40.0;
        float t = D / dz;
        float tx = dot(vWorld, T) + dx * t;
        float ty = vWorld.y + dy * t;
        // separate crowns, overlapping, with now and then a poplar
        float crown = 4.0 + 4.0 * fbm(vec2(tx * 0.03, 1.3));
        for (int k = -1; k <= 1; k++) {
          float c = floor(tx / 3.6) + float(k);
          float fx = tx / 3.6 - c - 0.5;
          float hc = 6.0 + 6.0 * h1(vec2(c, 2.0)) + 3.0 * fbm(vec2(c * 0.21, 4.0));
          float rr = 0.55 + 0.35 * h1(vec2(c, 9.0));
          float top = hc + 2.6 * sqrt(max(0.0, 1.0 - (fx * fx) / (rr * rr)));
          if (h1(vec2(c, 5.0)) > 0.86) top = max(top, hc + 9.0 * max(0.0, 1.0 - abs(fx) * 5.0));
          crown = max(crown, top);
        }
        crown += 0.7 * (n1(vec2(tx * 2.2, ty * 1.7)) - 0.5) + 0.3 * (n1(vec2(tx * 7.0, ty * 6.0)) - 0.5);
        if (ty < crown) {
          float rim = smoothstep(crown - 1.4, crown, ty);
          vec3 tree = vec3(0.003, 0.005, 0.008) + vec3(0.035, 0.045, 0.07) * rim * (0.3 + 0.7 * n1(vec2(tx * 3.0, ty * 3.0)));
          col = mix(tree, horizon, 0.22);
          // now and then a lit window far off among the trees
          vec2 lw = vec2(tx / 9.0, ty / 1.6);
          vec2 li = floor(lw), lf = fract(lw);
          if (ty > 0.4 && ty < 3.6 && h1(li + 31.0) > 0.93) {
            float pane = step(0.4, lf.x) * step(lf.x, 0.52) * step(0.3, lf.y) * step(lf.y, 0.75);
            col += vec3(1.0, 0.55, 0.2) * 0.5 * pane * (0.8 + 0.2 * sin(time * 3.0 + li.x));
          }
        }
        if (dy < 0.0) {
          float tg = (-0.6 - vWorld.y) / dy;
          if (tg < t) {
            vec3 gp = vWorld + dd * tg;
            float gu = dot(gp, T), gw = dot(gp - vWorld, O);
            // gravel walks between box hedges laid out in squares
            vec2 q = vec2(gu, gw) / 7.0;
            vec2 qf = abs(fract(q) - 0.5);
            float hedge = smoothstep(0.43, 0.45, max(qf.x, qf.y)) * (1.0 - smoothstep(0.48, 0.49, max(qf.x, qf.y)));
            float bed = 1.0 - smoothstep(0.36, 0.38, max(qf.x, qf.y));
            vec3 gravel = vec3(0.012, 0.014, 0.02) * (0.8 + 0.4 * n1(gp.xz * 3.0));
            vec3 g = mix(gravel, vec3(0.004, 0.007, 0.006) * (0.7 + 0.6 * n1(gp.xz * 1.5)), max(hedge, bed * 0.9));
            float haze = 1.0 - exp(-tg * 0.045);
            col = mix(g, horizon * 0.45, haze);
          }
        }

        // glass: a cool tint, and the warm room glancing off it at a slant
        float fr = pow(1.0 - abs(dot(d, N)), 4.0);
        col = col * vec3(0.86, 0.9, 1.0) + vec3(0.06, 0.035, 0.018) * fr;

        // leading, mullion, transom and frame
        float lw = 0.04;
        float came = 1.0 - smoothstep(lw * 0.6, lw, min(min(f.x, 1.0 - f.x) * 1.0, min(f.y, 1.0 - f.y) * 1.0));
        float bar = max(1.0 - smoothstep(0.008, 0.013, abs(vUv.x - 0.5)), 1.0 - smoothstep(0.005, 0.008, abs(vUv.y - 0.67)));
        float edge = 1.0 - smoothstep(0.015, 0.025, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
        float lead = max(came, max(bar, edge));
        col = mix(col, vec3(0.006, 0.006, 0.008), lead);

        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  mat.uniforms.uMirror = MIRROR_PASS; // shared, not cloned: the reflection pass flips it
  return mat;
}
