import { glide } from './engine.js';

// The music of the opening film: one track cut to the length of the film, so
// its bars fall on the film's cuts. The film's clock follows it.

const NAME = 'opening';
const LEVEL = 0.62;

export class OpeningTrack {
  // `rec` loads and decodes it, along with the title track that follows.
  constructor(engine, rec) {
    this.e = engine;
    this.rec = rec;
    this.on = false;
    this.src = null;
  }

  load() {
    if (this.rec.enabled) this.rec.request([NAME, 'title']);
  }

  // The film starts, `from` seconds in. The track joins as soon as it is ready.
  begin(from) {
    this.load();
    this.on = true;
    this.time = from;
  }

  // Film time, given what the clock on the wall makes it.
  follow(time, dt) {
    this.time = time;
    if (!this.on || !this.e.running) return time;
    this.rec.decode('title');
    if (!this.src) {
      const buf = this.rec.decoded.get(NAME);
      if (buf) this.play(buf);
      else this.rec.decode(NAME);
      return time;
    }
    const heard = this.e.ctx.currentTime - this.t0;
    // Behind the music, catch up at once; ahead of it, ease off.
    if (heard > time + 0.03) this.time = heard;
    else if (heard < time - 0.03) this.time = time - dt * 0.3;
    return this.time;
  }

  play(buf) {
    const ctx = this.e.ctx;
    const when = ctx.currentTime + 0.05;
    const from = this.time + 0.05;
    this.t0 = when - from;
    if (from >= buf.duration) return;
    this.src = ctx.createBufferSource();
    this.src.buffer = buf;
    this.gain = ctx.createGain();
    this.gain.gain.setValueAtTime(0.0001, when);
    this.gain.gain.linearRampToValueAtTime(LEVEL, when + 0.03);
    this.src.connect(this.gain);
    this.gain.connect(this.e.duck);
    this.src.start(when, from);
  }

  stop(fade = 0.5) {
    this.on = false;
    const { src, gain } = this;
    this.src = this.gain = null;
    if (!src) return;
    const t = this.e.now;
    glide(gain.gain, 0, t, fade);
    src.onended = () => gain.disconnect();
    src.stop(t + fade + 0.05);
  }
}
