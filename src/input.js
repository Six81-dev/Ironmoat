import { PHASE } from './game.js';
import { pieceAnchor } from './pieces.js';
import { CONFIG } from './config.js';
import { powerAim } from './powers.js';
import { twoFinger, angleDelta, gestureLive, nearRect } from './touch.js';

// Held keys that pan the camera: [right, forward] in screen terms.
const PAN_KEYS = {
  w: [0, 1],
  arrowup: [0, 1],
  s: [0, -1],
  arrowdown: [0, -1],
  a: [-1, 0],
  arrowleft: [-1, 0],
  d: [1, 0],
  arrowright: [1, 0],
};
const PAN_SPEED = 18; // tiles per second at the default zoom

// Turns mouse, touch and keyboard into game actions and keeps the cursor state
// the view needs for ghosts and the reticle.
//
// Touch works like a map app: one finger drags the map, a tap (finger up
// without sliding) picks a keep, places a weapon or fires, two fingers pinch
// to zoom, twist to turn and slide up or down together to tilt. Nothing acts
// when a gesture starts, so a pan never fires a stray shot.
//
// Mend on a touch screen uses a straight top-down view: the stone sits at a
// pad position that the on-screen D-pad nudges a tile at a time; the Place
// button drops it, and a tap on the map drops it right there. A finger that
// goes down on or near the stone picks it up instead of panning: the stone
// floats `dragLiftPx` above the fingertip and follows it, and stays where the
// finger lifts until Place (or a tap on the stone) drops it. Twist and tilt
// are off so the view stays top-down. A quick two-finger tap rotates the stone.
// A tap in the gaps of the D-pad or within `padMarginPx` of it is a missed
// arrow, so it never drops the stone; drags that start there still work.
export class Input {
  constructor(view, { onPause, touchCfg = CONFIG.touch, touch = false, padRect = () => null } = {}) {
    this.view = view;
    this.onPause = onPause;
    this.touchCfg = touchCfg;
    this.touch = touch; // touch-screen play: Mend uses the D-pad
    this.padRect = padRect; // where the D-pad is on screen (a DOMRect)
    this.pad = null; // touch Mend: centre of the stone in hand, in tiles
    this.padHold = null; // a held D-pad arrow: { dx, dy, wait }
    this.grab = null; // touch Mend: { id, moved } while a finger holds the stone
    this.state = { hasCursor: false, fx: 0, fy: 0 };
    this.client = null;
    this.previewKey = '';
    this.enabled = false;
    this.touches = new Map(); // pointerId -> { x, y, x0, y0 }
    this.multi = null; // two-finger gesture: { t0, ok }
    this.pinch = null; // last two-finger midpoint, spread and angle
    this.pinchStart = null; // the same when the gesture (re)started
    this.live = null; // which of zoom and twist have kicked in (gestureLive)
    this.tapOk = false; // the current one-finger touch is still a clean tap
    this.aiming = false; // choosing where the special power falls
    this.press = null; // while aiming, where the press began: { id, x, y }
    this.panKeys = new Set(); // held camera keys (see PAN_KEYS)

    const c = view.canvas;
    c.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') this.onTouchMove(e);
      else this.client = [e.clientX, e.clientY];
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerType !== 'touch' && e.button === 0) this.releasePower();
    });
    c.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'touch') this.client = null;
    });
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.onTouchDown(e);
      else this.onPointerDown(e);
    });
    const up = (e) => {
      if (e.pointerType === 'touch') this.onTouchUp(e, e.type === 'pointercancel');
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => this.panKeys.delete(PAN_KEYS[e.key.toLowerCase()] ? e.key.toLowerCase() : ''));
    window.addEventListener('blur', () => this.panKeys.clear());
  }

  // Held controls, called each frame with the real frame time: a held D-pad
  // arrow repeats, and held WASD or arrow keys pan (C recentres), which works
  // while paused too.
  tick(dt) {
    const hold = this.padHold;
    if (hold) {
      if (!this.padActive()) this.padHold = null; // Mend ended under the finger
      else {
        hold.wait -= dt;
        for (let n = 0; hold.wait <= 0 && n < 4; n++) {
          this.nudge(hold.dx, hold.dy);
          hold.wait += this.touchCfg.padRepeatMs / 1000;
        }
        hold.wait = Math.max(hold.wait, 0);
      }
    }
    if (!this.panKeys.size) return;
    let right = 0;
    let fwd = 0;
    for (const k of this.panKeys) {
      right += PAN_KEYS[k][0];
      fwd += PAN_KEYS[k][1];
    }
    if (right || fwd) this.view.panBy(right * PAN_SPEED * dt, fwd * PAN_SPEED * dt);
  }

  // ---- the special power --------------------------------------------------

  // The power button, or F: start choosing where it falls, or think better of
  // it. While aiming, a tap or click lets it go; on a power that falls along
  // a line, dragging before letting go turns the line.
  togglePower() {
    if (!this.enabled || !this.game) return;
    this.aiming = !this.aiming && this.game.powerReady;
    this.press = null;
  }

  beginPress(id, x, y) {
    this.press = { id, x, y };
    this.client = [x, y];
  }

  // Lets the power go where it is aimed.
  releasePower() {
    if (!this.press) return;
    this.refresh();
    const a = this.state.powerAim;
    this.press = null;
    if (!a || !this.enabled) return;
    if (this.game.usePower(a.x, a.y, [a.dx, a.dy])) {
      this.aiming = false;
      if (navigator.vibrate) navigator.vibrate([20, 40, 60]);
    }
  }

  // The aim under the cursor or finger, for refresh().
  aimPower(p) {
    const from = this.press && this.view.groundPoint(this.press.x, this.press.y, -0.15);
    if (!from || this.game.era.power.radius) return powerAim(this.game, p.x, p.y);
    const turned = Math.hypot(this.client[0] - this.press.x, this.client[1] - this.press.y) > this.touchCfg.tapSlopPx * 2;
    return powerAim(this.game, from.x, from.y, turned ? [p.x - from.x, p.y - from.y] : null);
  }

  // ---- touch -------------------------------------------------------------

  // True while the touch D-pad steers the stone (touch-screen Mend). Puts
  // the stone by the home keep the first time.
  padActive() {
    const g = this.game;
    if (!this.touch || !g || g.phase !== PHASE.MEND || g.warning || !g.piece) return false;
    if (!this.pad) {
      const home = g.keeps.find((k) => k.home) || g.keeps[0];
      this.pad = home ? [home.x + 1, home.y - 2] : [g.w / 2, g.h / 2];
      this.clampPad();
    }
    return true;
  }

  clampPad() {
    const g = this.game;
    this.pad[0] = Math.min(g.w - 0.5, Math.max(0.5, this.pad[0]));
    this.pad[1] = Math.min(g.h - 0.5, Math.max(0.5, this.pad[1]));
  }

  // D-pad: move the stone `dx`, `dy` tiles.
  nudge(dx, dy) {
    if (!this.enabled || !this.padActive()) return;
    this.pad[0] += dx;
    this.pad[1] += dy;
    this.clampPad();
  }

  // A D-pad arrow went down: move now, then repeat while held (see tick).
  padPress(dx, dy) {
    this.nudge(dx, dy);
    this.padHold = { dx, dy, wait: this.touchCfg.padDelayMs / 1000 };
  }

  padRelease() {
    this.padHold = null;
  }

  // Place button: drop the stone where the D-pad put it.
  placePad() {
    if (!this.enabled || !this.padActive()) return false;
    this.refresh();
    const s = this.state;
    const ok = !!s.pieceAnchor && this.game.tryDrop(s.pieceAnchor[0], s.pieceAnchor[1]);
    if (ok && navigator.vibrate) navigator.vibrate(12);
    return ok;
  }

  // True when a finger at (x, y) is on the stone in hand or within
  // `grabPx` of it (touch Mend), so it picks the stone up instead of panning.
  onStone(x, y) {
    if (!this.enabled || !this.padActive()) return false;
    this.refresh();
    const s = this.state;
    const p = this.view.groundPoint(x, y);
    if (!p || !s.pieceAnchor || !s.pieceCells) return false;
    // The grab reach in tiles: grabPx on screen, at least one tile.
    const q = this.view.groundPoint(x + this.touchCfg.grabPx, y);
    const reach = Math.max(1, q ? Math.hypot(q.x - p.x, q.y - p.y) : 1);
    return s.pieceCells.some(([cx, cy]) => {
      const x0 = s.pieceAnchor[0] + cx;
      const y0 = s.pieceAnchor[1] + cy;
      const dx = Math.max(x0 - p.x, 0, p.x - (x0 + 1));
      const dy = Math.max(y0 - p.y, 0, p.y - (y0 + 1));
      return Math.hypot(dx, dy) <= reach;
    });
  }

  // Put the held stone `dragLiftPx` above the finger (less near the top
  // edge of the screen, so it can still reach the top row).
  aimLifted(x, y) {
    const rect = this.view.canvas.getBoundingClientRect();
    const ly = y - Math.min(this.touchCfg.dragLiftPx, Math.max(0, y - rect.top));
    const p = this.view.groundPoint(x, ly) || this.view.groundPoint(x, y);
    if (!p) return;
    this.pad = [p.x, p.y];
    this.clampPad();
  }

  onTouchDown(e) {
    if (!this.enabled || !this.game) return;
    const t = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, px: e.clientX, py: e.clientY };
    this.touches.set(e.pointerId, t);
    const g = this.game;
    if (this.touches.size === 1) {
      this.tapOk = true;
      this.multi = null;
      if (this.aiming && g.powerReady) {
        this.beginPress(e.pointerId, t.x, t.y);
        return;
      }
      this.grab = this.onStone(t.x, t.y) ? { id: e.pointerId, moved: false } : null;
      // Show the keep or weapon ghost under the finger. The Siege reticle
      // stays at the last shot until this turns out to be a tap.
      if (g.phase !== PHASE.SIEGE && !this.padActive()) this.client = [t.x, t.y];
    } else {
      // A second finger: a pinch, twist, tilt or two-finger tap, never an
      // action. It also lets go of a held stone (it stays where it is).
      this.tapOk = false;
      this.grab = null;
      if (g.phase !== PHASE.SIEGE || this.press) this.client = null;
      this.press = null;
      this.multi = this.touches.size === 2 ? { t0: e.timeStamp, ok: true } : null;
      this.startPinch();
    }
  }

  // Two fingers pinch, twist and tilt; a third finger is ignored. Zoom, twist
  // and tilt only start past a small threshold, and the fingers' midpoint
  // drags the map like one finger does.
  startPinch() {
    const [a, b] = this.touches.values();
    this.pinch = this.touches.size >= 2 ? twoFinger(a, b) : null;
    this.pinchStart = this.pinch;
    if (!this.pinch) this.live = null;
    else if (!this.live) this.live = { zoom: false, twist: false, tilt: false };
  }

  movePinch() {
    if (!this.pinch || this.touches.size < 2) return;
    const [a, b] = this.touches.values();
    const now = twoFinger(a, b);
    const prev = this.pinch;
    const topDown = this.padActive() || this.view.topDown;
    const allow = { twist: !topDown, tilt: !topDown };
    this.live = gestureLive(this.pinchStart, now, this.touchCfg, this.live, allow);
    if (this.live.tilt) {
      this.view.tiltBy(now.mid[1] - prev.mid[1]);
    } else {
      const scale = this.live.zoom && prev.dist > 8 && now.dist > 8 ? now.dist / prev.dist : 1;
      const turn = this.live.twist ? angleDelta(prev.angle, now.angle) : 0;
      this.view.touchGesture(prev.mid, now.mid, scale, turn);
    }
    this.pinch = now;
  }

  onTouchMove(e) {
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    t.x = e.clientX;
    t.y = e.clientY;
    if (this.press && this.press.id === e.pointerId) {
      this.client = [t.x, t.y];
      return;
    }
    if (Math.hypot(t.x - t.x0, t.y - t.y0) > this.touchCfg.tapSlopPx) {
      this.tapOk = false;
      if (this.multi) this.multi.ok = false;
    }
    if (this.pinch) {
      this.movePinch();
    } else if (this.grab && this.grab.id === e.pointerId) {
      // Dragging the stone: it rides above the fingertip so the finger
      // doesn't hide it. Inside the tap slop it stays put, so a tap on the
      // stone drops it where it already is.
      if (!this.tapOk && this.padActive()) {
        this.grab.moved = true;
        this.aimLifted(t.x, t.y);
      }
    } else if (this.touches.size === 1 && !this.tapOk) {
      // One finger past the tap slop drags the map; the ground under the
      // finger stays under it (including the slop it already moved).
      this.view.touchGesture([t.px, t.py], [t.x, t.y], 1, 0);
      t.px = t.x;
      t.py = t.y;
      if (this.game.phase !== PHASE.SIEGE) this.client = null;
    }
  }

  onTouchUp(e, cancelled) {
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    this.touches.delete(e.pointerId);
    // Lifting one of three fingers re-anchors the pinch; down to one ends it
    // and the finger left carries on dragging from where it is.
    if (this.pinch) this.startPinch();
    for (const o of this.touches.values()) {
      o.px = o.x;
      o.py = o.y;
    }
    const g = this.game;
    if (this.press && this.press.id === e.pointerId) {
      if (cancelled) this.press = null;
      else this.releasePower();
      this.client = null;
      return;
    }
    if (this.multi) {
      if (this.touches.size === 0) {
        const quick = e.timeStamp - this.multi.t0 <= this.touchCfg.tapMs;
        if (this.multi.ok && quick && !cancelled) this.rotate();
        this.multi = null;
      }
      return;
    }
    const grab = this.grab && this.grab.id === e.pointerId ? this.grab : null;
    if (grab) {
      this.grab = null;
    }
    if (this.touches.size > 0 || !g) return;
    if (this.tapOk && !cancelled && this.enabled) {
      if (this.padActive() && nearRect(this.padRect(), t.x0, t.y0, this.touchCfg.padMarginPx)) {
        // A thumb that missed the D-pad: not a drop.
      } else if (grab && this.padActive()) {
        // A tap on the stone drops it where it is.
        this.placePad();
      } else if (this.padActive()) {
        // Mend: a tap drops the stone where it lands.
        const p = this.view.groundPoint(t.x, t.y);
        if (p) {
          this.pad = [p.x, p.y];
          this.clampPad();
          this.placePad();
        }
      } else {
        this.client = [t.x, t.y];
        this.act();
      }
    }
    if (g.phase !== PHASE.SIEGE) this.client = null;
  }

  // Rotate the stone in hand (keyboard R, right-click, the on-screen button or
  // a two-finger tap).
  rotate() {
    if (this.enabled && this.game && this.game.phase === PHASE.MEND) this.game.rotatePiece();
  }

  setGame(game) {
    this.game = game;
    this.aiming = false;
    this.press = null;
    this.previewKey = '';
  }

  refresh() {
    const g = this.game;
    const s = this.state;
    const pad = this.padActive();
    if (this.aiming && !g.powerReady) {
      this.aiming = false;
      this.press = null;
    }
    s.powerAim = null;
    s.hasCursor = (pad || !!this.client) && this.enabled;
    if (!s.hasCursor) return;
    const planeY = g.phase === PHASE.SIEGE ? -0.15 : 0;
    const p = pad ? { x: this.pad[0], y: this.pad[1] } : this.view.groundPoint(this.client[0], this.client[1], planeY);
    if (!p) {
      s.hasCursor = false;
      return;
    }
    s.fx = p.x;
    s.fy = p.y;
    s.tx = Math.floor(p.x);
    s.ty = Math.floor(p.y);
    s.hoverKeep = null;
    s.pieceCells = null;
    s.emplAnchor = null;

    if (g.warning) {
      // Frozen heads-up before a phase: no reticle or ghost until play starts.
      this.view.canvas.style.cursor = 'default';
    } else if (g.phase === PHASE.MUSTER) {
      const k = g.keepAt(s.tx, s.ty);
      s.hoverKeep = k ? k.id : null;
      this.view.canvas.style.cursor = k ? 'pointer' : 'default';
    } else if (g.phase === PHASE.ARM) {
      s.emplAnchor = [Math.round(p.x - 1), Math.round(p.y - 1)];
      s.emplValid = g.canPlaceEmplacement(s.emplAnchor[0], s.emplAnchor[1]);
      this.view.canvas.style.cursor = 'default';
    } else if (g.phase === PHASE.SIEGE && this.aiming) {
      s.powerAim = this.aimPower(p);
      this.view.canvas.style.cursor = 'crosshair';
    } else if (g.phase === PHASE.SIEGE) {
      s.reticleOk = !!g.nextShooter(p.x, p.y);
      const lock = g.lockTarget(p.x, p.y);
      s.lockId = lock ? lock.id : null;
      this.view.canvas.style.cursor = 'none';
    } else if (g.phase === PHASE.MEND && g.piece) {
      s.pieceCells = g.piece.cells;
      s.pieceAnchor = pieceAnchor(g.piece.cells, p.x, p.y);
      s.pieceValid = g.canPlacePiece(s.pieceCells, s.pieceAnchor[0], s.pieceAnchor[1]);
      const key = `${s.pieceAnchor}|${JSON.stringify(s.pieceCells)}|${g.structVersion}|${g.claimVersion}`;
      if (key !== this.previewKey) {
        this.previewKey = key;
        s.preview = s.pieceValid ? g.previewClaim(s.pieceCells, s.pieceAnchor[0], s.pieceAnchor[1]) : [];
      }
      this.view.canvas.style.cursor = 'default';
    } else {
      this.view.canvas.style.cursor = 'default';
    }
  }

  onPointerDown(e) {
    if (!this.enabled) return;
    this.client = [e.clientX, e.clientY];
    if (e.button === 2) {
      if (this.aiming) {
        this.togglePower();
        return;
      }
      this.rotate();
      return;
    }
    if (e.button !== 0) return;
    if (this.aiming && this.game.powerReady) {
      this.beginPress('mouse', e.clientX, e.clientY);
      return;
    }
    this.act();
  }

  // The primary action at the current cursor: pick a keep, place a weapon,
  // fire, or drop the stone.
  act() {
    this.refresh();
    const g = this.game;
    const s = this.state;
    if (!s.hasCursor) return;
    switch (g.phase) {
      case PHASE.MUSTER:
        g.chooseKeep(s.tx, s.ty);
        break;
      case PHASE.ARM:
        if (s.emplAnchor) g.placeEmplacement(s.emplAnchor[0], s.emplAnchor[1]);
        break;
      case PHASE.SIEGE:
        g.fire(s.fx, s.fy);
        break;
      case PHASE.MEND:
        if (s.pieceAnchor) g.tryDrop(s.pieceAnchor[0], s.pieceAnchor[1]);
        break;
      default:
        break;
    }
  }

  onKey(e) {
    if (!this.enabled || !this.game) return;
    const g = this.game;
    const k = e.key.toLowerCase();
    if (PAN_KEYS[k]) {
      e.preventDefault(); // arrows would scroll the page
      this.panKeys.add(k);
      return;
    }
    if (k === 'c' || k === 'home') {
      this.view.fitCamera();
      return;
    }
    if (k === 'f' && !e.repeat) {
      this.togglePower();
      return;
    }
    if (k === 'escape' && this.aiming) {
      this.togglePower();
      return;
    }
    if (k === 'p' || k === 'escape') {
      if (this.onPause) this.onPause();
      return;
    }
    if (k === 'r' && g.phase === PHASE.MEND) {
      g.rotatePiece();
    } else if (k === ' ' && g.phase === PHASE.MEND) {
      e.preventDefault();
      this.refresh();
      if (this.state.pieceAnchor) g.tryDrop(this.state.pieceAnchor[0], this.state.pieceAnchor[1]);
    } else if (k === 'enter' && g.phase === PHASE.ARM) {
      g.endArm();
    }
  }
}
