import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { PACKS, CLIPS, ERA_PACKS, ALWAYS } from '../src/audio/clips.js';
import { Samples } from '../src/audio/samples.js';

const okFetch = (log) => async (url) => {
  log.push(url.replace(/.*\/|\.mp3/g, ''));
  return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
};
const flush = async () => {
  for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 0));
};
const make = (fetchFn) => new Samples({ ctx: null, now: 0 }, { fetchFn, decode: async () => ({}) });

describe('recorded sound effects', () => {
  it('every sound points into a pack that exists, and none overlap', () => {
    for (const f of Object.values(PACKS)) expect(existsSync(`public/sfx/${f}`)).toBe(true);
    const spans = {};
    for (const c of Object.values(CLIPS)) {
      expect(PACKS[c.pack]).toBeTruthy();
      expect(c.gain).toBeGreaterThan(0);
      for (const [start, secs] of c.takes) (spans[c.pack] ||= []).push([start, start + secs]);
    }
    for (const s of Object.values(spans)) {
      s.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < s.length; i++) expect(s[i][0]).toBeGreaterThan(s[i - 1][1]);
    }
  });

  it('every sound the code asks for is in the packs, and none is left over', () => {
    const src = ['sfx', 'ambience', 'introsound'].map((f) => readFileSync(`src/audio/${f}.js`, 'utf8')).join('\n');
    const unused = Object.keys(CLIPS).filter((k) => !new RegExp(`['"]${k}['"]|\\b${k}: `).test(src));
    expect(unused).toEqual([]);
    for (const [, name] of src.matchAll(/(?:play|cue|pick|once|level)\('(\w+)'/g)) expect(CLIPS[name], name).toBeTruthy();
  });

  it('loads what an era needs and lets go of the last one', async () => {
    const log = [];
    const s = make(okFetch(log));
    s.era('catapult');
    await flush();
    expect(new Set(s.packs.keys())).toEqual(new Set([...ALWAYS, ...ERA_PACKS.catapult]));
    s.era('missile');
    await flush();
    expect(s.packs.has('ancient')).toBe(false);
    expect(new Set(s.packs.keys())).toEqual(new Set([...ALWAYS, ...ERA_PACKS.missile]));
    expect(log.filter((n) => n === 'core')).toHaveLength(1);
  });

  it('skips a sound that has not arrived and fetches it, giving up on a broken file', async () => {
    const log = [];
    const s = make(okFetch(log));
    expect(s.pick('cannon')).toBeNull();
    await flush();
    expect(s.pick('cannon')).not.toBeNull();
    let tries = 0;
    const bad = make(async () => { tries++; return { ok: false, status: 404 }; });
    for (let i = 0; i < 8; i++) {
      bad.pick('cannon');
      await flush();
    }
    expect(tries).toBe(3);
  });

  it('does not play the same version twice running', async () => {
    const s = make(okFetch([]));
    s.pick('cannon');
    await flush();
    let was = null;
    for (let i = 0; i < 40; i++) {
      const { start } = s.pick('cannon');
      expect(start).not.toBe(was);
      was = start;
    }
  });
});
