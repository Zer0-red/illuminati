// Hand-knotted pile rugs, painted pixel by pixel the way a fragment shader
// would: signed distances give crisp anti-aliased motifs (border vine and
// rosettes, guard stripes, a lobed medallion with pendants, spandrels and a
// trellis field), then the pile adds abrash (the dye-lot bands of a real
// rug), traffic wear and knot grain. Sizes are in metres, so a design keeps
// its proportions on any rug. A runner tiles along its length.
//
// Pure arithmetic with no DOM, so it can run in a worker.
import { mulberry32 } from './util.js';

export const RUG_PALETTES = {
  crimson: { field: '#5e0c14', shade: '#4a0910', border: '#121831', medal: '#141c36', ink: '#160a09', gold: '#a87c38', ivory: '#cdbd98', rose: '#8c2424', green: '#1f3a2a', wear: '#7a5a48', camel: '#8a6a42' },
  indigo: { field: '#121a30', shade: '#0d1324', border: '#4e0c14', medal: '#520e16', ink: '#080607', gold: '#9e7a3c', ivory: '#c4b494', rose: '#7e2222', green: '#22382c', wear: '#4a4448', camel: '#7e603c' },
  umber: { field: '#3e2616', shade: '#301c10', border: '#141a1c', medal: '#1a2224', ink: '#0c0806', gold: '#96763e', ivory: '#b8a684', rose: '#642618', green: '#24302a', wear: '#5e4a3a', camel: '#70543a' },
  oxblood: { field: '#3a0b0e', shade: '#2c080b', border: '#1a2a22', medal: '#16261e', ink: '#0c0606', gold: '#94703a', ivory: '#bba98a', rose: '#6e1c1c', green: '#1c3226', wear: '#5a4038', camel: '#74583a' },
};

export const hex3 = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);

// value noise on a lattice that wraps every `px` x `py` cells
export function wrapNoise(seed, px, py) {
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

// texture size for a rug: `ppm` pixels a metre, but never more than `maxPx`
export function rugSize(wm, hm, ppm = 300, maxPx = 1.1e6) {
  let s = ppm;
  if (wm * hm * s * s > maxPx) s = Math.sqrt(maxPx / (wm * hm));
  return [Math.round(wm * s), Math.round(hm * s)];
}

export function weaveRug(wm, hm, { style = 'crimson', runner = false, seed = 7, ppm = 300, maxPx = 1.1e6 } = {}) {
  const pal = RUG_PALETTES[style];
  const C = {};
  for (const k in pal) C[k] = hex3(pal[k]);
  const [W, H] = rugSize(wm, hm, ppm, maxPx);
  const aa = 0.75 * Math.max(wm / W, hm / H);
  const D = new Uint8ClampedArray(W * H * 4);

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

  // a lancet leaf from (0,0) along angle `ang`, `L` long and `Wd` wide,
  // its tip curling over by `bend`
  function leaf(dx, dy, ang, L, Wd, bend, fill) {
    const ca = Math.cos(ang), sa3 = Math.sin(ang);
    const a = dx * ca + dy * sa3;
    if (a < -0.01 || a > L + 0.01) return;
    const t = Math.min(1, Math.max(0, a / L));
    const b = -dx * sa3 + dy * ca - bend * t * t * L;
    const half = Wd * Math.pow(Math.sin(Math.PI * t), 0.8);
    const d = Math.max(Math.abs(b) - half, -a, a - L);
    mix(C.ink, cov(d - 0.0035 * k));
    mix(fill, cov(d));
    // the midrib
    mix(C.ink, cov(Math.abs(b) - 0.0016 * k) * cov(d + 0.004 * k) * 0.7);
  }

  // Arabesque scrolls: a vine curling round on itself in every cell, the
  // cells turning alternately, a bud at each heart and a floret where four
  // cells meet. Fills the ground of medallions and spandrels.
  function scrolls(sx, sy, S, vine, bud, amt) {
    if (amt <= 0) return;
    const cx = Math.floor(sx / S), cy = Math.floor(sy / S);
    const ux = sx / S - cx - 0.5, uy = sy / S - cy - 0.5;
    const flip = (cx + cy) & 1 ? 1 : -1;
    const r = Math.hypot(ux, uy);
    const th = Math.atan2(uy, ux) * flip + cx * 1.9 + cy * 2.7;
    const a = 0.056, arm = Math.abs(fract((r / a - th) / (Math.PI * 2)) - 0.5) * Math.PI * 2 * a;
    const reach = sstep(0.56, 0.48, r) * sstep(0.03, 0.08, r);
    mix(C.ink, cov((arm - 0.05) * S) * reach * amt * 0.6);
    mix(vine, cov((arm - 0.032) * S) * reach * amt);
    mix(C.ink, cov((r - 0.11) * S) * amt);
    mix(bud, cov((r - 0.085) * S) * amt);
    mix(C.gold, cov((r - 0.035) * S) * amt);
    const rc = Math.hypot(0.5 - Math.abs(ux), 0.5 - Math.abs(uy));
    mix(C.ink, cov((rc - 0.075) * S) * amt);
    mix((cx + cy) & 1 ? C.ivory : C.rose, cov((rc - 0.055) * S) * amt);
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
    // herati: four lancet leaves about each flower, reaching for the corners
    const ex = fx - ccx, ey = fy - ccy;
    for (const [vx0, vy0] of [[gx / 2, 0], [-gx / 2, 0], [0, gy / 2], [0, -gy / 2]]) {
      if (ex * vx0 + ey * vy0 < 0) continue;
      const L = Math.hypot(vx0, vy0), ang = Math.atan2(vy0, vx0);
      const ox = ex - vx0 / L * L * 0.3, oy = ey - vy0 / L * L * 0.3;
      leaf(ox, oy, ang, L * 0.5, 0.011 * k, (vx0 + vy0 > 0 ? 0.25 : -0.25), par ? C.green : C.camel);
    }
    flower4(ex, ey, Math.min(gx, gy) * 0.16, par ? C.gold : C.ivory);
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
        if (Math.abs(x - ox) > sa * 1.16 || Math.abs(y - oy) > sb * 1.16) continue;
        const qx = (x - ox) / sa, qy = (y - oy) / sb;
        const rho = Math.hypot(qx, qy);
        if (rho > 1.15) continue;
        const th = Math.atan2(qy, qx);
        const R = 0.94 + 0.06 * Math.abs(Math.cos(th * 9));
        const dm = (rho - R) * Math.min(sa, sb);
        mix(C.ink, cov(dm - 0.008 * k));
        mix(C.gold, cov(dm - 0.004 * k));
        mix(C.medal, cov(dm + 0.006 * k));
        scrolls(Math.abs(x - ox), Math.abs(y - oy), 0.14 * k, C.camel, C.rose, cov(dm + 0.03 * k) * 0.8);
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
    // nothing reaches beyond the body and its pendants
    const mm = Math.min(a, b);
    if (Math.abs(dx) > a + 0.03 || Math.abs(dy) > b * 1.2 + mm * 0.13 + 0.06) return;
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
    {
      const ri0 = rho / 0.46, Ri0 = 0.86 + 0.14 * Math.pow(Math.abs(Math.cos(th * 4)), 3);
      scrolls(Math.abs(dx), dy, 0.15 * k, C.gold, heart, sstep(0.985, 0.94, rho / R) * sstep(1.0, 1.12, ri0 / Ri0) * 0.85);
    }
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
    if (di < -0.02 * k) {
      const sp = 0.075 * k, qx2 = fract(dx / sp + 0.5) - 0.5, qy2 = fract(dy / sp + 0.5) - 0.5;
      const odd = (Math.floor(dx / sp + 0.5) + Math.floor(dy / sp + 0.5)) & 1;
      const fade = cov(di + 0.03 * k) * 0.85;
      const dd = Math.abs(qx2) + Math.abs(qy2);
      mix(C.shade, cov((Math.abs(dd - 0.5) - 0.06) * sp) * fade);
      mix(C.ink, cov((Math.hypot(qx2, qy2) - 0.25) * sp) * fade);
      mix(odd ? C.gold : C.rose, cov((Math.hypot(qx2, qy2) - 0.19) * sp) * fade);
      mix(C.ivory, cov((Math.hypot(qx2, qy2) - 0.07) * sp) * fade);
    }
    mix(C.gold, cov(Math.abs(di + 0.026 * k) - 0.0025 * k) * 0.9);
    if (ri < Ri) rosette(dx, dy, m * 0.2);
  }

  const rows = (p0, p1) => { for (let py = p0; py < p1; py++) {
    const y = (py + 0.5) / H * hm;
    // abrash: each band of knotted rows is from a slightly different dye lot
    const bands = Math.max(4, Math.round(hm / 0.22));
    const ab = 1 + (abr(0.5, y / hm * bands) - 0.5) * 0.26;
    const abHue = (abr(2.5, y / hm * bands + 1.7) - 0.5) * 0.12;
    const y0 = y;
    for (let px = 0; px < W; px++) {
      // the pile leans and spreads: each tuft shows the colour of a knot
      // a little to one side, so no edge in the design is quite clean
      const x = (px + 0.5 + (rnd() - 0.5) * 1.3) / W * wm;
      const y = y0 + (rnd() - 0.5) * 1.3 / H * hm;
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
        let v = col[c] * ab * grain * (1 + (c === 0 ? abHue : c === 2 ? -abHue : 0));
        v += (C.wear[c] - v) * wear;
        D[o + c] = Math.max(0, Math.min(255, v * 255));
      }
      D[o + 3] = 255;
    }
  } };
  rows(0, H);
  return { W, H, data: D };
}
