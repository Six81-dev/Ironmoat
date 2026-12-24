import { cut, ease, lerp, mix } from '../cinema/shots.js';
import { makeClock } from '../cinema/replay.js';
import { at } from './stage.js';

// The script of the opening. Scenes follow one another on the bar lines of
// public/music/opening.mp3. A scene has:
//   stage, sky, ships   what it opens on (see Stage.reset)
//   set(st)             schedules its shots and moments, in seconds
//   shots               [from beat, camera(t 0..1, st, wide)], in order
//   clock(secs)         film time to scene time, where it is not one to one
// `st.game.ships` are in the order of `ships`.

export const BEAT = 2.1817 / 4;
const beat = (n) => n * BEAT;
const T01 = (t) => Math.min(1, Math.max(0, t));

// From one place to another, looking from one to another.
const move = (p0, p1, l0, l1, fov, blur = 0.2, how = ease) => (t) => {
  const k = how(t);
  return cut(mix(p0, p1, k), mix(l0, l1, k), Array.isArray(fov) ? lerp(fov[0], fov[1], k) : fov, undefined, blur);
};

// The shots that carry one age into the next: the same flight in both, so a
// stone in one is a ball in the other at the very same place in the sky.
const LINKS = {
  1: { to: [0.4, 12.6], dur: 3.1, apex: 6.5 },
  2: { to: [-0.6, 12.4], dur: 1.9, apex: 2.2 },
  5: { to: [0.6, 12.8], dur: 2.0, apex: 2.6 },
};
const LINK_SECS = 0.75; // in the air before the change of age

// `n` ends an age at `end` seconds with its link in the air.
const leave = (st, n, end) => {
  const shot = st.shoot({ gun: 1, ...LINKS[n], land: end - LINK_SECS + LINKS[n].dur });
  st.cue(end - LINK_SECS, () => (st.link = shot));
};
// Its last moments, once the shot is clear of the walls.
const LEAVE = 8 - 0.45 / BEAT;
// The next age opens with it already flying.
const arrive = (st, n, then) => (st.link = st.shoot({ gun: 1, ...LINKS[n], land: LINKS[n].dur - LINK_SECS, then }));

// On the shoulder of the link, looking where it goes.
const chase = ({ back = 2.3, up = 0.55, side = 0.75, fov = 54, down = 0 } = {}) => (t, st) => {
  const { p, dir } = st.where(st.link);
  const f = Math.hypot(dir[0], dir[2]) || 1;
  const [ux, uz] = [dir[0] / f, dir[2] / f];
  // Pitch with the flight, but not all the way.
  const rise = (dir[1] / f) * 0.4;
  const pos = [p[0] - ux * back - uz * side, p[1] + up - rise * back, p[2] - uz * back + ux * side];
  const look = [p[0] + ux * 4, p[1] + rise * 4 - down, p[2] + uz * 4];
  return cut(pos, look, fov, p, 0.2);
};

const FLEET = [
  { type: 'skiff', at: [4.4, 15.5], to: [-0.1, -1] }, { type: 'skiff', at: [-4.6, 16], to: [0.1, -1] },
  { type: 'barge', at: [7.5, 14.5], to: [-0.2, -1] }, { type: 'skiff', at: [-8, 15], to: [0.3, -1] },
];
const boss = (more = {}) => ({ type: 'boss', at: [0, 12.8], to: [0, -1], speed: 0.25, ...more });

// ---- the ages ------------------------------------------------------------------

const night = {
  bars: 2, stage: 1, sky: 'night', torches: [0.5, 2.6], horn: 1.1,
  ships: [boss({ at: [1.3, 15.6], speed: 0.8 }), { ...FLEET[0], at: [6.4, 14.4], speed: 0.7 }, { ...FLEET[1], at: [-6.4, 14.6], speed: 0.7 }, { ...FLEET[2], at: [10, 13.6], speed: 0.6 }],
  shots: [[0, move(at(-3, 0.1, 21.4), at(-1.4, 0.8, 18.4), at(0.9, 1.5, 12), at(0.7, 1.7, 6), [44, 40], 0.12, (t) => t)]],
};

const catapults = {
  bars: 2, stage: 1, sky: 'clear', dawn: 1.2, label: true,
  ships: [boss({ at: [0.3, 12.6], speed: 0.1 }), { ...FLEET[0], at: [3.4, 18.5] }, ...FLEET.slice(1)],
  set(st) {
    const [dragon] = st.game.ships;
    [[2, 1, 1.4], [0, 1.6, -2.6], [1, 2.1, 0.2], [4, 2.6, 2.4], [3, 3, -3]].forEach(([gun, b, s]) => st.shoot({ gun, to: [s, 16], land: beat(b) + 2.2, dur: 2.2, apex: 3.4 }));
    st.shoot({ gun: 1, to: [0.3, 12.2], land: beat(5), dur: 1.7, apex: 3.2, then: () => { st.hit(dragon, 6, [0, 0.6]); st.sink(dragon); } });
    leave(st, 1, beat(8));
  },
  shots: [
    [0, move(at(3.6, 0.75, 8.6), at(2.7, 0.95, 7.6), at(-0.4, 1.5, 2), at(-0.2, 2.6, 2.2), 46, 0.15)],
    [4, move(at(5.6, 0.7, 14.6), at(5, 1.1, 14), at(0.3, 1.7, 12.5), at(0.3, 1, 12.5), [44, 40])],
    [LEAVE, chase()],
  ],
};

const trebuchets = {
  bars: 2, stage: 2, sky: 'clear', label: true,
  ships: [boss({ at: [0.4, 12.6], to: [1, -0.25], speed: 0.1 }), ...FLEET],
  set(st) {
    const [castle] = st.game.ships;
    arrive(st, 1, () => st.hit(castle, 4, [0.3, 0]));
    st.shoot({ gun: 0, to: [-1.1, 12.8], land: beat(5.2), dur: 2.4, apex: 5, then: () => { st.hit(castle, 6, [-0.9, 0]); st.sink(castle); } });
    st.shoot({ gun: 2, to: [3, 14], land: beat(6), dur: 2.4, apex: 5 });
    leave(st, 2, beat(8));
  },
  shots: [
    [0, chase({ down: 1.2 })],
    [(LINKS[1].dur - LINK_SECS) / BEAT - 0.25, move(at(-4.6, 0.7, 15.6), at(-4.2, 1.3, 15.2), at(0, 1.7, 12.6), at(0.2, 1.1, 12.6), [44, 40])],
    [LEAVE, chase({ back: 2.1 })],
  ],
};

const cannons = {
  bars: 2, stage: 3, sky: 'storm', label: true, lightning: [beat(1.1), [3.5, 17]],
  ships: [boss({ at: [-0.6, 13], to: [1, 0], speed: 0.35 }), { ...FLEET[0], at: [6, 16.5] }, { ...FLEET[1], at: [-5, 17] }, { ...FLEET[2], at: [9.5, 15] }, { ...FLEET[3], at: [-9, 16] }],
  set(st) {
    const [war] = st.game.ships;
    arrive(st, 2, () => st.hit(war, 2, [-0.6, 0]));
    war.boss.state = 'aim';
    for (let k = 0; k < 5; k++) st.shoot({ ship: war, to: [-3 + k * 1.4, 6.4 + (k % 2) * 0.8], land: beat(2) + k * 0.12 + 1, dur: 1, apex: 1.2, big: k === 2 });
    [0, 1, 2, 3, 4].forEach((gun, k) => st.shoot({ gun, to: [(k - 2) * 0.55 - 0.2, 13], land: beat(3.4 + k * 0.5) + 1, dur: 1, apex: 1, then: () => {
      st.hit(war, 3, [(k - 2) * 0.55, 0]);
      if (k === 1) war.halted = 9;
      if (k === 2) st.sink(war);
    } }));
  },
  shots: [
    [0, chase({ back: 2.1 })],
    [0.9, move(at(-4.4, 0.5, 16.6), at(-3.7, 0.8, 16.2), at(0, 1.7, 12.6), at(0.4, 1.6, 12.6), 46)],
    [3.1, move(at(-5.6, 2.3, 1.3), at(-3.1, 2.5, 0.3), at(-0.6, 0.9, 4), at(1.6, 0.9, 5), 52, 0.12)],
    [5.4, move(at(5.4, 0.8, 15.2), at(4.6, 1.3, 14.8), at(0, 1.8, 13), at(0, 1.3, 13), [44, 38])],
  ],
};

const mortars = {
  bars: 2, stage: 4, sky: 'clear', label: true,
  ships: [boss({ at: [0.2, 13], to: [1, -0.3], speed: 0.15 }), { ...FLEET[0], at: [4, 16] }, { ...FLEET[1], at: [-4.2, 15.6] }, { ...FLEET[2], at: [6.6, 13.2] }, { type: 'galley', at: [-6.6, 13], to: [0.4, -1] }],
  set(st) {
    const [bomb, , , , galley] = st.game.ships;
    const lands = [[1, 0.9, 15, 4.6], [0, -1.8, 11.6, 4.9], [2, 2.2, 12, 5.3], [3, -6.4, 13, 5.7], [4, 0.2, 13, 6.1]];
    const shells = lands.map(([gun, s, o, b], k) => st.shoot({ gun, to: [s, o], land: beat(b), dur: beat(b) - beat(0.7) - k * 0.03, apex: 7.5, then: () => {
      if (gun === 3) { st.hit(galley, 5); st.sink(galley); }
      if (gun === 4) { st.hit(bomb, 9); st.sink(bomb); }
    } }));
    st.link = shells[0];
  },
  shots: [
    [0, move(at(2.6, 1.35, 6.7), at(2.2, 1.45, 6), at(0, 1.3, 1.6), at(0, 2.1, 1.6), [50, 52], 0.1)],
    [1.7, chase({ back: 2.6, up: 0.9, down: 1.6, fov: 58 })],
    [3.6, move(at(0.4, 13.5, 14.2), at(0.2, 10.5, 13.8), at(0.2, 0, 13), at(0.2, 0, 12.9), [50, 46], 0.05)],
  ],
};

const fieldGuns = {
  bars: 2, stage: 5, sky: 'clear', label: true,
  ships: [boss({ at: [-0.6, 13.2], to: [1, -0.12], speed: 0.2, state: 'aim' }), { ...FLEET[0], at: [5.4, 16] }, { ...FLEET[1], at: [-6, 16.4] }, { ...FLEET[3], at: [-9.5, 15] }],
  set(st) {
    const [iron] = st.game.ships;
    [[0.2, 8.2, 0.7], [0.5, 6.9, 1.5], [0.9, 5.6, 2.3]].forEach(([s, o, b]) => st.shoot({ ship: iron, to: [s, o], land: beat(b), dur: 0.9, apex: 1.6, big: true }));
    for (const s of [0, 1, 2]) st.shoot({ ship: iron, to: [s + 0.5, 3.5], land: beat(3), dur: 0.9, apex: 1.6, big: true, then: () => st.breakWall(s + 0.5, 3.5) });
    [[0, -1.2, 4.7], [1, 0.4, 5.1], [2, -0.4, 5.5]].forEach(([gun, s, b], k) => st.shoot({ gun, to: [s, 13.2], land: beat(b), dur: 0.55, apex: 0.7, then: () => {
      st.hit(iron, 6, [s + 0.6, 0]);
      if (k === 2) st.sink(iron);
    } }));
    leave(st, 5, beat(8));
  },
  shots: [
    [0, move(at(-1.7, 1.75, 1.2), at(-1.6, 1.9, 0.9), at(0.4, 0.9, 9), at(0.9, 1.0, 7), 50, 0.12)],
    [3.55, move(at(-4.9, 2.1, 5.9), at(-4.4, 1.9, 5.4), at(-1.4, 0.9, 2), at(-1.2, 0.9, 2.2), 46, 0.15)],
    [4.55, move(at(4.6, 0.8, 15.4), at(4, 1.2, 15), at(-0.4, 1.2, 13.1), at(-0.3, 0.9, 13), [44, 40])],
    [LEAVE, chase({ back: 2.2 })],
  ],
};

const missiles = {
  bars: 2, stage: 6, sky: 'clear', label: true,
  ships: [boss({ at: [0.6, 14.2], to: [1, -0.15], speed: 0.3, state: 'aim' }), { ...FLEET[0], at: [5.4, 17] }, { ...FLEET[1], at: [-5.6, 17.4] }, { type: 'galley', at: [-7.4, 14.4], to: [0.6, -0.6] }],
  set(st) {
    const [, skiff] = st.game.ships;
    arrive(st, 5, () => { st.hit(skiff, 5); st.sink(skiff); });
    [0, 2, 4].forEach((gun, k) => st.shoot({ gun, to: [-2 + k * 3, 17], land: beat(1.6 + k * 0.5) + 1.7, dur: 1.7, apex: 2.4 }));
    st.cue(beat(3.6), () => (st.link = st.shoot({ gun: 1, to: [0.6, 14.1], land: beat(8) + 0.05, dur: beat(4.4) + 0.05, apex: 1.7 })));
  },
  shots: [
    [0, chase({ back: 2.2 })],
    [1.1, move(at(3.8, 1.5, 6), at(2.8, 1.7, 5.4), at(-0.4, 1.3, 1.5), at(-0.2, 2.2, 2), [48, 52], 0.12)],
    [4, (t, st) => chase({ back: 1.7 + t * 0.4, up: 0.35, side: 0.6, fov: 58 - t * 8 })(t, st)],
  ],
};

// ---- all of them at once ---------------------------------------------------------

// Over the battery as it fires, with a ship going up beyond it: one beat each.
const quick = (stage, sky, camera, gun = 1) => ({
  beats: 1, stage, sky, ships: [boss({ at: [0.2, 11.6], to: [1, -0.2], speed: 0.3, state: 'aim' }), FLEET[0], FLEET[1]],
  set(st) {
    const [ship] = st.game.ships;
    st.shoot({ gun, to: [0, 11.6], land: 0.14, dur: 0.9, apex: 1.2, then: () => { st.hit(ship, 9); st.sink(ship); } });
    [0, 2, 3, 4].forEach((g) => st.shoot({ gun: g, to: [g - 2, 14], land: 0.06 + g * 0.02 + 1.4, dur: 1.4, apex: 2.4 }));
  },
  shots: [[0, camera]],
});
const over = move(at(-4.4, 3.1, -0.9), at(-4, 2.9, -0.4), at(0.4, 0.9, 7.5), at(0.6, 0.9, 7.5), [46, 42], 0.1);
const side = move(at(5.2, 0.8, 13.6), at(4.7, 1, 13.4), at(0.2, 1.4, 11.4), at(0.2, 1.3, 11.4), [46, 42], 0.15);
const above = move(at(-1.6, 8.5, 9.6), at(-1.2, 7.8, 9.9), at(0, 0, 11.2), at(0, 0, 11.3), [48, 44], 0.05);
const front = move(at(-3.6, 1.6, 6.4), at(-3.2, 1.6, 6), at(0.4, 1.4, 1.6), at(0.4, 1.6, 1.6), [50, 46], 0.1);

const jets = {
  beats: 2, stage: 6, sky: 'clear',
  ships: [{ type: 'galley', at: [-3.6, 13], to: [1, 0] }, { type: 'skiff', at: [0, 12.6], to: [1, 0] }, { type: 'galley', at: [3.8, 13], to: [1, 0] }, FLEET[3]],
  jets: { s: 0, o: 12.8, arrive: 0.15 },
  set(st) {
    [-5, -3.6, -2, -0.2, 1.6, 3.6, 5.4].forEach((s, k) => st.cue(0.2 + k * 0.09, () => {
      const [x, , y] = at(s, 0, 12.8);
      st.game.emit('impact', { owner: 'player', kind: 'bomb', power: true, x, y, water: true, splash: 1.4 });
      for (const ship of st.game.ships) if (Math.abs(ship.x - x) < 1 && Math.abs(ship.y - y) < 1.2) { st.hit(ship, 5); st.sink(ship); }
    }));
  },
  shots: [[0, move(at(8.4, 1.3, 10.6), at(7.4, 1.7, 10.4), at(-1, 2.2, 13), at(0.5, 2.0, 12.8), [52, 48], 0.08)]],
};

const montage = [quick(1, 'clear', over), quick(2, 'clear', side), quick(3, 'storm', front), quick(4, 'clear', above), quick(5, 'clear', over), quick(6, 'clear', front), jets];

// ---- the end ---------------------------------------------------------------------

const HIT = 1.0; // film seconds until the last missile lands
const slowMotion = {
  bars: 2, stage: 6, sky: 'clear', slow: HIT,
  clock: makeClock([[0, 0], [0.55, 0.34], [HIT, 0.46], [1.7, 0.62], [4.5, 1.75]]),
  ships: [boss({ at: [0, 13], to: [1, -0.35], speed: 0.3, state: 'aim' }), { ...FLEET[0], at: [6, 18], hits: 3 }, { ...FLEET[1], at: [-6, 19], hits: 3 }],
  set(st) {
    const [ship] = st.game.ships;
    st.shoot({ gun: 0, to: [-0.1, 13], land: 0.46, dur: 1.5, apex: 2.2, then: () => {
      st.hit(ship, 9);
      st.hit(ship, 9, [0.8, -0.2]);
      st.sink(ship);
    } });
  },
  shots: [[0, move(at(-6.2, 0.7, 16.6), at(-4.4, 1.5, 17.4), at(0, 1.2, 12.8), at(0.4, 0.9, 13), [46, 40], 0.3)]],
};

const title = {
  bars: 2, stage: 6, sky: 'night', title: 0.5,
  ships: [
    { type: 'boss', at: [2.5, 13.5], to: [1, -0.2], speed: 0.1, hits: 20 }, { type: 'skiff', at: [-3.5, 14.5], to: [1, 0.2], speed: 0.1, hits: 4 }, { type: 'galley', at: [7.5, 15], to: [1, 0], speed: 0.1, hits: 4 },
    { type: 'galley', at: [-8, 13], to: [-1, 0.3], speed: 0.2, hits: 4 }, { type: 'skiff', at: [0.5, 18], to: [0.2, 1], speed: 0.3 }, { type: 'skiff', at: [-5, 19], to: [0, 1], speed: 0.3 },
  ],
  set(st) {
    [[0, -4, 1.6], [2, 4, 2.0], [3, -7, 2.5]].forEach(([gun, s, secs]) => st.shoot({ gun, to: [s, 21], land: secs + 2.4, dur: 2.4, apex: 4 }));
  },
  shots: [[0, move(at(-4.4, 5.2, -7.4), at(-5.8, 8.4, -11), at(0.8, 1.6, 6), at(0.8, 3.2, 6), [46, 48], 0.05, (t) => 1 - (1 - t) ** 2)]],
};

export const SCENES = [night, catapults, trebuchets, cannons, mortars, fieldGuns, missiles, ...montage, slowMotion, title];

// The script laid end to end: { ...scene, from, secs }. The short cut opens
// with every age at once.
export function script(short = false) {
  let from = 0;
  const all = SCENES.map((s) => {
    const secs = beat(s.beats || s.bars * 4);
    from += secs;
    return { ...s, secs, from: from - secs };
  });
  const list = short ? all.slice(all.findIndex((s) => s.beats)) : all;
  return { scenes: list, start: list[0].from, end: from };
}

// The camera for `scene` at `secs` into it.
export function cameraAt(scene, secs, st) {
  const b = secs / BEAT;
  let i = scene.shots.length - 1;
  while (i > 0 && scene.shots[i][0] > b) i--;
  const from = scene.shots[i][0];
  const to = scene.shots[i + 1]?.[0] ?? scene.secs / BEAT;
  return scene.shots[i][1](T01((b - from) / (to - from)), st);
}
