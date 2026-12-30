import { PACKS, CLIPS, ERA_PACKS, ALWAYS } from './clips.js';

// The recorded sound effects. They live in public/sfx as a few packs, each one
// MP3 holding many sounds end to end; clips.js says where each sound sits.
//
// Packs are fetched one at a time and decoded straight away, so a sound is
// ready the moment it is wanted. The packs of eras no longer in play are
// dropped, as a decoded minute takes about 10 MB. A sound whose pack has not
// arrived yet is skipped, and its pack moves to the front of the queue.

const TRIES = 3;

export class Samples {
  constructor(engine, { base = './sfx/', fetchFn, decode } = {}) {
    this.e = engine;
    this.base = base;
    this.fetchFn = fetchFn || (globalThis.fetch ? globalThis.fetch.bind(globalThis) : null);
    this.decodeFn = decode || decodeAudio;
    this.packs = new Map(); // name -> AudioBuffer
    this.tries = new Map(); // name -> failed loads
    this.queue = [];
    this.loading = new Set();
    this.pumping = false;
    this.wanted = new Set(ALWAYS);
    this.last = new Map(); // clip name -> version played last
  }

  // Loads these packs, first ones first, ahead of anything already waiting.
  request(names) {
    const fresh = names.filter((n) => PACKS[n] && !this.packs.has(n) && !this.loading.has(n) && (this.tries.get(n) || 0) < TRIES);
    this.queue = [...fresh, ...this.queue.filter((n) => !fresh.includes(n))];
    this.pump();
  }

  // The packs an era needs, on top of the ones always kept. `more` adds eras,
  // for the opening film that shows them all.
  era(id, more = []) {
    const eras = [id, ...more].flatMap((x) => ERA_PACKS[x] || []);
    this.wanted = new Set(['core', 'battle', ...eras, ...ALWAYS]); // in the order they load
    for (const name of [...this.packs.keys()]) if (!this.wanted.has(name)) this.packs.delete(name);
    this.queue = this.queue.filter((n) => this.wanted.has(n));
    this.request([...this.wanted]);
  }

  // Keeps a pack for as long as the era lasts.
  keep(name) {
    if (this.wanted.has(name)) return;
    this.wanted.add(name);
    this.request([name]);
  }

  async pump() {
    if (this.pumping || !this.fetchFn) return;
    this.pumping = true;
    while (this.queue.length) await this.load(this.queue.shift());
    this.pumping = false;
  }

  // Loads a pack at once, without waiting for its turn.
  async load(name, priority = 'low') {
    this.wanted.add(name);
    if (!this.fetchFn || this.packs.has(name) || this.loading.has(name)) return;
    this.loading.add(name);
    try {
      const res = await this.fetchFn(`${this.base}${PACKS[name]}`, { priority });
      if (!res.ok) throw new Error(`sfx ${name}: ${res.status}`);
      const buf = await this.decodeFn(await res.arrayBuffer(), this.e.ctx);
      if (this.wanted.has(name)) this.packs.set(name, buf);
    } catch {
      this.tries.set(name, (this.tries.get(name) || 0) + 1);
    }
    this.loading.delete(name);
  }

  // A version of a sound, never the same one twice running:
  // { buf, start, secs, gain, peak }, or null while its pack is not here.
  pick(name) {
    const clip = CLIPS[name];
    if (!clip) return null;
    const buf = this.packs.get(clip.pack);
    if (!buf) {
      this.wanted.add(clip.pack);
      this.request([clip.pack]);
      return null;
    }
    const n = clip.takes.length;
    let i = Math.floor(Math.random() * n);
    if (n > 1 && i === this.last.get(name)) i = (i + 1) % n;
    this.last.set(name, i);
    const [start, secs, peak = 0] = clip.takes[i];
    return { buf, start, secs, peak, gain: clip.gain };
  }

  // Starts a picked clip into `dest`. `at` is the audio time, `from` how far
  // into the clip to begin, and `secs` cuts it short with a fade.
  // Returns the source and the seconds it will be heard for.
  start(clip, dest, { at = this.e.now, rate = 1, gain = 1, from = 0, secs = Infinity } = {}) {
    const ctx = this.e.ctx;
    const src = ctx.createBufferSource();
    src.buffer = clip.buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    const level = clip.gain * gain;
    const whole = (clip.secs - from) / rate;
    const heard = Math.min(whole, secs);
    g.gain.setValueAtTime(from > 0 ? 0 : level, at);
    if (from > 0) g.gain.linearRampToValueAtTime(level, at + 0.01);
    if (heard < whole) {
      const fade = Math.min(0.12, heard * 0.4);
      g.gain.setValueAtTime(level, at + heard - fade);
      g.gain.linearRampToValueAtTime(0, at + heard);
    }
    src.connect(g);
    g.connect(dest);
    src.start(at, clip.start + from, heard * rate);
    src.onended = () => g.disconnect();
    return { src, gain: g, secs: heard };
  }

  // A background sound that repeats without a seam: silent until its gain is
  // raised. Null while its pack is not here.
  loop(name, dest) {
    const clip = this.pick(name);
    if (!clip) return null;
    const ctx = this.e.ctx;
    const src = ctx.createBufferSource();
    src.buffer = clip.buf;
    src.loop = true;
    src.loopStart = clip.start;
    src.loopEnd = clip.start + clip.secs;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    gain.connect(dest);
    src.start(this.e.now, clip.start + Math.random() * clip.secs);
    return { src, gain, level: clip.gain };
  }
}

// Decoding needs a context, but not one that is allowed to make a sound, so
// packs can be ready before the first tap.
function decodeAudio(data, ctx) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  const c = ctx || new Offline(1, 1, 44100);
  return new Promise((resolve, reject) => {
    const r = c.decodeAudioData(data, resolve, reject); // older Safari only has the callback form
    if (r && r.then) r.then(resolve, reject);
  });
}
