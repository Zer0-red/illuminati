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
    this.target = new THREE.WebGLRenderTarget(16, 16, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: true,
    });
    this.camera = new THREE.PerspectiveCamera();
    this.camera.matrixAutoUpdate = true;
    this.uniforms = {
      tReflect: { value: this.target.texture },
      uReflMatrix: { value: new THREE.Matrix4() },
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
  uniform sampler2D tReflect;
  uniform float uReflOn;
  uniform vec2 uReflTexel;
  uniform float uReflGain;
  uniform float uReflBlur;
  varying vec4 vReflCoord;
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
    float lod = clamp( log2( 1.0 + material.roughness * uReflBlur ), 0.0, 7.0 );
    vec2 o = uReflTexel * exp2( lod ) * 0.7;
    vec4 rc = textureLod( tReflect, ruv + vec2( o.x, o.y * 0.3 ), lod ) + textureLod( tReflect, ruv - vec2( o.x, o.y * 0.3 ), lod )
            + textureLod( tReflect, ruv + vec2( -o.x * 0.3, o.y ), lod ) + textureLod( tReflect, ruv + vec2( o.x * 0.3, -o.y ), lod );
    rc *= 0.25;
    vec2 edge = smoothstep( vec2( 0.0 ), vec2( 0.04 ), ruv ) * ( 1.0 - smoothstep( vec2( 0.96 ), vec2( 1.0 ), ruv ) );
    float a = clamp( rc.a, 0.0, 1.0 ) * edge.x * edge.y;
    // polish: lift the mirror where Fresnel alone would lose it under the
    // diffuse, easing off toward grazing angles where it is strong already
    float nv = saturate( dot( normal, geometryViewDir ) );
    float gain = mix( uReflGain, 1.0, pow( 1.0 - nv, 3.0 ) );
    // ...but only the dim: the polish that brings up the room's shadows
    // would turn every white mask and glove into a lamp on the floor
    vec3 refl = rc.rgb / max( rc.a, 1e-3 );
    refl /= 1.0 + dot( refl, vec3( 0.2126, 0.7152, 0.0722 ) ) * 0.8 * ( gain - 1.0 ) / max( uReflGain - 1.0, 1.0 );
    radiance = mix( radiance, refl * gain, a );
  }
  #endif
`;
