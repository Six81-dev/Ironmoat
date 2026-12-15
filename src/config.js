// All gameplay numbers live here. Values marked tunable in the design doc are
// starting points for playtesting, so change them here rather than in code.
export const CONFIG = {
  grid: { w: 40, h: 30 },

  // Phase lengths in seconds.
  timers: { arm: 10, siege: 25, mend: 20 },

  map: {
    keepCount: 6,
    keepMin: 5,
    ringMargin: 2, // land tiles between a keep and its starter wall
    keepSpacing: 7,
    bonusPlots: 2,
    rockOutcrops: 4,
    coastRow: 12, // average row of the shoreline (sea is at the top, row 0)
    coastWobble: 4,
  },

  // Emplacements granted per Arm phase.
  arm: { firstArm: 3, homeKeep: 2, otherKeep: 1 },

  // Era 1, Ancient: the catapult.
  catapult: {
    range: 16,
    flightBase: 0.9,
    flightPerTile: 0.09,
    splash: 1.0, // radius in tiles
    hp: 3,
    apexBase: 2.5,
    apexPerTile: 0.3,
  },

  fleet: {
    maxShips: 16,
    waves: 4,
    firstWave: 6,
    waveMin: 5,
    waveMax: 7,
    bargeChance: 0.3,
    quota: 10,
    winAfloatBelow: 3,
  },

  ships: {
    skiff: { hits: 2, speed: 0.85, fireMin: 5, fireMax: 8, range: 13, firstShot: [2, 6] },
    barge: { hits: 3, speed: 0.7, sappers: 3 },
  },

  shipShot: { flight: 1.6, missChance: 0.25, apex: 1.5 },

  sapper: { stepTime: 1.1, digTime: 2.5, wreckTime: 3, wallCost: 6 },

  // Stone piece sizes and their weights for stage 1 (small pieces dominate).
  pieces: { weights: { 1: 15, 2: 25, 3: 40, 4: 20 } },

  score: {
    shipPerHit: 100,
    sapper: 50,
    keep: 500,
    homeKeep: 1000,
    tile: 5,
    bonus: 2000,
    stageClear: 5000,
  },

  stage: 1,
};
