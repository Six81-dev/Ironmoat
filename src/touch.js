// Helpers for touch-screen play.

// True on phones and tablets: the primary pointer is a finger. A laptop with a
// touch screen still has a fine (mouse) primary pointer, so it stays false.
export function isTouchDevice() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

// True when the screen's shape changed enough to re-frame the camera: a first
// fit, a turn between portrait and landscape, or an aspect change over 20%.
// A phone toolbar sliding in or out changes the aspect much less than that.
export function shapeChanged(prevAspect, aspect) {
  if (!(prevAspect > 0)) return true;
  if (prevAspect >= 1 !== aspect >= 1) return true;
  return Math.abs(aspect / prevAspect - 1) > 0.2;
}

// True when (x, y) is on `rect` or within `margin` px of it. A hidden element
// has an empty rect and is never near.
export function nearRect(rect, x, y, margin = 0) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return false;
  return x >= rect.left - margin && x <= rect.right + margin && y >= rect.top - margin && y <= rect.bottom + margin;
}

// Midpoint, spread and angle (radians, screen y down) of two touch points
// ({ x, y }), for pan, pinch and twist.
export function twoFinger(a, b) {
  return {
    mid: [(a.x + b.x) / 2, (a.y + b.y) / 2],
    dist: Math.hypot(a.x - b.x, a.y - b.y),
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

// Signed difference between two angles, wrapped into (-PI, PI].
export function angleDelta(from, to) {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

// Which parts of a two-finger gesture are live. Pinch-zoom starts once the
// spread has changed by `pinchStart` (a fraction) since the fingers landed,
// and twist-rotate once they have turned `twistStartDeg`; until then a gesture
// only pans, so a pan doesn't wobble the zoom or spin the map. Sliding both
// fingers up or down together by `tiltStartPx`, before zoom or twist start,
// tilts the view instead, and then zoom and twist stay off. `allow` turns
// twist and tilt off (Mend keeps a fixed top-down view). Once a part starts
// it stays on for the rest of the gesture (`live` carries that over).
export function gestureLive(start, now, cfg, live = {}, allow = { twist: true, tilt: true }) {
  if (live.tilt) return { zoom: false, twist: false, tilt: true };
  const zoom = live.zoom || (start.dist > 8 && Math.abs(now.dist / start.dist - 1) >= cfg.pinchStart);
  const twist = !!allow.twist && (live.twist || Math.abs(angleDelta(start.angle, now.angle)) >= (cfg.twistStartDeg * Math.PI) / 180);
  if (zoom || twist) return { zoom, twist, tilt: false };
  const dx = now.mid[0] - start.mid[0];
  const dy = now.mid[1] - start.mid[1];
  const tilt = !!allow.tilt && Math.abs(dy) >= cfg.tiltStartPx && Math.abs(dy) > 2 * Math.abs(dx);
  return { zoom: false, twist: false, tilt };
}
