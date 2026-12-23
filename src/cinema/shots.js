import { WATER_Y } from '../render/terrain.js';
import { shotWorks } from './sight.js';

// Camera work for each film, worked out from where things really stand in the
// game. A shot is { secs, at(t) } where at() gives the camera for t in 0..1:
// { pos, target, fov, focus, blur } with `focus` the distance kept sharp and
// `blur` (0..1) how soft the rest goes. A film is a list of shots. Nothing here changes the game.

export const lerp = (a, b, k) => a + (b - a) * k;
export const mix = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
export const ease = (t) => t * t * (3 - 2 * t);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const unit = (dx, dz) => {
  const l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
};
export const cut = (pos, target, fov, subject = target, blur = 0.7) => ({ pos, target, fov, focus: dist(pos, subject), blur });

// The first candidate that has a clear view, or null.
export function firstClear(sight, candidates) {
  for (const make of candidates) {
    const c = make();
    if (shotWorks(sight, c.shot, c.subject) && (!c.ok || c.ok(c.shot))) return c.shot;
  }
  return null;
}

// ---- the fleet sails in ------------------------------------------------------

const RUN = 5; // tiles each ship sails during the film
const GAP = 1.6; // ships keep at least this far apart on the way

// Where each ship starts its run-in, as an offset [dx, dz] from where it
// really is: straight back along its heading, as far as there is open water
// and no other ship in the way.
export function runIns(game, heightAt) {
  const deep = (x, z) => heightAt(x, z) < WATER_Y - 0.1;
  const runs = new Map();
  const ships = game.ships.filter((s) => s.sinking === 0 && !s.leaving);
  for (const s of ships) {
    let d = 0;
    while (d < RUN) {
      const n = d + 0.5;
      const x = s.x - s.hx * n;
      const z = s.y - s.hy * n;
      if (!deep(x, z) || !deep(x - s.hx * 0.75, z - s.hy * 0.75)) break;
      d = n;
    }
    const collides = (len) => {
      for (const o of ships) {
        if (o === s) continue;
        const r = runs.get(o.id) || [0, 0];
        for (let k = 0.1; k <= 1; k += 0.1) {
          const dx = s.x - s.hx * len * k - (o.x + r[0] * k);
          const dz = s.y - s.hy * len * k - (o.y + r[1] * k);
          if (Math.hypot(dx, dz) < GAP) return true;
        }
      }
      return false;
    };
    while (d > 0 && collides(d)) d -= 0.5;
    runs.set(s.id, [-s.hx * d, -s.hy * d]);
  }
  return runs;
}

// How much of the run-in is left at film time k (0..1): steady sailing that
// slows to a stop.
export const runLeft = (k) => (1 - Math.min(1, Math.max(0, k))) ** 1.5;

function nearestKeep(game, x, z) {
  const held = game.keeps.filter((k) => k.held);
  const list = held.length ? held : game.keeps;
  return list.reduce((a, b) => (Math.hypot(a.x + 1 - x, a.y + 1 - z) <= Math.hypot(b.x + 1 - x, b.y + 1 - z) ? a : b));
}

export function fleetFilm({ game, sight, heightAt, take = 0, short = false }) {
  const ships = game.ships.filter((s) => s.sinking === 0 && !s.leaving);
  if (!ships.length) return null;
  const runs = runIns(game, heightAt);
  const total = short ? 2 : 5;
  const first = short || !game.emplacements.length ? total : 2.9;
  // Ship position at t of the first shot, on its run-in.
  const at = (s, t) => {
    const r = runs.get(s.id);
    const left = runLeft((t * first) / total);
    return [s.x + r[0] * left, WATER_Y, s.y + r[1] * left];
  };
  // The camera must not pass through a hull or a sail.
  const offShips = (shot) => {
    for (let i = 0; i <= 6; i++) {
      const p = shot.at(i / 6).pos;
      if (p[1] < 2.6 && ships.some((s) => { const q = at(s, i / 6); return Math.hypot(q[0] - p[0], q[2] - p[2]) < 1.5; })) return false;
    }
    return true;
  };
  const byDistance = [...ships].sort((a, b) => {
    const far = (s) => { const k = nearestKeep(game, s.x, s.y); return Math.abs(Math.hypot(k.x + 1 - s.x, k.y + 1 - s.y) - 13); };
    return far(a) - far(b);
  });

  // Beside a ship, skimming the waves, with the castle ahead.
  const chase = [];
  for (const s of byDistance) {
    const k = nearestKeep(game, s.x, s.y);
    const [ux, uz] = unit(k.x + 1 - s.x, k.y + 1 - s.y);
    for (const side of [1, -1]) {
      for (const back of [3.6, 4.6]) {
        chase.push(() => ({
          shot: {
            secs: first,
            at: (t) => {
              const p = at(s, t);
              const e = ease(t);
              const b = back - e * 0.3;
              const o = side * (1.3 + e * 0.3);
              const pos = [p[0] - ux * b - uz * o, WATER_Y + 0.45 + e * 1.35, p[2] - uz * b + ux * o];
              const target = mix([p[0] + ux * 4, 0.9, p[2] + uz * 4], [k.x + 1, 0.9, k.y + 1], e * 0.15);
              return cut(pos, target, 46 - e * 4, [p[0], 0.5, p[2]], 0.35);
            },
          },
          subject: (t) => { const p = at(s, t); return [p[0], 0.6, p[2]]; },
          ok: offShips,
        }));
      }
    }
  }
  // Low in the water as a ship bears down on the lens.
  const bows = [];
  for (const s of byDistance) {
    for (const side of [1, -1]) {
      bows.push(() => {
        const [px, , pz] = at(s, 1);
        const pos0 = [px + s.hx * 3.4 - s.hy * side * 1.2, WATER_Y + 0.5, pz + s.hy * 3.4 + s.hx * side * 1.2];
        const pos1 = [pos0[0] - s.hy * side * 0.8, WATER_Y + 0.8, pos0[2] + s.hx * side * 0.8];
        return {
          shot: { secs: first, at: (t) => { const p = at(s, t); return cut(mix(pos0, pos1, ease(t)), [p[0], 0.7, p[2]], 38); } },
          subject: (t) => { const p = at(s, t); return [p[0], 0.6, p[2]]; },
          ok: offShips,
        };
      });
    }
  }
  // Down from high over the sea, the whole fleet between the lens and the keep.
  const cx = ships.reduce((a, s) => a + s.x, 0) / ships.length;
  const cz = ships.reduce((a, s) => a + s.y, 0) / ships.length;
  const goal = nearestKeep(game, cx, cz);
  const crane = () => {
    const [ux, uz] = unit(goal.x + 1 - cx, goal.y + 1 - cz);
    return {
      secs: first,
      at: (t) => {
        const e = ease(t);
        const pos = [cx - ux * lerp(15, 10, e), lerp(9, 4, e), cz - uz * lerp(15, 10, e)];
        return cut(pos, mix([cx, 0, cz], [goal.x + 1, 1, goal.y + 1], 0.3 + e * 0.3), 44, [cx, 0, cz], 0.2);
      },
    };
  };
  const takes = [[...chase, ...bows], [...bows, ...chase], null];
  const pick = takes[take % takes.length];
  const shots = [(pick && firstClear(sight, pick)) || crane()];

  if (!short) {
    const battery = batteryShot({ game, sight, ships, secs: total - first, take });
    if (battery) shots.push(battery);
    else if (game.emplacements.length) shots[0].secs = total;
  }
  return { kind: 'fleet', runs, shots };
}

// Over a weapon's shoulder, out to sea, as the battery swings to the ships.
function batteryShot({ game, sight, ships, secs, take }) {
  const aims = new Map();
  const near = (e) => ships.reduce((a, b) => (Math.hypot(a.x - e.x - 1, a.y - e.y - 1) <= Math.hypot(b.x - e.x - 1, b.y - e.y - 1) ? a : b));
  for (const e of game.emplacements) {
    const s = near(e);
    aims.set(e.id, Math.atan2(s.y - e.y - 1, s.x - e.x - 1));
  }
  const flip = take % 2 ? -1 : 1;
  const front = [...game.emplacements].sort((a, b) => a.y - b.y);
  const candidates = [];
  for (const e of front) {
    const a = aims.get(e.id);
    const ux = Math.cos(a);
    const uz = Math.sin(a);
    const x = e.x + 1;
    const z = e.y + 1;
    for (const h of [1.9, 2.5, 3.3]) {
      for (const side of [flip, -flip]) {
        for (const back of [3.2, 4.2, 2.6]) {
          candidates.push(() => ({
            shot: {
              secs,
              aims,
              at: (t) => {
                const k = ease(t);
                const b = back - k * 0.3;
                const o = side * (1 - k * 0.4);
                const pos = [x - ux * b - uz * o, h + k * 0.15, z - uz * b + ux * o];
                return cut(pos, [x + ux * 6, -0.4, z + uz * 6], 44 - k * 3, [x, 0.7, z], 0.45);
              },
            },
            subject: () => [x, 0.9, z],
            // The view past the weapon has to reach the sea too.
            ok: (shot) => sight.clear(shot.at(1).pos, [x + ux * 9, 0.2, z + uz * 9], 0),
          }));
        }
      }
    }
  }
  return firstClear(sight, candidates);
}

// ---- banners up --------------------------------------------------------------

// Around a keep, rising to show the land it holds.
export function orbitShot({ sight, heightAt, keep, secs, take, wide }) {
  const x = keep.x + 1;
  const z = keep.y + 1;
  const g = heightAt(x, z);
  const dir = take % 2 ? -1 : 1;
  const candidates = [];
  // Bearings run from due south, where the keep is lit and the sea is behind it.
  for (const off of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.2, -2.2, 3]) {
    for (const [r, h] of [[6.2, 2.1], [5.2, 2.6], [7, 3.2]]) {
      candidates.push(() => ({
        shot: {
          secs,
          at: (t) => {
            const k = ease(t);
            const a = off + dir * (0.45 - 0.9 * k);
            const reach = (r + k * 1.6) * wide;
            const pos = [x + Math.sin(a) * reach, g + h + k * 2.6, z + Math.cos(a) * reach];
            return cut(pos, [x, g + 1.7 - k * 0.5, z], 42, [x, g + 1.5, z]);
          },
        },
        subject: () => [x, g + 1.9, z],
      }));
    }
  }
  return firstClear(sight, candidates) || {
    secs,
    at: (t) => {
      const a = dir * (0.4 - 0.8 * ease(t));
      const pos = [x + Math.sin(a) * 9 * wide, g + 7.5, z + Math.cos(a) * 9 * wide];
      return cut(pos, [x, g + 1, z], 42, [x, g + 1.5, z]);
    },
  };
}

// `captured` are the ids of keeps newly held since the last round.
export function bannersFilm({ game, sight, heightAt, captured = [], take = 0, short = false, wide = 1 }) {
  const held = game.keeps.filter((k) => k.held);
  if (!held.length) return null;
  const prize = held.find((k) => captured.includes(k.id));
  const main = held.find((k) => k.home) || held.find((k) => k !== prize) || held[0];
  const total = short ? 2 : 5;
  const orbit = (keep, secs, n) => ({ ...orbitShot({ sight, heightAt, keep, secs, take: n, wide }), keep: keep.id });
  let shots;
  if (prize && prize !== main) shots = short ? [orbit(prize, total, take)] : [orbit(prize, 2.3, take), orbit(main, total - 2.3, take + 1)];
  else shots = [orbit(main, total, take)];
  return { kind: 'banners', shots, raise: prize ? prize.id : null, center: [(prize || main).x + 1, (prize || main).y + 1] };
}
