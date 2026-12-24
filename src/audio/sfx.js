import { noise, tone, grains, clang, brass, midiHz } from './synth.js';

// The game's sound effects, all synthesized. Each method takes where the
// sound sits in the stereo field (`pan`, -1..1) and a loudness scale (`vol`).
// Weapon and explosion sounds vary by era id:
// catapult, trebuchet, cannon, mortar, artillery, missile.

const STACK_GAP = 0.05;

const jitter = (v, amt = 0.08) => v * (1 + (Math.random() * 2 - 1) * amt);

export class Sfx {
  constructor(engine) {
    this.e = engine;
    this.last = new Map();
  }

  // Skip a sound if the same one played within `gap` seconds.
  throttle(key, gap) {
    const now = this.e.now;
    if (now - (this.last.get(key) ?? -1) < gap) return true;
    this.last.set(key, now);
    return false;
  }

  // Two of the same sound within a blink are heard as one, only louder, so the
  // second is skipped unless it is bigger.
  stacked(key, size = 0) {
    const now = this.e.now;
    const was = this.last.get(key);
    if (was && now - was.at < STACK_GAP && size <= was.size) return true;
    this.last.set(key, { at: now, size });
    return false;
  }

  out(o) {
    return this.e.voice(o);
  }

  // ---- player weapons ----------------------------------------------------

  fire(kind, pan = 0, vol = 1) {
    const e = this.e;
    const t = e.now + 0.005;
    switch (kind) {
      case 'catapult':
      case 'trebuchet': {
        const big = kind === 'trebuchet';
        const v = this.out({ pan, gain: vol * 0.6, verb: 0.25, life: big ? 1.6 : 1.1 });
        if (!v) return;
        // Wooden creak of the arm winding free.
        tone(e, v, t, { type: 'sawtooth', f0: big ? 70 : 95, f1: big ? 48 : 70, dur: big ? 0.35 : 0.2, peak: 0.12, a: 0.03 });
        noise(e, v, t, { type: 'bandpass', f0: 600, f1: 300, q: 6, dur: big ? 0.3 : 0.18, peak: 0.25, a: 0.02 });
        // The arm slamming into the crossbar.
        const hit = t + (big ? 0.32 : 0.16);
        tone(e, v, hit, { f0: big ? 120 : 150, f1: 50, dur: 0.25, peak: 0.9 });
        noise(e, v, hit, { type: 'bandpass', f0: 900, q: 1.5, dur: 0.09, peak: 0.8 });
        grains(e, v, hit, { count: 4, span: 0.08, f: 1800, peak: 0.3 });
        // The stone whooshing away.
        noise(e, v, hit, { type: 'bandpass', f0: 380, f1: 1400, q: 2, a: 0.12, dur: 0.5, peak: 0.25 });
        break;
      }
      case 'cannon': {
        const v = this.out({ pan, gain: vol, verb: 0.55, life: 2 });
        if (!v) return;
        noise(e, v, t, { type: 'highpass', f0: 2500, dur: 0.03, peak: 0.9 });
        noise(e, v, t, { type: 'lowpass', f0: 2400, f1: 140, dur: 1.4, peak: 1.1, buf: 'brown', rate: 1.5 });
        tone(e, v, t, { f0: 85, f1: 32, dur: 0.7, peak: 1 });
        e.duckMusic(0.25, 0.15);
        break;
      }
      case 'mortar': {
        const v = this.out({ pan, gain: vol * 1.6, verb: 0.5, life: 1.8 });
        if (!v) return;
        // The hollow tube thump.
        tone(e, v, t, { f0: 210, f1: 95, dur: 0.35, peak: 0.9 });
        noise(e, v, t, { type: 'bandpass', f0: 260, q: 7, dur: 0.4, peak: 1.2 });
        noise(e, v, t, { type: 'lowpass', f0: 1200, f1: 120, dur: 0.9, peak: 0.6, buf: 'brown' });
        break;
      }
      case 'artillery': {
        const v = this.out({ pan, gain: vol, verb: 0.6, life: 1.8 });
        if (!v) return;
        // Sharp supersonic crack, then the boom.
        noise(e, v, t, { type: 'highpass', f0: 3500, dur: 0.05, peak: 1.2 });
        noise(e, v, t, { type: 'bandpass', f0: 1800, q: 1, dur: 0.12, peak: 0.8 });
        noise(e, v, t + 0.01, { type: 'lowpass', f0: 1800, f1: 120, dur: 0.9, peak: 1, buf: 'brown', rate: 1.6 });
        tone(e, v, t, { f0: 110, f1: 40, dur: 0.45, peak: 0.9 });
        e.duckMusic(0.2, 0.12);
        break;
      }
      case 'missile': {
        const v = this.out({ pan, gain: vol, verb: 0.35, life: 2.4 });
        if (!v) return;
        // Ignition pop, then the motor roaring away.
        noise(e, v, t, { type: 'bandpass', f0: 900, q: 1, dur: 0.08, peak: 0.8 });
        tone(e, v, t, { f0: 90, f1: 45, dur: 0.3, peak: 0.6 });
        noise(e, v, t + 0.04, { type: 'bandpass', f0: 300, f1: 2600, q: 1.4, a: 0.15, hold: 0.5, dur: 1.4, peak: 0.9 });
        noise(e, v, t + 0.04, { type: 'highpass', f0: 4000, f1: 7000, a: 0.1, hold: 0.3, dur: 1.2, peak: 0.25 });
        tone(e, v, t + 0.04, { type: 'sawtooth', f0: 70, f1: 140, a: 0.1, hold: 0.3, dur: 1.2, peak: 0.08 });
        break;
      }
    }
  }

  // A click from an empty or out-of-range weapon.
  dryFire(pan = 0) {
    if (this.throttle('dry', 0.12)) return;
    const v = this.out({ pan, gain: 2.5, verb: 0.05, life: 0.2 });
    if (!v) return;
    const t = this.e.now;
    noise(this.e, v, t, { type: 'bandpass', f0: 2600, q: 4, dur: 0.03, peak: 0.6 });
    tone(this.e, v, t, { type: 'square', f0: 180, f1: 120, dur: 0.05, peak: 0.08 });
  }

  // ---- special powers ----------------------------------------------------

  powerReady() {
    this.fanfare([62, 69, 74, 78], 0.11, 0.5, 0.45);
  }

  // An upgrade fitted: two hammer blows on iron and a rising chord.
  upgrade() {
    const e = this.e;
    const v = this.out({ gain: 0.8, verb: 0.3, life: 1.2 });
    if (v) {
      for (const k of [0, 0.16]) {
        noise(e, v, e.now + 0.01 + k, { type: 'bandpass', f0: 2600, q: 5, dur: 0.09, peak: 0.5 });
        tone(e, v, e.now + 0.01 + k, { f0: 1180 + k * 900, dur: 0.22, peak: 0.25 });
      }
    }
    this.fanfare([57, 62, 66, 69], 0.09, 0.45, 0.35);
  }

  // The power let go: what launches it and what is heard on the way down.
  power(kind, pan = 0, spec = {}) {
    const e = this.e;
    const t = e.now + 0.01;
    const secs = (spec.shots || 1) * (spec.gap || 0);
    if (kind === 'chain') {
      this.fire('cannon', pan, 1);
      const v = this.out({ pan, gain: 0.9, verb: 0.6, life: 2 });
      if (!v) return;
      // The rest of the guns, ragged, and chains whirring away.
      for (let i = 1; i < 6; i++) noise(e, v, t + i * 0.05, { type: 'lowpass', f0: 2200, f1: 140, dur: 0.9, peak: 0.6, buf: 'brown', rate: 1.5 });
      for (let i = 0; i < 9; i++) noise(e, v, t + 0.1 + i * 0.07, { type: 'bandpass', f0: 1500 - i * 60, q: 5, a: 0.02, dur: 0.04, peak: 0.3 });
      return;
    }
    if (kind === 'railway') {
      const v = this.out({ pan: 0, gain: 1, verb: 0.8, life: 4 });
      if (!v) return;
      // A gun so far off it is mostly felt, then the shell passing over.
      tone(e, v, t, { f0: 55, f1: 24, dur: 1.6, peak: 1.2 });
      noise(e, v, t, { type: 'lowpass', f0: 700, f1: 70, dur: 2, peak: 1, buf: 'brown' });
      noise(e, v, t + 0.5, { type: 'bandpass', f0: 1400, f1: 260, q: 1.4, a: 0.9, dur: 0.9, peak: 0.8 });
      tone(e, v, t + 0.5, { f0: 900, f1: 240, a: 0.6, hold: 0.6, dur: 0.4, glide: 1.6, peak: 0.16 });
      e.duckMusic(0.5, 1.2);
      return;
    }
    if (kind === 'airstrike') {
      const v = this.out({ pan: 0, gain: 1, verb: 0.4, life: 5 });
      if (!v) return;
      // Engines building to a scream overhead, then falling away.
      const over = t + (spec.arrive || 1.4);
      noise(e, v, t, { type: 'bandpass', f0: 500, f1: 2600, q: 0.8, a: over - t, dur: 0.4, peak: 0.9 });
      noise(e, v, over, { type: 'bandpass', f0: 2600, f1: 320, q: 0.8, a: 0.05, dur: 2.6, peak: 1 });
      noise(e, v, over, { type: 'lowpass', f0: 600, f1: 90, a: 0.05, dur: 3, peak: 0.9, buf: 'brown' });
      tone(e, v, t, { type: 'sawtooth', f0: 210, f1: 320, a: over - t, dur: 0.5, peak: 0.1 });
      e.duckMusic(0.35, 1.4);
      return;
    }
    // Weapons working through their salvo from behind the walls.
    const each = { volley: 'catapult', boulders: 'trebuchet', creeping: 'mortar' }[kind];
    if (kind === 'volley') this.fireRoar(pan, 0.8, secs + 1);
    this.fire(each, pan, 1);
    const v = this.out({ pan, gain: 0.8, verb: 0.4, life: secs + 1.5 });
    if (!v) return;
    for (let at = 0.2; at < secs; at += Math.max(0.22, spec.gap)) {
      tone(e, v, t + at, { f0: kind === 'creeping' ? 200 : 140, f1: 60, dur: 0.3, peak: 0.6 });
      noise(e, v, t + at, { type: 'bandpass', f0: kind === 'creeping' ? 260 : 900, q: kind === 'creeping' ? 6 : 1.5, dur: 0.2, peak: 0.6 });
    }
  }

  powerImpact(kind, water, pan, vol = 1) {
    switch (kind) {
      case 'firepot':
        this.fireRoar(pan, 0.8 * vol, 1);
        return this.throttle('pot', 0.12) || this.crunch(pan, vol * 0.5);
      case 'boulder':
        if (water) this.splash(pan, vol * 1.3, true);
        return this.crunch(pan, vol, true);
      case 'chain':
        return this.throttle('chain', 0.08) || (water ? this.splash(pan, vol * 0.5) : this.crunch(pan, vol * 0.6));
      case 'railway':
        this.explosion(1, pan, vol * 1.3);
        return this.splash(pan, vol, true);
      default:
        return this.throttle('bomb', 0.1) || this.explosion(kind === 'bomb' ? 0.8 : 0.7, pan, vol);
    }
  }

  // ---- impacts -----------------------------------------------------------

  // An explosion; size 0..1 scales body, length and sub-bass.
  explosion(size, pan = 0, vol = 1) {
    if (this.stacked('explosion', size)) return;
    const e = this.e;
    const v = this.out({ pan, gain: vol, verb: 0.5, life: 1 + 2 * size });
    if (!v) return;
    const t = e.now + 0.005;
    noise(e, v, t, { type: 'highpass', f0: 1800, dur: 0.05, peak: 0.6 + size * 0.4 });
    noise(e, v, t, { type: 'lowpass', f0: 1500 + 2500 * size, f1: 90, dur: 0.6 + 1.4 * size, peak: 1.2, buf: 'brown', rate: 1.2 });
    tone(e, v, t, { f0: 70 + 20 * size, f1: 28, dur: 0.5 + 0.9 * size, peak: 0.6 + 0.6 * size });
    // Crackle and debris raining down.
    grains(e, v, t + 0.1, { count: 6 + Math.round(10 * size), span: 0.5 + size, f: 2200, spread: 1, peak: 0.25, dur: 0.02 });
    if (size > 0.6) e.duckMusic(0.35 * size, 0.2);
  }

  // Thunder: a crack if it is near, then a long roll that comes a moment
  // after the light.
  thunder(near = false, pan = 0) {
    const e = this.e;
    const v = this.out({ pan, gain: near ? 0.9 : 0.6, verb: 0.7, life: 6 });
    if (!v) return;
    const t = e.now + (near ? 0.12 : 0.7);
    if (near) {
      noise(e, v, t, { type: 'highpass', f0: 1200, dur: 0.18, peak: 0.6 });
      grains(e, v, t, { count: 10, span: 0.3, f: 2600, spread: 1, peak: 0.4 });
    }
    noise(e, v, t, { type: 'lowpass', f0: near ? 900 : 380, f1: 70, a: 0.08, dur: 3.6, peak: 1.1, buf: 'brown' });
    for (let k = 1; k < 5; k++) noise(e, v, t + k * 0.42 + Math.random() * 0.25, { type: 'lowpass', f0: 260, f1: 60, a: 0.12, dur: 0.9, peak: 0.9 / k, buf: 'brown' });
    tone(e, v, t, { f0: 52, f1: 30, a: 0.05, dur: 1.8, peak: 0.5 });
  }

  // A stone or ball hitting ground or masonry.
  crunch(pan = 0, vol = 1, heavy = false) {
    if (this.stacked('crunch', heavy ? 1 : 0)) return;
    const e = this.e;
    const v = this.out({ pan, gain: vol, verb: 0.3, life: 0.9 });
    if (!v) return;
    const t = e.now + 0.005;
    tone(e, v, t, { f0: heavy ? 110 : 140, f1: 45, dur: 0.3, peak: 0.9 });
    noise(e, v, t, { type: 'lowpass', f0: 1400, f1: 200, dur: 0.25, peak: 0.7 });
    grains(e, v, t, { count: heavy ? 12 : 8, span: 0.35, f: 1600, spread: 1, peak: 0.45 });
  }

  splash(pan = 0, vol = 1, big = false) {
    if (this.stacked('splash', big ? 1 : 0)) return;
    const e = this.e;
    const v = this.out({ pan, gain: vol, verb: 0.2, life: big ? 2 : 1.2 });
    if (!v) return;
    const t = e.now + 0.005;
    tone(e, v, t, { f0: 160, f1: 60, dur: 0.15, peak: 0.5 });
    noise(e, v, t, { type: 'bandpass', f0: 1600, f1: 500, q: 0.7, a: 0.01, dur: big ? 1.2 : 0.7, peak: 0.9 });
    noise(e, v, t + 0.05, { type: 'highpass', f0: 3000, a: 0.03, dur: big ? 0.9 : 0.5, peak: 0.35 });
    // Water falling back: a patter of droplets.
    grains(e, v, t + 0.25, { count: big ? 14 : 7, span: big ? 0.9 : 0.5, f: 3200, spread: 1, peak: 0.2, dur: 0.02 });
    // A few bubble chirps.
    for (let i = 0; i < 3; i++) {
      const f = 500 + Math.random() * 600;
      tone(e, v, t + 0.1 + Math.random() * 0.4, { f0: f, f1: f * 1.8, dur: 0.06, peak: 0.08 });
    }
  }

  // Player shot landing.
  impact(kind, water, pan, vol = 1) {
    if (water) {
      this.splash(pan, vol, kind === 'trebuchet' || kind === 'mortar' || kind === 'missile');
      if (kind === 'mortar' || kind === 'missile') this.explosion(0.35, pan, vol * 0.5);
      return;
    }
    switch (kind) {
      case 'catapult':
        return this.crunch(pan, vol);
      case 'trebuchet':
        return this.crunch(pan, vol, true);
      case 'cannon':
        this.crunch(pan, vol * 0.8, true);
        return this.explosion(0.2, pan, vol * 0.5);
      case 'mortar':
        return this.explosion(0.75, pan, vol);
      case 'artillery':
        return this.explosion(0.6, pan, vol);
      case 'missile':
        return this.explosion(1, pan, vol);
      default:
        return this.crunch(pan, vol);
    }
  }

  // ---- ships -------------------------------------------------------------

  // An enemy ship's gun, heard from offshore. Oared-boat eras throw with
  // a bowstring snap; later fleets fire guns.
  shipFire(era, pan, vol = 0.6) {
    if (this.throttle('shipFire', 0.08)) return;
    const e = this.e;
    const ancient = era === 'catapult' || era === 'trebuchet';
    const v = this.out({ pan, gain: vol * (ancient ? 2.5 : 1), verb: 0.6, life: 1.6 });
    if (!v) return;
    const t = e.now + 0.005;
    if (ancient) {
      tone(e, v, t, { type: 'triangle', f0: 320, f1: 260, dur: 0.18, peak: 0.4 });
      noise(e, v, t, { type: 'bandpass', f0: 1500, q: 3, dur: 0.06, peak: 0.6 });
      noise(e, v, t + 0.02, { type: 'bandpass', f0: 500, f1: 1200, q: 2, a: 0.06, dur: 0.3, peak: 0.2 });
    } else {
      // Distant: no crack, mostly low end.
      noise(e, v, t, { type: 'lowpass', f0: era === 'missile' ? 1400 : 900, f1: 100, dur: 1, peak: 0.9, buf: 'brown', rate: 1.3 });
      tone(e, v, t, { f0: 70, f1: 34, dur: 0.6, peak: 0.6 });
      if (era === 'missile') noise(e, v, t + 0.05, { type: 'bandpass', f0: 600, f1: 2000, q: 1.5, a: 0.2, dur: 0.8, peak: 0.35 });
    }
  }

  // A shell coming in: rising-then-falling whistle, timed to land after `secs`.
  incoming(era, secs, pan, vol = 0.35) {
    if (this.throttle('incoming', 0.3)) return;
    const e = this.e;
    const boost = era === 'catapult' || era === 'trebuchet' ? 3 : 2;
    const v = this.out({ pan, gain: vol * boost, verb: 0.3, life: secs + 0.2 });
    if (!v) return;
    const t = e.now;
    if (era === 'catapult' || era === 'trebuchet') {
      noise(e, v, t, { type: 'bandpass', f0: 500, f1: 1100, q: 3, a: secs * 0.7, dur: secs * 0.3, peak: 0.5 });
    } else if (era === 'missile') {
      noise(e, v, t, { type: 'bandpass', f0: 2000, f1: 700, q: 2, a: secs * 0.8, dur: secs * 0.2, peak: 0.7 });
      noise(e, v, t, { type: 'highpass', f0: 5000, a: secs * 0.8, dur: secs * 0.2, peak: 0.2 });
    } else {
      tone(e, v, t, { f0: 1500, f1: 520, a: secs * 0.6, hold: secs * 0.3, dur: secs * 0.1, glide: secs, peak: 0.18 });
    }
  }

  // Enemy shot landing on the shore.
  enemyImpact(era, water, fire, pan, vol = 0.8) {
    if (water) return this.splash(pan, vol * 0.6);
    if (fire) this.fireRoar(pan, vol * 0.8, 0.8);
    if (era === 'catapult' || era === 'trebuchet') return this.crunch(pan, vol);
    if (era === 'cannon') return this.crunch(pan, vol, true);
    this.explosion(era === 'missile' ? 0.8 : 0.5, pan, vol);
  }

  // A ship taking a hit: splintering wood, or a ringing steel hull from the
  // ironclad eras on.
  shipHit(stage, pan, vol = 0.8) {
    if (this.stacked('shipHit')) return;
    const e = this.e;
    const v = this.out({ pan, gain: vol, verb: 0.35, life: 1.2 });
    if (!v) return;
    const t = e.now + 0.02;
    if (stage >= 5) {
      clang(e, v, t, { f: jitter(140), dur: 1.1, peak: 0.3 });
      noise(e, v, t, { type: 'bandpass', f0: 1200, q: 2, dur: 0.1, peak: 0.6 });
    } else {
      tone(e, v, t, { type: 'triangle', f0: 210, f1: 90, dur: 0.15, peak: 0.5 });
      noise(e, v, t, { type: 'bandpass', f0: 1400, q: 2.5, dur: 0.12, peak: 0.8 });
      grains(e, v, t, { count: 10, span: 0.4, f: 2400, spread: 1, q: 4, peak: 0.4 });
    }
  }

  // A ship going down: hull groan, a big splash, then bubbling.
  sink(stage, big, pan, vol = 1) {
    const e = this.e;
    const v = this.out({ pan, gain: vol, verb: 0.45, life: big ? 4 : 3 });
    if (!v) return;
    const t = e.now + 0.05;
    const f = big ? 55 : 75;
    const groan = stage >= 5 ? 'sawtooth' : 'triangle';
    const g = tone(e, v, t, { type: groan, f0: f, f1: f * 0.6, a: 0.4, hold: 0.6, dur: 1.4, peak: big ? 0.35 : 0.25 });
    // Wobble the groan so it sounds strained.
    const lfo = e.ctx.createOscillator();
    const depth = e.ctx.createGain();
    lfo.frequency.value = 5.5;
    depth.gain.value = f * 0.06;
    lfo.connect(depth);
    depth.connect(g.osc.frequency);
    lfo.start(t);
    lfo.stop(t + 2.6);
    noise(e, v, t, { type: 'lowpass', f0: 400, q: 3, a: 0.3, hold: 0.5, dur: 1.2, peak: 0.4, buf: 'brown' });
    // Bubbles rising as it goes under.
    for (let i = 0; i < (big ? 22 : 14); i++) {
      const at = t + 0.5 + Math.random() * (big ? 2.4 : 1.8);
      const bf = 220 + Math.random() * 500;
      tone(e, v, at, { f0: bf, f1: bf * 2.2, dur: 0.05 + Math.random() * 0.05, peak: 0.12 });
    }
    this.splash(pan, vol * 0.8, true);
  }

  // ---- shore -------------------------------------------------------------

  wallBroken(pan, vol = 0.9) {
    if (this.throttle('wall', 0.06)) return;
    const e = this.e;
    const v = this.out({ pan, gain: vol, verb: 0.35, life: 1.4 });
    if (!v) return;
    const t = e.now + 0.01;
    tone(e, v, t, { f0: 95, f1: 40, dur: 0.45, peak: 0.9 });
    noise(e, v, t, { type: 'lowpass', f0: 900, f1: 150, dur: 0.8, peak: 0.6, buf: 'brown' });
    grains(e, v, t, { count: 16, span: 0.8, f: 1100, spread: 1.2, q: 1.5, peak: 0.45, dur: 0.05 });
  }

  fireRoar(pan, vol = 0.6, dur = 1.6) {
    if (this.throttle('fire', 0.15)) return;
    const e = this.e;
    const v = this.out({ pan, gain: vol, verb: 0.2, life: dur + 0.4 });
    if (!v) return;
    const t = e.now;
    noise(e, v, t, { type: 'lowpass', f0: 500, f1: 1200, a: 0.15, hold: dur * 0.3, dur: dur * 0.7, peak: 0.7, buf: 'brown', rate: 2 });
    noise(e, v, t, { type: 'bandpass', f0: 2000, q: 0.8, a: 0.1, dur: dur * 0.5, peak: 0.12 });
    grains(e, v, t + 0.1, { count: 12, span: dur, f: 3000, spread: 1, q: 3, peak: 0.3, dur: 0.015 });
  }

  emplHit(pan, vol = 0.8) {
    const e = this.e;
    const v = this.out({ pan, gain: vol, verb: 0.3, life: 1 });
    if (!v) return;
    const t = e.now + 0.01;
    clang(e, v, t, { f: jitter(260), dur: 0.6, peak: 0.25 });
    grains(e, v, t, { count: 6, span: 0.2, f: 2000, peak: 0.3 });
  }

  emplLost(pan, vol = 0.9) {
    this.wallBroken(pan, vol * 0.8);
    this.explosion(0.4, pan, vol * 0.7);
  }

  sapperDig(pan) {
    if (this.throttle('dig', 0.45)) return;
    const v = this.out({ pan, gain: 1.6, verb: 0.15, life: 0.3 });
    if (!v) return;
    const t = this.e.now;
    noise(this.e, v, t, { type: 'bandpass', f0: jitter(2600, 0.2), q: 8, dur: 0.06, peak: 0.8 });
    tone(this.e, v, t, { f0: jitter(1900), dur: 0.08, peak: 0.08 });
  }

  sapperKilled(pan) {
    const v = this.out({ pan, gain: 1.2, verb: 0.25, life: 0.6 });
    if (!v) return;
    const t = this.e.now;
    tone(this.e, v, t, { f0: 160, f1: 60, dur: 0.25, peak: 0.6 });
    noise(this.e, v, t, { type: 'lowpass', f0: 800, dur: 0.15, peak: 0.4 });
  }

  // ---- building ----------------------------------------------------------

  stoneDrop(pan, claimed) {
    const e = this.e;
    const v = this.out({ pan, gain: 0.85, verb: 0.2, life: 1.2 });
    if (!v) return;
    const t = e.now;
    tone(e, v, t, { f0: 120, f1: 50, dur: 0.22, peak: 0.9 });
    noise(e, v, t, { type: 'lowpass', f0: 700, f1: 200, dur: 0.18, peak: 0.6 });
    grains(e, v, t + 0.02, { count: 5, span: 0.15, f: 1400, peak: 0.25 });
    if (claimed > 0) this.chime(Math.min(4, 1 + Math.floor(claimed / 6)));
  }

  // A bright arpeggio: new land enclosed.
  chime(steps = 3) {
    const v = this.out({ gain: 0.5, verb: 0.5, life: 1.8 });
    if (!v) return;
    const t = this.e.now + 0.08;
    const notes = [74, 78, 81, 86, 90];
    for (let i = 0; i < Math.min(notes.length, steps + 1); i++) {
      const f = midiHz(notes[i]);
      tone(this.e, v, t + i * 0.08, { f0: f, dur: 0.9, peak: 0.18 });
      tone(this.e, v, t + i * 0.08, { f0: f * 2.01, dur: 0.4, peak: 0.05 });
    }
  }

  rotate() {
    if (this.throttle('rot', 0.05)) return;
    const v = this.out({ gain: 2.4, verb: 0.05, life: 0.2 });
    if (!v) return;
    const t = this.e.now;
    noise(this.e, v, t, { type: 'bandpass', f0: 1800, q: 3, dur: 0.035, peak: 0.6 });
    noise(this.e, v, t + 0.045, { type: 'bandpass', f0: 1300, q: 3, dur: 0.03, peak: 0.4 });
  }

  emplPlaced(pan, kind) {
    const e = this.e;
    const v = this.out({ pan, gain: 0.8, verb: 0.2, life: 1 });
    if (!v) return;
    const t = e.now;
    tone(e, v, t, { f0: 90, f1: 45, dur: 0.3, peak: 0.9 });
    noise(e, v, t, { type: 'lowpass', f0: 500, dur: 0.2, peak: 0.6, buf: 'brown' });
    if (kind === 'catapult' || kind === 'trebuchet') {
      noise(e, v, t + 0.03, { type: 'bandpass', f0: 700, q: 5, dur: 0.12, peak: 0.4 });
    } else {
      clang(e, v, t + 0.03, { f: jitter(kind === 'missile' ? 520 : 300), dur: 0.5, peak: 0.12 });
    }
  }

  homeChosen() {
    this.fanfare([62, 69, 74], 0.16, 0.45);
  }

  // ---- cues --------------------------------------------------------------

  // Short brass call: a list of MIDI notes, each `step` apart, the last held.
  fanfare(notes, step = 0.18, hold = 0.5, vol = 0.5) {
    const v = this.out({ gain: vol, verb: 0.45, life: notes.length * step + hold + 0.5, bus: this.e.sfx });
    if (!v) return;
    const t = this.e.now + 0.02;
    notes.forEach((m, i) => {
      const last = i === notes.length - 1;
      brass(this.e, v, t + i * step, { f: midiHz(m), dur: last ? hold : step * 0.85, peak: 0.22 });
      brass(this.e, v, t + i * step, { f: midiHz(m - 12), dur: last ? hold : step * 0.85, peak: 0.1, bright: 900 });
    });
  }

  // War horn or siren announcing a wave.
  wave(era) {
    const e = this.e;
    const v = this.out({ gain: 0.5, verb: 0.6, life: 2.4, pan: 0 });
    if (!v) return;
    const t = e.now + 0.02;
    if (era === 'missile') {
      // Two-tone alarm.
      for (let i = 0; i < 3; i++) {
        tone(e, v, t + i * 0.5, { type: 'triangle', f0: 660, a: 0.02, hold: 0.2, dur: 0.05, peak: 0.45 });
        tone(e, v, t + i * 0.5 + 0.25, { type: 'triangle', f0: 520, a: 0.02, hold: 0.2, dur: 0.05, peak: 0.45 });
      }
    } else if (era === 'artillery') {
      // Bugle call.
      [67, 72, 76, 72].forEach((m, i) => brass(e, v, t + i * 0.16, { f: midiHz(m), dur: i === 3 ? 0.5 : 0.13, peak: 0.16, bright: 3200, a: 0.02 }));
    } else {
      // Low war horn swelling.
      brass(e, v, t, { f: midiHz(43), dur: 1.4, peak: 0.35, bright: 900, a: 0.35 });
      brass(e, v, t, { f: midiHz(50), dur: 1.4, peak: 0.15, bright: 1100, a: 0.4 });
    }
  }

  flagship() {
    const e = this.e;
    const v = this.out({ gain: 0.6, verb: 0.7, life: 3.5 });
    if (!v) return;
    const t = e.now + 0.02;
    brass(e, v, t, { f: midiHz(38), dur: 2.4, peak: 0.4, bright: 700, a: 0.6 });
    brass(e, v, t + 0.1, { f: midiHz(44), dur: 2.3, peak: 0.2, bright: 800, a: 0.6 }); // tritone, ominous
    for (let i = 0; i < 3; i++) this.drum(t + 0.4 + i * 0.45, v, 0.9);
  }

  // A boss about to strike: two rising drum beats under a warning note, a
  // horn from the sailing fleets and a klaxon from the steel ones.
  bossAim(kind, pan = 0) {
    const e = this.e;
    const v = this.out({ pan, gain: 0.65, verb: 0.5, life: 2.2 });
    if (!v) return;
    const t = e.now + 0.02;
    this.drum(t, v, 0.7);
    this.drum(t + 0.35, v, 0.95);
    if (kind === 'ironclad' || kind === 'missiles') {
      for (let i = 0; i < 2; i++) tone(e, v, t + i * 0.45, { type: 'sawtooth', f0: 330, f1: 440, a: 0.03, hold: 0.22, dur: 0.12, peak: 0.16 });
    } else {
      brass(e, v, t, { f: midiHz(45), dur: 1.1, peak: 0.3, bright: 1000, a: 0.15 });
      brass(e, v, t + 0.35, { f: midiHz(46), dur: 0.9, peak: 0.22, bright: 1200, a: 0.1 });
    }
  }

  drum(t, dest, peak = 0.8) {
    tone(this.e, dest, t, { f0: 110, f1: 48, dur: 0.5, peak });
    noise(this.e, dest, t, { type: 'lowpass', f0: 700, dur: 0.12, peak: peak * 0.4 });
  }

  // The heads-up before a phase: a horn call per phase.
  phaseWarning(phase) {
    if (phase === 'siege') this.fanfare([57, 57, 62], 0.22, 0.7, 0.55);
    else if (phase === 'arm') this.fanfare([62, 66, 69], 0.18, 0.5, 0.4);
    else if (phase === 'mend') this.fanfare([69, 66, 62], 0.2, 0.6, 0.4);
  }

  // Phase begins: a drum hit (siege adds a cymbal-like wash).
  phaseStart(phase) {
    const v = this.out({ gain: 0.7, verb: 0.5, life: 1.8 });
    if (!v) return;
    const t = this.e.now;
    this.drum(t, v, 0.9);
    if (phase === 'siege') noise(this.e, v, t, { type: 'highpass', f0: 5000, a: 0.005, dur: 1.4, peak: 0.25 });
  }

  // A film opens: a deep hit with a long tail, under a slow swell of air.
  filmOpen() {
    const v = this.out({ gain: 0.7, verb: 0.7, life: 3.4 });
    if (!v) return;
    const t = this.e.now + 0.01;
    tone(this.e, v, t, { f0: 72, f1: 34, a: 0.01, dur: 1.9, peak: 0.8 });
    noise(this.e, v, t, { buf: 'brown', type: 'lowpass', f0: 420, f1: 90, a: 0.01, dur: 1.6, peak: 0.6 });
    noise(this.e, v, t + 0.2, { buf: 'pink', type: 'bandpass', f0: 260, f1: 700, q: 0.8, a: 1.2, dur: 1.3, peak: 0.22 });
  }

  // The game's name comes up at the end of the opening: one hit, felt more than
  // heard, that hangs in the air.
  titleHit() {
    const v = this.out({ gain: 1, verb: 0.9, life: 5 });
    if (!v) return;
    const t = this.e.now + 0.01;
    tone(this.e, v, t, { f0: 82, f1: 27, a: 0.006, dur: 3.2, peak: 1.1 });
    noise(this.e, v, t, { buf: 'brown', type: 'lowpass', f0: 900, f1: 60, a: 0.006, dur: 2.6, peak: 0.9 });
    noise(this.e, v, t, { type: 'highpass', f0: 3800, a: 0.004, dur: 0.9, peak: 0.12 });
    for (const m of [38, 45, 50]) brass(this.e, v, t, { f: midiHz(m), dur: 2.2, peak: 0.16, bright: 1100, a: 0.03 });
  }

  // Slow motion: a rush of air falling in pitch until the blow lands after
  // `secs`, then a boom under it with a long tail.
  slowMotion(secs = 0.9) {
    const v = this.out({ gain: 0.8, verb: 0.7, life: secs + 3 });
    if (!v) return;
    const t = this.e.now + 0.01;
    noise(this.e, v, t, { buf: 'pink', type: 'bandpass', f0: 1100, f1: 160, q: 1.1, a: secs * 0.7, dur: secs * 1.1, peak: 0.5 });
    tone(this.e, v, t, { f0: 130, f1: 46, a: secs * 0.6, dur: secs * 1.1, peak: 0.25 });
    tone(this.e, v, t + secs, { f0: 58, f1: 24, a: 0.01, dur: 2.3, peak: 0.95 });
    noise(this.e, v, t + secs, { buf: 'brown', type: 'lowpass', f0: 300, f1: 60, a: 0.01, dur: 2, peak: 0.6 });
  }

  // Walls climbing out of the ground: stone grinding on stone for `secs`.
  wallsRise(secs = 3) {
    const v = this.out({ gain: 0.7, verb: 0.4, life: secs + 1 });
    if (!v) return;
    const t = this.e.now + 0.01;
    noise(this.e, v, t, { buf: 'brown', type: 'lowpass', f0: 160, f1: 340, a: 0.4, hold: secs * 0.6, dur: secs * 0.4, peak: 0.8 });
    for (let i = 0; i < 9; i++) noise(this.e, v, t + 0.2 + (i * secs) / 9.5, { type: 'bandpass', f0: 420 + (i % 3) * 130, q: 1.6, a: 0.02, dur: 0.22, peak: 0.28 });
  }

  // The camera sweeps back to the player: a rush of air.
  filmClose() {
    const v = this.out({ gain: 0.5, verb: 0.3, life: 1.6 });
    if (!v) return;
    noise(this.e, v, this.e.now + 0.01, { buf: 'pink', type: 'bandpass', f0: 350, f1: 1500, q: 0.9, a: 0.45, dur: 0.75, peak: 0.6 });
  }

  // A line of the round's score comes up; each rings a step higher.
  tally(i = 0) {
    const v = this.out({ gain: 0.45, verb: 0.4, life: 1.1 });
    if (!v) return;
    const f = midiHz([74, 78, 81, 86][Math.min(i, 3)]);
    tone(this.e, v, this.e.now, { f0: f, dur: 0.7, peak: 0.2 });
    tone(this.e, v, this.e.now, { f0: f * 2.01, dur: 0.3, peak: 0.06 });
  }

  // Countdown tick; `final` is the last one.
  tick(final = false) {
    const v = this.out({ gain: 1.8, verb: 0.1, life: 0.3 });
    if (!v) return;
    const t = this.e.now;
    tone(this.e, v, t, { type: 'triangle', f0: final ? 1320 : 990, dur: 0.12, peak: 0.35 });
    noise(this.e, v, t, { type: 'bandpass', f0: 4000, q: 4, dur: 0.02, peak: 0.3 });
  }

  landing(pan) {
    const v = this.out({ pan, gain: 0.5, verb: 0.4, life: 1.5 });
    if (!v) return;
    const t = this.e.now;
    // Low dissonant stab: trouble ashore.
    brass(this.e, v, t, { f: midiHz(45), dur: 0.5, peak: 0.25, bright: 1200 });
    brass(this.e, v, t, { f: midiHz(46), dur: 0.5, peak: 0.18, bright: 1200 });
    this.splash(pan, 0.4);
  }

  keepWrecked(pan) {
    this.wallBroken(pan, 1);
    this.explosion(0.5, pan, 0.6);
    this.fanfare([50, 49, 45], 0.3, 1, 0.4);
  }

  quota() {
    this.fanfare([62, 66, 69, 74], 0.14, 0.7, 0.5);
  }

  win() {
    this.fanfare([62, 66, 69, 74, 69, 74, 78], 0.13, 1.3, 0.55);
  }

  lose() {
    this.fanfare([62, 61, 57, 50], 0.38, 1.6, 0.45);
  }

  // Menu buttons.
  uiClick() {
    if (this.throttle('ui', 0.04)) return;
    const v = this.out({ gain: 1.4, verb: 0.05, life: 0.2 });
    if (!v) return;
    const t = this.e.now;
    tone(this.e, v, t, { type: 'triangle', f0: 1400, f1: 900, dur: 0.06, peak: 0.4 });
    noise(this.e, v, t, { type: 'bandpass', f0: 3000, q: 3, dur: 0.02, peak: 0.25 });
  }
}
