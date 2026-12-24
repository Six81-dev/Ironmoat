// The Cinematics setting: films in full, cut short, or off. Remembered in
// the browser; devices set to reduce motion start on Off.
const KEY = 'ironmoat.cinematics';

// Set before the page reloads itself, so the opening film isn't shown again.
const RELOAD = 'ironmoat.reload';

export function skipOpeningOnce(store) {
  try {
    (store || sessionStorage).setItem(RELOAD, '1');
  } catch {
    // the film just plays
  }
}

export function openingSkipped(store) {
  try {
    store ||= sessionStorage; // can throw where storage is blocked
    const skip = store.getItem(RELOAD) === '1';
    store.removeItem(RELOAD);
    return skip;
  } catch {
    return false;
  }
}

export const CINE_MODES = { full: 'Full', short: 'Short', off: 'Off' };

function storage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadCineMode(env = globalThis, store = storage()) {
  const saved = store?.getItem(KEY);
  if (Object.hasOwn(CINE_MODES, saved ?? '')) return saved;
  return env.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'off' : 'full';
}

export function saveCineMode(mode, store = storage()) {
  if (!CINE_MODES[mode]) return;
  try {
    store?.setItem(KEY, mode);
  } catch {
    // private mode: the setting just isn't kept
  }
}
