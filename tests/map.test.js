import { describe, it, expect } from 'vitest';
import { generateMap } from '../src/map.js';
import { CONFIG } from '../src/config.js';
import { T } from '../src/grid.js';
import { STAGE_COUNT, stageConfig } from '../src/eras.js';

describe('generateMap', () => {
  for (const seed of [1, 2, 3, 42, 1234, 99999, 31337, 2026]) {
    it(`seed ${seed} meets the placement rules`, () => {
      const m = generateMap(seed);
      expect(m.keeps.length).toBeGreaterThanOrEqual(CONFIG.map.keepMin);
      expect(m.keeps.length).toBeLessThanOrEqual(CONFIG.map.keepCount);
      for (let x = 0; x < m.w; x++) expect(m.terrain[x]).toBe(T.WATER);
      for (const k of m.keeps) {
        const { x0, y0, x1, y1 } = k.ring;
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) expect(m.terrain[y * m.w + x]).toBe(T.LAND);
      }
      expect(m.landingSites.length).toBeGreaterThan(0);
      expect(m.bonusPlots.length).toBeGreaterThan(0);
    });
  }

  it('is deterministic for a seed', () => {
    const a = generateMap(77);
    const b = generateMap(77);
    expect(Array.from(a.terrain)).toEqual(Array.from(b.terrain));
    expect(a.keeps).toEqual(b.keeps);
  });

  // Every keep, the front (seaward) one included, needs land outside its
  // starter wall to build on: no sand, sea or rock within shoreClearance tiles.
  it('leaves building room outside every starter wall, in every era', () => {
    for (let e = 1; e <= STAGE_COUNT; e++) {
      const cfg = stageConfig(CONFIG, e);
      const clear = cfg.map.shoreClearance;
      expect(clear).toBeGreaterThanOrEqual(3);
      for (let seed = 1; seed <= 60; seed++) {
        const m = generateMap(seed * 101 + e, cfg);
        for (const k of m.keeps) {
          const { x0, y0, x1, y1 } = k.ring;
          for (let y = Math.max(0, y0 - clear); y <= Math.min(m.h - 1, y1 + clear); y++)
            for (let x = Math.max(0, x0 - clear); x <= Math.min(m.w - 1, x1 + clear); x++)
              expect(m.terrain[y * m.w + x], `era ${e} seed ${seed} at ${x},${y}`).toBe(T.LAND);
        }
      }
    }
  });
});
