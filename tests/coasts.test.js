import { describe, it, expect } from 'vitest';
import { generateMap } from '../src/map.js';
import { CONFIG } from '../src/config.js';
import { T } from '../src/grid.js';
import { Game, PHASE } from '../src/game.js';
import { STAGE_COUNT, stageConfig } from '../src/eras.js';
import { coastOffers, waveSides } from '../src/coasts.js';
import { makeHeightField } from '../src/render/terrain.js';
import { edgeMarks } from '../src/edgearrows.js';

const start = (opts) => {
  const g = new Game(opts);
  g.chooseKeep(g.keeps[0].x, g.keeps[0].y);
  return g;
};

describe('coast offers', () => {
  it('starts on the open shore, ends on an island, and gives a pick from stage 2', () => {
    expect(coastOffers(1)).toEqual(['shore']);
    expect(coastOffers(2)).toEqual(['shore', 'inlet']);
    for (const s of [3, 4, 5]) expect(coastOffers(s)).toEqual(['shore', 'inlet', 'peninsula']);
    expect(coastOffers(STAGE_COUNT)).toEqual(['broadIsland', 'narrowIsland']);
  });
});

describe('coast shapes', () => {
  const each = (coast, stages, fn) => {
    for (const e of stages) for (let seed = 1; seed <= 40; seed++) {
      const cfg = stageConfig(CONFIG, e, { coast });
      fn(generateMap(seed * 101 + e, cfg), cfg, `${coast} era ${e} seed ${seed}`);
    }
  };

  it('gives every keep building room on every coast', () => {
    for (const [coast, stages] of [['inlet', [2, 3, 4, 5]], ['peninsula', [3, 4, 5]]])
      each(coast, stages, (m, cfg, name) => {
        expect(m.keeps.length, name).toBeGreaterThanOrEqual(3);
        expect(m.landingSites.length, name).toBeGreaterThan(0);
        const c = cfg.map.shoreClearance;
        for (const k of m.keeps)
          for (let y = Math.max(0, k.ring.y0 - c); y <= Math.min(m.h - 1, k.ring.y1 + c); y++)
            for (let x = Math.max(0, k.ring.x0 - c); x <= Math.min(m.w - 1, k.ring.x1 + c); x++) expect(m.terrain[y * m.w + x], `${name} at ${x},${y}`).toBe(T.LAND);
      });
  });

  it('cuts an inlet ships can sail up, with a keep on each bank', () => {
    each('inlet', [2, 3, 4, 5], (m, cfg, name) => {
      expect(m.channel.y, name).toBeGreaterThanOrEqual(cfg.map.inletDepth);
      expect(m.keeps.some((k) => k.x < m.channel.x), name).toBe(true);
      expect(m.keeps.some((k) => k.x > m.channel.x), name).toBe(true);
    });
  });

  it('puts sea down both sides of a peninsula', () => {
    each('peninsula', [3, 4, 5], (m, cfg, name) => {
      for (let y = 0; y < m.h * 0.7; y++) for (const x of [0, m.w - 1]) expect(m.terrain[y * m.w + x], name).toBe(T.WATER);
    });
  });
});

describe('islands', () => {
  const islands = ['broadIsland', 'narrowIsland'];

  it('has sea along every edge and building room at every keep', () => {
    for (const coast of islands) for (let seed = 1; seed <= 60; seed++) {
      const cfg = stageConfig(CONFIG, 6, { coast });
      const m = generateMap(seed * 101, cfg);
      const at = (x, y) => m.terrain[y * m.w + x];
      const name = `${coast} seed ${seed}`;
      for (let x = 0; x < m.w; x++) for (const y of [0, 1, m.h - 2, m.h - 1]) expect(at(x, y), name).toBe(T.WATER);
      for (let y = 0; y < m.h; y++) for (const x of [0, m.w - 1]) expect(at(x, y), name).toBe(T.WATER);
      expect(m.keeps.length, name).toBeGreaterThanOrEqual(cfg.coast.keepMin);
      const c = cfg.map.shoreClearance;
      for (const k of m.keeps) for (let y = k.ring.y0 - c; y <= k.ring.y1 + c; y++) for (let x = k.ring.x0 - c; x <= k.ring.x1 + c; x++) expect(at(x, y), name).toBe(T.LAND);
    }
  });

  it('is attacked from the bottom from the second wave on, and ships leave that way', () => {
    for (const coast of islands) {
      const g = start({ seed: 5, stage: 6, coast });
      g.spawnWave();
      expect(g.ships.every((s) => s.side === 'top')).toBe(true);
      g.spawnWave();
      expect(g.newSides).toEqual(['bottom']);
      const s = g.ships.find((o) => o.side === 'bottom');
      expect(s.y).toBeGreaterThan(g.h / 2);
      g.withdraw(s);
      for (let t = 0; t < 12 && !s.gone; t += 0.05) g.sailHome(s, 0.05);
      expect(s.y).toBeGreaterThan(g.h);
    }
  });

  it('stands in open sea, with no land beyond the map', () => {
    const m = generateMap(9, stageConfig(CONFIG, 6, { coast: 'broadIsland' }));
    const f = makeHeightField(m, m.w, m.h, 9);
    for (const [x, z] of [[-20, 15], [60, 15], [20, 50], [20, -20], [-90, 90], [120, 140]]) expect(f.heightAt(x, z)).toBeLessThan(-0.5);
  });
});

describe('ships on the flanks', () => {
  it('opens the flanks one wave at a time', () => {
    const sides = ['top', 'left', 'right'];
    expect(waveSides(sides, 1)).toEqual(['top']);
    expect(waveSides(sides, 2, 1)).toEqual(['top', 'right']);
    expect(waveSides(sides, 3, 1)).toEqual(['top', 'left']);
    expect(waveSides(sides, 4)).toEqual(sides);
    expect(waveSides(['top'], 5)).toEqual(['top']);
  });

  it('names each new side once', () => {
    const g = start({ seed: 8, stage: 3, coast: 'peninsula' });
    const news = [];
    for (let i = 0; i < 4; i++) {
      g.ships = [];
      g.spawnWave();
      news.push(g.newSides);
    }
    expect(news[0]).toEqual([]);
    expect(news[1].length).toBe(1);
    expect(news[2].length).toBe(1);
    expect(new Set([...news[1], ...news[2]])).toEqual(new Set(['left', 'right']));
    expect(news[3]).toEqual([]);
  });

  it('sends a ship back out over the edge it came from', () => {
    const g = start({ seed: 8, stage: 3, coast: 'peninsula' });
    for (const side of ['top', 'left', 'right']) {
      const s = g.spawnShip('skiff', side);
      g.withdraw(s);
      for (let t = 0; t < 12 && !s.gone; t += 0.05) g.sailHome(s, 0.05);
      expect(s.gone).toBe(true);
      expect(s.leaveTime).toBeLessThan(12);
      if (side === 'left') expect(s.x).toBeLessThan(0);
      if (side === 'right') expect(s.x).toBeGreaterThan(g.w);
      if (side === 'top') expect(s.y).toBeLessThan(0);
    }
  });

  it('keeps every ship on water through a siege', () => {
    for (const coast of ['inlet', 'peninsula']) {
      const g = start({ seed: 12, stage: 3, coast });
      for (let i = 0; i < 3; i++) g.spawnWave();
      g.enterPhase(PHASE.SIEGE, 25);
      for (let t = 0; t < 20; t += 0.05) {
        g.updateShips(0.05);
        for (const s of g.ships) expect(g.waterAt(s.x, s.y)).toBe(true);
      }
    }
  });
});

describe('coast score bonus', () => {
  it('multiplies what a sunk ship pays', () => {
    const paid = (coast) => {
      const g = start({ seed: 8, stage: 3, coast });
      const s = g.spawnShip('skiff');
      s.maxHits = 2;
      g.sinkShip(s);
      return g.score;
    };
    expect(paid('shore')).toBe(200);
    expect(paid('inlet')).toBe(250);
    expect(paid('peninsula')).toBe(300);
  });

  it('adds up in the Mend tally', () => {
    const g = start({ seed: 8, stage: 3, coast: 'inlet' });
    g.resolveMend();
    const m = g.lastMend;
    expect(m.keepPts).toBe(1250);
    expect(m.keepPts + m.tilePts + m.bonus + m.sparePts).toBe(m.gained);
  });
});

describe('edge arrows', () => {
  const box = { l: 20, t: 100, r: 380, b: 700 };
  const screen = { w: 400, h: 800 };
  it('points at ships off screen and leaves visible ones alone', () => {
    expect(edgeMarks([{ x: 200, y: 300 }], box, screen)).toEqual([]);
    const [m] = edgeMarks([{ x: -300, y: 400 }, { x: -500, y: 410 }], box, screen);
    expect(m.count).toBe(2);
    expect(m.x).toBeCloseTo(20);
    expect(Math.cos(m.angle)).toBeLessThan(-0.9);
  });
  it('turns round points behind the camera', () => {
    const [m] = edgeMarks([{ x: 900, y: 400, behind: true }], box, screen);
    expect(m.x).toBeCloseTo(20);
  });
});
