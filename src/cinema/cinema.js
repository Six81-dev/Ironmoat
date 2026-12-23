import { PHASE } from '../game.js';
import { makeSight } from './sight.js';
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
    this.takes = 0;
  }

  get playing() {
    return !!this.film;
  }

  setGame(game) {
    this.cancel();
    this.game = game;
    this.heldKeeps = new Set();
    this.takes = 0;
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
    this.held = events.slice(i);
    this.start(film);
    return events.slice(0, i);
  }

  plan(phase) {
    const g = this.game;
    if (this.mode === 'off' || !g) return null;
    const view = this.view;
    const o = { game: g, heightAt: view.heightAt, sight: makeSight(g, view.heightAt), take: this.takes, short: this.mode === 'short', wide: view.camera.aspect < 1 ? 1.3 : 1 };
    if (phase === PHASE.SIEGE) return fleetFilm(o);
    if (phase === PHASE.ARM && g.lastMend) {
      const captured = g.heldKeeps().map((k) => k.id).filter((id) => !this.heldKeeps.has(id));
      return bannersFilm({ ...o, captured });
    }
    return null;
  }

  start(film) {
    this.takes++;
    this.film = film;
    this.time = 0;
    this.index = -1;
    this.shotStart = 0;
    this.secs = film.shots.reduce((a, s) => a + s.secs, 0);
    this.view.beginFilm();
    this.ui.beginFilm(film.kind, this.game);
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
      if (shot.aims) for (const e of this.game.emplacements) e.facing = shot.aims.get(e.id) ?? e.facing;
    }
    view.poseFilm(shot.at(Math.min(1, (this.time - from) / shot.secs)));
    if (film.runs) {
      const left = runLeft(this.time / this.secs);
      view.shipShift = new Map([...film.runs].map(([id, [x, z]]) => [id, [x * left, z * left]]));
    }
    if (film.center) view.setClaimSweep(film.center, this.time / Math.min(SWEEP_SECS, film.shots[0].secs));
    if (film.raise !== null && film.raise !== undefined) view.flagRaise = { id: film.raise, k: Math.min(1, this.time / Math.min(FLAG_SECS, this.secs * 0.7)) };
    this.ui.filmProgress(this.time / this.secs);
  }

  skip() {
    if (this.film) this.time = this.secs;
  }

  end() {
    this.film = null;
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
