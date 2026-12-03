// Procedurally painted canvas textures. No image assets are shipped.
import * as THREE from 'three';
import { mulberry32 } from './util.js';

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

// Converts a greyscale height canvas into a tangent-space normal map.
function heightToNormal(src, strength = 2) {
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
    const lat = new Float32Array(P * P * 4).map(() => r());
    const noise = (x, y, per) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const L = (a, b) => lat[(((a % per) + per) % per) + (((b % per) + per) % per) * per * 2];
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

export function carpet() {
  return cached('carpet', () => {
    const W = 256, H = 1024;
    const c = canvas(W, H), ctx = c.getContext('2d');
    ctx.fillStyle = '#4a0910';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#8a6a2a';
    ctx.lineWidth = 6;
    ctx.strokeRect(14, -10, W - 28, H + 20);
    ctx.lineWidth = 2;
    ctx.strokeRect(26, -10, W - 52, H + 20);
    ctx.fillStyle = 'rgba(140,100,40,0.35)';
    for (let y = 40; y < H; y += 128) {
      ctx.save();
      ctx.translate(W / 2, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-26, -26, 52, 52);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(W / 2, y + 64, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    grain(ctx, W, H, 22, 9);
    return finish(c);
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
    const motif = () => {
      x.fillStyle = '#fff';
      x.strokeStyle = '#fff';
      x.lineCap = 'round';
      // the pomegranate, its crown and its seeds
      ellipse(0, 20, 64, 80);
      x.fill();
      mirror(() => {
        x.beginPath();
        x.moveTo(0, -52); x.quadraticCurveTo(8, -100, 0, -128); x.quadraticCurveTo(-8, -100, 0, -52);
        x.moveTo(10, -56); x.quadraticCurveTo(30, -92, 32, -114); x.quadraticCurveTo(16, -96, 2, -60);
        x.moveTo(24, -50); x.quadraticCurveTo(52, -70, 62, -94); x.quadraticCurveTo(40, -82, 18, -56);
        x.fill();
      });
      cut(() => {
        x.lineWidth = 6;
        ellipse(0, 22, 47, 61);
        x.stroke();
        for (let gy = -24; gy <= 70; gy += 15) {
          for (let gx = -40; gx <= 40; gx += 15) {
            const ox = gx + ((Math.round((gy + 24) / 15) % 2) * 7.5);
            if ((ox / 36) ** 2 + ((gy - 22) / 48) ** 2 < 1) { ellipse(ox, gy, 4.2, 5.2); x.fill(); }
          }
        }
      });
      ellipse(0, 22, 15, 21);
      x.fill();
      // acanthus sweeping round it from the stem, curling out at the top
      mirror(() => {
        x.beginPath();
        x.moveTo(16, 132);
        x.bezierCurveTo(70, 140, 150, 110, 172, -10);
        x.bezierCurveTo(186, -100, 150, -190, 82, -228);
        x.bezierCurveTo(52, -244, 22, -244, 6, -236);
        x.bezierCurveTo(44, -220, 128, -170, 130, -100);
        x.bezierCurveTo(134, -30, 128, 76, 24, 116);
        x.closePath();
        x.fill();
        // scalloped outer edge and the lobes between the fingers
        cut(() => {
          const pts = [[150, 96], [174, 40], [182, -24], [178, -84], [160, -146], [126, -196], [84, -226]];
          for (const [px, py] of pts) { ellipse(px + 7, py, 11, 9, Math.atan2(py, px)); x.fill(); }
          // the midrib, and veins off it
          x.lineWidth = 3.2;
          x.beginPath();
          x.moveTo(30, 124); x.bezierCurveTo(130, 110, 158, 0, 152, -80); x.bezierCurveTo(140, -150, 100, -204, 40, -234);
          x.stroke();
          x.lineWidth = 2.2;
          for (const [a, b2, c2, d2] of [[128, 60, 158, 30], [140, -10, 168, -40], [136, -80, 160, -120], [112, -150, 132, -186], [100, 92, 130, 112]]) {
            x.beginPath(); x.moveTo(a, b2); x.lineTo(c2, d2); x.stroke();
          }
        });
        // pointed lobes standing off the outer edge, curling upward
        for (const [px, py, ang, L] of [[168, 70, -0.2, 52], [186, -8, -0.55, 58], [182, -96, -0.9, 52], [150, -170, -1.25, 44]]) {
          x.save(); x.translate(px - 12, py); x.rotate(ang); leafShape(L, 13); x.fill(); x.restore();
        }
        // the curl: a volute coming off the leaf tip
        x.lineWidth = 9;
        x.beginPath();
        for (let k = 0; k <= 40; k++) {
          const t = k / 40, ang = -Math.PI * 0.2 + t * Math.PI * 2.1, r = 34 * (1 - t * 0.78);
          const px = 112 + Math.cos(ang) * r, py = -236 + Math.sin(ang) * r;
          if (k) x.lineTo(px, py); else x.moveTo(px, py);
        }
        x.stroke();
        ellipse(112, -236, 7, 7);
        x.fill();
        // tendrils and small leaves along the stem
        x.lineWidth = 7;
        x.beginPath(); x.moveTo(0, 120); x.bezierCurveTo(4, 170, 0, 210, 0, 244); x.stroke();
        x.save(); x.translate(4, 196); x.rotate(0.5); leafShape(64, 18); x.fill(); x.restore();
        x.save(); x.translate(2, 236); x.rotate(-0.35); leafShape(48, 14); x.fill(); x.restore();
        x.lineWidth = 4;
        x.beginPath(); x.moveTo(150, 110); x.bezierCurveTo(196, 140, 214, 100, 196, 82); x.stroke();
        ellipse(192, 86, 6, 6);
        x.fill();
      });
    };
    const rosette = () => {
      x.fillStyle = '#fff';
      x.strokeStyle = '#fff';
      for (let k = 0; k < 8; k++) {
        x.save(); x.rotate((k / 8) * Math.PI * 2); leafShape(56, 15); x.fill(); x.restore();
        x.save(); x.rotate(((k + 0.5) / 8) * Math.PI * 2); x.translate(40, 0); leafShape(30, 8); x.fill(); x.restore();
      }
      cut(() => { ellipse(0, 0, 20, 20); x.fill(); });
      ellipse(0, 0, 11, 11);
      x.fill();
      cut(() => {
        x.lineWidth = 2;
        for (let k = 0; k < 8; k++) { x.save(); x.rotate((k / 8) * Math.PI * 2); x.beginPath(); x.moveTo(24, 0); x.lineTo(50, 0); x.stroke(); x.restore(); }
      });
      // sprays to either side, on a curving stem
      for (const sd of [-1, 1]) {
        x.save(); x.scale(sd, 1);
        x.lineWidth = 4;
        x.beginPath(); x.moveTo(60, 0); x.bezierCurveTo(90, -20, 110, 10, 132, -6); x.stroke();
        for (const [px, py, a, L] of [[78, -8, -0.9, 36], [96, -2, 0.8, 34], [112, -6, -0.7, 30], [128, -6, 0.1, 30]]) {
          x.save(); x.translate(px, py); x.rotate(a); leafShape(L, 9); x.fill(); x.restore();
        }
        x.restore();
      }
    };
    const at = (cx, cy, fn) => {
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        x.save(); x.translate(cx + ox, cy + oy); fn(); x.restore();
      }
    };
    const scaled = (k, fn) => () => { x.scale(k, k); fn(); };
    at(S * 0.25, S * 0.25, scaled(1.12, motif));
    at(S * 0.75, S * 0.75, scaled(1.12, motif));
    at(S * 0.75, S * 0.25, scaled(1.7, rosette));
    at(S * 0.25, S * 0.75, scaled(1.7, rosette));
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
    for (let y = 0; y < S; y++) for (let xx = 0; xx < S; xx++) {
      const i = y * S + xx, k = mask[i];
      // twill on the diagonal in the ground, long satin floats across the motif
      const twill = 0.5 + 0.5 * Math.sin(((xx + y) % 6) / 6 * Math.PI * 2);
      const satin = 0.5 + 0.5 * Math.sin((y % 4) / 4 * Math.PI * 2);
      const h = 0.35 + 0.35 * k + 0.1 * (twill * (1 - k) + satin * k) + slub[y] * (1 - k) + slub[xx] * k;
      const o = i * 4;
      hi.data[o] = hi.data[o + 1] = hi.data[o + 2] = Math.max(0, Math.min(255, h * 255));
      hi.data[o + 3] = 255;
      const rough = 0.86 - 0.44 * k + 0.05 * (twill - 0.5) * (1 - k) + slub[y] * 0.3;
      ri.data[o] = ri.data[o + 1] = ri.data[o + 2] = Math.max(0, Math.min(255, rough * 255));
      ri.data[o + 3] = 255;
    }
    hx.putImageData(hi, 0, 0);
    rx.putImageData(ri, 0, 0);
    const normal = heightToNormal(hc, 3);
    const rough = finish(rc, { srgb: false });
    return { normal, rough };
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

export function banner() {
  return cached('banner', () => {
    const W = 256, H = 768;
    const c = canvas(W, H), ctx = c.getContext('2d');
    ctx.fillStyle = '#3d0509';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, H - 90); ctx.lineTo(W / 2, H); ctx.lineTo(0, H - 90);
    ctx.closePath();
    ctx.fill();
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.5)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.04)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.25)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.05)');
    g.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#a07a30';
    ctx.lineWidth = 6;
    ctx.stroke();
    const emblem = eyeEmblem().image;
    ctx.drawImage(emblem, W * 0.1, H * 0.25, W * 0.8, W * 0.8);
    grain(ctx, W, H, 12, 71);
    const t = finish(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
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
  const c = canvas(W, H), ctx = c.getContext('2d');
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
    // an ostrich plume: a tapering shaft with long, soft barbs that sweep
    // toward the tip and break into loose wisps at the edges
    const W = 128, H = 512;
    const c = canvas(W, H), ctx = c.getContext('2d');
    const r = mulberry32(31);
    ctx.lineCap = 'round';
    for (let y = 16; y < H - 4; y += 1.4) {
      const t = y / H;
      const full = Math.pow(Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5), 0.6) * (1 - Math.pow(Math.max(0, t - 0.82) / 0.18, 2) * 0.55);
      for (const side of [-1, 1]) {
        const w = full * W * 0.47 * (0.78 + r() * 0.3);
        const lift = 18 + r() * 22 * (1 - t);
        const a = 0.22 + r() * 0.5;
        const g = 226 + r() * 22;
        ctx.strokeStyle = `rgba(${g},${g - 6},${g - 18},${a})`;
        ctx.lineWidth = 0.7 + r() * 0.9;
        ctx.beginPath();
        ctx.moveTo(W / 2, y);
        ctx.bezierCurveTo(W / 2 + side * w * 0.35, y - lift * 0.2, W / 2 + side * w * 0.8, y - lift * 0.55, W / 2 + side * w, y - lift + (r() - 0.5) * 6);
        ctx.stroke();
      }
    }
    const shaft = ctx.createLinearGradient(0, 0, 0, H);
    shaft.addColorStop(0, 'rgba(214,206,190,1)');
    shaft.addColorStop(1, 'rgba(214,206,190,0.4)');
    ctx.fillStyle = shaft;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 1.6, 0); ctx.lineTo(W / 2 + 1.6, 0); ctx.lineTo(W / 2 + 0.4, H); ctx.lineTo(W / 2 - 0.4, H);
    ctx.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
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
