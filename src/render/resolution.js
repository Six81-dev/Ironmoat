// Keeps the frame rate up by trading sharpness: when frames run slow for a
// while the scene is drawn at a lower pixel ratio, and it climbs back when
// there is clearly room. A level that proved too slow is not tried again soon.

const WINDOW = 1; // seconds averaged per decision
const SLOW = 1 / 42;
const FAST = 1 / 56;
const STEP = 0.2;
const CALM = 6; // good windows in a row before trying sharper
const RETRY = 60; // seconds before a level that failed may be tried again

export class ResolutionGovernor {
  constructor(max, min = Math.min(1, max)) {
    this.max = max;
    this.min = min;
    this.ratio = max;
    this.ceiling = max;
    this.reset();
  }

  reset() {
    this.sum = 0;
    this.frames = 0;
    this.calm = 0;
    this.sinceFail = 0;
  }

  // Feed one frame's real duration in seconds. Returns true when `ratio`
  // changed. Long gaps (a hidden tab, a loading hitch) are ignored.
  frame(dt) {
    if (!(dt > 0) || dt > 0.25) return false;
    this.sum += dt;
    this.frames++;
    if (this.sum < WINDOW) return false;
    const avg = this.sum / this.frames;
    this.sinceFail += this.sum;
    this.sum = 0;
    this.frames = 0;
    const before = this.ratio;
    if (avg > SLOW) {
      this.calm = 0;
      this.ceiling = Math.max(this.min, this.ratio - STEP);
      this.sinceFail = 0;
      this.ratio = this.ceiling;
    } else if (avg < FAST) {
      if (this.sinceFail > RETRY) this.ceiling = this.max;
      if (++this.calm >= CALM && this.ratio < this.ceiling) {
        this.calm = 0;
        this.ratio = Math.min(this.ceiling, this.ratio + STEP);
      }
    } else this.calm = 0;
    return this.ratio !== before;
  }
}
