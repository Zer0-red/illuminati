// Keeping the game smooth on whatever machine it finds itself. Each tier of
// graphics sets what is drawn; within it, the resolution is let down a step
// at a time while frames come late and brought back when there is room. On
// 'auto' (the default) a machine that is still slow at the lowest resolution
// is moved down a tier, and the tier it settles on is remembered.

// ratio: the most device pixels per CSS pixel; pixels: the most in a frame,
// or a 4K screen asks for four times the work of a 1080p one
export const TIERS = {
  high: { ratio: 1.5, pixels: 3.7e6, shadow: 2048, shadowEvery: 2, lights: 8, occluders: 24, dust: 3200, lod: 1 },
  balanced: { ratio: 1.25, pixels: 2.1e6, shadow: 1024, shadowEvery: 3, lights: 6, occluders: 10, dust: 1600, lod: 1.5 },
  low: { ratio: 1, pixels: 1.05e6, shadow: 1024, shadowEvery: 4, lights: 4, occluders: 5, dust: 600, lod: 2.5 },
};
const ORDER = ['high', 'balanced', 'low'];
const FLOOR = 0.6;
const SLOW = 20, FAST = 17.6; // ms a frame

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

// A first guess, from the name of the graphics chip.
function guess(renderer) {
  const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  if (/swiftshader|llvmpipe|software|basic render|mali|adreno|powervr/i.test(name)) return 'low';
  if (/intel(?!.*\barc\b)|radeon(\(tm\))? (vega \d+ )?graphics/i.test(name)) return 'balanced';
  return 'high';
}

export class Performance {
  // apply(tier name, settings): the game sets itself to a tier.
  // resize(): the resolution has changed.
  constructor(renderer, { apply, resize }) {
    this.renderer = renderer;
    this.apply = apply;
    this.onResize = resize;
    const asked = new URLSearchParams(location.search).get('quality') || get('ordo-quality');
    this.choice = TIERS[asked] ? asked : 'auto';
    this.tier = this.choice === 'auto' ? (TIERS[get('ordo-auto')] ? get('ordo-auto') : guess(renderer)) : this.choice;
    this.scale = 1;
    this.reset();
  }

  get settings() { return TIERS[this.tier]; }

  // auto, high, balanced, low, round again
  cycle() {
    const all = ['auto', ...ORDER];
    this.choice = all[(all.indexOf(this.choice) + 1) % all.length];
    set('ordo-quality', this.choice);
    this.scale = 1;
    this.setTier(this.choice === 'auto' ? guess(this.renderer) : this.choice);
  }

  setTier(t) {
    this.tier = t;
    if (this.choice === 'auto') set('ordo-auto', t);
    this.apply(t, TIERS[t]);
    this.onResize();
    this.reset();
  }

  // the device pixels per CSS pixel to draw at now
  ratio(w, h) {
    const s = this.settings;
    return Math.min(devicePixelRatio, s.ratio, Math.sqrt(s.pixels / (w * h))) * this.scale;
  }

  // Start the measuring over, once shaders and buffers have settled.
  reset() {
    this.wait = 2500;
    this.sum = this.n = 0;
    this.calm = 0;
    this.full = 0; // ms a frame before the resolution was let down
    this.patience = 8000;
    this.stuck = false;
  }

  // Once a frame. `busy`: something passing (loading, painting) is taking time.
  frame(busy) {
    const now = performance.now(), ms = now - (this.last || now);
    this.last = now;
    if (busy || document.hidden || ms > 400) { this.sum = this.n = 0; return; }
    if (this.wait > 0) { this.wait -= ms; return; }
    this.sum += ms;
    this.n++;
    if (this.sum < 1200 || this.n < 12) return;
    const avg = this.sum / this.n;
    this.sum = this.n = 0;
    if (avg > SLOW) this.slower(avg);
    else if (avg < FAST) {
      this.calm += 1200;
      if (this.scale < 1 && this.calm >= this.patience) {
        this.raised = true;
        this.setScale(this.scale + 0.1);
      }
    } else this.calm = 0;
  }

  slower(avg) {
    this.calm = 0;
    // (what was just given back proved too much: wait longer before trying again)
    if (this.raised) { this.patience = Math.min(120000, this.patience * 2); this.raised = false; }
    if (this.stuck) return;
    if (this.scale > FLOOR) {
      if (this.scale === 1) this.full = avg;
      this.setScale(this.scale * Math.max(0.75, Math.min(0.93, Math.sqrt(16 / avg))));
      return;
    }
    const i = ORDER.indexOf(this.tier);
    // fewer pixels made no odds (a slow processor, or a screen held to thirty
    // frames to save the battery): do not blur the picture for nothing
    const helped = !this.full || avg < this.full * 0.88;
    if (this.choice === 'auto' && i < ORDER.length - 1) {
      this.scale = helped ? 0.8 : 1;
      this.setTier(ORDER[i + 1]);
    } else {
      if (!helped) this.setScale(1);
      this.stuck = true;
    }
  }

  setScale(s) {
    this.scale = Math.max(FLOOR, Math.min(1, Math.round(s * 20) / 20));
    this.calm = 0;
    this.wait = 500;
    this.onResize();
  }
}
