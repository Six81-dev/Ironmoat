import { hullDistance } from './bosses.js';
import { SIDES } from './coasts.js';

// The player's special powers: one huge move per era, earned by sinking ships.
// The meter fills by the hits each sunk ship took; once full, the power can be
// used in any Siege, once per Siege, and a charge that isn't used is kept. The
// numbers are in config.js: `power` for what they share and eras[].power for
// each one's own. A power reaches the whole map, never harms the player's own
// side, and takes at most a share of a boss's health.

// For Game: `charge` runs 0..1, `usedIn` is the round it was last used, and
// `bossLeft` is how many more hits the one in progress may do to a boss.
export function makePower() {
  return { charge: 0, usedIn: -1, bossLeft: 0 };
}

export function powerFull(game) {
  return game.power.charge >= 1;
}

// Called for each ship sunk by the player's own weapons.
export function chargePower(game, ship) {
  const p = game.power;
  if (!game.cfg.power.on || ship.boss || p.charge >= 1) return;
  p.charge = Math.min(1, p.charge + ship.maxHits / (game.era.power.need ?? game.cfg.power.need));
  if (p.charge > 0.999) {
    p.charge = 1;
    game.emit('powerReady', { kind: game.era.power.kind });
  }
}

// Where a power aimed at (x, y) would fall: { x, y, dx, dy, radius } for a
// circle, or with { length, width } for a strip centred there. A strip lies
// across the line from the home keep, along the enemy's front, unless `dir`
// gives a way for it to run.
export function powerAim(game, x, y, dir = null) {
  const spec = game.era.power;
  if (spec.radius) return { x, y, dx: 1, dy: 0, radius: spec.radius };
  let [dx, dy] = dir || [0, 0];
  let l = Math.hypot(dx, dy);
  if (l < 1e-3) {
    const home = game.keeps.find((k) => k.home) || game.keeps[0];
    [dx, dy] = [-(y - home.y - 1), x - home.x - 1];
    if (dx < 0) [dx, dy] = [-dx, -dy];
    l = Math.hypot(dx, dy);
    if (l < 1e-3) [dx, dy, l] = [1, 0, 1];
  }
  return { x, y, dx: dx / l, dy: dy / l, length: spec.length, width: spec.width };
}

const drop = (game, p) => game.projectiles.push({ id: game.nextId++, owner: 'player', power: true, z0: 0.9, lockId: null, ...p });

// Points spread evenly over a circle, in a shuffled order.
function scatter(game, aim, n, r) {
  const turn = game.rng.range(0, Math.PI * 2);
  const out = Array.from({ length: n }, (_, k) => {
    const a = turn + k * 2.39996;
    const d = r * Math.sqrt((k + 0.5) / n);
    return [aim.x + Math.cos(a) * d, aim.y + Math.sin(a) * d];
  });
  for (let i = n - 1; i > 0; i--) {
    const j = game.rng.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const LAUNCH = {
  // Fire pots from behind the walls; each sets alight whatever it lands by.
  volley(game, spec, aim, home) {
    scatter(game, aim, spec.shots, spec.radius * 0.85).forEach(([x, y], k) => {
      drop(game, { kind: 'firepot', x0: home[0] + game.rng.range(-3, 3), y0: home[1] + game.rng.range(-1, 1), x1: x, y1: y, t: -k * spec.gap, dur: spec.flight, apex: 7 + game.rng.range(-1, 1), splash: spec.splash, damage: spec.damage, burns: true });
    });
  },
  // Great stones from high up, each with a wave that throws ships back.
  boulders(game, spec, aim, home) {
    scatter(game, aim, spec.shots, spec.radius * 0.7).forEach(([x, y], k) => {
      drop(game, { kind: 'boulder', x0: home[0], y0: home[1], x1: x, y1: y, t: -k * spec.gap, dur: spec.flight, apex: 12, splash: spec.splash, damage: spec.damage, shoves: spec.wave });
    });
  },
  // Every cannon at once, whether loaded or not.
  chain(game, spec, aim, home) {
    const guns = game.emplacements.length ? game.emplacements.map((e) => game.emplacementCenter(e)) : [home];
    scatter(game, aim, Math.max(spec.shots, guns.length), spec.radius * 0.85).forEach(([x, y], k) => {
      const [x0, y0] = guns[k % guns.length];
      drop(game, { kind: 'chain', x0, y0, x1: x, y1: y, t: -k * spec.gap, dur: spec.flight, apex: 1.6, splash: spec.splash, damage: spec.damage, halts: true });
    });
    for (const e of game.emplacements) e.facing = Math.atan2(aim.y - e.y - 1, aim.x - e.x - 1);
  },
  // Shells that march from one end of the strip to the other.
  creeping(game, spec, aim, home) {
    for (let k = 0; k < spec.shots; k++) {
      const d = (k / (spec.shots - 1) - 0.5) * spec.length;
      drop(game, { kind: 'creeper', x0: home[0], y0: home[1], x1: aim.x + aim.dx * d, y1: aim.y + aim.dy * d, t: -k * spec.gap, dur: spec.flight, apex: 9, splash: spec.splash, damage: spec.damage });
    }
  },
  // One shell from a gun far behind the castle.
  railway(game, spec, aim, home) {
    const l = Math.hypot(home[0] - aim.x, home[1] - aim.y) || 1;
    const x0 = home[0] + ((home[0] - aim.x) / l) * 22;
    const y0 = home[1] + ((home[1] - aim.y) / l) * 22;
    drop(game, { kind: 'railway', x0, y0, x1: aim.x, y1: aim.y, t: 0, dur: spec.flight, apex: 13, splash: spec.radius, damage: spec.damage, core: spec.core, coreDamage: spec.coreDamage });
  },
  // Bombs let go by jets flying along the strip; `t` waits for their arrival.
  airstrike(game, spec, aim) {
    for (let k = 0; k < spec.shots; k++) {
      const d = (k / (spec.shots - 1) - 0.5) * spec.length;
      const side = ((k % 3) - 1) * spec.width * 0.36;
      const x1 = aim.x + aim.dx * d - aim.dy * side;
      const y1 = aim.y + aim.dy * d + aim.dx * side;
      drop(game, { kind: 'bomb', x0: x1 - aim.dx * 3.5, y0: y1 - aim.dy * 3.5, z0: spec.height, x1, y1, t: -spec.arrive - k * spec.gap, dur: spec.flight, apex: 0.8, splash: spec.splash, damage: spec.damage });
    }
  },
};

// Lets the power go at (x, y). False if it can't be used now.
export function usePower(game, x, y, dir = null) {
  const spec = game.era.power;
  const aim = powerAim(game, x, y, dir);
  const home = game.keeps.find((k) => k.home) || game.keeps[0];
  game.power.charge = 0;
  game.power.usedIn = game.round;
  game.power.bossLeft = new Map(game.bosses.map((s) => [s.id, Math.floor(s.maxHits * game.cfg.power.bossShare)]));
  LAUNCH[spec.kind](game, spec, aim, [home.x + 1, home.y + 1]);
  const guns = spec.kind === 'chain' ? game.emplacements.map((e) => e.id) : [];
  game.emit('power', { ...aim, kind: spec.kind, guns });
}

function hurt(game, s, damage) {
  let dealt = damage;
  if (s.boss) {
    const left = game.power.bossLeft.get(s.id) ?? 0;
    dealt = Math.min(damage, left);
    game.power.bossLeft.set(s.id, left - dealt);
  }
  if (dealt <= 0) return;
  s.hits = Math.min(s.maxHits, s.hits + dealt);
  game.emit('shipHit', { id: s.id, x: s.x, y: s.y, damage: dealt });
  if (s.hits >= s.maxHits) game.sinkShip(s, { power: true });
}

// One of a power's shots lands.
export function powerImpact(game, p) {
  const spec = game.era.power;
  const water = game.waterAt(p.x1, p.y1);
  game.emit('impact', { shot: p.id, owner: 'player', kind: p.kind, power: true, x: p.x1, y: p.y1, water, splash: p.splash });
  const reach = p.splash + 0.45;
  for (const s of game.ships) {
    if (s.sinking > 0) continue;
    const d = hullDistance(s, p.x1, p.y1);
    if (p.shoves && !s.boss && d <= p.shoves) {
      // Away from the stone, and out to sea.
      const [ix, iy] = SIDES[s.side].in;
      const l = Math.hypot(s.x - p.x1, s.y - p.y1) || 1;
      const vx = (s.x - p.x1) / l - ix * 1.4;
      const vy = (s.y - p.y1) / l - iy * 1.4;
      const v = Math.hypot(vx, vy) || 1;
      s.shove = { x: vx / v, y: vy / v, t: spec.shoveSecs };
    }
    if (d > reach) continue;
    if (p.burns && !s.burn) s.burn = { ticks: spec.burnTicks, t: spec.burnEvery };
    if (p.halts && !s.boss) s.halted = spec.haltSecs;
    hurt(game, s, p.core && d <= p.core ? p.coreDamage : p.damage);
  }
  for (const sp of [...game.sappers]) if (Math.hypot(sp.x + 0.5 - p.x1, sp.y + 0.5 - p.y1) <= p.splash) game.killSapper(sp, 'shot');
}

// What a power has left on a ship: fire, a shove, torn sails. Returns true
// while the ship can't sail under its own command.
export function updatePlight(game, s, dt) {
  const spec = game.era.power;
  if (s.burn) {
    s.burn.t -= dt;
    if (s.burn.t <= 0) {
      s.burn.t += spec.burnEvery;
      if (--s.burn.ticks <= 0) s.burn = null;
      hurt(game, s, 1);
      if (s.sinking > 0) return true;
    }
  }
  if (s.shove) {
    const k = Math.min(1, s.shove.t / 0.5);
    const step = spec.shoveSpeed * k * dt;
    const [nx, ny] = [s.x + s.shove.x * step, s.y + s.shove.y * step];
    if (nx > 0.6 && ny > 0.5 && nx < game.w - 0.6 && ny < game.h - 0.5 && game.waterAt(nx, ny)) {
      s.x = nx;
      s.y = ny;
    }
    s.shove.t -= dt;
    if (s.shove.t <= 0) s.shove = null;
    return true;
  }
  if (s.halted > 0) {
    s.halted -= dt;
    return true;
  }
  return false;
}
