// Planar reflections for the polished floors. Every floor in the château
// lies on y = 0, so one mirrored render a frame serves them all: the scene
// is drawn from the camera reflected through the floor (with an oblique near
// plane, so nothing beneath the floor leaks in) into a half-resolution
// target with a full mip chain. The floor shaders (probes.js) read it back
// through the same projection, ripple it by their normal maps, blur it by
// their roughness, and hand it to the lighting as the indirect specular, so
// the Fresnel of the material decides how much of it shows: little looking
// down at your feet, a mirror of candles and gowns across the room.
import * as THREE from 'three';

const _plane = new THREE.Plane();
const _clip = new THREE.Vector4();
const _q = new THREE.Vector4();
const _rot = new THREE.Matrix4();
const _look = new THREE.Vector3();
const _cam = new THREE.Vector3();
const N = new THREE.Vector3(0, 1, 0);
// 1 while the mirrored scene is drawn, for shaders that must tone themselves down in it
export const MIRROR_PASS = { value: 0 };

export class FloorReflection {
  constructor(renderer) {
    this.renderer = renderer;
    // the mirrored scene's depth, kept so each floor pixel knows how far
    // its reflected ray runs on past the floor to what it shows
    this.depth = new THREE.DepthTexture(16, 16);
    this.depth.minFilter = this.depth.magFilter = THREE.NearestFilter;
    this.target = new THREE.WebGLRenderTarget(16, 16, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: true,
      depthTexture: this.depth,
    });
    this.camera = new THREE.PerspectiveCamera();
    this.camera.matrixAutoUpdate = true;
    this.uniforms = {
      tReflect: { value: this.target.texture },
      tReflDepth: { value: this.depth },
      uReflMatrix: { value: new THREE.Matrix4() },
      uReflInv: { value: new THREE.Matrix4() }, // mirror NDC to world
      uReflOn: { value: 0 },
      uReflTexel: { value: new THREE.Vector2(1 / 16, 1 / 16) },
    };
    this.enabled = true;
    this.receivers = []; // the floor meshes themselves, never in their own reflection
    this.hidden = []; // anything else to leave out (dust, volumetric cards)
    this.scale = 0.5;
  }

  setSize(w, h) {
    const W = Math.max(16, Math.round(w * this.scale)), H = Math.max(16, Math.round(h * this.scale));
    this.target.setSize(W, H);
    this.uniforms.uReflTexel.value.set(1 / W, 1 / H);
  }

  render(scene, camera) {
    const u = this.uniforms;
    if (!this.enabled || camera.position.y <= 0.02) {
      u.uReflOn.value = 0;
      return;
    }
    u.uReflOn.value = 1;
    const rc = this.camera;
    camera.updateMatrixWorld();
    _cam.setFromMatrixPosition(camera.matrixWorld);
    // the eye, and where it looks, reflected through y = 0
    rc.position.set(_cam.x, -_cam.y, _cam.z);
    _rot.extractRotation(camera.matrixWorld);
    _look.set(0, 0, -1).applyMatrix4(_rot).add(_cam);
    _look.y = -_look.y;
    rc.up.set(0, 1, 0).applyMatrix4(_rot).reflect(N);
    rc.lookAt(_look);
    rc.far = camera.far;
    rc.updateMatrixWorld();
    rc.projectionMatrix.copy(camera.projectionMatrix);
    rc.projectionMatrixInverse.copy(camera.projectionMatrixInverse);

    u.uReflMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);

    // oblique near plane on the floor (Lengyel)
    _plane.setFromNormalAndCoplanarPoint(N, new THREE.Vector3(0, 0.0, 0)).applyMatrix4(rc.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const p = rc.projectionMatrix.elements;
    _q.set((Math.sign(_clip.x) + p[8]) / p[0], (Math.sign(_clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    _clip.multiplyScalar(2 / _clip.dot(_q));
    p[2] = _clip.x;
    p[6] = _clip.y;
    p[10] = _clip.z + 1;
    p[14] = _clip.w;
    u.uReflInv.value.copy(rc.projectionMatrix).invert().premultiply(rc.matrixWorld);

    const r = this.renderer;
    const was = [];
    for (const o of this.receivers) { was.push(o.visible); o.visible = false; }
    for (const o of this.hidden) { was.push(o.visible); o.visible = false; }
    const shadowAuto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    const prevTarget = r.getRenderTarget();
    const prevClear = r.getClearAlpha();
    r.getClearColor(_c);
    r.setClearColor(0x000000, 0);
    const bg = scene.background;
    scene.background = null; // where the mirror sees nothing, the probe shows through
    r.setRenderTarget(this.target);
    r.clear();
    MIRROR_PASS.value = 1;
    r.render(scene, rc);
    MIRROR_PASS.value = 0;
    scene.background = bg;
    r.setRenderTarget(prevTarget);
    r.setClearColor(_c, prevClear);
    r.shadowMap.autoUpdate = shadowAuto;
    let i = 0;
    for (const o of this.receivers) o.visible = was[i++];
    for (const o of this.hidden) o.visible = was[i++];
  }
}
const _c = new THREE.Color();

// GLSL, spliced into a floor material by probes.js.
export const PLANAR_VERT = /* glsl */ `
  vReflCoord = uReflMatrix * vec4( vProbeWorld, 1.0 );
`;

export const PLANAR_PARS = /* glsl */ `
  uniform sampler2D tReflect, tReflDepth;
  uniform mat4 uReflInv;
  uniform float uReflOn;
  uniform vec2 uReflTexel;
  uniform float uReflGain;
  uniform float uReflBlur;
  uniform float uTileGrid;
  varying vec4 vReflCoord;
  #ifdef FLOOR_TILES
  uniform sampler2D tVeinW, tVeinB, tRoughW, tRoughB;
  uniform vec3 uTintW, uTintB;
  #endif
  float gFloorWear = 0.0, gJoint = 0.0;
  vec2 gTileTilt = vec2( 0.0 );
  float fwHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float fwNoise( vec2 p ) {
    vec2 i = floor( p ), f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( fwHash( i ), fwHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( fwHash( i + vec2( 0.0, 1.0 ) ), fwHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
  }
  // How far the polish has gone at a point of the floor (metres): hazy
  // patches a metre or two across where it has dulled, and smears a hand's
  // breadth long where shoes have scuffed it, swept round as dancers turn.
  float floorWear( vec2 p ) {
    float haze = smoothstep( 0.42, 0.8, fwNoise( p * 0.45 ) * 0.65 + fwNoise( p * 1.3 + 4.0 ) * 0.35 );
    vec2 q = p + vec2( fwNoise( p * 0.7 ), fwNoise( p * 0.7 + 7.0 ) ) * 2.0;
    float smear = smoothstep( 0.62, 0.9, fwNoise( q * vec2( 3.0, 8.0 ) ) * 0.6 + fwNoise( q * 7.0 ) * 0.4 );
    return clamp( haze * 0.7 + smear * 0.55, 0.0, 1.0 );
  }
`;

// The floor's own surface, once its roughness is read: the uneven polish,
// and on a tiled floor (uTileGrid squares to a unit of the map's UVs) the
// joints between the squares, never quite flush, each square a hair out
// of level with its neighbours.
export const PLANAR_SURF = /* glsl */ `
  #if defined( FLOOR_TILES ) && defined( USE_MAP )
  {
    // Laid square by square from real blocks, not stamped from one tile:
    // each square is its own cut of statuary white or Nero (which, the
    // checker map at its centre says), turned any of four ways, a shade
    // warmer or cooler, paler or deeper, and polished a little more or
    // less than its neighbours; now and then a square cut from another
    // block has gone the yellow of old ivory.
    vec2 sq = vMapUv * uTileGrid, id = floor( sq );
    vec4 h = vec4( fwHash( id + 0.37 ), fwHash( id + 5.21 ), fwHash( id + 9.83 ), fwHash( id + 13.9 ) );
    vec4 h2 = vec4( fwHash( id + 21.4 ), fwHash( id + 27.7 ), fwHash( id + 31.3 ), fwHash( id + 41.9 ) );
    bool blk = dot( textureLod( map, ( id + 0.5 ) / uTileGrid, 3.0 ).rgb, vec3( 0.333 ) ) < 0.3;
    float k = floor( h.x * 4.0 );
    mat2 R = k < 1.0 ? mat2( 1.0, 0.0, 0.0, 1.0 ) : k < 2.0 ? mat2( 0.0, 1.0, -1.0, 0.0 ) : k < 3.0 ? mat2( -1.0, 0.0, 0.0, -1.0 ) : mat2( 0.0, -1.0, 1.0, 0.0 );
    const float SC = 0.34;
    vec2 vuv = R * ( fract( sq ) - 0.5 ) * SC + h.yz * 4.0;
    vec2 gx = R * dFdx( sq ) * SC, gy = R * dFdy( sq ) * SC;
    vec3 stone; float sr;
    if ( blk ) {
      stone = textureGrad( tVeinB, vuv, gx, gy ).rgb * uTintB * ( 0.72 + 0.56 * h.w );
      sr = textureGrad( tRoughB, vuv, gx, gy ).g;
    } else {
      // the statuary scan's grey veins are faint at this distance: deepen them
      stone = max( mix( vec3( 0.9 ), textureGrad( tVeinW, vuv, gx, gy ).rgb, 2.2 ), 0.0 ) * uTintW * ( 0.86 + 0.18 * h.w ) * mix( vec3( 1.035, 1.0, 0.93 ), vec3( 0.965, 0.985, 1.03 ), h2.x );
      if ( h2.y > 0.9 ) stone *= vec3( 1.0, 0.95, 0.82 );
      sr = textureGrad( tRoughW, vuv, gx, gy ).g;
    }
    // the square is chosen per pixel, so its edge would step: within a
    // pixel of the joint keep the checker map's own filtered edge
    vec2 ed = abs( fract( sq + 0.5 ) - 0.5 );
    float dj = min( ed.x, ed.y ), inner = smoothstep( 0.5, 1.5, dj / max( fwidth( dj ), 1e-5 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, diffuse * stone, inner );
    roughnessFactor = mix( roughnessFactor, roughness * sr * ( 0.82 + 0.4 * h2.z ), inner );
  }
  #endif
  gFloorWear = floorWear( vProbeWorld.xz );
  roughnessFactor = roughnessFactor * ( 0.8 + 0.6 * gFloorWear ) + 0.03 * gFloorWear;
  #ifdef USE_MAP
  if ( uTileGrid > 0.0 ) {
    vec2 sq = vMapUv * uTileGrid;
    vec2 id = floor( sq );
    gTileTilt = vec2( fwHash( id + 3.1 ), fwHash( id + 17.7 ) ) - 0.5;
    vec2 dd = abs( fract( sq + 0.5 ) - 0.5 );
    float dj = min( dd.x, dd.y );
    // a joint a millimetre or so wide, faded by its share of the pixel
    // when it is narrower than one
    float w = 0.0016, px = max( fwidth( dj ), 1e-5 ), hw = max( w, 0.5 * px );
    gJoint = ( 1.0 - smoothstep( hw - 0.5 * px, hw + 0.5 * px, dj ) ) * min( 1.0, 2.0 * w / px );
    diffuseColor.rgb *= 1.0 - 0.5 * gJoint;
    roughnessFactor = mix( roughnessFactor, 0.8, gJoint );
  }
  #endif
`;

export const PLANAR_TILT = /* glsl */ `
  #ifdef USE_MAP
  if ( uTileGrid > 0.0 ) normal = normalize( normal + mat3( viewMatrix ) * vec3( gTileTilt.x, 0.0, gTileTilt.y ) * 0.008 );
  #endif
`;

// After the probe's radiance is in: replace it with the mirrored scene
// where the mirror saw something.
export const PLANAR_FRAG = /* glsl */ `
  #if defined( RE_IndirectSpecular )
  if ( uReflOn > 0.5 ) {
    vec2 ruv = vReflCoord.xy / vReflCoord.w;
    // ripple by the relief of the tiles and boards
    vec3 wn = inverseTransformDirection( normal, viewMatrix );
    ruv += wn.xz * 0.06;
    // each square of a tiled floor throws the room back a little askew
    ruv += gTileTilt * 0.006;
    // Polish blurs a reflection by how far the ray runs on past the floor
    // to what it shows, against how far it came: a gown's hem is sharp
    // where it stands on the marble, its shoulders soften, the far wall
    // and its candles are a haze, as on real stone.
    float zr = texture( tReflDepth, ruv ).r;
    vec4 rw = uReflInv * vec4( vec3( ruv, zr ) * 2.0 - 1.0, 1.0 );
    float after = zr < 1.0 ? distance( rw.xyz / rw.w, vProbeWorld ) : 40.0;
    float spread = after / ( length( vViewPosition ) + after );
    float lod = clamp( log2( 1.0 + material.roughness * uReflBlur * ( 0.15 + 4.5 * spread ) ), 0.0, 7.0 );
    vec2 o = uReflTexel * exp2( lod ) * 0.7;
    vec4 rc = textureLod( tReflect, ruv + vec2( o.x, o.y * 0.3 ), lod ) + textureLod( tReflect, ruv - vec2( o.x, o.y * 0.3 ), lod )
            + textureLod( tReflect, ruv + vec2( -o.x * 0.3, o.y ), lod ) + textureLod( tReflect, ruv + vec2( o.x * 0.3, -o.y ), lod );
    rc *= 0.25;
    vec2 edge = smoothstep( vec2( 0.0 ), vec2( 0.04 ), ruv ) * ( 1.0 - smoothstep( vec2( 0.96 ), vec2( 1.0 ), ruv ) );
    float a = clamp( rc.a, 0.0, 1.0 ) * edge.x * edge.y * ( 1.0 - gJoint ) * ( 1.0 - 0.2 * gFloorWear );
    // polish: lift the mirror where Fresnel alone would lose it under the
    // diffuse, easing off toward grazing angles where it is strong already
    float nv = saturate( dot( normal, geometryViewDir ) );
    float gain = mix( uReflGain, 1.0, pow( 1.0 - nv, 3.0 ) );
    // ...and less on the pale squares: under a white marble's own bright
    // diffuse the true reflection is a faint sheen, and lifted as on the
    // black it tinted the whole square the colour of the gown above it
    // (the black squares keep the polish: the depth there is the marble's)
    float pale = smoothstep( 0.12, 0.5, dot( material.diffuseColor, vec3( 0.2126, 0.7152, 0.0722 ) ) );
    gain = mix( gain, 1.0 + ( gain - 1.0 ) * 0.22, pale );
    // ...and never past what polished stone gives back: the lift is for
    // looking down, where Fresnel alone loses the mirror, and carried on
    // to the middle distance it made the black squares a better mirror
    // than glass, each gown standing on its own image at full strength
    float F = 0.04 + 0.96 * pow( 1.0 - nv, 5.0 );
    gain = max( 1.0, min( gain, mix( 0.7, 0.28, pale ) / F ) );
    // ...but only the dim: the polish that brings up the room's shadows
    // would turn every white mask and glove into a lamp on the floor
    vec3 refl = rc.rgb / max( rc.a, 1e-3 );
    refl /= 1.0 + dot( refl, vec3( 0.2126, 0.7152, 0.0722 ) ) * 0.8 * ( gain - 1.0 ) / max( uReflGain - 1.0, 1.0 );
    radiance = mix( radiance, refl * gain, a );
  }
  #endif
`;
