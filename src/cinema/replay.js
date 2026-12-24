import { WATER_Y } from '../render/terrain.js';
import { flightPoint } from '../render/flight.js';
import { makeSight } from './sight.js';
import { cut, ease, lerp, mix, unit, firstClear } from './shots.js';
import { bestShot, worstBreach } from './recorder.js';
import { sappersShot, victoryShot } from './moments.js';

// The shot of the round: the best hit of the Siege from its recording. The
// camera rides the shot out, cuts to the target as time slows, and stays
// while the ship goes down; then it drifts over the worst breach as it is
// now. Shots are timed in film seconds, and `clock` says which moment of the
// Siege each shows.

const RIDE = 2; // film seconds on the shot's shoulder
const SLOW = 1; // from the cut until it lands
const BREACH = 2;
const AGAIN = 3.4; // the flagship's end, seen once more from another side

// A smooth clock through [film seconds, Siege seconds] points, never running
// backwards (monotone cubic, Fritsch-Carlson).
export function makeClock(points) {
  const n = points.length;
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
  const m = [d[0]];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  m.push(d[n - 2]);
  return (t) => {
    let i = 0;
    while (i < n - 2 && t > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0];
    const k = Math.min(1, Math.max(0, (t - points[i][0]) / h));
    const k2 = k * k;
    const k3 = k2 * k;
    return (
      (2 * k3 - 3 * k2 + 1) * points[i][1] + (k3 - 2 * k2 + k) * h * m[i] + (3 * k2 - 2 * k3) * points[i + 1][1] + (k3 - k2) * h * m[i + 1]
    );
  };
}

// `sappers` shows those ashore in place of the gap in the walls. `won` leaves
// out both and ends on a victory lap.
export function replayFilm({ game, rec, heightAt, take = 0, short = false, wide = 1, sappers = false, won = false }) {
  const hero = rec.frames.length ? bestShot(rec) : null;
  const now = { game, sight: makeSight(game, heightAt), heightAt, take, short, wide };
  const ashore = sappers && !won && !short && sappersShot(now);
  const gap = !won && !short && !ashore ? worstBreach(rec, game) : null;
  const breach = ashore || (gap && breachShot({ game, heightAt, gap, take, wide }));
  // In a short film a win is worth more than the shot that won it.
  if (won && (short || !hero)) return { kind: 'moment', shots: [victoryShot(now)], ...won };
  if (!hero) return breach ? { kind: 'replay', shots: [breach], replay: [] } : null;

  const land = hero.land;
  const boss = !short && hero.effects.some((e) => e.type === 'sink' && e.ship === 'flagship');
  const total = short ? 2 : breach || won || boss ? 5 : 5.6;
  const cutAt = short ? 0 : RIDE;
  const hitAt = short ? 0.8 : RIDE + SLOW;
  const clock = makeClock(
    short
      ? [[0, land - 0.35], [hitAt, land], [1.2, land + 0.15], [total, land + 0.9]]
      : [[0, hero.fired - 0.2], [RIDE, land - 0.3], [hitAt, land], [hitAt + 0.6, land + 0.15], [total, land + 1.5 + (total - 5) * 0.8]],
  );
  const setup = { rec, hero, heightAt, clock, take, wide, sight: makeSight(rec.at(land), heightAt) };
  const caption = describe(rec, hero);
  const shots = [];
  if (!short) shots.push({ ...rideShot(setup), secs: RIDE, caption });
  shots.push({ ...hitShot({ ...setup, from: cutAt, secs: total - cutAt }), secs: total - cutAt, caption });
  const replay = [{ rec, clock, from: 0, until: total, hitAt, shot: hero.id }];
  if (boss) {
    const again = makeClock([[0, land - 0.2], [0.8, land], [1.6, land + 0.2], [AGAIN, land + 2.3]]);
    shots.push({ ...hitShot({ ...setup, clock: again, from: 0, secs: AGAIN, second: true }), secs: AGAIN, caption });
    replay.push({ rec, clock: (t) => again(t - total), from: total, until: total + AGAIN, hitAt: total + 0.8, shot: hero.id });
  }
  if (breach) shots.push(breach);
  if (!won) return { kind: 'replay', shots, replay };
  const lap = shots.reduce((a, s) => a + s.secs, 0);
  shots.push(victoryShot(now));
  return { kind: 'replay', shots, replay, ...won, cues: won.cues?.map((c) => ({ ...c, at: lap })) };
}

// What the caption needs to know about the shot.
function describe(rec, hero) {
  const of = (type) => hero.effects.filter((e) => e.type === type);
  return {
    part: 'shot',
    owner: hero.p.owner,
    power: !!hero.p.power,
    sunk: of('sink').map((e) => e.boss || e.ship),
    hit: of('shipHit').length,
    weaponLost: of('emplLost').length > 0,
    wall: of('wallBroken').length > 0,
    tiles: Math.round(Math.hypot(hero.p.x1 - hero.p.x0, hero.p.y1 - hero.p.y0)),
  };
}

// Just behind the shot and above it, all the way out.
function rideShot({ rec, hero, heightAt, clock, take, sight }) {
  const [ux, uz] = unit(hero.p.x1 - hero.p.x0, hero.p.y1 - hero.p.y0);
  const along = (t) => {
    const time = clock(t * RIDE);
    const p = rec.shotAt(hero.id, time);
    const k = Math.min(1, Math.max(0, p.t / p.dur));
    return { p, k, at: flightPoint(p, k, rec.game, heightAt) };
  };
  const make = (side, lift, back) => ({
    at: (t) => {
      const { p, k, at } = along(t);
      const rest = (1 - k) ** 2;
      const b = back + rest * 0.8;
      const o = side * (0.7 + rest * 0.5);
      const pos = [at[0] - ux * b - uz * o, at[1] + 0.6 + lift * rest, at[2] - uz * b + ux * o];
      const end = [p.x1, 0.4, p.y1];
      return cut(pos, mix(at, end, 0.14 + 0.24 * k), 50 - 6 * k, at, 0.35);
    },
  });
  const flip = take % 2 ? -1 : 1;
  const candidates = [];
  for (const lift of [0.5, 1.2, 2, 3])
    for (const side of [flip, -flip])
      for (const back of [3, 2.3]) candidates.push(() => ({ shot: make(side, lift, back), subject: (t) => along(t).at }));
  return firstClear(sight, candidates) || make(flip, 4.5, 2.6);
}

// Low and side on to the target as the shot comes in, closing slowly.
function hitShot({ rec, hero, heightAt, clock, take, wide, sight, from, secs, second = false }) {
  const p = hero.p;
  const [ux, uz] = unit(p.x1 - p.x0, p.y1 - p.y0);
  const ground = rec.at(hero.land);
  const struck = hero.effects.find((e) => e.type === 'sink') || hero.effects.find((e) => e.type === 'shipHit');
  const ship = struck && ground.ships.find((s) => s.id === struck.id);
  const x = ship ? ship.x : p.x1;
  const z = ship ? ship.y : p.y1;
  const y = ship ? WATER_Y : heightAt(x, z);
  const big = ship && ship.type === 'flagship' ? 2 : 1;
  const flip = (take % 2 ? -1 : 1) * (second ? -1 : 1);
  const others = ground.ships.filter((s) => s !== ship);
  // Other ships must not fill the lens or cross in front of the target.
  const openWater = (shot) => {
    const { pos } = shot.at(0.5);
    const len = Math.hypot(x - pos[0], z - pos[2]);
    return others.every((s) => {
      const k = Math.min(0.75, Math.max(0, ((s.x - pos[0]) * (x - pos[0]) + (s.y - pos[2]) * (z - pos[2])) / (len * len)));
      const line = pos[1] + (y + 0.6 - pos[1]) * k;
      return line > 2.6 || Math.hypot(pos[0] + (x - pos[0]) * k - s.x, pos[2] + (z - pos[2]) * k - s.y) > 1.5;
    });
  };
  const make = (turn, reach, h) => ({
    at: (t) => {
      const k = ease(t);
      const film = from + t * secs;
      const a = turn + flip * (0.16 - 0.32 * k);
      const r = (reach - k * 0.7) * big * wide;
      const dx = ux * Math.cos(a) - uz * Math.sin(a);
      const dz = uz * Math.cos(a) + ux * Math.sin(a);
      const pos = [x + dx * r, y + (h + k * 0.35) * big, z + dz * r];
      // Look up a little at first, for the shot on its way in.
      const shotNow = rec.shotAt(hero.id, Math.min(clock(film), hero.land));
      const in01 = Math.min(1, Math.max(0, shotNow.t / shotNow.dur));
      const high = Math.min(3, flightPoint(shotNow, in01, rec.game, heightAt)[1]);
      const target = [x, y + 0.6 * big + Math.max(0, high - y - 0.6) * 0.3, z];
      return cut(pos, target, 40 - k * 3, [x, y + 0.6, z], 0.3);
    },
  });
  const candidates = [];
  // Bearings from the line of flight: side on first, then further round.
  const heights = second ? [2, 2.8, 3.8] : ship ? [1, 1.7, 2.6] : [1.8, 2.6, 3.6];
  for (const h of heights)
    for (const turn of second ? [2.5, 2, 0.8, 1.4] : [1.35, 1.7, 1, 2.1, 2.6, 0.6])
      for (const side of [flip, -flip])
        for (const reach of [5.4, 4.5]) candidates.push(() => ({ shot: make(turn * side, reach, h), subject: () => [x, y + 0.7, z], ok: openWater }));
  return firstClear(sight, candidates) || make(2.6 * flip, 6, 6);
}

// Sideways past the gap, as the walls stand now.
function breachShot({ game, heightAt, gap, take, wide }) {
  const { x, z } = gap;
  const y = heightAt(x, z);
  const sight = makeSight(game, heightAt);
  const dir = take % 2 ? -1 : 1;
  // Look across the wall line from inside it if there is an inside.
  const keep = game.keeps.filter((k) => !k.ruined).reduce((a, b) => (Math.hypot(a.x + 1 - x, a.y + 1 - z) <= Math.hypot(b.x + 1 - x, b.y + 1 - z) ? a : b), game.keeps[0]);
  const [kx, kz] = unit(keep.x + 1 - x, keep.y + 1 - z);
  const make = (turn, reach, h) => ({
    secs: BREACH,
    caption: { part: 'breach', total: gap.total },
    at: (t) => {
      const k = ease(t);
      // Out from the keep, turned by `turn`.
      const cx = -kx * Math.cos(turn) + kz * Math.sin(turn);
      const cz = -kz * Math.cos(turn) - kx * Math.sin(turn);
      const slide = dir * (0.9 - 1.8 * k);
      const r = reach * wide;
      const pos = [x + cx * r - cz * slide, y + h - k * 0.3, z + cz * r + cx * slide];
      return cut(pos, [x - cz * slide * 0.3, y + 0.4, z + cx * slide * 0.3], 44, [x, y + 0.4, z], 0.3);
    },
  });
  const candidates = [];
  for (const h of [2.4, 3.2, 4.2])
    for (const turn of [0.5, -0.5, 1, -1, 0, 2.4, -2.4, Math.PI])
      for (const reach of [4.6, 3.8]) candidates.push(() => ({ shot: make(turn, reach, h), subject: () => [x, y + 0.4, z] }));
  return firstClear(sight, candidates) || make(0.4, 5, 7);
}
