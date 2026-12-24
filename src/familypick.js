import { FAMILIES, bannerArt } from './families.js';
import { artUrl, setBackdrop } from './art.js';

// How to lay `n` banners (3:4) out as large as they go in a `w` by `h` space:
// how many to a row, and how wide each is. Below `least` they stop shrinking
// and the screen scrolls instead.
export function fitBanners(n, w, h, gap, { least = 130, most = 420 } = {}) {
  let best = { cols: 1, width: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const width = Math.min(most, (w - gap * (cols - 1)) / cols, ((h - gap * (rows - 1)) / rows) * 0.75);
    if (width > best.width) best = { cols, width };
  }
  if (best.width >= least) return { cols: best.cols, width: Math.floor(best.width) };
  const cols = Math.max(1, Math.floor((w + gap) / (least + gap)));
  return { cols, width: Math.floor(Math.min(most, (w - gap * (cols - 1)) / cols)) };
}

function fit() {
  const screen = document.getElementById('family-screen');
  const list = document.getElementById('family-cards');
  if (screen.classList.contains('hidden')) return;
  const pad = getComputedStyle(screen);
  const box = getComputedStyle(list.parentElement);
  const others = [...list.parentElement.children].filter((e) => e !== list).reduce((t, e) => t + e.offsetHeight + parseFloat(box.rowGap), 0);
  const w = screen.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
  const h = screen.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom) - others;
  const { cols, width } = fitBanners(list.children.length, w, h, parseFloat(getComputedStyle(list).columnGap));
  list.style.gridTemplateColumns = `repeat(${cols}, ${width}px)`;
}
if (typeof window !== 'undefined') window.addEventListener('resize', fit);

// The "Choose your family" screen: every family's banner, as large as they fit. Calls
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
  fit();
}
