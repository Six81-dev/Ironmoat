import { makeRng } from './rng.js';

// Weapon upgrades: once per stage, from the second Arm on, the player can give
// up one weapon placement for one of three cards. It lasts until the stage
// ends. The numbers are in config.js under `upgrades`.

// `good` is when to pick it. Cards show it with the numbers from `effectOf`.
export const UPGRADES = {
  crews: { name: 'Quick crews', does: 'Weapons are ready to fire again sooner', good: 'You have few weapons' },
  heavy: { name: 'Heavy shot', does: 'Every fourth shot hits harder', good: 'A boss or armoured ships are coming' },
  blast: { name: 'Wide blast', does: 'Every hit has a bigger splash', good: 'Ships crowd together, or sappers land' },
  reach: { name: 'Long reach', does: 'Your weapons fire further', good: 'Your keeps sit far inland' },
  braced: { name: 'Braced mounts', does: 'Weapons take more hits before they are lost', good: 'Ships keep picking off your weapons' },
  masons: { name: 'Master masons', does: 'More stones every Mend', good: 'Your walls take a beating' },
};

// The three cards of a stage come from the map's seed: waiting a round or
// retrying the stage doesn't deal new ones. Weapons that already reach across
// the whole map are never offered more range.
// `owned` are those already in hand, which are not dealt again.
export function makeUpgrade(cfg, seed, owned = []) {
  const u = cfg.upgrades;
  if (!u?.on) return { cards: [], taken: null, owned: [] };
  const rng = makeRng((seed ^ 0x2545f491) >>> 0);
  const deck = Object.keys(UPGRADES).filter((id) => !owned.includes(id) && (id !== 'reach' || cfg.weapon.range < u.reach.under));
  const cards = [];
  while (cards.length < u.cards && deck.length) cards.push(...deck.splice(rng.int(0, deck.length - 1), 1));
  return { cards, taken: null, owned: [] };
}

// How long after firing a weapon that takes `secs` is ready again.
export const readyIn = (game, secs) => secs * game.cfg.upgrades.crews.time;

// Puts the upgrade to work on the stage's weapon and the weapons in place.
export function applyUpgrade(game, id) {
  const u = game.cfg.upgrades;
  const w = game.weapon;
  if (id === 'blast') w.splash += u.blast.splash;
  if (id === 'reach') w.range += u.reach.tiles;
  if (id === 'braced') {
    w.hp += u.braced.hits;
    for (const e of game.emplacements) {
      e.hp += u.braced.hits;
      e.maxHp += u.braced.hits;
    }
  }
}

// What a card would change right now: [label, before, after].
export function effectOf(game, id) {
  const u = game.cfg.upgrades;
  const w = game.weapon;
  switch (id) {
    case 'crews': {
      // A shot at middling range, there and reloaded.
      const secs = game.flightTime(w.range * 0.6) + ((w.burst || 1) - 1) * (w.burstGap || 0) + w.reload;
      return ['Seconds between shots', secs.toFixed(1), readyIn(game, secs).toFixed(1)];
    }
    case 'heavy':
      return ['Damage, every fourth shot', w.damage, w.damage + u.heavy.damage];
    case 'blast':
      return ['Splash in tiles', w.splash.toFixed(2), (w.splash + u.blast.splash).toFixed(2)];
    case 'reach':
      return ['Range in tiles', w.range, w.range + u.reach.tiles];
    case 'braced':
      return ['Hits a weapon takes', w.hp, w.hp + u.braced.hits];
    default:
      return ['Spare stones each Mend', game.cfg.mend.spare, game.cfg.mend.spare + u.masons.stones];
  }
}
