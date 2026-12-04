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

// ---------------------------------------------------------------- carpets
// Hand-knotted pile rugs, painted pixel by pixel the way a fragment shader
// would: signed distances give crisp anti-aliased motifs (border vine and
// rosettes, guard stripes, a lobed medallion with pendants, spandrels and a
// trellis field), then the pile adds abrash (the dye-lot bands of a real
// rug), traffic wear and knot grain. Sizes are in metres, so a design keeps
// its proportions on any rug. A runner tiles along its length.

const RUG_PALETTES = {
  crimson: { field: '#5e0c14', shade: '#4a0910', border: '#121831', medal: '#141c36', ink: '#160a09', gold: '#a87c38', ivory: '#cdbd98', rose: '#8c2424', green: '#1f3a2a', wear: '#7a5a48', camel: '#8a6a42' },
  indigo: { field: '#121a30', shade: '#0d1324', border: '#4e0c14', medal: '#520e16', ink: '#080607', gold: '#9e7a3c', ivory: '#c4b494', rose: '#7e2222', green: '#22382c', wear: '#4a4448', camel: '#7e603c' },
  oxblood: { field: '#3a0b0e', shade: '#2c080b', border: '#1a2a22', medal: '#16261e', ink: '#0c0606', gold: '#94703a', ivory: '#bba98a', rose: '#6e1c1c', green: '#1c3226', wear: '#5a4038', camel: '#74583a' },
};

const hex3 = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);

// value noise on a lattice that wraps every `px` x `py` cells
function wrapNoise(seed, px, py) {
  const r = mulberry32(seed), g = new Float32Array(px * py);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py, x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = g[y0 * px + x0], b = g[y0 * px + x1], c = g[y1 * px + x0], d = g[y1 * px + x1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

// petal outline radius for an n-petalled rosette
const petals = (th, n, R, depth = 0.3) => R * (1 - depth + depth * Math.pow(Math.abs(Math.cos(th * n / 2)), 0.6));

export function rugTexture(wm, hm, { style = 'crimson', runner = false, seed = 7, ppm = 300, maxPx = 1.1e6 } = {}) {
  return cached(`rug-${style}-${wm}-${hm}-${runner}`, () => {
    const pal = RUG_PALETTES[style];
    const C = {};
    for (const k in pal) C[k] = hex3(pal[k]);
    let s = ppm;
    if (wm * hm * s * s > maxPx) s = Math.sqrt(maxPx / (wm * hm));
    const W = Math.round(wm * s), H = Math.round(hm * s);
    const aa = 0.75 * Math.max(wm / W, hm / H);
    const cv = canvas(W, H), cx = cv.getContext('2d');
    const img = cx.createImageData(W, H), D = img.data;

    // border build-up, from the selvage inwards
    const B = Math.min(0.34, Math.max(0.2, Math.min(wm, hm) * 0.13));
    const k = B / 0.3;
    const e1 = 0.012 * k, e2 = 0.04 * k, e3 = 0.05 * k, e4 = B - 0.05 * k, e5 = B - 0.04 * k, e6 = B - 0.016 * k;
    const bw = e4 - e3;
    const sideLen = (L) => { const n = Math.max(1, Math.round((L - 2 * B) / (bw * 1.7))); return (L - 2 * B) / n; };
    const Px = runner ? 0 : sideLen(wm);
    const Py = runner ? hm / Math.max(1, Math.round(hm / (bw * 1.7))) : sideLen(hm);
    // field
    const fw = wm - 2 * B, fh = runner ? hm : hm - 2 * B;
    const gx = fw / Math.max(2, Math.round(fw / 0.2));
    const gy = runner ? hm / Math.max(2, Math.round(hm / 0.28)) : fh / Math.max(2, Math.round(fh / 0.28));
    const mcx = wm / 2, mcy = hm / 2;
    const ma = fw * (runner ? 0.3 : 0.34), mb = runner ? hm * 0.18 : Math.min(fh * 0.3, fw * 0.62);
    const sa = fw * 0.26, sb = Math.min(fh * 0.17, fw * 0.4);

    const abr = wrapNoise(seed, 4, Math.max(4, Math.round(hm / 0.22)));
    const wearN = wrapNoise(seed + 3, Math.max(3, Math.round(wm / 0.5)), Math.max(3, Math.round(hm / 0.5)));
    const fineN = wrapNoise(seed + 5, Math.max(8, Math.round(wm / 0.05)), Math.max(8, Math.round(hm / 0.05)));
    const rnd = mulberry32(seed + 9);

    const col = [0, 0, 0];
    const set = (c) => { col[0] = c[0]; col[1] = c[1]; col[2] = c[2]; };
    const mix = (c, t) => { if (t <= 0) return; if (t >= 1) return set(c); col[0] += (c[0] - col[0]) * t; col[1] += (c[1] - col[1]) * t; col[2] += (c[2] - col[2]) * t; };
    // coverage of a shape from its signed distance in metres (inside < 0)
    const cov = (d) => 1 - sstep(-aa, aa, d);

    function rosette(dx, dy, R) {
      const r = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
      if (r > R * 1.2) return;
      const rp = petals(th, 8, R, 0.32);
      mix(C.ink, cov(r - rp - 0.006 * k));
      mix(C.rose, cov(r - rp));
      mix(C.ivory, cov(r - R * 0.5));
      mix(C.ink, cov(Math.abs(r - R * 0.5) - 0.0035 * k));
      mix(C.gold, cov(r - petals(th + Math.PI / 8, 8, R * 0.3, 0.4)));
      mix(C.ink, cov(r - R * 0.09));
    }

    function borderBand(t, u, sLen, dCross) {
      // t across the band 0..1 (outer to inner), u along it in periods
      set(C.border);
      const U = fract(u);
      const vine = 0.5 + 0.3 * Math.sin(U * Math.PI * 2);
      const slope = 0.3 * Math.PI * 2 * Math.cos(U * Math.PI * 2) * bw / sLen;
      const dv = Math.abs((t - vine) * bw) / Math.sqrt(1 + slope * slope);
      mix(C.gold, cov(dv - 0.0055 * k));
      // leaves at the crests of the vine
      for (const [uc, tc, dir] of [[0.25, 0.8, -1], [0.75, 0.2, 1]]) {
        for (const side of [-1, 1]) {
          const lx = (U - uc - side * 0.09) * sLen, ly = (t - tc - dir * 0.02) * bw;
          const ang = side * 0.7 * dir, ca = Math.cos(ang), sa2 = Math.sin(ang);
          const a = lx * ca - ly * sa2, b = lx * sa2 + ly * ca;
          const le = Math.hypot(a / (0.034 * k), b / (0.014 * k)) - 1;
          mix(C.green, cov(le * 0.014 * k));
          mix(C.gold, cov(Math.abs(b) - 0.0015 * k) * cov(le * 0.014 * k + 0.004 * k));
        }
        // a bud on the outer side of each crest
        const bx = (U - uc) * sLen, by = (t - (tc + dir * -0.16)) * bw;
        const br = Math.hypot(bx, by);
        mix(C.ink, cov(br - 0.016 * k));
        mix(C.ivory, cov(br - 0.012 * k));
        mix(C.rose, cov(br - 0.006 * k));
      }
      // rosettes at the middle of each period, palmettes between
      const rx = (U - 0.5) * sLen, ry = (t - 0.5) * bw;
      rosette(rx, ry, bw * 0.36);
      const px2 = (U < 0.5 ? U : U - 1) * sLen, py2 = (t - 0.5) * bw;
      const pe = Math.hypot(px2 / (0.03 * k), py2 / (bw * 0.36)) - 1;
      mix(C.ink, cov(pe * 0.03 * k - 0.004 * k));
      mix(C.green, cov(pe * 0.03 * k));
      mix(C.ivory, cov(Math.hypot(px2 / (0.012 * k), py2 / (bw * 0.22)) - 1));
      mix(C.gold, cov(Math.hypot(px2, py2) - 0.007 * k));
    }

    function border(d, sAlong, sLen, corner, ccx, ccy) {
      if (d < e1) { set(C.ink); return; }
      if (d < e2) {
        // outer guard: ivory ground with a chain of small rose lozenges
        set(C.ivory);
        const p = 0.036 * k, u = fract(sAlong / p) - 0.5, tt = (d - (e1 + e2) / 2);
        const dz = Math.abs(u * p) + Math.abs(tt) * 1.1 - 0.011 * k;
        mix(C.ink, cov(dz - 0.003 * k));
        mix(C.rose, cov(dz));
        mix(C.ivory, cov(Math.hypot(u * p, tt) - 0.0035 * k));
        return;
      }
      if (d < e3) { set(C.gold); return; }
      if (d < e4) {
        if (corner) {
          set(C.border);
          rosette(ccx, ccy, bw * 0.42);
          return;
        }
        borderBand((d - e3) / bw, sAlong / sLen, sLen, d);
        mix(C.ink, cov(Math.min(d - e3, e4 - d) - 0.003 * k) * 0.8);
        return;
      }
      if (d < e5) { set(C.gold); return; }
      if (d < e6) {
        set(C.rose);
        const p = 0.03 * k, u = fract(sAlong / p) - 0.5;
        mix(C.ivory, cov(Math.hypot(u * p, d - (e5 + e6) / 2) - 0.0055 * k));
        return;
      }
      set(C.ink);
    }

    function flower4(dx, dy, R, fill) {
      const r = Math.hypot(dx, dy);
      if (r > R * 1.3) return;
      const th = Math.atan2(dy, dx);
      const rp = R * (0.45 + 0.55 * Math.pow(Math.abs(Math.cos(th * 2)), 0.8));
      mix(C.ink, cov(r - rp - 0.004 * k));
      mix(fill, cov(r - rp));
      mix(C.rose, cov(r - R * 0.25));
    }

    function field(x, y) {
      set(C.field);
      const fx = x - B, fy = runner ? y : y - B;
      // the trellis: a lozenge lattice with flowers in the cells
      const lu = fx / gx + fy / gy, lv = fx / gx - fy / gy;
      const du = Math.abs(fract(lu + 0.5) - 0.5), dv = Math.abs(fract(lv + 0.5) - 0.5);
      const unit = Math.hypot(gx, gy) / 2 / Math.SQRT2;
      const dl = Math.min(du, dv) * unit * 1.4;
      mix(C.shade, cov(dl - 0.009 * k));
      mix(C.gold, cov(dl - 0.0022 * k) * 0.55);
      const cu = Math.floor(lu) + 0.5, cvv = Math.floor(lv) + 0.5;
      const ccx = (cu + cvv) / 2 * gx, ccy = (cu - cvv) / 2 * gy;
      const par = (Math.floor(lu) + Math.floor(lv)) & 1;
      flower4(fx - ccx, fy - ccy, Math.min(gx, gy) * 0.2, par ? C.gold : C.ivory);
      // small knots where the trellis crosses
      const vu = Math.round(lu), vv = Math.round(lv);
      const vx = (vu + vv) / 2 * gx, vy = (vu - vv) / 2 * gy;
      const vr = Math.hypot(fx - vx, fy - vy);
      mix(C.ink, cov(vr - 0.011 * k));
      mix(C.ivory, cov(vr - 0.007 * k));

      // medallion(s)
      let my = y - mcy;
      if (runner) my = (fract((y - hm / 4) / (hm / 2)) - 0.5) * (hm / 2);
      medallion(x - mcx, my, ma, mb, runner ? C.camel : C.medal, runner ? C.medal : C.field);
      if (!runner) {
        // spandrels in the corners of the field
        for (const [ox, oy] of [[B, B], [wm - B, B], [B, hm - B], [wm - B, hm - B]]) {
          const qx = (x - ox) / sa, qy = (y - oy) / sb;
          const rho = Math.hypot(qx, qy);
          if (rho > 1.15) continue;
          const th = Math.atan2(qy, qx);
          const R = 0.94 + 0.06 * Math.abs(Math.cos(th * 9));
          const dm = (rho - R) * Math.min(sa, sb);
          mix(C.ink, cov(dm - 0.008 * k));
          mix(C.gold, cov(dm - 0.004 * k));
          mix(C.medal, cov(dm + 0.006 * k));
          for (let i = 0; i < 3; i++) {
            const a = (i + 0.5) / 3 * Math.PI / 2;
            const px3 = ox + Math.sign(mcx - ox) * Math.cos(a) * sa * 0.62, py3 = oy + Math.sign(mcy - oy) * Math.sin(a) * sb * 0.62;
            flower4(x - px3, y - py3, 0.034 * k, C.ivory);
          }
          rosette(x - ox, y - oy, Math.min(sa, sb) * 0.26);
        }
      } else {
        // a bar ties each medallion to the next
        if (Math.abs(my) > mb * 0.9) {
          mix(C.ink, cov(Math.abs(x - mcx) - 0.016 * k));
          mix(C.gold, cov(Math.abs(x - mcx) - 0.01 * k));
        }
      }
    }

    function medallion(dx, dy, a, b, fill, heart) {
      const qx = dx / a, qy = dy / b;
      // a p-norm under 2 draws the body to a point at either end
      const ax2 = Math.abs(qx), ay2 = Math.abs(qy);
      const rho = ax2 + ay2 === 0 ? 0 : Math.pow(Math.pow(ax2, 1.55) + Math.pow(ay2, 1.55), 1 / 1.55);
      const m = Math.min(a, b);
      // pendants above and below
      const pq = Math.abs(qy) - 1.2;
      const pr = Math.hypot(qx * a / m, pq * b / m) - 0.13;
      if (rho > 1.4 && pr > 0.1) return;
      const stem = Math.abs(qy) > 0.9 && Math.abs(qy) < 1.2 ? Math.abs(dx) - 0.012 * k : 1;
      mix(C.ink, cov(Math.min(pr * m, stem) - 0.006 * k));
      mix(C.gold, cov(Math.min(pr * m, stem)));
      mix(C.medal, cov(pr * m + 0.012 * k));
      flower4(dx, (Math.abs(qy) - 1.2) * b, 0.04 * k, C.ivory);
      // the lobed body
      const th = Math.atan2(qy, qx);
      const R = 0.93 + 0.07 * Math.abs(Math.cos(th * 8));
      const dm = (rho - R) * m;
      mix(C.ink, cov(dm - 0.009 * k));
      mix(C.gold, cov(dm - 0.004 * k));
      mix(fill, cov(dm + 0.016 * k));
      if (rho > R) return;
      // an echo of the scalloped edge, beaded, and a ring of flowers inside
      const echo = Math.abs(rho - R * 0.86) * m;
      mix(C.gold, cov(echo - 0.0028 * k) * 0.9);
      const nb = 48, bt = Math.round(th / (Math.PI * 2 / nb)) * (Math.PI * 2 / nb);
      const bqx = Math.cos(bt), bqy = Math.sin(bt);
      const bn = Math.pow(Math.pow(Math.abs(bqx), 1.55) + Math.pow(Math.abs(bqy), 1.55), 1 / 1.55);
      const Rb = (0.93 + 0.07 * Math.abs(Math.cos(bt * 8))) * 0.86 / bn;
      mix(C.ivory, cov(Math.hypot(dx - bqx * Rb * a, dy - bqy * Rb * b) - 0.006 * k));
      const ring = Math.abs(rho - 0.66) * m;
      mix(C.gold, cov(ring - 0.0025 * k) * 0.7);
      const n = 12, sec = Math.round(th / (Math.PI * 2 / n)) * (Math.PI * 2 / n);
      const sn = Math.pow(Math.pow(Math.abs(Math.cos(sec)), 1.55) + Math.pow(Math.abs(Math.sin(sec)), 1.55), 1 / 1.55);
      const fxp = Math.cos(sec) * 0.66 / sn * a, fyp = Math.sin(sec) * 0.66 / sn * b;
      flower4(dx - fxp, dy - fyp, 0.036 * k, (Math.round(th / (Math.PI * 2 / n)) & 1) ? C.ivory : C.rose);
      // the inner medallion: an ivory-rimmed red star with a gold rosette
      const ri = rho / 0.46, Ri = 0.86 + 0.14 * Math.pow(Math.abs(Math.cos(th * 4)), 3);
      const di = (ri - Ri) * m * 0.46;
      mix(C.ink, cov(di - 0.008 * k));
      mix(C.ivory, cov(di - 0.004 * k));
      mix(heart, cov(di + 0.012 * k));
      mix(C.gold, cov(Math.abs(di + 0.026 * k) - 0.0025 * k) * 0.9);
      if (ri < Ri) rosette(dx, dy, m * 0.2);
    }

    for (let py = 0; py < H; py++) {
      const y = (py + 0.5) / H * hm;
      // abrash: each band of knotted rows is from a slightly different dye lot
      const ab = 1 + (abr(0.5, y / hm * Math.max(4, Math.round(hm / 0.22))) - 0.5) * 0.16;
      for (let px = 0; px < W; px++) {
        const x = (px + 0.5) / W * wm;
        const dX = Math.min(x, wm - x), dY = runner ? 1e9 : Math.min(y, hm - y);
        const d = Math.min(dX, dY);
        if (d < B + aa) {
          const corner = !runner && dX < B && dY < B;
          const sideX = dX <= dY; // nearer a long side: run along y
          const sAlong = sideX ? (runner ? y : y - B) : x - B;
          const sLen = sideX ? Py : Px;
          const ccx = (x < wm / 2 ? x : wm - x) - B / 2, ccy = (y < hm / 2 ? y : hm - y) - B / 2;
          border(d, sAlong, sLen, corner && d >= e3 && d < e4 && dX < e4 && dY < e4, ccx, ccy);
          if (d > B - aa) {
            const bc = [col[0], col[1], col[2]];
            field(x, y);
            const t = sstep(B - aa, B + aa, d);
            col[0] = bc[0] + (col[0] - bc[0]) * t; col[1] = bc[1] + (col[1] - bc[1]) * t; col[2] = bc[2] + (col[2] - bc[2]) * t;
          }
        } else field(x, y);
        // pile: abrash, traffic wear, knot grain
        const nx = x / wm, ny = y / hm;
        const lane = runner ? 1 - Math.min(1, Math.abs(nx - 0.5) * 2.6) : (1 - Math.min(1, Math.abs(nx - 0.5) * 2.2)) * (1 - Math.min(1, Math.abs(ny - 0.5) * 1.6));
        const wear = Math.max(0, lane * (wearN(nx * Math.max(3, Math.round(wm / 0.5)), ny * Math.max(3, Math.round(hm / 0.5))) - 0.35)) * 0.5;
        const grain = 0.94 + 0.12 * rnd() + (fineN(nx * Math.max(8, Math.round(wm / 0.05)), ny * Math.max(8, Math.round(hm / 0.05))) - 0.5) * 0.1;
        const o = (py * W + px) * 4;
        for (let c = 0; c < 3; c++) {
          let v = col[c] * ab * grain;
          v += (C.wear[c] - v) * wear;
          D[o + c] = Math.max(0, Math.min(255, v * 255));
        }
        D[o + 3] = 255;
      }
    }
    cx.putImageData(img, 0, 0);
    const t = finish(cv, { aniso: 8 });
    if (!runner) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    else t.wrapS = THREE.ClampToEdgeWrapping;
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
