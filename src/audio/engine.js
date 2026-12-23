import { loadAudioSettings, saveAudioSettings, sliderGain } from './settings.js';

// The Web Audio graph every sound plays through:
//
//   voices ─┬─> sfx bus ──────┐
//           └─> reverb send ──┤
//   music ─────> music bus ───┼─> master ─> limiter ─> speakers
//   ambience ──> amb bus ─────┘
//
// Nothing here loads a file: noise buffers and the reverb's impulse response
// are generated once when audio first unlocks.
//
// Browsers (Android Chrome in particular) only let audio start inside a user
// gesture, so the context is created and resumed on the first tap, click or
// key press, and re-resumed after the tab comes back into view.

const UNLOCK_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'];
const MAX_VOICES = 40;

export class AudioEngine {
  constructor({ storage } = {}) {
    this.storage = storage;
    this.settings = loadAudioSettings(storage);
    this.ctx = null;
    this.voices = 0;
    this.listeners = new Set();
    this.hidden = false;
    this.onUnlock = null;
    this.musicRest = 1; // level the music returns to after a duck
    this.ambLift = 1;
  }

  get running() {
    return !!this.ctx && this.ctx.state === 'running' && !this.hidden;
  }

  get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  // Wire the first-gesture unlock and tab visibility. Safe to call once in a browser.
  attach(win = window, doc = document) {
    const tryUnlock = () => {
      this.unlock();
      if (this.ctx && this.ctx.state === 'running') {
        for (const t of UNLOCK_EVENTS) win.removeEventListener(t, tryUnlock, true);
      }
    };
    this.rearm = () => {
      for (const t of UNLOCK_EVENTS) win.addEventListener(t, tryUnlock, true);
    };
    this.rearm();
    doc.addEventListener('visibilitychange', () => {
      this.hidden = doc.visibilityState === 'hidden';
      if (!this.ctx) return;
      if (this.hidden) this.ctx.suspend().catch(() => {});
      else {
        this.ctx.resume().catch(() => {});
        // Some phones want a fresh gesture after coming back.
        this.rearm();
      }
    });
  }

  unlock() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC({ latencyHint: 'interactive' });
      } catch {
        return;
      }
      this.build();
      if (this.onUnlock) this.onUnlock();
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  build() {
    const ctx = this.ctx;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -10;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.25;
    this.limiter.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.connect(this.limiter);
    this.sfx = ctx.createGain();
    this.music = ctx.createGain();
    this.amb = ctx.createGain();
    for (const b of [this.sfx, this.music, this.amb]) b.connect(this.master);

    // Short outdoor-ish reverb: a decaying noise impulse.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.4, 2.6);
    this.reverbOut = ctx.createGain();
    this.reverbOut.gain.value = 0.55;
    this.reverb.connect(this.reverbOut);
    this.reverbOut.connect(this.sfx);
    this.musicVerb = ctx.createGain();
    this.musicVerb.gain.value = 0.5;
    this.musicVerb.connect(this.reverb);

    // Ducking stage for the music under big explosions.
    this.duck = ctx.createGain();
    this.duck.connect(this.music);

    this.white = this.noiseBuffer(2, (out) => {
      for (let i = 0; i < out.length; i++) out[i] = Math.random() * 2 - 1;
    });
    this.brown = this.noiseBuffer(4, (out) => {
      let last = 0;
      for (let i = 0; i < out.length; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        out[i] = last * 3.5;
      }
    });
    this.pink = this.noiseBuffer(4, (out) => {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < out.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    });
    this.apply(true);
  }

  noiseBuffer(seconds, fill) {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    fill(buf.getChannelData(0));
    return buf;
  }

  impulse(seconds, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // A little pre-delay, then an exponential tail.
        d[i] = i < ctx.sampleRate * 0.012 ? 0 : (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      }
    }
    return buf;
  }

  // ---- settings ----------------------------------------------------------

  set(key, value) {
    this.settings[key] = value;
    saveAudioSettings(this.settings, this.storage);
    this.apply();
    this.notify();
  }

  toggleMute() {
    this.set('muted', !this.settings.muted);
    if (!this.settings.muted) this.unlock();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    for (const fn of this.listeners) fn(this.settings);
  }

  apply(instant = false) {
    if (!this.ctx) return;
    const s = this.settings;
    const t = this.ctx.currentTime;
    const ramp = (param, v) => {
      if (instant) param.value = v;
      else param.setTargetAtTime(v, t, 0.05);
    };
    ramp(this.master.gain, s.muted ? 0 : sliderGain(s.master));
    ramp(this.sfx.gain, sliderGain(s.sfx));
    ramp(this.music.gain, sliderGain(s.music) * 1.1);
    ramp(this.amb.gain, sliderGain(s.ambience) * this.ambLift);
  }

  // Films between phases: the music sits back and the wind and waves come
  // forward.
  setFilm(on) {
    this.musicRest = on ? 0.45 : 1;
    this.ambLift = on ? 1.8 : 1;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setTargetAtTime(this.musicRest, t, 0.25);
    this.apply();
  }

  // Briefly lower the music under a big hit.
  duckMusic(amount = 0.5, hold = 0.25) {
    if (!this.ctx) return;
    const g = this.duck.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime((1 - amount) * this.musicRest, t, 0.02);
    g.setTargetAtTime(this.musicRest, t + hold, 0.4);
  }

  // ---- voices ------------------------------------------------------------

  // An output chain for one sound: gain -> panner -> sfx bus (+ reverb send).
  // Returns null when audio is off or too many sounds are playing, so callers
  // can skip building the sound at all.
  voice({ pan = 0, gain = 1, verb = 0.2, life = 1, bus } = {}) {
    if (!this.running || this.settings.muted) return null;
    if (this.voices >= MAX_VOICES) return null;
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = gain;
    let out = g;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      out = p;
    }
    out.connect(bus || this.sfx);
    if (verb > 0) {
      const s = ctx.createGain();
      s.gain.value = verb;
      out.connect(s);
      s.connect(this.reverb);
    }
    this.voices++;
    setTimeout(() => {
      this.voices--;
      try {
        g.disconnect();
        out.disconnect();
      } catch {
        // already gone
      }
    }, (life + 0.3) * 1000);
    return g;
  }
}
