// Helpers for touch-screen play.

// True on phones and tablets: the primary pointer is a finger. A laptop with a
// touch screen still has a fine (mouse) primary pointer, so it stays false.
export function isTouchDevice() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

// Screen y where a dragged stone is shown for a finger at `y`, on a canvas
// `height` px tall: `lift` px above the fingertip so the finger doesn't hide
// it. In the bottom `lift` px the lift tapers to 0, so the bottom rows can
// still be reached. The mapping is continuous and always increasing.
export function liftedY(y, height, lift) {
  if (lift <= 0) return y;
  const fromBottom = Math.max(0, height - y);
  return y - Math.min(lift, fromBottom);
}

// True when the screen's shape changed enough to re-frame the camera: a first
// fit, a turn between portrait and landscape, or an aspect change over 20%.
// A phone toolbar sliding in or out changes the aspect much less than that.
export function shapeChanged(prevAspect, aspect) {
  if (!(prevAspect > 0)) return true;
  if (prevAspect >= 1 !== aspect >= 1) return true;
  return Math.abs(aspect / prevAspect - 1) > 0.2;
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

// Which parts of a two-finger gesture are live. Panning always is; pinch-zoom
// starts once the spread has changed by `pinchStart` (a fraction) since the
// fingers landed, and twist-rotate once they have turned `twistStartDeg`.
// Until then a plain pan doesn't wobble the zoom or spin the map. Once a part
// starts it stays on for the rest of the gesture (`live` carries that over).
export function gestureLive(start, now, cfg, live = { zoom: false, twist: false }) {
  const zoom = live.zoom || (start.dist > 8 && Math.abs(now.dist / start.dist - 1) >= cfg.pinchStart);
  const twist = live.twist || Math.abs(angleDelta(start.angle, now.angle)) >= (cfg.twistStartDeg * Math.PI) / 180;
  return { zoom, twist };
}
