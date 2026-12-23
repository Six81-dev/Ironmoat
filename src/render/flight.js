import { WATER_Y } from './terrain.js';

// Where a shot is, `t` (0..1) of the way along its arc, as [x, y, z].
export function flightPoint(p, t, game, heightAt) {
  const endY = game.waterAt(p.x1, p.y1) ? WATER_Y : heightAt(p.x1, p.y1) + 0.2;
  // Wind takes hold as the shot flies, so what it adds grows with the square.
  const bend = t * t - t;
  return [
    p.x0 + (p.x1 - p.x0) * t + (p.wx || 0) * bend,
    p.z0 * (1 - t) + endY * t + 4 * p.apex * t * (1 - t),
    p.y0 + (p.y1 - p.y0) * t + (p.wy || 0) * bend,
  ];
}
