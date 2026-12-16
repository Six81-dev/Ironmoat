import { describe, it, expect } from 'vitest';
import { LOOPS, STINGS, trackFor, nextTrack, eraFiles, toNextBar } from '../src/audio/tracks.js';
import { Recorded } from '../src/audio/recorded.js';
import { existsSync } from 'node:fs';

// A tiny stand-in for an AudioContext: enough to see what gets played.
function fakeEngine() {
  const param = () => ({
    value: 1,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    cancelScheduledValues() {},
  });
  const node = () => ({ connect() {}, disconnect() {}, gain: param() });
  const started = [];
  const ctx = {
    currentTime: 0,
    state: 'running',
    createGain: node,
    createBufferSource: () => ({
      ...node(),
      start(when, offset) { started.push({ buffer: this.buffer, when, offset, loop: this.loop }); },
      stop() { this.stopped = true; },
    }),
    decodeAudioData: (data) => Promise.resolve({ duration: 6, bytes: data.byteLength }),
  };
  return {
    ctx, started, running: true, settings: { muted: false }, duck: node(), music: node(),
    get now() { return ctx.currentTime; },
    ducked: 0,
    duckMusic() { this.ducked++; },
  };
}

const okFetch = (log) => async (url) => {
  log.push(url);
  return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
};
const settle = () => new Promise((r) => setTimeout(r, 0));
const flush = async () => { for (let i = 0; i < 80; i++) await settle(); };

describe('recorded track list', () => {
  it('has a loop for every era and phase; the missile era borrows field artillery', () => {
    for (const era of ['catapult', 'trebuchet', 'cannon', 'mortar', 'artillery']) {
      for (const mood of ['calm', 'build', 'siege', 'mend']) expect(trackFor(mood, era)).toMatch(new RegExp(`^${era}-`));
    }
    expect(trackFor('siege', 'missile')).toBe('artillery-siege');
    expect(trackFor('title', 'missile')).toBe('title');
    expect(trackFor('off', 'cannon')).toBeNull();
  });

  it('every listed file exists and every loop is sane', () => {
    for (const n of [...Object.keys(LOOPS), ...STINGS]) expect(existsSync(`public/music/${n}.mp3`)).toBe(true);
    for (const l of Object.values(LOOPS)) {
      expect(l.end - l.start).toBeGreaterThan(20);
      expect(l.bars).toBeGreaterThan(4);
    }
  });

  it('prefetches the wanted track, then the likely next one', () => {
    expect(nextTrack('cannon-mend', 'cannon')).toBe('cannon-arm');
    expect(nextTrack('title', 'mortar')).toBe('mortar-muster');
    const f = eraFiles('cannon', 'cannon-siege');
    expect(f.slice(0, 2)).toEqual(['cannon-siege', 'cannon-mend']);
    expect(new Set(f).size).toBe(f.length);
    expect(f).toContain('sting-victory');
    expect(eraFiles('missile', null)).toEqual([...['muster', 'arm', 'siege', 'mend'].map((p) => `artillery-${p}`), ...STINGS]);
    expect(eraFiles('cannon', 'cannon-siege').at(-1)).toBe('mortar-muster');
  });

  it('finds the next bar line', () => {
    const loop = { start: 0.1, end: 40.1, bars: 20 }; // 2 s bars
    expect(toNextBar(0.5, loop)).toBeCloseTo(1.5);
    expect(toNextBar(4, loop)).toBe(0);
    expect(toNextBar(41, loop)).toBeCloseTo(1);
  });
});

describe('recorded playback', () => {
  it('loads lazily, then plays the loop and swaps on a phase change', async () => {
    const e = fakeEngine();
    const log = [];
    const r = new Recorded(e, { fetchFn: okFetch(log), enabled: true });
    expect(r.update('calm', 'catapult')).toBe(false); // nothing ready yet: generated score plays
    await flush();
    expect(log[0]).toBe('./music/catapult-muster.mp3');
    expect(log[1]).toBe('./music/catapult-arm.mp3');
    r.update('calm', 'catapult');
    await flush();
    expect(r.update('calm', 'catapult')).toBe(true);
    expect(e.started.at(-1)).toMatchObject({ loop: true, offset: LOOPS['catapult-muster'].start });
    // Phase change: the next loop was prefetched, so it starts on a bar line.
    e.ctx.currentTime = 10;
    r.update('build', 'catapult');
    await flush();
    expect(r.update('build', 'catapult')).toBe(true);
    expect(r.cur.name).toBe('catapult-arm');
    expect(e.started.at(-1).when).toBeGreaterThanOrEqual(10);
  });

  it('plays field artillery in the missile era, and nothing when a file fails', async () => {
    const e = fakeEngine();
    const r = new Recorded(e, { fetchFn: async () => ({ ok: false }), enabled: true });
    r.update('siege', 'cannon');
    await flush();
    expect(r.update('siege', 'cannon')).toBe(false);
    const ok = new Recorded(e, { fetchFn: okFetch([]), enabled: true });
    ok.update('siege', 'missile');
    await flush();
    ok.update('siege', 'missile');
    await flush();
    expect(ok.update('siege', 'missile')).toBe(true);
    expect(ok.cur.name).toBe('artillery-siege');
  });

  it('plays stings once loaded and falls back before that', async () => {
    const e = fakeEngine();
    const r = new Recorded(e, { fetchFn: okFetch([]), enabled: true });
    expect(r.sting('sting-victory')).toBe(false);
    r.update('siege', 'mortar');
    await flush();
    r.update('siege', 'mortar');
    await flush();
    expect(r.sting('sting-flagship', { duck: true })).toBe(true);
    expect(e.ducked).toBe(1);
    e.settings.muted = true;
    expect(r.sting('sting-victory')).toBe(false);
  });

  it('keeps only a few loops decoded', async () => {
    const e = fakeEngine();
    const r = new Recorded(e, { fetchFn: okFetch([]), enabled: true });
    for (const m of ['calm', 'build', 'siege', 'mend', 'build', 'siege']) {
      r.update(m, 'trebuchet');
      await flush();
      r.update(m, 'trebuchet');
      await flush();
    }
    expect([...r.decoded.keys()].filter((n) => LOOPS[n]).length).toBeLessThanOrEqual(3);
  });
});

describe('generated score', () => {
  it('stays silent whenever recordings can load', async () => {
    const { Music } = await import('../src/audio/music.js');
    const e = fakeEngine();
    expect(new Music(e, { fetchFn: okFetch([]), enabled: true }).procOn).toBe(false);
    expect(new Music(e, { enabled: false }).procOn).toBe(true);
  });
});
