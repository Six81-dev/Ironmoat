import { Samples } from './samples.js';
import { Sfx } from './sfx.js';
import { Ambience } from './ambience.js';
import { Music } from './music.js';
import { OpeningTrack } from './openingtrack.js';
import { IntroSound } from './introsound.js';

// Turns what the game reports (its event queue and its state each frame)
// into sound. `panAt(x, y)` maps a map position to stereo pan, -1..1, and a
// loudness scale for things far off screen.

const MOOD = { muster: 'calm', arm: 'build', siege: 'siege', mend: 'mend' };
const TIMED = new Set(['arm', 'siege', 'mend']);

export class SoundDirector {
  constructor(engine, panAt = () => ({ pan: 0, vol: 1 }), musicOpts = {}) {
    this.e = engine;
    this.samples = new Samples(engine);
    this.sfx = new Sfx(engine, this.samples);
    this.amb = new Ambience(engine, this.samples);
    this.music = new Music(engine, musicOpts);
    this.opening = new OpeningTrack(engine, this.music.rec);
    this.intro = new IntroSound(engine, this.samples);
    this.panAt = panAt;
    this.game = null;
    this.launched = new Set();
    this.whistled = new Set();
    this.lastTick = 0;
    this.lastWarn = 0;
    this.frames = 0;
  }

  setGame(game) {
    this.game = game;
    this.launched.clear();
    this.whistled.clear();
    this.lastTick = 0;
    this.music.setEra(game.era.id);
    this.samples.era(game.era.id);
    this.music.setMood(MOOD[game.phase] || 'calm');
  }

  // Title screen: quiet score in the given era's colours.
  title(eraId) {
    this.music.setEra(eraId);
    this.samples.era(eraId);
    this.music.setMood('title');
  }

  // Films between phases (src/cinema).
  beginFilm() {
    this.e.setFilm(true);
    if (this.e.running) this.sfx.filmOpen();
  }

  endFilm() {
    this.e.setFilm(false);
    if (this.e.running) this.sfx.filmClose();
  }

  // ---- the opening film (src/opening) ---------------------------------------

  // Before the film: nothing plays, and its music loads.
  awaitOpening() {
    this.music.setMood('off');
    this.samples.era('catapult', ['trebuchet', 'cannon', 'mortar', 'artillery', 'missile']);
    this.samples.load('intro', 'high'); // wanted at the first tap
    this.opening.load();
  }

  // `from` is where in the film it starts.
  beginOpening(from) {
    this.music.setMood('off');
    this.launched.clear();
    this.whistled.clear();
    this.e.setFilm(true, 1);
    this.opening.begin(from);
  }

  // The film's time `dt` after `time`, kept in step with its music.
  openingTime(time, dt) {
    return this.opening.follow(time + dt, dt);
  }

  // The name comes up: one deep hit, and the title track.
  openingTitle() {
    this.music.setMood('title');
    if (this.e.running) this.sfx.titleHit();
  }

  endOpening() {
    this.opening.stop();
    this.e.setFilm(false);
    this.music.setMood('title');
  }

  horn() {
    if (this.e.running) this.sfx.wave('catapult');
  }

  jets() {
    if (this.e.running) this.sfx.power('airstrike', 0, { arrive: 0.15, shots: 7, gap: 0.09 });
  }

  // A replay: the shot being shown and what it did, without the rest of the
  // battle. `past` is from Recorder.eventsBetween.
  replay(past, shot) {
    const heard = past.filter((x) => x.shot === shot).map((x) => x.e);
    if (heard.length) this.handleEvents(heard);
  }

  // Time slows; the blow lands in `secs`.
  slowMotion(secs) {
    if (this.e.running) this.sfx.slowMotion(secs);
  }

  wallsRise(secs) {
    if (this.e.running) this.sfx.wallsRise(secs);
  }

  flood(secs) {
    if (this.e.running) this.sfx.flood(secs);
  }

  at(x, y) {
    return this.panAt(x, y);
  }

  handleEvents(events, game = this.game) {
    if (!this.e.running || !game) return;
    const s = this.sfx;
    const era = game.era.id;
    for (const ev of events) {
      const p = ev.x !== undefined ? this.at(ev.x, ev.y) : { pan: 0, vol: 1 };
      switch (ev.type) {
        case 'phase':
          this.music.setMood(MOOD[ev.phase] || 'calm');
          if (ev.warning > 0) {
            s.phaseWarning(ev.phase);
            this.lastWarn = Math.ceil(ev.warning);
          }
          break;
        case 'phaseStart':
          s.phaseStart(ev.phase);
          break;
        case 'homeChosen':
          s.homeChosen();
          break;
        case 'emplPlaced':
          s.emplPlaced(p.pan, era);
          break;
        case 'fire':
          s.fire(ev.kind, p.pan, p.vol);
          break;
        case 'noShot':
          s.dryFire(p.pan);
          break;
        case 'impact':
          if (ev.power) s.powerImpact(ev.kind, ev.water, p.pan, p.vol);
          else if (ev.owner === 'player') s.impact(ev.kind, ev.water, p.pan, p.vol);
          else if (ev.big && game.stage >= 3) s.explosion(0.8, p.pan, p.vol);
          else s.enemyImpact(era, ev.water, false, p.pan, p.vol * 0.85);
          break;
        case 'lightning':
          s.thunder(ev.ship !== null, p.pan);
          break;
        case 'shipHit':
          s.shipHit(game.stage, p.pan, p.vol);
          break;
        case 'sink':
          s.sink(game.stage, ev.ship === 'flagship', p.pan, p.vol);
          break;
        case 'wallBroken':
          s.wallBroken(p.pan, ev.by === 'sapper' ? 0.6 : 0.9);
          break;
        case 'scorched':
          s.fireRoar(p.pan, 0.6 * p.vol);
          break;
        case 'emplHit':
          s.emplHit(p.pan, p.vol);
          break;
        case 'emplLost':
          s.emplLost(p.pan, p.vol);
          break;
        case 'landing':
          s.landing(p.pan);
          break;
        case 'sapperDig':
          s.sapperDig(p.pan);
          break;
        case 'sapperKilled':
          s.sapperKilled(p.pan);
          break;
        case 'keepWrecked':
          s.keepWrecked(p.pan);
          break;
        case 'wave':
          s.wave(era);
          break;
        case 'powerReady':
          s.powerReady();
          break;
        case 'upgrade':
          s.upgrade();
          break;
        case 'power':
          s.power(ev.kind, p.pan, game.era.power);
          break;
        case 'bossAim':
          s.bossAim(ev.kind, p.pan);
          break;
        case 'bossRam':
          s.ram(p.pan);
          break;
        case 'bossWeak':
          s.emplHit(p.pan, 1);
          break;
        case 'bossTurret':
        case 'bossStunned':
          s.explosion(1, p.pan, p.vol);
          break;
        case 'flagship':
          if (!this.music.rec.sting('sting-flagship', { duck: true })) s.flagship();
          break;
        case 'quota':
          s.quota();
          break;
        case 'dropBlocked':
          s.blocked();
          break;
        case 'fleetWithdraws':
          s.shipsRetreat();
          break;
        case 'crownPassed':
          s.crownPassed();
          break;
        case 'mendResult':
          // An open castle ends the game, which has its own sting.
          if (ev.held) s.mended();
          break;
        case 'rotate':
          s.rotate();
          break;
        case 'stonesCrumbled':
          s.wallBroken(0, 0.7);
          break;
        case 'pieceDropped':
          s.stoneDrop(0, ev.newlyClaimed);
          break;
        case 'gameOver':
          this.music.setMood('off');
          if (ev.result === 'won') {
            if (!this.music.rec.sting('sting-victory')) s.win();
          } else if (!this.music.rec.sting('sting-defeat')) s.lose();
          break;
      }
    }
  }

  // Once a frame: enemy shots, countdown ticks, ambience and music.
  update(game = this.game, { playing = true } = {}) {
    if (!this.e.running) return;
    if (game && playing) {
      this.enemyShots(game);
      this.countdown(game);
    }
    const sky = game && playing && (game.phase === 'arm' || game.phase === 'siege') ? game.sky.kind : 'clear';
    const near = game && game.phase === 'siege' ? 1 : 0.4;
    if (game && playing && game.sky.kind !== 'clear') this.samples.keep('weather');
    this.amb.update({ storm: sky === 'storm' ? near : 0, night: sky === 'night' ? near : 0, siege: !!game && playing && game.phase === 'siege' && !game.warning, era: game ? game.era.id : 'catapult' });
    this.music.update();
  }

  // Enemy shots are queued with a delay for volleys, so their launch and the
  // incoming whistle are taken from the projectiles themselves.
  enemyShots(game) {
    const era = game.era.id;
    for (const pr of game.projectiles) {
      if (pr.owner !== 'enemy') continue;
      if (pr.t >= 0 && !this.launched.has(pr.id)) {
        this.launched.add(pr.id);
        const p = this.at(pr.x0, pr.y0);
        this.sfx.shipFire(era, p.pan, 0.55 * p.vol);
      }
      const lead = Math.min(1.1, pr.dur * 0.7);
      if (pr.t >= pr.dur - lead && !this.whistled.has(pr.id)) {
        this.whistled.add(pr.id);
        const p = this.at(pr.x1, pr.y1);
        this.sfx.incoming(era, Math.max(0.2, pr.dur - pr.t), p.pan, 0.35 * p.vol);
      }
    }
    if (++this.frames % 120 === 0 && this.launched.size > 64) {
      const live = new Set(game.projectiles.map((pr) => pr.id));
      for (const set of [this.launched, this.whistled]) for (const id of set) if (!live.has(id)) set.delete(id);
    }
  }

  // Ticks through the heads-up countdown and the last 3 seconds of a timer.
  countdown(game) {
    if (game.warning) {
      const n = Math.ceil(game.warnLeft);
      if (n !== this.lastWarn) {
        this.lastWarn = n;
        if (n >= 1) this.sfx.tick(false);
      }
      this.lastTick = 0;
      return;
    }
    if (!TIMED.has(game.phase)) {
      this.lastTick = 0;
      return;
    }
    const n = Math.ceil(game.phaseTime);
    if (n !== this.lastTick) {
      if (this.lastTick && n >= 1 && n <= 3) this.sfx.tick(n === 1);
      this.lastTick = n;
    }
  }
}
