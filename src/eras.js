import { CONFIG } from './config.js';

export const STAGE_COUNT = CONFIG.eras.length;

export function eraFor(stage, cfg = CONFIG) {
  const i = Math.min(Math.max(1, stage), cfg.eras.length) - 1;
  return cfg.eras[i];
}

// Builds the config one stage plays with: the base numbers scaled by that
// stage's era. Scaling is relative where it can be, so a test config that
// silences ships or barges stays silent in every era.
// `touch` adds the touch-screen Mend bonus.
export function stageConfig(base, stage, { retry = false, touch = false } = {}) {
  const cfg = structuredClone(base);
  const era = eraFor(stage, base);
  const n = stage - 1;

  cfg.stage = stage;
  cfg.era = era;
  cfg.weapon = cfg.weapons[era.id];

  cfg.timers.mend = Math.max(5, base.timers.mend - era.mendCut);
  if (touch && base.touch) cfg.timers.mend += base.touch.mendBonus;
  cfg.touchPlay = touch;

  const f = cfg.fleet;
  f.quota = base.fleet.quota + base.campaign.quotaStep * n;
  f.waves = base.fleet.waves + era.extraWaves;
  f.firstWave = base.fleet.firstWave + era.extraShips;
  f.waveMin = base.fleet.waveMin + era.extraShips;
  f.waveMax = base.fleet.waveMax + era.extraShips;
  f.bargeChance = Math.min(0.6, base.fleet.bargeChance * era.bargeScale);
  f.galleyChance = era.galleyChance;
  f.armouredChance = era.armouredChance;
  f.flagship = era.flagship;

  for (const spec of Object.values(cfg.ships)) {
    spec.speed *= era.shipSpeed;
    if (spec.fireMin !== undefined) {
      spec.fireMin *= era.shipFire;
      spec.fireMax *= era.shipFire;
    }
  }
  cfg.shipShot.flight *= era.shotFlight;

  cfg.map.keepCount = era.keepCount;
  cfg.map.keepMin = Math.min(base.map.keepMin, era.keepCount);
  cfg.map.coastWobble = era.coastWobble;

  cfg.pieces.weights = { ...era.pieces };

  if (retry) {
    cfg.arm.firstArm = base.campaign.retryFirstArm;
    cfg.scorch.rounds = base.campaign.retryScorchRounds;
  }
  return cfg;
}

// Era unlocks are kept in the browser: clearing a stage unlocks the next era.
const UNLOCK_KEY = 'ironmoat.unlocked.v1';

export function loadUnlocked(storage = globalThis.localStorage) {
  try {
    const v = Number(storage.getItem(UNLOCK_KEY));
    return Number.isFinite(v) && v >= 1 ? Math.min(v, STAGE_COUNT) : 1;
  } catch {
    return 1;
  }
}

export function unlockStage(stage, storage = globalThis.localStorage) {
  const next = Math.min(stage, STAGE_COUNT);
  if (next <= loadUnlocked(storage)) return false;
  try {
    storage.setItem(UNLOCK_KEY, String(next));
  } catch {
    // storage may be unavailable (private mode); unlocks just are not kept
  }
  return true;
}
