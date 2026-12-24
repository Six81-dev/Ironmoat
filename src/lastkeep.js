import { CONFIG } from './config.js';
import { Game } from './game.js';
import { generateMap } from './map.js';
import { stageConfig, STAGE_COUNT } from './eras.js';
import { makeNoise2D, fbm } from './noise.js';
import { makeRng } from './rng.js';
import { T, S, DIR4 } from './grid.js';

// The Last Keep: an endless run in which one castle lives through every era
// while the sea takes the land around it. Each era is a chapter, played as a
// Game of its own on the same ground, with the walls, scorch marks, weapons
// and upgrades of the last one carried in. After the last era the chapters go
// on, each harder. The keeps are the player's lives: when none is enclosed at
// the end of a Mend, the home keep falls for good, the crown passes to
// another, and the chapter starts again. The numbers are in config.js under
// `lastKeep`.
//
// A run is plain data, so it can be saved: { v, seed, chapter, tries, score,
// home, fallen, structures, scorch, weapons, owed, upgrades, charge, opening,
// drowned, sunk, bosses, rounds, secs }. `drowned` is what the last flood took,
// for its film: { walls: [tile], weapons: [{ x, y }] }.

export const KEEPS = 3;

// ---- the shrinking coast -----------------------------------------------------

// The coasts of a run, from the first to the last: { coast id: map }. The last
// island is made first and the earlier coasts add land to it, so each shape
// lies wholly inside the one before and the keeps stand on ground the sea
// never takes. The same seed always gives the same coasts.
export function shrinkingCoast(seed, cfg = CONFIG) {
  const ids = [...new Set(cfg.lastKeep.coasts)];
  for (let n = 0; n < 40; n++) {
    const s = (seed + n * 7919) >>> 0;
    const isle = generateMap(s, stageConfig(cfg, STAGE_COUNT, { coast: ids[ids.length - 1] }));
    if (isle.keeps.length < KEEPS) continue;
    isle.keeps = isle.keeps.slice(0, KEEPS);
    return grow(isle, ids, cfg, s);
  }
  throw new Error('No coast found for seed ' + seed);
}

function grow(isle, ids, cfg, seed) {
  const { w, h } = isle;
  const mc = cfg.map;
  const noise = makeNoise2D(makeRng(seed ^ 0x3c6ef372));
  const cx = w / 2 - 0.5;
  // Whether each coast has land at (x, y), where `n` is noise, about -1 to 1.
  const shapes = {
    shore: (x, y, n) => y >= mc.coastRow + n * mc.coastWobble * 1.6,
    peninsula: (x, y, n) => y >= 7 && Math.abs(x - cx) <= 11.5 + Math.max(0, y - 20) * 1.7 + n * 3,
    broadIsland: (x, y, n) => {
      const [rx, ry] = cfg.coasts.broadIsland.island;
      const inside = x > 2 && x < w - 3 && y >= mc.openSeaRows && y < mc.islandRow * 2 - 3;
      return inside && (Math.abs(x - cx) / rx) ** 2.6 + (Math.abs(y - mc.islandRow) / ry) ** 2.6 <= 1 + n * 0.5;
    },
  };
  const out = {};
  let land = Array.from(isle.terrain, (t) => t !== T.WATER);
  for (const id of [...ids].reverse()) {
    if (shapes[id]) land = land.map((l, i) => l || shapes[id](i % w, Math.floor(i / w), fbm(noise, (i % w) * 0.09, Math.floor(i / w) * 0.14, 3)));
    out[id] = dress(isle, land, !!cfg.coasts[id].island, seed);
    land = Array.from(out[id].terrain, (t) => t !== T.WATER); // with its lakes filled
  }
  return out;
}

// Turns an outline into a map: lakes filled, a sandy edge, and the beaches
// where troops can land.
function dress(isle, land, island, seed) {
  const { w, h } = isle;
  const at = (x, y) => y * w + x;
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  const sea = new Uint8Array(w * h);
  const queue = [];
  for (let x = 0; x < w; x++) if (!land[x]) queue.push([x, 0]);
  while (queue.length) {
    const [x, y] = queue.pop();
    if (!inside(x, y) || land[at(x, y)] || sea[at(x, y)]) continue;
    sea[at(x, y)] = 1;
    for (const [dx, dy] of DIR4) queue.push([x + dx, y + dy]);
  }
  const wet = (x, y) => inside(x, y) && !!sea[at(x, y)];
  const terrain = new Uint8Array(w * h);
  const landingSites = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = at(x, y);
      if (sea[i]) terrain[i] = T.WATER;
      else if (isle.terrain[i] === T.ROCK) terrain[i] = T.ROCK;
      else if (!DIR4.some(([dx, dy]) => wet(x + dx, y + dy))) terrain[i] = T.LAND;
      else {
        terrain[i] = T.SAND;
        const wy = wet(x, y - 1) ? -1 : wet(x, y + 1) ? 1 : 0;
        if (wy && (wet(x - 1, y) || wet(x + 1, y))) landingSites.push({ x, y, ax: x, ay: y + wy });
      }
    }
  }
  return { w, h, terrain, keeps: isle.keeps, bonusPlots: isle.bonusPlots, landingSites, island, channel: null, channelMouth: null, seed };
}

// Coasts are asked for several times a chapter, so the last run's are kept.
let kept = null;
export function coastsOf(seed, cfg = CONFIG) {
  if (kept?.seed !== seed || kept.cfg !== cfg) kept = { seed, cfg, maps: shrinkingCoast(seed, cfg) };
  return kept.maps;
}

export function coastOf(chapter, cfg = CONFIG) {
  const c = cfg.lastKeep.coasts;
  return c[Math.min(chapter, c.length) - 1];
}

// The tiles the sea takes when `chapter` ends (a Uint8Array of 0 and 1), or
// null if the coast stays as it is. Ground that turns to beach counts: nothing
// can stand there.
export function tideAfter(run, chapter = run.chapter, cfg = CONFIG) {
  const [a, b] = [coastOf(chapter, cfg), coastOf(chapter + 1, cfg)];
  if (a === b) return null;
  const maps = coastsOf(run.seed, cfg);
  const next = maps[b].terrain;
  return maps[a].terrain.map((t, i) => (t !== T.WATER && (next[i] === T.WATER || (t === T.LAND && next[i] === T.SAND)) ? 1 : 0));
}

// ---- the run -----------------------------------------------------------------

export function newRun(seed) {
  return { v: 1, seed: seed >>> 0, chapter: 1, tries: 0, score: 0, home: null, fallen: [], structures: null, scorch: null, weapons: [], owed: 0, upgrades: [], charge: 0, opening: 'start', drowned: null, sunk: 0, bosses: 0, rounds: 0, secs: 0 };
}

export const keepsLeft = (run) => KEEPS - run.fallen.length;

// The base numbers for a chapter: eased all through, and harder with every
// chapter past the last era.
export function chapterConfig(chapter, cfg = CONFIG, touch = false) {
  const c = structuredClone(cfg);
  const { ease, beyond } = c.lastKeep;
  const past = Math.max(0, chapter - STAGE_COUNT);
  const f = c.fleet;
  f.quota += ease.quota + past * beyond.quota;
  f.waveMin += Math.floor(past * beyond.ships);
  f.waveMax += Math.floor(past * beyond.ships);
  f.bargeChance *= ease.barges;
  c.timers.mend += ease.mend;
  const pace = ease.shipFire * (touch ? ease.touchFire : 1) * Math.max(beyond.fastest, 1 - past * beyond.shipFire);
  for (const s of Object.values(c.ships)) {
    if (s.fireMin === undefined) continue;
    s.fireMin *= pace;
    s.fireMax *= pace;
  }
  return c;
}

// The Game for the run's chapter. With a home keep already chosen it waits in
// Muster for `game.takeUp()`.
export function chapterGame(run, { cfg = CONFIG, touch = false } = {}) {
  const stage = Math.min(run.chapter, STAGE_COUNT);
  const coast = coastOf(run.chapter, cfg);
  return new Game({
    seed: (run.seed + run.chapter * 1013 + run.tries * 331) >>> 0,
    cfg: chapterConfig(run.chapter, cfg, touch),
    stage,
    score: run.score,
    touch,
    coast,
    map: coastsOf(run.seed, cfg)[coast],
    run: { chapter: run.chapter, opening: run.opening, left: keepsLeft(run), tide: tideAfter(run, run.chapter, cfg), carry: run },
  });
}

// Takes a finished chapter into the run. Returns what comes next: 'next' (a
// new era), 'crown' (the home keep fell and another takes over) or 'over'.
export function endChapter(run, game, cfg = CONFIG) {
  run.score = game.score;
  run.sunk += game.sunk;
  run.bosses += game.bossFate === 'sunk' ? 1 : 0;
  run.rounds += game.round;
  run.secs += game.played;
  run.fallen = game.keeps.filter((k) => k.ruined).map((k) => k.id);
  run.home = game.keeps.find((k) => k.home).id;
  run.structures = Array.from(game.structures, (s) => (s === S.WALL ? 1 : 0));
  run.scorch = Array.from(game.scorch);
  run.weapons = game.emplacements.map((e) => ({ x: e.x, y: e.y, facing: e.facing }));
  run.upgrades = [...game.upgrade.owned];
  run.charge = game.power.charge;
  run.owed = 0;
  run.drowned = null;

  if (game.result === 'won') {
    const tide = tideAfter(run, run.chapter, cfg);
    if (tide) {
      const wet = (x, y) => tide[y * game.w + x];
      const safe = run.weapons.filter((e) => ![0, 1].some((dy) => [0, 1].some((dx) => wet(e.x + dx, e.y + dy))));
      run.owed = run.weapons.length - safe.length;
      run.drowned = { walls: run.structures.flatMap((s, i) => (s && tide[i] ? [i] : [])), weapons: run.weapons.filter((e) => !safe.includes(e)) };
      run.structures = run.structures.map((s, i) => (tide[i] ? 0 : s));
      run.weapons = safe;
    }
    run.chapter++;
    run.tries = 0;
    run.opening = tide ? 'flood' : 'age';
    return 'next';
  }
  if (!run.fallen.includes(run.home)) run.fallen.push(run.home);
  const heir = game.keeps.find((k) => !run.fallen.includes(k.id));
  if (!heir) return 'over';
  run.home = heir.id;
  run.tries++;
  run.opening = 'crown';
  return 'crown';
}

// A run already at `chapter`, with a bare castle, for trying out later eras.
export function runAt(chapter, seed, cfg = CONFIG) {
  const n = cfg.grid.w * cfg.grid.h;
  const flood = chapter > 1 && coastOf(chapter, cfg) !== coastOf(chapter - 1, cfg);
  return { ...newRun(seed), chapter, home: 1, structures: Array(n).fill(0), scorch: Array(n).fill(0), owed: 3, opening: flood ? 'flood' : 'age', drowned: { walls: [], weapons: [] } };
}

// ---- keeping it --------------------------------------------------------------

const SAVE_KEY = 'ironmoat.lastkeep.v1';
const SCORES_KEY = 'ironmoat.lastkeep.scores.v1';

const store = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // storage may be unavailable (private mode)
  }
};
const read = (key, storage) => {
  try {
    return JSON.parse(storage?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
const write = (key, value, storage) => {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    // full or unavailable: the run plays on, it just isn't kept
  }
};

export const saveRun = (run, storage = store()) => write(SAVE_KEY, run, storage);

export function clearRun(storage = store()) {
  try {
    storage?.removeItem(SAVE_KEY);
  } catch {
    // nothing was kept
  }
}

// The run left off, or null if there is none that still makes sense.
export function loadRun(storage = store(), cfg = CONFIG) {
  const r = read(SAVE_KEY, storage);
  const n = cfg.grid.w * cfg.grid.h;
  const ok = r && r.v === 1 && Number.isInteger(r.seed) && r.chapter >= 1 && Array.isArray(r.fallen) && r.fallen.length < KEEPS && Array.isArray(r.weapons) && Array.isArray(r.upgrades);
  if (!ok || r.structures?.length !== n || r.scorch?.length !== n || !Number.isInteger(r.home) || r.fallen.includes(r.home)) return null;
  return r;
}

export function loadRunScores(storage = store()) {
  const list = read(SCORES_KEY, storage);
  return Array.isArray(list) ? list : [];
}

export function saveRunScore(run, storage = store()) {
  const entry = { score: run.score, chapter: run.chapter, date: new Date().toISOString().slice(0, 10) };
  const list = [...loadRunScores(storage), entry].sort((a, b) => b.score - a.score).slice(0, 5);
  write(SCORES_KEY, list, storage);
  return { list, rank: list.indexOf(entry) };
}

// "Era IV", or how far past the last era a chapter is.
export function chapterName(chapter, cfg = CONFIG) {
  return chapter <= cfg.eras.length ? `Era ${cfg.eras[chapter - 1].numeral}` : `Chapter ${chapter}`;
}

