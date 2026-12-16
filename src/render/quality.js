// Graphics quality tiers. The tier is picked automatically on first load from
// the device, can be changed from the title screen, and is remembered.

export const TIERS = {
  low: { name: 'Low', texSize: 128, textures: true, shadows: 1024, softShadows: false, post: false, bloom: false, msaa: 0, pixelRatio: 1, particles: 500, debris: 60, waterSegs: 96 },
  medium: { name: 'Medium', texSize: 256, textures: true, shadows: 2048, softShadows: true, post: true, bloom: true, msaa: 4, pixelRatio: 1.25, particles: 1400, debris: 160, waterSegs: 160 },
  high: { name: 'High', texSize: 256, textures: true, shadows: 4096, softShadows: true, post: true, bloom: true, msaa: 4, pixelRatio: 2, particles: 2400, debris: 260, waterSegs: 220 },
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
