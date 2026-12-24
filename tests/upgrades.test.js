import { describe, it, expect } from 'vitest';
import { CONFIG } from '../src/config.js';
import { Game, PHASE } from '../src/game.js';
import { UPGRADES, effectOf, isSecond } from '../src/upgrades.js';
import { UPGRADE_ICONS, costLine } from '../src/upgradepick.js';
import { makeKit } from '../src/render/weapons.js';

const IDS = Object.keys(UPGRADES).filter((id) => !isSecond(id));

// A game in its second Arm with its first weapons placed, silent ships and
// clear skies. `card` is put among those on offer.
function arm2(card = null, stage = 1) {
  const cfg = structuredClone(CONFIG);
  for (const spec of Object.values(cfg.ships)) if (spec.fireMin !== undefined) Object.assign(spec, { fireMin: 999, fireMax: 999, firstShot: [999, 999] });
  cfg.fleet.bosses = false;
  cfg.fleet.bargeChance = 0;
  cfg.weather.on = false;
  cfg.timers.warning = 0;
  const g = new Game({ seed: 21, stage, cfg });
  if (card && !g.upgrade.cards.includes(card)) g.upgrade.cards[0] = card;
  const home = [...g.keeps].sort((a, b) => a.y - b.y)[0];
  g.chooseKeep(home.x, home.y);
  place(g, 2);
  g.endArm();
  g.endSiege();
  g.resolveMend();
  g.drainEvents();
  return g;
}

function place(g, n) {
  for (let y = 0; y < g.h - 1; y++) for (let x = 0; x < g.w - 1; x++) if (n > 0 && g.placeEmplacement(x, y)) n--;
}

// Into the Siege with one still ship at (x, y).
function siege(g, x = 20, y = 3) {
  g.endArm();
  g.ships = [];
  const s = g.spawnShip('galley');
  Object.assign(s, { x, y, speed: 0, turnTimer: 99, hits: 0, maxHits: 50 });
  g.drainEvents();
  return s;
}

const run = (g, secs) => {
  for (let t = 0; t < secs; t += 0.05) g.update(0.05);
};

describe('The upgrade cards', () => {
  it('are three different ones, the same for the same map', () => {
    const seen = new Set();
    for (let seed = 1; seed < 40; seed++) {
      const { cards } = new Game({ seed, stage: 3 }).upgrade;
      expect(new Set(cards).size).toBe(3);
      expect(new Game({ seed, stage: 3, retry: true }).upgrade.cards).toEqual(cards);
      for (const c of cards) seen.add(c);
    }
    expect([...seen].sort()).toEqual([...IDS].sort());
  });

  it('never offer more range to weapons that already reach across the map', () => {
    for (let seed = 1; seed < 40; seed++) for (const stage of [5, 6]) expect(new Game({ seed, stage }).upgrade.cards).not.toContain('reach');
  });

  it('can be turned off', () => {
    const cfg = { ...CONFIG, upgrades: { ...CONFIG.upgrades, on: false } };
    expect(new Game({ seed: 1, cfg }).upgrade.cards).toEqual([]);
  });

  it('come from the second Arm on, cost one placement and are had once a stage', () => {
    const first = new Game({ seed: 21, cfg: { ...CONFIG, timers: { ...CONFIG.timers, warning: 0 } } });
    first.chooseKeep(first.keeps[0].x, first.keeps[0].y);
    expect(first.phase).toBe(PHASE.ARM);
    expect(first.upgradeReady).toBe(false);

    const g = arm2('crews');
    const left = g.armLeft;
    expect(g.round).toBe(2);
    expect(g.takeUpgrade('nonsense')).toBe(false);
    expect(g.takeUpgrade('crews')).toBe(true);
    expect(g.armLeft).toBe(left - 1);
    expect(g.upgradeReady).toBe(false);
    expect(g.takeUpgrade(g.upgrade.cards[1])).toBe(false);
    expect(g.drainEvents().filter((e) => e.type === 'upgrade')).toEqual([{ type: 'upgrade', id: 'crews' }]);
  });

  it('need a placement to give up, and end Arm if it was the last', () => {
    const g = arm2('crews');
    g.armLeft = 1;
    expect(costLine(g)).toBe('Costs your only catapult placement');
    g.takeUpgrade('crews');
    run(g, 1);
    expect(g.phase).toBe(PHASE.SIEGE);
    const spent = arm2();
    spent.armLeft = 0;
    expect(spent.upgradeReady).toBe(false);
  });

  it('hold the Arm clock and everything else while they are up', () => {
    const g = arm2();
    const t = g.phaseTime;
    expect(g.chooseUpgrade(true)).toBe(true);
    run(g, 30);
    g.endArm();
    expect(g.phase).toBe(PHASE.ARM);
    expect(g.phaseTime).toBe(t);
    const n = g.emplacements.length;
    place(g, 1);
    expect(g.emplacements.length).toBe(n);
    g.chooseUpgrade(false);
    run(g, 1);
    expect(g.phaseTime).toBeLessThan(t);
  });

  it('each have an icon, something to add to the weapons, and a real change to show', () => {
    const g = arm2();
    for (const id of IDS) {
      expect(UPGRADE_ICONS[id]).toBeTruthy();
      expect(makeKit(id).children.length).toBeGreaterThan(0);
      const [, before, after] = effectOf(g, id);
      expect(Number(after)).not.toBe(Number(before));
    }
  });
});

describe('What each upgrade does', () => {
  // Seconds from firing until the same weapon is ready again.
  const cycle = (g) => {
    siege(g);
    g.emplacements.length = 1;
    expect(g.fire(20, 3)).toBe(true);
    let t = 0;
    while (!g.emplacements[0].ready && t < 20) {
      g.update(0.01);
      t += 0.01;
    }
    return t;
  };

  it('Quick crews: ready in three quarters of the time, in every era', () => {
    for (let stage = 1; stage <= 6; stage++) {
      const fast = arm2('crews', stage);
      fast.takeUpgrade('crews');
      expect(cycle(fast) / cycle(arm2(null, stage))).toBeCloseTo(0.75, 1);
    }
  });

  it('Quick crews: a shot landing late does not undo the next loading', () => {
    const g = arm2('crews');
    g.takeUpgrade('crews');
    const s = siege(g);
    g.emplacements.length = 1;
    let shots = 0;
    for (let t = 0; t < 12; t += 0.05) {
      if (g.fire(20, 3)) shots++;
      g.update(0.05);
    }
    run(g, 3);
    expect(s.hits).toBe(shots);
  });

  it('Heavy shot: one more damage every fourth shot', () => {
    const g = arm2('heavy');
    g.takeUpgrade('heavy');
    siege(g);
    const damage = [];
    for (let k = 0; k < 8; k++) {
      expect(g.heavyShot()).toBe(k % 4 === 3);
      for (const e of g.emplacements) e.ready = true;
      g.fire(20, 3);
      damage.push(g.projectiles.at(-1).damage);
    }
    expect(damage).toEqual([1, 1, 1, 2, 1, 1, 1, 2]);
  });

  it('Wide blast: catches what would have been a near miss', () => {
    const near = (g) => {
      const s = siege(g);
      const reach = CONFIG.weapons.catapult.splash + 0.45;
      g.fire(20, 3 + reach + 0.1);
      run(g, 4);
      return s.hits;
    };
    const g = arm2('blast');
    g.takeUpgrade('blast');
    expect(near(g)).toBeGreaterThan(0);
    expect(near(arm2())).toBe(0);
  });

  it('Long reach: more range', () => {
    const g = arm2('reach');
    const before = g.weapon.range;
    g.takeUpgrade('reach');
    expect(g.weapon.range).toBe(before + CONFIG.upgrades.reach.tiles);
    expect(CONFIG.weapons.catapult.range).toBe(before);
  });

  it('Braced mounts: weapons in place and new ones take more hits', () => {
    const g = arm2('braced');
    g.takeUpgrade('braced');
    place(g, 1);
    for (const e of g.emplacements) expect([e.hp, e.maxHp]).toEqual([CONFIG.weapons.catapult.hp + 2, CONFIG.weapons.catapult.hp + 2]);
  });

  it('Master masons: three more stones every Mend, worth nothing unused', () => {
    const mend = (g) => {
      siege(g);
      g.endSiege();
      const stones = g.stonesGiven;
      g.resolveMend();
      return [stones, g.lastMend.sparePts];
    };
    const g = arm2('masons');
    g.takeUpgrade('masons');
    const [a, b] = [mend(g), mend(arm2())];
    expect(a[0]).toBe(b[0] + 3);
    expect(a[1]).toBe(b[1]);
  });
});
