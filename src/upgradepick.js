import { UPGRADES, effectOf, firstOf } from './upgrades.js';

// The upgrade cards: three on offer, with what each would change right now.

export const UPGRADE_ICONS = {
  crews: '<circle cx="12" cy="13" r="7.5"/><path d="M12 13V8.5M12 13l3 2M9.5 2.5h5M12 2.5v3"/>',
  heavy: '<path d="M12 3v7M8.5 7L12 10.5 15.5 7"/><circle cx="12" cy="16" r="4.5"/><path d="M4 21l2-2M20 21l-2-2"/>',
  blast: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4M5.3 5.3l2.8 2.8M15.9 15.9l2.8 2.8M18.7 5.3l-2.8 2.8M8.1 15.9l-2.8 2.8"/>',
  reach: '<path d="M3 19C7 6 15 4 20.5 11"/><path d="M21 5.5V11.5H15"/><path d="M3 21h5"/>',
  braced: '<path d="M12 3l7.5 2.5v6c0 4.5-3 7.5-7.5 9.5-4.5-2-7.5-5-7.5-9.5v-6z"/><path d="M12 8v7M8.5 11.5h7"/>',
  masons: '<path d="M3 20h18M3 14h18M3 8h18M8 8v6M16 8v6M12 14v6M3 8v12M21 8v12"/>',
};

export const upgradeIcon = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true">${UPGRADE_ICONS[firstOf(id)]}</svg>`;

// What picking one costs, for the line under the title.
export function costLine(game) {
  const one = game.era.weapon.toLowerCase();
  if (game.armLeft === 1) return `Costs your only ${one} placement`;
  return `Costs 1 of your ${game.armLeft} ${one} placements`;
}

const screen = () => document.getElementById('upgrade-screen');

export function showUpgrades(game, { onPick, onSkip }) {
  document.getElementById('upgrade-cost').textContent = costLine(game);
  document.getElementById('upgrade-cards').replaceChildren(
    ...game.upgrade.cards.map((id, i) => {
      const u = UPGRADES[id];
      const [label, before, after] = effectOf(game, id);
      const b = document.createElement('button');
      b.className = 'upgrade-card';
      b.innerHTML = `<kbd class="mouse-only">${i + 1}</kbd>${upgradeIcon(id)}
        <span class="upgrade-words"><b>${u.name}</b>
        <span>${u.does}</span>
        <span class="upgrade-change">${label}: ${before} <i aria-label="becomes">→</i> <strong>${after}</strong></span>
        <span class="upgrade-good">Good when: ${u.good.charAt(0).toLowerCase()}${u.good.slice(1)}</span></span>`;
      b.addEventListener('click', () => onPick(id));
      return b;
    }),
  );
  document.getElementById('upgrade-skip').onclick = onSkip;
  document.body.classList.add('choosing');
  screen().classList.remove('hidden');
}

export function hideUpgrades() {
  document.body.classList.remove('choosing');
  screen().classList.add('hidden');
}
