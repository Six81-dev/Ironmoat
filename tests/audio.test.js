import { describe, it, expect } from 'vitest';
import { loadAudioSettings, saveAudioSettings, AUDIO_DEFAULTS, sliderGain } from '../src/audio/settings.js';
import { AudioEngine } from '../src/audio/engine.js';
import { SoundDirector } from '../src/audio/director.js';
import { _test } from '../src/audio/music.js';
import { Game } from '../src/game.js';

const memStore = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

describe('audio settings', () => {
  it('defaults when nothing is stored or storage is broken', () => {
    expect(loadAudioSettings(memStore())).toEqual({ ...AUDIO_DEFAULTS });
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadAudioSettings(broken)).toEqual({ ...AUDIO_DEFAULTS });
    expect(() => saveAudioSettings(AUDIO_DEFAULTS, broken)).not.toThrow();
  });

  it('round-trips and clamps', () => {
    const s = memStore();
    saveAudioSettings({ master: 2, sfx: -1, music: 0.3, ambience: 'x', muted: true }, s);
    const got = loadAudioSettings(s);
    expect(got).toEqual({ master: 1, sfx: 0, music: 0.3, ambience: AUDIO_DEFAULTS.ambience, muted: true });
  });

  it('slider curve is monotonic from 0 to 1', () => {
    expect(sliderGain(0)).toBe(0);
    expect(sliderGain(1)).toBe(1);
    expect(sliderGain(0.5)).toBeLessThan(0.5);
  });

  it('engine keeps settings without an audio context', () => {
    const store = memStore();
    const e = new AudioEngine({ storage: store });
    let seen = null;
    e.onChange((s) => (seen = s.muted));
    e.toggleMute();
    expect(seen).toBe(true);
    expect(new AudioEngine({ storage: store }).settings.muted).toBe(true);
    expect(e.voice()).toBeNull();
  });
});

describe('sound director', () => {
  it('ignores events and updates until audio is unlocked', () => {
    const d = new SoundDirector(new AudioEngine({ storage: memStore() }));
    const g = new Game({ seed: 3 });
    d.setGame(g);
    const k = g.keeps[0];
    g.chooseKeep(k.x, k.y);
    expect(() => {
      d.handleEvents(g.drainEvents(), g);
      d.update(g);
    }).not.toThrow();
  });
});

describe('music', () => {
  it('motifs stay in range and snap strong beats to chord tones', () => {
    const { makeMotif, snap } = _test;
    for (let i = 0; i < 50; i++) {
      const m = makeMotif();
      expect(m).toHaveLength(16);
      for (const n of m) if (n !== null) expect(n).toBeGreaterThanOrEqual(0) && expect(n).toBeLessThanOrEqual(11);
    }
    // D minor chord: strong beats land on D, F or A.
    for (let deg = 0; deg < 12; deg++) expect([2, 5, 9]).toContain(snap(deg, 0, [0, 3, 7], true) % 12);
  });

  it('every era has an instrument group', () => {
    for (const id of ['catapult', 'trebuchet', 'cannon', 'mortar', 'artillery', 'missile']) expect(_test.GROUP[id]).toBeTruthy();
  });
});
