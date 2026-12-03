// Reflection probes. A room is captured once into a cube map from its
// centre, with its own candles lit, and the result is box-projected: each
// reflected ray is traced to the room's walls before the cube is sampled,
// so a polished floor or a pier mirror shows the chandeliers and columns
// where they really are rather than at infinity.
import * as THREE from 'three';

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
// the box [min, max] captured from `at`.
export function boxProjected(material, env, min, max, at, intensity = material.envMapIntensity) {
  const m = material.clone();
  m.envMap = env;
  m.envMapIntensity = intensity;
  const uniforms = {
    uProbeBoxMin: { value: min.clone() },
    uProbeBoxMax: { value: max.clone() },
    uProbePos: { value: at.clone() },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec3 vProbeWorld;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n\tvProbeWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
    );
    shader.fragmentShader = 'varying vec3 vProbeWorld;\nuniform vec3 uProbeBoxMin;\nuniform vec3 uProbeBoxMax;\nuniform vec3 uProbePos;\n'
      + shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>', chunk);
  };
  m.customProgramCacheKey = () => 'boxprobe';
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
