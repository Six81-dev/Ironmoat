import { describe, it, expect } from 'vitest';
import { rotateCells, normalize, randomPiece, pieceAnchor, SHAPES } from '../src/pieces.js';
import { makeRng } from '../src/rng.js';

describe('pieces', () => {
  it('four rotations return to the start', () => {
    for (const size of Object.keys(SHAPES))
      for (const shape of SHAPES[size]) {
        let c = normalize(shape);
        const start = JSON.stringify(c);
        for (let i = 0; i < 4; i++) c = rotateCells(c);
        expect(JSON.stringify(c)).toBe(start);
      }
  });

  it('random pieces respect weights (only listed sizes)', () => {
    const rng = makeRng(5);
    for (let i = 0; i < 200; i++) {
      const p = randomPiece(rng, { 1: 1, 3: 1 });
      expect([1, 3]).toContain(p.cells.length);
    }
  });

  it('anchor centres the piece', () => {
    expect(pieceAnchor([[0, 0], [1, 0], [2, 0]], 10.5, 5.5)).toEqual([9, 5]);
  });
});
