import { describe, it, expect } from 'vitest';
import { Game, PHASE } from '../src/game.js';
import { makeHeightField } from '../src/render/terrain.js';
import { makeSight } from '../src/cinema/sight.js';
import { Recorder, bestShot, worstBreach } from '../src/cinema/recorder.js';
import { makeClock, replayFilm } from '../src/cinema/replay.js';
import { Cinema } from '../src/cinema/cinema.js';

// Plays one Siege as main.js does, recording each step. `aim` fires at the
// nearest ship whenever a weapon is ready.
function siege(seed, stage, { aim = true, truth = null } = {}) {
  const game = new Game({ seed, stage });
  const rec = new Recorder();
  const keep = game.keeps[seed % game.keeps.length];
  game.chooseKeep(keep.x, keep.y);
  const step = () => {
    game.update(0.05);
    rec.step(game, 0.05);
    truth?.push({ time: rec.time, warning: game.warning, phase: game.phase, ships: game.ships.map((s) => ({ ...s })), structures: game.structures.slice() });
    game.drainEvents();
  };
  while (game.warning) step();
  for (let y = 0; y < game.h; y++) for (let x = 0; x < game.w; x++) game.placeEmplacement(x, y);
  while (game.phase === PHASE.ARM) step();
  while (game.phase === PHASE.SIEGE) {
    if (aim && !game.warning && game.readyCount()) {
      const e = game.emplacements[0];
      const s = game.ships.filter((x) => !x.sinking).sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))[0];
      if (s) game.fire(s.x + s.hx * s.speed * 1.4, s.y + s.hy * s.speed * 1.4);
    }
    step();
  }
  const heightAt = makeHeightField(game.map, game.w, game.h, seed).heightAt;
  return { game, rec, heightAt };
}

const every = (secs) => Array.from({ length: Math.ceil(secs / 0.1) + 1 }, (_, i) => Math.min(secs, i * 0.1));

describe('Siege recording', () => {
  it('gives back ships and walls as they were', () => {
    const truth = [];
    const { rec } = siege(4, 1, { truth });
    const during = truth.filter((f) => f.phase === PHASE.SIEGE && !f.warning && f.time > 0);
    expect(during.length).toBeGreaterThan(100);
    for (const f of during.filter((_, i) => i % 20 === 0)) {
      const shown = rec.at(f.time);
      for (const s of f.ships.filter((x) => !x.sinking)) {
        const r = shown.ships.find((x) => x.id === s.id);
        expect(Math.hypot(r.x - s.x, r.y - s.y)).toBeLessThan(0.1);
      }
      expect([...shown.structures]).toEqual([...f.structures]);
    }
  });

  it('holds its own copies, so the replay never touches the game', () => {
    const { game, rec } = siege(4, 1);
    const snap = () => JSON.stringify([game.ships, game.projectiles, [...game.structures], game.score, game.events]);
    const before = snap();
    for (const t of every(rec.time)) rec.at(t);
    expect(snap()).toBe(before);
    expect(rec.at(1).ships).not.toBe(game.ships);
    expect(rec.at(1).w).toBe(game.w);
  });

  it('starts over with each Siege', () => {
    const { game, rec } = siege(4, 1);
    const n = rec.frames.length;
    rec.step(game, 0.05);
    expect(rec.frames.length).toBe(n);
    game.round++;
    game.phase = PHASE.SIEGE;
    game.warnLeft = 1;
    rec.step(game, 0.05);
    expect(rec.frames.length).toBe(0);
    expect(rec.done).toBe(false);
  });
});

describe('shot of the round', () => {
  const rec = (...shots) => ({ shots: new Map(shots.map(([owner, ...effects], id) => [id, { id, p: { owner, x0: 0, y0: 0, x1: 0, y1: 8 }, effects }])) });
  const sink = (ship, points) => ({ type: 'sink', ship, points });

  it('prefers sinkings, bigger ships and more of them', () => {
    expect(bestShot(rec(['player', sink('skiff', 200)], ['player', { type: 'shipHit' }])).id).toBe(0);
    expect(bestShot(rec(['player', sink('galley', 500)], ['player', sink('skiff', 200)])).id).toBe(0);
    expect(bestShot(rec(['player', sink('galley', 500)], ['player', sink('skiff', 200), sink('skiff', 200)])).id).toBe(1);
    expect(bestShot(rec(['player', sink('flagship', 1200)], ['player', sink('skiff', 200), sink('skiff', 200)])).id).toBe(0);
  });

  it('shows the enemy when nothing was sunk, and nothing when nobody hit', () => {
    expect(bestShot(rec(['player', { type: 'shipHit' }], ['enemy', { type: 'wallBroken' }])).id).toBe(1);
    expect(bestShot(rec(['player', { type: 'shipHit' }], ['enemy', { type: 'impact' }])).id).toBe(0);
    expect(bestShot(rec(['player', { type: 'impact' }], ['enemy']))).toBe(null);
  });

  it('finds the widest gap that is still open', () => {
    const { game } = siege(4, 1, { aim: false });
    const walls = [];
    game.structures.forEach((s, i) => s === 1 && walls.push([i % game.w, Math.floor(i / game.w)]));
    const far = walls[walls.length - 1];
    const events = [walls[0], walls[1], far].map(([x, y]) => ({ e: { type: 'wallBroken', x: x + 0.5, y: y + 0.5 } }));
    expect(worstBreach({ events, game })).toBe(null);
    for (const [x, y] of [walls[0], walls[1], far]) game.structures[game.idx(x, y)] = 0;
    expect(worstBreach({ events, game })).toMatchObject({ tiles: 2, total: 3 });
  });
});

describe('replay film', () => {
  it('runs its clock forwards and lands the shot on time', () => {
    const clock = makeClock([[0, 1], [2, 2.6], [3, 2.9], [3.6, 3.05], [5, 4.4]]);
    let last = -Infinity;
    for (const t of every(5)) {
      expect(clock(t)).toBeGreaterThan(last);
      last = clock(t);
    }
    expect(clock(3)).toBeCloseTo(2.9);
  });

  it('keeps every camera in open air, on any map, era and take', () => {
    let replays = 0;
    let enemy = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { game, rec, heightAt } = siege(seed, (seed % 6) + 1, { aim: seed % 3 > 0 });
      for (const [take, short, wide] of [[0, false, 1], [1, false, 1.3], [0, true, 1]]) {
        const film = replayFilm({ game, rec, heightAt, take, short, wide });
        if (!film) continue;
        const secs = film.shots.reduce((a, s) => a + s.secs, 0);
        expect(secs).toBeLessThanOrEqual(short ? 2.001 : 7.001);
        const { replay } = film;
        if (replay) replays++;
        for (const part of replay || []) {
          if (rec.shots.get(part.shot).p.owner === 'enemy') enemy++;
          expect(part.clock(part.hitAt)).toBeCloseTo(rec.shots.get(part.shot).land);
        }
        let from = 0;
        for (const shot of film.shots) {
          for (const k of every(1)) {
            const c = shot.at(k);
            expect([...c.pos, ...c.target, c.fov, c.focus].every(Number.isFinite)).toBe(true);
            const part = replay?.find((r) => from < r.until - 1e-6);
            const now = part ? rec.at(part.clock(from + k * shot.secs)) : game;
            expect(makeSight(now, heightAt).room(c.pos, 0.15)).toBe(true);
          }
          from += shot.secs;
        }
      }
    }
    expect(replays).toBeGreaterThan(20);
    expect(enemy).toBeGreaterThan(0);
  });

  const stub = () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => ((o[k] = v), true) });
  const cinemaFor = ({ game, rec, heightAt }) => {
    const view = stub();
    const seen = [];
    const heard = [];
    Object.assign(view, { heightAt, camera: { aspect: 1.6 }, handleEvents: (e) => seen.push(...e) });
    const sound = stub();
    sound.replay = (past) => heard.push(...past);
    const cinema = new Cinema({ view, ui: stub(), sound });
    cinema.setGame(game);
    cinema.recorder = rec;
    return { cinema, seen };
  };

  it('plays the moment once, slowed down as it lands, and leaves the game alone', () => {
    const s = siege(4, 1);
    const { cinema, seen } = cinemaFor(s);
    const snap = () => JSON.stringify([s.game.ships, s.game.score, s.game.phaseTime, [...s.game.structures]]);
    const before = snap();
    expect(cinema.intercept([{ type: 'phase', phase: PHASE.MEND }])).toEqual([]);
    const { hitAt, shot } = cinema.film.replay[0];
    let slowest = 1;
    while (cinema.playing) {
      cinema.update(0.05);
      if (cinema.playing && Math.abs(cinema.time - hitAt) < 0.3) slowest = Math.min(slowest, cinema.rate);
    }
    expect(slowest).toBeLessThan(0.4);
    expect(cinema.rate).toBe(1);
    expect(seen.filter((e) => e.type === 'impact' && e.shot === shot)).toHaveLength(1);
    expect(seen.some((e) => e.type === 'sink')).toBe(true);
    expect(snap()).toBe(before);
    s.game.result = 'won';
    cinema.intercept([{ type: 'phase', phase: PHASE.OVER }]);
    expect(cinema.film.shots.map((x) => x.caption.part)).toEqual(['won']);
  });

  it('shows the flagship going down twice, from two sides', () => {
    const s = siege(4, 1);
    const hero = bestShot(s.rec);
    hero.effects.find((e) => e.type === 'sink').ship = 'flagship';
    const film = replayFilm(s);
    expect(film.replay).toHaveLength(2);
    const angle = (shot) => {
      const c = shot.at(0.5);
      return Math.atan2(c.pos[2] - c.target[2], c.pos[0] - c.target[0]);
    };
    expect(Math.abs(Math.sin((angle(film.shots[1]) - angle(film.shots[2])) / 2))).toBeGreaterThan(0.2);
    const { cinema, seen } = cinemaFor(s);
    cinema.intercept([{ type: 'phase', phase: PHASE.MEND }]);
    while (cinema.playing) cinema.update(0.05);
    expect(seen.filter((e) => e.type === 'impact' && e.shot === hero.id)).toHaveLength(2);
  });

  it('ends a stage won in its Siege on the winning shot and a victory lap', () => {
    const s = siege(4, 1);
    const { cinema } = cinemaFor(s);
    const heard = [];
    cinema.sound.handleEvents = (e) => heard.push(...e.map((x) => x.type));
    s.game.result = 'won';
    cinema.intercept([{ type: 'phase', phase: PHASE.OVER }, { type: 'gameOver' }, { type: 'after' }]);
    expect(cinema.film.shots.map((x) => x.caption.part)).toEqual(['shot', 'shot', 'won']);
    cinema.update(1);
    expect(heard).toEqual([]);
    cinema.skip();
    expect(cinema.update(0.05).map((e) => e.type)).toEqual(['after']);
    expect(heard).toEqual(['phase', 'gameOver']);
  });
});
