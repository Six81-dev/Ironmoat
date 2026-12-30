import { T } from '../intro/timeline.js';
import { glide } from './engine.js';

// The sound of the studio intro, all on one voice, so a skip fades it at once.
// The browser may take a moment to start the sound after the tap, and its
// recordings a moment to load: it then joins in wherever the picture has got to.

export class IntroSound {
  constructor(engine, samples) {
    this.e = engine;
    this.samples = samples;
    this.v = null;
    this.on = false;
  }

  begin() {
    this.on = true;
    this.v = null;
  }

  follow(time) {
    if (!this.on || this.v || !this.e.running) return;
    if (!this.samples.pick('iSlam')) return; // not loaded yet
    this.v = this.e.voice({ gain: 1, verb: 0.2, life: T.end + 1.5 });
    this.on = false;
    if (this.v) score(this.samples, this.v, this.e.now - time, time);
  }

  stop() {
    this.on = false;
    if (this.v) glide(this.v.gain, 0, this.e.now, 0.08);
    this.v = null;
  }
}

// `zero` is when the intro began by the audio clock; what falls before `from`
// is left out.
export function score(samples, dest, zero, from = 0) {
  const at = (t, name, opts = {}) => {
    if (t < from) return;
    const clip = samples.pick(name);
    if (clip) samples.start(clip, dest, { at: zero + t, ...opts });
  };
  // The fuse catches, and runs from letter to letter.
  const lit = Math.max(T.fuse - 0.1, from);
  if (lit < T.lift) at(lit, 'iFuse', { from: lit - T.fuse + 0.1, secs: T.lift - lit + 0.2 });
  for (let i = 0; i < 7; i++) at(T.fuse + i * T.gap, 'iLetter', { rate: 0.9 + i * 0.05 });
  // They draw back: a breath in. Then the strike.
  const breath = samples.pick('iDive');
  const pull = T.slam - T.lift;
  if (breath) at(T.lift, 'iDive', { from: Math.max(0, breath.peak - pull * 1.3), rate: 1.3, secs: pull });
  at(T.slam, 'iSlam');
  // A blade of light drawn from end to end.
  at(T.gild - 0.05, 'iGild');
  // Down into the eye, loudest as the picture goes.
  const dive = samples.pick('iDive');
  const fall = T.end - T.dive;
  if (dive) at(T.dive - 0.1, 'iDive', { from: Math.max(0, dive.peak - fall), secs: fall + 0.4 });
}
