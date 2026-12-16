import { describe, it, expect } from 'vitest';
import { Game, PHASE } from '../src/game.js';
import { CONFIG } from '../src/config.js';
import { S } from '../src/grid.js';

// Fixes from the controls and difficulty playtest.

const quietCfg = () => {
  const cfg = structuredClone(CONFIG);
  for (const t of ['skiff', 'galley', 'flagship']) {
    cfg.ships[t].fireMin = 999;
    cfg.ships[t].fireMax = 999;
    cfg.ships[t].firstShot = [999, 999];
  }
  cfg.fleet.bargeChance = 0;
  cfg.timers.warning = 0;
  return cfg;
};

function run(game, seconds, step = 1 / 30) {
  for (let t = 0; t < seconds; t += step) game.update(step);
}

function startOnHome(game) {
  const k = game.keeps[0];
  expect(game.chooseKeep(k.x, k.y)).toBe(true);
  return k;
}

describe('Fleet withdrawal', () => {
  it('an emptied troop barge stops counting as afloat and sails off the map', () => {
    const g = new Game({ seed: 21, cfg: quietCfg() });
    startOnHome(g);
    g.endArm();
    const barge = g.spawnShip('barge');
    barge.target = g.map.landingSites[0];
    const afloat = g.shipsAfloat();
    g.landSappers(barge);
    expect(barge.leaving).toBe(true);
    expect(g.shipsAfloat()).toBe(afloat - 1);
    run(g, 14);
    expect(g.ships.includes(barge)).toBe(false);
  });

  it('after the last wave, the fleet turns for home and the stage ends', () => {
    const cfg = quietCfg();
    cfg.fleet.waves = 1;
    const g = new Game({ seed: 22, cfg });
    startOnHome(g);
    g.endArm();
    expect(g.shipsAfloat()).toBeGreaterThanOrEqual(cfg.fleet.winAfloatBelow);
    const events = [];
    for (let round = 0; round < cfg.fleet.finalRounds && g.phase !== PHASE.OVER; round++) {
      if (g.phase === PHASE.ARM) g.endArm();
      g.endSiege();
      g.resolveMend();
      events.push(...g.drainEvents());
    }
    expect(events.some((e) => e.type === 'fleetWithdraws')).toBe(true);
    expect(g.phase).toBe(PHASE.OVER);
    expect(g.result).toBe('won');
  });

  it('ships that can still reach a held keep stay to fight; the rest leave', () => {
    const cfg = quietCfg();
    cfg.fleet.waves = 1;
    cfg.ships.skiff.range = 6; // short guns, so the far corner is out of reach
    const g = new Game({ seed: 23, cfg });
    const k = startOnHome(g);
    g.endArm();
    const [near, far] = g.ships;
    near.x = k.x + 1;
    near.y = k.y - 4;
    far.x = k.x > g.w / 2 ? 1.5 : g.w - 1.5;
    far.y = 0.8;
    expect(g.threatens(near)).toBe(true);
    expect(g.threatens(far)).toBe(false);
    g.withdrawFleet();
    expect(near.leaving).toBeFalsy();
    expect(far.leaving).toBe(true);
  });
});

describe('Live territory', () => {
  it('a breach updates the claim at once, not at the end of Mend', () => {
    const g = new Game({ seed: 24, cfg: quietCfg() });
    const k = startOnHome(g);
    g.endArm();
    const inside = g.idx(k.x - 1, k.y);
    expect(g.claimed[inside]).toBe(1);
    const wall = g.idx(k.ring.x0, k.ring.y0 + 2);
    g.enemyImpact({ x1: k.ring.x0 + 0.5, y1: k.ring.y0 + 2.5 });
    expect(g.structures[wall]).toBe(S.NONE);
    expect(g.claimed[inside]).toBe(0);
    // Keeps are still only judged when Mend ends.
    expect(k.held).toBe(true);
  });
});

describe('Blocked drops', () => {
  it('says why a stone cannot go somewhere', () => {
    const g = new Game({ seed: 25, cfg: quietCfg() });
    const k = startOnHome(g);
    g.endArm();
    g.endSiege();
    g.piece = { cells: [[0, 0]], size: 1 };
    g.drainEvents();
    expect(g.tryDrop(k.ring.x0, k.ring.y0)).toBe(false);
    let e = g.drainEvents().find((x) => x.type === 'dropBlocked');
    expect(e.why).toMatch(/already built/);
    const i = g.idx(k.x - 1, k.y);
    g.setScorch(i, 2);
    g.tryDrop(k.x - 1, k.y);
    e = g.drainEvents().find((x) => x.type === 'dropBlocked');
    expect(e.why).toMatch(/Scorched/);
    // A good drop raises no complaint.
    expect(g.tryDrop(k.x - 1, k.y + 1)).toBe(true);
    expect(g.drainEvents().some((x) => x.type === 'dropBlocked')).toBe(false);
  });
});

describe('Touch aim assist', () => {
  it('widens a shot’s reach on ships for touch play only', () => {
    const hitAt = (touch, offset) => {
      const g = new Game({ seed: 26, cfg: quietCfg(), touch });
      startOnHome(g);
      g.endArm();
      const s = g.ships[0];
      const before = s.hits;
      const reach = g.weapon.splash + 0.45;
      g.playerImpact({ x1: s.x + reach + offset, y1: s.y, emplId: -1 });
      return s.hits > before;
    };
    const assist = CONFIG.touch.hitAssist;
    expect(assist).toBeGreaterThan(0);
    expect(hitAt(false, assist / 2)).toBe(false);
    expect(hitAt(true, assist / 2)).toBe(true);
    expect(hitAt(true, assist * 1.5)).toBe(false);
  });
});
