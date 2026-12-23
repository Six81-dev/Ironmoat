import { describe, it, expect } from 'vitest';
import { Game, PHASE } from '../src/game.js';
import { makeHeightField, WATER_Y } from '../src/render/terrain.js';
import { makeSight } from '../src/cinema/sight.js';
import { fleetFilm, bannersFilm, runIns, runLeft } from '../src/cinema/shots.js';
import { Cinema } from '../src/cinema/cinema.js';
import { loadCineMode, saveCineMode } from '../src/cinema/settings.js';

// A game at the start of its first Siege or its second Arm, as a player who
// fills the front of the ring would have it.
function play(seed, stage, { until = 'siege' } = {}) {
  const game = new Game({ seed, stage });
  const keep = game.keeps[seed % game.keeps.length];
  game.chooseKeep(keep.x, keep.y);
  const step = () => game.update(0.05);
  while (game.warning) step();
  for (let y = 0; y < game.h; y++) for (let x = 0; x < game.w; x++) game.placeEmplacement(x, y);
  while (game.phase === PHASE.ARM) step();
  if (until === 'arm') while (game.phase !== PHASE.ARM && game.phase !== PHASE.OVER) step();
  const heightAt = makeHeightField(game.map, game.w, game.h, seed).heightAt;
  return { game, heightAt, sight: makeSight(game, heightAt) };
}

const times = Array.from({ length: 11 }, (_, i) => i / 10);
const finite = (c) => [...c.pos, ...c.target, c.fov, c.focus].every(Number.isFinite);

describe('film shots', () => {
  it('keeps every fleet camera above the ground, on any map, era and take', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = play(seed, (seed % 6) + 1);
      for (let take = 0; take < 3; take++) {
        const film = fleetFilm({ ...s, take });
        expect(film.shots.reduce((a, x) => a + x.secs, 0)).toBeCloseTo(5);
        for (const shot of film.shots)
          for (const t of times) {
            const c = shot.at(t);
            expect(finite(c)).toBe(true);
            expect(s.sight.room(c.pos, 0.2)).toBe(true);
          }
      }
    }
  });

  it('keeps the banners camera clear of walls and keeps', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = play(seed, 1, { until: 'arm' });
      if (s.game.phase === PHASE.OVER) continue;
      for (const wide of [1, 1.3])
        for (let take = 0; take < 2; take++) {
          const film = bannersFilm({ ...s, take, wide });
          for (const shot of film.shots) for (const t of times) expect(s.sight.room(shot.at(t).pos, 0.2)).toBe(true);
        }
    }
  });

  it('gives a newly held keep its own shot before home', () => {
    const s = play(3, 1);
    const home = s.game.keeps.find((k) => k.home);
    const prize = s.game.keeps.find((k) => !k.home);
    prize.held = true;
    const film = bannersFilm({ ...s, captured: [prize.id] });
    expect(film.shots.map((x) => x.keep)).toEqual([prize.id, home.id]);
    expect(film.raise).toBe(prize.id);
    expect(bannersFilm({ ...s, captured: [prize.id], short: true }).shots).toHaveLength(1);
  });

  it('sails ships in over open water without running into each other', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { game, heightAt } = play(seed, 4);
      const runs = runIns(game, heightAt);
      for (let t = 0; t <= 1; t += 0.1) {
        const left = runLeft(t);
        const at = game.ships.map((s) => [s.x + runs.get(s.id)[0] * left, s.y + runs.get(s.id)[1] * left]);
        at.forEach(([x, z], i) => {
          expect(heightAt(x, z)).toBeLessThan(WATER_Y);
          for (let j = 0; j < i; j++) expect(Math.hypot(x - at[j][0], z - at[j][1])).toBeGreaterThan(1.3);
        });
      }
      expect(runLeft(1)).toBe(0);
    }
  });

  it('sees walls as in the way, and open air as not', () => {
    const { game, sight } = play(2, 1);
    const k = game.keeps.find((x) => x.home);
    const row = k.ring.y0 + 0.5;
    const x = k.ring.x0 + 0.5;
    expect(sight.clear([x, 0.5, row - 2], [x, 0.5, row + 2], 0)).toBe(false);
    expect(sight.clear([x, 6, row - 2], [x, 6, row + 2], 0)).toBe(true);
  });
});

describe('Cinema', () => {
  const stub = () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => ((o[k] = v), true) });
  const setup = (mode) => {
    const s = play(5, 1);
    const view = stub();
    view.heightAt = s.heightAt;
    view.camera = { aspect: 1.6 };
    const cinema = new Cinema({ view, ui: stub(), sound: stub(), mode });
    cinema.setGame(s.game);
    return { cinema, ...s };
  };
  const batch = () => [{ type: 'wave' }, { type: 'phase', phase: PHASE.SIEGE, warning: 3 }, { type: 'after' }];

  it('holds the phase back until the film ends, then releases it once', () => {
    const { cinema } = setup('full');
    expect(cinema.intercept(batch()).map((e) => e.type)).toEqual(['wave']);
    let out = [];
    let secs = 0;
    while (cinema.playing) {
      out.push(...cinema.update(0.1));
      secs += 0.1;
    }
    expect(secs).toBeCloseTo(5, 0);
    expect(out.map((e) => e.type)).toEqual(['phase', 'after']);
    expect(cinema.update(0.1)).toEqual([]);
  });

  it('skips on request, plays shorter on Short and not at all on Off', () => {
    const full = setup('full').cinema;
    full.intercept(batch());
    full.skip();
    expect(full.update(0.05).map((e) => e.type)).toEqual(['phase', 'after']);
    const short = setup('short').cinema;
    short.intercept(batch());
    expect(short.secs).toBe(2);
    const off = setup('off').cinema;
    expect(off.intercept(batch())).toHaveLength(3);
    expect(off.playing).toBe(false);
  });

  it('leaves the game as it found it', () => {
    const { cinema, game } = setup('full');
    const snap = () => JSON.stringify([game.ships, game.score, game.phaseTime, game.warnLeft, [...game.structures], game.rng.next.length]);
    const before = snap();
    cinema.intercept(batch());
    while (cinema.playing) cinema.update(0.1);
    expect(snap()).toBe(before);
  });
});

describe('Cinematics setting', () => {
  it('remembers a choice and starts Off where motion is reduced', () => {
    const data = new Map();
    const store = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
    const calm = { matchMedia: () => ({ matches: true }) };
    expect(loadCineMode({}, store)).toBe('full');
    expect(loadCineMode(calm, store)).toBe('off');
    saveCineMode('short', store);
    expect(loadCineMode(calm, store)).toBe('short');
  });
});
