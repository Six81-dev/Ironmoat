import { describe, it, expect } from 'vitest';
import { Game, PHASE } from '../src/game.js';
import { makeHeightField, WATER_Y } from '../src/render/terrain.js';
import { makeSight } from '../src/cinema/sight.js';
import { arrivalFilm, wallsFilm, sappersShot, withFlagship, victoryShot, fallenFilm, wayHome } from '../src/cinema/moments.js';
import { bannersFilm } from '../src/cinema/shots.js';
import { Cinema } from '../src/cinema/cinema.js';

const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);
const times = Array.from({ length: 13 }, (_, i) => i / 12);

function setup(seed, stage, choose = true) {
  const game = new Game({ seed, stage });
  const heightAt = makeHeightField(game.map, game.w, game.h, seed).heightAt;
  if (choose) {
    const k = game.keeps[seed % game.keeps.length];
    game.chooseKeep(k.x, k.y);
  }
  return { game, heightAt, sight: makeSight(game, heightAt) };
}

function inTheOpen(shot, sight) {
  for (const t of times) {
    const c = shot.at(t);
    expect([...c.pos, ...c.target, c.fov, c.focus].every(Number.isFinite)).toBe(true);
    expect(sight.room(c.pos, 0.2)).toBe(true);
  }
}

describe('big moments', () => {
  it('flies in from the sea and over the walls without hitting anything', () => {
    for (const seed of SEEDS) {
      for (const short of [false, true]) {
        const s = setup(seed, (seed % 6) + 1, false);
        const [shot] = arrivalFilm({ ...s, short }).shots;
        inTheOpen(shot, s.sight);
        if (!short) expect(shot.at(0).pos[2]).toBeLessThan(-15);
      }
      const s = setup(seed, 1);
      for (const wide of [1, 1.3]) inTheOpen(wallsFilm({ ...s, wide }).shots[0], s.sight);
    }
  });

  it('frames sappers wherever they stand', () => {
    for (const seed of SEEDS) {
      const s = setup(seed, 2);
      expect(sappersShot(s)).toBe(null);
      for (const site of s.game.map.landingSites) {
        s.game.sappers = [{ id: 1, x: site.x, y: site.y }];
        inTheOpen(sappersShot(s), s.sight);
      }
    }
  });

  it('gives the flagship her own shot after the banners', () => {
    let seen = 0;
    for (const seed of SEEDS) {
      const s = setup(seed, 6);
      if (!s.game.spawnShip('flagship')) continue;
      seen++;
      const o = { ...s, take: 0, wide: 1 };
      const film = withFlagship(bannersFilm(o), o);
      expect(film.shots.at(-1).caption.part).toBe('flagship');
      expect(film.cues[0].at).toBe(film.tallySecs);
      inTheOpen(film.shots.at(-1), s.sight);
      expect(withFlagship(bannersFilm({ ...o, short: true }), { ...o, short: true }).shots).toHaveLength(1);
    }
    expect(seen).toBeGreaterThan(6);
  });

  it('sends the survivors home over open water, and the game stays as it was', () => {
    for (const seed of SEEDS) {
      const s = setup(seed, 3);
      s.game.spawnWave();
      const before = JSON.stringify(s.game.ships);
      const home = wayHome(s.game, s.heightAt);
      for (let t = 0; t <= 6; t += 0.5) for (const ship of home(t)) expect(s.heightAt(ship.x, ship.y)).toBeLessThan(WATER_Y);
      const out = home(6);
      expect(out.reduce((a, x) => a + x.y, 0)).toBeLessThan(s.game.ships.reduce((a, x) => a + x.y, 0));
      expect(JSON.stringify(s.game.ships)).toBe(before);
    }
  });

  it('ends an era in open air, won or lost', () => {
    for (const seed of SEEDS)
      for (const [take, wide] of [[0, 1], [1, 1.3]]) {
        const s = setup(seed, (seed % 6) + 1);
        s.game.updateHeld();
        inTheOpen(victoryShot({ ...s, take, wide }), s.sight);
        const film = fallenFilm({ ...s, take, wide });
        inTheOpen(film.shots[0], s.sight);
        expect(film.smoke.length).toBeGreaterThan(0);
      }
  });
});

describe('Cinema and the big moments', () => {
  const stub = () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => ((o[k] = v), true) });
  const make = (s, mode = 'full') => {
    const cinema = new Cinema({ view: Object.assign(stub(), { heightAt: s.heightAt, camera: { aspect: 1.6 } }), ui: stub(), sound: stub(), mode });
    cinema.setGame(s.game);
    return cinema;
  };
  const parts = (c) => c.film.shots.map((x) => x.caption?.part);

  it('opens a stage from the sea, then raises the walls once', () => {
    const s = setup(3, 1, false);
    const off = make(s, 'off');
    off.arrive();
    expect(off.playing).toBe(false);
    const c = make(s);
    c.arrive();
    expect(parts(c)).toEqual(['arrival']);
    c.skip();
    c.update(0.05);
    const k = s.game.keeps[0];
    s.game.chooseKeep(k.x, k.y);
    expect(c.intercept(s.game.drainEvents()).map((e) => e.type)).toEqual(['homeChosen']);
    expect(parts(c)).toEqual(['walls']);
  });

  it('sounds the horn as the flagship comes up, and shows her once', () => {
    const s = setup(4, 6);
    s.game.lastMend = { keepPts: 0 };
    s.game.updateHeld();
    s.game.spawnShip('flagship');
    s.game.flagshipSpawned = true;
    const c = make(s);
    const heard = [];
    c.sound.handleEvents = (e) => heard.push([c.time, ...e.map((x) => x.type)]);
    const batch = () => [{ type: 'flagship' }, { type: 'wave' }, { type: 'phase', phase: PHASE.ARM }];
    expect(c.intercept(batch()).map((e) => e.type)).toEqual(['wave']);
    expect(parts(c).at(-1)).toBe('flagship');
    while (c.playing) c.update(0.1);
    expect(heard).toHaveLength(1);
    expect(heard[0][0]).toBeCloseTo(5, 0);
    c.intercept(batch());
    expect(parts(c)).not.toContain('flagship');
  });
});
