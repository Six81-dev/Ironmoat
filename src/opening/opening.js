import { Stage, at } from './stage.js';
import { SCENES, script, cameraAt } from './scenes.js';

// Plays the opening film: six ages of the same keep, built beforehand and
// swapped on the cut, driven by the script in scenes.js.

const STEP = 1 / 30; // the most the scene moves at a time
const MENU = 1; // seconds before the end that the menu starts to show

export class Opening {
  // `ui` shows the bars, words and title; `onMenu` is called when the menu
  // should come up over the last scene (at once if the film was skipped) and
  // `onEnd` when the film is done with the screen.
  constructor({ view, ui, sound, onMenu, onEnd }) {
    Object.assign(this, { view, ui, sound, onMenu, onEnd });
    this.ages = new Map(); // stage number -> { stage, world }
    this.film = null;
    this.playing = false;
  }

  // Builds the next age not yet built, and draws it once so the graphics card
  // has it ready for the cut. Whatever covers the screen must be up. Returns
  // false once all six are built.
  prepare() {
    for (let n = 1; n <= 6; n++) {
      if (this.ages.has(n)) continue;
      this.view.env.keepBakes(true);
      const stage = new Stage(n);
      const world = this.view.buildWorld(stage.game);
      stage.heightAt = world.fields.heightAt;
      this.ages.set(n, { stage, world });
      const home = this.view.world();
      this.view.showWorld(world);
      stage.reset(SCENES.find((s) => s.stage === n));
      this.view.update(0, null);
      this.view.showWorld(home);
      return true;
    }
    return false;
  }

  start({ short = false } = {}) {
    while (this.prepare());
    this.film = script(short);
    this.time = this.film.start;
    this.index = -1;
    this.playing = true;
    this.menuUp = false;
    this.home = this.view.world();
    this.view.beginFilm();
    this.view.weather.lamps = 0.35;
    this.ui.beginOpening();
    this.sound.beginOpening(this.time);
  }

  // One frame of the film, `dt` real seconds after the last.
  frame(dt, pointer) {
    this.time = this.sound.openingTime(this.time, dt);
    if (this.menuUp ? this.time >= this.film.end : this.time >= this.film.end - MENU) {
      if (this.menuUp) return this.finish();
      this.showMenu();
    }
    const { scenes } = this.film;
    let i = Math.max(0, this.index);
    while (i < scenes.length - 1 && this.time >= scenes[i + 1].from) i++;
    if (i !== this.index) this.cut(i);
    const scene = scenes[i];
    const secs = this.time - scene.from;
    const { stage } = this.ages.get(scene.stage);
    const target = scene.clock ? scene.clock(secs) : secs;
    const moved = Math.max(0, target - stage.time);
    for (let left = moved; left > 1e-6; left -= STEP) this.show(stage.step(Math.min(STEP, left)), stage);
    this.cues(scene, secs, stage);
    this.view.poseFilm(cameraAt(scene, secs, stage));
    this.view.update(moved, pointer);
    this.sound.update(stage.game, { playing: true });
  }

  show(events, stage) {
    if (!events.length) return;
    this.view.handleEvents(events);
    this.sound.handleEvents(events, stage.game);
  }

  cut(i) {
    this.index = i;
    const scene = this.film.scenes[i];
    const { stage, world } = this.ages.get(scene.stage);
    const { view } = this;
    if (view.game !== stage.game) view.showWorld(world);
    stage.reset(scene);
    scene.set?.(stage);
    view.clearActors();
    Object.assign(view.weather, view.weather.wanted(stage.game));
    this.done = new Set();
    view.weather.lit = 1;
    this.ui.openingCaption(scene.label ? stage.game.era : null);
    if (scene.slow) this.sound.slowMotion(scene.slow);
  }

  // The parts of a scene that are not ships or shots.
  cues(scene, secs, stage) {
    const { view } = this;
    const once = (key, when, fn) => {
      if (when === undefined || secs < when || this.done.has(key)) return;
      this.done.add(key);
      fn();
    };
    if (scene.torches) view.weather.lit = Math.min(1, Math.max(0, (secs - scene.torches[0]) / (scene.torches[1] - scene.torches[0])));
    if (scene.dawn) {
      view.weather.turning = secs < scene.dawn ? { night: 1 - secs / scene.dawn } : null;
    }
    once('horn', scene.horn, () => this.sound.horn());
    once('lightning', scene.lightning?.[0], () => {
      const [x, , y] = at(scene.lightning[1][0], 0, scene.lightning[1][1]);
      this.show([{ type: 'lightning', x, y, ship: null }], stage);
    });
    once('jets', scene.jets && 0, () => {
      const [x, , y] = at(scene.jets.s, 0, scene.jets.o);
      view.jets.fly({ x, y, dx: 1, dy: 0, length: 12 }, { ...stage.game.era.power, length: 12, arrive: scene.jets.arrive });
      this.sound.jets();
    });
    once('title', scene.title, () => {
      this.ui.openingTitle();
      this.sound.openingTitle();
    });
  }

  // To the menu straight away.
  skip() {
    if (!this.playing || this.menuUp) return;
    this.showMenu();
    this.film = { ...this.film, end: this.time + 0.5 };
  }

  showMenu() {
    this.menuUp = true;
    this.ui.openingOut();
    this.sound.endOpening();
    this.onMenu();
  }

  // Gives the screen back and frees the ages.
  finish() {
    this.playing = false;
    const { view } = this;
    view.weather.lamps = view.weather.lit = 1;
    view.weather.turning = null;
    view.endFilm(true);
    view.glide = null;
    view.showWorld(this.home);
    view.env.keepBakes(false);
    for (const { world } of this.ages.values()) view.freeWorld(world);
    this.ages.clear();
    this.ui.endOpening();
    this.onEnd?.();
  }
}
