import { T, S, DIR4 } from './grid.js';

// Enclosure rule: flood-fill from the map edge and from every water tile across
// every tile that is not wall, using 4-way steps (a diagonal gap is a breach).
// Any non-water, non-rock tile the fill cannot reach, and that is not a wall
// itself, is claimed. `extraWalls` (a Set of tile indices) lets the UI preview a
// piece before it is dropped.
export function computeClaim(map, structures, extraWalls = null) {
  const { w, h, terrain } = map;
  const n = w * h;
  const reached = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const isWall = (i) => structures[i] === S.WALL || (extraWalls !== null && extraWalls.has(i));
  const push = (i) => {
    if (!reached[i] && !isWall(i)) {
      reached[i] = 1;
      queue[tail++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  for (let i = 0; i < n; i++) if (terrain[i] === T.WATER) push(i);

  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    const y = (i - x) / w;
    for (const [dx, dy] of DIR4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      push(ny * w + nx);
    }
  }

  const claimed = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!reached[i] && !isWall(i) && terrain[i] !== T.WATER && terrain[i] !== T.ROCK) claimed[i] = 1;
  }
  return claimed;
}
