import { describe, it, expect } from 'vitest';
import { CONFIG } from '../src/config.js';
import { Game, PHASE } from '../src/game.js';
import { hitBoss, weakSpots, hullDistance, readyBoss } from '../src/bosses.js';
import { S } from '../src/grid.js';
import { makeBossShip, strikeMarks } from '../src/render/bosses.js';

const ERAS = [1, 2, 3, 4, 5, 6];

// A quiet Siege in which only the boss acts.
function siege(stage, seed = 11, { boss = true } = {}) {
  const cfg = structuredClone(CONFIG);
  for (const spec of Object.values(cfg.ships)) if (spec.fireMin !== undefined) Object.assign(spec, { fireMin: 999, fireMax: 999, firstShot: [999, 999] });
  cfg.fleet.bargeChance = 0;
  cfg.timers.warning = 0;
  const g = new Game({ seed, stage, cfg });
  const home = [...g.keeps].sort((a, b) => a.y - b.y)[0];
  g.chooseKeep(home.x, home.y);
  for (let y = 0; y < g.h - 1; y++) for (let x = 0; x < g.w - 1; x++) if (g.armLeft > 0 && g.canPlaceEmplacement(x, y)) g.placeEmplacement(x, y);
  g.endArm();
  if (boss) {
    g.sunk = g.cfg.fleet.quota - 1;
    g.spawnWave();
    g.ships = g.ships.filter((s) => s.boss);
    readyBoss(g, g.bosses[0]);
    g.drainEvents();
  }
  return g;
}

// Runs the fight until the boss is in `state`.
function until(g, state) {
  for (let i = 0; i < 1200; i++) {
    if (g.bosses[0].boss.state === state && !g.bosses[0].boss.ramming) return g.bosses[0];
    g.phaseTime = 99;
    g.update(0.05);
  }
  throw new Error(`never reached ${state}`);
}

const strike = (g, spot, damage = 1) => hitBoss(g, g.bosses[0], spot.x, spot.y, 0.6, damage);

describe('Boss arrival', () => {
  it('sails once in every era, when half the quota is sunk', () => {
    for (const stage of ERAS) {
      const g = siege(stage, 12, { boss: false });
      expect(g.bosses).toEqual([]);
      g.sunk = Math.ceil(g.cfg.fleet.quota / 2);
      g.spawnWave();
      expect(g.bosses[0].boss.kind).toBe(CONFIG.eras[stage - 1].boss.kind);
      expect(g.bosses[0].maxHits).toBe(CONFIG.eras[stage - 1].boss.hits);
      g.spawnWave();
      expect(g.ships.filter((s) => s.boss).length).toBe(1);
    }
  });

  it('comes before the last wave even if the player sinks nothing', () => {
    const g = siege(1, 13, { boss: false });
    while (g.wavesSpawned < g.cfg.fleet.waves - 1) g.spawnWave();
    expect(g.bosses.length).toBe(1);
  });
});

describe('Boss attacks', () => {
  it('marks the ground it is about to hit, then strikes it', () => {
    for (const stage of ERAS) {
      const g = siege(stage);
      const s = until(g, 'aim');
      const marks = s.boss.marks;
      expect(marks.length, `era ${stage}`).toBeGreaterThan(0);
      expect(strikeMarks(g).length).toBeGreaterThan(0);
      const before = [...g.structures];
      const burnt = [...g.scorch];
      until(g, 'open');
      for (let i = 0; i < 80; i++) g.update(0.05);
      const changed = [];
      for (let i = 0; i < before.length; i++) if (g.structures[i] !== before[i] || g.scorch[i] !== burnt[i]) changed.push(i);
      expect(changed.length, `era ${stage}`).toBeGreaterThan(0);
    }
  });

  it('burns the land inside the walls in era IV, but leaves the walls up', () => {
    const g = siege(4);
    const walls = () => g.structures.filter((x) => x === S.WALL).length;
    const before = walls();
    until(g, 'open');
    for (let i = 0; i < 60; i++) g.update(0.05);
    expect(walls()).toBe(before);
    expect(g.scorch.some((x) => x > 0)).toBe(true);
  });

  it('goes for the weapons left in era IV once the walls are breached', () => {
    const g = siege(4);
    for (let i = 0; i < g.structures.length; i++) if (g.structures[i] === S.WALL) g.breakWall(i);
    expect(g.claimed.some((c) => c)).toBe(false);
    expect(until(g, 'aim').boss.marks.length).toBeGreaterThan(0);
  });
});

describe('Boss weak spots', () => {
  it('takes double damage from the ram and the bomb ship while they are open', () => {
    for (const stage of [1, 4]) {
      const g = siege(stage);
      until(g, 'aim');
      expect(strike(g, weakSpots(g.bosses[0])[0])).toBe(1);
      until(g, 'open');
      expect(strike(g, weakSpots(g.bosses[0])[0])).toBe(2);
    }
  });

  it('takes double damage on the stern tower of the floating castle only', () => {
    const g = siege(2);
    const s = g.bosses[0];
    expect(strike(g, weakSpots(s)[0])).toBe(2);
    expect(strike(g, { x: s.x + s.hx * 1.5, y: s.y + s.hy * 1.5 })).toBe(1);
  });

  it('calls off the attack when hit with its gun ports or hatches open', () => {
    for (const stage of [3, 6]) {
      const g = siege(stage);
      const s = until(g, 'aim');
      expect(strike(g, weakSpots(s)[0])).toBeGreaterThan(1);
      expect(s.boss.stunned).toBe(true);
      expect(s.boss.marks).toBeNull();
      for (let i = 0; i < 40; i++) g.update(0.05);
      expect(g.projectiles.filter((p) => p.owner === 'enemy')).toEqual([]);
    }
  });

  it('halves the ironclad barrage with each turret knocked out', () => {
    const g = siege(5);
    const full = until(g, 'aim').boss.plan.shells.length;
    const hits = CONFIG.eras[4].boss.turretHits;
    for (let i = 0; i < hits; i++) strike(g, weakSpots(g.bosses[0])[0]);
    expect(g.bosses[0].boss.turrets[0]).toBe(0);
    until(g, 'open');
    expect(until(g, 'aim').boss.plan.shells.length).toBeLessThan(full);
    for (let i = 0; i < hits; i++) strike(g, weakSpots(g.bosses[0])[1]);
    until(g, 'open');
    for (let i = 0; i < 300; i++) g.update(0.05);
    expect(g.bosses[0].boss.state).toBe('sail');
  });

  it('can be hit along the whole hull', () => {
    const s = siege(1).bosses[0];
    expect(hullDistance(s, s.x + s.hx * 1.5, s.y + s.hy * 1.5)).toBeCloseTo(0);
  });
});

describe('Clearing a stage with a boss', () => {
  it('needs the boss sunk as well as the quota', () => {
    const g = siege(1);
    const boss = g.bosses[0];
    const skiff = g.spawnShip('skiff');
    g.sinkShip(skiff);
    expect(g.sunk).toBe(g.cfg.fleet.quota);
    expect(g.stageWon).toBe(false);
    expect(g.drainEvents().some((e) => e.type === 'bossLeft')).toBe(true);
    g.sinkShip(boss);
    expect(g.stageWon).toBe(true);
    g.endSiege();
    expect(g.result).toBe('won');
  });

  it('sails home after three Sieges, which counts as outlasting it', () => {
    const g = siege(1);
    g.sunk = g.cfg.fleet.quota;
    for (let i = 1; i <= CONFIG.boss.outlast; i++) {
      expect(g.bossDone()).toBe(false);
      g.withdrawFleet();
    }
    expect(g.bossFate).toBe('escaped');
    expect(g.bossDone()).toBe(true);
    expect(g.phase).toBe(PHASE.SIEGE);
  });
});

describe('Boss ships', () => {
  it('stay light enough for phones and move without breaking', () => {
    for (const stage of ERAS) {
      const g = siege(stage);
      const v = makeBossShip(CONFIG.eras[stage - 1].boss.kind, stage);
      let calls = 0;
      let tris = 0;
      for (const state of ['sail', 'aim', 'open']) {
        until(g, state);
        v.poseBoss(g.bosses[0], 0.1, 1);
      }
      v.group.traverse((o) => {
        if (!o.isMesh) return;
        calls++;
        tris += (o.geometry.index ?? o.geometry.attributes.position).count / 3;
        for (const p of [o.position, o.rotation, o.scale]) expect([p.x, p.y, p.z].every(Number.isFinite)).toBe(true);
      });
      expect(calls, `era ${stage} draw calls`).toBeLessThanOrEqual(45);
      expect(tris, `era ${stage} triangles`).toBeLessThan(30000);
    }
  });
});
