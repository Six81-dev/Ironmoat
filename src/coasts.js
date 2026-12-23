import { CONFIG } from './config.js';

// Coast types: the shape of a stage's map, and so its difficulty. After each
// stage the player picks the next one (see coastOffers and ui.pickCoast).

export function coastFor(id, cfg = CONFIG) {
  return cfg.coasts[id] || cfg.coasts.shore;
}

// The coasts on offer for a stage, easiest first. One offer means no pick.
export function coastOffers(stage, cfg = CONFIG) {
  const i = Math.min(Math.max(1, stage), cfg.eras.length) - 1;
  return cfg.eras[i].coasts;
}

// The sides ships can sail in from. `in` points from that edge of the map
// toward the middle, and `home` is the heading (index into HEADINGS, eighths
// of a turn clockwise from +x) that takes a ship back out over it.
export const SIDES = {
  top: { in: [0, 1], home: 6 },
  left: { in: [1, 0], home: 4 },
  right: { in: [-1, 0], home: 0 },
};

// Which sides wave `n` (from 1) comes from. The first always comes from the
// open sea, then one flank joins in, then the other, then all together.
export function waveSides(sides, n, firstFlank = 0) {
  const flanks = sides.filter((s) => s !== 'top');
  if (n <= 1 || !flanks.length) return ['top'];
  if (n <= 1 + flanks.length) return ['top', flanks[(n - 2 + firstFlank) % flanks.length]];
  return ['top', ...flanks];
}
