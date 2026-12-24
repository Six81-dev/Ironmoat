import { describe, it, expect } from 'vitest';
import { CONFIG } from '../src/config.js';
import { Game, PHASE } from '../src/game.js';
import { T, S } from '../src/grid.js';
import { KEEPS, shrinkingCoast, coastOf, coastsOf, tideAfter, newRun, runAt, chapterConfig, chapterGame, endChapter, keepsLeft, saveRun, loadRun, clearRun, saveRunScore, loadRunScores, chapterName } from '../src/lastkeep.js';
import { floodFilm } from '../src/cinema/moments.js';
import { makeSight } from '../src/cinema/sight.js';
import { makeHeightField } from '../src/render/terrain.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
};
const begin = (seed = 7) => {
  const run = newRun(seed);
  const g = chapterGame(run);
  g.chooseKeep(g.keeps[1].x, g.keeps[1].y);
  return { run, g };
};
const finish = (run, g, result) => {
  g.finish(result);
  return endChapter(run, g);
};
const play = (g) => {
  while (g.warning) g.update(0.05);
};

describe('the shrinking coast', () => {
  it('only ever loses land, and never the ground round a keep', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const maps = shrinkingCoast(seed * 97);
      let before = null;
      for (const id of ['shore', 'peninsula', 'broadIsland', 'narrowIsland']) {
        const m = maps[id];
        expect(m.keeps.length).toBe(KEEPS);
        expect(m.landingSites.length, `${id} ${seed}`).toBeGreaterThan(0);
        for (const k of m.keeps)
          for (let y = k.ring.y0; y <= k.ring.y1; y++) for (let x = k.ring.x0; x <= k.ring.x1; x++) expect(m.terrain[y * m.w + x]).toBe(T.LAND);
        for (let i = 0; i < m.w * CONFIG.map.openSeaRows; i++) expect(m.terrain[i]).toBe(T.WATER);
        if (before) for (let i = 0; i < m.terrain.length; i++) if (before[i] === T.WATER) expect(m.terrain[i]).toBe(T.WATER);
        before = m.terrain;
      }
      expect(maps.narrowIsland.island).toBe(true);
      expect(maps.shore.island).toBe(false);
    }
  });

  it('warns of the tide one era ahead', () => {
    const run = newRun(3);
    expect([1, 2, 3, 4, 5, 6, 9].map((c) => !!tideAfter(run, c))).toEqual([false, true, false, true, true, false, false]);
    expect(coastOf(40)).toBe('narrowIsland');
  });
});

describe('a run', () => {
  it('keeps walls, scorch and weapons into the next era, rebuilt', () => {
    const { run, g } = begin();
    play(g);
    const k = g.keeps[1];
    g.placeEmplacement(k.x - 2, k.y - 2);
    const e = g.emplacements[0];
    e.hp = 1;
    const gap = g.idx(k.ring.x0, k.ring.y0 + 2);
    const loose = g.idx(k.ring.x0 - 1, k.ring.y0 - 1);
    g.setStructure(loose, S.WALL);
    g.scorch[g.idx(k.x + 2, k.y + 2)] = 2;
    g.score = 1234;
    expect(finish(run, g, 'won')).toBe('next');
    const n = chapterGame(run);
    expect([n.era.id, n.score, n.run.chapter]).toEqual(['trebuchet', 1234, 2]);
    expect(n.structures[loose]).toBe(S.WALL);
    expect(n.structures[gap]).toBe(S.WALL);
    expect(n.scorch[n.idx(k.x + 2, k.y + 2)]).toBe(2);
    expect(n.emplacements).toMatchObject([{ x: e.x, y: e.y, kind: 'trebuchet', hp: CONFIG.weapons.trebuchet.hp }]);
    expect(n.takeUp()).toBe(true);
    expect([n.phase, n.armLeft]).toEqual([PHASE.ARM, CONFIG.arm.homeKeep]);
  });

  it('starts each era with the home keep walled in, whatever the last one left', () => {
    const { run, g } = begin();
    g.structures.forEach((s, i) => s === S.WALL && g.setStructure(i, S.NONE));
    const { ring } = g.keeps[1];
    g.addEmplacement(ring.x0, ring.y0 + 1); // stands where the wall must go
    finish(run, g, 'won');
    const n = chapterGame(run);
    expect(n.keeps[1].held).toBe(true);
    expect(n.emplacements).toEqual([]);
    n.takeUp();
    expect(n.armLeft).toBe(CONFIG.arm.homeKeep + 1);
  });

  it('drowns what stands on lost ground and gives the weapons back', () => {
    const run = runAt(2, 11);
    run.owed = 0;
    const tide = tideAfter(run);
    const g = chapterGame(run);
    let spot = null;
    for (let y = 0; y < g.h - 1 && !spot; y++)
      for (let x = 0; x < g.w - 1 && !spot; x++) if ([0, 1, g.w, g.w + 1].every((d) => tide[g.idx(x, y) + d] && g.map.terrain[g.idx(x, y) + d] === T.LAND)) spot = [x, y];
    g.addEmplacement(...spot);
    const wall = tide.findLastIndex((t, i) => t && g.map.terrain[i] === T.LAND && !g.structures[i]);
    g.setStructure(wall, S.WALL);
    finish(run, g, 'won');
    expect([run.opening, run.owed, run.weapons.length]).toEqual(['flood', 1, 0]);
    expect(run.drowned.walls).toContain(wall);
    const n = chapterGame(run);
    expect(n.map).toBe(coastsOf(run.seed).peninsula);
    expect(n.structures[wall]).toBe(S.NONE);
    for (let i = 0; i < n.structures.length; i++) if (n.structures[i]) expect(n.map.terrain[i]).toBe(T.LAND);
    n.takeUp();
    expect(n.armLeft).toBe(CONFIG.arm.homeKeep + 1);
    // Its film shows them still standing, and the game itself is untouched.
    const field = makeHeightField(n.map, n.w, n.h, n.map.seed);
    const film = floodFilm({ game: n, sight: makeSight(n, field.heightAt) });
    expect(film.shots[0].scene(0).structures[wall]).toBe(S.WALL);
    expect(film.shots[0].scene(0).emplacements.length).toBe(1);
    expect([film.flood(0), film.flood(1)]).toEqual([0, 1]);
    expect(n.emplacements.length).toBe(0);
  });

  it('passes the crown until the last keep falls', () => {
    const { run, g } = begin();
    const homes = [1];
    let next = finish(run, g, 'lost');
    while (next === 'crown') {
      const n = chapterGame(run);
      homes.push(n.keeps.find((k) => k.home).id);
      expect(run.chapter).toBe(1);
      expect(n.keeps.filter((k) => k.home).length).toBe(1);
      expect(n.keeps.find((k) => k.home).held).toBe(true);
      n.takeUp();
      expect(n.armLeft).toBe(CONFIG.lastKeep.crownArm);
      next = finish(run, n, 'lost');
    }
    expect(next).toBe('over');
    expect(new Set(homes).size).toBe(KEEPS);
    expect(keepsLeft(run)).toBe(0);
  });

  it('hands the crown on at once when sappers wreck the home keep and another is held', () => {
    const { run, g } = begin();
    g.buildRing(g.keeps[0]);
    g.recomputeClaim();
    g.keeps[1].ruined = true;
    g.resolveMend();
    expect(g.keeps.find((k) => k.home).id).toBe(0);
    expect(g.phase).not.toBe(PHASE.OVER);
    finish(run, g, 'won');
    expect([run.fallen, run.home]).toEqual([[1], 0]);
  });

  it('leaves sappers no interest in keeps not yet in use', () => {
    const { g } = begin();
    expect(g.keeps.map((k) => g.raided(k))).toEqual([false, true, false]);
    const plain = new Game({ seed: 1 });
    expect(plain.keeps.every((k) => plain.raided(k))).toBe(true);
  });

  it('stacks upgrades for the whole run and never deals one twice', () => {
    const { run, g } = begin();
    g.upgrade.taken = 'blast';
    g.upgrade.owned.push('blast', 'heavy');
    finish(run, g, 'won');
    const n = chapterGame(run);
    expect(n.weapon.splash).toBeCloseTo(CONFIG.weapons.trebuchet.splash + CONFIG.upgrades.blast.splash);
    expect([n.hasUpgrade('heavy'), n.hasUpgrade('crews')]).toEqual([true, false]);
    expect(n.upgrade.cards.length).toBe(3);
    for (const id of ['blast', 'heavy']) expect(n.upgrade.cards).not.toContain(id);
    expect(n.upgrade.taken).toBe(null); // so another can be picked
  });

  it('goes on past the last era, harder each time', () => {
    const late = [6, 7, 9, 12, 30].map((c) => chapterConfig(c));
    for (let i = 1; i < late.length; i++) {
      expect(late[i].fleet.quota).toBeGreaterThan(late[i - 1].fleet.quota);
      expect(late[i].ships.skiff.fireMin).toBeLessThanOrEqual(late[i - 1].ships.skiff.fireMin);
    }
    const g = chapterGame(runAt(9, 5));
    expect([g.era.id, g.stage, g.rank]).toEqual(['missile', 6, 9]);
    expect([chapterName(4), chapterName(9)]).toEqual(['Era IV', 'Chapter 9']);
  });
});

describe('keeping a run', () => {
  it('comes back the same from storage', () => {
    const store = memory();
    const { run, g } = begin();
    finish(run, g, 'won');
    saveRun(run, store);
    const back = loadRun(store);
    expect(back).toEqual(run);
    const [a, b] = [chapterGame(run), chapterGame(back)];
    expect(b.structures).toEqual(a.structures);
    expect(b.upgrade.cards).toEqual(a.upgrade.cards);
    clearRun(store);
    expect(loadRun(store)).toBe(null);
  });

  it('ignores a save that makes no sense, and does without storage', () => {
    const store = memory();
    for (const bad of ['{', '{"v":1}', JSON.stringify({ ...newRun(1), home: null })]) {
      store.setItem('ironmoat.lastkeep.v1', bad);
      expect(loadRun(store)).toBe(null);
    }
    expect(loadRun(null)).toBe(null);
    saveRun(newRun(1), null);
  });

  it('ranks the best five runs', () => {
    const store = memory();
    for (const score of [5, 9, 1, 7, 3]) saveRunScore({ score, chapter: 2 }, store);
    const { list, rank } = saveRunScore({ score: 8, chapter: 4 }, store);
    expect([list.map((s) => s.score), rank]).toEqual([[9, 8, 7, 5, 3], 1]);
    expect(loadRunScores(store).length).toBe(5);
  });
});

describe('the flood on screen', () => {
  it('lowers only the ground the sea takes', () => {
    const run = runAt(3, 11);
    const g = chapterGame(run);
    const maps = coastsOf(run.seed);
    const field = makeHeightField(g.map, g.w, g.h, g.map.seed);
    const old = makeHeightField(maps.shore, g.w, g.h, g.map.seed);
    const i = maps.shore.terrain.findIndex((t, j) => t === T.LAND && g.map.terrain[j] === T.WATER);
    const [x, z] = [(i % g.w) + 0.5, Math.floor(i / g.w) + 0.5];
    expect(old.heightAt(x, z)).toBeGreaterThan(field.heightAt(x, z));
    const k = g.keeps[0];
    expect(old.heightAt(k.x + 1, k.y + 1)).toBeCloseTo(field.heightAt(k.x + 1, k.y + 1));
  });
});
