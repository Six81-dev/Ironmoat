// Graphics quality tiers. The tier is picked automatically on first load from
// the device, can be changed from the title screen, and is remembered.

// texSize is for textures painted in code; `sharp` picks the larger surface
// images (surfaces.js). pixelRatio is the sharpest each tier draws; resolution.js lowers it when
// frames run slow.
export const TIERS = {
  low: { name: 'Low', texSize: 256, sharp: false, textures: true, shadows: 2048, softShadows: false, post: false, bloom: false, msaa: 0, pixelRatio: 2, particles: 500, rain: 700, debris: 60, waterSegs: 96, scenery: 0.5, horizon: { step: 3, growth: 1.13, far: 420, trees: 0.4 } },
  medium: { name: 'Medium', texSize: 256, sharp: true, textures: true, shadows: 2048, softShadows: true, post: true, bloom: true, msaa: 4, pixelRatio: 1.25, particles: 1400, rain: 1600, debris: 160, waterSegs: 160, scenery: 1, horizon: { step: 2, growth: 1.09, far: 420, trees: 0.7 } },
  high: { name: 'High', texSize: 256, sharp: true, textures: true, shadows: 4096, softShadows: true, post: true, bloom: true, msaa: 4, pixelRatio: 2, particles: 2400, rain: 2600, debris: 260, waterSegs: 220, scenery: 1, horizon: { step: 2, growth: 1.07, far: 420, trees: 1 } },
};

const KEY = 'ironmoat.quality';
let current = null;

function storage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

// A rough guess from the device: phones and small GPUs get Low, big screens
// with plenty of cores get High, everything else Medium.
export function detectTier(env = globalThis) {
  const nav = env.navigator || {};
  const mobile = /Android|iPhone|iPad|Mobile/i.test(nav.userAgent || '');
  const cores = nav.hardwareConcurrency || 4;
  const mem = nav.deviceMemory || 8;
  if (mobile || cores <= 2 || mem <= 2) return 'low';
  if (cores >= 8 && mem >= 8) return 'high';
  return 'medium';
}

export function qualityId() {
  if (!current) {
    const saved = storage()?.getItem(KEY);
    current = TIERS[saved] ? saved : detectTier();
  }
  return current;
}

export function quality() {
  return TIERS[qualityId()];
}

// Changing tiers reloads the page, since textures and render targets are
// built once at start.
export function setQuality(id) {
  if (!TIERS[id]) return;
  storage()?.setItem(KEY, id);
  current = id;
}
