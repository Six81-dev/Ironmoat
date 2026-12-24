import { describe, it, expect } from 'vitest';
import { shapeChanged, twoFinger, angleDelta, gestureLive, nearRect } from '../src/touch.js';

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
    const g = twoFinger({ x: 0, y: 0 }, { x: 6, y: 8 });
    expect(g.mid).toEqual([3, 4]);
    expect(g.dist).toBe(10);
    expect(g.angle).toBeCloseTo(Math.atan2(8, 6));
  });

  it('wraps angle changes across the half turn', () => {
    expect(angleDelta(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2);
    expect(angleDelta(-Math.PI + 0.1, Math.PI - 0.1)).toBeCloseTo(-0.2);
    expect(angleDelta(0.3, 0.5)).toBeCloseTo(0.2);
  });

  const cfg = { pinchStart: 0.12, twistStartDeg: 14, tiltStartPx: 22 };
  const at = (dist, deg, mid = [200, 400]) => ({ dist, angle: (deg * Math.PI) / 180, mid });

  it('keeps a pan a pan: small spread and angle changes start nothing', () => {
    expect(gestureLive(at(200, 0), at(215, 8), cfg)).toEqual({ zoom: false, twist: false, tilt: false });
  });

  it('starts zoom on a real pinch and twist on a real turn, separately', () => {
    expect(gestureLive(at(200, 0), at(240, 5), cfg)).toEqual({ zoom: true, twist: false, tilt: false });
    expect(gestureLive(at(200, 0), at(205, -20), cfg)).toEqual({ zoom: false, twist: true, tilt: false });
  });

  it('tilts when both fingers slide up or down together, and then only tilts', () => {
    const live = gestureLive(at(200, 0, [200, 400]), at(205, 3, [204, 360]), cfg);
    expect(live).toEqual({ zoom: false, twist: false, tilt: true });
    expect(gestureLive(at(200, 0), at(300, 40), cfg, live)).toEqual({ zoom: false, twist: false, tilt: true });
  });

  it('does not tilt on a sideways slide or once zoom has started', () => {
    expect(gestureLive(at(200, 0, [200, 400]), at(200, 0, [260, 370]), cfg).tilt).toBe(false);
    const zoomed = gestureLive(at(200, 0), at(260, 0), cfg);
    expect(gestureLive(at(200, 0, [200, 400]), at(260, 0, [200, 340]), cfg, zoomed).tilt).toBe(false);
  });

  it('keeps twist and tilt off when not allowed (top-down Mend)', () => {
    const off = { twist: false, tilt: false };
    expect(gestureLive(at(200, 0), at(205, 40), cfg, {}, off).twist).toBe(false);
    expect(gestureLive(at(200, 0, [200, 400]), at(200, 0, [200, 330]), cfg, {}, off).tilt).toBe(false);
  });

  it('stays on for the rest of the gesture once started', () => {
    const live = gestureLive(at(200, 0), at(260, 0), cfg);
    expect(gestureLive(at(200, 0), at(200, 0), cfg, live).zoom).toBe(true);
  });
});

describe('dead zone around the D-pad', () => {
  const rect = { left: 12, right: 172, top: 600, bottom: 760, width: 160, height: 160 };

  it('covers the pad, its empty corners and the margin, and nothing past it', () => {
    expect(nearRect(rect, 92, 680, 28)).toBe(true);
    expect(nearRect(rect, 15, 603, 28)).toBe(true);
    expect(nearRect(rect, 198, 680, 28)).toBe(true);
    expect(nearRect(rect, 92, 574, 28)).toBe(true);
    expect(nearRect(rect, 202, 680, 28)).toBe(false);
    expect(nearRect(rect, 92, 570, 28)).toBe(false);
  });

  it('is off while the pad is hidden', () => {
    expect(nearRect({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }, 5, 5, 28)).toBe(false);
    expect(nearRect(null, 5, 5, 28)).toBe(false);
  });
});
