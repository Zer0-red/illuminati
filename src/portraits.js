// Ancestral portraits. Each sitter is one of the château's own masked
// figures, posed in three-quarter view under a single warm key light in
// the manner of the old masters, rendered once at load, then turned into
// paint: a Kuwahara filter for the brushwork, a few loaded strokes, a
// linen weave, an amber varnish and craquelure.
import * as THREE from 'three';
import { createCharacter } from './characters.js';
import { portraitGround, ageCanvas, portraitTexture } from './textures.js';
import { portraitMaterials, materials } from './materials.js';
import { mulberry32 } from './util.js';

const W = 512, H = 680, SS = 2; // output size and supersampling

function sitter(opts) {
  const r = mulberry32(opts.seed * 7 + 1);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const hex = (c, d) => (c ? new THREE.Color(c).getHex() : d);
  const robe = hex(opts.coat, 0x111116);
  if (opts.long) {
    return {
      build: 'gown', robe, headwear: 'none', hair: hex(opts.hair, 0x2a1a10), skin: 0xe6cfba,
      mask: opts.masked ? 'feather' : pick(['colombina', 'feather', 'colombina']),
    };
  }
  const wig = !!opts.wig;
  return {
    build: 'coat', arms: false, robe,
    headwear: wig ? 'none' : pick(['tricorn', 'none']),
    hair: hex(opts.hair, 0x2a1a10),
    skin: 0xdcbca2,
    mask: opts.masked ? 'gold' : pick(wig ? ['silver', 'volto', 'bauta', 'silver'] : ['bauta', 'silver', 'gold']),
  };
}

// A ribbon of an order worn across the chest, laid onto the coat by
// casting rays at it from the front.
function sash(char, color) {
  const ray = new THREE.Raycaster();
  const targets = [];
  char.body.traverse((o) => { if (o.isMesh) targets.push(o); });
  char.root.updateMatrixWorld(true);
  const pos = [], idx = [];
  const N = 24, half = 0.038;
  const a = new THREE.Vector2(0.105, 1.43), b = new THREE.Vector2(-0.17, 1.04);
  const dir = b.clone().sub(a).normalize();
  const side = new THREE.Vector2(-dir.y, dir.x);
  let ok = 0;
  for (let i = 0; i <= N; i++) {
    const p = a.clone().lerp(b, i / N);
    for (const s of [-1, 1]) {
      const q = p.clone().addScaledVector(side, s * half);
      ray.set(new THREE.Vector3(q.x, q.y, 1), new THREE.Vector3(0, 0, -1));
      const hit = ray.intersectObjects(targets, false)[0];
      const z = hit ? hit.point.z + 0.007 : 0.13;
      if (hit) ok++;
      pos.push(q.x, q.y, z);
    }
    if (i < N) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  if (ok < N) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(color), roughness: 0.38, sheen: 1, sheenColor: new THREE.Color(color).multiplyScalar(2.2), sheenRoughness: 0.3, side: THREE.DoubleSide });
  return new THREE.Mesh(g, mat);
}

// The star of an order on the left breast.
function star(char) {
  const ray = new THREE.Raycaster();
  const targets = [];
  char.body.traverse((o) => { if (o.isMesh) targets.push(o); });
  ray.set(new THREE.Vector3(-0.085, 1.3, 1), new THREE.Vector3(0, 0, -1));
  const hit = ray.intersectObjects(targets, false)[0];
  if (!hit) return null;
  const s = new THREE.Shape();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const rr = i % 2 ? 0.014 : (i % 4 ? 0.03 : 0.036);
    s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * rr, Math.cos(a) * rr);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.0015, bevelSegments: 1 });
  const m = new THREE.Mesh(g, materials().gold);
  m.position.copy(hit.point).add(new THREE.Vector3(0, 0, 0.002));
  const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8).scale(1, 1, 0.5), new THREE.MeshPhysicalMaterial({ color: 0x7a0a10, roughness: 0.1, clearcoat: 1 }));
  jewel.position.set(0, 0, 0.007);
  m.add(jewel);
  return m;
}

// Powdered side-curls for a wigged sitter: two rolls above each ear.
function wigRolls(char) {
  let hairMat = null;
  char.head.traverse((o) => { if (o.isMesh && o.material && o.material.anisotropy > 0) hairMat = o.material; });
  if (!hairMat) return;
  const roll = new THREE.CylinderGeometry(0.019, 0.019, 0.075, 18, 1);
  roll.rotateX(Math.PI / 2);
  const cap = new THREE.SphereGeometry(0.019, 16, 10);
  for (const s of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(roll, hairMat));
      for (const e of [-1, 1]) {
        const c = new THREE.Mesh(cap, hairMat);
        c.position.z = e * 0.0375;
        g.add(c);
      }
      g.position.set(s * (0.086 + k * 0.004), 0.012 - k * 0.036, -0.022);
      g.rotation.y = s * 0.12;
      char.head.add(g);
    }
  }
}

function stage(opts, env) {
  const scene = new THREE.Scene();
  scene.environment = env || null;
  scene.environmentIntensity = 0.07;
  const char = createCharacter(sitter(opts));
  char.root.updateMatrixWorld(true);
  // dress the sitter before turning them, while the coat faces the rays
  if (opts.sash && !opts.long) {
    const sh = sash(char, opts.sash);
    if (sh) char.root.add(sh);
  }
  if ((opts.sash || opts.motif) && !opts.long) {
    const st = star(char);
    if (st) char.root.add(st);
  }
  if (opts.wig) wigRolls(char);
  const rr = mulberry32(opts.seed * 13 + 5);
  const turn = (rr() < 0.5 ? 1 : -1) * (0.42 + rr() * 0.14);
  char.root.rotation.y = turn;
  char.head.rotation.y = -turn * 0.35;
  char.head.rotation.x = 0.04;
  scene.add(char.root);
  char.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  // A single warm key high to one side, as from a tall window, so half the
  // face falls into shadow; a whisper of cool fill; a rim to lift the
  // silhouette off the dark ground.
  const ks = turn > 0 ? -1 : 1;
  const key = new THREE.SpotLight(0xffe2bc, 30, 0, 0.42, 0.7, 2);
  key.position.set(ks * 1.7, 2.45, 1.15);
  key.target.position.set(0, 1.45, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.01;
  key.shadow.radius = 3;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 6;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0x8090b0, 0.22);
  fill.position.set(-ks * 2, 1.4, 1.8);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffc890, 0.8);
  rim.position.set(-ks * 1.4, 2.4, -2.2);
  scene.add(rim);
  scene.add(new THREE.HemisphereLight(0x2a1e14, 0x080503, 0.05));
  const camera = new THREE.PerspectiveCamera(17, W / H, 0.1, 20);
  const gown = opts.long;
  const hat = sitter(opts).headwear === 'tricorn';
  camera.position.set(0, gown ? 1.5 : 1.56, gown ? 2.6 : 2.5);
  camera.lookAt(0, gown ? 1.45 : hat ? 1.52 : 1.5, 0);
  // the sitter's eyes on the painter, and so on whoever stands before it
  char.gaze = camera.position.clone();
  return { scene, camera };
}

const toSRGB = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
// A gentle filmic shoulder.
const tone = (x) => {
  x *= 1.15;
  return (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
};

// Kuwahara: each pixel takes the mean of whichever of its four neighbouring
// windows is the most uniform. Flat patches with crisp edges, like paint.
function kuwahara(src, w, h, rad) {
  const S = (w + 1) * (h + 1);
  const sr = new Float64Array(S), sg = new Float64Array(S), sb = new Float64Array(S), sl = new Float64Array(S), sl2 = new Float64Array(S);
  for (let y = 0; y < h; y++) {
    let ar = 0, ag = 0, ab = 0, al = 0, al2 = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const R = src[i], G = src[i + 1], B = src[i + 2];
      const L = R * 0.3 + G * 0.59 + B * 0.11;
      ar += R; ag += G; ab += B; al += L; al2 += L * L;
      const o = (y + 1) * (w + 1) + x + 1, u = y * (w + 1) + x + 1;
      sr[o] = sr[u] + ar; sg[o] = sg[u] + ag; sb[o] = sb[u] + ab; sl[o] = sl[u] + al; sl2[o] = sl2[u] + al2;
    }
  }
  const box = (arr, x0, y0, x1, y1) => arr[y1 * (w + 1) + x1] - arr[y0 * (w + 1) + x1] - arr[y1 * (w + 1) + x0] + arr[y0 * (w + 1) + x0];
  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let best = Infinity, br = 0, bg = 0, bb = 0;
      for (let q = 0; q < 4; q++) {
        const x0 = Math.max(0, q & 1 ? x : x - rad), x1 = Math.min(w, (q & 1 ? x + rad : x) + 1);
        const y0 = Math.max(0, q & 2 ? y : y - rad), y1 = Math.min(h, (q & 2 ? y + rad : y) + 1);
        const n = (x1 - x0) * (y1 - y0);
        const m = box(sl, x0, y0, x1, y1) / n;
        const v = box(sl2, x0, y0, x1, y1) / n - m * m;
        if (v < best) {
          best = v;
          br = box(sr, x0, y0, x1, y1) / n; bg = box(sg, x0, y0, x1, y1) / n; bb = box(sb, x0, y0, x1, y1) / n;
        }
      }
      const i = (y * w + x) * 4;
      out[i] = br; out[i + 1] = bg; out[i + 2] = bb; out[i + 3] = 255;
    }
  }
  return out;
}

let target = null;

function renderSitter(renderer, opts, env) {
  const { scene, camera } = stage(opts, env);
  if (!target) target = new THREE.WebGLRenderTarget(W * SS, H * SS, { type: THREE.HalfFloatType, depthBuffer: true });
  const prevTarget = renderer.getRenderTarget();
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const prevShadow = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = true;
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  const raw = new Uint16Array(W * SS * H * SS * 4);
  renderer.readRenderTargetPixels(target, 0, 0, W * SS, H * SS, raw);
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClear, prevAlpha);
  renderer.shadowMap.enabled = prevShadow;
  return raw;
}

export function paintPortrait(renderer, opts, env) {
  const raw = renderSitter(renderer, opts, env);
  const ground = portraitGround(opts, W, H);
  const ctx = ground.getContext('2d');
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const half = THREE.DataUtils.fromHalfFloat;
  const RW = W * SS;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          // render targets read bottom-up
          const i = (((H - 1 - y) * SS + sy) * RW + x * SS + sx) * 4;
          r += half(raw[i]); g += half(raw[i + 1]); b += half(raw[i + 2]); a += half(raw[i + 3]);
        }
      }
      const n = SS * SS;
      a = Math.min(1, a / n);
      if (a <= 0.001) continue;
      r /= n * a; g /= n * a; b /= n * a;
      const o = (y * W + x) * 4;
      // warm the shadows a touch, as an umber underpainting would
      const R = toSRGB(tone(r * 1.02 + 0.004)) * 255, G = toSRGB(tone(g * 0.98 + 0.002)) * 255, B = toSRGB(tone(b * 0.9)) * 255;
      d[o] = d[o] * (1 - a) + R * a;
      d[o + 1] = d[o + 1] * (1 - a) + G * a;
      d[o + 2] = d[o + 2] * (1 - a) + B * a;
    }
  }
  if (opts.raw) { ctx.putImageData(img, 0, 0); return portraitTexture(ground); }
  const k = kuwahara(d, W, H, 2);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i] * 0.35 + k[i] * 0.65; d[i + 1] = d[i + 1] * 0.35 + k[i + 1] * 0.65; d[i + 2] = d[i + 2] * 0.35 + k[i + 2] * 0.65;
  }
  ctx.putImageData(img, 0, 0);
  // Loaded brushstrokes that pick up the paint beneath them, following
  // a slow swirl, finer where the light falls on the sitter.
  const r = mulberry32(opts.seed + 5);
  const src = ctx.getImageData(0, 0, W, H).data;
  ctx.lineCap = 'round';
  for (let n = 0; n < 6000; n++) {
    const x = r() * W, y = r() * H;
    const i = ((y | 0) * W + (x | 0)) * 4;
    const lum = src[i] * 0.3 + src[i + 1] * 0.59 + src[i + 2] * 0.11;
    const len = lum > 90 ? 2 + r() * 2 : 3 + r() * 6;
    const ang = Math.sin(x * 0.011 + opts.seed) * 1.3 + Math.cos(y * 0.009) * 0.9;
    ctx.strokeStyle = `rgba(${src[i]},${src[i + 1]},${src[i + 2]},0.22)`;
    ctx.lineWidth = lum > 90 ? 1 + r() * 0.8 : 1.5 + r() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }
  ageCanvas(ctx, W, H, opts.seed);
  return portraitTexture(ground);
}

// Paint the next unpainted portrait hung in the château; false when done.
// Called once a frame so the work never stalls a single frame for long.
export function paintNext(renderer, env) {
  const mat = portraitMaterials().find((m) => m.userData.portrait && !m.userData.painted);
  if (!mat) {
    if (target) {
      target.dispose();
      target = null;
    }
    return false;
  }
  mat.userData.painted = true;
  try {
    const tex = paintPortrait(renderer, mat.userData.portrait, env);
    mat.map.dispose();
    mat.map = tex;
    mat.emissiveMap = tex;
    mat.needsUpdate = true;
  } catch (e) {
    console.warn('portrait', mat.userData.portrait.seed, e);
  }
  return true;
}
