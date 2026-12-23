import { describe, it, expect } from 'vitest';
import { CONFIG } from '../src/config.js';
import { Game } from '../src/game.js';
import { planWeather, forecast, shine, shipSeen, CLEAR, STORM, NIGHT } from '../src/weather.js';
import { loadFlashes, saveFlashes } from '../src/flashes.js';
import { weatherNote, phaseBanner } from '../src/ui.js';
import { weatherLight, eraLight } from '../src/render/environment.js';
import { Recorder } from '../src/cinema/recorder.js';

const SEEDS = Array.from({ length: 60 }, (_, i) => 1000 + i * 77);
const WIND = { x: 0.8, y: 0.3, strong: true };

// A game whose first round has the weather asked for, taken to its Siege with
// only the ships asked for. The ships hold their fire.
function siege(kind, { stage = 1, ships = [], arm = false } = {}) {
  const cfg = structuredClone(CONFIG);
  for (const spec of Object.values(cfg.ships)) if (spec.fireMin !== undefined) Object.assign(spec, { fireMin: 999, fireMax: 999, firstShot: [999, 999] });
  cfg.fleet.bosses = false;
  cfg.fleet.bargeChance = 0;
  cfg.timers.warning = 0;
  for (const era of cfg.eras) era.armouredChance = 0;
  const g = new Game({ seed: 21, stage, cfg });
  g.weather.plan = kind === CLEAR ? [] : [{ round: 1, kind, wind: kind === STORM ? WIND : null }];
  const home = [...g.keeps].sort((a, b) => a.y - b.y)[0];
  g.chooseKeep(home.x, home.y);
  if (arm) return g;
  for (let y = 0; y < g.h - 1; y++) for (let x = 0; x < g.w - 1; x++) if (g.armLeft > 0 && g.canPlaceEmplacement(x, y)) g.placeEmplacement(x, y);
  g.endArm();
  g.ships = [];
  for (const [type, x, y] of ships) Object.assign(g.spawnShip(type), { x, y, speed: 0, turnTimer: 99 });
  g.drainEvents();
  return g;
}

describe('The forecast', () => {
  it('keeps round 1 clear, gives early eras one special round and later eras up to two', () => {
    let twos = 0;
    for (const seed of SEEDS) {
      for (let stage = 1; stage <= 6; stage++) {
        const plan = planWeather(CONFIG, seed, stage);
        expect(plan.length).toBeGreaterThanOrEqual(1);
        expect(plan.length).toBeLessThanOrEqual(stage < 3 ? 1 : 2);
        expect(plan.every((p) => p.round >= 2)).toBe(true);
        expect(new Set(plan.map((p) => p.round)).size).toBe(plan.length);
        expect(new Set(plan.map((p) => p.kind)).size).toBe(plan.length);
        for (const p of plan) expect(!!p.wind).toBe(p.kind === STORM);
        if (plan.length === 2) twos++;
      }
    }
    expect(twos).toBeGreaterThan(0);
  });

  it('is the same again for the same map, and can be turned off', () => {
    expect(planWeather(CONFIG, 5, 4)).toEqual(planWeather(CONFIG, 5, 4));
    expect(planWeather({ ...CONFIG, weather: { ...CONFIG.weather, on: false } }, 5, 4)).toEqual([]);
  });

  it('is told before Arm and during the Mend before it', () => {
    const g = siege(STORM, { arm: true });
    expect(weatherNote(g)).toBe('Forecast: storm · strong wind');
    expect(phaseBanner('arm', g).sub).toMatch(/wind/);
    const night = siege(NIGHT, { arm: true });
    expect(phaseBanner('arm', night).sub).toMatch(/Night siege/);
    const calm = siege(CLEAR, { arm: true });
    expect(weatherNote(calm)).toBe('');
    const s = siege(CLEAR);
    s.weather.plan = [{ round: 2, kind: NIGHT, wind: null }];
    s.endSiege();
    expect(weatherNote(s)).toBe('Next round: night siege');
    expect(forecast(s, 2).kind).toBe(NIGHT);
  });
});

describe('A storm', () => {
  it('carries a shot downwind, to just where the aim marker says', () => {
    const g = siege(STORM);
    const mark = g.aimLanding(20, 3);
    expect(mark.x).toBeGreaterThan(20.3);
    expect(g.fire(20, 3)).toBeTruthy();
    const p = g.projectiles.find((q) => q.owner === 'player');
    expect(p.x1).toBeCloseTo(mark.x);
    expect(p.y1).toBeCloseTo(mark.y);
  });

  it('leaves shots alone in clear weather', () => {
    const g = siege(CLEAR);
    expect(g.aimLanding(20, 3)).toEqual({ x: 20, y: 3 });
  });

  it('does not push guided missiles, but they must lock from closer', () => {
    const g = siege(STORM, { stage: 6 });
    expect(g.weapon.homing).toBeTruthy();
    expect(g.aimLanding(20, 3)).toEqual({ x: 20, y: 3 });
    expect(weatherNote(g)).toMatch(/shorter missile lock/);
    // A ship just inside the clear-weather range, and out of it in a storm.
    const near = (kind) => {
      const q = siege(kind, { stage: 6, ships: [['skiff', 20, 3]] });
      return q.lockTarget(20 + q.weapon.lockRadius * 0.8, 3);
    };
    expect(near(CLEAR)).toBeTruthy();
    expect(near(STORM)).toBeFalsy();
  });

  it('slows the ships', () => {
    expect(siege(STORM).shipPace).toBeLessThan(1);
    expect(siege(NIGHT).shipPace).toBe(1);
  });

  it('sends lightning now and then, which can hurt a ship but earns no charge', () => {
    const g = siege(STORM, { ships: [['galley', 10, 2], ['galley', 20, 2]] });
    g.weather.rng.chance = () => true;
    const seen = [];
    for (let t = 0; t < 15; t += 0.05) {
      g.update(0.05);
      seen.push(...g.drainEvents());
    }
    const bolts = seen.filter((e) => e.type === 'lightning');
    expect(bolts.length).toBeGreaterThanOrEqual(1);
    expect(bolts.length).toBeLessThanOrEqual(3);
    expect(seen.some((e) => e.type === 'shipHit' && e.id === bolts[0].ship)).toBe(true);
    expect(g.power.charge).toBe(0);
  });
});

describe('A night siege', () => {
  it('hides ships far out, never those near the shore', () => {
    const g = siege(NIGHT, { ships: [['skiff', 10, 0.5]] });
    const s = g.ships[0];
    const all = [];
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.waterAt(x + 0.5, y + 0.5)) all.push(shipSeen(g, Object.assign(s, { x: x + 0.5, y: y + 0.5 })));
    expect(Math.min(...all)).toBeLessThan(0.3);
    expect(Math.max(...all)).toBe(1);
  });

  it('shows a dark ship by the light of a burst, for a while', () => {
    const g = siege(NIGHT, { ships: [['skiff', 10, 0.5]] });
    const s = g.ships[0];
    g.weather.offshore = new Float32Array(g.w * g.h).fill(99);
    expect(shipSeen(g, s)).toBe(0);
    shine(g, s.x + 1, s.y, 4.5, 1);
    expect(shipSeen(g, s)).toBe(1);
    for (let t = 0; t < 1.2; t += 0.05) g.update(0.05);
    expect(shipSeen(g, s)).toBe(0);
    s.hits = 1;
    expect(shipSeen(g, s)).toBe(CONFIG.weather.night.damaged);
  });

  it('hides nothing by day', () => {
    const g = siege(CLEAR, { ships: [['skiff', 10, 0.5]] });
    expect(shipSeen(g, g.ships[0])).toBe(1);
  });
});

describe('How the weather looks', () => {
  it('leaves clear rounds with the light of their era', () => {
    for (let stage = 1; stage <= 6; stage++) {
      const L = eraLight(stage);
      const W = weatherLight(L, 0, 0);
      expect(W.sunI).toBe(L.sunI);
      expect(W.sun.getHex()).toBe(L.sun);
    }
  });

  it('is the Siege weather in a replay', () => {
    const g = siege(NIGHT, { ships: [['skiff', 10, 2]] });
    const r = new Recorder();
    for (let t = 0; t < 1; t += 0.05) {
      g.update(0.05);
      r.step(g, 0.05);
    }
    const stand = r.at(0.5);
    expect(stand.replaying).toBe(true);
    expect(stand.sky.kind).toBe(NIGHT);
  });

  it('remembers the flashes setting, and starts off where motion is reduced', () => {
    const kept = {};
    const store = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
    const still = { matchMedia: () => ({ matches: true }) };
    expect(loadFlashes({}, store)).toBe(true);
    expect(loadFlashes(still, store)).toBe(false);
    saveFlashes(true, store);
    expect(loadFlashes(still, store)).toBe(true);
    saveFlashes(false, store);
    expect(loadFlashes({}, store)).toBe(false);
  });
});
