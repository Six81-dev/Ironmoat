// The families a player can fight for. Each has a painted banner for the
// "Choose your family" screen (public/art/family/<id>.webp) and a coat of arms
// on a clear ground for the flags on its keeps (<id>-arms.webp). `trim` is the
// flag's border.
export const FAMILIES = {
  macfeeley: { name: 'MacFeeley', motto: 'Virtute et valore', trim: '#1f6b3a' },
  smallwood: { name: 'Smallwood', motto: 'Pro aris et focis', trim: '#b3201f' },
  dextraze: { name: 'Dextraze', motto: 'Dextra et virtute', trim: '#1f5aa8' },
  costigan: { name: 'Costigan', motto: 'Virtus sola nobilitat', trim: '#1b3766' },
};

export const isFamily = (id) => Object.hasOwn(FAMILIES, id ?? '');
export const bannerArt = (id) => `family/${id}.webp`;
export const armsArt = (id) => `family/${id}-arms.webp`;

// The last family chosen, remembered in the browser.
const KEY = 'ironmoat.family';

function storage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadFamily(store = storage()) {
  const id = store?.getItem(KEY);
  return isFamily(id) ? id : null;
}

export function saveFamily(id, store = storage()) {
  if (!isFamily(id)) return;
  try {
    store?.setItem(KEY, id);
  } catch {
    // private mode: the choice just isn't kept
  }
}
