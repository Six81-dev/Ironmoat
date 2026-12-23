import { describe, it, expect } from 'vitest';
import { Game, PHASE } from '../src/game.js';
import { CONFIG } from '../src/config.js';
import { S, T } from '../src/grid.js';

const quietCfg = () => {
  const cfg = structuredClone(CONFIG);
  cfg.ships.skiff.fireMin = 999;
  cfg.ships.skiff.fireMax = 999;
  cfg.ships.skiff.firstShot = [999, 999];
  cfg.fleet.bargeChance = 0;
  cfg.fleet.bosses = false; // bosses have their own tests
  cfg.timers.warning = 0; // most tests skip the heads-up pause; it has its own tests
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

describe('Game core loop', () => {
  it('muster builds a closed ring and holds the home keep', () => {
    const g = new Game({ seed: 11, cfg: quietCfg() });
    expect(g.phase).toBe(PHASE.MUSTER);
    const k = startOnHome(g);
    expect(k.home).toBe(true);
    expect(k.held).toBe(true);
    expect(g.phase).toBe(PHASE.ARM);
    expect(g.armLeft).toBe(CONFIG.arm.firstArm);
  });

  it('runs Arm -> Siege -> Mend -> Arm and scores the held keep', () => {
    const g = new Game({ seed: 12, cfg: quietCfg() });
    startOnHome(g);
    placeAll(g);
    expect(g.emplacements.length).toBe(3);
    run(g, 1);
    expect(g.phase).toBe(PHASE.SIEGE);
    expect(g.ships.length).toBe(CONFIG.fleet.firstWave);
    run(g, CONFIG.timers.siege + 0.2);
    expect(g.phase).toBe(PHASE.MEND);
    expect(g.piece).toBeTruthy();
    run(g, g.phaseLength + 0.2);
    expect(g.phase).toBe(PHASE.ARM);
    expect(g.lastMend.held).toBe(1);
    expect(g.lastMend.keepPts).toBe(CONFIG.score.homeKeep);
    expect(g.armLeft).toBe(CONFIG.arm.homeKeep);
    expect(g.wavesSpawned).toBe(2);
  });

  it('firing a catapult lands a shot and re-readies it', () => {
    const g = new Game({ seed: 13, cfg: quietCfg() });
    startOnHome(g);
    placeAll(g);
    g.endArm();
    const e = g.emplacements[0];
    const [cx, cy] = [e.x + 1, e.y + 1];
    expect(g.fire(cx, cy - 5)).toBe(true);
    expect(e.ready).toBe(false);
    run(g, 3);
    expect(e.ready).toBe(true);
    expect(g.fire(cx, cy - 40)).toBe(false); // out of range
  });

  it('sinking a ship scores 100 per hit', () => {
    const g = new Game({ seed: 14, cfg: quietCfg() });
    startOnHome(g);
    placeAll(g);
    g.endArm();
    const s = g.ships[0];
    s.hits = s.maxHits - 1;
    g.playerImpact({ x1: s.x, y1: s.y, emplId: -1 });
    expect(g.sunk).toBe(1);
    expect(g.score).toBe(100 * s.maxHits);
  });

  it('loses when no keep is enclosed at the end of Mend', () => {
    const g = new Game({ seed: 15, cfg: quietCfg() });
    const k = startOnHome(g);
    g.endArm();
    // Knock a hole in the starter wall.
    const i = g.idx(k.ring.x0, k.ring.y0 + 2);
    expect(g.structures[i]).toBe(S.WALL);
    g.setStructure(i, S.NONE);
    g.endSiege();
    g.resolveMend();
    expect(g.phase).toBe(PHASE.OVER);
    expect(g.result).toBe('lost');
  });

  it('a dropped piece repairs a breach and the preview predicts it', () => {
    const g = new Game({ seed: 16, cfg: quietCfg() });
    const k = startOnHome(g);
    g.endArm();
    const x = k.ring.x0;
    const y = k.ring.y0 + 2;
    g.setStructure(g.idx(x, y), S.NONE);
    g.endSiege();
    g.recomputeClaim();
    g.piece = { cells: [[0, 0]], size: 1 };
    expect(g.previewClaim(g.piece.cells, x, y).length).toBeGreaterThan(0);
    expect(g.dropPiece(x, y)).toBe(true);
    g.resolveMend();
    expect(g.result).toBe(null);
    expect(k.held).toBe(true);
  });

  it('pieces cannot be placed on water, keeps or walls', () => {
    const g = new Game({ seed: 17, cfg: quietCfg() });
    const k = startOnHome(g);
    g.endArm();
    g.endSiege();
    expect(g.canPlacePiece([[0, 0]], 0, 0)).toBe(false); // water
    expect(g.canPlacePiece([[0, 0]], k.x, k.y)).toBe(false); // keep
    expect(g.canPlacePiece([[0, 0]], k.ring.x0, k.ring.y0)).toBe(false); // wall
  });

  it('emplacements on unclaimed land are lost after Mend', () => {
    const g = new Game({ seed: 18, cfg: quietCfg() });
    const k = startOnHome(g);
    placeAll(g);
    g.endArm();
    g.setStructure(g.idx(k.ring.x0, k.ring.y0 + 2), S.NONE);
    // Give the player another keep so the game continues.
    const other = g.keeps[1];
    g.buildRing(other);
    g.endSiege();
    g.resolveMend();
    expect(g.emplacements.length).toBe(0);
    expect(g.phase).toBe(PHASE.ARM);
    expect(g.armLeft).toBe(CONFIG.arm.otherKeep);
  });

  it('a sink event keeps its type and names the ship separately', () => {
    const g = new Game({ seed: 19, cfg: quietCfg() });
    startOnHome(g);
    g.endArm();
    g.drainEvents();
    const ship = g.ships[0];
    g.sinkShip(ship);
    const sink = g.drainEvents().find((e) => e.type === 'sink');
    expect(sink).toBeTruthy();
    expect(sink.ship).toBe(ship.type);
  });

  it('wins after the Mend that follows reaching the quota with a breach', () => {
    const g = new Game({ seed: 19, cfg: quietCfg() });
    startOnHome(g);
    g.endArm();
    g.sunk = CONFIG.fleet.quota - 1;
    g.sinkShip(g.ships[0]);
    expect(g.stageWon).toBe(true);
    expect(g.phase).toBe(PHASE.SIEGE);
    // A breach in the only ring: the player gets the Mend to close it.
    const k = g.keeps[0];
    const gap = g.idx(k.ring.x0 + 2, k.ring.y0);
    g.breakWall(gap);
    g.endSiege();
    expect(g.phase).toBe(PHASE.MEND);
    g.setStructure(gap, S.WALL);
    g.resolveMend();
    expect(g.result).toBe('won');
  });

  it('wins without a last Mend when the fleet is beaten and a keep is enclosed', () => {
    const beaten = {
      'quota sunk': (g) => {
        g.sunk = CONFIG.fleet.quota - 1;
        g.sinkShip(g.ships[0]);
      },
      'last wave sailed and gone': (g) => {
        g.wavesSpawned = CONFIG.fleet.waves;
        g.ships = [];
      },
    };
    for (const beat of Object.values(beaten)) {
      const g = new Game({ seed: 19, cfg: quietCfg() });
      startOnHome(g);
      g.endArm();
      beat(g);
      g.drainEvents();
      g.endSiege();
      expect(g.result).toBe('won');
      expect(g.drainEvents().some((e) => e.type === 'phase' && e.phase === PHASE.MEND)).toBe(false);
      // The unused spare stones still score.
      expect(g.lastMend.sparePts).toBe(CONFIG.mend.spare * CONFIG.score.spareStone);
    }
  });

  it('still goes to Mend when ships remain, even with a keep enclosed', () => {
    const g = new Game({ seed: 19, cfg: quietCfg() });
    startOnHome(g);
    g.endArm();
    g.endSiege();
    expect(g.phase).toBe(PHASE.MEND);
  });

  it('troop barges land sappers who walk toward keeps and are trapped by walls', () => {
    const cfg = quietCfg();
    cfg.fleet.bargeChance = 1;
    const g = new Game({ seed: 20, cfg });
    startOnHome(g);
    g.endArm();
    run(g, 25);
    expect(g.sappers.length + g.sappersKilled).toBeGreaterThan(0);
    for (const sp of g.sappers) {
      const t = g.map.terrain[g.idx(sp.x, sp.y)];
      expect([T.LAND, T.SAND]).toContain(t);
    }
  });

  it('sappers dig through walls during Siege', () => {
    const g = new Game({ seed: 21, cfg: quietCfg() });
    const k = startOnHome(g);
    g.endArm();
    // Only the walled home keep remains a target; drop a sapper just outside its ring.
    for (const o of g.keeps) if (o !== k) o.ruined = true;
    g.sappers.push({ id: 999, x: k.ring.x0 - 1, y: k.y, stepTimer: 0, digTarget: -1, digTimer: 0, wreckTimer: 0 });
    const walls = () => g.structures.filter((s) => s === S.WALL).length;
    const before = walls();
    g.phaseTime = 100;
    run(g, 8);
    expect(walls()).toBeLessThan(before);
  });
});

describe('Phase warning pause', () => {
  const warnCfg = (secs = 3) => {
    const cfg = quietCfg();
    cfg.timers.warning = secs;
    return cfg;
  };

  it('freezes the game and blocks actions before each timed phase', () => {
    const g = new Game({ seed: 12, cfg: warnCfg() });
    startOnHome(g);
    expect(g.phase).toBe(PHASE.ARM);
    expect(g.warning).toBe(true);
    const ev = g.drainEvents();
    expect(ev.find((e) => e.type === 'phase')).toMatchObject({ phase: PHASE.ARM, warning: 3 });
    expect(ev.some((e) => e.type === 'phaseStart')).toBe(false);
    // Nothing can be placed, and Enter can't skip ahead, while the warning runs.
    placeAll(g);
    expect(g.emplacements.length).toBe(0);
    g.endArm();
    expect(g.phase).toBe(PHASE.ARM);
    run(g, 2.5);
    expect(g.warning).toBe(true);
    expect(g.phaseTime).toBe(g.phaseLength); // phase clock hasn't started
    run(g, 0.6);
    expect(g.warning).toBe(false);
    expect(g.drainEvents().some((e) => e.type === 'phaseStart' && e.phase === PHASE.ARM)).toBe(true);
    placeAll(g);
    expect(g.emplacements.length).toBe(3);
  });

  it('pauses before Siege, Mend and the next Arm', () => {
    const g = new Game({ seed: 12, cfg: warnCfg(2) });
    startOnHome(g);
    run(g, 2.1);
    placeAll(g);
    run(g, 1);
    expect(g.phase).toBe(PHASE.SIEGE);
    expect(g.warning).toBe(true);
    const ships = g.ships.map((s) => [s.x, s.y]);
    run(g, 1.5);
    expect(g.ships.map((s) => [s.x, s.y])).toEqual(ships); // fleet holds still
    expect(g.fire(g.ships[0].x, g.ships[0].y)).toBe(false);
    run(g, 0.6 + g.cfg.timers.siege + 0.2);
    expect(g.phase).toBe(PHASE.MEND);
    expect(g.warning).toBe(true);
    expect(g.canPlacePiece(g.piece.cells, 0, 0)).toBe(false);
    run(g, 2.1 + g.phaseLength + 0.2);
    expect(g.phase).toBe(PHASE.ARM);
    expect(g.warning).toBe(true);
  });

  it('can be turned off with a zero warning', () => {
    const g = new Game({ seed: 12, cfg: warnCfg(0) });
    startOnHome(g);
    expect(g.warning).toBe(false);
    expect(g.drainEvents().some((e) => e.type === 'phaseStart')).toBe(true);
  });
});
