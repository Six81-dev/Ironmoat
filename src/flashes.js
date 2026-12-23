// The Lightning flashes setting: whether lightning lights up the whole scene.
// Remembered in the browser; devices set to reduce motion start on Off.
const KEY = 'ironmoat.flashes';

function storage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadFlashes(env = globalThis, store = storage()) {
  const saved = store?.getItem(KEY);
  if (saved === 'on' || saved === 'off') return saved === 'on';
  return !env.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
}

export function saveFlashes(on, store = storage()) {
  try {
    store?.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // private mode: the setting just isn't kept
  }
}
