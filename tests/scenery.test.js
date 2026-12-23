import { describe, it, expect } from 'vitest';
import { generateMap } from '../src/map.js';
import { T } from '../src/grid.js';
import { makeHeightField, gridLines, lineIndex, MARGIN } from '../src/render/terrain.js';
import { WEAR_PAD, keepPaths, craterSpots, paintWear, eraGround } from '../src/render/ground.js';
import { crownGeometry, pineGeometry, outcropGeometry } from '../src/render/scenery.js';
import { packTextureSet } from '../src/render/texgen.js';

describe('ground', () => {
  it('stays flat on buildable land, with no steps at tile edges, on many maps', () => {
    for (const seed of [1, 7, 42, 1000, 2024]) {
      const map = generateMap(seed);
      const f = makeHeightField(map, map.w, map.h, seed);
      for (let y = 0; y < map.h; y++) {
        for (let x = 0; x < map.w; x++) {
          const t = map.terrain[y * map.w + x];
          const h = f.heightAt(x + 0.5, y + 0.5);
          if (t === T.LAND) expect(Math.abs(h)).toBeLessThan(0.1);
          if (t === T.WATER) expect(h).toBeLessThan(-0.3);
          const step = Math.abs(f.heightAt(x + 0.999, y + 0.5) - f.heightAt(x + 1.001, y + 0.5));
          expect(step).toBeLessThan(0.02);
        }
      }
    }
  });

  it('finds any point on the mesh grid', () => {
    const g = gridLines(40);
    expect(g[0]).toBe(-MARGIN);
    expect(g.at(-1)).toBe(40 + MARGIN);
    for (let i = 0; i < g.length; i++) expect(lineIndex(g[i], 40)).toBeCloseTo(i, 6);
    expect(lineIndex(999, 40)).toBe(g.length - 1);
    expect(lineIndex(-999, 40)).toBe(0);
  });

  it('joins every keep with a path and wears the ground at each gate', () => {
    const map = generateMap(42);
    expect(keepPaths(map.keeps).length).toBe(map.keeps.length - 1);
    const wear = paintWear({ w: map.w, h: map.h, map, keeps: map.keeps }, 1, 42);
    for (const k of map.keeps) expect(wear.at(k.x + 1, k.y + 2.4)).toBeGreaterThan(0.6);
    expect(wear.at(-3, 5)).toBe(0);
  });

  it('puts craters on open land in the gunpowder and modern eras only', () => {
    const map = generateMap(42);
    expect(craterSpots(map, map.keeps, 1, 42)).toHaveLength(0);
    expect(craterSpots(map, map.keeps, 2, 42)).toHaveLength(0);
    for (const era of [3, 4, 5, 6]) {
      const spots = craterSpots(map, map.keeps, era, 42);
      expect(spots.length).toBeGreaterThan(4);
      for (const c of spots) expect(map.terrain[Math.floor(c.z) * map.w + Math.floor(c.x)]).toBe(T.LAND);
      expect(eraGround(era).mud).toBeGreaterThan(eraGround(1).mud);
    }
  });

  it('lets craters at the edge of the board run out in full', () => {
    let spill = 0;
    for (const seed of [1, 7, 42, 1000, 2024]) {
      const map = generateMap(seed);
      const { w, h } = map;
      for (const era of [1, 3, 4, 5, 6]) {
        const wear = paintWear({ w, h, map, keeps: map.keeps }, era, seed);
        // A crater overlapping the far edge is still bare earth beyond it...
        for (const c of craterSpots(map, map.keeps, era, seed)) {
          if (h + 0.1 - c.z > c.r * 0.6) continue;
          spill++;
          expect(wear.at(c.x, h + 0.1)).toBeGreaterThan(0.6);
        }
        // ...and is gone by the edge of the painted area.
        const e = WEAR_PAD - 0.05;
        for (let x = -e; x < w + e; x += 0.25) expect(wear.at(x, -e) + wear.at(x, h + e)).toBe(0);
        for (let z = -e; z < h + e; z += 0.25) expect(wear.at(-e, z) + wear.at(w + e, z)).toBe(0);
      }
    }
    expect(spill).toBeGreaterThan(0);
  });

  it('paints grass that tiles without a seam', () => {
    const n = 64;
    const { albedo } = packTextureSet('grass', n, 1);
    // The jump across the wrap is no bigger than between neighbors inside.
    const jump = (a, b) => {
      let s = 0;
      for (let y = 0; y < n; y++) s += Math.abs(albedo[(y * n + a) * 4] - albedo[(y * n + b) * 4]);
      return s / n;
    };
    let inside = 0;
    for (let x = 1; x < n; x++) inside += jump(x, x - 1) / (n - 1);
    expect(jump(0, n - 1)).toBeLessThan(inside * 1.6);
  });
});

describe('scenery models', () => {
  it('are finite, light and shaded', () => {
    for (const g of [crownGeometry([[0, 1, 0, 0.4], [0.3, 1, 0, 0.3]], 1), pineGeometry(1), outcropGeometry(2)]) {
      const p = g.attributes.position;
      expect(p.count / 3).toBeLessThan(1400);
      expect(g.attributes.color.count).toBe(p.count);
      expect([...p.array].every(Number.isFinite)).toBe(true);
    }
  });
});
