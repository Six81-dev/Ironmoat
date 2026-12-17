import { describe, it, expect } from 'vitest';
import { Game, PHASE } from '../src/game.js';
import { CONFIG } from '../src/config.js';
import { S, T } from '../src/grid.js';
import { stageConfig, eraFor, loadUnlocked, unlockStage, STAGE_COUNT } from '../src/eras.js';

const quietCfg = () => {
  const cfg = structuredClone(CONFIG);
  for (const spec of Object.values(cfg.ships)) {
    if (spec.fireMin !== undefined) {
      spec.fireMin = 999;
      spec.fireMax = 999;
      spec.firstShot = [999, 999];
    }
  }
  cfg.fleet.bargeChance = 0;
  cfg.timers.warning = 0; // skip the heads-up pause between phases
  return cfg;
};

function run(game, seconds, step = 1 / 30) {
  for (let t = 0; t < seconds; t += step) game.update(step);
}

function startOnHome(game) {
  const k = game.keeps[0];
  expect(game.chooseKeep(k.x, k.y)).toBe(true);
  return k;
}

function placeAll(game) {
  for (let y = 0; y < game.h - 1 && game.armLeft > 0; y++)
    for (let x = 0; x < game.w - 1 && game.armLeft > 0; x++)
      if (game.canPlaceEmplacement(x, y)) game.placeEmplacement(x, y);
}

// Starts a siege with one ship parked at a known spot in range of the first emplacement.
function siegeWithTarget(stage, seed = 31) {
  const g = new Game({ seed, cfg: quietCfg(), stage });
  startOnHome(g);
  placeAll(g);
  g.endArm();
  const e = g.emplacements[0];
  const ship = g.ships[0];
  g.ships = [ship];
  ship.speed = 0;
  return { g, e, ship, cx: e.x + 1, cy: e.y + 1 };
}

function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

describe('Era table', () => {
  it('has six eras in campaign order, each with a weapon', () => {
    expect(STAGE_COUNT).toBe(6);
    expect(CONFIG.eras.map((e) => e.id)).toEqual(['catapult', 'trebuchet', 'cannon', 'mortar', 'artillery', 'missile']);
    for (const e of CONFIG.eras) expect(CONFIG.weapons[e.id]).toBeTruthy();
    expect(eraFor(99).id).toBe('missile');
  });

  it('gives touch-screen play extra Mend time on top of the era cut', () => {
    const bonus = CONFIG.touch.mendBonus;
    expect(bonus).toBeGreaterThan(0);
    expect(stageConfig(CONFIG, 1, { touch: true }).timers.mend).toBe(20 + bonus);
    expect(stageConfig(CONFIG, 6, { touch: true }).timers.mend).toBe(16 + bonus);
    expect(stageConfig(CONFIG, 6).timers.mend).toBe(16);
    // The touch tunables stay readable on the stage config.
    expect(stageConfig(CONFIG, 1, { touch: true }).touch.tapSlopPx).toBe(CONFIG.touch.tapSlopPx);
  });

  it('scales the fleet, timers, keeps and pieces with the stage', () => {
    const s1 = stageConfig(CONFIG, 1);
    const s6 = stageConfig(CONFIG, 6);
    expect(s1.fleet.quota).toBe(10);
    expect(s6.fleet.quota).toBe(30);
    expect(s1.timers.mend).toBe(20);
    expect(s6.timers.mend).toBe(16);
    expect(s6.map.keepCount).toBeLessThan(s1.map.keepCount);
    expect(s6.map.keepCount).toBeGreaterThanOrEqual(3);
    expect(s1.pieces.weights[5]).toBeUndefined();
    expect(s6.pieces.weights[5]).toBeGreaterThan(0);
    expect(s6.ships.skiff.speed).toBeGreaterThan(s1.ships.skiff.speed);
    expect(s6.ships.skiff.fireMin).toBeLessThan(s1.ships.skiff.fireMin);
    expect(s1.fleet.galleyChance).toBe(0);
    expect(stageConfig(CONFIG, 3).fleet.galleyChance).toBeGreaterThan(0);
    expect(stageConfig(CONFIG, 4).fleet.armouredChance).toBeGreaterThan(0);
    expect(s6.fleet.flagship).toBe(true);
    // The base config is left alone.
    expect(CONFIG.fleet.quota).toBe(10);
  });

  it('retry perks: 4 emplacements on the first Arm, scorch fades in 2 rounds', () => {
    const r = stageConfig(CONFIG, 3, { retry: true });
    expect(r.arm.firstArm).toBe(4);
    expect(r.scorch.rounds).toBe(2);
    const g = new Game({ seed: 5, cfg: quietCfg(), stage: 2, retry: true, score: 1234 });
    startOnHome(g);
    expect(g.armLeft).toBe(4);
    expect(g.score).toBe(1234);
  });

  it('every era builds a map and runs a full round', () => {
    for (let stage = 1; stage <= STAGE_COUNT; stage++) {
      const g = new Game({ seed: 100 + stage, stage });
      expect(g.era.id).toBe(CONFIG.eras[stage - 1].id);
      expect(g.keeps.length).toBeGreaterThanOrEqual(g.cfg.map.keepMin);
      const warn = g.cfg.timers.warning; // real config: phases open with a heads-up pause
      startOnHome(g);
      run(g, warn + 0.1);
      placeAll(g);
      expect(g.emplacements.every((e) => e.kind === g.era.id && e.hp === g.weapon.hp)).toBe(true);
      run(g, 1);
      expect(g.phase).toBe(PHASE.SIEGE);
      run(g, warn + 0.1);
      for (let t = 0; t < g.cfg.timers.siege; t += 0.5) {
        const s = g.ships.find((x) => x.sinking === 0);
        if (s) g.fire(s.x, s.y);
        run(g, 0.5);
      }
      run(g, 1);
      expect([PHASE.MEND, PHASE.ARM, PHASE.OVER]).toContain(g.phase);
      run(g, warn + g.cfg.timers.mend + 1);
      expect([PHASE.ARM, PHASE.SIEGE, PHASE.OVER]).toContain(g.phase);
    }
  });
});

describe('Era weapons', () => {
  it('trebuchet hits for 2 and reloads after its stone lands', () => {
    const { g, e, ship } = siegeWithTarget(2);
    expect(g.fire(ship.x, ship.y)).toBe(true);
    const p = g.projectiles[0];
    run(g, p.dur + 0.05);
    expect(ship.hits).toBe(2);
    expect(e.ready).toBe(false); // still reloading
    run(g, g.weapon.reload + 0.1);
    expect(e.ready).toBe(true);
  });

  it('cannon shots fly faster and flatter than catapult stones', () => {
    const cat = CONFIG.weapons.catapult;
    const can = CONFIG.weapons.cannon;
    const d = 12;
    expect(can.flightBase + d * can.flightPerTile).toBeLessThan(cat.flightBase + d * cat.flightPerTile);
    expect(can.apexBase + d * can.apexPerTile).toBeLessThan(cat.apexBase + d * cat.apexPerTile);
  });

  it('mortar splash covers a 3 x 3 block of sappers', () => {
    const { g } = siegeWithTarget(4);
    const k = g.keeps[1];
    const x = k.x - 4;
    const y = k.y;
    g.sappers = [];
    let id = 900;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        g.sappers.push({ id: id++, x: x + dx, y: y + dy, stepTimer: 99, digTarget: -1, digTimer: 0, wreckTimer: 0 });
    g.playerImpact({ x1: x + 0.5, y1: y + 0.5, emplId: -1 });
    expect(g.sappers.length).toBe(0);
    expect(g.sappersKilled).toBe(9);
  });

  it('field artillery fires a two-shot burst and reloads after both land', () => {
    const { g, e, ship } = siegeWithTarget(5);
    expect(g.fire(ship.x, ship.y)).toBe(true);
    const shots = g.projectiles.filter((p) => p.owner === 'player');
    expect(shots.length).toBe(2);
    expect(e.inFlight).toBe(2);
    expect(g.fire(ship.x, ship.y)).toBe(true); // the next gun in rotation
    run(g, Math.max(...shots.map((p) => p.dur - p.t)) + 0.05);
    expect(e.inFlight).toBe(0);
    run(g, g.weapon.reload + 0.1);
    expect(e.ready).toBe(true);
  });

  it('guided missiles lock onto the nearest ship and follow it', () => {
    const { g, ship } = siegeWithTarget(6);
    expect(g.lockTarget(ship.x + 2, ship.y)).toBe(ship);
    expect(g.lockTarget(ship.x + 20, ship.y + 20)).toBe(null);
    expect(g.fire(ship.x + 1.5, ship.y)).toBe(true);
    const p = g.projectiles[0];
    expect(p.lockId).toBe(ship.id);
    // The ship slips sideways after launch; the missile should still find it.
    ship.x -= 1.5;
    run(g, p.dur + 0.05);
    expect(ship.hits).toBeGreaterThan(0);
  });

  it('an unguided catapult stone misses a ship that moved', () => {
    const { g, ship } = siegeWithTarget(1);
    expect(g.fire(ship.x + 1.5, ship.y)).toBe(true);
    const p = g.projectiles[0];
    ship.x -= 1.5;
    run(g, p.dur + 0.05);
    expect(ship.hits).toBe(0);
  });
});

describe('Era fleets', () => {
  it('fire galleys leave scorch that blocks stone and fades after its rounds', () => {
    const g = new Game({ seed: 41, cfg: quietCfg(), stage: 3 });
    const k = startOnHome(g);
    g.endArm();
    const x = k.ring.x0;
    const y = k.ring.y0 + 2;
    expect(g.structures[g.idx(x, y)]).toBe(S.WALL);
    g.enemyImpact({ x1: x + 0.5, y1: y + 0.5, scorch: true });
    const i = g.idx(x, y);
    expect(g.structures[i]).toBe(S.NONE);
    expect(g.scorch[i]).toBe(CONFIG.scorch.rounds);
    // Give the player a second keep so the breach does not end the stage.
    g.buildRing(g.keeps[1]);
    g.endSiege();
    expect(g.canPlacePiece([[0, 0]], x, y)).toBe(false);
    g.resolveMend();
    expect(g.scorch[i]).toBe(CONFIG.scorch.rounds - 1);
    for (let r = 1; r < CONFIG.scorch.rounds; r++) g.decayScorch();
    expect(g.scorch[i]).toBe(0);
  });

  it('galleys appear from the gunpowder era on', () => {
    const cfg = quietCfg();
    cfg.eras = cfg.eras.map((e) => ({ ...e, galleyChance: e.galleyChance ? 1 : 0 }));
    const early = new Game({ seed: 42, cfg, stage: 2 });
    early.spawnWave();
    expect(early.ships.some((s) => s.type === 'galley')).toBe(false);
    const late = new Game({ seed: 42, cfg, stage: 3 });
    late.spawnWave();
    expect(late.ships.every((s) => s.type === 'galley')).toBe(true);
  });

  it('armoured variants take one extra hit', () => {
    const cfg = quietCfg();
    cfg.eras[3].armouredChance = 1;
    const g = new Game({ seed: 43, cfg, stage: 4 });
    g.spawnWave();
    for (const s of g.ships) {
      expect(s.armoured).toBe(true);
      expect(s.maxHits).toBe(CONFIG.ships[s.type].hits + 1);
    }
  });

  it('the flagship sails with the second wave of the final era only', () => {
    const g = new Game({ seed: 44, cfg: quietCfg(), stage: 6 });
    g.spawnWave();
    expect(g.ships.some((s) => s.type === 'flagship')).toBe(false);
    g.spawnWave();
    const flag = g.ships.filter((s) => s.type === 'flagship');
    expect(flag.length).toBe(1);
    expect(flag[0].maxHits).toBe(CONFIG.ships.flagship.hits);
    g.spawnWave();
    expect(g.ships.filter((s) => s.type === 'flagship').length).toBe(1);
    const g5 = new Game({ seed: 44, cfg: quietCfg(), stage: 5 });
    g5.spawnWave();
    g5.spawnWave();
    expect(g5.ships.some((s) => s.type === 'flagship')).toBe(false);
  });

  it('the flagship fires a three-shot volley', () => {
    const cfg = quietCfg();
    cfg.ships.flagship.fireMin = 0.01;
    cfg.ships.flagship.fireMax = 0.01;
    const g = new Game({ seed: 45, cfg, stage: 6 });
    startOnHome(g);
    g.endArm();
    g.spawnWave();
    const flag = g.ships.find((s) => s.type === 'flagship');
    expect(flag).toBeTruthy();
    flag.x = g.keeps[0].x + 1;
    flag.y = Math.max(0.6, g.keeps[0].ring.y0 - 6);
    flag.fireTimer = 0.001;
    g.ships = [flag];
    g.updateShips(0.01);
    expect(g.projectiles.filter((p) => p.owner === 'enemy').length).toBe(3);
  });
});

describe('Era unlocks', () => {
  it('starts with era I and unlocks the next era when a stage is cleared', () => {
    const st = fakeStorage();
    expect(loadUnlocked(st)).toBe(1);
    expect(unlockStage(2, st)).toBe(true);
    expect(loadUnlocked(st)).toBe(2);
    expect(unlockStage(2, st)).toBe(false);
    expect(unlockStage(1, st)).toBe(false);
    unlockStage(99, st);
    expect(loadUnlocked(st)).toBe(STAGE_COUNT);
  });

  it('carries score between stages', () => {
    const g = new Game({ seed: 46, cfg: quietCfg(), stage: 1 });
    startOnHome(g);
    g.endArm();
    g.sunk = g.cfg.fleet.quota - 1;
    g.sinkShip(g.ships[0]);
    g.endSiege();
    g.resolveMend();
    expect(g.result).toBe('won');
    const next = new Game({ seed: 47, cfg: quietCfg(), stage: 2, score: g.score });
    expect(next.score).toBe(g.score);
    expect(next.era.id).toBe('trebuchet');
    expect(T.WATER).toBe(0);
  });
});
