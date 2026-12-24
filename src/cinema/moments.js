import { WATER_Y } from '../render/terrain.js';
import { S } from '../grid.js';
import { SIDES } from '../coasts.js';
import { standIn } from './recorder.js';
import { cut, ease, lerp, mix, unit, firstClear, orbitShot, runIns, runLeft } from './shots.js';

// Films for the moments that come once or twice an era: the first sight of a
// new coast, the walls going up, sappers ashore, the flagship, and how the
// stage ends. Shots are built like those in shots.js; one with a `scene(t)`
// also says what the view should draw at t in place of the game.

const TURN_HOME = 1.4; // how fast ships leave a lost battle, tiles a second

// A smooth path through `points` (Catmull-Rom), for t in 0..1.
export function path(points) {
  const n = points.length - 1;
  const at = (i) => points[Math.min(n, Math.max(0, i))];
  return (t) => {
    const f = Math.min(n - 1e-6, Math.max(0, t * n));
    const i = Math.floor(f);
    const k = f - i;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return b.map((_, j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * k + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * k * k + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * k ** 3));
  };
}

const centre = (keeps) => [keeps.reduce((a, k) => a + k.x + 1, 0) / keeps.length, keeps.reduce((a, k) => a + k.y + 1, 0) / keeps.length];

// The first of `shots` with room for the camera all the way, else the last.
function roomy(sight, shots) {
  const fits = (shot) => {
    for (let i = 0; i <= 24; i++) if (!sight.room(shot.at(i / 24).pos, 0.6)) return false;
    return true;
  };
  return shots.find(fits) || shots[shots.length - 1];
}

// How near a ship at [x, z] comes to the line from the lens to `subject`.
function offLine(shot, t, subject, [x, z]) {
  const { pos } = shot.at(t);
  const dx = subject[0] - pos[0];
  const dz = subject[2] - pos[2];
  const k = Math.min(1, Math.max(0, ((x - pos[0]) * dx + (z - pos[2]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(pos[0] + dx * k - x, pos[2] + dz * k - z);
}

// `make` as a shot with nothing in front of the lens: candidates with a ship
// in the way are passed over, and any still in the way of the one chosen are
// left out of the picture. `at(s, t)` is where a ship is.
function clearOfShips(game, ships, at, subject, reach, choose) {
  const blocks = (shot, s) => [0, 0.25, 0.5, 0.75, 1].some((t) => { const q = at(s, t); return offLine(shot, t, subject(t), [q[0], q[2]]) < reach; });
  const shot = choose((c) => !ships.some((s) => blocks(c, s)));
  const hidden = ships.filter((s) => blocks(shot, s));
  if (!hidden.length) return shot;
  const scene = standIn(game, { ships: game.ships.filter((s) => !hidden.includes(s)), projectiles: [] });
  return { ...shot, scene: () => scene };
}

// ---- a new era ---------------------------------------------------------------

// In from the open sea, over the beach, and round to look back at the keeps
// with the water behind them.
export function arrivalFilm({ game, sight, heightAt, short = false }) {
  const [cx, cz] = centre(game.keeps);
  const secs = short ? 2 : 7;
  const shots = [];
  for (const lift of [0, 2, 4, 7])
    for (const side of cx < game.w / 2 ? [1, -1] : [-1, 1]) {
      const clampX = (x) => Math.min(game.w - 1.5, Math.max(1.5, x));
      const wide = clampX(cx + side * 13);
      let shore = 0;
      while (shore < game.h - 6 && heightAt(clampX(cx + side * 7), shore) < WATER_Y) shore++;
      const fly = path([
        [cx + side * 2, WATER_Y + 1, -24],
        [cx + side * 5, WATER_Y + 1.2, -9],
        [clampX(cx + side * 7), 1.8 + lift, shore - 1],
        [wide, 6.5 + lift, (shore + cz) / 2 + 2],
        [clampX(cx + side * 9), 9.5 + lift, Math.min(game.h - 1, cz + 11)],
      ]);
      shots.push({
        secs,
        caption: { part: 'arrival' },
        at: (t) => {
          const k = short ? 0.55 + 0.45 * ease(t) : t * 0.75 + ease(t) * 0.25;
          return cut(fly(k), [cx, lerp(2.2, 0.6, k), lerp(cz - 3, cz, k)], 50 - 6 * k, [cx, 1, cz], 0.12);
        },
      });
    }
  return { kind: 'moment', shots: [roomy(sight, shots)] };
}

// The chosen keep's walls climb out of the ground.
export function wallsFilm({ game, sight, heightAt, take = 0, short = false, wide = 1 }) {
  const keep = game.keeps.find((k) => k.home);
  if (!keep) return null;
  const secs = short ? 2 : 4.2;
  const shot = orbitShot({ sight, heightAt, keep, secs, take, wide: wide * 1.25 });
  return { kind: 'moment', shots: [{ ...shot, caption: { part: 'walls' } }], walls: { center: [keep.x + 1, keep.y + 1], secs: secs * 0.8 } };
}

// ---- The Last Keep: between chapters ----------------------------------------

// How far the sea has come at t of its film: still at first, then in.
export const floodAt = (t) => ease(Math.min(1, Math.max(0, (t - 0.22) / 0.66)));

// High over the front of the coast, swinging from one side to the other, as
// the sea takes the land. What drowns is shown standing until it goes under.
export function floodFilm({ game, sight, short = false, wide = 1 }) {
  const secs = short ? 3 : 8;
  const cx = game.w / 2;
  const cz = game.h / 2;
  const { walls, weapons } = game.run.carry.drowned;
  const structures = game.structures.slice();
  for (const i of walls) if (!structures[i]) structures[i] = S.WALL;
  const lost = weapons.map((e, i) => ({ id: -1 - i, x: e.x, y: e.y, kind: game.era.id, hp: 1, maxHp: 1, ready: true, facing: -Math.PI / 2 }));
  const before = standIn(game, { structures, emplacements: [...game.emplacements, ...lost], projectiles: [] });
  const shots = [];
  for (const lift of [0, 4, 9])
    shots.push({
      secs,
      caption: { part: 'flood' },
      scene: () => before,
      at: (t) => {
        const k = t * 0.5 + ease(t) * 0.5;
        const a = lerp(-0.62, 0.62, k);
        const r = lerp(31, 35, k) * (1 + (wide - 1) * 0.6);
        const pos = [cx + Math.sin(a) * r, 13 + lift + 9 * k, cz + Math.cos(a) * r];
        return cut(pos, [cx + Math.sin(a) * 2, 0, cz - 2], 48, [cx, 0, cz], 0.05);
      },
    });
  return { kind: 'moment', shots: [roomy(sight, shots)], flood: floodAt };
}

// Round the home keep as a new age begins, or as the crown comes to it.
export function ageFilm({ game, sight, heightAt, take = 0, short = false, wide = 1, part = 'age' }) {
  const keep = game.keeps.find((k) => k.home);
  const secs = short ? 2 : 4.5;
  return { kind: 'moment', shots: [{ ...orbitShot({ sight, heightAt, keep, secs, take, wide: wide * 1.35 }), caption: { part } }] };
}

// Time breaks: up from behind the castle and out to sea, as the sky and the
// water crack open from the horizon.
export function breakFilm({ game, sight, short = false, wide = 1 }) {
  const keep = game.keeps.find((k) => k.home);
  const secs = short ? 3 : 7;
  const x = keep.x + 1;
  const z = keep.y + 1;
  const shots = [];
  for (const lift of [0, 1.5, 3.5])
    for (const side of x < game.w / 2 ? [1, -1] : [-1, 1])
      shots.push({
        secs,
        caption: { part: 'break' },
        at: (t) => {
          const k = ease(t);
          const pos = [x + side * lerp(5, 2, k) * wide, 4 + lift + 5 * k, z + lerp(8, 12, k) * wide];
          return cut(pos, [x + side * lerp(-1, 0, k), lerp(4.5, 5.5, Math.sin(Math.PI * k)), z - 14], 56, [x, 2, z], 0.05);
        },
      });
  const cracks = short ? [0.6] : [1.3, 2.5, 3.4];
  return {
    kind: 'moment',
    shots: [roomy(sight, shots)],
    rift: (t) => ease(Math.min(1, Math.max(0, (t - 0.18) / 0.45))),
    strikes: cracks.map((at, i) => ({ at, x: game.w / 2 + [0, -9, 8][i], y: [3, 1, 2][i] })),
  };
}

// ---- during an era -----------------------------------------------------------

// Low on the beach beside the sappers, the walls they have come for behind
// them. null if none are ashore.
export function sappersShot({ game, sight, heightAt, secs = 2.4, take = 0, wide = 1 }) {
  if (!game.sappers.length) return null;
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const crowd = (s) => game.sappers.filter((o) => near(o, s) < 3.5);
  const group = game.sappers.map(crowd).reduce((a, b) => (b.length > a.length ? b : a));
  const lead = group[0];
  const x = lead.x + 0.5;
  const z = lead.y + 0.5;
  const y = Math.max(WATER_Y, heightAt(x, z));
  const goals = game.keeps.filter((k) => !k.ruined);
  if (!goals.length) return null;
  const home = goals.find((k) => k.home) || goals[0];
  const [ux, uz] = unit(home.x + 1 - x, home.y + 1 - z);
  const flip = take % 2 ? -1 : 1;
  const make = (turn, back, h) => ({
    secs,
    caption: { part: 'sappers' },
    at: (t) => {
      const k = ease(t);
      const a = turn + flip * (0.2 - 0.4 * k);
      const dx = ux * Math.cos(a) - uz * Math.sin(a);
      const dz = uz * Math.cos(a) + ux * Math.sin(a);
      const r = (back - 0.5 * k) * wide;
      return cut([x - dx * r, y + h + 0.2 * k, z - dz * r], [x + ux * 1.2, y + 0.55, z + uz * 1.2], 40, [x, y + 0.4, z], 0.35);
    },
  });
  const subject = () => [x, y + 0.4, z];
  return clearOfShips(game, game.ships, (s) => [s.x, 0, s.y], subject, 1.8, (ok) => {
    const candidates = [];
    for (const h of [0.75, 1.2, 1.9, 2.8])
      for (const turn of [0.35, -0.35, 0.8, -0.8, 1.4, -1.4])
        for (const back of [3, 2.3]) candidates.push(() => ({ shot: make(turn, back, h), subject }));
    return firstClear(sight, candidates.map((c) => () => ({ ...c(), ok }))) || firstClear(sight, candidates) || make(0.4, 3.5, 4.5);
  });
}

// From the waterline under her bow, up the hull to the flags. `at(s, t)` is
// where a ship is at t of the shot, as she sails in.
export function flagshipShot({ game, sight, ship, at, secs = 3.8, take = 0, wide = 1 }) {
  const flip = take % 2 ? -1 : 1;
  const others = game.ships.filter((s) => s !== ship && s.sinking === 0);
  const make = (side, ahead, out) => ({
    secs,
    caption: { part: 'flagship', boss: ship.boss.spec },
    at: (t) => {
      const p = at(ship, t);
      const k = ease(t);
      const f = (ahead - 0.3 * k) * wide;
      const o = side * (out + 0.3 * k) * wide;
      const pos = [p[0] + ship.hx * f - ship.hy * o, WATER_Y + 0.5 + 2.6 * k, p[2] + ship.hy * f + ship.hx * o];
      return cut(pos, [p[0], 0.95 - 0.25 * k, p[2]], 46, [p[0], 0.9, p[2]], 0.3);
    },
  });
  const subject = (t) => at(ship, t).map((v, i) => (i === 1 ? 0.8 : v));
  return clearOfShips(game, others, at, subject, 1.6, (ok) => {
    const candidates = [];
    for (const [ahead, out] of [[4.7, 2.8], [3.8, 4], [1.8, 5.2], [5.6, 1.4]])
      for (const side of [flip, -flip]) candidates.push(() => ({ shot: make(side, ahead, out), subject }));
    return firstClear(sight, candidates.map((c) => () => ({ ...c(), ok }))) || firstClear(sight, candidates) || make(flip, 4.8, 4.2);
  });
}

// Adds the flagship's arrival to the film before Arm, or plays it alone.
export function withFlagship(film, { game, sight, heightAt, take, short, wide }) {
  const ships = game.ships.filter((s) => s.type === 'flagship' && s.sinking === 0);
  if (!ships.length) return film;
  // Several bosses share the time, each with a shot of its own.
  const each = short ? 2 / ships.length ** 0.5 : [3.8, 3, 2.6][ships.length - 1] ?? 2.4;
  const secs = each * ships.length;
  const shots = short ? [] : film.shots;
  const from = shots.reduce((a, s) => a + s.secs, 0);
  const runs = runIns(game, heightAt);
  const run = { from, secs };
  const at = (s, t) => {
    const left = runLeft(t);
    const r = runs.get(s.id) || [0, 0];
    return [s.x + r[0] * left, WATER_Y, s.y + r[1] * left];
  };
  const entrances = ships.map((ship, i) => flagshipShot({ game, sight, ship, at: (s, t) => at(s, (i + t) / ships.length), secs: each, take: take + i, wide }));
  return { ...film, shots: [...shots, ...entrances], tallySecs: short ? secs : from, runs, run, cues: [{ at: from, type: 'flagship' }] };
}

// ---- the end of an era -------------------------------------------------------

// Where each surviving ship is `secs` after it turns for home: out to sea by
// open water, or held where it is if there is none.
export function wayHome(game, heightAt) {
  const deep = (x, z) => heightAt(x, z) < WATER_Y - 0.1;
  const routes = new Map();
  for (const s of game.ships) {
    if (s.sinking > 0) continue;
    const steps = [[s.x, s.y, s.hx, s.hy]];
    let [x, z] = [s.x, s.y];
    // Straight out over the side it came from if it can, else at a slant.
    const [ix, iz] = SIDES[s.side ?? 'top'].in;
    const ways = [[0, 1], [0.7, 0.7], [-0.7, 0.7], [1, 0], [-1, 0]].map(([a, b]) => [-ix * b - iz * a, -iz * b + ix * a]);
    for (let i = 0; i < 40; i++) {
      const way = ways.find(([dx, dz]) => deep(x + dx * 1.2, z + dz * 1.2) && deep(x + dx * 0.5, z + dz * 0.5));
      if (!way) break;
      x += way[0] * 0.3;
      z += way[1] * 0.3;
      steps.push([x, z, way[0], way[1]]);
    }
    routes.set(s.id, steps);
  }
  return (secs) =>
    game.ships
      .filter((s) => s.sinking === 0)
      .map((s) => {
        const steps = routes.get(s.id);
        const f = Math.min(steps.length - 1, (secs * TURN_HOME) / 0.3);
        const i = Math.min(steps.length - 2, Math.floor(f));
        if (i < 0) return s;
        const [a, b] = [steps[i], steps[i + 1]];
        return { ...s, x: lerp(a[0], b[0], f - i), y: lerp(a[1], b[1], f - i), hx: b[2], hy: b[3], leaving: true };
      });
}

// Up and round the keep that held, out over the sea wall, as what is left of
// the fleet sails away.
export function victoryShot({ game, sight, heightAt, take = 0, short = false, wide = 1 }) {
  const held = game.keeps.filter((k) => k.held);
  const keep = held.find((k) => k.home) || held[0] || game.keeps.find((k) => !k.ruined) || game.keeps[0];
  const x = keep.x + 1;
  const z = keep.y + 1;
  const y = heightAt(x, z);
  const secs = short ? 2 : 6;
  const home = wayHome(game, heightAt);
  const dir = take % 2 ? -1 : 1;
  const shots = [];
  for (const lift of [0, 1.2, 2.5, 4.5])
    for (const d of [dir, -dir])
      shots.push({
        secs,
        caption: { part: 'won' },
        keep: keep.id,
        scene: (t) => standIn(game, { ships: home(t * secs), projectiles: [] }),
        at: (t) => {
          const k = ease(t);
          // From one side of the keep round behind it, so the sea opens up.
          const a = d * lerp(2, 0.25, k);
          const r = lerp(6, 11, k) * wide;
          const pos = [x + Math.sin(a) * r, y + 2.6 + lift + 4.2 * k, z + Math.cos(a) * r];
          return cut(pos, mix([x, y + 1.7, z], [x, 0.5, z - 6], k * 0.8), 44, [x, y + 1.4, z], 0.12);
        },
      });
  return roomy(sight, shots);
}

// Slowly back and up from the broken walls, the fleet still offshore.
export function fallenFilm({ game, sight, heightAt, take = 0, short = false, wide = 1 }) {
  const keep = game.keeps.find((k) => k.home) || game.keeps[0];
  const x = keep.x + 1;
  const z = keep.y + 1;
  const y = heightAt(x, z);
  const secs = short ? 2 : 6;
  const dir = take % 2 ? -1 : 1;
  const shots = [];
  for (const lift of [0, 1, 2.2, 4])
    for (const off of [0.5, -0.5, 1.1, -1.1])
      shots.push({
        secs,
        caption: { part: 'fallen' },
        keep: keep.id,
        at: (t) => {
          const k = ease(t);
          const a = off * dir * (1 - 0.5 * k);
          const r = lerp(5.4, 14, k) * wide;
          return cut([x + Math.sin(a) * r, y + 2 + lift + 6 * k, z + Math.cos(a) * r], [x, y + lerp(1.3, 0.4, k), z - 3 * k], 42, [x, y + 1, z], 0.2);
        },
      });
  // Smoke climbs from the gaps in the ring, and from the keep.
  const smoke = [[x + 0.4, y + 2.2, z]];
  const { x0, y0, x1, y1 } = keep.ring;
  for (let j = y0; j <= y1; j++)
    for (let i = x0; i <= x1; i++) {
      const edge = i === x0 || i === x1 || j === y0 || j === y1;
      if (edge && game.inBounds(i, j) && game.structures[game.idx(i, j)] !== S.WALL && heightAt(i + 0.5, j + 0.5) > WATER_Y && smoke.length < 7) smoke.push([i + 0.5, heightAt(i + 0.5, j + 0.5) + 0.2, j + 0.5]);
    }
  return { kind: 'moment', shots: [roomy(sight, shots)], smoke };
}
