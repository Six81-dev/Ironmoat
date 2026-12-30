// The coast's background: the sea, waves breaking, wind that gusts, gulls now
// and then, and soldiers on the walls during a siege. Storms bring rain and a
// howling wind, nights bring crickets. All recordings (samples.js): steady ones
// loop, and waves and gulls come at random so they never repeat exactly.

const LEVEL = { seaLoop: 1, windLoop: 0, crowdLoop: 0, stormLoop: 0, rainLoop: 0, cricketLoop: 0 };

export class Ambience {
  constructor(engine, samples) {
    this.e = engine;
    this.samples = samples;
    this.loops = {};
    this.nextWave = 0;
    this.nextGust = 0;
    this.nextGull = 0;
    this.gust = 0.6;
    this.battle = 0;
  }

  // Sets how loud a loop is, starting it the first time it is heard.
  level(name, value, tau) {
    if (!this.loops[name]) {
      if (value < 0.01) return;
      this.loops[name] = this.samples.loop(name, this.e.amb);
    }
    const l = this.loops[name];
    if (l) l.gain.gain.setTargetAtTime(value * l.level, this.e.ctx.currentTime, tau);
  }

  // One wave or gull, outside the limit on sounds at once: the background
  // should never push out a shot.
  once(name, pan, vol, rate = 1) {
    const clip = this.samples.pick(name);
    if (!clip) return 0;
    const ctx = this.e.ctx;
    const out = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (out.pan) out.pan.value = pan;
    out.connect(this.e.amb);
    const { src, secs } = this.samples.start(clip, out, { gain: vol, rate });
    src.addEventListener?.('ended', () => out.disconnect());
    return secs;
  }

  // `siege` raises the soldiers; `era` thins out the gulls in modern times.
  // `storm` and `night` (0..1) bring rain and a howling wind, or crickets.
  update({ siege = false, era = 'catapult', storm = 0, night = 0 } = {}) {
    if (!this.e.running) return;
    const now = this.e.ctx.currentTime;
    if (!this.nextGull) this.nextGull = now + 4 + Math.random() * 6;

    if (now >= this.nextWave) {
      const secs = this.once('wave', Math.random() * 1.2 - 0.6, 0.5 + Math.random() * 0.5, 0.92 + Math.random() * 0.16);
      this.nextWave = now + (secs ? secs * (0.7 + Math.random() * 0.35) : 1);
    }

    if (storm > 0 && !this.stormy) this.nextGust = now;
    this.stormy = storm > 0;
    if (now >= this.nextGust) {
      this.gust = 0.35 + Math.random() * 0.65;
      this.nextGust = now + (3 + Math.random() * 5) * (this.stormy ? 0.6 : 1);
    }

    if (now >= this.nextGull) {
      if (!storm && !night) this.once('gull', Math.random() * 1.6 - 0.8, 0.6 + Math.random() * 0.4, 0.94 + Math.random() * 0.12);
      const sparse = era === 'missile' || era === 'artillery' ? 2 : 1;
      this.nextGull = now + (7 + Math.random() * 16) * sparse;
    }

    // A few times a second is plenty for levels that drift.
    if (now < (this.nextMix || 0)) return;
    this.nextMix = now + 0.25;
    this.battle += ((siege ? 1 : 0) - this.battle) * 0.25;
    this.level('seaLoop', LEVEL.seaLoop, 0.5);
    this.level('windLoop', this.gust * (this.stormy ? 0.3 : 1), 1.4);
    this.level('stormLoop', storm * this.gust, 1);
    this.level('rainLoop', storm, 0.8);
    this.level('cricketLoop', night, 0.8);
    this.level('crowdLoop', this.battle < 0.02 ? 0 : this.battle, 0.4);
  }
}
