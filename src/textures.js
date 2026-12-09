// Procedurally painted canvas textures. No image assets are shipped.
import * as THREE from 'three';
import { mulberry32 } from './util.js';
import { weaveRug, rugSize, RUG_PALETTES, wrapNoise, hex3 } from './rugweave.js';

const cache = new Map();

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finish(c, { srgb = true, repeat = 1, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

function grain(ctx, w, h, amount, seed = 1) {
  const r = mulberry32(seed);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

// Creases at the scale of a hand's breadth, the ones no weave map carries:
// long folds wandering down the fall of the cloth (v), crossed here and
// there by the shallow diagonal drag of the weight hanging from them, and
// slackening in patches. One tile spans a base UV unit, ~0.4 m on the robes.
export function creaseNormal() {
  return cached('creases', () => {
    const S = 256, TAU = Math.PI * 2;
    const c = canvas(S);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const img = ctx.createImageData(S, S);
    const fold = (f, k) => Math.sign(f) * Math.pow(Math.abs(f), k);
    for (let j = 0; j < S; j++) {
      const v = j / S;
      for (let i = 0; i < S; i++) {
        const u = i / S;
        // integer frequencies throughout, so the tile wraps
        const f1 = Math.sin(TAU * 5 * u + 1.4 * Math.sin(TAU * (v + 0.3)) + 0.8 * Math.sin(TAU * (2 * v + u) + 0.6));
        const f2 = Math.sin(TAU * (9 * u - v) + 2.1 * Math.sin(TAU * 2 * v + 1.0) + 0.5 * Math.sin(TAU * 3 * u));
        const f3 = Math.sin(TAU * (3 * u + 2 * v) + 1.2 * Math.sin(TAU * (u - 3 * v) + 2.0));
        const f4 = Math.sin(TAU * (13 * u + 2 * v) + 2.4 * Math.sin(TAU * (3 * v + 2 * u) + 0.4));
        const env = 0.55 + 0.45 * Math.sin(TAU * (u + 2 * v) + 1.7 * Math.sin(TAU * (2 * u - v)));
        // round on the ridges, pinched in the valleys
        let h = 0.5 * fold(f1, 0.75) + 0.3 * fold(f2, 0.85) * env + 0.18 * f3 + 0.1 * f4 * (1 - env);
        h -= 0.22 * Math.pow(Math.max(0, -f2), 6) * env;
        const g = Math.max(0, Math.min(255, Math.round(128 + h * 120)));
        const q = (j * S + i) * 4;
        img.data[q] = img.data[q + 1] = img.data[q + 2] = g;
        img.data[q + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const t = heightToNormal(c, 2.2);
    t.generateMipmaps = true;
    return t;
  });
}

// Converts a greyscale height canvas into a tangent-space normal map.
export function heightToNormal(src, strength = 2) {
  const w = src.width, h = src.height;
  const sctx = src.getContext('2d');
  const hd = sctx.getImageData(0, 0, w, h).data;
  const out = canvas(w, h);
  const octx = out.getContext('2d');
  const img = octx.createImageData(w, h);
  const H = (x, y) => hd[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      let nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * w + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return finish(out, { srgb: false });
}

// Veined marble: turbulence (tileable value noise) bent through a sine,
// so the veins wander and branch the way they do in a quarried slab.
export function marbleVeins(base = [201, 193, 179], vein = [92, 80, 70], key = 'veins-white', seed = 11) {
  return cached(key, () => {
    const S = 512, P = 8;
    const r = mulberry32(seed);
    // one lattice wide enough for the finest octave's period (P * 16)
    const lat = new Float32Array(P * 16 * P * 16).map(() => r());
    const noise = (x, y, per) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const L = (a, b) => lat[(((a % per) + per) % per) + (((b % per) + per) % per) * per];
      const a = L(xi, yi), b = L(xi + 1, yi), c = L(xi, yi + 1), d = L(xi + 1, yi + 1);
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
    const fbm = (x, y) => {
      let s = 0, amp = 0.5, f = 1;
      for (let o = 0; o < 5; o++) { s += amp * noise(x * f, y * f, P * f); amp *= 0.5; f *= 2; }
      return s;
    };
    const c = canvas(S), ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = (x / S) * P, v = (y / S) * P;
        const t = fbm(u, v);
        const m = Math.abs(Math.sin((u * 0.9 + v * 0.35) * Math.PI * 0.5 + t * 7.0));
        const fine = Math.abs(Math.sin((u * 2.3 - v * 1.1) * Math.PI + fbm(u + 3.1, v + 1.7) * 9.0));
        const k = Math.pow(1 - m, 9) * 0.9 + Math.pow(1 - fine, 22) * 0.45;
        const cloud = (fbm(u * 0.5 + 9, v * 0.5) - 0.5) * 0.18;
        const i = (y * S + x) * 4;
        for (let ch = 0; ch < 3; ch++) img.data[i + ch] = Math.max(0, Math.min(255, base[ch] * (1 + cloud) + (vein[ch] - base[ch]) * Math.min(1, k)));
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return finish(c);
  });
}

// ---------------------------------------------------------------- floors

export function marbleChecker() {
  return cached('marble', () => {
    const S = 1024, n = 4, cell = S / n;
    const c = canvas(S), ctx = c.getContext('2d');
    const r = mulberry32(7);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dark = (x + y) % 2 === 0;
        ctx.fillStyle = dark ? '#0c0a0b' : '#b9b2a6';
        ctx.fillRect(x * cell, y * cell, cell, cell);
        // veins
        ctx.save();
        ctx.beginPath();
        ctx.rect(x * cell, y * cell, cell, cell);
        ctx.clip();
        for (let v = 0; v < 7; v++) {
          ctx.strokeStyle = dark ? `rgba(120,100,80,${0.08 + r() * 0.12})` : `rgba(60,50,45,${0.06 + r() * 0.14})`;
          ctx.lineWidth = 0.5 + r() * 2.5;
          ctx.beginPath();
          let px = x * cell + r() * cell, py = y * cell + r() * cell;
          ctx.moveTo(px, py);
          for (let k = 0; k < 6; k++) {
            px += (r() - 0.5) * cell * 0.6;
            py += (r() - 0.5) * cell * 0.6;
            ctx.quadraticCurveTo(px + (r() - 0.5) * 60, py + (r() - 0.5) * 60, px, py);
          }
          ctx.stroke();
        }
        // subtle cloudiness
        const g = ctx.createRadialGradient(x * cell + r() * cell, y * cell + r() * cell, 0, x * cell + cell / 2, y * cell + cell / 2, cell);
        g.addColorStop(0, dark ? 'rgba(40,30,30,0.25)' : 'rgba(255,250,240,0.18)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x * cell, y * cell, cell, cell);
        ctx.restore();
        // grout
        ctx.strokeStyle = 'rgba(20,15,10,0.9)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x * cell, y * cell, cell, cell);
      }
    }
    grain(ctx, S, S, 10, 3);
    return finish(c);
  });
}

export function parquet() {
  return cached('parquet', () => {
    const S = 1024;
    const c = canvas(S), ctx = c.getContext('2d');
    const r = mulberry32(11);
    ctx.fillStyle = '#140904';
    ctx.fillRect(0, 0, S, S);
    const ph = 64; // plank width (rows)
    for (let row = 0; row < S / ph; row++) {
      let x = -r() * 256;
      while (x < S) {
        const len = 160 + r() * 200;
        const base = 26 + r() * 20;
        const col = `rgb(${base + 34},${base + 12},${Math.floor(base * 0.35)})`;
        for (const ox of [0, -S, S]) {
          ctx.fillStyle = col;
          ctx.fillRect(x + ox, row * ph, len, ph);
          for (let g = 0; g < 7; g++) {
            ctx.strokeStyle = `rgba(15,6,1,${0.12 + r() * 0.22})`;
            ctx.lineWidth = 1;
            const gy = row * ph + 4 + r() * (ph - 8);
            ctx.beginPath();
            ctx.moveTo(x + ox, gy);
            ctx.bezierCurveTo(x + ox + len * 0.3, gy + (r() - 0.5) * 8, x + ox + len * 0.6, gy + (r() - 0.5) * 8, x + ox + len, gy);
            ctx.stroke();
          }
          ctx.strokeStyle = 'rgba(5,2,0,0.9)';
          ctx.lineWidth = 2;
          ctx.strokeRect(x + ox, row * ph, len, ph);
        }
        x += len;
      }
    }
    grain(ctx, S, S, 14, 5);
    return finish(c);
  });
}

export function stoneFloor() {
  return cached('stonefloor', () => buildStone(1024, 4, 4, 13, ['#2b2622', '#332d28', '#262220', '#3a332c'], true));
}

export function stoneWall() {
  return cached('stonewall', () => buildStone(1024, 8, 5, 17, ['#2e2925', '#38312b', '#2a2521', '#40382f'], false));
}

function buildStone(S, cols, rows, seed, palette, square) {
  const c = canvas(S), ctx = c.getContext('2d');
  const hc = canvas(S), hctx = hc.getContext('2d');
  const r = mulberry32(seed);
  ctx.fillStyle = '#120f0d';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#000';
  hctx.fillRect(0, 0, S, S);
  const bw = S / cols, bh = S / rows;
  for (let y = 0; y < rows; y++) {
    const off = square ? 0 : (y % 2) * bw * 0.5;
    for (let x = -1; x < cols + 1; x++) {
      const px = x * bw + off, py = y * bh;
      ctx.fillStyle = palette[Math.floor(r() * palette.length)];
      ctx.fillRect(px + 3, py + 3, bw - 6, bh - 6);
      const g = ctx.createLinearGradient(px, py, px + bw, py + bh);
      g.addColorStop(0, 'rgba(255,240,220,0.06)');
      g.addColorStop(1, 'rgba(0,0,0,0.25)');
      ctx.fillStyle = g;
      ctx.fillRect(px + 3, py + 3, bw - 6, bh - 6);
      for (let k = 0; k < 40; k++) {
        ctx.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,240,220'},${r() * 0.07})`;
        ctx.beginPath();
        ctx.arc(px + r() * bw, py + r() * bh, 2 + r() * 14, 0, Math.PI * 2);
        ctx.fill();
      }
      hctx.fillStyle = `rgb(${170 + r() * 60},${170 + r() * 60},${170 + r() * 60})`;
      hctx.fillRect(px + 5, py + 5, bw - 10, bh - 10);
    }
  }
  grain(ctx, S, S, 18, seed + 1);
  grain(hctx, S, S, 40, seed + 2);
  const map = finish(c);
  const normal = heightToNormal(hc, 3);
  return { map, normal };
}

// ---------------------------------------------------------------- carpets
// The rugs are woven in rugweave.js, in a worker where there is one: each
// texture shows its ground colour until its pixels come back.
let workers = typeof Worker !== 'undefined';
export function rugTexture(wm, hm, opts = {}) {
  const o = { style: 'crimson', runner: false, seed: 7, ppm: 300, maxPx: 2.6e6, ...opts };
  return cached(`rug-${o.style}-${wm}-${hm}-${o.runner}`, () => {
    const [W, H] = rugSize(wm, hm, o.ppm, o.maxPx);
    const cv = canvas(W, H), cx = cv.getContext('2d');
    cx.fillStyle = RUG_PALETTES[o.style].field;
    cx.fillRect(0, 0, W, H);
    const t = finish(cv, { aniso: 8 });
    t.wrapS = THREE.ClampToEdgeWrapping;
    if (!o.runner) t.wrapT = THREE.ClampToEdgeWrapping;
    const args = { style: o.style, runner: o.runner, seed: o.seed, ppm: o.ppm, maxPx: o.maxPx };
    const apply = ({ data }) => { cx.putImageData(new ImageData(data, W, H), 0, 0); t.needsUpdate = true; };
    if (workers) {
      try {
        const w = new Worker(new URL('./rugworker.js', import.meta.url), { type: 'module' });
        w.onmessage = (e) => { w.terminate(); apply(e.data); };
        w.onerror = () => { w.terminate(); apply(weaveRug(wm, hm, args)); };
        w.postMessage({ wm, hm, args });
        return t;
      } catch (e) {
        workers = false;
      }
    }
    apply(weaveRug(wm, hm, args));
    return t;
  });
}

// Tileable pile: tufts of knots with a lean in the weaving direction.
export function pileNormal() {
  return cached('pile-normal', () => {
    const S = 256, c = canvas(S), x = c.getContext('2d');
    const img = x.createImageData(S, S);
    const r = mulberry32(31);
    const n = wrapNoise(33, 32, 32);
    const knots = new Float32Array(S * S);
    for (let i = 0; i < knots.length; i++) knots[i] = r();
    for (let y = 0; y < S; y++) for (let xx = 0; xx < S; xx++) {
      // knots in a 4px grid, each a little dome, plus a coarser matted noise
      const kx = xx % 4, ky = y % 4;
      const dome = 1 - (Math.abs(kx - 1.5) + Math.abs(ky - 1.5)) / 3;
      const kid = (((y >> 2) * (S >> 2)) + (xx >> 2)) % knots.length;
      const h = 0.45 + 0.25 * dome * (0.6 + 0.4 * knots[kid]) + 0.3 * (n(xx / 8, y / 8) - 0.5);
      const o = (y * S + xx) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.max(0, Math.min(255, h * 255));
      img.data[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    return heightToNormal(c, 2.2);
  });
}

// Cotton warp fringe for the short ends of a rug, cut out with alphaTest.
export function fringe() {
  return cached('fringe', () => {
    const W = 512, H = 64, c = canvas(W, H), x = c.getContext('2d');
    const r = mulberry32(41);
    x.clearRect(0, 0, W, H);
    // bundles of warp knotted at the top, the strands fanning a little
    for (let i = 0; i < W; i += 6) {
      const len = H * (0.72 + r() * 0.26);
      for (let j = 0; j < 4; j++) {
        const x0 = i + j * 1.4 + 0.5, x1 = x0 + (j - 1.5) * 0.9 + (r() - 0.5) * 2;
        const g = 170 + r() * 50;
        x.strokeStyle = `rgb(${g},${g * 0.93},${g * 0.8})`;
        x.lineWidth = 1.1;
        x.beginPath(); x.moveTo(x0, 0); x.quadraticCurveTo(x0, len * 0.5, x1, len - r() * 4); x.stroke();
      }
      x.fillStyle = 'rgba(120,100,80,0.9)';
      x.fillRect(i, 6, 5, 3);
    }
    const t = finish(c, { aniso: 4 });
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

// ---------------------------------------------------------------- the globe
// An engraved and hand-coloured terrestrial globe of about 1780: continents
// (as the engravers then knew them) with a wash of colour along each coast,
// water-lining in the seas, the graticule, ecliptic and tropics, a compass
// rose and a cartouche, all under a yellowed and finely crazed varnish.
const LANDS = [
  // [lon, lat, rx, ry, wash]  in degrees; wash is the colourist's tint
  [-100, 52, 30, 14, 0], [-98, 38, 22, 10, 0], [-150, 63, 15, 7, 0], [-118, 60, 14, 9, 0], [-104, 23, 8, 8, 0], [-90, 15, 6, 5, 0], [-83, 9, 4, 3, 0],
  [-81, 28, 2, 4.5, 0], [-76, 64, 9, 6, 0], [-68, 52, 8, 6, 0], [-42, 72, 12, 9, 6], [-20, 65, 3, 2, 6],
  [-60, -10, 18, 14, 1], [-64, -30, 9, 14, 1], [-70, -47, 4, 8, 1], [-70, 5, 9, 6, 1], [-40, -8, 6, 6, 1],
  [14, 50, 14, 7, 2], [-4, 40, 6, 4.2, 2], [12, 43, 2.4, 5, 2], [18, 64, 6, 8, 2], [-2, 54, 2.4, 4, 2], [-8, 53, 1.6, 2, 2], [36, 55, 15, 8, 2], [24, 40, 5, 3, 2],
  [16, 8, 23, 14, 3], [25, -14, 13, 17, 3], [41, 8, 8, 5, 3], [47, -19, 2.4, 6, 3], [10, 25, 22, 9, 3], [-10, 15, 8, 7, 3],
  [90, 50, 45, 14, 4], [100, 66, 40, 8, 4], [78, 21, 8, 10, 4], [108, 30, 18, 11, 4], [46, 25, 10, 8, 4], [104, 14, 6, 8, 4], [138, 37, 2.6, 6, 4],
  [113, 0, 9, 4, 4], [125, -5, 6, 3, 4], [122, 12, 2.4, 5, 4], [160, 62, 12, 6, 4], [60, 40, 12, 8, 4], [140, 52, 3, 6, 4],
  [134, -25, 17, 10, 5], [146, -42, 2, 2, 5], [173, -41, 2.4, 5, 5], [143, -6, 7, 3, 5],
];
const WASH = ['#c98a86', '#b9bc7c', '#d4a66e', '#d3c27a', '#9fb88a', '#c98a86', '#c8c0a8'];

export function globeMap() {
  return cached('globe-map', () => {
    const W = 1024, H = 512;
    const c = canvas(W, H), x = c.getContext('2d');
    const n1 = wrapNoise(71, 24, 12), n2 = wrapNoise(72, 24, 12), n3 = wrapNoise(73, 96, 48);
    const land = new Int8Array(W * H).fill(-1);
    for (let py = 0; py < H; py++) {
      const lat0 = 90 - (py + 0.5) / H * 180;
      for (let px = 0; px < W; px++) {
        const lon0 = (px + 0.5) / W * 360 - 180;
        const u = px / W, v = py / H;
        const lon = lon0 + (n1(u * 24, v * 12) - 0.5) * 9, lat = lat0 + (n2(u * 24, v * 12) - 0.5) * 7;
        let best = -9, who = -1;
        for (let i = 0; i < LANDS.length; i++) {
          const L = LANDS[i];
          let dl = lon - L[0];
          if (dl > 180) dl -= 360; else if (dl < -180) dl += 360;
          const f = 1 - (dl / L[2]) ** 2 - ((lat - L[1]) / L[3]) ** 2;
          if (f > best) { best = f; who = L[4]; }
        }
        // Antarctica, and a ragged edge on every coast
        const ant = (-70 - lat0) / 6 + (n3(u * 96, v * 48) - 0.5) * 0.8;
        if (ant > best) { best = ant; who = 6; }
        if (best + (n3(u * 96, v * 48) - 0.5) * 0.55 > 0) land[py * W + px] = who;
      }
    }
    // distance to the nearest coast, in pixels (two-pass chamfer, wrapping in longitude)
    const dist = (inside) => {
      const d = new Float32Array(W * H);
      for (let i = 0; i < d.length; i++) d[i] = (land[i] >= 0) === inside ? 1e6 : 0;
      const at = (px, py) => d[py * W + ((px + W) % W)];
      for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
        const i = py * W + px; if (!d[i]) continue;
        let m = d[i];
        m = Math.min(m, at(px - 1, py) + 1);
        if (py > 0) m = Math.min(m, at(px, py - 1) + 1, at(px - 1, py - 1) + 1.414, at(px + 1, py - 1) + 1.414);
        d[i] = m;
      }
      for (let py = H - 1; py >= 0; py--) for (let px = W - 1; px >= 0; px--) {
        const i = py * W + px; if (!d[i]) continue;
        let m = d[i];
        m = Math.min(m, at(px + 1, py) + 1);
        if (py < H - 1) m = Math.min(m, at(px, py + 1) + 1, at(px + 1, py + 1) + 1.414, at(px - 1, py + 1) + 1.414);
        d[i] = m;
      }
      return d;
    };
    const sea = dist(false), shore = dist(true);
    const img = x.createImageData(W, H), D = img.data;
    const ocean = hex3('#a9b6a0'), deep = hex3('#93a592'), paper = hex3('#e2d2aa'), ink = hex3('#3b2a1a');
    const washes = WASH.map(hex3);
    for (let i = 0; i < W * H; i++) {
      const who = land[i];
      let r, g, b;
      if (who >= 0) {
        const w = washes[who], s = shore[i];
        const t = s < 1.5 ? 0.9 : s < 7 ? 0.78 - (s - 1.5) * 0.06 : 0.38;
        r = paper[0] + (w[0] - paper[0]) * t; g = paper[1] + (w[1] - paper[1]) * t; b = paper[2] + (w[2] - paper[2]) * t;
        if (s < 1.6) { const k = 0.85 * (1.6 - s) / 1.6 + 0.15; r += (ink[0] - r) * k; g += (ink[1] - g) * k; b += (ink[2] - b) * k; }
      } else {
        const s = sea[i], t = Math.min(1, s / 60);
        r = ocean[0] + (deep[0] - ocean[0]) * t; g = ocean[1] + (deep[1] - ocean[1]) * t; b = ocean[2] + (deep[2] - ocean[2]) * t;
        if (s < 1.4) { r += (ink[0] - r) * 0.8; g += (ink[1] - g) * 0.8; b += (ink[2] - b) * 0.8; }
        // engraved water-lining hugging the coasts, fading out to sea
        for (const [d0, a] of [[3.5, 0.5], [6.5, 0.38], [10.5, 0.26], [16, 0.16]]) {
          const k = Math.max(0, 1 - Math.abs(s - d0) / 0.75) * a;
          r += (ink[0] - r) * k; g += (ink[1] - g) * k; b += (ink[2] - b) * k;
        }
      }
      const o = i * 4;
      D[o] = r * 255; D[o + 1] = g * 255; D[o + 2] = b * 255; D[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);

    const X = (lon) => (lon + 180) / 360 * W, Y = (lat) => (90 - lat) / 180 * H;
    x.lineCap = 'round';
    // graticule every fifteen degrees
    x.strokeStyle = 'rgba(59,42,26,0.32)'; x.lineWidth = 0.8;
    for (let lon = -180; lon <= 180; lon += 15) { x.beginPath(); x.moveTo(X(lon), 0); x.lineTo(X(lon), H); x.stroke(); }
    for (let lat = -75; lat <= 75; lat += 15) { x.beginPath(); x.moveTo(0, Y(lat)); x.lineTo(W, Y(lat)); x.stroke(); }
    // equator: a chequered degree scale
    x.fillStyle = '#e6d7b0'; x.fillRect(0, Y(0) - 2.5, W, 5);
    x.fillStyle = 'rgba(40,28,16,0.9)';
    for (let lon = -180; lon < 180; lon += 5) if (((lon + 180) / 5) % 2 === 0) x.fillRect(X(lon), Y(0) - 2.5, W / 72, 2.5);
    for (let lon = -180; lon < 180; lon += 5) if (((lon + 180) / 5) % 2 === 1) x.fillRect(X(lon), Y(0), W / 72, 2.5);
    x.strokeStyle = 'rgba(40,28,16,0.9)'; x.lineWidth = 0.7; x.strokeRect(-1, Y(0) - 2.5, W + 2, 5);
    // tropics and polar circles, dashed; the ecliptic in red with its ticks
    x.setLineDash([4, 3]); x.strokeStyle = 'rgba(59,42,26,0.6)'; x.lineWidth = 0.9;
    for (const lat of [23.44, -23.44, 66.56, -66.56]) { x.beginPath(); x.moveTo(0, Y(lat)); x.lineTo(W, Y(lat)); x.stroke(); }
    x.setLineDash([]);
    x.strokeStyle = 'rgba(140,40,30,0.85)'; x.lineWidth = 2.2;
    x.beginPath();
    for (let px = 0; px <= W; px += 2) { const lon = px / W * 360 - 180; const lat = 23.44 * Math.sin((lon + 180) * Math.PI / 180); px ? x.lineTo(px, Y(lat)) : x.moveTo(px, Y(lat)); }
    x.stroke();
    // a compass rose in the Pacific and another in the Indian Ocean
    const rose = (lon, lat, R) => {
      const cx = X(lon), cy = Y(lat);
      x.save(); x.translate(cx, cy);
      for (let i = 0; i < 32; i++) {
        const a = i / 32 * Math.PI * 2, main = i % 8 === 0, mid = i % 4 === 0;
        const L = main ? R : mid ? R * 0.72 : i % 2 === 0 ? R * 0.52 : R * 0.38;
        x.strokeStyle = 'rgba(59,42,26,0.25)'; x.lineWidth = 0.6;
        x.beginPath(); x.moveTo(0, 0); x.lineTo(Math.cos(a) * R * 3.2, Math.sin(a) * R * 3.2); x.stroke();
        const w = L * 0.13;
        for (const half of [-1, 1]) {
          x.fillStyle = half > 0 ? (main ? '#8a2a1e' : '#3b2a1a') : '#e8dab6';
          x.beginPath(); x.moveTo(0, 0);
          x.lineTo(Math.cos(a + half * Math.PI / 2) * w, Math.sin(a + half * Math.PI / 2) * w);
          x.lineTo(Math.cos(a) * L, Math.sin(a) * L); x.closePath(); x.fill();
        }
      }
      x.strokeStyle = '#3b2a1a'; x.lineWidth = 0.8;
      x.beginPath(); x.arc(0, 0, R * 0.2, 0, Math.PI * 2); x.stroke();
      x.fillStyle = '#b08a3a'; x.beginPath(); x.arc(0, 0, R * 0.09, 0, Math.PI * 2); x.fill();
      x.restore();
    };
    rose(-135, 8, 26); rose(80, -28, 20);
    // the cartouche, scrolled, with its dedication
    const ctx2 = x;
    ctx2.save(); ctx2.translate(X(-118), Y(-42));
    ctx2.fillStyle = '#e2d2a6'; ctx2.strokeStyle = '#3b2a1a'; ctx2.lineWidth = 1.2;
    ctx2.beginPath(); ctx2.ellipse(0, 0, 58, 26, 0, 0, Math.PI * 2); ctx2.fill(); ctx2.stroke();
    ctx2.lineWidth = 0.6; ctx2.beginPath(); ctx2.ellipse(0, 0, 53, 22, 0, 0, Math.PI * 2); ctx2.stroke();
    for (const s of [-1, 1]) {
      ctx2.beginPath(); ctx2.arc(s * 60, -14, 7, 0, Math.PI * 1.6 * s, s < 0); ctx2.stroke();
      ctx2.beginPath(); ctx2.arc(s * 60, 14, 7, Math.PI, Math.PI * (1 - 1.6 * s), s > 0); ctx2.stroke();
    }
    ctx2.fillStyle = '#2a1c10'; ctx2.textAlign = 'center';
    ctx2.font = 'italic 10px Georgia, serif'; ctx2.fillText('Globus Terrestris', 0, -6);
    ctx2.font = '7px Georgia, serif'; ctx2.fillText('ex Officina Oculi', 0, 5);
    ctx2.fillText('Parisiis  MDCCLXXXI', 0, 14);
    ctx2.restore();
    // names, engraved
    x.fillStyle = 'rgba(42,28,16,0.85)'; x.textAlign = 'center';
    const name = (t, lon, lat, size = 9, it = false, spacing = 2) => {
      x.font = `${it ? 'italic ' : ''}${size}px Georgia, serif`;
      const letters = t.split('');
      const wd = letters.reduce((s, l) => s + x.measureText(l).width + spacing, 0);
      let px = X(lon) - wd / 2;
      for (const l of letters) { const lw = x.measureText(l).width; x.fillText(l, px + lw / 2, Y(lat)); px += lw + spacing; }
    };
    name('AMERICA SEPTENTRIONALIS', -100, 45, 9); name('AMERICA MERIDIONALIS', -62, -14, 8);
    name('EUROPA', 18, 52, 9); name('AFRICA', 18, 6, 11); name('ASIA', 92, 50, 13, false, 6);
    name('NOVA HOLLANDIA', 134, -24, 8); name('TERRA AUSTRALIS INCOGNITA', 0, -78, 8, false, 4);
    name('MARE  PACIFICUM', -150, -12, 10, true, 4); name('OCEANUS ATLANTICUS', -35, 22, 9, true, 3);
    name('OCEANUS INDICUS', 75, -10, 9, true, 3); name('MARE DEL SUR', -110, -25, 8, true, 3);
    name('Tartaria', 95, 62, 8, true, 1); name('Sinae', 108, 32, 8, true, 1); name('India', 78, 22, 7, true, 1);
    name('Brasilia', -50, -8, 7, true, 1); name('Canada', -78, 50, 7, true, 1); name('Aethiopia', 25, -6, 7, true, 1);
    name('Arabia', 46, 24, 7, true, 1); name('Groenlandia', -42, 72, 7, true, 1); name('Peru', -72, -10, 6, true, 1);
    // tiny towns along the coasts: a ring and a dot
    const r = mulberry32(77);
    for (let i = 0; i < 160; i++) {
      const px = r() * W, py = H * 0.12 + r() * H * 0.72, k = (py | 0) * W + (px | 0);
      if (land[k] < 0 || shore[k] > 10) continue;
      x.strokeStyle = 'rgba(42,28,16,0.75)'; x.lineWidth = 0.6;
      x.beginPath(); x.arc(px, py, 1.4, 0, Math.PI * 2); x.stroke();
      x.fillStyle = 'rgba(42,28,16,0.6)';
      x.fillRect(px + 3, py - 1, 4 + r() * 10, 1.2);
    }

    // the varnish: yellowed, darker where hands have turned it, and crazed
    const im2 = x.getImageData(0, 0, W, H), E = im2.data;
    const vn = wrapNoise(81, 16, 8);
    const cell = 9, cw = Math.ceil(W / cell), ch = Math.ceil(H / cell);
    const pts = new Float32Array(cw * ch * 2);
    const rr = mulberry32(83);
    for (let i = 0; i < cw * ch; i++) { pts[i * 2] = rr(); pts[i * 2 + 1] = rr(); }
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const gx = Math.floor(px / cell), gy = Math.floor(py / cell);
      let d1 = 1e9, d2 = 1e9;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const cxg = (gx + ox + cw) % cw, cyg = gy + oy;
        if (cyg < 0 || cyg >= ch) continue;
        const fx = (gx + ox + pts[(cyg * cw + cxg) * 2]) * cell, fy = (cyg + pts[(cyg * cw + cxg) * 2 + 1]) * cell;
        const d = Math.hypot(px - fx, py - fy);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
      const crack = Math.max(0, 1 - (d2 - d1) / 0.9) * 0.22;
      const age = 0.82 + 0.22 * vn(px / W * 16, py / H * 8);
      const o = (py * W + px) * 4;
      E[o] = E[o] * age * (1 - crack) * 0.98;
      E[o + 1] = E[o + 1] * age * (1 - crack) * 0.9;
      E[o + 2] = E[o + 2] * age * (1 - crack) * 0.7;
    }
    x.putImageData(im2, 0, 0);
    return finish(c, { aniso: 8 });
  });
}

// The paper of the horizon ring: degrees, the zodiac and the calendar, with
// the ring's own radii mapped onto a square (RingGeometry's planar UVs).
export function horizonRing(inner = 0.79) {
  return cached('horizon-ring', () => {
    const S = 1024, c = canvas(S), x = c.getContext('2d'), R = S / 2;
    x.translate(R, R);
    const ri = R * inner;
    x.fillStyle = '#d6c59a'; x.beginPath(); x.arc(0, 0, R, 0, Math.PI * 2); x.arc(0, 0, ri - 4, 0, Math.PI * 2, true); x.fill();
    const band = (r0, r1) => { x.beginPath(); x.arc(0, 0, r0, 0, Math.PI * 2); x.stroke(); x.beginPath(); x.arc(0, 0, r1, 0, Math.PI * 2); x.stroke(); };
    const span = R - ri;
    const b0 = ri, b1 = ri + span * 0.2, b2 = ri + span * 0.48, b3 = ri + span * 0.78, b4 = R - 3;
    x.strokeStyle = '#2e2014'; x.lineWidth = 1.4;
    band(b0 + 1, b1); band(b2, b3); band(b4, b4 - 1);
    // alternating colour washes in the zodiac band
    for (let i = 0; i < 12; i++) {
      x.fillStyle = ['rgba(180,90,70,0.28)', 'rgba(120,140,90,0.28)', 'rgba(190,150,80,0.3)'][i % 3];
      x.beginPath(); x.arc(0, 0, b2, i / 12 * Math.PI * 2, (i + 1) / 12 * Math.PI * 2); x.arc(0, 0, b1, (i + 1) / 12 * Math.PI * 2, i / 12 * Math.PI * 2, true); x.fill();
    }
    x.lineWidth = 1;
    // degree ticks in the inner band
    for (let i = 0; i < 360; i++) {
      const a = i / 360 * Math.PI * 2, L = i % 10 === 0 ? 1 : i % 5 === 0 ? 0.6 : 0.35;
      x.beginPath(); x.moveTo(Math.cos(a) * b0, Math.sin(a) * b0); x.lineTo(Math.cos(a) * (b0 + (b1 - b0) * L), Math.sin(a) * (b0 + (b1 - b0) * L)); x.stroke();
    }
    // day ticks in the calendar band
    for (let i = 0; i < 365; i++) {
      const a = i / 365 * Math.PI * 2, L = i % 5 === 0 ? 0.35 : 0.18;
      x.beginPath(); x.moveTo(Math.cos(a) * b3, Math.sin(a) * b3); x.lineTo(Math.cos(a) * (b3 - (b3 - b2) * L), Math.sin(a) * (b3 - (b3 - b2) * L)); x.stroke();
    }
    const write = (txt, r, a, size, it) => {
      x.save(); x.rotate(a); x.translate(0, -r);
      x.font = `${it ? 'italic ' : ''}${size}px Georgia, serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillStyle = '#2a1c10'; x.fillText(txt, 0, 0); x.restore();
    };
    const zod = ['ARIES', 'TAURUS', 'GEMINI', 'CANCER', 'LEO', 'VIRGO', 'LIBRA', 'SCORPIO', 'SAGITTAR.', 'CAPRIC.', 'AQUARIUS', 'PISCES'];
    zod.forEach((z, i) => write(z, (b1 + b2) / 2, (i + 0.5) / 12 * Math.PI * 2, 17, false));
    const months = ['Januarius', 'Februarius', 'Martius', 'Aprilis', 'Maius', 'Junius', 'Julius', 'Augustus', 'September', 'October', 'November', 'December'];
    months.forEach((mo, i) => write(mo, b3 - (b3 - b2) * 0.62, (i + 0.5) / 12 * Math.PI * 2 + 0.35, 15, true));
    for (let i = 0; i < 36; i++) write(String(i * 10 % 90 || 90), (b3 + b4) / 2, i / 36 * Math.PI * 2, 13, false);
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; x.beginPath(); x.moveTo(Math.cos(a) * b1, Math.sin(a) * b1); x.lineTo(Math.cos(a) * b2, Math.sin(a) * b2); x.stroke(); }
    // foxing and age
    x.setTransform(1, 0, 0, 1, 0, 0);
    grain(x, S, S, 14, 91);
    const r = mulberry32(93);
    for (let i = 0; i < 40; i++) {
      const a = r() * Math.PI * 2, rad = ri + r() * span;
      const g = x.createRadialGradient(R + Math.cos(a) * rad, R + Math.sin(a) * rad, 0, R + Math.cos(a) * rad, R + Math.sin(a) * rad, 4 + r() * 14);
      g.addColorStop(0, 'rgba(110,70,30,0.22)'); g.addColorStop(1, 'rgba(110,70,30,0)');
      x.fillStyle = g; x.fillRect(0, 0, S, S);
    }
    return finish(c, { aniso: 8 });
  });
}

// ---------------------------------------------------------------- writing
// A page in an iron-gall hand: each word one looping stroke (a cycloid whose
// loops vary per letter, with the odd ascender and descender), on laid paper
// browned at the edges. 'ledger' pages are ruled into date, entry and sum
// columns; 'letter' pages run in paragraphs to a signature and a seal.
function cursiveWord(x, cx, cy, len, h, r) {
  const n = Math.max(2, Math.round(len / (h * 0.62)));
  x.beginPath();
  let px = cx, first = true;
  for (let i = 0; i <= n * 10; i++) {
    const t = i / 10, k = Math.floor(t);
    const seedL = Math.sin(k * 12.9898 + cx * 0.37) * 43758.5453;
    const f = seedL - Math.floor(seedL);
    const tall = f > 0.82 ? 1.9 : f < 0.1 ? -1.6 : 1;
    const ph = t * Math.PI * 2;
    const yy = cy - Math.max(0, -Math.cos(ph)) * h * 0.5 * (tall > 1 ? tall : 1) + Math.max(0, Math.cos(ph)) * h * 0.5 * (tall < 0 ? -tall : 1);
    const xx = cx + t * (len / n) + Math.sin(ph) * h * 0.22;
    if (first) { x.moveTo(xx, yy); first = false; } else x.lineTo(xx, yy);
    px = xx;
  }
  x.stroke();
  return px;
}

export function scriptPage(kind = 'letter', seed = 1) {
  return cached(`script-${kind}-${seed}`, () => {
    const W = 512, H = 720;
    const c = canvas(W, H), x = c.getContext('2d');
    const r = mulberry32(seed * 31 + (kind === 'ledger' ? 7 : 3));
    x.fillStyle = '#d9cba8'; x.fillRect(0, 0, W, H);
    // laid lines and chain lines in the paper
    x.strokeStyle = 'rgba(120,100,70,0.06)'; x.lineWidth = 1;
    for (let y = 0; y < H; y += 3) { x.beginPath(); x.moveTo(0, y); x.lineTo(W, y); x.stroke(); }
    x.strokeStyle = 'rgba(120,100,70,0.08)';
    for (let xx = 30; xx < W; xx += 62) { x.beginPath(); x.moveTo(xx, 0); x.lineTo(xx, H); x.stroke(); }
    x.lineCap = 'round'; x.lineJoin = 'round';
    const ink = () => `rgba(${38 + r() * 20},${24 + r() * 10},${14 + r() * 8},${0.72 + r() * 0.2})`;
    const line = (x0, x1, y, h) => {
      let px = x0;
      while (px < x1 - 20) {
        const len = 18 + r() * 60;
        if (px + len > x1) break;
        x.strokeStyle = ink(); x.lineWidth = 1.1 + r() * 0.5;
        cursiveWord(x, px, y + (r() - 0.5) * 1.5, len, h, r);
        px += len + 8 + r() * 6;
      }
    };
    if (kind === 'ledger') {
      // red ruling: margins, columns, and the sum column
      x.strokeStyle = 'rgba(150,40,30,0.55)'; x.lineWidth = 1.5;
      for (const xx of [44, 112, 400, 460]) { x.beginPath(); x.moveTo(xx, 40); x.lineTo(xx, H - 30); x.stroke(); }
      x.beginPath(); x.moveTo(20, 84); x.lineTo(W - 20, 84); x.stroke();
      x.strokeStyle = 'rgba(80,90,120,0.22)'; x.lineWidth = 1;
      for (let y = 110; y < H - 30; y += 26) { x.beginPath(); x.moveTo(20, y); x.lineTo(W - 20, y); x.stroke(); }
      x.strokeStyle = ink(); x.lineWidth = 1.6;
      line(150, 380, 66, 16);
      x.font = 'italic 17px Georgia, serif';
      for (let y = 104; y < H - 40; y += 26) {
        if (r() < 0.1) continue;
        x.fillStyle = ink();
        x.fillText(String(1 + Math.floor(r() * 28)), 66, y);
        line(120, 395, y - 4, 10);
        const sum = Math.floor(r() * 9000) + 100;
        x.fillText(sum.toLocaleString('fr-FR'), 404 - (String(sum).length - 3) * 9 + 8, y);
        x.fillText(String(Math.floor(r() * 20)), 470, y);
      }
      x.strokeStyle = ink(); x.lineWidth = 1.4;
      x.beginPath(); x.moveTo(400, H - 52); x.lineTo(500, H - 52); x.stroke();
      x.beginPath(); x.moveTo(400, H - 48); x.lineTo(500, H - 48); x.stroke();
    } else {
      // a letter: date, salutation, paragraphs, a signature with a flourish
      x.strokeStyle = ink(); x.lineWidth = 1.3;
      line(300, 470, 70, 12);
      line(50, 220, 130, 14);
      let y = 172;
      for (let p = 0; p < 3; p++) {
        const lines = 3 + Math.floor(r() * 4);
        for (let i = 0; i < lines && y < H - 150; i++) {
          line(i === 0 ? 90 : 50, i === lines - 1 ? 200 + r() * 240 : 470, y, 11);
          y += 27;
        }
        y += 14;
      }
      x.lineWidth = 1.8;
      line(280, 460, H - 112, 18);
      x.beginPath(); x.moveTo(270, H - 92); x.bezierCurveTo(340, H - 70, 420, H - 110, 480, H - 84); x.stroke();
      // a red wax seal at the foot
      if (r() < 0.6) {
        const sx = 110, sy = H - 96;
        const g = x.createRadialGradient(sx - 6, sy - 6, 2, sx, sy, 30);
        g.addColorStop(0, '#9a2a24'); g.addColorStop(0.7, '#6a1414'); g.addColorStop(1, '#3a0a0a');
        x.fillStyle = g;
        x.beginPath();
        for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 2, rr = 26 + (r() - 0.5) * 5; i ? x.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr) : x.moveTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr); }
        x.fill();
        x.strokeStyle = 'rgba(30,5,5,0.6)'; x.lineWidth = 1.5;
        x.beginPath(); x.arc(sx, sy, 16, 0, Math.PI * 2); x.stroke();
        x.beginPath(); x.ellipse(sx, sy, 9, 5, 0, 0, Math.PI * 2); x.stroke();
        x.beginPath(); x.arc(sx, sy, 2.5, 0, Math.PI * 2); x.stroke();
      }
    }
    // browning towards the edges, foxing, and the fold
    const v = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.72);
    v.addColorStop(0, 'rgba(120,80,30,0)'); v.addColorStop(1, 'rgba(110,70,25,0.4)');
    x.fillStyle = v; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 18; i++) {
      const fx = r() * W, fy = r() * H, fr = 3 + r() * 12;
      const g = x.createRadialGradient(fx, fy, 0, fx, fy, fr);
      g.addColorStop(0, 'rgba(130,80,35,0.25)'); g.addColorStop(1, 'rgba(130,80,35,0)');
      x.fillStyle = g; x.fillRect(fx - fr, fy - fr, fr * 2, fr * 2);
    }
    if (kind === 'letter') {
      x.fillStyle = 'rgba(80,60,30,0.08)'; x.fillRect(0, H / 3 - 1, W, 2); x.fillRect(0, 2 * H / 3 - 1, W, 2);
    }
    grain(x, W, H, 10, seed + 400);
    return finish(c, { aniso: 8 });
  });
}

// Gilt Roman capitals cut into a frieze, on a transparent ground.
export function inscription(text) {
  return cached('inscription-' + text, () => {
    const W = 2048, H = 112, c = canvas(W, H), x = c.getContext('2d');
    x.clearRect(0, 0, W, H);
    x.font = '600 80px Cinzel, "Cormorant Garamond", Georgia, serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    const letters = text.split('');
    const sp = 26;
    const wd = letters.reduce((s, l) => s + x.measureText(l).width + sp, -sp);
    let px = W / 2 - wd / 2;
    const g = x.createLinearGradient(0, 10, 0, H - 10);
    g.addColorStop(0, '#fff0c0'); g.addColorStop(0.5, '#d8a848'); g.addColorStop(1, '#8a5a20');
    x.fillStyle = g;
    for (const l of letters) { const lw = x.measureText(l).width; x.fillText(l, px + lw / 2, H / 2 + 4); px += lw + sp; }
    const t = finish(c, { aniso: 8 });
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

// ---------------------------------------------------------------- walls

export function damask(base = '#3a070c', ink = 'rgba(150,100,45,0.32)', key = 'damask-red') {
  return cached(key, () => {
    const S = 512;
    const c = canvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, S, S);
    const motif = (cx, cy, s) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      ctx.fillStyle = ink;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side, 1);
        ctx.beginPath();
        ctx.moveTo(0, -90);
        ctx.bezierCurveTo(30, -70, 60, -40, 20, -10);
        ctx.bezierCurveTo(60, -10, 70, 30, 30, 40);
        ctx.bezierCurveTo(50, 60, 20, 85, 0, 95);
        ctx.lineTo(0, 60);
        ctx.bezierCurveTo(14, 50, 18, 34, 8, 26);
        ctx.bezierCurveTo(30, 10, 20, -4, 6, 0);
        ctx.bezierCurveTo(24, -30, 16, -50, 0, -60);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(46, -46, 8, 16, 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(48, 64, 6, 12, -0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, -18, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    motif(S * 0.25, S * 0.25, 1);
    motif(S * 0.75, S * 0.75, 1);
    motif(S * 0.75, S * 0.25 - S * 0.5, 1);
    motif(S * 0.25, S * 0.75 + S * 0.5 - S, 1);
    motif(S * 0.25 + S, S * 0.25, 1);
    motif(S * 0.75 - S, S * 0.75, 1);
    motif(S * 0.25, S * 0.25 + S, 1);
    motif(S * 0.75, S * 0.75 - S, 1);
    grain(ctx, S, S, 12, 21);
    return finish(c);
  });
}

// Baroque silk damask for the walls, at the scale it was woven: a
// pomegranate in an ogival frame of acanthus, half-dropped, with a rosette
// between, about 1.2 m to the repeat. The motif is satin and the ground a
// matte twill, the two woven across each other, so the pattern shows not in
// its colour (nearly the same) but in how it takes the light.
const DAMASK_S = 1024;
function damaskMask() {
  return cached('damask-mask', () => {
    const S = DAMASK_S;
    const c = canvas(S), x = c.getContext('2d');
    x.fillStyle = '#000';
    x.fillRect(0, 0, S, S);
    const mirror = (fn) => { for (const sd of [-1, 1]) { x.save(); x.scale(sd, 1); fn(); x.restore(); } };
    const ellipse = (cx, cy, rx, ry, rot = 0) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); };
    const cut = (fn) => { x.save(); x.globalCompositeOperation = 'destination-out'; fn(); x.restore(); };
    const leafShape = (L, W) => {
      x.beginPath();
      x.moveTo(0, 0);
      x.bezierCurveTo(L * 0.3, -W, L * 0.75, -W * 0.8, L, 0);
      x.bezierCurveTo(L * 0.75, W * 0.8, L * 0.3, W, 0, 0);
    };
    // The figure is all broad masses of satin, as a damask's is: the fruit
    // sits in a cup of two acanthus leaves that sweep up beside it and curl
    // out at their tips, crowned by sepals and a bud. (Drawn in thin lines,
    // a ring of crescents round a pineapple, it read as a printed paper.)
    const motif = () => {
      x.fillStyle = '#fff';
      x.strokeStyle = '#fff';
      x.lineCap = 'round';
      x.lineJoin = 'round';
      // the pomegranate, its seeds showing where the rind has split
      ellipse(0, 6, 74, 90);
      x.fill();
      cut(() => {
        for (let gy = -58; gy <= 34; gy += 13) {
          for (let gx = -44; gx <= 44; gx += 13) {
            const ox = gx + ((Math.round((gy + 58) / 13) % 2) * 6.5);
            if ((ox / 40) ** 2 + ((gy + 14) / 46) ** 2 < 1) { ellipse(ox, gy, 3.6, 4.6); x.fill(); }
          }
        }
      });
      // sepals, and a bud on a short stalk above them
      mirror(() => {
        for (const [px, py, a, L, w] of [[0, -76, -Math.PI / 2, 60, 15], [16, -74, -1.05, 54, 14], [32, -66, -0.62, 44, 12]]) {
          x.save(); x.translate(px, py); x.rotate(a); leafShape(L, w); x.fill(); x.restore();
        }
        x.save(); x.translate(2, -176); x.rotate(-Math.PI / 2 + 0.5); leafShape(44, 13); x.fill(); x.restore();
        x.save(); x.translate(3, -146); x.rotate(-0.4); leafShape(42, 12); x.fill(); x.restore();
      });
      x.lineWidth = 7;
      x.beginPath(); x.moveTo(0, -120); x.lineTo(0, -180); x.stroke();
      ellipse(0, -198, 16, 26);
      x.fill();
      mirror(() => {
        // the cup: a broad leaf from the stem, up beside the fruit
        x.beginPath();
        x.moveTo(6, 152);
        x.bezierCurveTo(96, 154, 178, 102, 190, 4);
        x.bezierCurveTo(198, -56, 216, -104, 256, -124);
        x.bezierCurveTo(226, -138, 188, -120, 168, -86);
        x.bezierCurveTo(132, -44, 104, 36, 70, 82);
        x.bezierCurveTo(52, 104, 30, 116, 6, 118);
        x.closePath();
        x.fill();
        // lobes standing off its outer edge, curling upward
        for (const [px, py, a, L, w] of [[146, 108, -0.2, 52, 16], [182, 34, -0.68, 50, 15], [196, -48, -0.98, 42, 12]]) {
          x.save(); x.translate(px, py); x.rotate(a); leafShape(L, w); x.fill(); x.restore();
        }
        // the midrib, woven as a parting in the satin
        cut(() => {
          x.lineWidth = 2.6;
          x.beginPath();
          x.moveTo(26, 138); x.bezierCurveTo(120, 118, 170, 40, 186, -30); x.bezierCurveTo(196, -76, 214, -104, 244, -122);
          x.stroke();
        });
        // the tip rolls over into a volute
        x.lineWidth = 8;
        x.beginPath();
        for (let k = 0; k <= 32; k++) {
          const t = k / 32, ang = -Math.PI * 0.55 + t * Math.PI * 1.9, r = 24 * (1 - t * 0.7);
          const px = 250 + Math.cos(ang) * r, py = -100 + Math.sin(ang) * r;
          if (k) x.lineTo(px, py); else x.moveTo(px, py);
        }
        x.stroke();
        // the stem below, with two broad leaves spreading from it
        x.lineWidth = 10;
        x.beginPath(); x.moveTo(0, 140); x.bezierCurveTo(4, 180, 0, 214, 0, 240); x.stroke();
        x.save(); x.translate(4, 172); x.rotate(0.42); leafShape(88, 25); x.fill(); x.restore();
        x.save(); x.translate(2, 218); x.rotate(0.16); leafShape(58, 17); x.fill(); x.restore();
      });
    };
    // where the stems cross, a broad flower on a filled heart
    const rosette = () => {
      x.fillStyle = '#fff';
      x.strokeStyle = '#fff';
      x.lineCap = 'round';
      for (let k = 0; k < 6; k++) {
        x.save(); x.rotate((k / 6) * Math.PI * 2 - Math.PI / 2); leafShape(62, 26); x.fill(); x.restore();
        x.save(); x.rotate(((k + 0.5) / 6) * Math.PI * 2 - Math.PI / 2); leafShape(42, 15); x.fill(); x.restore();
      }
      ellipse(0, 0, 24, 24);
      x.fill();
      cut(() => { for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; ellipse(Math.cos(a) * 12, Math.sin(a) * 12, 3, 3); x.fill(); } });
    };
    const at = (cx, cy, fn) => {
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        x.save(); x.translate(cx + ox, cy + oy); fn(); x.restore();
      }
    };
    const scaled = (k, fn) => () => { x.scale(k, k); fn(); };
    // The lattice: in each column two leafy stems wave in opposition and
    // cross at the flowers, framing each fruit in an ogival lens; the
    // columns interlock without touching. (Fruits and flowers alone, set
    // out on a bare ground, read as sprigs on a paper.)
    const A = 0.3 * S;
    x.fillStyle = '#fff';
    x.strokeStyle = '#fff';
    x.lineCap = 'round';
    for (const [cx, y0] of [[S * 0.25, S * 0.75], [S * 0.75, S * 0.25]]) {
      for (const sg of [-1, 1]) {
        const px = (y) => cx + sg * A * Math.sin((Math.PI * (y - y0)) / S);
        for (const ox of [-S, 0, S]) {
          x.lineWidth = 18;
          x.beginPath();
          for (let y = -S; y <= 2 * S; y += 4) { if (y > -S) x.lineTo(px(y) + ox, y); else x.moveTo(px(y) + ox, y); }
          x.stroke();
          // leaves off the stem on its outer side, pointing up the growth,
          // clear of the flowers at the crossings
          for (let y = -S + 50; y <= 2 * S; y += 100) {
            const ph = (((y - y0) / S) % 1 + 1) % 1;
            if (ph < 0.15 || ph > 0.85) continue;
            const out = Math.sign(Math.sin((Math.PI * (y - y0)) / S)) * sg;
            const dx = (sg * A * Math.PI / S) * Math.cos((Math.PI * (y - y0)) / S);
            const up = Math.atan2(-1, -dx);
            const big = Math.round((y + S) / 100) % 2;
            x.save(); x.translate(px(y) + ox, y); x.rotate(up + out * (big ? 0.75 : 0.6)); leafShape(big ? 66 : 50, big ? 19 : 15); x.fill(); x.restore();
          }
        }
      }
    }
    at(S * 0.25, S * 0.25, scaled(0.98, motif));
    at(S * 0.75, S * 0.75, scaled(0.98, motif));
    at(S * 0.75, S * 0.25, scaled(1.6, rosette));
    at(S * 0.25, S * 0.75, scaled(1.6, rosette));
    return c;
  });
}

// A tileable pixel copy of the mask with the weave laid in: the ground a
// fine twill running one way, the satin of the motif the other.
function damaskWeave() {
  return cached('damask-weave', () => {
    const S = DAMASK_S;
    const md = damaskMask().getContext('2d').getImageData(0, 0, S, S).data;
    const m = new Float32Array(S * S);
    for (let i = 0; i < S * S; i++) m[i] = md[i * 4] / 255;
    // soften the edges a pixel or so, as a woven edge is never cut clean
    const b = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let xx = 0; xx < S; xx++) {
      let s = 0;
      for (let k = -1; k <= 1; k++) s += m[y * S + ((xx + k + S) % S)] + m[((y + k + S) % S) * S + xx];
      b[y * S + xx] = s / 6;
    }
    const r = mulberry32(77);
    const slub = new Float32Array(S);
    for (let i = 0; i < S; i++) slub[i] = (r() - 0.5) * 0.12;
    return { mask: b, slub };
  });
}

export function damaskSet() {
  return cached('damask-set', () => {
    const S = DAMASK_S;
    const { mask, slub } = damaskWeave();
    const hc = canvas(S), hx = hc.getContext('2d');
    const hi = hx.createImageData(S, S);
    const rc = canvas(S), rx = rc.getContext('2d');
    const ri = rx.createImageData(S, S);
    const ac = canvas(S), ax = ac.getContext('2d');
    const ai = ax.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let xx = 0; xx < S; xx++) {
      const i = y * S + xx, k = mask[i];
      // twill on the diagonal in the ground, long satin floats across the motif
      const twill = 0.5 + 0.5 * Math.sin(((xx + y) % 6) / 6 * Math.PI * 2);
      const satin = 0.5 + 0.5 * Math.sin((y % 4) / 4 * Math.PI * 2);
      // (the figure and the ground are one cloth, one thickness: raised by
      // a third of the height, the motif's edges caught the candlelight as
      // embossed outlines and the wall read as a stencilled paper)
      const h = 0.35 + 0.03 * k + 0.1 * (twill * (1 - k) + satin * k) + slub[y] * (1 - k) + slub[xx] * k;
      const o = i * 4;
      hi.data[o] = hi.data[o + 1] = hi.data[o + 2] = Math.max(0, Math.min(255, h * 255));
      hi.data[o + 3] = 255;
      // (the satin no glossier than a silk can be: at 0.42 every candle
      // lit the figure as a gold print on a black ground)
      const rough = 0.8 - 0.3 * k + 0.05 * (twill - 0.5) * (1 - k) + slub[y] * 0.3;
      ri.data[o] = ri.data[o + 1] = ri.data[o + 2] = Math.max(0, Math.min(255, rough * 255));
      ri.data[o + 3] = 255;
      // the floats' direction: the figure's warp runs up the wall, the
      // ground's weft across it, so a light catches the one or the other
      // as it moves round (strength in blue: the satin's floats the longer)
      ai.data[o] = (1 - 0.5 * k) * 255;
      ai.data[o + 1] = (0.5 + 0.5 * k) * 255;
      ai.data[o + 2] = (0.55 + 0.45 * k) * 255;
      ai.data[o + 3] = 255;
    }
    hx.putImageData(hi, 0, 0);
    rx.putImageData(ri, 0, 0);
    ax.putImageData(ai, 0, 0);
    const normal = heightToNormal(hc, 3);
    const rough = finish(rc, { srgb: false });
    const aniso = finish(ac, { srgb: false });
    return { normal, rough, aniso };
  });
}

// A damask for a gown, as the silk itself would be: the same flowered
// trails as the brocades (a design was woven both ways), but in one colour,
// the figure in warp floats and the ground in weft floats, so the grain of
// the silk turns a quarter round from one to the other. Three maps on one
// tile: the light and shade of the weave (a pale luminance to multiply the
// dyed colour), how rough it is (the ground a little rougher), and the
// direction of the floats (the anisotropy's direction in red and green, its
// strength in blue), which is where the pattern really shows: one way the
// flowers gleam on a darker ground, from the other the ground lights up.
// (Not the walls' pomegranate: a guest should not be dressed in the room.)
export function gownDamask() {
  return cached('gown-damask', () => {
    const fs = flowerSilk();
    const src = fs.layers.image;
    const S = src.width;
    const ld = src.getContext('2d').getImageData(0, 0, S, S).data;
    const mk = () => { const c = canvas(S), x = c.getContext('2d'); return [c, x, x.createImageData(S, S)]; };
    const [cc, cx, ci] = mk(), [ac, ax, ai] = mk(), [rc, rx, ri] = mk();
    const r = mulberry32(19);
    // The slubs: no two threads of a reeled silk are quite the same, and a
    // thicker or more twisted one, or a pick beaten in harder, runs right
    // across the cloth as a streak of its own lustre, a little paler or
    // duller than its neighbours, in bands from a hair's breadth to a
    // finger's. (A row of white noise, a third of a millimetre to a row,
    // averaged away to nothing in any pixel, and a black silk's gloss lay on
    // it unbroken, as on a moulded vinyl.) Octaves of smooth noise that wrap
    // with the tile, and here and there a thick pick standing out.
    const streaks = () => {
      const out = new Float32Array(S);
      for (const [cell, amp] of [[3, 0.45], [11, 0.35], [37, 0.25], [128, 0.15]]) {
        const n = Math.max(1, Math.round(S / cell)), k = new Float32Array(n);
        for (let i = 0; i < n; i++) k[i] = r() * 2 - 1;
        for (let i = 0; i < S; i++) {
          const f = (i / S) * n, i0 = Math.floor(f) % n, t = f - Math.floor(f);
          out[i] += amp * (k[i0] + (k[(i0 + 1) % n] - k[i0]) * t * t * (3 - 2 * t));
        }
      }
      for (let j = 0; j < S / 45; j++) {
        const c = r() * S, w = 1 + r() * 3, a = (r() < 0.6 ? 1 : -0.7) * (0.5 + r() * 0.6);
        for (let i = Math.floor(c - 3 * w); i <= c + 3 * w; i++) out[((i % S) + S) % S] += a * Math.exp(-0.5 * ((i - c) / w) ** 2);
      }
      return out;
    };
    // (the ground's floats are the weft's, across the rows; the figure's
    // the warp's, down the columns)
    const slub = streaks(), slubW = streaks();
    for (let i = 0; i < S; i++) { slub[i] *= 0.06; slubW[i] *= 0.04; }
    const sm = (a, b, t) => { t = Math.max(0, Math.min(1, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let i = 0; i < S * S; i++) {
      const o = i * 4, y = (i / S) | 0, xx = i % S;
      // the figure, and the weaver's shading inside it (lighter at the rim)
      const fr = ld[o] / 255, k = sm(0.04, 0.22, fr);
      const v = (0.9 + 0.08 * k + 0.04 * fr) * (1 + slub[y] * (1 - k) * 0.7 + slubW[xx] * k * 0.7 + (r() - 0.5) * 0.03);
      ci.data[o] = ci.data[o + 1] = ci.data[o + 2] = Math.max(0, Math.min(255, v * 255));
      ai.data[o] = (0.5 + 0.5 * k) * 255;
      ai.data[o + 1] = (1 - 0.5 * k) * 255;
      ai.data[o + 2] = (0.75 + 0.25 * k) * 255;
      // (a slub's gloss differs more than its colour: the streaks are seen
      // in the light along a fold, and hardly at all out of it. The figure's
      // satin glossier than the ground, but no mirror: as near one as it
      // was, its highlight was a pinpoint, and on a black silk the flowers
      // were black holes wherever it was not)
      ri.data[o] = ri.data[o + 1] = ri.data[o + 2] = Math.max(0, Math.min(255, (0.62 - 0.2 * k + slub[y] * 1.8 * (1 - k) + slubW[xx] * 1.6 * k) * 255));
      ci.data[o + 3] = ai.data[o + 3] = ri.data[o + 3] = 255;
    }
    cx.putImageData(ci, 0, 0); ax.putImageData(ai, 0, 0); rx.putImageData(ri, 0, 0);
    return { map: finish(cc, { srgb: false }), aniso: finish(ac, { srgb: false }), rough: finish(rc, { srgb: false }), normal: fs.normal };
  });
}

// The colourway: ground and motif nearly one colour, the motif a little
// brighter and warmer, with the slubs of the silk running through both.
export function damaskColor(ground, motif, key) {
  return cached('damask-col-' + key, () => {
    const S = DAMASK_S;
    const { mask, slub } = damaskWeave();
    // (sRGB components straight from the hex, for an sRGB canvas)
    const rgb = (h) => { const n = parseInt(h.slice(1), 16); return { r: (n >> 16) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }; };
    const g = rgb(ground), mo = rgb(motif);
    const c = canvas(S), x = c.getContext('2d');
    const img = x.createImageData(S, S);
    const r = mulberry32(5);
    for (let i = 0; i < S * S; i++) {
      const k = mask[i], y = (i / S) | 0, xx = i % S;
      const v = 1 + slub[y] * (1 - k) * 0.8 + slub[xx] * k * 0.8 + (r() - 0.5) * 0.04;
      const o = i * 4;
      img.data[o] = (g.r + (mo.r - g.r) * k) * v * 255;
      img.data[o + 1] = (g.g + (mo.g - g.g) * k) * v * 255;
      img.data[o + 2] = (g.b + (mo.b - g.b) * k) * v * 255;
      img.data[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    return finish(c);
  });
}

export function woodPanel() {
  return cached('woodpanel', () => {
    const S = 512;
    const c = canvas(S), ctx = c.getContext('2d');
    const hc = canvas(S), hctx = hc.getContext('2d');
    const r = mulberry32(31);
    ctx.fillStyle = '#1f0f07';
    ctx.fillRect(0, 0, S, S);
    // grain
    for (let i = 0; i < 260; i++) {
      ctx.strokeStyle = `rgba(${60 + r() * 40},${28 + r() * 20},${10 + r() * 8},${0.15 + r() * 0.25})`;
      ctx.lineWidth = 1 + r() * 2;
      const x = r() * S;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + (r() - 0.5) * 20, S * 0.33, x + (r() - 0.5) * 20, S * 0.66, x + (r() - 0.5) * 8, S);
      ctx.stroke();
    }
    hctx.fillStyle = '#808080';
    hctx.fillRect(0, 0, S, S);
    // two raised panels side by side
    const pads = [[24, 24, S / 2 - 36, S - 48], [S / 2 + 12, 24, S / 2 - 36, S - 48]];
    for (const [x, y, w, h] of pads) {
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.lineWidth = 6;
      ctx.strokeRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(150,90,40,0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 8, y + 8, w - 16, h - 16);
      const g = hctx.createLinearGradient(x, 0, x + w, 0);
      hctx.fillStyle = '#c0c0c0';
      hctx.fillRect(x + 10, y + 10, w - 20, h - 20);
      hctx.strokeStyle = '#303030';
      hctx.lineWidth = 8;
      hctx.strokeRect(x, y, w, h);
      void g;
    }
    grain(ctx, S, S, 10, 33);
    return { map: finish(c), normal: heightToNormal(hc, 4) };
  });
}

export function plasterCoffer() {
  return cached('coffer', () => {
    const S = 512;
    const c = canvas(S), ctx = c.getContext('2d');
    const hc = canvas(S), hctx = hc.getContext('2d');
    ctx.fillStyle = '#1a1210';
    ctx.fillRect(0, 0, S, S);
    hctx.fillStyle = '#ffffff';
    hctx.fillRect(0, 0, S, S);
    const n = 2, cell = S / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const px = x * cell, py = y * cell;
        ctx.fillStyle = '#0d0807';
        ctx.fillRect(px + 30, py + 30, cell - 60, cell - 60);
        ctx.strokeStyle = 'rgba(160,120,60,0.35)';
        ctx.lineWidth = 3;
        ctx.strokeRect(px + 30, py + 30, cell - 60, cell - 60);
        ctx.fillStyle = 'rgba(160,120,60,0.3)';
        ctx.beginPath();
        ctx.arc(px + cell / 2, py + cell / 2, 14, 0, Math.PI * 2);
        ctx.fill();
        for (let k = 0; k < 6; k++) {
          const v = 255 - k * 25;
          hctx.fillStyle = `rgb(${v},${v},${v})`;
          hctx.fillRect(px + 20 + k * 5, py + 20 + k * 5, cell - 40 - k * 10, cell - 40 - k * 10);
        }
      }
    }
    grain(ctx, S, S, 8, 41);
    return { map: finish(c), normal: heightToNormal(hc, 3) };
  });
}

export function bookSpines() {
  return cached('books', () => {
    const W = 512, H = 512;
    const c = canvas(W, H), ctx = c.getContext('2d');
    const r = mulberry32(51);
    ctx.fillStyle = '#0b0604';
    ctx.fillRect(0, 0, W, H);
    const shelves = 4, sh = H / shelves;
    const colors = ['#3b0d0d', '#1d2a1a', '#2a1a0d', '#121a2b', '#3a2a12', '#271010', '#14110d', '#2d2418'];
    for (let s = 0; s < shelves; s++) {
      let x = 4;
      const base = (s + 1) * sh - 8;
      while (x < W - 4) {
        const bw = 10 + r() * 18;
        const bh = sh * (0.62 + r() * 0.3);
        const col = colors[Math.floor(r() * colors.length)];
        ctx.fillStyle = col;
        ctx.fillRect(x, base - bh, bw - 1.5, bh);
        const g = ctx.createLinearGradient(x, 0, x + bw, 0);
        g.addColorStop(0, 'rgba(0,0,0,0.5)');
        g.addColorStop(0.4, 'rgba(255,230,200,0.08)');
        g.addColorStop(1, 'rgba(0,0,0,0.6)');
        ctx.fillStyle = g;
        ctx.fillRect(x, base - bh, bw - 1.5, bh);
        ctx.fillStyle = 'rgba(190,150,70,0.55)';
        if (r() < 0.8) {
          ctx.fillRect(x + 1, base - bh + 8, bw - 3.5, 2);
          ctx.fillRect(x + 1, base - 14, bw - 3.5, 2);
        }
        if (r() < 0.5) ctx.fillRect(x + bw * 0.3, base - bh * 0.6, bw * 0.3, bh * 0.15);
        x += bw;
        if (r() < 0.04) x += 20; // gaps
      }
      ctx.fillStyle = '#1a0d06';
      ctx.fillRect(0, base, W, 8);
    }
    grain(ctx, W, H, 10, 52);
    return finish(c);
  });
}

export function windowGlass() {
  return cached('window', () => {
    const W = 256, H = 512;
    const c = canvas(W, H), ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2a3a5c');
    g.addColorStop(0.6, '#121b33');
    g.addColorStop(1, '#070a14');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // moon glow at top
    const mg = ctx.createRadialGradient(W * 0.7, H * 0.18, 0, W * 0.7, H * 0.18, W * 0.6);
    mg.addColorStop(0, 'rgba(200,215,255,0.7)');
    mg.addColorStop(0.15, 'rgba(160,180,230,0.35)');
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(0, 0, W, H);
    // bare branches
    ctx.strokeStyle = 'rgba(5,6,10,0.85)';
    const r = mulberry32(61);
    const branch = (x, y, a, len, w) => {
      if (len < 8) return;
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
      branch(x2, y2, a - 0.3 - r() * 0.4, len * 0.7, w * 0.7);
      branch(x2, y2, a + 0.3 + r() * 0.4, len * 0.65, w * 0.7);
    };
    branch(0, H * 0.9, -1.1, 120, 7);
    // leading
    ctx.strokeStyle = '#05060a';
    ctx.lineWidth = 3;
    for (let y = 0; y < H; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    for (let x = 0; x < W; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, H * 0.33); ctx.lineTo(W, H * 0.33); ctx.stroke();
    ctx.lineWidth = 16;
    ctx.strokeRect(0, 0, W, H);
    const t = finish(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

// --------------------------------------------------------------- symbols

// A soft glory of light: a warm radial glow with faint rays, laid on the
// wall behind a gilt emblem with additive blending.
export function halo() {
  return cached('halo', () => {
    const S = 256;
    const c = canvas(S), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,230,180,0.85)');
    g.addColorStop(0.18, 'rgba(255,200,130,0.45)');
    g.addColorStop(0.45, 'rgba(220,150,80,0.14)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 36; i++) {
      ctx.rotate((Math.PI * 2) / 36);
      const r = ctx.createLinearGradient(0, 0, 0, -S * 0.5);
      r.addColorStop(0, 'rgba(255,210,150,0.12)');
      r.addColorStop(1, 'rgba(255,210,150,0)');
      ctx.fillStyle = r;
      ctx.beginPath();
      ctx.moveTo(-S * 0.012, 0); ctx.lineTo(S * 0.012, 0); ctx.lineTo(0, -S * (i % 2 ? 0.36 : 0.5)); ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    const t = finish(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

export function eyeEmblem(color = '#d8b25a', key = 'eye-gold') {
  return cached(key, () => {
    const S = 512;
    const c = canvas(S), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 14;
    ctx.lineJoin = 'miter';
    // rays
    ctx.save();
    ctx.translate(S / 2, S * 0.56);
    for (let i = 0; i < 24; i++) {
      ctx.rotate((Math.PI * 2) / 24);
      ctx.globalAlpha = 0.45;
      ctx.fillRect(-3, -S * 0.47, 6, S * 0.12);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    // triangle
    ctx.beginPath();
    ctx.moveTo(S / 2, S * 0.12);
    ctx.lineTo(S * 0.9, S * 0.82);
    ctx.lineTo(S * 0.1, S * 0.82);
    ctx.closePath();
    ctx.stroke();
    // eye
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(S * 0.3, S * 0.56);
    ctx.quadraticCurveTo(S / 2, S * 0.38, S * 0.7, S * 0.56);
    ctx.quadraticCurveTo(S / 2, S * 0.72, S * 0.3, S * 0.56);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(S / 2, S * 0.56, S * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(S / 2, S * 0.56, S * 0.025, 0, Math.PI * 2);
    ctx.fill();
    const t = finish(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

// A hanging banner of crimson silk, its Eye worked in couched gold thread
// over a padding and edged in a woven gold galloon: the colour, the
// thread's gloss and metal (roughness in green, metalness in blue) and the
// raised work's relief. (Painted flat on a board, with a drawn gold line
// for a border, it read as a sign.) BANNER_POINT is the depth of the point
// at the foot, as a share of the height.
export const BANNER_POINT = 0.117;
export function bannerSet() {
  return cached('banner-set', () => {
    const W = 512, H = 1536, PT = H * BANNER_POINT;
    const outline = (x, inset) => {
      x.beginPath();
      x.moveTo(inset, inset); x.lineTo(W - inset, inset); x.lineTo(W - inset, H - PT - inset * 0.6);
      x.lineTo(W / 2, H - inset * 1.4); x.lineTo(inset, H - PT - inset * 0.6);
      x.closePath();
    };
    // where the gold lies: the galloon round the edge and the emblem
    const gc = canvas(W, H), gx = gc.getContext('2d');
    gx.fillStyle = '#000'; gx.fillRect(0, 0, W, H);
    gx.strokeStyle = '#fff'; gx.lineJoin = 'miter';
    gx.lineWidth = 26; outline(gx, 22); gx.stroke();
    gx.lineWidth = 3; outline(gx, 48); gx.stroke();
    gx.drawImage(eyeEmblem('#ffffff', 'eye-white').image, W * 0.08, H * 0.24, W * 0.84, W * 0.84);
    const gd = gx.getImageData(0, 0, W, H).data;
    // the silk's own shape, for the alpha
    const sc = canvas(W, H), sx = sc.getContext('2d');
    sx.fillStyle = '#fff'; outline(sx, 0); sx.fill();
    const sd = sx.getImageData(0, 0, W, H).data;
    const r = mulberry32(71);
    const cc = canvas(W, H), cctx = cc.getContext('2d'), ci = cctx.createImageData(W, H);
    const oc = canvas(W, H), octx = oc.getContext('2d'), oi = octx.createImageData(W, H);
    const hc = canvas(W, H), hctx = hc.getContext('2d'), hi = hctx.createImageData(W, H);
    const slubY = new Float32Array(H);
    for (let i = 0; i < H; i++) slubY[i] = (r() - 0.5) * 0.08;
    const edge = 22 + 13;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, o = i * 4, k = gd[o] / 255, a = sd[o + 3] / 255;
      // the thread's lay: the galloon a chevron twill, the emblem's satin
      // stitches laid on the diagonal across each stroke
      const inBorder = x < edge + 14 || x > W - edge - 14 || y < edge + 14 || y > H - PT - 60;
      const lay = inBorder
        ? 0.72 + 0.28 * Math.abs(Math.sin(((x + Math.abs(((y % 24) - 12))) * Math.PI) / 6))
        : 0.7 + 0.3 * Math.abs(Math.sin(((x + y) * Math.PI) / 5));
      const silk = 1 + slubY[y] + (r() - 0.5) * 0.05;
      // crimson silk, and an old gold thread, a little tarnished
      const cr = 0x3d * silk, cg = 0x06 * silk, cb = 0x0a * silk;
      const tr = 0xb4 * lay, tg = 0x8c * lay, tb = 0x48 * lay;
      ci.data[o] = cr + (tr - cr) * k; ci.data[o + 1] = cg + (tg - cg) * k; ci.data[o + 2] = cb + (tb - cb) * k;
      ci.data[o + 3] = a * 255;
      oi.data[o] = 255;
      oi.data[o + 1] = (0.62 + (0.34 - 0.62) * k + (1 - lay) * 0.25 * k) * 255;
      oi.data[o + 2] = 0.9 * k * 255;
      oi.data[o + 3] = 255;
      const hv = 0.3 + 0.45 * k * (0.75 + 0.25 * lay) + slubY[y] * 0.3;
      hi.data[o] = hi.data[o + 1] = hi.data[o + 2] = Math.max(0, Math.min(255, hv * 255));
      hi.data[o + 3] = 255;
    }
    cctx.putImageData(ci, 0, 0); octx.putImageData(oi, 0, 0); hctx.putImageData(hi, 0, 0);
    const clamp = (t) => { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; };
    return { map: clamp(finish(cc)), orm: clamp(finish(oc, { srgb: false })), normal: clamp(heightToNormal(hc, 2.5)) };
  });
}

// A bullion fringe: twisted gold cords hung from a woven heading, each
// cord's twist catching the light in a run of short diagonal ticks.
export function bullionFringe() {
  return cached('bullion', () => {
    const W = 256, H = 128, c = canvas(W, H), x = c.getContext('2d');
    const r = mulberry32(43);
    x.clearRect(0, 0, W, H);
    for (let i = 2; i < W; i += 8) {
      const len = H * (0.86 + r() * 0.12), sway = (r() - 0.5) * 2.5;
      x.lineCap = 'round';
      x.strokeStyle = '#6e5224'; x.lineWidth = 6;
      x.beginPath(); x.moveTo(i, 10); x.quadraticCurveTo(i, len * 0.6, i + sway, len); x.stroke();
      x.strokeStyle = '#c9a258'; x.lineWidth = 1.6;
      for (let y = 12; y < len - 3; y += 4) {
        const xx = i + sway * (y / len) ** 2;
        x.beginPath(); x.moveTo(xx - 2.4, y); x.lineTo(xx + 2.4, y + 3); x.stroke();
      }
    }
    // the heading
    x.fillStyle = '#8a6a30'; x.fillRect(0, 0, W, 12);
    x.fillStyle = '#c9a258';
    for (let i = 0; i < W; i += 6) x.fillRect(i, 2, 3, 3), x.fillRect(i + 3, 7, 3, 3);
    const t = finish(c, { aniso: 4 });
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

export function radialGlow(key = 'glow', inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  return cached(key, () => {
    const S = 128;
    const c = canvas(S), ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.55)'));
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

export function blobShadow() {
  return cached('blob', () => {
    const S = 128;
    const c = canvas(S), ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.75)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.4)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    return new THREE.CanvasTexture(c);
  });
}

export function lightShaft() {
  return cached('shaft', () => {
    const W = 64, H = 256;
    const c = canvas(W, H), ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(150,170,230,0.55)');
    g.addColorStop(1, 'rgba(150,170,230,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const h = ctx.createLinearGradient(0, 0, W, 0);
    h.addColorStop(0, 'rgba(0,0,0,1)');
    h.addColorStop(0.2, 'rgba(0,0,0,0)');
    h.addColorStop(0.8, 'rgba(0,0,0,0)');
    h.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = h;
    ctx.fillRect(0, 0, W, H);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

// ------------------------------------------------------------- portraits

// The painted ground behind a portrait sitter: umber, a warm glow behind
// the head, a red curtain swag and sometimes a column lost in shadow. The
// sitter is rendered and composited over it in portraits.js.
export function portraitGround(opts, W = 512, H = 680) {
  // (painted over, read back and painted again: kept in memory, not on the GPU)
  const c = canvas(W, H), ctx = c.getContext('2d', { willReadFrequently: true });
  const r = mulberry32(opts.seed);
  const X = (u) => u * W, Y = (v) => v * H;
  const blob = (x, y, rx, ry, color, a = 1) => {
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x, y); ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  };
  ctx.fillStyle = '#0a0705';
  ctx.fillRect(0, 0, W, H);
  blob(X(0.42), Y(0.3), X(0.62), Y(0.5), opts.bg || '#3a2a18', 0.9);
  blob(X(0.3), Y(0.18), X(0.3), Y(0.2), 'rgba(120,90,55,0.35)');
  const curtainLeft = r() < 0.55;
  for (let k = 0; k < 9; k++) {
    const x0 = curtainLeft ? X(0.0 + k * 0.03) : X(1 - k * 0.03);
    const sway = (curtainLeft ? 1 : -1) * X(0.08) * (k / 8);
    const g = ctx.createLinearGradient(x0 - 16, 0, x0 + 16, 0);
    g.addColorStop(0, 'rgba(20,2,4,0)');
    g.addColorStop(0.5, k % 2 ? 'rgba(110,16,20,0.5)' : 'rgba(60,6,10,0.55)');
    g.addColorStop(1, 'rgba(20,2,4,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x0 - 18, 0);
    ctx.bezierCurveTo(x0 + 8, Y(0.3), x0 - 14 + sway * 0.5, Y(0.6), x0 + sway, H);
    ctx.lineTo(x0 + 20 + sway, H);
    ctx.bezierCurveTo(x0 + 6 + sway * 0.5, Y(0.6), x0 + 26, Y(0.3), x0 + 18, 0);
    ctx.fill();
  }
  // a tasselled tie-back where the swag is gathered
  blob(curtainLeft ? X(0.12) : X(0.88), Y(0.62), X(0.03), Y(0.025), 'rgba(190,140,60,0.6)');
  if (r() < 0.6) {
    const cx = curtainLeft ? X(0.84) : X(0.16);
    const g = ctx.createLinearGradient(cx - 44, 0, cx + 44, 0);
    g.addColorStop(0, 'rgba(60,48,36,0)'); g.addColorStop(0.3, 'rgba(84,70,52,0.45)'); g.addColorStop(0.6, 'rgba(40,32,24,0.4)'); g.addColorStop(1, 'rgba(10,8,6,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 44, Y(0.08), 88, Y(0.7));
    ctx.fillRect(cx - 54, Y(0.74), 108, Y(0.04));
  }
  if (opts.motif) {
    ctx.globalAlpha = 0.4;
    ctx.drawImage(eyeEmblem().image, curtainLeft ? X(0.74) : X(0.06), Y(0.05), X(0.2), X(0.2));
    ctx.globalAlpha = 1;
  }
  return c;
}

// Oil on canvas, two centuries on: a linen weave, an amber varnish, the
// edges sunk in shadow, craquelure and grime.
export function ageCanvas(ctx, W, H, seed) {
  const r = mulberry32(seed + 17);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgb(250,236,208)';
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.07;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1;
  for (let y = 0.5; y < H; y += 2) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  for (let x = 0.5; x < W; x += 2) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  const v = ctx.createRadialGradient(W * 0.46, H * 0.36, H * 0.16, W * 0.5, H * 0.5, H * 0.75);
  v.addColorStop(0, 'rgba(40,24,0,0)');
  v.addColorStop(1, 'rgba(6,3,0,0.6)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(0,0,0,0.16)';
  ctx.lineWidth = 0.6;
  for (let k = 0; k < 520; k++) {
    ctx.beginPath();
    let x = r() * W, y = r() * H;
    ctx.moveTo(x, y);
    for (let q = 0; q < 3; q++) { x += (r() - 0.5) * 18; y += (r() - 0.5) * 18; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  grain(ctx, W, H, 10, seed + 3);
}

// A rolled sheet, unrolled: u runs from the core (0) to the free edge (1),
// v along the roll. The first quarter (u < 0.25) is the inner turns, seen
// only down the open ends, lit a finger's depth in and dark beyond; the rest
// is the outer turn: rag paper gone to ivory and tea, mottled, foxed, the
// ink of the map on its face ghosting through, grimed where hands hold the
// ends, and a shade darker where the free edge lies over the turn beneath.
export function paperRoll() {
  return cached('paper-roll', () => {
    const W = 256, H = 512, c = canvas(W, H), x = c.getContext('2d');
    const img = x.createImageData(W, H), d = img.data;
    const mot = wrapNoise(41, 6, 12), fine = wrapNoise(43, 24, 48), r = mulberry32(47);
    const base = [205, 188, 150];
    for (let j = 0; j < H; j++) {
      const v = (j + 0.5) / H, e = Math.min(v, 1 - v) * 0.9; // metres-ish from the nearer end
      for (let i = 0; i < W; i++) {
        const u = (i + 0.5) / W;
        let k;
        if (u < 0.25) {
          k = 0.16 + 0.62 * Math.exp(-e / 0.025);
        } else {
          const w = (u - 0.25) / 0.75;
          k = 0.86 + 0.16 * (mot(w * 6, v * 12) - 0.5) + 0.06 * (fine(w * 24, v * 48) - 0.5);
          k *= 1 - 0.22 * Math.exp(-e / 0.018) - 0.1 * Math.exp(-e / 0.06);
          k *= 1 - 0.18 * Math.pow(Math.max(0, (w - 0.9) / 0.1), 2) - 0.12 * Math.pow(Math.max(0, (0.06 - w) / 0.06), 2);
        }
        const o = (j * W + i) * 4, warm = u < 0.25 ? 0.9 : 1;
        d[o] = base[0] * k; d[o + 1] = base[1] * k * warm; d[o + 2] = base[2] * k * warm * warm; d[o + 3] = 255;
      }
    }
    x.putImageData(img, 0, 0);
    // the map on the inner face, faint through the paper: coastlines and rhumb lines
    x.save();
    x.beginPath(); x.rect(W * 0.25, 0, W * 0.75, H); x.clip();
    x.strokeStyle = 'rgba(90,64,40,0.1)'; x.lineWidth = 1.4;
    for (let k = 0; k < 7; k++) {
      x.beginPath();
      let px = W * (0.3 + r() * 0.65), py = r() * H;
      x.moveTo(px, py);
      for (let q = 0; q < 40; q++) { px += (r() - 0.5) * 14; py += 4 + r() * 6; x.lineTo(px, py); }
      x.stroke();
    }
    x.strokeStyle = 'rgba(90,64,40,0.06)'; x.lineWidth = 1;
    const cx = W * 0.62, cy = H * 0.45;
    for (let k = 0; k < 16; k++) {
      const a = k * Math.PI / 8;
      x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * 300, cy + Math.sin(a) * 300); x.stroke();
    }
    // foxing: rust spots and tide-marks
    for (let k = 0; k < 70; k++) {
      const px = W * (0.25 + r() * 0.75), py = r() * H, rr = 0.8 + r() * r() * 5;
      x.fillStyle = `rgba(${120 + r() * 30},${70 + r() * 20},${30},${0.12 + r() * 0.2})`;
      x.beginPath(); x.arc(px, py, rr, 0, Math.PI * 2); x.fill();
    }
    for (let k = 0; k < 4; k++) {
      x.strokeStyle = 'rgba(110,80,40,0.12)'; x.lineWidth = 1.2;
      x.beginPath(); x.ellipse(W * (0.35 + r() * 0.55), r() * H, 12 + r() * 30, 18 + r() * 40, r() * 3, 0, Math.PI * 2); x.stroke();
    }
    x.restore();
    grain(x, W, H, 9, 49);
    const t = finish(c, { aniso: 4 });
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

export function portraitTexture(c) {
  const t = finish(c, { aniso: 8 });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function portrait(opts) {
  return cached('portrait-' + opts.seed, () => {
    const c = portraitGround(opts);
    ageCanvas(c.getContext('2d'), c.width, c.height, opts.seed);
    return portraitTexture(c);
  });
}

// ------------------------------------------------------------------ masks

export function maskTexture(type) {
  return cached('mask-' + type, () => {
    const S = 256;
    const c = canvas(S), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    const styles = {
      volto: { base: '#e9e3d6', edge: '#a99f8c', deco: '#b8963e', full: true },
      player: { base: '#dcdad4', edge: '#8e8a80', deco: '#c2a14e', full: true, filigree: true },
      gold: { base: '#c79a3a', edge: '#6e4c12', deco: '#5a0d10', full: true, filigree: true },
      bauta: { base: '#f0ece2', edge: '#b0a894', deco: '#b8963e', full: true, bauta: true },
      sentinel: { base: '#0d0b0c', edge: '#2a2526', deco: '#c9a24a', full: true, browEye: true },
      red: { base: '#6e0a10', edge: '#2e0306', deco: '#111', full: true, lips: '#0a0a0a' },
      scholar: { base: '#d6c9a8', edge: '#7d6e50', deco: '#2a2018', full: true, specs: true },
      colombina: { base: '#1a1a1a', edge: '#000', deco: '#c9a24a', half: true, filigree: true },
      feather: { base: '#f4f1ea', edge: '#c9c2b0', deco: '#d8c27a', half: true, filigree: true },
      silver: { base: '#a9adb3', edge: '#55595f', deco: '#20232a', half: true, filigree: true },
      gm: { base: '#d8a93f', edge: '#7a5414', deco: '#7a0d12', full: true, sun: true },
      plague: { base: '#2a1d14', edge: '#120b06', deco: '#8a6a3a', full: true, glass: true },
      sleeper: { base: '#e7e2d8', edge: '#a99f8c', deco: '#a0a0a0', full: true, closed: true },
    };
    const st = styles[type] || styles.volto;
    ctx.save();
    // silhouette
    ctx.beginPath();
    if (st.half) {
      ctx.moveTo(S * 0.02, S * 0.36);
      ctx.bezierCurveTo(S * 0.2, S * 0.22, S * 0.8, S * 0.22, S * 0.98, S * 0.36);
      ctx.bezierCurveTo(S * 0.92, S * 0.58, S * 0.68, S * 0.62, S * 0.55, S * 0.56);
      ctx.lineTo(S * 0.5, S * 0.6);
      ctx.lineTo(S * 0.45, S * 0.56);
      ctx.bezierCurveTo(S * 0.32, S * 0.62, S * 0.08, S * 0.58, S * 0.02, S * 0.36);
    } else if (st.bauta) {
      ctx.moveTo(S * 0.08, S * 0.1);
      ctx.bezierCurveTo(S * 0.3, -S * 0.02, S * 0.7, -S * 0.02, S * 0.92, S * 0.1);
      ctx.lineTo(S * 0.96, S * 0.6);
      ctx.lineTo(S * 0.72, S * 0.98);
      ctx.lineTo(S * 0.28, S * 0.98);
      ctx.lineTo(S * 0.04, S * 0.6);
      ctx.closePath();
    } else {
      ctx.ellipse(S / 2, S * 0.5, S * 0.46, S * 0.49, 0, 0, Math.PI * 2);
    }
    ctx.closePath();
    ctx.fillStyle = st.base;
    ctx.fill();
    ctx.clip();
    // modelling light
    const g = ctx.createRadialGradient(S * 0.42, S * 0.35, S * 0.05, S * 0.5, S * 0.5, S * 0.6);
    g.addColorStop(0, 'rgba(255,255,255,0.25)');
    g.addColorStop(0.6, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = st.edge;
    ctx.lineWidth = 8;
    ctx.stroke();
    if (!st.half) {
      // nose ridge
      const ng = ctx.createLinearGradient(S * 0.44, 0, S * 0.56, 0);
      ng.addColorStop(0, 'rgba(0,0,0,0.25)');
      ng.addColorStop(0.5, 'rgba(255,255,255,0.18)');
      ng.addColorStop(1, 'rgba(0,0,0,0.15)');
      ctx.fillStyle = ng;
      ctx.beginPath();
      ctx.moveTo(S * 0.47, S * 0.45);
      ctx.lineTo(S * 0.53, S * 0.45);
      ctx.lineTo(S * 0.57, S * 0.66);
      ctx.lineTo(S * 0.43, S * 0.66);
      ctx.fill();
      // lips
      if (!st.bauta) {
        ctx.fillStyle = st.lips || 'rgba(110,30,30,0.55)';
        ctx.beginPath();
        ctx.moveTo(S * 0.42, S * 0.77);
        ctx.quadraticCurveTo(S * 0.5, S * 0.73, S * 0.58, S * 0.77);
        ctx.quadraticCurveTo(S * 0.5, S * 0.82, S * 0.42, S * 0.77);
        ctx.fill();
      }
    }
    if (st.filigree) {
      ctx.strokeStyle = st.deco;
      ctx.lineWidth = 3;
      for (const sx of [-1, 1]) {
        ctx.save();
        ctx.translate(S / 2, 0);
        ctx.scale(sx, 1);
        ctx.beginPath();
        ctx.moveTo(S * 0.05, S * 0.26);
        ctx.bezierCurveTo(S * 0.2, S * 0.12, S * 0.35, S * 0.3, S * 0.28, S * 0.36);
        ctx.bezierCurveTo(S * 0.22, S * 0.42, S * 0.16, S * 0.33, S * 0.22, S * 0.3);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(S * 0.1, S * 0.52);
        ctx.bezierCurveTo(S * 0.25, S * 0.6, S * 0.4, S * 0.5, S * 0.42, S * 0.44);
        ctx.stroke();
        ctx.restore();
      }
    }
    if (st.sun) {
      ctx.strokeStyle = st.deco;
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(S / 2 + Math.cos(a) * S * 0.33, S / 2 + Math.sin(a) * S * 0.36);
        ctx.lineTo(S / 2 + Math.cos(a) * S * 0.45, S / 2 + Math.sin(a) * S * 0.48);
        ctx.stroke();
      }
    }
    if (st.browEye) {
      ctx.drawImage(eyeEmblem('#c9a24a', 'eye-sentinel').image, S * 0.36, S * 0.06, S * 0.28, S * 0.28);
    }
    if (st.specs) {
      ctx.strokeStyle = '#1a1208';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(S * 0.34, S * 0.42, S * 0.1, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(S * 0.66, S * 0.42, S * 0.1, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(S * 0.44, S * 0.42); ctx.lineTo(S * 0.56, S * 0.42); ctx.stroke();
    }
    if (st.glass) {
      ctx.fillStyle = '#3a2a1a';
      ctx.strokeStyle = st.deco;
      ctx.lineWidth = 6;
      for (const ex of [0.33, 0.67]) {
        ctx.beginPath(); ctx.arc(S * ex, S * 0.42, S * 0.11, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();
    // eye holes punched through (or painted closed)
    if (st.closed) {
      ctx.strokeStyle = '#3a3030';
      ctx.lineWidth = 4;
      for (const ex of [0.33, 0.67]) {
        ctx.beginPath();
        ctx.moveTo(S * (ex - 0.09), S * 0.42);
        ctx.quadraticCurveTo(S * ex, S * 0.47, S * (ex + 0.09), S * 0.42);
        ctx.stroke();
      }
    } else {
      ctx.globalCompositeOperation = 'destination-out';
      for (const ex of [0.33, 0.67]) {
        ctx.beginPath();
        ctx.moveTo(S * (ex - 0.1), S * 0.42);
        ctx.quadraticCurveTo(S * ex, S * 0.34, S * (ex + 0.1), S * 0.42);
        ctx.quadraticCurveTo(S * ex, S * 0.47, S * (ex - 0.1), S * 0.42);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
}

export function featherTexture() {
  return cached('feather', () => {
    const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    // An ostrich plume: a tapering shaft with long, soft barbs that sweep
    // toward the tip, each finer and fainter along its length until it
    // ends in nothing, its end drooping back a little, no two alike. They
    // lie in loose wisps with a little dark between (laid evenly, a stroke
    // every pixel, they summed to a milky film: from the side the plume
    // over the crown read as a sheet of frosted plastic), fuller near the
    // shaft. (Drawn a pixel wide to their ends, each ending in the same
    // hook, the barbs read as a palm frond edged with a row of fish hooks,
    // each wisp's strokes standing out of the dark between as hard bright
    // lines.)
    const W = 512, H = 1024;
    const c = canvas(W, H), ctx = c.getContext('2d');
    const r = mulberry32(31);
    ctx.lineCap = 'butt';
    const bez = (p0, p1, p2, p3, t) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; };
    // a barb: a curve from the shaft out to its end, drawn in short pieces
    // that thin and fade along it
    const barb = (y, side, w, lift, droop, a, lw, g) => {
      const x0 = W / 2, ex = x0 + side * w, ey = y - lift + droop;
      const c1x = x0 + side * w * 0.32, c1y = y - lift * 0.5;
      const c2x = x0 + side * w * 0.78, c2y = y - lift * 1.02 + droop * 0.15;
      const N = 8;
      let px = x0, py = y;
      for (let k = 1; k <= N; k++) {
        const t = k / N, tm = (k - 0.5) / N;
        const qx = bez(x0, c1x, c2x, ex, t), qy = bez(y, c1y, c2y, ey, t);
        ctx.strokeStyle = `rgba(${g},${g - 5},${g - 16},${(a * (1 - 0.9 * smooth(0.3, 1.0, tm))).toFixed(3)})`;
        ctx.lineWidth = lw * (1 - 0.6 * tm);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(qx, qy);
        ctx.stroke();
        px = qx; py = qy;
      }
    };
    for (const side of [-1, 1]) {
      let y = 28;
      while (y < H - 12) {
        // (the canvas's top is the plume's tip: tb runs from the quill, 0,
        // to the tip, 1.) Bare at the quill, where the plume is set in its
        // clasp against the hair (barbed there, the vane lay over the crown
        // as a pale film), fullest along its middle, the tip rounded
        const tb = 1 - y / H;
        const full = smooth(0.06, 0.4, tb) * (1 - 0.45 * Math.pow(smooth(0.68, 1.0, tb), 1.5));
        // a wisp: its barbs rooted close together along the shaft and
        // running out together, each its own length, so that the plume's
        // edge is ragged rather than cut round
        const n = 3 + Math.floor(r() * 5);
        const w0 = full * W * 0.38 * (0.72 + r() * 0.34);
        const lift = 44 + r() * 52 * tb + w0 * 0.15;
        const g0 = 224 + r() * 24;
        for (let i = 0; i < n; i++) {
          const yy = y + i * (1.1 + r() * 0.9);
          const w = w0 * (0.62 + r() * 0.5);
          // the end falls back under its own weight, the longer the more
          const droop = (0.05 + r() * 0.3) * lift * (w / Math.max(w0, 1));
          barb(yy, side, w, lift * (0.85 + r() * 0.3), droop, 0.24 + r() * 0.3, 1.1 + r() * 1.3, g0 + (r() - 0.5) * 10);
        }
        // now and then a single barb strays past the rest, fine and faint
        if (r() < 0.4) barb(y + n * 0.7, side, w0 * (1.0 + r() * 0.25), lift * 1.1, lift * (0.2 + r() * 0.3), 0.14 + r() * 0.12, 0.9 + r() * 0.6, g0);
        // (and the gap before the next wisp)
        y += n * 1.3 + 3 + r() * 5;
      }
    }
    // the down near the shaft: short, dense, the plume's body
    for (let y = 40; y < H - 12; y += 2.2) {
      for (const side of [-1, 1]) {
        const w = (12 + r() * 20) * (0.3 + 0.7 * smooth(0.02, 0.25, 1 - y / H));
        barb(y, side, w, 12 + r() * 12, 3 + r() * 5, 0.16 + r() * 0.18, 1.4 + r() * 1.2, 214 + r() * 20);
      }
    }
    const shaft = ctx.createLinearGradient(0, 0, 0, H);
    shaft.addColorStop(0, 'rgba(214,206,190,1)');
    shaft.addColorStop(1, 'rgba(214,206,190,0.4)');
    ctx.fillStyle = shaft;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 4.4, 0); ctx.lineTo(W / 2 + 4.4, 0); ctx.lineTo(W / 2 + 1.2, H); ctx.lineTo(W / 2 - 1.2, H);
    ctx.fill();
    // (each barb a stroke a pixel wide on a clear canvas, whose bare texels
    // are black: filtered and mipmapped with them, every barb took a dark
    // fringe and the white plume read as greyed pink-brown. The colour is
    // the feather's own everywhere, the strokes only in the coverage)
    const src = ctx.getImageData(0, 0, W, H).data;
    // and a little down between the barbs, the flue that makes the plume
    // a soft froth rather than a fern of separate strokes (faint: laid
    // thicker it was the milky film again)
    const fl = canvas(W, H), fx = fl.getContext('2d');
    fx.filter = 'blur(6px)';
    fx.drawImage(c, 0, 0);
    const flue = fx.getImageData(0, 0, W, H).data;
    for (let i = 3; i < src.length; i += 4) src[i] = Math.max(src[i], Math.min(255, flue[i] * 0.6));
    const px = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const s = ((H - 1 - y) * W + x) * 4, d = (y * W + x) * 4, a = src[s + 3];
        const k = Math.min(1, a / 96);
        px[d] = 246 + (src[s] - 246) * k;
        px[d + 1] = 243 + (src[s + 1] - 243) * k;
        px[d + 2] = 236 + (src[s + 2] - 236) * k;
        px[d + 3] = a;
      }
    }
    const t = new THREE.DataTexture(px, W, H, THREE.RGBAFormat);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  });
}

export function floorMosaic() {
  return cached('mosaic', () => {
    const S = 1024;
    const c = canvas(S), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.strokeStyle = 'rgba(170,130,60,0.9)';
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(0, 0, S * 0.47, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, S * 0.43, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 12; i++) {
      ctx.rotate(Math.PI / 6);
      ctx.beginPath(); ctx.moveTo(0, S * 0.3); ctx.lineTo(0, S * 0.43); ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(25,8,8,0.9)';
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.drawImage(eyeEmblem().image, S * 0.22, S * 0.2, S * 0.56, S * 0.56);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  });
}

// The ballroom's painted ceiling: a sky opening above the dancers, clouds
// banked round a golden glory with the Eye at its heart, old varnish and
// craquelure over all.
export function paintedSky() {
  return cached('sky', () => {
    const N = 384, S = 1024;
    const rnd = mulberry32(77);
    const P = new Float32Array(256 * 256);
    for (let i = 0; i < P.length; i++) P[i] = rnd();
    const vn = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      const h = (a, b) => P[((a & 255) << 8) | (b & 255)];
      return h(xi, yi) * (1 - u) * (1 - v) + h(xi + 1, yi) * u * (1 - v) + h(xi, yi + 1) * (1 - u) * v + h(xi + 1, yi + 1) * u * v;
    };
    const fbm = (x, y) => vn(x, y) * 0.5 + vn(x * 2.03 + 5.2, y * 2.03 + 1.3) * 0.25 + vn(x * 4.1 + 9.7, y * 4.1 + 3.1) * 0.15 + vn(x * 8.3 + 2.1, y * 8.3 + 7.7) * 0.1;
    const small = canvas(N), sctx = small.getContext('2d');
    const img = sctx.createImageData(N, N);
    const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const u = (x / N) * 2 - 1, v = (y / N) * 2 - 1;
        const r = Math.hypot(u, v);
        // the sky, from the glory out to the deep dusk at the frame
        let sky = lerp3([255, 232, 180], [232, 168, 112], ss(0.0, 0.32, r));
        sky = lerp3(sky, [120, 84, 104], ss(0.28, 0.62, r));
        sky = lerp3(sky, [34, 30, 52], ss(0.6, 1.05, r));
        // clouds banked in a ring, lit from the glory
        const px = u * 2.4 + 3.1, py = v * 2.4 + 1.7;
        const f = fbm(px, py);
        const ring = ss(0.22, 0.5, r) * ss(1.25, 0.72, r);
        const dens = ss(0.42, 0.7, f + ring * 0.42 - 0.18);
        const k = 0.06 / Math.max(r, 0.05);
        const lit = fbm(px + u * k * 2.4, py + v * k * 2.4) - f; // lower toward the light = lit edge
        const shade = Math.min(1, Math.max(0, 0.5 - lit * 7));
        const warm = 1 - ss(0.3, 1.0, r);
        const hi = lerp3([196, 150, 150], [255, 222, 176], warm);
        const lo = lerp3([62, 44, 64], [148, 96, 90], warm * 0.8);
        const cloud = lerp3(lo, hi, shade);
        const c = lerp3(sky, cloud, dens * 0.92);
        const i = (y * N + x) * 4;
        img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
      }
    }
    sctx.putImageData(img, 0, 0);
    const c = canvas(S), ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, S, S);
    // the glory: rays fanning from the Eye
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2 + rnd() * 0.02;
      const len = S * (0.2 + rnd() * 0.16 + (i % 2) * 0.06);
      const g = ctx.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
      g.addColorStop(0, 'rgba(255,220,150,0.22)');
      g.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 2 + rnd() * 5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.stroke();
    }
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, S * 0.16);
    glow.addColorStop(0, 'rgba(255,240,200,0.55)');
    glow.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-S / 2, -S / 2, S, S);
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
    // the Eye in its triangle, painted in umber and gold
    ctx.globalAlpha = 0.85;
    ctx.drawImage(eyeEmblem('#6a4418', 'eye-umber').image, S * 0.4, S * 0.39, S * 0.2, S * 0.2);
    ctx.globalAlpha = 1;
    // darkened varnish toward the edges, and the craquelure of old paint
    const vg = ctx.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.72);
    vg.addColorStop(0, 'rgba(20,10,4,0)');
    vg.addColorStop(1, 'rgba(20,10,4,0.55)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(30,18,8,0.18)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 900; i++) {
      let x = rnd() * S, y = rnd() * S;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (rnd() - 0.5) * 22; y += (rnd() - 0.5) * 22; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    grain(ctx, S, S, 14, 91);
    const t = finish(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

// ---------------------------------------------------------------- ledger stones

// A grave slab let into a floor: a double border, an emblem (arms, a death's
// head, or the Order's Eye) and an epitaph cut in Roman capitals, worn
// shallow down the middle where feet have gone over it for a century, and
// crossed by a crack or two. Returns colour, normal and roughness maps for a
// slab 0.9 x 1.9 m (the long side along v).
export function ledgerStone(lines, emblem = 'skull', seed = 3) {
  return cached('ledger-' + lines.join('|') + emblem, () => {
    const W = 512, H = 1080;
    const r = mulberry32(seed);
    const hgt = canvas(W, H), h = hgt.getContext('2d');
    const cut = canvas(W, H), c = cut.getContext('2d');
    // what is cut: drawn once, white on clear, then used as depth and grime
    c.strokeStyle = c.fillStyle = '#fff';
    c.lineWidth = 6; c.strokeRect(34, 34, W - 68, H - 68);
    c.lineWidth = 2.5; c.strokeRect(50, 50, W - 100, H - 100);
    const cx = W / 2;
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (emblem === 'skull') {
      c.lineWidth = 14;
      for (const s of [-1, 1]) { c.beginPath(); c.moveTo(cx - 95 * s, 150); c.lineTo(cx + 95 * s, 330); c.stroke(); }
      for (const [x, y] of [[cx - 95, 150], [cx + 95, 150], [cx - 95, 330], [cx + 95, 330]]) {
        for (const d of [-1, 1]) { c.beginPath(); c.arc(x + d * 9, y, 11, 0, Math.PI * 2); c.fill(); }
      }
      c.globalCompositeOperation = 'destination-out';
      c.beginPath(); c.ellipse(cx, 220, 66, 70, 0, 0, Math.PI * 2); c.fill();
      c.fillRect(cx - 40, 260, 80, 60);
      c.globalCompositeOperation = 'source-over';
      c.lineWidth = 5;
      c.beginPath(); c.ellipse(cx, 220, 60, 64, 0, Math.PI * 0.82, Math.PI * 2.18); c.stroke();
      c.beginPath(); c.moveTo(cx - 36, 268); c.lineTo(cx - 34, 312); c.lineTo(cx + 34, 312); c.lineTo(cx + 36, 268); c.stroke();
      for (const s of [-1, 1]) { c.beginPath(); c.ellipse(cx + s * 25, 222, 17, 20, 0, 0, Math.PI * 2); c.fill(); }
      c.beginPath(); c.moveTo(cx, 248); c.lineTo(cx - 8, 266); c.lineTo(cx + 8, 266); c.closePath(); c.fill();
      c.lineWidth = 3;
      for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(cx + i * 12, 290); c.lineTo(cx + i * 12, 312); c.stroke(); }
    } else if (emblem === 'arms') {
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(cx - 80, 130); c.lineTo(cx + 80, 130); c.lineTo(cx + 80, 240);
      c.quadraticCurveTo(cx + 78, 310, cx, 345); c.quadraticCurveTo(cx - 78, 310, cx - 80, 240); c.closePath(); c.stroke();
      c.lineWidth = 12;
      c.beginPath(); c.moveTo(cx - 74, 285); c.lineTo(cx, 205); c.lineTo(cx + 74, 285); c.stroke();
      const star = (x, y, R) => {
        c.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? R * 0.42 : R; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
        c.closePath(); c.fill();
      };
      star(cx - 42, 165, 17); star(cx + 42, 165, 17); star(cx, 290, 17);
      // the coronet of a count above
      c.lineWidth = 4;
      c.beginPath(); c.moveTo(cx - 70, 118); c.lineTo(cx + 70, 118); c.stroke();
      for (let i = -4; i <= 4; i++) { c.beginPath(); c.arc(cx + i * 17, 100, 5, 0, Math.PI * 2); c.fill(); c.beginPath(); c.moveTo(cx + i * 17, 106); c.lineTo(cx + i * 17, 118); c.stroke(); }
    } else {
      c.lineWidth = 7;
      c.beginPath(); c.moveTo(cx, 120); c.lineTo(cx + 105, 320); c.lineTo(cx - 105, 320); c.closePath(); c.stroke();
      c.lineWidth = 5;
      c.beginPath(); c.moveTo(cx - 52, 255); c.quadraticCurveTo(cx, 205, cx + 52, 255); c.quadraticCurveTo(cx, 300, cx - 52, 255); c.stroke();
      c.beginPath(); c.arc(cx, 255, 17, 0, Math.PI * 2); c.fill();
      c.lineWidth = 3;
      for (let i = 0; i < 16; i++) {
        const a = -Math.PI / 2 + ((i - 7.5) / 16) * Math.PI * 1.5;
        c.beginPath(); c.moveTo(cx + Math.cos(a) * 128, 245 + Math.sin(a) * 128); c.lineTo(cx + Math.cos(a) * 160, 245 + Math.sin(a) * 160); c.stroke();
      }
    }
    // the epitaph, centred, the longest line fitted to the slab
    c.textAlign = 'center'; c.textBaseline = 'middle';
    let y = 430;
    for (const line of lines) {
      let size = 50;
      c.font = `600 ${size}px Cinzel, Georgia, serif`;
      const wd = c.measureText(line).width + line.length * 4;
      if (wd > W - 140) size = Math.floor((size * (W - 140)) / wd);
      c.font = `600 ${size}px Cinzel, Georgia, serif`;
      // letter-spaced by hand
      const sp = size * 0.12;
      const total = line.split('').reduce((s, l) => s + c.measureText(l).width + sp, -sp);
      let px = cx - total / 2;
      for (const l of line) { const lw = c.measureText(l).width; c.fillText(l, px + lw / 2, y); px += lw + sp; }
      y += size * 1.55;
    }
    // worn: the cutting fades where most feet fall, and in random scuffs
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 260; i++) {
      const x = cx + (r() - 0.5) * W * (0.25 + 0.6 * r()), yy = r() * H;
      const g = c.createRadialGradient(x, yy, 0, x, yy, 16 + r() * 50);
      g.addColorStop(0, `rgba(0,0,0,${0.15 + 0.35 * r()})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(x - 70, yy - 70, 140, 140);
    }
    c.globalCompositeOperation = 'source-over';
    // height: the face, a chamfered arris, the cutting sunk into it
    h.fillStyle = '#b4b4b4'; h.fillRect(0, 0, W, H);
    for (let i = 0; i < 10; i++) { h.strokeStyle = `rgb(${110 + i * 7},${110 + i * 7},${110 + i * 7})`; h.lineWidth = 2; h.strokeRect(i * 2 + 1, i * 2 + 1, W - i * 4 - 2, H - i * 4 - 2); }
    for (let i = 0; i < 2400; i++) {
      const v = 150 + r() * 50, x = r() * W, yy = r() * H, s = 1 + r() * 5;
      h.fillStyle = `rgba(${v},${v},${v},0.18)`; h.beginPath(); h.ellipse(x, yy, s, s * (0.4 + r()), r() * 3, 0, Math.PI * 2); h.fill();
    }
    // the cutting softened a little, for the V of the chisel
    const cutB = canvas(W, H), cb = cutB.getContext('2d');
    cb.filter = 'blur(1.4px)';
    cb.drawImage(cut, 0, 0);
    // a crack or two across the slab
    const cracks = [];
    for (let k = 0; k < 1 + (r() < 0.5); k++) {
      let x = r() < 0.5 ? 6 : W - 6, yy = 150 + r() * (H - 300);
      const pts = [[x, yy]];
      const dir = x < W / 2 ? 1 : -1;
      const reach = W * (0.45 + 0.55 * r());
      let a = (r() - 0.5) * 0.8;
      while (Math.abs(x - pts[0][0]) < reach && x > 4 && x < W - 4) {
        a += (r() - 0.5) * 0.9; a *= 0.7;
        x += dir * (5 + r() * 9); yy += Math.sin(a) * 9 + (r() - 0.5) * 5; pts.push([x, yy]);
      }
      cracks.push(pts);
    }
    h.strokeStyle = '#505050'; h.lineWidth = 1.6;
    for (const pts of cracks) { h.beginPath(); pts.forEach(([x, yy], i) => (i ? h.lineTo(x, yy) : h.moveTo(x, yy))); h.stroke(); }
    // invert the cutting into depth: white cut -> dark (low) in the height map
    const hd = h.getImageData(0, 0, W, H), cd = cb.getImageData(0, 0, W, H);
    for (let i = 0; i < hd.data.length; i += 4) {
      const a = cd.data[i + 3] / 255;
      const v = hd.data[i] * (1 - 0.62 * a);
      hd.data[i] = hd.data[i + 1] = hd.data[i + 2] = v;
    }
    h.putImageData(hd, 0, 0);
    // colour: a grey limestone, mottled, grime in the cutting and the cracks
    const col = canvas(W, H), k = col.getContext('2d');
    k.fillStyle = '#8a8478'; k.fillRect(0, 0, W, H);
    for (let i = 0; i < 5000; i++) {
      const t = r(), x = r() * W, yy = r() * H, s = 1 + r() * r() * 30;
      k.fillStyle = t < 0.5 ? `rgba(60,54,46,${0.02 + 0.05 * r()})` : `rgba(170,164,150,${0.02 + 0.05 * r()})`;
      k.beginPath(); k.ellipse(x, yy, s, s * (0.3 + r() * 0.7), r() * 3, 0, Math.PI * 2); k.fill();
    }
    const g = k.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(40,34,28,0.35)'); g.addColorStop(0.3, 'rgba(255,250,240,0.06)'); g.addColorStop(0.7, 'rgba(255,250,240,0.06)'); g.addColorStop(1, 'rgba(40,34,28,0.35)');
    k.fillStyle = g; k.fillRect(0, 0, W, H);
    k.globalAlpha = 0.7; k.filter = 'brightness(0.12) sepia(0.4)';
    k.drawImage(cut, 0, 0);
    k.filter = 'none'; k.globalAlpha = 1;
    k.strokeStyle = 'rgba(30,24,20,0.75)'; k.lineWidth = 1.6;
    for (const pts of cracks) { k.beginPath(); pts.forEach(([x, yy], i) => (i ? k.lineTo(x, yy) : k.moveTo(x, yy))); k.stroke(); }
    k.strokeStyle = 'rgba(30,24,20,0.7)'; k.lineWidth = 6; k.strokeRect(3, 3, W - 6, H - 6);
    // roughness: polished down the middle by feet, rough in the cutting
    const rough = canvas(W, H), q = rough.getContext('2d');
    q.fillStyle = '#c8c8c8'; q.fillRect(0, 0, W, H);
    const pg = q.createLinearGradient(0, 0, W, 0);
    pg.addColorStop(0, 'rgba(0,0,0,0)'); pg.addColorStop(0.5, 'rgba(70,70,70,0.6)'); pg.addColorStop(1, 'rgba(0,0,0,0)');
    q.globalCompositeOperation = 'multiply'; q.fillStyle = pg; q.fillRect(0, 0, W, H);
    q.globalCompositeOperation = 'source-over';
    q.globalAlpha = 0.8; q.drawImage(cut, 0, 0); q.globalAlpha = 1;
    const map = finish(col, { aniso: 8 }), normal = heightToNormal(hgt, 5), roughness = finish(rough, { srgb: false });
    for (const t of [map, normal, roughness]) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return { map, normal, roughness };
  });
}

// Broadcloth: wool woven, then fulled until the weave has felted shut. No
// threads show, only a nap of loose fibres lying every which way over a
// faint mottle where the felting took more or less. Grey (the garment's
// colour multiplies it) and its relief as a normal map; one tile is a few
// centimetres of cloth.
export function broadcloth() {
  return cached('broadcloth', () => {
    const S = 512, TAU = Math.PI * 2;
    const r = mulberry32(77);
    const P = 64;
    const lat = new Float32Array(P * P).map(() => r());
    const noise = (x, y, per) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const L = (a, b) => lat[(((a % per) + per) % per) + (((b % per) + per) % per) * P];
      const a = L(xi, yi), b = L(xi + 1, yi), c = L(xi, yi + 1), d = L(xi + 1, yi + 1);
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
    const col = canvas(S), hgt = canvas(S);
    const cc = col.getContext('2d', { willReadFrequently: true }), hc = hgt.getContext('2d', { willReadFrequently: true });
    const ci = cc.createImageData(S, S), hi = hc.createImageData(S, S);
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const x = i / S, y = j / S;
        // the felting's mottle, at two scales
        const m = 0.6 * noise(x * 6, y * 6, 6) + 0.4 * noise(x * 24, y * 24, 24);
        const q = (j * S + i) * 4;
        const g = 196 + (m - 0.5) * 34;
        ci.data[q] = ci.data[q + 1] = ci.data[q + 2] = g; ci.data[q + 3] = 255;
        const h = 128 + (m - 0.5) * 50;
        hi.data[q] = hi.data[q + 1] = hi.data[q + 2] = h; hi.data[q + 3] = 255;
      }
    }
    cc.putImageData(ci, 0, 0); hc.putImageData(hi, 0, 0);
    // the nap: short fibres, lighter than the cloth where they catch the
    // light, drawn again across each edge so the tile wraps
    for (let k = 0; k < 7000; k++) {
      const x = r() * S, y = r() * S, a = r() * TAU, len = 3 + r() * 11, bend = (r() - 0.5) * 6;
      const dx = Math.cos(a) * len, dy = Math.sin(a) * len;
      const light = r() < 0.8;
      for (const [ctx, st, alpha] of [[cc, light ? '#fff' : '#000', light ? 0.09 : 0.06], [hc, '#fff', 0.12]]) {
        ctx.globalAlpha = alpha; ctx.strokeStyle = st; ctx.lineWidth = 0.6 + r() * 0.6;
        for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
          if ((ox && Math.min(x, S - x) > len) || (oy && Math.min(y, S - y) > len)) continue;
          ctx.beginPath(); ctx.moveTo(x + ox, y + oy);
          ctx.quadraticCurveTo(x + ox + dx / 2 - dy * bend / len, y + oy + dy / 2 + dx * bend / len, x + ox + dx, y + oy + dy);
          ctx.stroke();
        }
      }
    }
    cc.globalAlpha = hc.globalAlpha = 1;
    return { map: finish(col), normal: heightToNormal(hgt, 3) };
  });
}

// Silk stocking knit, one tile to 2.5 cm: plain knitting, its loops in
// columns (wales) running up the leg, each loop two slanted legs of thread
// making a V, the courses stacked. The colour map holds only the shade in the
// hollows between the threads; the normal map the threads' round relief.
export function silkKnit() {
  return cached('silk-knit', () => {
    const S = 256, W = 16, C = 22; // wales across the tile, courses up it
    const r = mulberry32(31);
    const col = canvas(S), hgt = canvas(S);
    const cc = col.getContext('2d'), hc = hgt.getContext('2d');
    const ci = cc.createImageData(S, S), hi = hc.createImageData(S, S);
    // a little unevenness in each course's tension, as in any hand knitting
    const tension = Array.from({ length: C }, () => 0.9 + r() * 0.2);
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const u = (i / S) * W, v = (j / S) * C;
        const fx = u - Math.floor(u), fy = v - Math.floor(v);
        const k = tension[Math.floor(v) % C];
        // the two legs of the V: from the top corners down to the middle
        const leg = (x0) => {
          const x = x0 + (0.5 - x0) * (1 - fy);
          return Math.abs(fx - x) / (0.2 * k);
        };
        const d = Math.min(leg(0.06), leg(0.94));
        const h = Math.max(0, 1 - d * d) * (0.75 + 0.25 * Math.sin(Math.PI * fy));
        const q = (j * S + i) * 4;
        const g = 150 + h * 105;
        ci.data[q] = ci.data[q + 1] = ci.data[q + 2] = g; ci.data[q + 3] = 255;
        hi.data[q] = hi.data[q + 1] = hi.data[q + 2] = 40 + h * 200; hi.data[q + 3] = 255;
      }
    }
    cc.putImageData(ci, 0, 0); hc.putImageData(hi, 0, 0);
    return { map: finish(col), normal: heightToNormal(hgt, 2.2) };
  });
}

// Flowered dress silk of the 1750s, at the scale it was woven: two trails
// of flowers climbing the length of the cloth on serpentine stems, half a
// repeat apart, a rose spray at each outer bend and a carnation at each
// inner one, rosebuds off the stem between, sprigs scattered in the ground.
// The leaves and stems are satin floats in the colour of the ground, so
// they show as the light catches them; the flowers are brocaded in a silk
// of another colour, shaded light to dark, with a gilt thread in it. One
// set of layers serves every colourway: R the figure and its shading, G the
// roughness, B the brocading (read as roughness and metalness maps), and a
// normal map of the weave.
const FLOWER_S = 1024;
export function flowerSilk() {
  return cached('flower-silk', () => {
    const S = FLOWER_S;
    const fig = canvas(S), met = canvas(S), col = canvas(S);
    const F = fig.getContext('2d'), M = met.getContext('2d'), C = col.getContext('2d');
    for (const x of [F, M]) { x.fillStyle = '#000'; x.fillRect(0, 0, S, S); x.fillStyle = x.strokeStyle = '#fff'; x.lineCap = x.lineJoin = 'round'; }
    C.clearRect(0, 0, S, S); C.lineCap = C.lineJoin = 'round';
    const r = mulberry32(1751);
    // every shape is drawn nine times, a repeat away each way, so the tile wraps
    const wrap = (x, fn) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { x.save(); x.translate(ox, oy); fn(); x.restore(); } };
    // brocaded: woven in a silk of its own colour, into the figure, the
    // brocade mask and the colour of the threads; or only in the satin of the
    // ground (tone on tone)
    const paint = (colour, fn) => {
      wrap(F, () => fn(F, null)); wrap(M, () => fn(M, null));
      wrap(C, () => { C.fillStyle = C.strokeStyle = colour; fn(C, colour); });
    };
    const tone = (fn) => wrap(F, () => fn(F, null));
    // the silks: a polychrome palette after the Spitalfields flowered silks
    // (dyed as the silks were, softly: a rose in sugar pinks, alone on the
    // dark ground, read as a sticker on the cloth)
    const PAL = { leaf: '#82996a', leafDk: '#5c7449', stem: '#76845a', rose: ['#eac8bc', '#d0988e', '#a86870'], bud: '#d89c98', carn: ['#7a9258', '#a8b0d4'], gold: '#d0b46c', sprig: ['#b4b8d8', '#e0b8ac', '#e6d8b0'] };
    const cut = (x, fn) => { x.save(); x.globalCompositeOperation = 'destination-out'; fn(); x.restore(); };
    const leafPath = (x, L, W) => {
      x.beginPath(); x.moveTo(0, 0);
      x.bezierCurveTo(L * 0.25, -W * 1.1, L * 0.7, -W * 0.9, L, 0);
      x.bezierCurveTo(L * 0.7, W * 0.9, L * 0.25, W * 1.1, 0, 0);
    };
    // a leaf, its midrib and veins left in the ground weave
    const leaf = (x, px, py, ang, L, W) => {
      x.save(); x.translate(px, py); x.rotate(ang);
      leafPath(x, L, W); x.fill();
      cut(x, () => {
        x.lineWidth = Math.max(1.2, W * 0.12);
        x.beginPath(); x.moveTo(L * 0.06, 0); x.quadraticCurveTo(L * 0.5, -W * 0.08, L * 0.92, 0); x.stroke();
        x.lineWidth = Math.max(0.8, W * 0.07);
        for (let k = 1; k <= 4; k++) {
          const t = k / 5.2;
          for (const sd of [-1, 1]) { x.beginPath(); x.moveTo(L * t, 0); x.lineTo(L * (t + 0.12), sd * W * 0.62 * Math.sin(Math.PI * (t + 0.06))); x.stroke(); }
        }
      });
      x.restore();
    };
    // a full-blown rose seen from above: an outer ring of petals, an inner
    // one turned between them, the cup, and stamens; the petals parted by
    // fine lines of the ground
    // a full-blown rose: five broad outer petals with wavy rims, a ring of
    // smaller ones turned between them, and a heart of petals curling round
    // one another, each parted from the next by a line of the ground
    const rose = (x, px, py, R, rot, pal) => {
      const tint = (i) => { if (pal) x.fillStyle = pal[i]; };
      x.save(); x.translate(px, py); x.rotate(rot);
      tint(0);
      const petal = (a, d, w, h) => {
        x.save(); x.rotate(a); x.translate(0, -d);
        x.beginPath(); x.moveTo(-w * 0.55, h * 0.45);
        x.bezierCurveTo(-w * 1.05, -h * 0.1, -w * 0.7, -h * 0.75, -w * 0.25, -h * 0.62);
        x.quadraticCurveTo(0, -h * 0.82, w * 0.25, -h * 0.62);
        x.bezierCurveTo(w * 0.7, -h * 0.75, w * 1.05, -h * 0.1, w * 0.55, h * 0.45);
        x.closePath(); x.fill(); x.restore();
      };
      const part = (fn) => cut(x, () => { x.lineWidth = Math.max(1.3, R * 0.04); fn(); });
      for (let k = 0; k < 5; k++) petal((k / 5) * Math.PI * 2, R * 0.5, R * 0.62, R * 0.62);
      part(() => { for (let k = 0; k < 5; k++) { const a = ((k + 0.5) / 5) * Math.PI * 2 - Math.PI / 2; x.beginPath(); x.moveTo(Math.cos(a) * R * 0.4, Math.sin(a) * R * 0.4); x.quadraticCurveTo(Math.cos(a + 0.12) * R * 0.75, Math.sin(a + 0.12) * R * 0.75, Math.cos(a) * R * 1.05, Math.sin(a) * R * 1.05); x.stroke(); } });
      tint(1);
      for (let k = 0; k < 5; k++) petal(((k + 0.5) / 5) * Math.PI * 2, R * 0.3, R * 0.42, R * 0.4);
      part(() => { for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 - Math.PI / 2; x.beginPath(); x.moveTo(Math.cos(a) * R * 0.22, Math.sin(a) * R * 0.22); x.lineTo(Math.cos(a) * R * 0.55, Math.sin(a) * R * 0.55); x.stroke(); } });
      // the heart: a spiral of petal edges
      tint(2);
      x.beginPath(); x.arc(0, 0, R * 0.26, 0, Math.PI * 2); x.fill();
      part(() => {
        x.beginPath();
        for (let k = 0; k <= 36; k++) { const t = k / 36, a = t * Math.PI * 3.2, rr = R * (0.04 + 0.2 * t); if (k) x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else x.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
        x.stroke();
      });
      x.restore();
    };
    // a carnation from the side: a calyx and a fan of fringed petals
    const carnation = (x, px, py, R, ang, pal) => {
      x.save(); x.translate(px, py); x.rotate(ang);
      if (pal) x.fillStyle = pal[0];
      x.beginPath(); x.moveTo(-R * 0.16, R * 0.55); x.quadraticCurveTo(-R * 0.2, R * 0.05, -R * 0.05, -R * 0.05); x.lineTo(R * 0.05, -R * 0.05); x.quadraticCurveTo(R * 0.2, R * 0.05, R * 0.16, R * 0.55); x.closePath(); x.fill();
      if (pal) x.fillStyle = pal[1];
      for (let k = 0; k < 7; k++) {
        const a = -Math.PI / 2 + (k - 3) * 0.36;
        x.save(); x.rotate(a + Math.PI / 2); x.translate(0, -R * 0.08);
        x.beginPath(); x.moveTo(-R * 0.1, 0);
        // fringed tip
        x.lineTo(-R * 0.2, -R * 0.62);
        for (let j = 0; j <= 4; j++) x.lineTo(-R * 0.2 + j * R * 0.1, -R * (0.62 + (j % 2 ? 0.1 : 0.02)));
        x.lineTo(R * 0.1, 0); x.closePath(); x.fill();
        x.restore();
      }
      cut(x, () => { x.lineWidth = Math.max(1, R * 0.035); for (let k = 0; k < 6; k++) { const a = -Math.PI / 2 + (k - 2.5) * 0.36; x.beginPath(); x.moveTo(0, -R * 0.1); x.lineTo(Math.cos(a) * R * 0.6, Math.sin(a) * R * 0.6); x.stroke(); } });
      x.restore();
    };
    const bud = (x, px, py, R, ang) => {
      x.save(); x.translate(px, py); x.rotate(ang);
      x.beginPath(); x.moveTo(0, R * 0.5); x.bezierCurveTo(-R * 0.55, R * 0.1, -R * 0.3, -R * 0.7, 0, -R); x.bezierCurveTo(R * 0.3, -R * 0.7, R * 0.55, R * 0.1, 0, R * 0.5); x.fill();
      x.restore();
    };
    const stemPath = (x, pts, w) => { x.lineWidth = w; x.beginPath(); pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.stroke(); };
    // a spray: a stalk off the trail, leaves along it, a flower at its end,
    // the leaves in green silk, the flower in its own colours
    const spray = (x0, y0, x1, y1, flower, R, side, pal, fcol) => {
      const mx = (x0 + x1) / 2 + side * (y1 - y0) * 0.18, my = (y0 + y1) / 2 - side * (x1 - x0) * 0.18;
      const ang = Math.atan2(y1 - y0, x1 - x0);
      paint(PAL.stem, (x) => { x.lineWidth = 7; x.beginPath(); x.moveTo(x0, y0); x.quadraticCurveTo(mx, my, x1, y1); x.stroke(); });
      paint(PAL.leaf, (x) => {
        leaf(x, (x0 + mx) / 2, (y0 + my) / 2, ang - side * 1.0, R * 1.5, R * 0.42);
        leaf(x, x1 - Math.cos(ang) * R * 0.5, y1 - Math.sin(ang) * R * 0.5, ang - side * 2.2, R * 1.1, R * 0.32);
      });
      paint(PAL.leafDk, (x) => leaf(x, (mx + x1) / 2, (my + y1) / 2, ang + side * 1.15, R * 1.25, R * 0.36));
      paint(fcol, (x, c) => flower(x, x1, y1, R, ang + Math.PI / 2, c && pal));
    };
    for (const k of [0, 1]) {
      const cx = S * (0.25 + 0.5 * k), ph = k * 0.5, A = S * 0.075;
      const sx = (y) => cx + A * Math.sin(2 * Math.PI * (y / S + ph));
      const pts = [];
      for (let y = 0; y <= S; y += 8) pts.push([sx(y), y]);
      const yAt = (t) => ((t - ph + 2) % 1) * S; // where sin(2π(y/S+ph)) has phase t
      // the trail itself: a stout stem brocaded in olive silk, a thinner one
      // twined about it in a gilt thread
      paint(PAL.stem, (x) => stemPath(x, pts, 10));
      const tw = [];
      for (let y = 0; y <= S; y += 6) tw.push([sx(y) + 9 * Math.sin(y / S * Math.PI * 12), y]);
      paint(PAL.gold, (x) => stemPath(x, tw, 3.5));
      const yR = yAt(0.25), yL = yAt(0.75);
      // a rose out from each outer bend, a carnation from each inner one
      spray(sx(yR), yR + 30, sx(yR) + S * 0.13, yR - S * 0.03, rose, 92, -1, PAL.rose, PAL.rose[1]);
      spray(sx(yL), yL + 30, sx(yL) - S * 0.12, yL - S * 0.04, carnation, 96, 1, PAL.carn, PAL.carn[1]);
      // and between them a rosebud each way, off the straight of the stem
      for (const [t, sd] of [[0, 1], [0.5, -1]]) {
        const y = yAt(t);
        spray(sx(y), y + 18, sx(y) + sd * S * 0.075, y - S * 0.07, (c, px, py, R, a) => bud(c, px, py, R, a + sd * 0.3), 34, -sd, null, PAL.bud);
        paint(PAL.leaf, (x) => leaf(x, sx(y), y + 60, -Math.PI / 2 - sd * 2.3, 74, 22));
      }
    }
    // sprigs strewn in the ground between the trails: every other one only
    // in the satin of the ground, the rest brocaded small in a flower silk
    // of their own, so the ground is figured all over and the great flowers
    // are not islands in it
    let si = 0;
    for (const [px, py] of [[0.5, 0.1], [0.5, 0.6], [0.0, 0.35], [0.0, 0.85], [0.42, 0.36], [0.58, 0.86], [0.08, 0.1], [0.92, 0.6], [0.25, 0.5], [0.75, 0.0], [0.3, 0.97], [0.7, 0.47]]) {
      const x0 = px * S + (r() - 0.5) * 30, y0 = py * S + (r() - 0.5) * 30, a = (r() - 0.5) * 1.2;
      const at = (x, fn) => { x.save(); x.translate(x0, y0); x.rotate(a); x.scale(1.6, 1.6); fn(); x.restore(); };
      const stalk = (x) => at(x, () => { stemPath(x, [[0, 24], [0, -6]], 3); leaf(x, 0, 14, 0.5, 34, 10); leaf(x, 0, 8, Math.PI - 0.5, 30, 9); });
      const head = (x) => at(x, () => { for (let j = 0; j < 5; j++) { const aa = (j / 5) * Math.PI * 2 + 0.4; x.beginPath(); x.ellipse(Math.cos(aa) * 9, -10 + Math.sin(aa) * 9, 8, 6, aa, 0, Math.PI * 2); x.fill(); } });
      if (si++ % 2 === 0) {
        tone((x) => { stalk(x); head(x); });
      } else {
        paint(PAL.leafDk, stalk);
        paint(PAL.sprig[(si >> 1) % 3], head);
        // (its eye a stitch of gilt)
        paint(PAL.gold, (x) => at(x, () => { x.beginPath(); x.arc(0, -10, 3.2, 0, Math.PI * 2); x.fill(); }));
      }
    }
    const fd = F.getImageData(0, 0, S, S).data, md = M.getImageData(0, 0, S, S).data;
    // the thread colours, bled out past each shape's edge so the filtered
    // texture never fetches the empty ground at a petal's rim
    const tc = canvas(S), T2 = tc.getContext('2d');
    T2.fillStyle = PAL.leaf; T2.fillRect(0, 0, S, S);
    for (const b of [12, 6, 3]) { T2.filter = `blur(${b}px)`; for (let n = 0; n < 3; n++) for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) T2.drawImage(col, ox, oy); }
    T2.filter = 'none';
    T2.drawImage(col, 0, 0);
    // shading woven into the figure: each shape lighter toward its edge and
    // darker in its heart, the way the weaver shaded a petal in steps of
    // a lighter and darker thread (a blurred mask is near 1 deep inside)
    const deep = (src, px) => {
      const c = canvas(S), x = c.getContext('2d');
      x.filter = `blur(${px}px)`;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) x.drawImage(src, ox, oy);
      return x.getImageData(0, 0, S, S).data;
    };
    const fDeep = deep(fig, 5), mDeep = deep(met, 7);
    // the weave: a fine taffeta in the ground, satin floats running across
    // the figure, the brocading silk laid in wider passes
    const lay = canvas(S), hgt = canvas(S);
    const L = lay.getContext('2d'), H = hgt.getContext('2d');
    const li = L.createImageData(S, S), hi = H.createImageData(S, S);
    const slub = new Float32Array(S), crink = new Float32Array(S * 4);
    for (let i = 0; i < S; i++) slub[i] = (r() - 0.5) * 0.1;
    for (let i = 0; i < crink.length; i++) crink[i] = r();
    const sm = (a, b, t) => { t = Math.max(0, Math.min(1, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x, o = i * 4;
      const mt = md[o] / 255, fg = Math.max(fd[o] / 255, mt), sat = Math.max(0, fg - mt);
      const tabby = ((x >> 1) + (y >> 1)) & 1;
      const float = 0.5 + 0.5 * Math.sin((y % 5) / 5 * Math.PI * 2);
      const pass = crink[(y >> 2) * 4 + ((x >> 3) & 3)];
      // shade: 1 at a shape's edge, falling into its heart
      const shade0 = mt > 0.01 ? 1 - 0.65 * sm(0.5, 0.98, mDeep[o] / 255) : 1 - 0.45 * sm(0.6, 0.98, fDeep[o] / 255);
      // in steps of thread, light, middle and dark, each step biting into
      // the next a pass at a time (point rentré), as the weaver shaded it
      const shade = mt > 0.01 ? Math.round(shade0 * 3 + (((y >> 1) + (x >> 3)) & 1 ? 0.22 : -0.22)) / 3 : shade0;
      const h = 0.32 + 0.02 * tabby * (1 - fg) + slub[y] * 0.4 * (1 - fg) + sat * (0.15 + 0.05 * float + slub[x] * 0.4) + mt * (0.24 + 0.06 * Math.sin((x % 4) / 4 * Math.PI * 2) + 0.05 * pass);
      const v = Math.max(0, Math.min(255, h * 255));
      hi.data[o] = hi.data[o + 1] = hi.data[o + 2] = v; hi.data[o + 3] = 255;
      li.data[o] = fg * (0.25 + 0.75 * shade) * 255;
      li.data[o + 1] = Math.max(0, Math.min(255, (0.6 - 0.34 * sat - 0.2 * mt + 0.03 * (tabby - 0.5) * (1 - fg) + slub[y] * 0.25) * 255));
      li.data[o + 2] = mt * 255;
      li.data[o + 3] = 255;
    }
    L.putImageData(li, 0, 0);
    H.putImageData(hi, 0, 0);
    const soft = canvas(S), sx2 = soft.getContext('2d');
    sx2.filter = 'blur(0.6px)';
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) sx2.drawImage(hgt, ox, oy);
    return { layers: finish(lay, { srgb: false }), normal: heightToNormal(soft, 2.2), colour: finish(tc) };
  });
}
