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
  // Second versions, for The Last Keep (see makeUpgrade).
  crews2: { name: 'Quick crews II', does: 'Weapons are ready to fire again sooner still', good: 'You have few weapons' },
  heavy2: { name: 'Heavy shot II', does: 'Heavy shots come round more often', good: 'Several bosses are coming' },
  blast2: { name: 'Wide blast II', does: 'Every hit has an even bigger splash', good: 'Ships crowd together, or sappers land' },
  braced2: { name: 'Braced mounts II', does: 'Weapons take still more hits before they are lost', good: 'Ships keep picking off your weapons' },
  masons2: { name: 'Master masons II', does: 'Even more stones every Mend', good: 'Your walls take a beating' },
};

const second = (id) => id + '2';
export const isSecond = (id) => id.endsWith('2');
// The first version of an upgrade: both share an icon and a look.
export const firstOf = (id) => id.replace('2', '');

// The three cards of a stage come from the map's seed: waiting a round or
// retrying the stage doesn't deal new ones. Weapons that already reach across
// the whole map are never offered more range.
// `owned` are those already in hand, which are not dealt again. Once too few
// new ones are left to fill the cards, second versions of those in hand are
// dealt as well. A campaign stage starts with none in hand, so never sees one.
export function makeUpgrade(cfg, seed, owned = []) {
  const u = cfg.upgrades;
  if (!u?.on) return { cards: [], taken: null, owned: [] };
  const rng = makeRng((seed ^ 0x2545f491) >>> 0);
  const cards = [];
  const deal = (deck) => {
    while (cards.length < u.cards && deck.length) cards.push(...deck.splice(rng.int(0, deck.length - 1), 1));
  };
  const fresh = Object.keys(UPGRADES).filter((id) => !owned.includes(id));
  deal(fresh.filter((id) => !isSecond(id) && (id !== 'reach' || cfg.weapon.range < u.reach.under)));
  deal(owned.map(second).filter((id) => fresh.includes(id)));
  return { cards, taken: null, owned: [] };
}

// How long after firing a weapon that takes `secs` is ready again.
export const readyIn = (game, secs, id = game.hasUpgrade('crews2') ? 'crews2' : 'crews') => secs * game.cfg.upgrades[id].time;

// Which shots are heavy: every `heavyEvery`-th.
export const heavyEvery = (game) => game.cfg.upgrades[game.hasUpgrade('heavy2') ? 'heavy2' : 'heavy'].every;

// Stones the masons bring to each Mend.
export const masonStones = (game) => ['masons', 'masons2'].reduce((n, id) => n + (game.hasUpgrade(id) ? game.cfg.upgrades[id].stones : 0), 0);

// Puts the upgrade to work on the stage's weapon and the weapons in place.
export function applyUpgrade(game, id) {
  const u = game.cfg.upgrades;
  const w = game.weapon;
  if (id === 'blast' || id === 'blast2') w.splash += u[id].splash;
  if (id === 'reach') w.range += u.reach.tiles;
  if (id === 'braced' || id === 'braced2') {
    w.hp += u[id].hits;
    for (const e of game.emplacements) {
      e.hp += u[id].hits;
      e.maxHp += u[id].hits;
    }
  }
}

// What a card would change right now: [label, before, after].
export function effectOf(game, id) {
  const u = game.cfg.upgrades;
  const w = game.weapon;
  switch (id) {
    case 'crews':
    case 'crews2': {
      // A shot at middling range, there and reloaded.
      const secs = game.flightTime(w.range * 0.6) + ((w.burst || 1) - 1) * (w.burstGap || 0) + w.reload;
      return ['Seconds between shots', (id === 'crews2' ? readyIn(game, secs, 'crews') : secs).toFixed(1), readyIn(game, secs, id).toFixed(1)];
    }
    case 'heavy':
      return ['Damage, every fourth shot', w.damage, w.damage + u.heavy.damage];
    case 'heavy2':
      return ['Shots per heavy shot', u.heavy.every, u.heavy2.every];
    case 'blast':
    case 'blast2':
      return ['Splash in tiles', w.splash.toFixed(2), (w.splash + u[id].splash).toFixed(2)];
    case 'reach':
      return ['Range in tiles', w.range, w.range + u.reach.tiles];
    case 'braced':
    case 'braced2':
      return ['Hits a weapon takes', w.hp, w.hp + u[id].hits];
    default: {
      const spare = game.cfg.mend.spare + masonStones(game);
      return ['Spare stones each Mend', spare, spare + u[id].stones];
    }
  }
}
