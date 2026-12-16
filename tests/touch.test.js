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

import { shapeChanged, twoFinger } from '../src/touch.js';

describe('camera re-framing on resize', () => {
  it('re-frames on the first fit and when the phone turns', () => {
    expect(shapeChanged(0, 0.5)).toBe(true);
    expect(shapeChanged(0.49, 2.04)).toBe(true);
    expect(shapeChanged(2.04, 0.49)).toBe(true);
  });

  it('keeps the player view when a toolbar slides in or out', () => {
    // 412 x 839 portrait losing or gaining a 56 px address bar
    expect(shapeChanged(412 / 839, 412 / 783)).toBe(false);
    expect(shapeChanged(412 / 783, 412 / 839)).toBe(false);
    // landscape with the bar hidden and shown
    expect(shapeChanged(839 / 412, 839 / 356)).toBe(false);
  });

  it('re-frames on a big change of shape, like a split screen', () => {
    expect(shapeChanged(0.5, 0.75)).toBe(true);
  });
});

describe('two-finger gesture', () => {
  it('gives the midpoint and spread', () => {
    expect(twoFinger({ x: 0, y: 0 }, { x: 6, y: 8 })).toEqual({ mid: [3, 4], dist: 10 });
  });
});
