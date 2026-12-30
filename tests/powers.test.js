import { describe, it, expect } from 'vitest';
import { CONFIG } from '../src/config.js';
import { Game, PHASE } from '../src/game.js';
import { powerAim } from '../src/powers.js';
import { makePowerShot, makeJet } from '../src/render/powers.js';
import { makeProjectile } from '../src/render/weapons.js';
import { MATS } from '../src/render/models.js';
import { Recorder, bestShot } from '../src/cinema/recorder.js';

const ERAS = [1, 2, 3, 4, 5, 6];

// A Siege with silent ships, a full meter, and only the ships asked for.
function siege(stage, { ships = [], full = true } = {}) {
  const cfg = structuredClone(CONFIG);
  for (const spec of Object.values(cfg.ships)) if (spec.fireMin !== undefined) Object.assign(spec, { fireMin: 999, fireMax: 999, firstShot: [999, 999] });
  cfg.fleet.bosses = false;
  cfg.fleet.bargeChance = 0;
  cfg.timers.warning = 0;
  for (const era of cfg.eras) era.armouredChance = 0;
  const g = new Game({ seed: 21, stage, cfg });
  const home = [...g.keeps].sort((a, b) => a.y - b.y)[0];
  g.chooseKeep(home.x, home.y);
  for (let y = 0; y < g.h - 1; y++) for (let x = 0; x < g.w - 1; x++) if (g.armLeft > 0 && g.canPlaceEmplacement(x, y)) g.placeEmplacement(x, y);
  g.endArm();
  g.ships = [];
  for (const [type, x, y] of ships) {
    const s = g.spawnShip(type);
    Object.assign(s, { x, y, speed: 0, turnTimer: 99 });
  }
  if (full) g.power.charge = 1;
  g.drainEvents();
  return g;
}

const run = (g, secs) => {
  for (let t = 0; t < secs; t += 0.05) g.update(0.05);
};

describe('The power meter', () => {
  it('fills as ships go down, faster for bigger ones, and says when it is full', () => {
    const g = siege(1, { full: false, ships: [['skiff', 10, 2], ['galley', 20, 2]] });
    g.sinkShip(g.ships[0]);
    const small = g.power.charge;
    expect(small).toBeGreaterThan(0);
    g.sinkShip(g.ships[1]);
    expect(g.power.charge - small).toBeGreaterThan(small);
    expect(g.powerReady).toBe(false);
    for (let i = 0; i < 6; i++) g.sinkShip(g.spawnShip('skiff'));
    expect(g.power.charge).toBe(1);
    expect(g.powerReady).toBe(true);
    expect(g.drainEvents().filter((e) => e.type === 'powerReady').length).toBe(1);
  });

  it('keeps an unused charge, and allows one power per Siege', () => {
    const g = siege(1, { ships: [['skiff', 10, 2]] });
    g.endSiege();
    expect(g.powerReady).toBe(false);
    expect(g.power.charge).toBe(1);
    g.resolveMend();
    g.endArm();
    expect(g.phase).toBe(PHASE.SIEGE);
    expect(g.usePower(10, 2)).toBe(true);
    g.power.charge = 1;
    expect(g.usePower(10, 2)).toBe(false);
  });

  it('is not paid for by its own sinkings', () => {
    const g = siege(5, { ships: [['skiff', 10, 2], ['skiff', 25, 2]] });
    g.usePower(10, 2);
    run(g, 3);
    expect(g.sunk).toBe(1);
    expect(g.power.charge).toBe(0);
  });
});

describe('Each era’s power', () => {
  it('hurts ships under it and nothing of the player’s', () => {
    for (const stage of ERAS) {
      const g = siege(stage, { ships: [['galley', 14, 2.5], ['galley', 38, 2.5]] });
      const before = [...g.structures];
      const [near, far] = g.ships;
      expect(g.usePower(near.x, near.y)).toBe(true);
      run(g, 7);
      expect(near.hits, `era ${stage}`).toBeGreaterThan(0);
      expect(far.hits).toBe(0);
      expect([...g.structures]).toEqual(before);
    }
  });

  it('sets ships alight in era I, and the fire burns on', () => {
    const g = siege(1, { ships: [['galley', 14, 2.5]] });
    const s = g.ships[0];
    g.usePower(s.x, s.y);
    run(g, 3.2);
    expect(s.burn).toBeTruthy();
    const hits = s.hits;
    run(g, 3);
    expect(s.hits).toBeGreaterThan(hits);
    expect(s.burn).toBeNull();
  });

  it('throws ships back out to sea in era II', () => {
    const g = siege(2, { ships: [['galley', 14, 5]] });
    const s = g.ships[0];
    g.usePower(14, 5.5);
    run(g, 6);
    expect(s.y).toBeLessThan(4.5);
    expect(g.waterAt(s.x, s.y)).toBe(true);
  });

  it('stops ships dead in era III, for a while', () => {
    const g = siege(3, { ships: [['galley', 14, 2.5]] });
    const s = g.ships[0];
    g.usePower(s.x, s.y);
    run(g, 2);
    s.speed = 1;
    const at = [s.x, s.y];
    run(g, 2);
    expect([s.x, s.y]).toEqual(at);
    run(g, 9);
    expect([s.x, s.y]).not.toEqual(at);
  });

  it('runs along the front unless turned, in eras IV and VI', () => {
    for (const stage of [4, 6]) {
      const g = siege(stage);
      const home = g.keeps.find((k) => k.home);
      const a = powerAim(g, home.x + 1, home.y - 8);
      expect(Math.abs(a.dx)).toBeCloseTo(1);
      const b = powerAim(g, 14, 3, [0, 5]);
      expect([b.dx, b.dy]).toEqual([0, 1]);
      g.usePower(14, 3, [0, 5]);
      const xs = g.projectiles.map((p) => p.x1);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(g.era.power.width);
    }
  });

  it('takes at most a quarter of a boss', () => {
    for (const stage of ERAS) {
      const g = new Game({ seed: 11, stage });
      const home = [...g.keeps].sort((a, b) => a.y - b.y)[0];
      g.chooseKeep(home.x, home.y);
      while (g.phase !== PHASE.SIEGE || g.warning) g.update(0.05);
      g.ships = [];
      const s = g.spawnShip('flagship');
      g.power.charge = 1;
      g.usePower(s.x, s.y);
      run(g, 7);
      expect(s.hits, `era ${stage}`).toBeGreaterThan(0);
      expect(s.hits, `era ${stage}`).toBeLessThanOrEqual(s.maxHits / 4);
    }
  });
});

describe('Powers on screen', () => {
  it('can be the shot of the round', () => {
    const g = siege(5, { ships: [['skiff', 14, 2.5], ['skiff', 15.9, 2.5]] });
    const rec = new Recorder();
    g.usePower(14.5, 2.5);
    for (let t = 0; t < 3; t += 0.05) {
      g.update(0.05);
      rec.step(g, 0.05);
      g.drainEvents();
    }
    const best = bestShot(rec);
    expect(best.p.power).toBe(true);
    expect(best.effects.filter((e) => e.type === 'sink').length).toBe(2);
  });

  it('has a light model for every shot, and for the jets', () => {
    for (const era of ERAS) {
      const g = siege(era);
      g.usePower(14, 2.5);
      expect(makePowerShot(g.projectiles[0].kind), `era ${era}`).not.toBeNull();
    }
    let calls = 0;
    makeJet().traverse((o) => (calls += o.isMesh ? 1 : 0));
    expect(calls).toBeLessThanOrEqual(6);
  });
});

describe('thrown stones', () => {
  it('are natural rock, never coursed masonry', () => {
    for (const stone of [makePowerShot('boulder'), makeProjectile('catapult', 'player'), makeProjectile('trebuchet', 'player')]) {
      expect(stone.material).toBe(MATS.ammo);
    }
  });
});
