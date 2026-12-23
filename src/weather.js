import { T } from './grid.js';
import { makeRng } from './rng.js';

// Storms and night sieges: rounds with their own weather. Which rounds get it
// is settled when the stage begins, from the map's seed, so it can be forecast
// and a retry meets the same. The first round is always clear. The numbers are
// in config.js under `weather`.

export const CLEAR = 'clear';
export const STORM = 'storm';
export const NIGHT = 'night';

// The special rounds of a stage: a list of { round, kind, wind }. Later eras
// can have two, one of each kind. `wind` is a push in tiles a second.
export function planWeather(cfg, seed, stage) {
  const w = cfg.weather;
  if (!w?.on) return [];
  const rng = makeRng((seed ^ 0x5bd1e995) >>> 0);
  const kinds = rng.chance(0.5) ? [STORM, NIGHT] : [NIGHT, STORM];
  const rounds = stage >= w.twoFrom ? [2] : [rng.chance(w.early) ? 2 : 3];
  if (stage >= w.twoFrom && rng.chance(w.second)) rounds.push(rng.int(3, 4));
  return rounds.map((round, k) => {
    const kind = kinds[k];
    // Mostly along the front, one way or the other.
    const a = rng.range(-0.6, 0.6) + (rng.chance(0.5) ? Math.PI : 0);
    const blow = rng.range(w.wind[0], w.wind[1]);
    const force = blow * (cfg.touchPlay ? w.touchWind : 1);
    return { round, kind, wind: kind === STORM ? { x: Math.cos(a) * force, y: Math.sin(a) * force, strong: blow > (w.wind[0] + w.wind[1]) / 2 } : null };
  });
}

export const CALM = { round: 0, kind: CLEAR, wind: null };

// The state a game keeps: when lightning next falls, and the lights on the sea.
export function makeWeather(cfg, seed, stage) {
  return { plan: planWeather(cfg, seed, stage), rng: makeRng((seed ^ 0x1b873593) >>> 0), next: 0, lights: [] };
}

export function forecast(game, round) {
  return game.weather.plan.find((p) => p.round === round) || CALM;
}

export function startWeather(game) {
  const w = game.weather;
  w.lights = [];
  w.next = w.rng.range(...game.cfg.weather.lightning.first);
}

// How far the wind carries a shot `secs` in the air: [x, y] in tiles. Guided
// missiles steer themselves.
export function windDrift(game, secs) {
  const { wind } = game.sky;
  if (!wind || game.weapon.homing) return [0, 0];
  return [wind.x * secs, wind.y * secs];
}

// Once a step of the Siege.
export function updateWeather(game, dt) {
  const w = game.weather;
  for (const l of w.lights) l.t += dt;
  if (w.lights.some((l) => l.t >= l.life)) w.lights = w.lights.filter((l) => l.t < l.life);
  if (game.sky.kind !== STORM) return;
  w.next -= dt;
  if (w.next > 0) return;
  const spec = game.cfg.weather.lightning;
  w.next = w.rng.range(...spec.every);
  const ships = game.ships.filter((s) => s.sinking === 0 && !s.leaving);
  if (ships.length && w.rng.chance(spec.hits)) {
    const s = w.rng.pick(ships);
    const damage = s.boss ? 1 : spec.damage;
    game.emit('lightning', { x: s.x, y: s.y, ship: s.id });
    s.hits = Math.min(s.maxHits, s.hits + damage);
    game.emit('shipHit', { id: s.id, x: s.x, y: s.y, damage });
    // Luck, not gunnery: it doesn't charge the special power.
    if (s.hits >= s.maxHits) game.sinkShip(s, { power: true });
    return;
  }
  // Otherwise it falls on open water, well away from the castle.
  for (let k = 0; k < 20; k++) {
    const x = w.rng.range(2, game.w - 2);
    const y = w.rng.range(0.5, game.h - 0.5);
    if (!game.waterAt(x, y)) continue;
    game.emit('lightning', { x, y, ship: null });
    return;
  }
}

// ---- seeing at night -----------------------------------------------------------

// Something bright over the water for a while: a flash, a burst, a fire.
export function shine(game, x, y, r, life) {
  if (game.sky.kind === NIGHT) game.weather.lights.push({ x, y, r, t: 0, life });
}

// Tiles from each water tile to the nearest land.
function offshore(game) {
  const w = game.weather;
  if (w.offshore) return w.offshore;
  const d = new Float32Array(game.w * game.h).fill(99);
  const land = [];
  for (let i = 0; i < d.length; i++) if (game.map.terrain[i] !== T.WATER) land.push([i % game.w, Math.floor(i / game.w)]);
  for (let y = 0; y < game.h; y++) {
    for (let x = 0; x < game.w; x++) {
      if (game.map.terrain[game.idx(x, y)] !== T.WATER) d[game.idx(x, y)] = 0;
      else for (const [lx, ly] of land) d[game.idx(x, y)] = Math.min(d[game.idx(x, y)], Math.hypot(lx - x, ly - y));
    }
  }
  return (w.offshore = d);
}

const fade = (a, b, v) => Math.min(1, Math.max(0, (v - a) / (b - a)));

// How well a ship shows, 0..1. By day all of it; by night ships near the shore
// do, as do those on fire, the boss with its lanterns, and any by a light.
export function shipSeen(game, s) {
  if (game.sky.kind !== NIGHT) return 1;
  if (s.boss || s.burn || s.sinking > 0) return 1;
  const n = game.cfg.weather.night;
  const x = Math.min(game.w - 1, Math.max(0, Math.floor(s.x)));
  const y = Math.min(game.h - 1, Math.max(0, Math.floor(s.y)));
  let seen = 1 - fade(n.clear, n.dark, offshore(game)[game.idx(x, y)]);
  if (s.hits > 0) seen = Math.max(seen, n.damaged); // it smoulders
  for (const l of game.weather.lights) {
    const near = 1 - fade(l.r * 0.6, l.r, Math.hypot(s.x - l.x, s.y - l.y));
    seen = Math.max(seen, near * (1 - fade(0.5, 1, l.t / l.life)));
  }
  return seen;
}
