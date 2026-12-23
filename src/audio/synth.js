// Small building blocks for sounds made from oscillators and noise.
// Every helper takes the engine, a destination node and a start time, and
// schedules itself; nothing needs stopping by hand.

import { makeFilter } from './engine.js';

const EPS = 0.0001;

// Attack to `peak`, then an exponential fall to silence over `dur`.
export function env(param, t, { a = 0.005, peak = 1, dur = 0.3, hold = 0 } = {}) {
  param.setValueAtTime(EPS, t);
  param.exponentialRampToValueAtTime(Math.max(EPS, peak), t + a);
  if (hold > 0) param.setValueAtTime(Math.max(EPS, peak), t + a + hold);
  param.exponentialRampToValueAtTime(EPS, t + a + hold + dur);
}

// Filtered noise burst. f0 -> f1 sweeps the filter over the sound's length.
export function noise(e, dest, t, o = {}) {
  const ctx = e.ctx;
  const {
    buf = 'white',
    type = 'lowpass',
    f0 = 1000,
    f1 = f0,
    q = 0.8,
    a = 0.004,
    peak = 1,
    dur = 0.3,
    hold = 0,
    rate = 1,
  } = o;
  const src = ctx.createBufferSource();
  const b = e[buf];
  src.buffer = b;
  src.loop = true;
  src.playbackRate.value = rate;
  const f = makeFilter(ctx);
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + a + hold + dur);
  const g = ctx.createGain();
  env(g.gain, t, { a, peak, dur, hold });
  src.connect(f);
  f.connect(g);
  g.connect(dest);
  src.start(t, Math.random() * (b.duration - 0.5));
  src.stop(t + a + hold + dur + 0.05);
  return { src, f, g };
}

// Oscillator with a pitch glide f0 -> f1.
export function tone(e, dest, t, o = {}) {
  const ctx = e.ctx;
  const { type = 'sine', f0 = 440, f1 = f0, glide, a = 0.004, peak = 1, dur = 0.3, hold = 0, detune = 0 } = o;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.detune.value = detune;
  osc.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + (glide ?? a + hold + dur));
  const g = ctx.createGain();
  env(g.gain, t, { a, peak, dur, hold });
  osc.connect(g);
  g.connect(dest);
  osc.start(t);
  osc.stop(t + a + hold + dur + 0.05);
  return { osc, g };
}

// A run of tiny clicks spread over `span` seconds: gravel, crackle, splinters.
// One noise source serves them all, opened and retuned for each click, so a
// long patter costs no more than a single burst.
export function grains(e, dest, t, { count = 8, span = 0.3, f = 2000, spread = 0.6, q = 2, peak = 0.6, dur = 0.03, type = 'bandpass' } = {}) {
  const ctx = e.ctx;
  const src = ctx.createBufferSource();
  src.buffer = e.white;
  src.loop = true;
  const fl = makeFilter(ctx);
  fl.type = type;
  fl.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(EPS, t);
  src.connect(fl);
  fl.connect(g);
  g.connect(dest);
  let end = t;
  for (const c of grainTimes(count, span)) {
    // Clicks that would run into the last one wait for it.
    const at = Math.max(t + c, end);
    const len = dur * (0.5 + Math.random());
    fl.frequency.setValueAtTime(f * (1 - spread / 2 + Math.random() * spread), at);
    g.gain.setValueAtTime(EPS, at);
    g.gain.exponentialRampToValueAtTime(Math.max(EPS, peak * (0.4 + Math.random() * 0.6)), at + 0.004);
    end = at + 0.004 + len;
    g.gain.exponentialRampToValueAtTime(EPS, end);
  }
  src.start(t, Math.random() * (src.buffer.duration - 0.5));
  src.stop(end + 0.05);
}

// When each click falls, in order, thinning out toward the end.
function grainTimes(count, span) {
  return Array.from({ length: count }, () => Math.random() ** 1.6 * span).sort((a, b) => a - b);
}

// Metal: a few inharmonic partials ringing out.
export function clang(e, dest, t, { f = 320, dur = 0.9, peak = 0.35, ratios = [1, 2.76, 5.4, 8.93] } = {}) {
  ratios.forEach((r, i) => {
    tone(e, dest, t, { f0: f * r, dur: dur / (1 + i * 0.6), peak: peak / (1 + i * 0.8), a: 0.002 });
  });
}

// A lowpassed brass-like note: detuned saws with a filter that opens and closes.
export function brass(e, dest, t, { f = 220, dur = 0.6, peak = 0.25, bright = 2200, a = 0.05 } = {}) {
  const ctx = e.ctx;
  const filt = makeFilter(ctx);
  filt.type = 'lowpass';
  filt.Q.value = 1.2;
  filt.frequency.setValueAtTime(f * 1.2, t);
  filt.frequency.linearRampToValueAtTime(bright, t + a + 0.04);
  filt.frequency.exponentialRampToValueAtTime(f * 1.5, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(EPS, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.setValueAtTime(peak * 0.85, t + Math.max(a, dur - 0.12));
  g.gain.exponentialRampToValueAtTime(EPS, t + dur + 0.15);
  for (const d of [-7, 6]) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.detune.value = d;
    o.connect(filt);
    o.start(t);
    o.stop(t + dur + 0.2);
  }
  filt.connect(g);
  g.connect(dest);
}

export const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);
