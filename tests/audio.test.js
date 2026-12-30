import { describe, it, expect, vi } from 'vitest';
import { loadAudioSettings, saveAudioSettings, AUDIO_DEFAULTS, sliderGain } from '../src/audio/settings.js';
import { AudioEngine, softClip } from '../src/audio/engine.js';
import { Sfx } from '../src/audio/sfx.js';
import { Samples } from '../src/audio/samples.js';
import { PACKS } from '../src/audio/clips.js';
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

// Just enough of an audio context to build the mixer and count what it does.
class FakeContext {
  constructor(opts) {
    Object.assign(this, { opts, currentTime: 1, state: 'running', sampleRate: 8000, baseLatency: 0.04, destination: {} });
    const param = () => {
      const p = { value: 0, log: [] };
      for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues', 'cancelAndHoldAtTime']) {
        p[m] = (...a) => p.log.push([m, ...a]);
      }
      return p;
    };
    const node = () => {
      const n = { off: 0, connect: () => {}, disconnect: () => n.off++, start: () => {}, stop: () => {} };
      for (const k of ['gain', 'pan', 'frequency', 'Q', 'detune', 'playbackRate', 'threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = param();
      return n;
    };
    for (const k of ['Gain', 'DynamicsCompressor', 'WaveShaper', 'Convolver', 'StereoPanner', 'BiquadFilter', 'Oscillator', 'BufferSource']) this[`create${k}`] = node;
    this.createBuffer = (ch, len, rate) => ({ duration: len / rate, getChannelData: () => new Float32Array(len) });
  }
}

// Sounds whose packs have all arrived.
const loaded = (e) => {
  const s = new Samples(e, { fetchFn: null });
  for (const name of Object.keys(PACKS)) s.packs.set(name, { name });
  return s;
};

describe('mixing many sounds', () => {
  const start = (touch) => {
    vi.useFakeTimers();
    vi.stubGlobal('AudioContext', FakeContext);
    const e = new AudioEngine({ storage: memStore(), touch });
    e.unlock();
    return e;
  };
  const done = () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };

  it('always plays a new sound, fading out the one nearest its end', () => {
    const e = start(true);
    const dying = e.voice({ life: 0.2 });
    for (let i = 1; i < e.maxVoices; i++) expect(e.voice({ life: 2 })).not.toBeNull();
    e.ctx.currentTime += 0.15;
    expect(e.voice({ life: 2 })).not.toBeNull();
    expect(e.playing).toHaveLength(e.maxVoices);
    expect(dying.gain.log.at(-1).slice(0, 2)).toEqual(['setTargetAtTime', 0]);
    expect(dying.off).toBe(0); // still connected while it fades
    vi.advanceTimersByTime(250);
    expect(dying.off).toBe(1);
    done();
  });

  it('waits for the audio clock before ending a sound', () => {
    const e = start(false);
    const v = e.voice({ life: 0.5 });
    vi.advanceTimersByTime(3000); // the tab was hidden: the audio clock stood still
    expect(v.off).toBe(0);
    e.ctx.currentTime += 3;
    vi.advanceTimersByTime(3000);
    expect(v.off).toBe(1);
    expect(e.playing).toHaveLength(0);
    done();
  });

  it('starts sounds past the buffer being played, with more buffer on touch', () => {
    const e = start(true);
    expect(e.now).toBeGreaterThan(e.ctx.currentTime + e.ctx.baseLatency);
    expect(e.ctx.opts.latencyHint).toBeGreaterThan(0.03);
    done();
  });

  it('plays two equal blasts at the same moment once, and a bigger one again', () => {
    const e = start(true);
    const s = new Sfx(e, loaded(e));
    s.explosion(0.5);
    s.explosion(0.5);
    expect(e.playing).toHaveLength(1);
    s.explosion(0.9);
    expect(e.playing).toHaveLength(2);
    done();
  });

  it('never lets the output reach full scale', () => {
    expect(softClip(0.5)).toBe(0.5);
    let was = -2;
    for (let x = -4; x <= 4; x += 0.01) {
      const y = softClip(x);
      expect(Math.abs(y)).toBeLessThan(1);
      expect(y).toBeGreaterThanOrEqual(was);
      was = y;
    }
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
