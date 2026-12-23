import { makeFilter } from './engine.js';
import { midiHz } from './synth.js';
import { Recorded } from './recorded.js';

// A generated score that follows the game. A step sequencer on a 16th-note
// grid schedules notes a little ahead of time. The mood follows the phase
// (calm for Muster/Arm, driving for Siege, tense for Mend) and the
// instruments follow the era:
//   ancient/medieval  drone, plucked strings, frame drum
//   gunpowder         brass pad, fife, snare, timpani
//   industrial        strings, low brass ostinato, marching snare
//   modern            synth bass, arpeggiator, pad, kick/snare/hats
// Mood and era changes land on the next bar line so the music never lurches.
//
// Recorded loops (recorded.js) are the real score. This generated one only
// plays when recordings can't be loaded at all; while a recording is still
// downloading the music is simply quiet.

const ROOT = 50; // D3
const SCALE = [0, 2, 3, 5, 7, 8, 10]; // D natural minor
const MIN = [0, 3, 7];
const MAJ = [0, 4, 7];

const MOODS = {
  title: { bpm: 66, prog: [[0, MIN], [8, MAJ], [3, MAJ], [10, MAJ]], drums: 0, bass: 0, melody: 0.35 },
  calm: { bpm: 74, prog: [[0, MIN], [5, MIN], [8, MAJ], [3, MAJ]], drums: 0, bass: 1, melody: 0.45 },
  build: { bpm: 84, prog: [[0, MIN], [5, MIN], [8, MAJ], [7, MAJ]], drums: 1, bass: 1, melody: 0.5 },
  siege: { bpm: 112, prog: [[0, MIN], [10, MAJ], [8, MAJ], [7, MAJ]], drums: 2, bass: 2, melody: 0.6 },
  mend: { bpm: 96, prog: [[0, MIN], [8, MAJ], [5, MIN], [7, MAJ]], drums: 1, bass: 1, melody: 0.4 },
};

const GROUP = {
  catapult: 'ancient',
  trebuchet: 'ancient',
  cannon: 'gunpowder',
  mortar: 'gunpowder',
  artillery: 'industrial',
  missile: 'modern',
};

const EPS = 0.0001;

export class Music {
  constructor(engine, opts = {}) {
    this.e = engine;
    this.mood = 'title';
    this.want = 'title';
    this.era = 'catapult';
    this.wantEra = 'catapult';
    this.on = true;
    this.step = 0;
    this.bar = 0;
    this.nextTime = 0;
    this.motif = null;
    this.rec = new Recorded(engine, opts);
    this.procBus = null;
    // The generated score only plays when recordings can't load at all
    // (no fetch, or the browser's data saver is on).
    this.procOn = !this.rec.enabled;
    this.quietAt = 0; // when the fade-out of this score finishes
  }

  // mood: a MOODS key, or 'off' to fade out.
  setMood(mood) {
    this.want = mood;
  }

  setEra(id) {
    this.wantEra = GROUP[id] ? id : 'catapult';
  }

  get group() {
    return GROUP[this.era];
  }

  update() {
    const e = this.e;
    if (!e.running) return;
    const now = e.ctx.currentTime;
    this.rec.update(this.want, this.wantEra);
    this.setProc(!this.rec.enabled);
    const audible = this.procOn || now < this.quietAt;
    if (this.nextTime < now - 0.25) this.nextTime = now + 0.05; // fell behind (tab hidden, first start)
    while (this.nextTime < now + 0.2) {
      if (this.step % 16 === 0) this.barLine(audible);
      if (this.mood !== 'off' && audible) this.playStep(this.step % 16, this.nextTime);
      const m = MOODS[this.mood] || MOODS.calm;
      this.nextTime += 60 / m.bpm / 4;
      this.step++;
    }
  }

  // Fade this score out while a recording plays, back in when it stops.
  setProc(on) {
    if (on === this.procOn) return;
    this.procOn = on;
    this.bus();
    const now = this.e.ctx.currentTime;
    for (const g of [this.procBus.gain, this.procVerb.gain]) {
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(on ? 1 : 0, now + 1.5);
    }
    if (!on) this.quietAt = now + 1.6;
  }

  bus() {
    if (!this.procBus || this.procBus.context !== this.e.ctx) {
      this.procBus = this.e.ctx.createGain();
      this.procBus.gain.value = this.procOn ? 1 : 0;
      this.procBus.connect(this.e.duck);
      this.procVerb = this.e.ctx.createGain();
      this.procVerb.gain.value = this.procOn ? 1 : 0;
      this.procVerb.connect(this.e.musicVerb);
    }
    return this.procBus;
  }

  barLine(audible = true) {
    const changed = this.want !== this.mood || this.wantEra !== this.era;
    if (changed) {
      this.mood = this.want;
      this.era = this.wantEra;
      this.bar = 0;
      this.motif = null;
    }
    if (!this.motif || this.bar % 8 === 0) this.motif = makeMotif();
    this.bar++;
    if (this.mood === 'off' || !audible) return;
    const t = this.nextTime;
    const [root, q] = this.chord();
    const barLen = (60 / MOODS[this.mood].bpm) * 4;
    this.pad(root, q, t, barLen);
  }

  chord() {
    const m = MOODS[this.mood];
    return m.prog[(this.bar - 1) % m.prog.length];
  }

  playStep(s, t) {
    const m = MOODS[this.mood];
    const g = this.group;
    const [root, q] = this.chord();
    const beat = 60 / m.bpm;

    // ---- drums ----
    if (m.drums) {
      const full = m.drums >= 2;
      if (g === 'ancient') {
        const pat = full ? 'x..x..x.x..x.x..' : 'x.......x.......';
        if (pat[s] === 'x') this.frameDrum(t, s % 8 === 0 ? 0.6 : 0.4);
        if (full && s % 4 === 2) this.jingle(t, 0.08);
      } else if (g === 'gunpowder' || g === 'industrial') {
        if (s === 0) this.timpani(midiHz(ROOT - 12 + root), t, full ? 0.6 : 0.35);
        if (full && s === 8) this.timpani(midiHz(ROOT - 12 + root + 7), t, 0.45);
        const pat = full ? (g === 'industrial' ? 'x.xxx.x.x.xxx.xx' : 'x..xx.x.x..x.xxx') : '....x.......x...';
        if (pat[s] === 'x') this.snare(t, s % 4 === 0 ? 0.28 : 0.15);
      } else {
        if (full ? s % 4 === 0 : s % 8 === 0) this.kick(t, 0.7);
        if (full && (s === 4 || s === 12)) this.snare(t, 0.3, true);
        if (full ? s % 2 === 0 : s % 4 === 2) this.hat(t, s % 4 === 2 ? 0.12 : 0.06);
      }
    }

    // ---- bass ----
    if (m.bass) {
      const f = midiHz(ROOT - 12 + root);
      const pulse = m.bass >= 2 ? (g === 'modern' ? s % 2 === 0 : s % 4 === 0 || s % 4 === 3) : s % 8 === 0;
      if (pulse) {
        const fifth = m.bass >= 2 && (s === 6 || s === 14);
        this.bassNote(fifth ? f * 1.5 : f, t, beat * (m.bass >= 2 ? 0.45 : 1.6));
      }
    }

    // ---- arpeggio / melody ----
    if (g === 'modern' && m.drums >= 1 && s % 2 === 1) {
      const tones = chordTones(root, q, ROOT + 12);
      this.synthLead(midiHz(tones[((s - 1) / 2) % tones.length]), t, beat * 0.4, 0.04);
    }
    if (s % 2 === 0) {
      const idx = (this.bar % 2) * 8 + s / 2;
      const n = this.motif[idx];
      if (n !== null && Math.random() < m.melody + 0.4) {
        const midi = snap(n, root, q, s % 8 === 0);
        const len = beat * (s % 8 === 0 ? 0.9 : 0.45);
        this.lead(midiHz(midi), t, len);
      }
    }
  }

  // ---- instruments -------------------------------------------------------

  out(t, gain, verb = 0.35) {
    const ctx = this.e.ctx;
    const g = ctx.createGain();
    g.gain.value = gain;
    g.connect(this.bus());
    if (verb) {
      this.bus();
      const s = ctx.createGain();
      s.gain.value = verb;
      g.connect(s);
      s.connect(this.procVerb);
    }
    return g;
  }

  osc(type, f, t, dur, dest, { a = 0.01, peak = 1, detune = 0, release = 0.1 } = {}) {
    const ctx = this.e.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    const g = ctx.createGain();
    g.gain.setValueAtTime(EPS, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + Math.max(a, dur - release));
    g.gain.exponentialRampToValueAtTime(EPS, t + dur + release);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + release + 0.05);
    return o;
  }

  lowpass(f, q = 0.7, dest) {
    const fl = makeFilter(this.e.ctx);
    fl.type = 'lowpass';
    fl.frequency.value = f;
    fl.Q.value = q;
    fl.connect(dest);
    return fl;
  }

  pad(root, q, t, len) {
    const g = this.group;
    const tones = chordTones(root, q, ROOT);
    if (g === 'ancient') {
      // Drone on the tonic and fifth, plus a soft chord.
      const out = this.out(t, 0.07);
      const lp = this.lowpass(500, 0.7, out);
      this.osc('sawtooth', midiHz(ROOT - 12), t, len, lp, { a: 0.4, release: 0.5 });
      this.osc('sawtooth', midiHz(ROOT - 5), t, len, lp, { a: 0.4, release: 0.5, detune: 4 });
      const soft = this.out(t, 0.05);
      for (const m of tones) this.osc('triangle', midiHz(m), t, len, soft, { a: 0.6, release: 0.6 });
    } else if (g === 'modern') {
      const out = this.out(t, 0.05, 0.5);
      const lp = this.lowpass(1400, 1, out);
      for (const m of tones) {
        this.osc('sawtooth', midiHz(m), t, len, lp, { a: 0.5, release: 0.6, detune: -8 });
        this.osc('sawtooth', midiHz(m), t, len, lp, { a: 0.5, release: 0.6, detune: 8 });
      }
    } else {
      // Brass (gunpowder) or strings (industrial) section.
      const strings = g === 'industrial';
      const out = this.out(t, strings ? 0.045 : 0.05, 0.5);
      const lp = this.lowpass(strings ? 2200 : 1100, 0.8, out);
      for (const m of tones) {
        this.osc('sawtooth', midiHz(m), t, len, lp, { a: strings ? 0.35 : 0.2, release: 0.5, detune: -6 });
        this.osc('sawtooth', midiHz(m), t, len, lp, { a: strings ? 0.35 : 0.2, release: 0.5, detune: 7 });
      }
    }
  }

  lead(f, t, len) {
    const g = this.group;
    if (g === 'ancient') {
      // Plucked string: bright attack, quick decay.
      const out = this.out(t, 0.12);
      const lp = this.lowpass(2600, 1, out);
      this.pluck(f, t, lp);
    } else if (g === 'gunpowder') {
      // Fife, an octave up, with vibrato.
      const out = this.out(t, 0.06, 0.4);
      const o = this.osc('triangle', f * 2, t, len, out, { a: 0.03, release: 0.08 });
      this.vibrato(o, t, len, f * 2 * 0.012);
    } else if (g === 'industrial') {
      const out = this.out(t, 0.06, 0.4);
      const lp = this.lowpass(1600, 1, out);
      const o = this.osc('sawtooth', f, t, len, lp, { a: 0.06, release: 0.15 });
      this.vibrato(o, t, len, f * 0.008);
    } else {
      this.synthLead(f * 2, t, len, 0.05);
    }
  }

  pluck(f, t, dest) {
    const ctx = this.e.ctx;
    for (const [mult, peak, dur] of [[1, 1, 0.9], [2, 0.35, 0.4], [3, 0.15, 0.25]]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(EPS, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
      g.gain.exponentialRampToValueAtTime(EPS, t + dur);
      o.connect(g);
      g.connect(dest);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  vibrato(o, t, len, depth) {
    const ctx = this.e.ctx;
    const l = ctx.createOscillator();
    const d = ctx.createGain();
    l.frequency.value = 5.5;
    d.gain.setValueAtTime(0, t);
    d.gain.linearRampToValueAtTime(depth, t + Math.min(0.3, len));
    l.connect(d);
    d.connect(o.frequency);
    l.start(t);
    l.stop(t + len + 0.2);
  }

  synthLead(f, t, len, gain) {
    const ctx = this.e.ctx;
    const out = this.out(t, gain, 0.3);
    const fl = makeFilter(ctx);
    fl.type = 'lowpass';
    fl.Q.value = 4;
    fl.frequency.setValueAtTime(3500, t);
    fl.frequency.exponentialRampToValueAtTime(500, t + len + 0.1);
    fl.connect(out);
    this.osc('sawtooth', f, t, len, fl, { a: 0.005, release: 0.08 });
    this.osc('square', f * 0.5, t, len, fl, { a: 0.005, release: 0.08, peak: 0.4 });
  }

  bassNote(f, t, len) {
    const g = this.group;
    const ctx = this.e.ctx;
    const out = this.out(t, g === 'modern' ? 0.16 : 0.12, 0.08);
    const fl = makeFilter(ctx);
    fl.type = 'lowpass';
    fl.Q.value = g === 'modern' ? 6 : 1;
    fl.frequency.setValueAtTime(g === 'modern' ? 1800 : 700, t);
    fl.frequency.exponentialRampToValueAtTime(g === 'modern' ? 200 : 300, t + len);
    fl.connect(out);
    const type = g === 'ancient' ? 'triangle' : 'sawtooth';
    this.osc(type, f, t, len, fl, { a: 0.008, release: 0.06 });
    if (g !== 'ancient') this.osc('sine', f / 2, t, len, out, { a: 0.008, release: 0.06, peak: 0.6 });
  }

  // ---- percussion ----

  hitNoise(t, { type, f, q = 1, dur, peak }, dest) {
    const ctx = this.e.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.e.white;
    const fl = makeFilter(ctx);
    fl.type = type;
    fl.frequency.value = f;
    fl.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(EPS, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(EPS, t + dur);
    src.connect(fl);
    fl.connect(g);
    g.connect(dest);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  pitchHit(t, f0, f1, dur, peak, dest) {
    const ctx = this.e.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(EPS, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.003);
    g.gain.exponentialRampToValueAtTime(EPS, t + dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  frameDrum(t, peak) {
    const out = this.out(t, peak, 0.25);
    this.pitchHit(t, 140, 70, 0.35, 0.8, out);
    this.hitNoise(t, { type: 'bandpass', f: 900, q: 1.2, dur: 0.06, peak: 0.3 }, out);
  }

  jingle(t, peak) {
    const out = this.out(t, peak, 0.2);
    this.hitNoise(t, { type: 'highpass', f: 7000, dur: 0.12, peak: 1 }, out);
  }

  timpani(f, t, peak) {
    const out = this.out(t, peak, 0.5);
    this.pitchHit(t, f * 1.15, f, 1.1, 0.7, out);
    this.hitNoise(t, { type: 'lowpass', f: 600, dur: 0.1, peak: 0.4 }, out);
  }

  snare(t, peak, tight = false) {
    const out = this.out(t, peak, 0.25);
    this.hitNoise(t, { type: 'highpass', f: tight ? 1800 : 1200, dur: tight ? 0.14 : 0.2, peak: 0.9 }, out);
    this.pitchHit(t, 240, 180, 0.08, 0.5, out);
  }

  kick(t, peak) {
    const out = this.out(t, peak, 0.05);
    this.pitchHit(t, 150, 42, 0.35, 1, out);
  }

  hat(t, peak) {
    const out = this.out(t, peak, 0.05);
    this.hitNoise(t, { type: 'highpass', f: 8000, dur: 0.04, peak: 1 }, out);
  }
}

// MIDI notes of a chord voiced around `base`.
function chordTones(root, q, base) {
  return q.map((i) => base + root + i);
}

// Two bars of melody as scale steps (null = rest), a gentle random walk.
function makeMotif() {
  const notes = [];
  let deg = 4 + Math.floor(Math.random() * 3);
  for (let i = 0; i < 16; i++) {
    if (i % 4 !== 0 && Math.random() < 0.35) {
      notes.push(null);
      continue;
    }
    deg += [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)];
    deg = Math.max(0, Math.min(11, deg));
    notes.push(deg);
  }
  return notes;
}

// Scale step -> MIDI note; strong beats snap to the nearest chord tone.
function snap(deg, root, q, strong) {
  const midi = ROOT + 12 + Math.floor(deg / 7) * 12 + SCALE[deg % 7];
  if (!strong) return midi;
  let best = midi;
  let bestD = 99;
  for (let o = -12; o <= 12; o += 12) {
    for (const i of q) {
      const c = ROOT + 12 + root + i + o;
      const d = Math.abs(c - midi);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
  }
  return best;
}

export const _test = { makeMotif, snap, chordTones, MOODS, GROUP };
