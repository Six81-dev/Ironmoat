import { S, T } from '../grid.js';
import { WATER_Y } from '../render/terrain.js';

// What a camera down among the walls can see and where it fits. Points are
// [x, y, z] in world units, where tile (i, j) spans x i..i+1 and z j..j+1.

// How far things stand above the ground they are on.
const TALL = { [S.WALL]: 1.15, [S.KEEP]: 2.9, [S.EMPL]: 1.6 };
const ROCK = 1.5;
const TREES = 3.2; // woods grow on the land outside the board
const STEP = 0.2;

export function makeSight(game, heightAt) {
  // The top of whatever stands at (x, z), or the ground or sea if nothing does.
  const topAt = (x, z) => {
    const ground = Math.max(WATER_Y, heightAt(x, z));
    const tx = Math.floor(x);
    const tz = Math.floor(z);
    if (!game.inBounds(tx, tz)) return ground > WATER_Y + 0.25 ? ground + TREES : ground;
    const i = game.idx(tx, tz);
    const s = game.structures[i];
    if (s) return ground + TALL[s];
    return game.map.terrain[i] === T.ROCK ? ground + ROCK : ground;
  };
  // Room for the camera itself at `p`, with `r` clear on every side.
  const room = (p, r = 0.45) => {
    for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      if (p[1] < topAt(p[0] + dx, p[2] + dz) + 0.25) return false;
    }
    return true;
  };
  // Nothing stands between `a` and `b`. The last `skip` tiles before `b` are
  // not tested, since the subject itself stands there.
  const clear = (a, b, skip = 1.2) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    for (let s = STEP; s < d - skip; s += STEP) {
      const k = s / d;
      if (a[1] + (b[1] - a[1]) * k < topAt(a[0] + (b[0] - a[0]) * k, a[2] + (b[2] - a[2]) * k)) return false;
    }
    return true;
  };
  return { topAt, room, clear };
}

// True when a moving shot has room and a clear view of its `subject(t)` all
// the way through.
export function shotWorks(sight, shot, subject, steps = 6) {
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const { pos } = shot.at(t);
    if (!sight.room(pos) || !sight.clear(pos, subject(t))) return false;
  }
  return true;
}
