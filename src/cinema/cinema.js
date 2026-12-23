import { PHASE } from '../game.js';
import { makeSight } from './sight.js';
import { Recorder, standIn } from './recorder.js';
import { replayFilm } from './replay.js';
import { fleetFilm, bannersFilm, runLeft } from './shots.js';

// Plays the short films in the gaps between phases. While one runs the game
// itself is held still (main.js stops updating it) and the phase's own events
// wait here, so its banner and countdown start when the film ends.

const FLAG_SECS = 1.4; // a newly won keep's flag climbs its pole
const SWEEP_SECS = 2.2; // the claimed land lights up from the keep outwards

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
    return events.slice(0, i);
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
    const view = this.view;
    const o = { game: g, heightAt: view.heightAt, sight: makeSight(g, view.heightAt), take: this.takes[phase] || 0, short: this.mode === 'short', wide: view.camera.aspect < 1 ? 1.3 : 1 };
    if (phase === PHASE.SIEGE) return fleetFilm(o);
    // A stage won in its Siege ends on the replay; there is nothing to mend.
    if (rec && (phase === PHASE.MEND || g.result === 'won')) return replayFilm({ ...o, rec, breach: phase === PHASE.MEND });
    if (phase === PHASE.ARM && g.lastMend) {
      const captured = g.heldKeeps().map((k) => k.id).filter((id) => !this.heldKeeps.has(id));
      return bannersFilm({ ...o, captured });
    }
    return null;
  }

  start(film) {
    this.film = film;
    this.time = 0;
    this.index = -1;
    this.shotStart = 0;
    this.secs = film.shots.reduce((a, s) => a + s.secs, 0);
    this.view.beginFilm();
    this.shown = null;
    this.ui.beginFilm(film.kind, this.game, film.shots[0].caption);
    this.sound.beginFilm(film.kind);
    this.pose();
  }

  // Moves the film on. Returns the held events on the frame it ends.
  update(dt) {
    if (!this.film) return [];
    this.time += dt;
    if (this.time >= this.secs) return this.end();
    this.pose();
    return [];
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
    if (film.kind === 'replay') this.poseReplay(film.replay);
    view.poseFilm(shot.at(Math.min(1, (this.time - from) / shot.secs)));
    if (film.runs) {
      const left = runLeft(this.time / this.secs);
      view.shipShift = new Map([...film.runs].map(([id, [x, z]]) => [id, [x * left, z * left]]));
    }
    if (film.center) view.setClaimSweep(film.center, this.time / Math.min(SWEEP_SECS, film.shots[0].secs));
    if (film.raise !== null && film.raise !== undefined) view.flagRaise = { id: film.raise, k: Math.min(1, this.time / Math.min(FLAG_SECS, this.secs * 0.7)) };
    this.ui.filmProgress(this.time / this.secs);
  }

  // Shows the Siege as it was at this point of the replay, playing what
  // happened since the last frame; after the replay, the game as it is now.
  poseReplay(replay) {
    const { view, time } = this;
    if (!replay || time >= replay.until) {
      if (this.shown !== 'now') {
        // Shots still in the air would hang there.
        view.showGame(standIn(this.game, { projectiles: [] }), true);
        this.shown = 'now';
      }
      this.rate = 1;
      return;
    }
    const { rec, clock } = replay;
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
    this.film = null;
    this.rate = 1;
    this.slowed = false;
    const events = this.held;
    this.held = [];
    this.view.endFilm();
    this.ui.endFilm();
    this.sound.endFilm();
    return events;
  }

  // Drops a film without playing on, for a new stage.
  cancel() {
    if (this.film) this.end();
  }
}
