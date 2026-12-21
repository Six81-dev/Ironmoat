import { describe, it, expect } from 'vitest';
import { wallParts, coreGeometry, sideGeometry, postGeometry, turretGeometry } from '../src/render/walls.js';
import { keepGeometry } from '../src/render/keep.js';
import { bakeOcclusion } from '../src/render/blocks.js';
import { ResolutionGovernor } from '../src/render/resolution.js';

const plan = (...rows) => (x, y) => rows[y]?.[x] === '#';

describe('wall joins', () => {
  it('gives a lone stone four faces and four posts', () => {
    const p = wallParts(plan('#'), 0, 0);
    expect(p).toEqual({ sides: [0, 1, 2, 3], posts: [0, 1, 2, 3], turret: false });
  });

  it('leaves a straight run open along its length', () => {
    const w = plan('###');
    expect(wallParts(w, 1, 0)).toEqual({ sides: [1, 3], posts: [], turret: false });
    expect(wallParts(w, 0, 0).sides).toEqual([1, 2, 3]);
  });

  it('stands a turret where two runs meet', () => {
    const w = plan('###', '#..', '#..');
    const p = wallParts(w, 0, 0);
    expect(p.sides).toEqual([2, 3]);
    // Outer corner (between west and north) and the inner corner.
    expect(p.posts).toEqual([0, 2]);
    expect(p.turret).toBe(true);
  });

  it('puts no turrets on zigzags, where corners touch', () => {
    const w = plan('##.', '.##');
    for (const [x, y] of [[1, 0], [1, 1]]) expect(wallParts(w, x, y).turret).toBe(false);
  });

  it('closes both inner corners of a T and none inside solid stone', () => {
    expect(wallParts(plan('###', '.#.'), 1, 0)).toEqual({ sides: [3], posts: [0, 1], turret: false });
    expect(wallParts(plan('###', '###', '###'), 1, 1)).toEqual({ sides: [], posts: [], turret: false });
  });
});

describe('castle geometry', () => {
  it('is finite, shaded and within budget', () => {
    const k = keepGeometry();
    const limits = [[k.stone, 13000], [coreGeometry(), 60], [sideGeometry(), 260], [postGeometry(), 200], [turretGeometry(), 1800]];
    for (const [g, max] of limits) {
      expect(g.attributes.position.count / 3).toBeLessThan(max);
      for (const name of ['position', 'normal', 'color']) expect(g.attributes[name].array.every(Number.isFinite)).toBe(true);
    }
    expect(keepGeometry()).toBe(k);
  });

  it('keeps the keep on its 2x2 plot', () => {
    const { stone } = keepGeometry();
    stone.computeBoundingBox();
    const { min, max } = stone.boundingBox;
    expect(Math.max(-min.x, max.x, -min.z, max.z)).toBeLessThan(1.1);
  });

  it('shades creases and leaves open faces bright', () => {
    const up = [0, 1, 0];
    const box = [[0.05, 0, -1, 1, 1, 1]];
    const [near] = bakeOcclusion([0, 0, 0], up, box, 0.7);
    const [clear] = bakeOcclusion([-5, 0, 0], up, box, 0.7);
    expect(clear).toBeCloseTo(1);
    expect(near).toBeLessThan(0.75);
  });
});

describe('resolution governor', () => {
  const run = (g, fps, secs) => {
    for (let t = 0; t < secs; t += 1 / fps) g.frame(1 / fps);
    return g.ratio;
  };

  it('stays sharp on a fast phone and steps down on a slow one', () => {
    expect(run(new ResolutionGovernor(2), 60, 10)).toBe(2);
    expect(run(new ResolutionGovernor(2), 25, 20)).toBe(1);
  });

  it('does not bounce back to a level that was too slow', () => {
    const g = new ResolutionGovernor(2);
    run(g, 30, 1.2);
    expect(g.ratio).toBeCloseTo(1.8);
    expect(run(g, 60, 30)).toBeCloseTo(1.8);
    expect(run(g, 60, 60)).toBe(2);
  });

  it('ignores hidden-tab gaps', () => {
    const g = new ResolutionGovernor(2);
    expect(g.frame(30)).toBe(false);
    expect(g.ratio).toBe(2);
  });
});
