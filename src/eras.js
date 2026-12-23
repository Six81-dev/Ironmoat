import { CONFIG } from './config.js';
import { coastFor } from './coasts.js';

export const STAGE_COUNT = CONFIG.eras.length;

export function eraFor(stage, cfg = CONFIG) {
  const i = Math.min(Math.max(1, stage), cfg.eras.length) - 1;
  return cfg.eras[i];
}

// Builds the config one stage plays with: the base numbers scaled by that
// stage's era. Scaling is relative where it can be, so a test config that
// silences ships or barges stays silent in every era.
// `touch` adds the touch-screen Mend bonus, and `coast` is the coast type
// picked for the stage.
export function stageConfig(base = CONFIG, stage = 1, { retry = false, touch = false, coast = 'shore' } = {}) {
  const cfg = structuredClone(base);
  const era = eraFor(stage, base);
  const n = stage - 1;

  cfg.stage = stage;
  cfg.era = era;
  cfg.weapon = cfg.weapons[era.id];

  const shape = coastFor(coast, base);
  cfg.timers.mend = Math.max(5, base.timers.mend - era.mendCut);
  if (touch && base.touch) cfg.timers.mend += base.touch.mendBonus;
  cfg.touchPlay = touch;

  const f = cfg.fleet;
  f.quota = base.fleet.quota + base.campaign.quotaStep * n - (era.quotaCut ?? 0) + (shape.extraQuota ?? 0);
  f.waves = base.fleet.waves + era.extraWaves;
  f.firstWave = base.fleet.firstWave + era.extraShips;
  f.waveMin = base.fleet.waveMin + era.extraShips;
  f.waveMax = base.fleet.waveMax + era.extraShips;
  f.bargeChance = Math.min(0.6, base.fleet.bargeChance * era.bargeScale * (shape.bargeScale ?? 1));
  f.galleyChance = era.galleyChance;
  f.armouredChance = era.armouredChance;
  f.flagship = !!(base.fleet.bosses && era.boss);
  if (era.boss) cfg.ships.flagship.hits = era.boss.hits;

  const fire = era.shipFire * (shape.shipFire ?? 1);
  for (const spec of Object.values(cfg.ships)) {
    spec.speed *= era.shipSpeed;
    if (spec.fireMin !== undefined) {
      spec.fireMin *= fire;
      spec.fireMax *= fire;
    }
  }
  cfg.shipShot.flight *= era.shotFlight;

  cfg.map.keepCount = era.keepCount;
  cfg.map.keepMin = Math.min(base.map.keepMin, era.keepCount);
  cfg.map.coastWobble = era.coastWobble;

  cfg.coast = shape;
  cfg.map.kind = coast;
  cfg.map.island = shape.island;
  cfg.map.keepMin = Math.min(cfg.map.keepMin, shape.keepMin ?? Infinity);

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
