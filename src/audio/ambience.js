import { noise, tone } from './synth.js';

// The coast's background: surf rolling in, wind that gusts, gulls now and
// then, and a low murmur of soldiers on the walls during a siege.
// Loops run from the noise buffers; waves, gusts and gulls are scheduled
// from update() so they never repeat exactly.

export class Ambience {
  constructor(engine) {
    this.e = engine;
    this.started = false;
    this.nextWave = 0;
    this.nextGust = 0;
    this.nextGull = 0;
    this.battle = 0;
    this.nextCricket = 0;
  }

  start() {
    if (this.started || !this.e.ctx) return;
    this.started = true;
    const e = this.e;
    const ctx = e.ctx;
    const loop = (buf, rate = 1) => {
      const s = ctx.createBufferSource();
      s.buffer = e[buf];
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(0, Math.random() * 2);
      return s;
    };

    // Steady sea bed: brown noise, low.
    this.seaBed = ctx.createGain();
    this.seaBed.gain.value = 0.25;
    const seaF = ctx.createBiquadFilter();
    seaF.type = 'lowpass';
    seaF.frequency.value = 380;
    loop('brown').connect(seaF);
    seaF.connect(this.seaBed);
    this.seaBed.connect(e.amb);

    // Breaking surf: pink noise whose level and brightness swell per wave.
    this.surf = ctx.createGain();
    this.surf.gain.value = 0.0001;
    this.surfF = ctx.createBiquadFilter();
    this.surfF.type = 'lowpass';
    this.surfF.frequency.value = 600;
    loop('pink').connect(this.surfF);
    this.surfF.connect(this.surf);
    this.surfPan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (this.surfPan) {
      this.surf.connect(this.surfPan);
      this.surfPan.connect(e.amb);
    } else this.surf.connect(e.amb);

    // Wind: band of pink noise sweeping about.
    this.wind = ctx.createGain();
    this.wind.gain.value = 0.05;
    this.windF = ctx.createBiquadFilter();
    this.windF.type = 'bandpass';
    this.windF.Q.value = 1.6;
    this.windF.frequency.value = 500;
    loop('pink', 0.9).connect(this.windF);
    this.windF.connect(this.wind);
    this.wind.connect(e.amb);

    // Siege murmur: voices-ish band of noise with a slow wobble.
    this.murmur = ctx.createGain();
    this.murmur.gain.value = 0;
    const mf = ctx.createBiquadFilter();
    mf.type = 'bandpass';
    mf.frequency.value = 420;
    mf.Q.value = 2.2;
    const lfo = ctx.createOscillator();
    const lfoAmt = ctx.createGain();
    lfo.frequency.value = 0.35;
    lfoAmt.gain.value = 120;
    lfo.connect(lfoAmt);
    lfoAmt.connect(mf.frequency);
    lfo.start();
    loop('brown', 2.5).connect(mf);
    mf.connect(this.murmur);
    this.murmur.connect(e.amb);

    // Rain on stone and sea: silent until a storm.
    this.rain = ctx.createGain();
    this.rain.gain.value = 0;
    const rf = ctx.createBiquadFilter();
    rf.type = 'bandpass';
    rf.frequency.value = 2600;
    rf.Q.value = 0.4;
    loop('pink', 1.3).connect(rf);
    rf.connect(this.rain);
    this.rain.connect(e.amb);

    const now = ctx.currentTime;
    this.nextWave = now + 0.5;
    this.nextGust = now + 2;
    this.nextGull = now + 4 + Math.random() * 6;
  }

  // `siege` raises the murmur; `era` thins out the gulls in modern times.
  // `storm` and `night` (0..1) bring rain and a howling wind, or crickets.
  update({ siege = false, era = 'catapult', storm = 0, night = 0 } = {}) {
    if (!this.e.running) return;
    if (!this.started) this.start();
    const ctx = this.e.ctx;
    const now = ctx.currentTime;

    if (now >= this.nextWave) {
      const len = 4.5 + Math.random() * 4;
      const peak = 0.25 + Math.random() * 0.35;
      const g = this.surf.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.0001, g.value), now);
      g.linearRampToValueAtTime(peak, now + len * 0.35);
      g.linearRampToValueAtTime(peak * 0.6, now + len * 0.5);
      g.linearRampToValueAtTime(0.03, now + len);
      const f = this.surfF.frequency;
      f.cancelScheduledValues(now);
      f.setValueAtTime(f.value, now);
      f.linearRampToValueAtTime(1400 + Math.random() * 1200, now + len * 0.38);
      f.linearRampToValueAtTime(500, now + len);
      if (this.surfPan) this.surfPan.pan.setTargetAtTime(Math.random() * 1.2 - 0.6, now, 1);
      // Foam hiss as the wave breaks.
      noise(this.e, this.e.amb, now + len * 0.33, { type: 'highpass', f0: 3500, a: 0.4, dur: len * 0.5, peak: peak * 0.12 });
      this.nextWave = now + len * (0.75 + Math.random() * 0.2);
    }

    this.rain.gain.setTargetAtTime(storm * 0.3, now, 0.8);
    if (storm > 0 && !this.stormy) this.nextGust = now;
    this.stormy = storm > 0;
    if (now >= this.nextGust) {
      const len = (3 + Math.random() * 5) * (storm > 0 ? 0.6 : 1);
      const lvl = (0.03 + Math.random() * 0.09) * (1 + storm * 2.4);
      this.wind.gain.setTargetAtTime(lvl, now, len * 0.3);
      this.windF.frequency.setTargetAtTime(300 + Math.random() * 900, now, len * 0.4);
      this.nextGust = now + len;
    }

    if (night > 0 && now >= this.nextCricket) {
      this.cricket(Math.random() * 1.6 - 0.8);
      this.nextCricket = now + 0.7 + Math.random() * 1.6;
    }

    if (now >= this.nextGull) {
      if (!storm && !night) this.gull(Math.random() * 1.6 - 0.8);
      const sparse = era === 'missile' || era === 'artillery' ? 2 : 1;
      this.nextGull = now + (7 + Math.random() * 16) * sparse;
    }

    this.battle += ((siege ? 1 : 0) - this.battle) * 0.02;
    this.murmur.gain.setTargetAtTime(this.battle * 0.07, now, 0.3);
  }

  // A cricket in the grass: three or four soft chirps.
  cricket(pan) {
    const v = this.e.voice({ pan, gain: 0.05, verb: 0.2, life: 1, bus: this.e.amb });
    if (!v) return;
    const t = this.e.ctx.currentTime + 0.01;
    const f = 4100 + Math.random() * 500;
    for (let i = 0; i < 4; i++) tone(this.e, v, t + i * 0.055, { f0: f, a: 0.01, dur: 0.03, peak: 0.5 });
  }

  // A gull: two to four cries, each a quick rise and fall with a rough edge.
  gull(pan) {
    const v = this.e.voice({ pan, gain: 0.12 + Math.random() * 0.08, verb: 0.4, life: 2.5, bus: this.e.amb });
    if (!v) return;
    const ctx = this.e.ctx;
    let t = ctx.currentTime;
    const base = 1100 + Math.random() * 500;
    const cries = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < cries; i++) {
      const len = 0.18 + Math.random() * 0.14;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const f = base * (i === 0 ? 1 : 0.92);
      osc.frequency.setValueAtTime(f * 0.8, t);
      osc.frequency.linearRampToValueAtTime(f * 1.25, t + len * 0.3);
      osc.frequency.exponentialRampToValueAtTime(f * 0.7, t + len);
      // Fast flutter gives the raspy call.
      const fl = ctx.createOscillator();
      const fa = ctx.createGain();
      fl.frequency.value = 38;
      fa.gain.value = f * 0.05;
      fl.connect(fa);
      fa.connect(osc.frequency);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * 1.3;
      bp.Q.value = 1.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      osc.connect(bp);
      bp.connect(g);
      g.connect(v);
      osc.start(t);
      fl.start(t);
      osc.stop(t + len + 0.05);
      fl.stop(t + len + 0.05);
      t += len + 0.06 + Math.random() * 0.12;
    }
  }
}
