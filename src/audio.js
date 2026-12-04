// Entirely synthesized sound: a slow dark waltz for the ballroom, a low chant
// for the Sanctum, drones, piano stabs, footsteps and a heartbeat.

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.zoneGains = {};
    this.tension = 0;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume ?? 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(4.2, 2.6);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.55;
    this.reverb.connect(this.wet).connect(this.master);

    this.noiseBuf = this.makeNoise(2);

    // buses
    this.bus = {};
    for (const name of ['ambient', 'waltz', 'chant', 'crypt', 'sfx', 'heart']) {
      const g = ctx.createGain();
      g.gain.value = 0;
      const send = ctx.createGain();
      send.gain.value = name === 'heart' ? 0.05 : 0.6;
      g.connect(this.master);
      g.connect(send).connect(this.reverb);
      this.bus[name] = g;
    }
    this.bus.sfx.gain.value = 0.9;
    this.bus.heart.gain.value = 0;
    // the waltz is muffled when heard through walls
    this.waltzFilter = ctx.createBiquadFilter();
    this.waltzFilter.type = 'lowpass';
    this.waltzFilter.frequency.value = 6000;
    this.waltzIn = ctx.createGain();
    this.waltzIn.connect(this.waltzFilter).connect(this.bus.waltz);

    this.startAmbient();
    this.startCryptAmbience();
    this.nextBar = ctx.currentTime + 0.2;
    this.bar = 0;
    this.nextChant = ctx.currentTime + 0.5;
    this.chantStep = 0;
    this.nextPiano = ctx.currentTime + 8;
    this.nextHeart = ctx.currentTime;
    this.enabled = true;
    this.timer = setInterval(() => this.schedule(), 60);
  }

  impulse(seconds, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  makeNoise(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // ------------------------------------------------------------ beds

  startAmbient() {
    const ctx = this.ctx;
    const out = this.bus.ambient;
    // low drone: two detuned saws through a slowly breathing filter
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 220;
    f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.value = 0.12;
    for (const [n, det] of [[38, -6], [38, 7], [45, 0], [50, -3]]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = midi(n);
      o.detune.value = det;
      o.connect(f);
      o.start();
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lg = ctx.createGain();
    lg.gain.value = 120;
    lfo.connect(lg).connect(f.frequency);
    lfo.start();
    f.connect(g).connect(out);
    // wind: filtered noise
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    n.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 400;
    nf.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.value = 0.05;
    const wl = ctx.createOscillator();
    wl.frequency.value = 0.08;
    const wlg = ctx.createGain();
    wlg.gain.value = 250;
    wl.connect(wlg).connect(nf.frequency);
    wl.start();
    n.connect(nf).connect(ng).connect(out);
    n.start();
  }

  startCryptAmbience() {
    const ctx = this.ctx;
    const out = this.bus.crypt;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = 41;
    const g = ctx.createGain();
    g.gain.value = 0.25;
    o.connect(g).connect(out);
    o.start();
    this.dripAt = ctx.currentTime + 1;
  }

  drip(t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    const f0 = 1400 + Math.random() * 900;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.45, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(this.bus.crypt);
    o.start(t);
    o.stop(t + 0.2);
  }

  // ------------------------------------------------------------ waltz

  // D minor, slow and heavy: i – VI – iv – V, with a chromatic descent.
  get progression() {
    return [
      { bass: 38, chord: [62, 65, 69] },
      { bass: 37, chord: [61, 64, 69] },
      { bass: 34, chord: [62, 65, 70] },
      { bass: 33, chord: [61, 64, 67] },
      { bass: 31, chord: [62, 67, 70] },
      { bass: 34, chord: [62, 65, 70] },
      { bass: 33, chord: [61, 64, 67, 69] },
      { bass: 33, chord: [61, 64, 67] },
    ];
  }

  string(freq, t, dur, vol, dest) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.35, dur * 0.4));
    g.gain.setValueAtTime(vol, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.4);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1400;
    f.Q.value = 0.7;
    for (const det of [-8, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.detune.value = det;
      const vib = ctx.createOscillator();
      vib.frequency.value = 5 + Math.random();
      const vg = ctx.createGain();
      vg.gain.value = 4;
      vib.connect(vg).connect(o.detune);
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.5);
      vib.start(t);
      vib.stop(t + dur + 0.5);
    }
    f.connect(g).connect(dest);
  }

  pluck(freq, t, vol, dest, decay = 1.6) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    for (const [mult, amp] of [[1, 1], [2, 0.4], [3, 0.18], [4.01, 0.08]]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * mult;
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + decay + 0.05);
    }
    g.connect(dest);
  }

  scheduleBar(t) {
    const beat = 60 / 72;
    const p = this.progression[this.bar % 8];
    const dest = this.waltzIn;
    this.string(midi(p.bass), t, beat * 2.6, 0.09, dest);
    this.pluck(midi(p.bass - 12), t, 0.25, dest, 1.8);
    for (const b of [1, 2]) for (const n of p.chord) this.string(midi(n - 12), t + b * beat, beat * 0.75, 0.025, dest);
    // melody: a slow, sighing line every other bar
    const mel = [74, 73, 70, 69, 67, 70, 69, 69];
    if (this.bar % 2 === 0) this.string(midi(mel[this.bar % 8]), t, beat * 3, 0.035, dest);
    else this.string(midi(mel[this.bar % 8] - 1), t + beat, beat * 2, 0.03, dest);
    this.bar++;
  }

  // ------------------------------------------------------------ chant

  voice(freq, t, dur, vol, vowel, dest) {
    const ctx = this.ctx;
    const formants = vowel === 'a' ? [[700, 1], [1150, 0.6], [2700, 0.2]] : [[420, 1], [800, 0.6], [2400, 0.15]];
    const src = ctx.createOscillator();
    src.type = 'sawtooth';
    src.frequency.value = freq;
    const vib = ctx.createOscillator();
    vib.frequency.value = 4.5;
    const vg = ctx.createGain();
    vg.gain.value = 3;
    vib.connect(vg).connect(src.detune);
    const g = ctx.createGain();
    // a swell that cuts off sharply, like a recording played backwards
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.85);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    for (const [ff, amp] of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = ff;
      bp.Q.value = 8;
      const fg = ctx.createGain();
      fg.gain.value = amp;
      src.connect(bp).connect(fg).connect(g);
    }
    g.connect(dest);
    src.start(t);
    src.stop(t + dur + 0.05);
    vib.start(t);
    vib.stop(t + dur + 0.05);
  }

  drum(t, vol, dest) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + 1.3);
  }

  scheduleChant(t) {
    const step = this.chantStep++;
    const notes = [38, 38, 41, 38, 36, 38, 33, 38];
    const n = notes[step % notes.length];
    const dur = 2.1;
    this.voice(midi(n), t, dur, 0.22, step % 2 ? 'o' : 'a', this.bus.chant);
    this.voice(midi(n + 12), t, dur, 0.08, step % 2 ? 'o' : 'a', this.bus.chant);
    if (step % 4 === 0) this.voice(midi(n + 7), t, dur * 2, 0.06, 'o', this.bus.chant);
    this.drum(t + dur - 0.02, 0.5, this.bus.chant);
  }

  // ------------------------------------------------------------ piano

  piano(note, vol = 0.18, t = this.ctx.currentTime) {
    if (!this.enabled) return;
    this.pluck(midi(note), t, vol, this.bus.sfx, 3.2);
    this.pluck(midi(note) * 1.002, t, vol * 0.5, this.bus.sfx, 2.6);
  }

  // ------------------------------------------------------------ scheduler

  schedule() {
    const ctx = this.ctx;
    const ahead = ctx.currentTime + 0.25;
    const bar = (60 / 72) * 3;
    while (this.nextBar < ahead) {
      if (this.waltzLevel > 0.001) this.scheduleBar(this.nextBar);
      else this.bar++;
      this.nextBar += bar;
    }
    while (this.nextChant < ahead) {
      if (this.chantLevel > 0.001) this.scheduleChant(this.nextChant);
      this.nextChant += 2.1;
    }
    if (this.cryptLevel > 0.01 && ctx.currentTime > this.dripAt) {
      this.drip(ctx.currentTime + 0.05);
      this.dripAt = ctx.currentTime + 0.8 + Math.random() * 3.5;
    }
    if (ctx.currentTime > this.nextPiano) {
      // a lone, dissonant piano figure now and then, more often under pressure
      const base = 64 + Math.floor(Math.random() * 3) * 2;
      this.piano(base, 0.12 + this.tension * 0.12);
      this.piano(base + 1, 0.1 + this.tension * 0.12, ctx.currentTime + 0.9);
      if (Math.random() < 0.5) this.piano(base, 0.08, ctx.currentTime + 1.8);
      this.nextPiano = ctx.currentTime + 18 + Math.random() * 20 - this.tension * 12;
    }
    if (this.tension > 0.35 && ctx.currentTime > this.nextHeart) {
      const t = ctx.currentTime + 0.05;
      const interval = 1.05 - this.tension * 0.45;
      this.thump(t, 0.6);
      this.thump(t + 0.22, 0.4);
      this.nextHeart = ctx.currentTime + interval;
    }
  }

  thump(t, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(58, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.15);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(this.bus.heart);
    o.start(t);
    o.stop(t + 0.3);
  }

  // Called every frame with mix levels computed by the game.
  mix({ ambient, waltz, waltzMuffle, chant, crypt, tension, dt }) {
    if (!this.enabled) return;
    const now = this.ctx.currentTime;
    const set = (param, v) => param.setTargetAtTime(v, now, 0.25);
    this.waltzLevel = waltz;
    this.chantLevel = chant;
    this.cryptLevel = crypt;
    this.tension = tension;
    set(this.bus.ambient.gain, ambient);
    set(this.bus.waltz.gain, waltz * 1.4);
    set(this.bus.chant.gain, chant);
    set(this.bus.crypt.gain, crypt * 0.6);
    set(this.bus.heart.gain, Math.max(0, (tension - 0.3) * 1.4));
    set(this.waltzFilter.frequency, waltzMuffle ? 700 : 6000);
    void dt;
  }

  // ------------------------------------------------------------ one-shots

  noiseBurst(t, { freq = 800, q = 1, dur = 0.08, vol = 0.2, type = 'bandpass', dest } = {}) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest || this.bus.sfx);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.02);
  }

  footstep(surface, mode) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const soft = mode === 'sneak' ? 0.35 : mode === 'hurry' ? 1.3 : 0.8;
    if (surface === 'marble' || surface === 'flagstone' || surface === 'dalle' || surface === 'bluestone') {
      this.noiseBurst(t, { freq: 2400 + Math.random() * 600, q: 2.5, dur: 0.06, vol: 0.09 * soft });
      this.noiseBurst(t, { freq: 260, q: 1.5, dur: 0.09, vol: 0.12 * soft });
    } else {
      this.noiseBurst(t, { freq: 500 + Math.random() * 200, q: 1.2, dur: 0.1, vol: 0.12 * soft });
      this.noiseBurst(t, { freq: 140, q: 1, dur: 0.12, vol: 0.1 * soft });
    }
  }

  sfx(name) {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    switch (name) {
      case 'clue': {
        this.pluck(midi(62), t, 0.14, this.bus.sfx, 3);
        this.pluck(midi(69), t + 0.12, 0.1, this.bus.sfx, 3);
        this.pluck(midi(74), t + 0.24, 0.08, this.bus.sfx, 3.5);
        break;
      }
      case 'item': {
        this.pluck(midi(57), t, 0.16, this.bus.sfx, 2);
        this.pluck(midi(64), t + 0.08, 0.1, this.bus.sfx, 2.5);
        break;
      }
      case 'level': {
        for (const [i, n] of [50, 57, 62, 65, 69].entries()) this.pluck(midi(n), t + i * 0.12, 0.12, this.bus.sfx, 3.5);
        break;
      }
      case 'select':
        this.noiseBurst(t, { freq: 3000, q: 4, dur: 0.04, vol: 0.05 });
        break;
      case 'page':
        this.noiseBurst(t, { freq: 3500, q: 0.6, dur: 0.25, vol: 0.08, type: 'highpass' });
        break;
      case 'success':
        this.pluck(midi(62), t, 0.12, this.bus.sfx, 2);
        this.pluck(midi(66), t + 0.1, 0.12, this.bus.sfx, 2);
        this.pluck(midi(69), t + 0.2, 0.12, this.bus.sfx, 2.5);
        break;
      case 'fail':
        this.piano(50, 0.22);
        this.piano(51, 0.2, t + 0.02);
        break;
      case 'unlock':
        this.noiseBurst(t, { freq: 1800, q: 6, dur: 0.05, vol: 0.2 });
        this.noiseBurst(t + 0.18, { freq: 1200, q: 6, dur: 0.06, vol: 0.25 });
        this.noiseBurst(t + 0.3, { freq: 300, q: 2, dur: 0.15, vol: 0.2 });
        break;
      case 'door': {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(90, t);
        o.frequency.linearRampToValueAtTime(140, t + 1.4);
        o.frequency.linearRampToValueAtTime(70, t + 2.4);
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = 500;
        f.Q.value = 6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.08, t + 0.3);
        g.gain.linearRampToValueAtTime(0.0001, t + 2.6);
        o.connect(f).connect(g).connect(this.bus.sfx);
        o.start(t);
        o.stop(t + 2.7);
        this.drum(t + 2.4, 0.4, this.bus.sfx);
        break;
      }
      case 'gong': {
        for (const [m, a] of [[1, 1], [2.76, 0.5], [5.4, 0.25], [8.9, 0.1]]) {
          const o = ctx.createOscillator();
          o.frequency.value = 55 * m;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.3 * a, t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 6);
          o.connect(g).connect(this.bus.sfx);
          o.start(t);
          o.stop(t + 6);
        }
        break;
      }
      case 'caught':
        this.sfx('gong');
        this.piano(38, 0.3);
        this.piano(39, 0.3, t + 0.03);
        break;
      case 'whisper':
        for (let i = 0; i < 5; i++) this.noiseBurst(t + i * 0.09 + Math.random() * 0.05, { freq: 2500 + Math.random() * 2000, q: 3, dur: 0.12, vol: 0.05 });
        break;
      case 'alarm':
        this.piano(62, 0.25);
        this.piano(63, 0.25, t + 0.15);
        break;
    }
  }
}
