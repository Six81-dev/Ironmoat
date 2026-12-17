import { describe, it, expect } from 'vitest';
import { Game, PHASE, stoneBudget } from '../src/game.js';
import { CONFIG } from '../src/config.js';
import { S } from '../src/grid.js';

const quietCfg = () => {
  const cfg = structuredClone(CONFIG);
  cfg.ships.skiff.fireMin = 999;
  cfg.ships.skiff.fireMax = 999;
  cfg.ships.skiff.firstShot = [999, 999];
  cfg.fleet.bargeChance = 0;
  cfg.timers.warning = 0;
  return cfg;
};

// A game in Mend on its first keep, with `breaks` wall tiles knocked out of
// the home ring during Siege.
function mendGame(seed, breaks = 0) {
  const g = new Game({ seed, cfg: quietCfg() });
  const k = g.keeps[0];
  g.chooseKeep(k.x, k.y);
  g.endArm();
  const gaps = [];
  for (let n = 0; n < breaks; n++) {
    const i = g.idx(k.ring.x0, k.ring.y0 + 1 + n);
    g.breakWall(i);
    gaps.push(i);
  }
  g.endSiege();
  return { g, k, gaps };
}

// A free land tile with no claimed land within two tiles.
function lonelyTile(g) {
  for (let y = 2; y < g.h - 2; y++)
    for (let x = 2; x < g.w - 2; x++) {
      if (!g.canPlacePiece([[0, 0]], x, y)) continue;
      let near = false;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (g.claimed[g.idx(x + dx, y + dy)] || g.structures[g.idx(x + dx, y + dy)] === S.WALL) near = true;
      if (!near) return [x, y];
    }
  return null;
}

describe('Mend stone budget', () => {
  it('gives one stone per 3 walls lost, rounded up, plus spares', () => {
    const m = CONFIG.mend;
    expect(stoneBudget(0, m)).toBe(m.spare);
    expect(stoneBudget(1, m)).toBe(1 + m.spare);
    expect(stoneBudget(3, m)).toBe(1 + m.spare);
    expect(stoneBudget(7, m)).toBe(3 + m.spare);
  });

  it('counts walls lost in Siege into the next Mend', () => {
    const { g } = mendGame(31, 4);
    expect(g.stonesLeft).toBe(stoneBudget(4, CONFIG.mend));
    expect(g.wallsLost).toBe(0);
  });

  it('stops placing once the stones run out and ends Mend soon after', () => {
    const { g } = mendGame(32, 0);
    let dropped = 0;
    for (let i = 0; i < 20; i++) {
      const spot = lonelyTile(g);
      g.piece = { cells: [[0, 0]], size: 1 };
      if (spot && g.dropPiece(spot[0], spot[1])) dropped++;
      if (!g.piece) break;
    }
    expect(dropped).toBe(CONFIG.mend.spare);
    expect(g.stonesLeft).toBe(0);
    expect(g.piece).toBe(null);
    expect(g.canPlacePiece([[0, 0]], 5, 20)).toBe(false);
    expect(g.phaseTime).toBeLessThanOrEqual(CONFIG.mend.outOfStonesDelay);
    for (let t = 0; t < 1.2; t += 1 / 30) g.update(1 / 30);
    expect(g.phase).not.toBe(PHASE.MEND);
  });
});

describe('Stray stones crumble', () => {
  it('removes stones that touch no claimed land, keeps the ones that close a ring, and scores spares', () => {
    const { g, k, gaps } = mendGame(33, 1);
    const [gx, gy] = [gaps[0] % g.w, Math.floor(gaps[0] / g.w)];
    g.piece = { cells: [[0, 0]], size: 1 };
    expect(g.dropPiece(gx, gy)).toBe(true); // closes the ring
    const lone = lonelyTile(g);
    g.piece = { cells: [[0, 0]], size: 1 };
    expect(g.dropPiece(lone[0], lone[1])).toBe(true); // junk
    const left = g.stonesLeft;
    const before = g.score;
    const events = [];
    g.drainEvents();
    g.resolveMend();
    for (const e of g.drainEvents()) events.push(e);
    expect(g.structures[gaps[0]]).toBe(S.WALL);
    expect(g.structures[g.idx(lone[0], lone[1])]).toBe(S.NONE);
    expect(k.held).toBe(true);
    expect(g.lastMend.crumbled).toBe(1);
    expect(g.lastMend.spare).toBe(left);
    expect(g.lastMend.sparePts).toBe(left * CONFIG.score.spareStone);
    expect(g.score - before).toBeGreaterThanOrEqual(g.lastMend.sparePts);
    expect(events.some((e) => e.type === 'stonesCrumbled')).toBe(true);
  });

  it('leaves walls from earlier rounds alone, even loose ones', () => {
    const { g } = mendGame(34, 0);
    const lone = lonelyTile(g);
    const i = g.idx(lone[0], lone[1]);
    g.setStructure(i, S.WALL); // an old wall, not placed this Mend
    g.resolveMend();
    expect(g.structures[i]).toBe(S.WALL);
  });
});
