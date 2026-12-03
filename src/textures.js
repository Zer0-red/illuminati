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

export function portrait(opts) {
  const key = 'portrait-' + opts.seed;
  return cached(key, () => {
    const W = 256, H = 340;
    const c = canvas(W, H), ctx = c.getContext('2d');
    const r = mulberry32(opts.seed);
    // dark varnished background
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.35, 10, W * 0.5, H * 0.5, H * 0.7);
    bg.addColorStop(0, opts.bg || '#3a2a18');
    bg.addColorStop(1, '#070504');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    // drapery hint
    ctx.fillStyle = 'rgba(80,10,10,0.35)';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.quadraticCurveTo(W * 0.3, H * 0.4, W * 0.08, H); ctx.lineTo(0, H);
    ctx.fill();
    // body / shoulders
    ctx.fillStyle = opts.coat || '#1a1a22';
    ctx.beginPath();
    ctx.moveTo(W * 0.1, H);
    ctx.bezierCurveTo(W * 0.12, H * 0.68, W * 0.3, H * 0.6, W * 0.5, H * 0.6);
    ctx.bezierCurveTo(W * 0.7, H * 0.6, W * 0.88, H * 0.68, W * 0.9, H);
    ctx.fill();
    // jabot / collar
    ctx.fillStyle = opts.collar || '#d8d0bf';
    ctx.beginPath();
    ctx.moveTo(W * 0.42, H * 0.6);
    ctx.lineTo(W * 0.58, H * 0.6);
    ctx.lineTo(W * 0.5, H * 0.8);
    ctx.fill();
    // sash/order medal
    if (opts.sash) {
      ctx.strokeStyle = opts.sash;
      ctx.lineWidth = 12;
      ctx.beginPath(); ctx.moveTo(W * 0.25, H * 0.68); ctx.lineTo(W * 0.72, H); ctx.stroke();
    }
    ctx.fillStyle = '#c9a24a';
    ctx.beginPath(); ctx.arc(W * 0.36, H * 0.76, 7, 0, Math.PI * 2); ctx.fill();
    // neck & face
    const skin = opts.skin || '#c8a88a';
    ctx.fillStyle = skin;
    ctx.fillRect(W * 0.45, H * 0.48, W * 0.1, H * 0.13);
    ctx.beginPath();
    ctx.ellipse(W * 0.5, H * 0.4, W * 0.13, H * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
    const shade = ctx.createLinearGradient(W * 0.37, 0, W * 0.63, 0);
    shade.addColorStop(0, 'rgba(0,0,0,0.45)');
    shade.addColorStop(0.55, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.2)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.ellipse(W * 0.5, H * 0.4, W * 0.13, H * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
    // hair / wig
    ctx.fillStyle = opts.hair || '#d9d4c8';
    ctx.beginPath();
    ctx.ellipse(W * 0.5, H * 0.3, W * 0.15, H * 0.08, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    if (opts.wig) {
      ctx.beginPath(); ctx.ellipse(W * 0.36, H * 0.4, W * 0.04, H * 0.06, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(W * 0.64, H * 0.4, W * 0.04, H * 0.06, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (opts.long) {
      ctx.fillRect(W * 0.36, H * 0.3, W * 0.06, H * 0.25);
      ctx.fillRect(W * 0.58, H * 0.3, W * 0.06, H * 0.25);
    }
    // eyes — the painters of this house always made the eyes too bright
    ctx.fillStyle = '#efe6d2';
    for (const ex of [0.455, 0.545]) {
      ctx.beginPath(); ctx.ellipse(W * ex, H * 0.39, 7, 3.6, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#120a06';
    for (const ex of [0.455, 0.545]) {
      ctx.beginPath(); ctx.arc(W * ex + 1, H * 0.39, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(40,20,10,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W * 0.47, H * 0.47); ctx.lineTo(W * 0.53, H * 0.47); ctx.stroke();
    if (opts.masked) {
      ctx.fillStyle = opts.masked;
      ctx.beginPath();
      ctx.ellipse(W * 0.5, H * 0.38, W * 0.14, H * 0.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#000';
      for (const ex of [0.455, 0.545]) {
        ctx.beginPath(); ctx.ellipse(W * ex, H * 0.385, 6, 3, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    // owl or eye motif in corner
    if (opts.motif) {
      ctx.globalAlpha = 0.6;
      ctx.drawImage(eyeEmblem().image, W * 0.74, H * 0.04, W * 0.22, W * 0.22);
      ctx.globalAlpha = 1;
    }
    // varnish crackle + darkening
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 0.6;
    for (let i = 0; i < 120; i++) {
      ctx.beginPath();
      let x = r() * W, y = r() * H;
      ctx.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (r() - 0.5) * 24; y += (r() - 0.5) * 24; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.75);
    v.addColorStop(0, 'rgba(60,40,0,0)');
    v.addColorStop(1, 'rgba(10,5,0,0.7)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
    grain(ctx, W, H, 16, opts.seed + 3);
    const t = finish(c, { aniso: 4 });
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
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
    const W = 64, H = 256;
    const c = canvas(W, H), ctx = c.getContext('2d');
    ctx.strokeStyle = 'rgba(240,236,226,0.95)';
    ctx.lineWidth = 1.2;
    for (let y = 10; y < H - 4; y += 2.2) {
      const t = y / H;
      const w = Math.sin(t * Math.PI) * W * 0.46;
      ctx.beginPath();
      ctx.moveTo(W / 2, y);
      ctx.quadraticCurveTo(W / 2 - w * 0.6, y - 6, W / 2 - w, y - 14);
      ctx.moveTo(W / 2, y);
      ctx.quadraticCurveTo(W / 2 + w * 0.6, y - 6, W / 2 + w, y - 14);
      ctx.stroke();
    }
    ctx.strokeStyle = '#d6cfbf';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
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
