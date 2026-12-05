// Baked global illumination: an irradiance volume for every room.
//
// Each room holds a grid of light probes, a couple of metres apart and in two
// or three layers. Every probe has seen the room around it (a small cube map
// with the room's own candles lit) and keeps what it saw as second-order
// spherical harmonics: 27 numbers that give the light arriving from every
// direction at that point. The bake is run again with the first result in
// place, so the second pass carries a bounce as well: candlelight thrown back
// warm off red damask and gilding, the floor brightening the underside of a
// table, the corners going dark.
//
// All rooms share one small half-float 3D texture. Each room's grid is a block
// of it, and the 28 floats of a probe (27 used) are spread over seven slabs of
// four. Every lit material in the game reads it: the lighting chunks are
// patched here, before anything is compiled, to find the room a surface
// stands in, interpolate the probes around it, and add their irradiance to the
// ambient term in place of a flat fill light.
import * as THREE from 'three';
import { LightProbeGenerator } from 'three/addons/lights/LightProbeGenerator.js';

const NR = 12; // room capacity
const SLABS = 7;

const atlas = new THREE.Data3DTexture(new Uint16Array(4 * SLABS), 1, 1, SLABS);
atlas.format = THREE.RGBAFormat;
atlas.type = THREE.HalfFloatType;
atlas.minFilter = atlas.magFilter = THREE.LinearFilter;
atlas.wrapS = atlas.wrapT = atlas.wrapR = THREE.ClampToEdgeWrapping;
atlas.unpackAlignment = 1;
atlas.needsUpdate = true;
// every material's uniforms are cloned from the shader library: these must
// stay the very objects the game updates, so they clone to themselves
atlas.clone = () => atlas;

// Typed arrays are copied by reference when materials clone their uniforms.
const uMin = new Float32Array(NR * 4); // box min xyz, w: the block's x offset in the atlas
const uMax = new Float32Array(NR * 4); // box max xyz, w: 1 when the room is baked
const uRes = new Float32Array(NR * 4); // probes along x, y, z
const uParams = new Float32Array([0, 1, 0.3, 1]); // gain, environment diffuse, normal offset, slab stride

const GLSL = /* glsl */ `
#define GI_NR ${NR}
uniform highp sampler3D uGIAtlas;
uniform vec4 uGIMin[ GI_NR ];
uniform vec4 uGIMax[ GI_NR ];
uniform vec4 uGIRes[ GI_NR ];
uniform vec4 uGIParams;

vec3 giIrradiance( const in vec3 viewPos, const in vec3 viewNormal ) {
	if ( uGIParams.x <= 0.0 ) return vec3( 0.0 );
	vec3 wp = ( ( vec4( viewPos, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
	vec3 wn = transformDirectionByInverseViewMatrix( viewNormal, viewMatrix );
	// stepped off the surface along its normal: a wall's face belongs to the
	// room it faces, and the probes behind a surface do not leak through it
	vec3 p = wp + wn * uGIParams.z;
	int r = - 1;
	for ( int i = 0; i < GI_NR; i ++ ) {
		if ( uGIMax[ i ].w > 0.5 && all( greaterThanEqual( p, uGIMin[ i ].xyz ) ) && all( lessThanEqual( p, uGIMax[ i ].xyz ) ) ) r = i;
	}
	if ( r < 0 ) return vec3( 0.0 );
	vec3 mn = uGIMin[ r ].xyz, mx = uGIMax[ r ].xyz, res = uGIRes[ r ].xyz;
	vec3 t = clamp( ( p - mn ) / ( mx - mn ) * res - 0.5, vec3( 0.0 ), res - 1.0 );
	vec3 size = vec3( textureSize( uGIAtlas, 0 ) );
	vec3 uvw = ( vec3( uGIMin[ r ].w + t.x, t.y, t.z ) + 0.5 ) / size;
	float dz = uGIParams.w / size.z;
	vec4 a0 = texture( uGIAtlas, uvw );
	vec4 a1 = texture( uGIAtlas, uvw + vec3( 0.0, 0.0, dz ) );
	vec4 a2 = texture( uGIAtlas, uvw + vec3( 0.0, 0.0, 2.0 * dz ) );
	vec4 a3 = texture( uGIAtlas, uvw + vec3( 0.0, 0.0, 3.0 * dz ) );
	vec4 a4 = texture( uGIAtlas, uvw + vec3( 0.0, 0.0, 4.0 * dz ) );
	vec4 a5 = texture( uGIAtlas, uvw + vec3( 0.0, 0.0, 5.0 * dz ) );
	vec4 a6 = texture( uGIAtlas, uvw + vec3( 0.0, 0.0, 6.0 * dz ) );
	vec3 sh[ 9 ];
	sh[ 0 ] = a0.xyz;
	sh[ 1 ] = vec3( a0.w, a1.xy );
	sh[ 2 ] = vec3( a1.zw, a2.x );
	sh[ 3 ] = a2.yzw;
	sh[ 4 ] = a3.xyz;
	sh[ 5 ] = vec3( a3.w, a4.xy );
	sh[ 6 ] = vec3( a4.zw, a5.x );
	sh[ 7 ] = a5.yzw;
	sh[ 8 ] = a6.xyz;
	return max( shGetIrradianceAt( wn, sh ), vec3( 0.0 ) ) * uGIParams.x;
}
`;

// Patch the lighting chunks and give every lit material the uniforms.
THREE.ShaderChunk.lights_pars_begin += GLSL;
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
  '#if NUM_LIGHT_PROBE_GRIDS > 0',
  '\tirradiance += giIrradiance( geometryPosition, geometryNormal );\n\n\t#if NUM_LIGHT_PROBE_GRIDS > 0',
);
THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace(
  'iblIrradiance += getIBLIrradiance( geometryNormal );',
  'iblIrradiance += getIBLIrradiance( geometryNormal ) * uGIParams.y;',
);
const uniforms = () => ({
  uGIAtlas: { value: atlas },
  uGIMin: { value: uMin },
  uGIMax: { value: uMax },
  uGIRes: { value: uRes },
  uGIParams: { value: uParams },
});
for (const id of ['standard', 'physical', 'lambert', 'phong', 'toon']) {
  if (THREE.ShaderLib[id]) Object.assign(THREE.ShaderLib[id].uniforms, uniforms());
}

export const GI = {
  rooms: null,
  get gain() { return uParams[0]; },
  set gain(v) { uParams[0] = v; },
  // how much of the generic environment's diffuse light still applies
  set envDiffuse(v) { uParams[1] = v; },
  get envDiffuse() { return uParams[1]; },
};

// Lay the baked rooms out in the atlas and the uniform tables.
// data: { rooms: { id: { min, max, res, sh: [27 per probe, x fastest, then y, then z] } } }
export function applyGI(data) {
  const ids = Object.keys(data.rooms).slice(0, NR);
  let X = 0, Y = 1, S = 1;
  for (const id of ids) {
    const r = data.rooms[id];
    X += r.res[0];
    Y = Math.max(Y, r.res[1]);
    S = Math.max(S, r.res[2]);
  }
  const Z = S * SLABS;
  const buf = new Uint16Array(X * Y * Z * 4);
  const h = THREE.DataUtils.toHalfFloat;
  uMin.fill(0); uMax.fill(0); uRes.fill(0);
  let ox = 0;
  ids.forEach((id, ri) => {
    const r = data.rooms[id];
    const [nx, ny, nz] = r.res;
    for (let iz = 0; iz < nz; iz++) {
      for (let iy = 0; iy < ny; iy++) {
        for (let ix = 0; ix < nx; ix++) {
          const pi = ix + nx * (iy + ny * iz);
          for (let k = 0; k < SLABS; k++) {
            const ti = ((k * S + iz) * Y + iy) * X + ox + ix;
            for (let j = 0; j < 4; j++) {
              const c = 4 * k + j;
              buf[ti * 4 + j] = h(c < 27 ? r.sh[pi * 27 + c] : 0);
            }
          }
        }
      }
    }
    uMin.set([r.min[0], r.min[1], r.min[2], ox], ri * 4);
    uMax.set([r.max[0], r.max[1], r.max[2], 1], ri * 4);
    uRes.set([nx, ny, nz, 0], ri * 4);
    ox += nx;
  });
  atlas.image = { data: buf, width: X, height: Y, depth: Z };
  atlas.needsUpdate = true;
  uParams[3] = S;
  GI.rooms = data.rooms;
}

// The probes of a room: its box divided into cells about `spacing` apart,
// a probe at the centre of each.
export function probeGrid(R, spacing = 2.6) {
  const nx = Math.max(2, Math.round((R.x1 - R.x0) / spacing));
  const nz = Math.max(2, Math.round((R.z1 - R.z0) / spacing));
  const ny = R.h > 8 ? 3 : 2;
  const min = [R.x0, 0, R.z0], max = [R.x1, R.h, R.z1];
  const pos = [];
  for (let iz = 0; iz < nz; iz++) {
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        pos.push(new THREE.Vector3(
          R.x0 + ((ix + 0.5) / nx) * (R.x1 - R.x0),
          ((iy + 0.5) / ny) * R.h,
          R.z0 + ((iz + 0.5) / nz) * (R.z1 - R.z0),
        ));
      }
    }
  }
  return { min, max, res: [nx, ny, nz], pos };
}

// Capture one probe: a small cube map at `at`, projected onto the harmonics.
let cube = null;
export async function captureSH(renderer, scene, at, size = 16) {
  if (!cube || cube.rt.width !== size) {
    const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
    cube = { rt, cam: new THREE.CubeCamera(0.05, 80, rt) };
  }
  cube.cam.position.copy(at);
  cube.cam.updateMatrixWorld(true);
  cube.cam.update(renderer, scene);
  const probe = await LightProbeGenerator.fromCubeRenderTarget(renderer, cube.rt);
  const out = new Array(27);
  probe.sh.coefficients.forEach((c, i) => { out[i * 3] = c.x; out[i * 3 + 1] = c.y; out[i * 3 + 2] = c.z; });
  return out;
}
