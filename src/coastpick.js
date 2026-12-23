import { generateMap } from './map.js';
import { stageConfig } from './eras.js';
import { coastFor } from './coasts.js';
import { T } from './grid.js';

// The "Choose your next coast" cards: an overhead picture of each map on
// offer, how hard it is, where ships come from and what it pays.

const TILE = 8;
const GROUND = { [T.WATER]: '#24536b', [T.SAND]: '#d9c48f', [T.LAND]: '#6f9152', [T.ROCK]: '#85807a' };

// Paints the map as it will be played: `seed` and `coast` make the same map
// here as they do in Game.
export function drawCoast(canvas, map, sides) {
  const ctx = canvas.getContext('2d');
  canvas.width = map.w * TILE;
  canvas.height = map.h * TILE;
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++) {
      ctx.fillStyle = GROUND[map.terrain[y * map.w + x]];
      ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
    }
  for (const k of map.keeps) {
    ctx.fillStyle = '#1b1608';
    ctx.fillRect(k.x * TILE - 2, k.y * TILE - 2, TILE * 2 + 4, TILE * 2 + 4);
    ctx.fillStyle = '#f8e3a3';
    ctx.fillRect(k.x * TILE, k.y * TILE, TILE * 2, TILE * 2);
  }
  const [w, h] = [canvas.width, canvas.height];
  const spots = {
    top: [0.2, 0.5, 0.8].map((f) => [w * f, 6, Math.PI / 2]),
    left: [0.36, 0.58].map((f) => [6, h * f, 0]),
    bottom: [0.2, 0.5, 0.8].map((f) => [w * f, h - 6, -Math.PI / 2]),
    right: [0.36, 0.58].map((f) => [w - 6, h * f, Math.PI]),
  };
  ctx.fillStyle = '#ff6a55';
  for (const side of sides)
    for (const [x, y, turn] of spots[side]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(turn);
      ctx.fillRect(0, -3, 14, 6);
      ctx.beginPath();
      ctx.moveTo(13, -9);
      ctx.lineTo(27, 0);
      ctx.lineTo(13, 9);
      ctx.fill();
      ctx.restore();
    }
}

// Shows a card for each option ({ coast, seed }) and calls `onPick` with the
// one chosen. `onBack`, if given, adds a way back.
export function pickCoast({ stage, options, onPick, onBack = null }) {
  const screen = document.getElementById('coast-screen');
  const list = document.getElementById('coast-cards');
  const back = document.getElementById('coast-back');
  const close = (fn) => {
    screen.classList.add('hidden');
    list.replaceChildren();
    fn();
  };
  list.replaceChildren(
    ...options.map((o) => {
      const coast = coastFor(o.coast);
      const map = generateMap(o.seed, stageConfig(undefined, stage, { coast: o.coast }));
      const b = document.createElement('button');
      b.className = `coast-card ${coast.level.toLowerCase()}`;
      b.innerHTML = `<canvas aria-hidden="true"></canvas>
        <span class="coast-words"><b>${coast.name}</b>
        <span class="coast-tags"><i>${coast.level}</i><span>${map.keeps.length} keeps</span><span>Points ×${coast.score}</span></span>
        <span class="coast-note">${coast.note}</span></span>`;
      drawCoast(b.querySelector('canvas'), map, coast.sides);
      b.addEventListener('click', () => close(() => onPick(o)));
      return b;
    }),
  );
  back.classList.toggle('hidden', !onBack);
  back.onclick = onBack ? () => close(onBack) : null;
  screen.classList.remove('hidden');
}
