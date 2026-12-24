// All gameplay numbers live here. Values marked tunable in the design doc are
// starting points for playtesting, so change them here rather than in code.
export const CONFIG = {
  grid: { w: 40, h: 30 },

  // Phase lengths in seconds. `warning` is the frozen heads-up shown before
  // each Arm, Siege and Mend begins (0 turns it off).
  timers: { arm: 10, siege: 25, mend: 20, warning: 3 },

  // Phones and tablets (a coarse primary pointer). A finger hides what it
  // touches, so Mend gets extra seconds, added after the era's cut.
  // `tapMs`/`tapSlopPx` bound a tap (a finger that slides further pans
  // instead). `hitAssist` widens a shot's reach on ships by this many tiles,
  // since a fingertip can't aim as finely as a mouse. `pinchStart` (spread
  // change, as a fraction), `twistStartDeg` and `tiltStartPx` are how far two
  // fingers must pinch, turn or slide up/down together before zoom, rotate or
  // tilt kicks in. A held D-pad arrow repeats every `padRepeatMs` after
  // `padDelayMs`, and a tap within `padMarginPx` of the pad never drops a
  // stone. In Mend a finger that goes down within `grabPx` of the
  // stone drags it instead of the map, and the stone floats `dragLiftPx`
  // above the fingertip.
  touch: { mendBonus: 5, grabPx: 36, dragLiftPx: 72, tapMs: 300, tapSlopPx: 14, hitAssist: 0.3, pinchStart: 0.12, twistStartDeg: 14, tiltStartPx: 22, padDelayMs: 300, padRepeatMs: 110, padMarginPx: 28 },

  map: {
    keepCount: 6,
    keepMin: 5,
    ringMargin: 2, // land tiles between a keep and its starter wall
    keepSpacing: 7,
    shoreClearance: 3, // min buildable land tiles outside every starter wall
    openSeaRows: 5, // rows at the top that always stay sea for ships
    bonusPlots: 2,
    rockOutcrops: 4,
    coastRow: 12, // average row of the shoreline (sea is at the top, row 0)
    coastWobble: 4,
    islandRow: 14.5, // the middle row of an island
    inletDepth: 15, // an inlet must reach at least this row
  },

  // Emplacements granted per Arm phase.
  arm: { firstArm: 3, homeKeep: 2, otherKeep: 1 },

  // One weapon per era. Shots are ballistic: flight time grows with range, and an
  // emplacement reloads only after its shot lands (plus `reload` seconds).
  weapons: {
    catapult: {
      range: 16,
      flightBase: 0.9,
      flightPerTile: 0.09,
      apexBase: 2.5,
      apexPerTile: 0.3,
      splash: 1.0, // radius in tiles
      damage: 1,
      reload: 0,
      hp: 3,
    },
    trebuchet: {
      range: 24,
      flightBase: 1.3,
      flightPerTile: 0.1,
      apexBase: 4,
      apexPerTile: 0.35,
      splash: 0.8,
      damage: 2, // heavy hit
      reload: 1.2,
      hp: 3,
    },
    cannon: {
      range: 20,
      flightBase: 0.35,
      flightPerTile: 0.045,
      apexBase: 0.6,
      apexPerTile: 0.08,
      splash: 0.7,
      damage: 1,
      reload: 0.3,
      hp: 4,
    },
    mortar: {
      range: 18,
      flightBase: 1.1,
      flightPerTile: 0.05,
      apexBase: 6,
      apexPerTile: 0.2,
      splash: 1.5, // covers a 3 x 3 block, good against sappers
      damage: 1,
      reload: 0.4,
      hp: 4,
    },
    artillery: {
      range: 26,
      flightBase: 0.3,
      flightPerTile: 0.03,
      apexBase: 0.8,
      apexPerTile: 0.1,
      splash: 0.7,
      damage: 1,
      reload: 0.6,
      hp: 5,
      burst: 2, // shots per trigger pull
      burstGap: 0.18, // seconds between shots in a burst
      burstSpread: 0.6, // tiles of scatter on follow-up shots
    },
    missile: {
      range: 30,
      flightBase: 1.1,
      flightPerTile: 0.045,
      apexBase: 2,
      apexPerTile: 0.05,
      splash: 0.8,
      damage: 2,
      reload: 0.8,
      hp: 5,
      lockRadius: 4, // locks onto the ship nearest the reticle within this many tiles
      homing: 5, // tiles per second the aim point can chase its target
    },
  },

  // The campaign: one stage per era, in order. Stage values scale the base
  // numbers in this file (fleet, ships, timers, pieces) as the eras advance.
  eras: [
    {
      id: 'catapult',
      numeral: 'I',
      age: 'Ancient',
      weapon: 'Catapult',
      plural: 'Catapults',
      extraWaves: 0,
      extraShips: 0,
      mendCut: 0,
      keepCount: 6,
      coastWobble: 4,
      coasts: ['shore'],
      bargeScale: 1,
      galleyChance: 0,
      armouredChance: 0,
      boss: { kind: 'ram', name: 'The Dragon', hits: 10, attack: 'Rams the shore and shakes your walls down', weak: 'Hit it while it is stuck on the beach', short: 'Stuck on the beach!', range: 16, shock: 9, breaks: 4, charge: 3.4, open: 4.5 },
      power: { kind: 'volley', name: 'Flaming volley', does: 'A rain of fire pots sets ships alight', need: 10, radius: 4, shots: 14, gap: 0.11, flight: 1.5, splash: 1, damage: 0, burnTicks: 2, burnEvery: 1.4 },
      shipSpeed: 1,
      shipFire: 1,
      shotFlight: 1,
      pieces: { 1: 15, 2: 25, 3: 40, 4: 20 },
    },
    {
      id: 'trebuchet',
      numeral: 'II',
      age: 'Medieval',
      weapon: 'Trebuchet',
      plural: 'Trebuchets',
      extraWaves: 0,
      quotaCut: 2, // the boss is work enough
      extraShips: 0,
      mendCut: 1,
      keepCount: 6,
      coastWobble: 4.5,
      coasts: ['shore', 'inlet'],
      bargeScale: 1.15,
      galleyChance: 0,
      armouredChance: 0,
      boss: { kind: 'castle', name: 'The Floating Castle', hits: 12, attack: 'Hurls boulders that smash holes in your walls', weak: 'Aim for the tall tower at the stern', short: 'Aim for the stern tower', range: 19, shots: 2, gap: 0.7, rest: [6, 8] },
      power: { kind: 'boulders', name: 'Boulder storm', does: 'Huge stones crash down and throw ships back out to sea', need: 12, radius: 3.5, shots: 6, gap: 0.4, flight: 1.9, splash: 1.3, damage: 2, wave: 5, shoveSecs: 1.6, shoveSpeed: 3 },
      shipSpeed: 1.05,
      shipFire: 0.95,
      shotFlight: 1,
      pieces: { 1: 10, 2: 20, 3: 40, 4: 30 },
    },
    {
      id: 'cannon',
      numeral: 'III',
      age: 'Gunpowder',
      weapon: 'Cannon',
      plural: 'Cannons',
      extraWaves: 1,
      quotaCut: 2, // the boss is work enough
      extraShips: 1,
      mendCut: 1,
      keepCount: 5,
      coastWobble: 5,
      coasts: ['shore', 'inlet', 'peninsula'],
      bargeScale: 1.1,
      galleyChance: 0.15,
      armouredChance: 0,
      boss: { kind: 'broadside', name: 'The Man-of-War', hits: 14, attack: 'Turns side on and rakes a line of your walls', weak: 'Hit it while the gun ports are open', short: 'Gun ports open!', range: 18, shots: 6, gap: 0.14, aim: 2.6, rest: [5, 7], bonus: 3 },
      power: { kind: 'chain', name: 'Chain shot', does: 'Every cannon fires at once and stops ships dead', radius: 4, shots: 10, gap: 0.04, flight: 0.9, splash: 1, damage: 1, haltSecs: 9 },
      shipSpeed: 1.1,
      shipFire: 0.9,
      shotFlight: 0.85,
      pieces: { 1: 8, 2: 17, 3: 35, 4: 30, 5: 10 },
    },
    {
      id: 'mortar',
      numeral: 'IV',
      age: 'Early modern',
      weapon: 'Mortar',
      plural: 'Mortars',
      extraWaves: 1,
      extraShips: 1,
      mendCut: 2,
      keepCount: 5,
      coastWobble: 5.5,
      coasts: ['shore', 'inlet', 'peninsula'],
      bargeScale: 1.1,
      galleyChance: 0.25,
      armouredChance: 0.2,
      boss: { kind: 'bomb', name: 'The Bomb Ship', hits: 14, attack: 'Its shells set a wide patch of ground on fire', weak: 'Hit the mortar pit after it fires', short: 'Mortar pit open!', range: 18, shots: 2, gap: 0.8, scorch: true, open: 4 },
      power: { kind: 'creeping', name: 'Creeping bombardment', does: 'A line of shells marches across the water', need: 19, length: 15, width: 3.4, shots: 9, gap: 0.3, flight: 1.6, splash: 1.5, damage: 2 },
      shipSpeed: 1.15,
      shipFire: 0.85,
      shotFlight: 0.8,
      pieces: { 1: 5, 2: 15, 3: 30, 4: 35, 5: 15 },
    },
    {
      id: 'artillery',
      numeral: 'V',
      age: 'Industrial',
      weapon: 'Field artillery',
      plural: 'Field guns',
      extraWaves: 2,
      extraShips: 2,
      mendCut: 4,
      keepCount: 4,
      coastWobble: 6,
      coasts: ['shore', 'inlet', 'peninsula'],
      bargeScale: 1.2,
      galleyChance: 0.3,
      armouredChance: 0.45,
      boss: { kind: 'ironclad', name: 'The Ironclad', hits: 18, attack: 'Its barrage walks across the land to your keep', weak: 'Knock out its two gun turrets', short: 'Aim for the turrets', range: 26, shots: 5, gap: 0.32, walk: 8, turretHits: 4, bonus: 2 },
      power: { kind: 'railway', name: 'Railway gun', does: 'One colossal shell from far inland', need: 21, radius: 4.5, core: 2.4, flight: 2.2, damage: 3, coreDamage: 6 },
      shipSpeed: 1.25,
      shipFire: 0.8,
      shotFlight: 0.65,
      pieces: { 1: 5, 2: 12, 3: 28, 4: 35, 5: 20 },
    },
    {
      id: 'missile',
      numeral: 'VI',
      age: 'Modern',
      weapon: 'Guided missile',
      plural: 'Missile launchers',
      extraWaves: 2,
      extraShips: 2,
      mendCut: 4,
      keepCount: 4,
      coastWobble: 6,
      coasts: ['broadIsland', 'narrowIsland'],
      bargeScale: 1.2,
      galleyChance: 0.35,
      armouredChance: 0.6,
      boss: { kind: 'missiles', name: 'The Missile Warship', hits: 24, attack: 'Launches three missiles at once', weak: 'Hit it while the launch hatches are open', short: 'Launch hatches open!', range: 26, shots: 3, gap: 0.5, aim: 2.8, rest: [3.5, 5], bonus: 4 },
      power: { kind: 'airstrike', name: 'Airstrike', does: 'Jets bomb a long strip of sea', need: 22, length: 16, width: 3.6, shots: 15, gap: 0.08, arrive: 1.4, flight: 0.7, height: 4.2, splash: 1.4, damage: 2 },
      shipSpeed: 1.35,
      shipFire: 0.75,
      shotFlight: 0.55,
      pieces: { 1: 5, 2: 10, 3: 25, 4: 35, 5: 25 },
    },
  ],

  // Coast types (see coasts.js). `sides` are the edges ships sail in from,
  // `score` multiplies every point earned in the stage, and `shipFire` scales
  // the time between a ship's shots (lower is harder),
  // `extraQuota` adds to the ships to sink, and `bargeScale` thins out troop
  // barges, which find a longer shoreline easier to land on.
  coasts: {
    shore: {
      name: 'Open shore',
      level: 'Calm',
      note: 'One long front. Every ship comes in from the open sea.',
      score: 1,
      sides: ['top'],
    },
    inlet: {
      name: 'Inlet',
      level: 'Hard',
      note: 'The sea cuts deep inland, and ships sail in between your keeps.',
      score: 1.25,
      sides: ['top'],
      keepMin: 3,
      shipFire: 0.9,
      extraQuota: 2,
      bargeScale: 0.8,
      channelPull: 0.35, // chance a turning ship makes for the inlet
    },
    peninsula: {
      name: 'Peninsula',
      level: 'Brutal',
      note: 'Sea on three sides. Ships also come round both flanks.',
      score: 1.5,
      sides: ['top', 'left', 'right'],
      shipFire: 0.9,
      extraQuota: 2,
      bargeScale: 0.6,
      keepMin: 3,
    },
    // The finale. `island` is its half-width and half-height in tiles.
    broadIsland: {
      name: 'Broad island',
      level: 'Hard',
      note: 'Sea all the way round. Ships attack from the top and the bottom.',
      score: 1.25,
      sides: ['top', 'bottom'],
      island: [17, 10],
      // Two fronts are hard on their own, so the fleet is eased.
      shipFire: 2.6,
      extraQuota: -6,
      bargeScale: 0.3,
      keepMin: 3,
    },
    narrowIsland: {
      name: 'Narrow island',
      level: 'Brutal',
      note: 'The same two fronts, with less land to build on.',
      score: 1.5,
      sides: ['top', 'bottom'],
      island: [14.5, 8],
      shipFire: 2,
      extraQuota: -5,
      bargeScale: 0.4,
      keepMin: 3,
    },
  },

  campaign: {
    quotaStep: 4, // extra ships to sink per stage
    retries: 3, // per campaign
    retryFirstArm: 4,
    retryScorchRounds: 2,
  },

  // The Last Keep, the endless run (see lastkeep.js). `coasts` is the shape of
  // the land in each chapter; the last one stays. A keep that takes the crown
  // gets `crownArm` weapons. `ease` tunes every chapter: ships to sink added,
  // seconds added to Mend, the share of barges, and the time between a ship's
  // shots (`touchFire` on top of it for fingers). Each chapter past the last
  // era adds `quota` ships to sink and `ships` to every wave, and takes the
  // share `shipFire` off that time, down to `fastest`.
  // There time is broken: ships come from two eras at least `apart` from each
  // other, `first` to begin with, each with its boss. From chapter `trio` on
  // a third boss joins them. Bosses that come together take the share `hits`
  // of their usual hits.
  lastKeep: {
    coasts: ['shore', 'shore', 'peninsula', 'peninsula', 'broadIsland', 'narrowIsland'],
    crownArm: 4,
    ease: { quota: 3, mend: -2, barges: 1.2, shipFire: 0.8, touchFire: 1.1 },
    beyond: { quota: 2, ships: 0.5, shipFire: 0.06, fastest: 0.4 },
    timeBreak: { first: [1, 6], apart: 2, trio: 10, hits: 1 },
  },

  // What the special powers share (see powers.js). The meter is full once
  // ships worth `need` hits are sunk (an era can have its own `need`), and one
  // power does at most `bossShare` of a boss's hits. Each era's own is in
  // eras[].power: a `radius` for a circle or `length` and `width` for a strip,
  // in tiles, with `shots` of `damage` each reaching `splash`, `gap` seconds
  // apart. `on: false` leaves them out.
  power: { on: true, need: 14, bossShare: 0.25 },

  // Storms and night sieges (see weather.js). Eras from `twoFrom` on have their
  // first special round in round 2 and, with chance `second`, another in round
  // 3 or 4; earlier eras have one, in round 2 (chance `early`) or 3.
  // `wind` is how hard it blows, in tiles a shot drifts per second of flight,
  // eased by `touchWind` for fingers. In a storm ships sail at `shipSpeed` of
  // their pace, miss `miss` more often, and missiles lock at `lockScale` of
  // their range. Lightning falls every few seconds and strikes a ship with
  // chance `hits`. At night a ship shows fully within `clear` tiles of land and
  // is only a faint shape past `dark`; a shot that lands lights up `burst`
  // tiles around it for `burstSecs`. `on: false` keeps every round clear.
  weather: {
    on: true,
    twoFrom: 3,
    early: 0.65,
    second: 0.6,
    wind: [0.6, 1.1],
    touchWind: 0.6,
    storm: { shipSpeed: 0.75, miss: 0.2, lockScale: 0.6 },
    lightning: { first: [3, 6], every: [6, 9], hits: 0.5, damage: 2 },
    night: { clear: 3.5, dark: 7, damaged: 0.8, burst: 4.5, burstSecs: 3 },
  },

  // What the bosses share (see bosses.js). Each era's own is in eras[].boss:
  // `hits` to sink it, `attack`/`weak`/`short` say how it fights, `range` is how
  // far its attack carries, `shots` and `gap` its shells and the seconds
  // between them, `aim` the seconds of warning before it strikes, `open` the
  // pause after, and `bonus` the extra damage a weak spot takes. The boss
  // sails once `arrives` of the quota is sunk, or with the second-to-last
  // wave, and goes home after `outlast` Sieges. `escort` caps the ships in a
  // wave once only the boss is left to beat, and it sails in place of
  // `replaces` ordinary ships. Times are in seconds.
  boss: { arrives: 0.5, outlast: 3, escort: 3, replaces: 2, firstAttack: [2.5, 4], rest: [1.5, 3], patience: 4, aim: 2.2, open: 1.5, stun: 3, minFlight: 0.9 },

  // The upgrade picked once per stage (see upgrades.js). `from` is the first
  // round that offers it, and `cards` how many are dealt.
  upgrades: {
    on: true,
    from: 2,
    cards: 3,
    crews: { time: 0.75 }, // of the usual time from firing to ready
    heavy: { every: 4, damage: 1 },
    blast: { splash: 0.15 },
    reach: { tiles: 4, under: 26 }, // not offered to weapons that reach this far
    braced: { hits: 2 },
    masons: { stones: 3 },
    // The second versions, in The Last Keep.
    crews2: { time: 0.6 },
    heavy2: { every: 3 },
    blast2: { splash: 0.15 },
    braced2: { hits: 2 },
    masons2: { stones: 3 },
  },

  fleet: {
    bosses: true, // false leaves them all in port
    maxShips: 16,
    waves: 4,
    firstWave: 6,
    waveMin: 5,
    waveMax: 7,
    bargeChance: 0.3,
    quota: 10,
    winAfloatBelow: 3,
    // After the last wave, ships that can't reach a held keep sail home at
    // each Mend, and after this many Mends the whole fleet does, so a stage
    // can't stall with ships idling out of range.
    finalRounds: 2,
  },

  ships: {
    skiff: { hits: 2, speed: 0.85, fireMin: 5, fireMax: 8, range: 13, firstShot: [2, 6] },
    barge: { hits: 3, speed: 0.7, sappers: 3 },
    galley: { hits: 5, speed: 0.6, fireMin: 6, fireMax: 9, range: 14, firstShot: [3, 7], scorch: true },
    flagship: { hits: 12, speed: 0.95, range: 18 }, // the boss; its hits come from eras[].boss
  },

  // Fire-galley hits burn tiles. Scorch blocks building and fades after this many rounds.
  scorch: { rounds: 3 },

  shipShot: { flight: 1.6, missChance: 0.25, apex: 1.5 },

  sapper: { stepTime: 1.1, digTime: 2.5, wreckTime: 3, wallCost: 6 },

  // Stone piece sizes and their weights. Each era replaces these (see eras[].pieces).
  pieces: { weights: { 1: 15, 2: 25, 3: 40, 4: 20 } },

  // Mend's stone budget (Game.endSiege): one stone per `lostPerStone` wall
  // tiles lost since the last Mend, rounded up, plus `spare`. Running out
  // ends Mend after `outOfStonesDelay` seconds. Unused stones score
  // score.spareStone each; stones that touch no claimed land crumble, unless
  // they sit on or next to a standing keep's ring. Each standing keep other
  // than home that isn't held yet (at most `openKeepCap`) adds
  // `stonesPerOpenKeep` stones and `secondsPerOpenKeep` seconds; unused bonus
  // stones score nothing.
  mend: { lostPerStone: 3, spare: 8, outOfStonesDelay: 0.8, stonesPerOpenKeep: 3, secondsPerOpenKeep: 3, openKeepCap: 3 },

  score: {
    shipPerHit: 100,
    sapper: 50,
    keep: 500,
    homeKeep: 1000,
    tile: 5,
    bonus: 2000,
    spareStone: 100,
    stageClear: 5000,
    boss: 2000, // times the stage number, on top of its hits
  },

};
