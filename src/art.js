// Painted artwork (public/art): backdrops for the cards, era intros, banner
// strips, toast icons and first-time tips. Paths are relative so the build
// works from any folder. Backdrops come in a wide (-w) and a tall (-t) cut;
// the one that fits the screen's shape is used and swapped on rotation.

const BASE = 'art/';

export const artUrl = (path) => BASE + path;
// Absolute form, for CSS: a url() inside a custom property resolves against
// the stylesheet that uses it, not the page, so relative paths break there.
const absUrl = (path) => new URL(path, document.baseURI).href;

const wide = () => window.innerWidth >= window.innerHeight;
export const bgUrl = (key) => artUrl(`bg/${key}-${wide() ? 'w' : 't'}.webp`);

const backdrops = new Set();

// Paints `key` (e.g. 'title', 'era3') behind an overlay, or clears it.
export function setBackdrop(el, key) {
  if (!key) {
    delete el.dataset.art;
    el.style.removeProperty('--art');
    el.classList.remove('has-art');
    backdrops.delete(el);
    return;
  }
  el.dataset.art = key;
  el.style.setProperty('--art', `url("${absUrl(bgUrl(key))}")`);
  el.classList.add('has-art');
  backdrops.add(el);
}

if (typeof window !== 'undefined') {
  let lastWide = wide();
  window.addEventListener('resize', () => {
    if (wide() === lastWide) return;
    lastWide = wide();
    for (const el of backdrops) setBackdrop(el, el.dataset.art);
  });
}

// Warms the browser cache so an image is ready when its moment comes.
const warmed = new Set();
export function preload(...paths) {
  for (const p of paths) {
    const url = p.startsWith(BASE) ? p : artUrl(p);
    if (warmed.has(url)) continue;
    warmed.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }
}

// Phase emblems and banner strips, by phase name.
export const PHASE_ART = { muster: 'muster', arm: 'arm', siege: 'siege', mend: 'mend' };

// Toast icons, by the game event that raises the toast.
export const TOAST_ICONS = {
  skiff: 'skiff',
  barge: 'barge',
  galley: 'galley',
  flagship: 'flagship',
  landing: 'landed',
  sapperKilled: 'sapper',
  keepWrecked: 'wrecked',
  emplLost: 'lost',
  homeChosen: 'home',
  wave: 'wave',
  fleetWithdraws: 'withdraw',
  mendResult: 'mend',
};
export const toastIcon = (name) => artUrl(`toast/${name}.webp`);

// First-time tips: each shows once per browser, then never again.
export const TIPS = {
  muster: 'Pick a home keep. A starter wall goes up around it, and the land inside becomes yours.',
  arm: 'Place weapons on your claimed (blue) land. Anything outside your walls is lost.',
  siege: 'Shots arc and take time to land, so aim ahead of moving ships.',
  missile: 'Guided missiles lock onto the ship nearest your aim and follow it.',
  mend: 'Drop stone pieces into the gaps to close your wall again. Stones are limited: rotate them to fit, and loose stone crumbles.',
  walled: 'Only keeps inside a fully closed wall count. Enclose more of them for more points.',
  sappers: 'Troop barges land sappers who dig at your walls. Wall them in or shell them.',
  scorch: 'Fire galleys scorch the ground. You cannot lay stone there until it cools.',
};

const TIP_KEY = 'ironmoat.tips.v1';
function seenTips() {
  try {
    return new Set(JSON.parse(localStorage.getItem(TIP_KEY)) || []);
  } catch {
    return new Set();
  }
}
export function tipSeen(id) {
  return seenTips().has(id);
}
export function markTip(id) {
  const s = seenTips();
  s.add(id);
  try {
    localStorage.setItem(TIP_KEY, JSON.stringify([...s]));
  } catch {
    // storage may be off (private mode); the tip just shows again next time
  }
}
