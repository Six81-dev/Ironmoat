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
