import { Game, PHASE } from './game.js';
import { WorldView } from './render/world.js';
import { UI } from './ui.js';
import { Input } from './input.js';

const params = new URLSearchParams(location.search);
const seedParam = params.get('seed');

const view = new WorldView(document.getElementById('app'));
const ui = new UI();
let paused = false;
const input = new Input(view, {
  onPause: () => {
    if (game.phase === PHASE.OVER) return;
    paused = !paused;
    ui.setPaused(paused);
  },
});

let game;
let overShown = false;

function newGame(seed) {
  game = new Game({ seed: seed ?? (Math.random() * 2 ** 32) >>> 0 });
  overShown = false;
  view.setGame(game);
  input.setGame(game);
  if (params.has('debug')) window.ironmoat = { game, view };
}

newGame(seedParam !== null ? Number(seedParam) : undefined);

function begin() {
  input.enabled = true;
  ui.banner('Muster', 'Choose your home keep', 2.5);
}

ui.showTitle(begin);

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (input.enabled && !paused) game.update(dt);
  const events = game.drainEvents();
  view.handleEvents(events);
  ui.handleEvents(events, game);
  input.refresh();
  view.update(paused ? 0 : dt, input.state);
  ui.update(game, dt);
  if (game.phase === PHASE.OVER && !overShown) {
    overShown = true;
    setTimeout(() => {
      input.enabled = false;
      ui.showGameOver(game, () => {
        newGame();
        begin();
      });
    }, 1500);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
