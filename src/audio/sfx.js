import { Samples } from './samples.js';

// The game's sound effects, all recordings (samples.js). Each method takes
// where the sound sits in the stereo field (`pan`, -1..1) and a loudness scale
// (`vol`). Weapon and explosion sounds vary by era id:
// catapult, trebuchet, cannon, mortar, artillery, missile.
// How loud each recording sits is set once, in clips.js.

const STACK_GAP = 0.05;
const ANCIENT = new Set(['catapult', 'trebuchet']);

const jitter = (v, amt = 0.05) => v * (1 + (Math.random() * 2 - 1) * amt);
const semis = (n) => 2 ** (n / 12);

export class Sfx {
  constructor(engine, samples = new Samples(engine)) {
    this.e = engine;
    this.samples = samples;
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

  // Plays one recording, by name or already picked. `rate` changes its pitch and speed, `vary` how far
  // that wanders from one play to the next, `after` holds it back, and `from`
  // and `secs` play part of it.
  play(name, { pan = 0, vol = 1, verb = 0.2, rate = 1, vary = 0.05, after = 0, from = 0, secs = Infinity } = {}) {
    if (!this.e.running || this.e.settings.muted) return null;
    const clip = typeof name === 'string' ? this.samples.pick(name) : name;
    if (!clip) return null;
    const r = vary ? jitter(rate, vary) : rate;
    const heard = Math.min((clip.secs - from) / r, secs);
    const v = this.e.voice({ pan, gain: vol, verb, life: after + heard });
    if (!v) return null;
    this.samples.start(clip, v, { at: this.e.now + after, rate: r, from, secs });
    return clip;
  }

  // ---- player weapons ----------------------------------------------------

  fire(kind, pan = 0, vol = 1) {
    const verb = { catapult: 0.2, trebuchet: 0.2, cannon: 0.4, mortar: 0.35, artillery: 0.45, missile: 0.3 }[kind];
    if (verb === undefined) return;
    this.play(kind, { pan, vol, verb });
    if (kind === 'cannon') this.e.duckMusic(0.25, 0.15);
    if (kind === 'artillery') this.e.duckMusic(0.2, 0.12);
  }

  // A click from an empty or out-of-range weapon.
  dryFire(pan = 0) {
    if (this.throttle('dry', 0.12)) return;
    this.play('dry', { pan, verb: 0.05 });
  }

  // ---- special powers ----------------------------------------------------

  powerReady() {
    this.cue('powerReady');
  }

  upgrade() {
    this.play('anvil', { verb: 0.3 });
  }

  // The power let go: what launches it and what is heard on the way down.
  power(kind, pan = 0, spec = {}) {
    switch (kind) {
      case 'volley':
        return this.play('pVolley', { pan, verb: 0.3 });
      case 'boulders':
        return this.play('pBoulders', { pan, verb: 0.3 });
      case 'chain':
        this.e.duckMusic(0.3, 0.3);
        return this.play('pChain', { pan, verb: 0.4 });
      case 'creeping':
        return this.play('pCreeping', { pan, verb: 0.35 });
      case 'railway':
        this.e.duckMusic(0.5, 1.2);
        return this.play('pRailway', { verb: 0.4, vary: 0 });
      case 'airstrike': {
        // The jets are overhead, and loudest, as they arrive.
        this.e.duckMusic(0.35, 1.4);
        const jets = this.samples.pick('pAirstrike');
        const early = (jets?.peak ?? 0) - (spec.arrive ?? 1.4);
        return this.play(jets, { verb: 0.25, vary: 0, from: Math.max(0, early), after: Math.max(0, -early) });
      }
    }
  }

  powerImpact(kind, water, pan, vol = 1) {
    switch (kind) {
      case 'firepot':
        this.fireRoar(pan, 0.8 * vol);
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

  // An explosion; size 0..1 picks a small, medium or large one, and leans it
  // lower the bigger it is.
  explosion(size, pan = 0, vol = 1) {
    if (this.stacked('explosion', size)) return;
    const name = size > 0.77 ? 'boomL' : size > 0.45 ? 'boomM' : 'boomS';
    this.play(name, { pan, vol: vol * (0.75 + size * 0.25), verb: 0.35, rate: 1.06 - size * 0.08 });
    if (size > 0.6) this.e.duckMusic(0.35 * size, 0.2);
  }

  // Thunder: a crack if it is near, or a roll that comes a moment after the
  // light.
  thunder(near = false, pan = 0) {
    this.play(near ? 'thunderNear' : 'thunderFar', { pan, verb: 0.2, after: near ? 0.12 : 0.7 });
  }

  // A stone or ball hitting ground or masonry.
  crunch(pan = 0, vol = 1, heavy = false) {
    if (this.stacked('crunch', heavy ? 1 : 0)) return;
    this.play(heavy ? 'boulder' : 'crunch', { pan, vol, verb: 0.2 });
  }

  splash(pan = 0, vol = 1, big = false) {
    if (this.stacked('splash', big ? 1 : 0)) return;
    this.play(big ? 'splashL' : 'splashS', { pan, vol, verb: 0.12, vary: 0.08 });
  }

  // Player shot landing.
  impact(kind, water, pan, vol = 1) {
    if (water) {
      this.splash(pan, vol, kind === 'trebuchet' || kind === 'mortar' || kind === 'missile');
      if (kind === 'mortar' || kind === 'missile') this.explosion(0.35, pan, vol * 0.5);
      return;
    }
    switch (kind) {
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

  // An enemy ship's gun, heard from offshore. Oared-boat eras throw with a
  // bowstring snap; later fleets fire guns.
  shipFire(era, pan, vol = 0.6) {
    if (this.throttle('shipFire', 0.08)) return;
    this.play(ANCIENT.has(era) ? 'bolt' : era === 'missile' ? 'shipMissile' : 'shipGun', { pan, vol, verb: 0.4 });
  }

  // A shot coming in, timed to end as it lands, after `secs`.
  incoming(era, secs, pan, vol = 0.35) {
    if (this.throttle('incoming', 0.3)) return;
    const name = ANCIENT.has(era) ? 'inStone' : era === 'missile' ? 'inMissile' : 'inShell';
    const clip = this.samples.pick(name);
    if (!clip) return;
    this.play(clip, { pan, vol, verb: 0.2, vary: 0, after: Math.max(0, secs - clip.secs), from: Math.max(0, clip.secs - secs) });
  }

  // Enemy shot landing on the shore.
  enemyImpact(era, water, fire, pan, vol = 0.8) {
    if (water) return this.splash(pan, vol * 0.6);
    if (fire) this.fireRoar(pan, vol * 0.8);
    if (ANCIENT.has(era)) return this.crunch(pan, vol);
    if (era === 'cannon') return this.crunch(pan, vol, true);
    this.explosion(era === 'missile' ? 0.8 : 0.5, pan, vol);
  }

  // A ship taking a hit: splintering wood, or a ringing steel hull from the
  // ironclad eras on.
  shipHit(stage, pan, vol = 0.8) {
    if (this.stacked('shipHit')) return;
    this.play(stage >= 5 ? 'hitSteel' : 'hitWood', { pan, vol, verb: 0.25 });
  }

  // A ship going down.
  sink(stage, big, pan, vol = 1) {
    this.play(stage >= 5 ? 'sinkSteel' : 'sinkWood', { pan, vol: vol * (big ? 1.2 : 1), verb: 0.3, rate: big ? 0.85 : 1 });
    this.splash(pan, vol * 0.8, true);
  }

  // ---- shore -------------------------------------------------------------

  wallBroken(pan, vol = 0.9) {
    if (this.throttle('wall', 0.06)) return;
    this.play('wall', { pan, vol, verb: 0.25, vary: 0.08 });
  }

  fireRoar(pan, vol = 0.6) {
    if (this.throttle('fire', 0.15)) return;
    this.play('fire', { pan, vol, verb: 0.12 });
  }

  emplHit(pan, vol = 0.8) {
    this.play('gunHit', { pan, vol, verb: 0.25 });
  }

  emplLost(pan, vol = 0.9) {
    this.play('gunLost', { pan, vol, verb: 0.25 });
    this.explosion(0.4, pan, vol * 0.7);
  }

  sapperDig(pan) {
    if (this.throttle('dig', 0.45)) return;
    this.play('dig', { pan, verb: 0.12, vary: 0.1 });
  }

  sapperKilled(pan) {
    this.play('sapper', { pan, verb: 0.2 });
  }

  // ---- building ----------------------------------------------------------

  stoneDrop(pan, claimed) {
    this.play('stone', { pan, verb: 0.15 });
    if (claimed > 0) this.chime(Math.min(4, 1 + Math.floor(claimed / 6)));
  }

  // A bell rung up a chord: new land enclosed.
  chime(steps = 3) {
    [0, 4, 7, 12, 16].slice(0, steps + 1).forEach((n, i) => {
      this.play('bell', { vol: 0.8, verb: 0.35, vary: 0, rate: semis(n), after: 0.08 + i * 0.08 });
    });
  }

  rotate() {
    if (this.throttle('rot', 0.05)) return;
    this.play('turn', { verb: 0.05, vary: 0.08 });
  }

  // A stone that will not go there.
  blocked() {
    if (this.throttle('blocked', 0.15)) return;
    this.play('blocked', { verb: 0.05 });
  }

  emplPlaced(pan, kind) {
    this.play(ANCIENT.has(kind) ? 'placeWood' : 'placeIron', { pan, verb: 0.15 });
  }

  homeChosen() {
    this.cue('home');
  }

  // ---- cues --------------------------------------------------------------

  // Horn calls and the like keep their pitch, so they sit with the music.
  cue(name, vol = 1, after = 0) {
    return this.play(name, { vol, verb: 0.3, vary: 0, after });
  }

  // War horn or siren announcing a wave.
  wave(era) {
    this.cue(era === 'missile' ? 'alarm' : era === 'artillery' ? 'bugle' : 'horn');
  }

  flagship() {
    this.cue('bossHorn');
  }

  // A boss about to strike: drums under a horn from the sailing fleets, a
  // klaxon from the steel ones.
  bossAim(kind, pan = 0) {
    this.play(kind === 'ironclad' || kind === 'missiles' ? 'aimSteel' : 'aimSail', { pan, verb: 0.3, vary: 0 });
  }

  // The Dragon runs up the beach.
  ram(pan = 0) {
    this.play('ram', { pan, verb: 0.3 });
  }

  // The heads-up before a phase: a horn call per phase.
  phaseWarning(phase) {
    const name = { siege: 'cueSiege', arm: 'cueArm', mend: 'cueMend' }[phase];
    if (name) this.cue(name);
  }

  // Phase begins: a drum hit (siege adds a cymbal).
  phaseStart(phase) {
    this.cue(phase === 'siege' ? 'drumSiege' : 'drum');
  }

  filmOpen() {
    this.cue('filmOpen');
  }

  // The camera sweeps back to the player.
  filmClose() {
    this.cue('filmClose');
  }

  // The game's name comes up at the end of the opening.
  titleHit() {
    this.cue('title');
  }

  // Slow motion: a rush of air that ends as the blow lands, after `secs`.
  slowMotion(secs = 0.9) {
    const rush = this.samples.pick('slowRush');
    if (rush) this.play(rush, { verb: 0.3, vary: 0, rate: Math.min(1.8, Math.max(0.6, rush.secs / secs)), secs });
    this.cue('slowBlow', 1, secs);
  }

  // Walls climbing out of the ground for `secs`.
  wallsRise(secs = 3) {
    const clip = this.samples.pick('wallsRise');
    if (clip) this.play(clip, { verb: 0.25, vary: 0, rate: Math.min(1.2, Math.max(0.7, clip.secs / secs)), secs });
  }

  // The sea comes in over the land, for `secs`.
  flood(secs = 6) {
    this.play('flood', { verb: 0.2, vary: 0, secs });
  }

  // A line of the round's score comes up; each rings a step higher.
  tally(i = 0) {
    this.play('coin', { verb: 0.2, vary: 0, rate: semis([0, 2, 4, 7][Math.min(i, 3)]) });
  }

  // Countdown tick; `final` is the last one.
  tick(final = false) {
    this.play(final ? 'tickEnd' : 'tick', { verb: 0.05, vary: 0 });
  }

  landing(pan) {
    this.play('landing', { pan, verb: 0.25, vary: 0 });
  }

  keepWrecked(pan) {
    this.play('keep', { pan, verb: 0.3 });
    this.e.duckMusic(0.35, 0.6);
  }

  // Another keep takes the crown, once the old one has come down.
  crownPassed() {
    this.cue('toll', 1, 1.2);
  }

  shipsRetreat() {
    this.cue('shipBell');
  }

  // Mend is over and the castle is sealed.
  mended() {
    this.cue('cheer');
  }

  quota() {
    this.cue('quota');
  }

  win() {
    this.cue('quota');
  }

  lose() {
    this.cue('mendFail');
  }

  // Menu buttons.
  uiClick() {
    if (this.throttle('ui', 0.04)) return;
    this.play('click', { verb: 0, vary: 0.03 });
  }
}
