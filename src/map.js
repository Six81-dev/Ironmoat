import { CONFIG } from './config.js';
import { makeRng } from './rng.js';
import { makeNoise2D, fbm } from './noise.js';
import { T, DIR4 } from './grid.js';

// Generates a coastline map from a seed. The sea is along the top (row 0) and
// ships sail in from there. Returns null-free: retries with derived seeds until
// the keep placement rules can be met.
export function generateMap(seed, cfg = CONFIG) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const map = tryGenerate((seed + attempt * 7919) >>> 0, cfg);
    if (map) {
      map.seed = seed;
      return map;
    }
  }
  throw new Error('Map generation failed for seed ' + seed);
}

function tryGenerate(seed, cfg) {
  const rng = makeRng(seed);
  const { w, h } = cfg.grid;
  const mc = cfg.map;
  const noise = makeNoise2D(rng);
  const terrain = new Uint8Array(w * h);
  const idx = (x, y) => y * w + x;

  // Coastline: water above a wobbly line.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const coast = mc.coastRow + fbm(noise, x * 0.09, y * 0.14, 3) * mc.coastWobble * 1.6;
      terrain[idx(x, y)] = y < coast || y < 3 ? T.WATER : T.LAND;
    }
  }

  // Remove lakes: water not connected to the top row becomes land.
  const seaReach = flood(w, h, (x, y) => y === 0, (i) => terrain[i] === T.WATER);
  for (let i = 0; i < w * h; i++) if (terrain[i] === T.WATER && !seaReach[i]) terrain[i] = T.LAND;

  // Remove islands: keep only land connected to the bottom row.
  const landReach = flood(w, h, (x, y) => y === h - 1, (i) => terrain[i] !== T.WATER);
  for (let i = 0; i < w * h; i++) if (terrain[i] !== T.WATER && !landReach[i]) terrain[i] = T.WATER;

  // Shore: land touching water becomes sand.
  const isWaterAt = (x, y) => x >= 0 && y >= 0 && x < w && y < h && terrain[idx(x, y)] === T.WATER;
  const markSand = () => {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (terrain[idx(x, y)] !== T.LAND) continue;
        if (DIR4.some(([dx, dy]) => isWaterAt(x + dx, y + dy))) terrain[idx(x, y)] = T.SAND;
      }
    }
  };
  markSand();

  // Keeps: 2x2, with a full ring of buildable land around them for the starter wall.
  const m = mc.ringMargin;
  const ringFor = (kx, ky) => ({ x0: kx - m - 1, y0: ky - m - 1, x1: kx + 2 + m, y1: ky + 2 + m });
  const candidates = [];
  for (let ky = 0; ky < h; ky++) {
    for (let kx = 0; kx < w; kx++) {
      const r = ringFor(kx, ky);
      if (r.x0 < 1 || r.y0 < 1 || r.x1 > w - 2 || r.y1 > h - 2) continue;
      // Leave open sea in front, even after the headland below pushes out.
      if (r.y0 - (mc.shoreClearance ?? 0) - 2 < (mc.openSeaRows ?? 3)) continue;
      let ok = true;
      for (let y = r.y0; y <= r.y1 && ok; y++)
        for (let x = r.x0; x <= r.x1 && ok; x++) if (terrain[idx(x, y)] !== T.LAND) ok = false;
      if (ok) candidates.push([kx, ky]);
    }
  }
  rng.shuffle(candidates);
  const keeps = [];
  for (const [kx, ky] of candidates) {
    if (keeps.length >= mc.keepCount) break;
    const far = keeps.every((k) => Math.max(Math.abs(k.x - kx), Math.abs(k.y - ky)) >= mc.keepSpacing);
    if (far) keeps.push({ x: kx, y: ky, ring: ringFor(kx, ky) });
  }
  if (keeps.length < mc.keepMin) return null;
  keeps.sort((a, b) => a.y - b.y || a.x - b.x);

  // Building room: push the coast back around each keep (a rounded headland)
  // so there are at least `shoreClearance` land tiles outside every starter
  // wall. Then redo lakes and sand, since the coastline has moved.
  const clear = mc.shoreClearance ?? 0;
  if (clear > 0) {
    const reach = clear + 2.2; // rounds the headland's outer edge
    for (const k of keeps) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = Math.max(k.ring.x0 - x, x - k.ring.x1, 0);
          const dy = Math.max(k.ring.y0 - y, y - k.ring.y1, 0);
          // +1 so the sand strip lands beyond the margin.
          if (Math.max(dx, dy) <= clear + 1 || dx * dx + dy * dy <= reach * reach) terrain[idx(x, y)] = T.LAND;
        }
      }
    }
    for (let i = 0; i < w * h; i++) if (terrain[i] === T.SAND) terrain[i] = T.LAND;
    const sea = flood(w, h, (x, y) => y === 0, (i) => terrain[i] === T.WATER);
    for (let i = 0; i < w * h; i++) if (terrain[i] === T.WATER && !sea[i]) terrain[i] = T.LAND;
    markSand();
  }

  const inRing = (x, y, pad = 0) =>
    keeps.some((k) => x >= k.ring.x0 - pad && x <= k.ring.x1 + pad && y >= k.ring.y0 - pad && y <= k.ring.y1 + pad);

  // Rock outcrops, kept clear of keep rings.
  for (let o = 0; o < mc.rockOutcrops; o++) {
    let x = rng.int(1, w - 2);
    let y = rng.int(1, h - 2);
    const size = rng.int(1, 4);
    for (let s = 0; s < size; s++) {
      if (x >= 0 && y >= 0 && x < w && y < h && terrain[idx(x, y)] === T.LAND && !inRing(x, y, Math.max(1, mc.shoreClearance ?? 0))) {
        terrain[idx(x, y)] = T.ROCK;
      }
      const [dx, dy] = rng.pick(DIR4);
      x += dx;
      y += dy;
    }
  }

  // Bonus plots: open land outside every starter ring, so claiming one takes extra walls.
  const bonusPlots = [];
  const landTiles = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++)
      if (terrain[idx(x, y)] === T.LAND && !inRing(x, y)) landTiles.push([x, y]);
  rng.shuffle(landTiles);
  for (const [x, y] of landTiles) {
    if (bonusPlots.length >= mc.bonusPlots) break;
    if (bonusPlots.every((b) => Math.abs(b.x - x) + Math.abs(b.y - y) > 8)) bonusPlots.push({ x, y });
  }

  // Landing sites for troop barges: diagonal stretches of shore, i.e. sand with
  // water both beside it and above or below it.
  const landingSites = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (terrain[idx(x, y)] !== T.SAND) continue;
      const wx = isWaterAt(x - 1, y) ? -1 : isWaterAt(x + 1, y) ? 1 : 0;
      const wy = isWaterAt(x, y - 1) ? -1 : isWaterAt(x, y + 1) ? 1 : 0;
      if (wx && wy) landingSites.push({ x, y, ax: x, ay: y + wy });
    }
  }
  if (landingSites.length === 0) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (terrain[idx(x, y)] === T.SAND && isWaterAt(x, y - 1)) landingSites.push({ x, y, ax: x, ay: y - 1 });
  }

  return { w, h, terrain, keeps, bonusPlots, landingSites };
}

function flood(w, h, isSeed, passable) {
  const seen = new Uint8Array(w * h);
  const queue = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (isSeed(x, y) && passable(i)) {
        seen[i] = 1;
        queue.push(i);
      }
    }
  while (queue.length) {
    const i = queue.pop();
    const x = i % w;
    const y = (i - x) / w;
    for (const [dx, dy] of DIR4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (!seen[j] && passable(j)) {
        seen[j] = 1;
        queue.push(j);
      }
    }
  }
  return seen;
}
