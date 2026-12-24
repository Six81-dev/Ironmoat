import { T } from '../intro/timeline.js';
import { glide } from './engine.js';
import { brass, clang, grains, noise, tone } from './synth.js';

// The sound of the studio intro, all on one voice, so a skip fades it at once.
// The browser may take a moment to start the sound after the tap: it then
// joins in wherever the picture has got to.

export class IntroSound {
  constructor(engine) {
    this.e = engine;
    this.v = null;
    this.on = false;
  }

  begin() {
    this.on = true;
    this.v = null;
  }

  follow(time) {
    if (!this.on || this.v || !this.e.running) return;
    const e = this.e;
    this.v = e.voice({ gain: 1.2, verb: 0.4, life: T.end + 1.5 });
    this.on = false;
    if (this.v) score(e, this.v, e.now - time, time);
  }

  stop() {
    this.on = false;
    if (this.v) glide(this.v.gain, 0, this.e.now, 0.08);
    this.v = null;
  }
}

// `zero` is when the intro began by the audio clock; what falls before `from`
// is left out.
export function score(e, v, zero, from = 0) {
  const at = (t, play) => {
    if (t >= from) play(zero + t);
  };
  // The fuse catches, and runs from letter to letter.
  at(T.fuse - 0.12, (t) => {
    noise(e, v, t, { type: 'highpass', f0: 1800, f1: 6000, a: 0.02, dur: 0.35, peak: 0.5 });
    tone(e, v, t, { f0: 62, f1: 44, a: 0.05, dur: 1.1, peak: 0.6 });
  });
  const run = T.lift - T.fuse;
  at(T.fuse, (t) => {
    noise(e, v, t, { type: 'bandpass', f0: 3200, f1: 7000, q: 1.2, a: 0.1, hold: run - 0.3, dur: 0.4, peak: 0.13 });
    noise(e, v, t, { buf: 'brown', type: 'lowpass', f0: 120, f1: 700, a: run, dur: 0.35, peak: 0.7 });
    tone(e, v, t, { type: 'sawtooth', f0: 36.7, f1: 73.4, a: run, dur: 0.35, peak: 0.1 });
  });
  for (let i = 0; i < 7; i++) {
    at(T.fuse + i * T.gap, (t) => {
      noise(e, v, t, { type: 'bandpass', f0: 1600 + i * 260, f1: 4200, q: 2.5, a: 0.008, dur: 0.22, peak: 0.3 });
      clang(e, v, t, { f: 520 + i * 60, dur: 0.35, peak: 0.05 });
      grains(e, v, t, { count: 10, span: 0.5, f: 4200, peak: 0.3, dur: 0.02 });
    });
  }
  // They draw back: a breath in.
  at(T.lift, (t) => {
    noise(e, v, t, { type: 'bandpass', f0: 300, f1: 2600, q: 1, a: T.slam - T.lift - 0.04, dur: 0.03, peak: 0.55 });
    tone(e, v, t, { f0: 70, f1: 210, a: T.slam - T.lift - 0.04, dur: 0.03, peak: 0.3 });
  });
  // The strike.
  at(T.slam, (t) => {
    noise(e, v, t, { type: 'highpass', f0: 2200, dur: 0.05, peak: 0.9 });
    tone(e, v, t, { f0: 105, f1: 27, dur: 1.7, peak: 1.2 });
    noise(e, v, t, { buf: 'brown', rate: 1.4, type: 'lowpass', f0: 2600, f1: 90, dur: 1.9, peak: 1.1 });
    clang(e, v, t, { f: 147, dur: 2.6, peak: 0.34 });
    clang(e, v, t + 0.012, { f: 391, dur: 1.5, peak: 0.16, ratios: [1, 2.4, 4.1, 6.7] });
    grains(e, v, t + 0.08, { count: 26, span: 1.3, f: 2400, spread: 1.2, peak: 0.35 });
    brass(e, v, t + 0.03, { f: 73.4, dur: 1.9, peak: 0.2, bright: 1500, a: 0.04 });
    brass(e, v, t + 0.03, { f: 110, dur: 1.9, peak: 0.13, bright: 1700, a: 0.06 });
  });
  // The metal ticks and hisses as it cools.
  at(T.slam + 0.5, (t) => noise(e, v, t, { type: 'highpass', f0: 5200, f1: 2600, a: 0.15, dur: 1, peak: 0.07 }));
  // A blade drawn from end to end, ringing at the tip, over a rising chord.
  at(T.gild - 0.05, (t) => {
    const l = T.gilded - T.gild;
    noise(e, v, t, { type: 'bandpass', f0: 2400, f1: 9000, q: 5, a: l, dur: 0.25, peak: 0.3 });
    tone(e, v, t, { f0: 1900, f1: 3520, a: l, dur: 0.3, peak: 0.035 });
    for (const [f, p] of [[146.8, 0.13], [220, 0.11], [293.7, 0.1], [370, 0.07]]) brass(e, v, t + 0.1, { f, dur: 1.7, peak: p, bright: 2600, a: 0.55 });
  });
  at(T.gilded, (t) => clang(e, v, t, { f: 1760, dur: 1.5, peak: 0.12, ratios: [1, 1.5, 2.76, 4.07] }));
  // Down into the eye.
  at(T.dive - 0.1, (t) => {
    const l = T.end - T.dive;
    noise(e, v, t, { type: 'bandpass', f0: 240, f1: 1500, q: 0.8, a: l * 0.75, dur: 0.35, peak: 0.6 });
    tone(e, v, t, { f0: 95, f1: 30, a: l * 0.6, dur: 0.6, peak: 0.7 });
  });
}
