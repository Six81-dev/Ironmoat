import { describe, it, expect } from 'vitest';
import { liftedY } from '../src/touch.js';

describe('touch drag lift', () => {
  it('floats the stone above the finger away from the bottom edge', () => {
    expect(liftedY(300, 800, 72)).toBe(228);
    expect(liftedY(0, 800, 72)).toBe(-72);
  });

  it('tapers to the fingertip at the bottom edge so bottom rows stay reachable', () => {
    expect(liftedY(800, 800, 72)).toBe(800);
    expect(liftedY(764, 800, 72)).toBe(728);
  });

  it('never moves backwards as the finger moves down', () => {
    let prev = -Infinity;
    for (let y = 0; y <= 800; y += 2) {
      const v = liftedY(y, 800, 72);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it('does nothing with no lift', () => {
    expect(liftedY(500, 800, 0)).toBe(500);
  });
});
