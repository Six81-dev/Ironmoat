import { loadAudioSettings, saveAudioSettings, sliderGain } from './settings.js';

// The Web Audio graph every sound plays through:
//
//   voices ─┬─> sfx bus ─> levelling ─┐
//           └─> reverb send ─┘        │
//   music ─────> music bus ───────────┼─> master ─> limiter ─> soft clip ─> speakers
//   ambience ──> amb bus ─────────────┘
//
// Effects are levelled on their own, so a pile of explosions holds itself down
// instead of dragging the music under. The soft clip rounds off whatever gets
// past the limiter in its first moments, which would otherwise crackle.
//
// Recordings arrive on their own (samples.js, recorded.js); the reverb's
// impulse response and some noise buffers are generated once when audio first unlocks.
//
// Browsers (Android Chrome in particular) only let audio start inside a user
// gesture, so the context is created and resumed on the first tap, click or
// key press, and re-resumed after the tab comes back into view.

const UNLOCK_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'];
// Sounds at once. Past this the one nearest its end is faded out to make room,
// so a new sound is always heard.
const MAX_VOICES = 32;
const MAX_VOICES_TOUCH = 20;
// These bring the levels back to where they were with a single plain limiter.
const OUT_TRIM = 1.19;
const LEVEL_TRIM = 0.64;
const FADE_OUT = 0.012; // time constant for cutting a sound short without a click

// Output that is straight up to 0.7 and bends smoothly to stay under 1.
export function softClip(x) {
  const a = Math.abs(x);
  return a <= 0.7 ? x : Math.sign(x) * (0.7 + 0.29 * Math.tanh((a - 0.7) / 0.29));
}
const CLIP_RANGE = 4; // the curve covers inputs up to this

// Moves a param from wherever it is to `value`, starting at `t`: no jump, even
// in the middle of a ramp.
export function glide(param, value, t, tau) {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
  else {
    const v = param.value;
    param.cancelScheduledValues(t);
    param.setValueAtTime(v, t);
  }
  param.setTargetAtTime(value, t, tau);
}

// A filter that follows its sweeps in steps of a few milliseconds. The default
// works its coefficients out again for every sample, which is the heaviest job
// in a busy mix and one that phones can't keep up with.
export function makeFilter(ctx) {
  const f = ctx.createBiquadFilter();
  for (const p of [f.frequency, f.Q, f.gain, f.detune]) if (p && 'automationRate' in p) p.automationRate = 'k-rate';
  return f;
}

export class AudioEngine {
  // `touch` is for phones and tablets: more buffering, fewer sounds at once and
  // a shorter reverb, so the sound survives a busy processor.
  constructor({ storage, touch = false } = {}) {
    this.storage = storage;
    this.touch = touch;
    this.maxVoices = touch ? MAX_VOICES_TOUCH : MAX_VOICES;
    this.lead = 0.01;
    this.lastDuck = -9;
    this.settings = loadAudioSettings(storage);
    this.ctx = null;
    this.playing = []; // { g, nodes, until }
    this.listeners = new Set();
    this.hidden = false;
    this.onUnlock = null;
    this.musicRest = 1; // level the music returns to after a duck
    this.ambLift = 1;
  }

  get running() {
    return !!this.ctx && this.ctx.state === 'running' && !this.hidden;
  }

  // When a sound asked for now should start. The device renders a buffer at a
  // time, so a start at the clock's exact time is already in the past and its
  // attack would be cut off with a click.
  get now() {
    return this.ctx ? this.ctx.currentTime + this.lead : 0;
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
        this.ctx = new AC({ latencyHint: this.touch ? 0.06 : 'interactive' });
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
    this.limiter.threshold.value = -6;
    this.limiter.knee.value = 4;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.12;
    this.trim = ctx.createGain();
    this.trim.gain.value = OUT_TRIM / CLIP_RANGE;
    const clip = ctx.createWaveShaper();
    clip.curve = Float32Array.from({ length: 2049 }, (_, i) => softClip((i / 1024 - 1) * CLIP_RANGE));
    this.limiter.connect(this.trim);
    this.trim.connect(clip);
    clip.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.connect(this.limiter);
    this.sfx = ctx.createGain();
    this.music = ctx.createGain();
    this.amb = ctx.createGain();
    this.level = ctx.createDynamicsCompressor();
    this.level.threshold.value = -20;
    this.level.knee.value = 12;
    this.level.ratio.value = 5;
    this.level.attack.value = 0.004;
    this.level.release.value = 0.18;
    const levelTrim = ctx.createGain();
    levelTrim.gain.value = LEVEL_TRIM;
    this.sfx.connect(this.level);
    this.level.connect(levelTrim);
    for (const b of [levelTrim, this.music, this.amb]) b.connect(this.master);

    // Short outdoor-ish reverb: a decaying noise impulse.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(this.touch ? 1.5 : 2.4, 2.6);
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
    this.lead = Math.min(0.08, Math.max(0.01, (ctx.baseLatency || 0) + 0.006));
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
  // `rest` is how far back: 1 leaves the music as it is.
  setFilm(on, rest = 0.45) {
    this.musicRest = on ? rest : 1;
    this.ambLift = on ? 1.8 : 1;
    if (!this.ctx) return;
    glide(this.duck.gain, this.musicRest, this.now, 0.25);
    this.apply();
  }

  // Briefly lower the music under a big hit. Hits that keep coming lower it
  // less, so it never seems to drop out.
  duckMusic(amount = 0.5, hold = 0.25) {
    if (!this.ctx) return;
    const g = this.duck.gain;
    const t = this.now;
    if (t - this.lastDuck < 1.2) amount *= 0.5;
    this.lastDuck = t;
    glide(g, (1 - amount) * this.musicRest, t, 0.04);
    g.setTargetAtTime(this.musicRest, t + hold, 0.4);
  }

  // ---- voices ------------------------------------------------------------

  // An output chain for one sound: gain -> panner -> sfx bus (+ reverb send).
  // Returns null when audio is off, so callers can skip building the sound.
  voice({ pan = 0, gain = 1, verb = 0.2, life = 1, bus } = {}) {
    if (!this.running || this.settings.muted) return null;
    const ctx = this.ctx;
    if (this.playing.length >= this.maxVoices) this.makeRoom();
    const g = ctx.createGain();
    g.gain.value = gain;
    const nodes = [g];
    let out = g;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      out = p;
      nodes.push(p);
    }
    out.connect(bus || this.sfx);
    if (verb > 0) {
      const s = ctx.createGain();
      s.gain.value = verb;
      out.connect(s);
      s.connect(this.reverb);
      nodes.push(s);
    }
    const v = { g, nodes, life, until: this.now + life };
    this.playing.push(v);
    this.endLater(v);
    return g;
  }

  // Ends a voice once the audio clock says it is over. The clock stops while
  // the tab is hidden, so the timer alone can't tell.
  endLater(v) {
    const over = v.until + 0.2; // room for the last of the tail
    const left = over - this.ctx.currentTime;
    setTimeout(() => {
      if (v.ended) return;
      if (this.ctx.currentTime < over - 0.01) this.endLater(v);
      else this.end(v);
    }, Math.max(50, left * 1000));
  }

  end(v) {
    if (v.ended) return;
    v.ended = true;
    this.playing = this.playing.filter((x) => x !== v);
    glide(v.g.gain, 0, this.now, FADE_OUT);
    setTimeout(() => {
      for (const n of v.nodes) n.disconnect();
    }, 200);
  }

  makeRoom() {
    const t = this.now;
    const left = (v) => (v.until - t) / v.life;
    this.end(this.playing.reduce((a, b) => (left(b) < left(a) ? b : a)));
  }
}
