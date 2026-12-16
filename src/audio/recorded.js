import { LOOPS, STINGS, trackFor, nextTrack, eraFiles, toNextBar } from './tracks.js';

// Plays the recorded loops and stings in public/music on top of the
// generated score in music.js, which stays as the fallback.
//
// Nothing loads until audio unlocks. Then files for the era in play are
// fetched one at a time, at low priority, the wanted track first. Only the
// playing loop and the one most likely to come next are kept decoded (a
// decoded minute of stereo is ~20 MB), so a phone holds at most a few.
// Until a loop is ready the generated score plays; when it is ready the
// recording fades in on the next bar line.

const FADE = 1.5; // seconds, crossfade between loops
const LEVEL = 0.5; // recordings are mastered loud; this sits them under the sfx
const STING_LEVEL = 0.6;
const KEEP_DECODED = 3;

export class Recorded {
  constructor(engine, { base = './music/', fetchFn, enabled } = {}) {
    this.e = engine;
    this.base = base;
    this.fetchFn = fetchFn || (globalThis.fetch ? globalThis.fetch.bind(globalThis) : null);
    const saveData = !!globalThis.navigator?.connection?.saveData;
    this.enabled = enabled ?? (!!this.fetchFn && !saveData);
    this.bytes = new Map(); // name -> ArrayBuffer, or null once it has failed
    this.decoded = new Map(); // name -> AudioBuffer, oldest first
    this.decoding = new Map(); // name -> Promise
    this.queue = [];
    this.fetching = false;
    this.cur = null; // { name, src, gain, t0 } where t0 is when loop body time 0 played
    this.wantName = undefined;
    this.era = null;
  }

  // Called every frame with the wanted mood and era. Returns true while a
  // recording is carrying the music (the generated score should be quiet).
  update(mood, era) {
    if (!this.enabled || !this.e.running) return !!this.cur;
    const name = mood === 'off' ? null : trackFor(mood, era);
    if (name !== this.wantName || era !== this.era) {
      this.wantName = name;
      this.era = era;
      if (name || mood !== 'off') this.request(eraFiles(era, name));
    }
    if (name) {
      this.decode(name);
      const next = nextTrack(name, era);
      if (next) this.decode(next);
    }
    this.warmStings(STINGS);
    const curName = this.cur ? this.cur.name : null;
    if (name !== curName) {
      if (!name) this.stop(mood === 'off' ? 0.8 : FADE);
      else if (this.decoded.has(name)) this.start(name);
      else if (this.cur) this.stop(FADE); // the generated score covers until it's ready
    }
    return !!this.cur;
  }

  // ---- loading -----------------------------------------------------------

  request(names) {
    // Wanted files jump the queue, in order.
    const fresh = names.filter((n) => !this.bytes.has(n));
    this.queue = [...fresh, ...this.queue.filter((n) => !fresh.includes(n))];
    this.pump();
  }

  async pump() {
    if (this.fetching) return;
    this.fetching = true;
    while (this.queue.length) {
      const name = this.queue.shift();
      if (this.bytes.has(name)) continue;
      let data = null;
      try {
        const res = await this.fetchFn(`${this.base}${name}.mp3`, { priority: 'low' });
        if (res.ok) data = await res.arrayBuffer();
      } catch {
        data = null;
      }
      this.bytes.set(name, data);
    }
    this.fetching = false;
  }

  decode(name) {
    if (this.decoded.has(name) || this.decoding.has(name)) return;
    const data = this.bytes.get(name);
    if (!data || !this.e.ctx) return; // not fetched yet, or failed
    const ctx = this.e.ctx;
    const p = new Promise((resolve, reject) => {
      // Older Safari only has the callback form.
      const r = ctx.decodeAudioData(data.slice(0), resolve, reject);
      if (r && r.then) r.then(resolve, reject);
    })
      .then((buf) => {
        this.decoded.set(name, buf);
        this.evict();
      })
      .catch(() => this.bytes.set(name, null))
      .finally(() => this.decoding.delete(name));
    this.decoding.set(name, p);
  }

  // Drop decoded loops beyond the few we need. Stings are small and kept.
  evict() {
    const keep = new Set([this.wantName, nextTrack(this.wantName, this.era), this.cur && this.cur.name]);
    const loops = [...this.decoded.keys()].filter((n) => LOOPS[n]);
    let extra = loops.length - KEEP_DECODED;
    for (const n of loops) {
      if (extra <= 0) break;
      if (keep.has(n)) continue;
      this.decoded.delete(n);
      extra--;
    }
  }

  // ---- playback ----------------------------------------------------------

  start(name) {
    const ctx = this.e.ctx;
    const loop = LOOPS[name];
    const now = ctx.currentTime;
    // Land on the next bar of whatever recording is playing now.
    const when = this.cur ? now + toNextBar(now - this.cur.t0, LOOPS[this.cur.name]) : now + 0.05;
    const src = ctx.createBufferSource();
    src.buffer = this.decoded.get(name);
    src.loop = true;
    src.loopStart = loop.start;
    src.loopEnd = loop.end;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(LEVEL, when + FADE);
    src.connect(gain);
    gain.connect(this.e.duck);
    src.start(when, loop.start);
    this.stop(FADE, when);
    this.cur = { name, src, gain, t0: when };
  }

  stop(fade = FADE, at = this.e.now) {
    const c = this.cur;
    if (!c) return;
    this.cur = null;
    const g = c.gain.gain;
    const now = this.e.now;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.setValueAtTime(g.value, Math.max(now, at));
    g.linearRampToValueAtTime(0.0001, Math.max(now, at) + fade);
    try {
      c.src.stop(Math.max(now, at) + fade + 0.05);
    } catch {
      // already stopped
    }
    c.src.onended = () => {
      try {
        c.gain.disconnect();
      } catch {
        // already gone
      }
    };
  }

  // Play a sting if it's ready. Returns false so the caller can fall back
  // to the generated fanfare. `duck` lowers the music under it.
  sting(name, { duck = false } = {}) {
    if (!this.enabled || !this.e.running || this.e.settings.muted) return false;
    const buf = this.decoded.get(name);
    if (!buf) {
      this.decode(name);
      return false;
    }
    const ctx = this.e.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = STING_LEVEL;
    src.connect(gain);
    gain.connect(this.e.music);
    src.onended = () => gain.disconnect();
    src.start(ctx.currentTime + 0.02);
    if (duck) this.e.duckMusic(0.7, Math.max(0.5, buf.duration - 1.5));
    return true;
  }

  // Decode the stings as soon as their bytes arrive, so they're instant.
  warmStings(names) {
    for (const n of names) if (this.bytes.get(n)) this.decode(n);
  }
}
