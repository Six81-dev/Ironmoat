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

// Midpoint and spread of two touch points ({ x, y }), for pan and pinch.
export function twoFinger(a, b) {
  return { mid: [(a.x + b.x) / 2, (a.y + b.y) / 2], dist: Math.hypot(a.x - b.x, a.y - b.y) };
}
