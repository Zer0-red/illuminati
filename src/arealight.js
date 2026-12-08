// Lights with a size. Every lamp in the castle is a flame or a cluster of
// them: a candle's two centimetres, a sconce's few candles, a chandelier's
// crown, a hearth's whole bed of fire. Drawn as points, a polished surface
// close to one shows a pin of white the bloom swells into an orb (the
// coffee table's varnish and the parquet in front of the study hearth).
//
// Each point and spot light carries its source's radius, and the specular
// lobe it lights is widened by the angle that radius subtends from the
// shaded point (the roughness-widening form of a sphere light: alpha' =
// alpha + R / 2d). Close to a large fire the highlight spreads into a soft
// glow of the right size; far from a candle it stays a sharp glint.
//
// three.js gives lights no size, so the radius rides in the decay
// exponent's far decimals (decay = 2 + R / 1000): the falloff it changes is
// less than a part in a thousand over the castle's distances, and it needs
// no uniforms of its own in every material. Import this before anything
// that copies the lighting chunks (the skin and hair shaders do).
import * as THREE from 'three';

export const SIZE_SCALE = 1000;
export const lightDecay = (radius) => 2 + Math.max(0, radius) / SIZE_SCALE;

const C = THREE.ShaderChunk;
const swap = (src, from, to) => {
  if (!src.includes(from)) throw new Error('arealight: chunk changed: ' + from.slice(0, 60));
  return src.replace(from, to);
};

C.lights_pars_begin += '\nfloat srcSpread = 0.0;\n';

const spread = (light) => `srcSpread = max( ${light}.decay - 2.0, 0.0 ) * ${(SIZE_SCALE / 2).toFixed(1)} / max( length( ${light}.position - geometryPosition ), 0.05 );`;
C.lights_fragment_begin = swap(C.lights_fragment_begin,
  'getPointLightInfo( pointLight, geometryPosition, directLight );',
  'getPointLightInfo( pointLight, geometryPosition, directLight );\n\t\t' + spread('pointLight'));
C.lights_fragment_begin = swap(C.lights_fragment_begin,
  'getSpotLightInfo( spotLight, geometryPosition, directLight );',
  'getSpotLightInfo( spotLight, geometryPosition, directLight );\n\t\t' + spread('spotLight'));
C.lights_fragment_begin = swap(C.lights_fragment_begin,
  'getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight );\n\t\tsrcSpread = 0.0;');

C.lights_physical_pars_fragment = swap(C.lights_physical_pars_fragment,
  'vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );',
  `PhysicalMaterial srcMat = material;
	srcMat.roughness = sqrt( min( 1.0, pow2( material.roughness ) + srcSpread ) );
	vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, srcMat );`);
C.lights_physical_pars_fragment = swap(C.lights_physical_pars_fragment,
  'clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );',
  `PhysicalMaterial ccMat = material;
		ccMat.clearcoatRoughness = sqrt( min( 1.0, pow2( material.clearcoatRoughness ) + srcSpread ) );
		clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, ccMat );`);

// Lamps that light only their own room. The pooled point lights throw no
// shadows, so a lamp near a wall lit whatever stood on the far side of it:
// a ballroom sconce a stride behind the foyer wall laid a hot streak of
// gloss along the foyer console's polished top, and a figure there was lit
// from inside the wall. Each point light carries the box of its source's
// room (x0, z0, x1, z1, in the world's plan; its slot in the pool is its
// index here, the pool being the scene's only point lights, added in
// order), and its light dies out a short way past the walls, a little
// spilling through a doorway. Shared by every lit material.
export const POINT_ROOM_MAX = 8;
export const pointRoom = new Float32Array(POINT_ROOM_MAX * 4);
for (let i = 0; i < POINT_ROOM_MAX; i++) pointRoom.set([-1e4, -1e4, 1e4, 1e4], i * 4);
C.lights_pars_begin += `
#define POINT_ROOM_MAX ${POINT_ROOM_MAX}
uniform vec4 pointLightRoom[ POINT_ROOM_MAX ];
float pointRoomClip( const in vec4 bx, const in vec3 viewPos ) {
	vec3 wp = ( viewPos - viewMatrix[ 3 ].xyz ) * mat3( viewMatrix );
	float past = max( max( bx.x - wp.x, wp.x - bx.z ), max( bx.y - wp.z, wp.z - bx.w ) );
	return 1.0 - smoothstep( 0.0, 0.35, past );
}
`;
C.lights_fragment_begin = swap(C.lights_fragment_begin,
  'getPointLightInfo( pointLight, geometryPosition, directLight );',
  `getPointLightInfo( pointLight, geometryPosition, directLight );
		#if UNROLLED_LOOP_INDEX < POINT_ROOM_MAX
		directLight.color *= pointRoomClip( pointLightRoom[ i ], geometryPosition );
		#endif`);
for (const id of ['standard', 'physical', 'lambert', 'phong', 'toon']) {
  if (THREE.ShaderLib[id]) THREE.ShaderLib[id].uniforms.pointLightRoom = { value: pointRoom };
}
