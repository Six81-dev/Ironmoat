import { PHASE } from '../game.js';
import { makeSight } from './sight.js';
import { Recorder, standIn } from './recorder.js';
import { replayFilm } from './replay.js';
import { arrivalFilm, wallsFilm, floodFilm, ageFilm, breakFilm, withFlagship, fallenFilm } from './moments.js';
import { fleetFilm, bannersFilm, runLeft } from './shots.js';

// Plays the short films in the gaps between phases. While one runs the game
// itself is held still (main.js stops updating it) and the phase's own events
// wait here, so its banner and countdown start when the film ends.

const FLAG_SECS = 1.4; // a newly won keep's flag climbs its pole
const SWEEP_SECS = 2.2; // the claimed land lights up from the keep outwards

// The music stops and the closing fanfare plays as the last film starts, not
// after it.
const overCues = (at) => [{ at, type: 'phase' }, { at, type: 'gameOver' }];

export class Cinema {
  // `ui` shows the bars, caption and tally; `sound` the film's audio.
  constructor({ view, ui, sound, mode = 'full' }) {
    this.view = view;
    this.ui = ui;
    this.sound = sound;
    this.mode = mode;
    this.film = null;
    this.held = [];
    this.heldKeeps = new Set();
    this.takes = {}; // films shown before each phase, so angles vary
    this.recorder = new Recorder(); // main.js feeds it each step of play
    this.rate = 1; // how fast time runs in what is shown; below 1 is slow motion
  }

  get playing() {
    return !!this.film;
  }

  setGame(game) {
    this.cancel();
    this.game = game;
    this.heldKeeps = new Set();
    this.takes = {};
    this.recorder.clear();
    this.sappersSeen = false; // the first landing and the flagship are shown once a stage
    this.flagshipSeen = false;
    this.cues = [];
  }

  // A new stage opens with a flight in from the sea. Call once the stage is
  // set up; what the player should read first can wait behind it as usual.
  arrive() {
    if (this.mode === 'off' || !this.game) return;
    this.held = [];
    this.start(arrivalFilm(this.options(PHASE.MUSTER)));
  }

  // Looks through a frame's events for a phase that opens with a film. If
  // there is one it starts, and the events from that phase on are kept back
  // until it ends; the rest are returned.
  intercept(events) {
    if (this.film) {
      this.held.push(...events);
      return [];
    }
    const i = events.findIndex((e) => e.type === 'phase');
    if (i < 0) return events;
    const film = this.plan(events[i].phase);
    if (events[i].phase === PHASE.ARM) this.heldKeeps = new Set(this.game.heldKeeps().map((k) => k.id));
    if (!film) return events;
    this.takes[events[i].phase] = (this.takes[events[i].phase] || 0) + 1;
    this.held = events.slice(i);
    this.start(film);
    // Moments the film has its own place for wait for their cue.
    const cued = (e) => film.cues?.some((c) => c.type === e.type);
    this.cues = (film.cues || []).map((c) => ({ ...c, e: events.find((e) => e.type === c.type) })).filter((c) => c.e);
    this.held = this.held.filter((e) => !cued(e));
    return events.slice(0, i).filter((e) => !cued(e));
  }

  // Whether this Siege's recording is still to be shown. It is used up once a
  // later phase has had the chance.
  takeRecording(phase) {
    const rec = this.recorder;
    if ((phase !== PHASE.MEND && phase !== PHASE.OVER) || rec.game !== this.game || rec.used) return null;
    rec.used = true;
    return rec;
  }

  plan(phase) {
    const g = this.game;
    const rec = this.takeRecording(phase);
    if (this.mode === 'off' || !g) return null;
    const o = this.options(phase);
    const film = this.choose(phase, o, rec);
    return film && phase === PHASE.ARM && g.flagshipSpawned && !this.flagshipSeen ? this.showFlagship(film, o) : film;
  }

  showFlagship(film, o) {
    this.flagshipSeen = true;
    return withFlagship(film, o);
  }

  options(phase) {
    const g = this.game;
    const view = this.view;
    return { game: g, heightAt: view.heightAt, sight: makeSight(g, view.heightAt), take: this.takes[phase] || 0, short: this.mode === 'short', wide: view.camera.aspect < 1 ? 1.3 : 1 };
  }

  choose(phase, o, rec) {
    const g = this.game;
    if (phase === PHASE.SIEGE) return fleetFilm(o);
    if (phase === PHASE.OVER && g.result === 'lost') return { ...fallenFilm(o), last: true, cues: overCues(0.4) };
    if (phase === PHASE.OVER) return replayFilm({ ...o, rec: rec || new Recorder(), won: { last: true, cues: overCues(0.3) } });
    if (rec) {
      const film = replayFilm({ ...o, rec, sappers: !this.sappersSeen });
      if (film?.shots.some((s) => s.caption?.part === 'sappers')) this.sappersSeen = true;
      return film;
    }
    if (phase === PHASE.ARM && !g.lastMend) {
      const opening = g.run?.opening;
      if (opening === 'flood') return floodFilm(o);
      if (opening === 'break') return breakFilm(o);
      if (opening === 'age') return ageFilm(o);
      const film = wallsFilm(o);
      if (opening === 'crown' && film) film.shots[0].caption = { part: 'crown' };
      return film;
    }
    if (phase === PHASE.ARM && g.lastMend) {
      const captured = g.heldKeeps().map((k) => k.id).filter((id) => !this.heldKeeps.has(id));
      return bannersFilm({ ...o, captured });
    }
    return null;
  }

  start(film) {
    this.film = film;
    this.time = 0;
    this.struck = -1;
    this.index = -1;
    this.shotStart = 0;
    this.secs = film.shots.reduce((a, s) => a + s.secs, 0);
    this.view.beginFilm();
    this.shown = null;
    this.cues = [];
    this.ui.beginFilm(film.kind, this.game, film.shots[0].caption);
    this.sound.beginFilm(film.kind);
    if (film.walls) this.sound.wallsRise(film.walls.secs);
    if (film.flood) this.sound.flood(this.secs);
    this.pose();
  }

  // Moves the film on. Returns the held events on the frame it ends.
  update(dt) {
    if (!this.film) return [];
    this.time += dt;
    if (this.time >= this.secs) return this.end();
    this.pose();
    this.playCues(this.time);
    this.playStrikes();
    if (this.film.smoke) this.view.smoulder(this.film.smoke, dt);
    return [];
  }

  playCues(until) {
    const due = this.cues.filter((c) => c.at <= until);
    if (!due.length) return;
    this.cues = this.cues.filter((c) => c.at > until);
    this.sound.handleEvents(due.map((c) => c.e), this.game);
  }

  // Lightning at set moments of the film.
  playStrikes() {
    const due = this.film.strikes?.filter((s) => s.at > this.struck && s.at <= this.time) || [];
    this.struck = this.time;
    if (!due.length) return;
    const events = due.map(({ x, y }) => ({ type: 'lightning', x, y, ship: null }));
    this.view.handleEvents(events);
    this.sound.handleEvents(events, this.game);
  }

  pose() {
    const { film, view } = this;
    let i = 0;
    let from = 0;
    while (i < film.shots.length - 1 && this.time >= from + film.shots[i].secs) from += film.shots[i++].secs;
    const shot = film.shots[i];
    if (i !== this.index) {
      this.index = i;
      // Weapons turn to the angles this shot asks for. Only the look changes:
      // a weapon faces wherever it last fired.
      if (i > 0 && shot.caption) this.ui.filmCaption(shot.caption, this.game);
      if (shot.aims) for (const e of this.game.emplacements) e.facing = shot.aims.get(e.id) ?? e.facing;
    }
    const t = Math.min(1, (this.time - from) / shot.secs);
    if (film.kind === 'replay') this.poseReplay(film.replay);
    if (shot.scene) view.showGame(shot.scene(t));
    view.poseFilm(shot.at(t));
    if (film.flood) view.floodTo(film.flood(this.time / this.secs));
    if (film.rift) view.rift = film.rift(this.time / this.secs);
    if (film.walls) view.raiseWalls(film.walls.center, this.time / film.walls.secs);
    if (film.runs) {
      const left = film.run ? runLeft((this.time - film.run.from) / film.run.secs) : runLeft(this.time / this.secs);
      view.shipShift = new Map([...film.runs].map(([id, [x, z]]) => [id, [x * left, z * left]]));
    }
    if (film.center) view.setClaimSweep(film.center, this.time / Math.min(SWEEP_SECS, film.shots[0].secs));
    if (film.raise !== null && film.raise !== undefined) view.flagRaise = { id: film.raise, k: Math.min(1, this.time / Math.min(FLAG_SECS, this.secs * 0.7)) };
    this.ui.filmProgress(Math.min(1, this.time / (film.tallySecs || this.secs)));
  }

  // Shows the Siege as it was at this point of the replay, playing what
  // happened since the last frame; after the replay, the game as it is now.
  poseReplay(parts) {
    const { view, time } = this;
    const replay = parts.find((r) => time < r.until);
    if (!replay) {
      if (this.shown !== 'now') {
        // Shots still in the air would hang there.
        view.showGame(standIn(this.game, { projectiles: [] }), true);
        this.shown = 'now';
      }
      this.rate = 1;
      return;
    }
    const { rec, clock } = replay;
    // The same moment again from a new angle: back to its start.
    if (this.part !== replay) {
      this.part = replay;
      this.shown = null;
      this.slowed = false;
    }
    const now = clock(time);
    this.rate = Math.max(0.02, (clock(time + 0.02) - clock(time)) / 0.02);
    view.showGame(rec.at(now), this.shown === null);
    if (this.shown !== null) {
      const past = rec.eventsBetween(this.shown, now);
      view.handleEvents(past.map((x) => x.e));
      this.sound.replay(past, replay.shot);
    }
    const slowAt = replay.hitAt - 0.9;
    if (time >= slowAt && !this.slowed) {
      this.slowed = true;
      this.sound.slowMotion(replay.hitAt - time);
    }
    this.shown = now;
  }

  skip() {
    if (this.film) this.time = this.secs;
  }

  end() {
    this.playCues(Infinity); // a skipped film still sounds its cues
    const { last, rift } = this.film;
    if (rift) this.view.rift = 1;
    this.film = null;
    this.part = null;
    this.rate = 1;
    this.slowed = false;
    const events = this.held;
    this.held = [];
    this.view.endFilm(last);
    this.ui.endFilm(last);
    this.sound.endFilm();
    return events;
  }

  // Drops a film without playing on, for a new stage.
  cancel() {
    if (this.film) this.end();
  }
}
