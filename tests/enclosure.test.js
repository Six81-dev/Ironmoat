import { describe, it, expect } from 'vitest';
import { computeClaim } from '../src/enclosure.js';
import { T, S } from '../src/grid.js';

function blankMap(w, h) {
  return { w, h, terrain: new Uint8Array(w * h).fill(T.LAND) };
}

function ring(structures, w, x0, y0, x1, y1) {
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (x === x0 || x === x1 || y === y0 || y === y1) structures[y * w + x] = S.WALL;
}

describe('computeClaim', () => {
  it('claims the inside of a closed ring and nothing outside', () => {
    const map = blankMap(10, 10);
    const st = new Uint8Array(100);
    ring(st, 10, 2, 2, 6, 6);
    const c = computeClaim(map, st);
    expect(c[4 * 10 + 4]).toBe(1);
    expect(c[3 * 10 + 3]).toBe(1);
    expect(c[2 * 10 + 2]).toBe(0); // wall tile itself
    expect(c[0]).toBe(0);
    expect(c.reduce((a, b) => a + b, 0)).toBe(9);
  });

  it('treats a one-tile gap as a breach', () => {
    const map = blankMap(10, 10);
    const st = new Uint8Array(100);
    ring(st, 10, 2, 2, 6, 6);
    st[2 * 10 + 4] = S.NONE;
    expect(computeClaim(map, st).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('treats a diagonal-only join as a breach', () => {
    const map = blankMap(8, 8);
    const st = new Uint8Array(64);
    // Diamond of walls touching only at corners around (3,3).
    for (const [x, y] of [[3, 2], [2, 3], [4, 3], [3, 4]]) st[y * 8 + x] = S.WALL;
    expect(computeClaim(map, st)[3 * 8 + 3]).toBe(1); // plus shape encloses centre
    const st2 = new Uint8Array(64);
    for (const [x, y] of [[2, 2], [4, 2], [2, 4], [4, 4], [3, 2], [2, 3], [4, 3]]) st2[y * 8 + x] = S.WALL;
    // (3,4) open below centre => breach
    expect(computeClaim(map, st2)[3 * 8 + 3]).toBe(0);
  });

  it('floods from water, not only the edge', () => {
    const map = blankMap(10, 10);
    map.terrain[4 * 10 + 4] = T.WATER;
    const st = new Uint8Array(100);
    ring(st, 10, 2, 2, 6, 6);
    const c = computeClaim(map, st);
    expect(c[4 * 10 + 5]).toBe(0);
  });

  it('honours preview walls', () => {
    const map = blankMap(10, 10);
    const st = new Uint8Array(100);
    ring(st, 10, 2, 2, 6, 6);
    st[2 * 10 + 4] = S.NONE;
    const c = computeClaim(map, st, new Set([2 * 10 + 4]));
    expect(c[4 * 10 + 4]).toBe(1);
  });
});
