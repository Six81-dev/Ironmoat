import { FAMILIES, bannerArt } from './families.js';
import { artUrl, setBackdrop } from './art.js';

// The "Choose your family" screen: every family's banner, side by side. Calls
// `onPick` with the one chosen; `last` marks the one played before.
export function pickFamily({ last = null, onPick, onBack }) {
  const screen = document.getElementById('family-screen');
  const list = document.getElementById('family-cards');
  const close = (fn) => {
    screen.classList.add('hidden');
    list.replaceChildren();
    fn();
  };
  list.replaceChildren(
    ...Object.entries(FAMILIES).map(([id, f]) => {
      const b = document.createElement('button');
      b.className = 'family-card';
      b.classList.toggle('last', id === last);
      b.setAttribute('aria-label', `${f.name}. ${f.motto}`);
      b.innerHTML = `<img src="${artUrl(bannerArt(id))}" width="900" height="1200" alt="">`;
      b.addEventListener('click', () => close(() => onPick(id)));
      return b;
    }),
  );
  document.getElementById('family-back').onclick = () => close(onBack);
  setBackdrop(screen, 'title');
  screen.classList.remove('hidden');
}
