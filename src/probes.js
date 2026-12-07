// Reflection probes. A room is captured once into a cube map from its
// centre, with its own candles lit, and the result is box-projected: each
// reflected ray is traced to the room's walls before the cube is sampled,
// so a polished floor or a pier mirror shows the chandeliers and columns
// where they really are rather than at infinity.
import * as THREE from 'three';
import { PLANAR_VERT, PLANAR_PARS, PLANAR_FRAG, PLANAR_SURF, PLANAR_TILT } from './reflect.js';

const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
  'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
  `reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
			{
				vec3 rmax = ( uProbeBoxMax - vProbeWorld ) / reflectVec;
				vec3 rmin = ( uProbeBoxMin - vProbeWorld ) / reflectVec;
				vec3 rr = max( rmax, rmin );
				float fa = min( min( rr.x, rr.y ), rr.z );
				reflectVec = normalize( vProbeWorld + reflectVec * fa - uProbePos );
			}`,
);

// A copy of `material` that reflects `env` (a PMREM texture) projected onto
// the box [min, max] captured from `at`. With `planar` (a FloorReflection's
// uniforms), the live mirrored scene takes over wherever it reaches.
// `tiles` lays a tiled floor (`grid` squares to a unit of its map's UVs)
// square by square from two marbles: { white, black } materials whose maps
// and roughness maps are cut, and the tint each takes.
export function boxProjected(material, env, min, max, at, intensity = material.envMapIntensity, planar = null, { gain = 1, blur = 40, grid = 0, tiles = null } = {}) {
  const m = material.clone();
  m.envMap = env;
  m.envMapIntensity = intensity;
  const uniforms = {
    uProbeBoxMin: { value: min.clone() },
    uProbeBoxMax: { value: max.clone() },
    uProbePos: { value: at.clone() },
  };
  if (planar) Object.assign(uniforms, planar, { uReflGain: { value: gain }, uReflBlur: { value: blur }, uTileGrid: { value: grid }, uSrcRough: { value: 0.3 } });
  const tiled = !!(planar && tiles && tiles.white.map && tiles.black.map && tiles.white.roughnessMap && tiles.black.roughnessMap);
  if (tiled) {
    Object.assign(uniforms, {
      tVeinW: { value: tiles.white.map }, tVeinB: { value: tiles.black.map },
      tRoughW: { value: tiles.white.roughnessMap }, tRoughB: { value: tiles.black.roughnessMap },
      uTintW: { value: tiles.tintW }, uTintB: { value: tiles.tintB },
    });
  }
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec3 vProbeWorld;\n' + (planar ? 'uniform mat4 uReflMatrix;\nvarying vec4 vReflCoord;\n' : '') + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n\tvProbeWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;' + (planar ? PLANAR_VERT : ''),
    );
    let f = 'varying vec3 vProbeWorld;\nuniform vec3 uProbeBoxMin;\nuniform vec3 uProbeBoxMax;\nuniform vec3 uProbePos;\n' + (planar ? PLANAR_PARS : '')
      + shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>', chunk);
    if (planar) {
      f = f.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + PLANAR_FRAG)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + PLANAR_SURF)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + PLANAR_TILT)
        .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace(
          'vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );',
          // The lamps are candle flames and clusters of them, not points:
          // the mirrored scene already shows each flame sharp in the
          // polish, and a point's own highlight on it was a pin of white
          // the bloom spread into an orb rolling over the floor ahead of
          // the player. Lit by a source of some size, the highlight is
          // as rough as the polish is plus what the source subtends.
          `PhysicalMaterial srcMat = material;
          srcMat.roughness = max( srcMat.roughness, uSrcRough );
          vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, srcMat );`,
        ));
      f = (tiled ? '#define FLOOR_TILES\n' : '') + 'uniform float uSrcRough;\n' + f;
    }
    shader.fragmentShader = f;
  };
  m.customProgramCacheKey = () => (planar ? (tiled ? 'boxprobe-planar-tiles' : 'boxprobe-planar') : 'boxprobe');
  m.userData.probeUniforms = uniforms;
  return m;
}

// Render the scene into a cube map at `at` and prefilter it for roughness.
export function captureProbe(renderer, scene, at, size = 256) {
  const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
  const cam = new THREE.CubeCamera(0.1, 80, rt);
  cam.position.copy(at);
  scene.add(cam);
  cam.update(renderer, scene);
  scene.remove(cam);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromCubemap(rt.texture).texture;
  pmrem.dispose();
  rt.dispose();
  return env;
}
