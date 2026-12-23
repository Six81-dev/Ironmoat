import { CONFIG } from './config.js';
import { makeRng } from './rng.js';
import { makeNoise2D, fbm } from './noise.js';
import { T, DIR4 } from './grid.js';

// Generates a coastline map from a seed. The sea is along the top (row 0), and
// `cfg.map.kind` picks the shape of the coast: an open shore, an inlet cut
// into the land, a peninsula with sea down both sides as well, or an island. Returns null-free: retries with derived seeds until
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

  // Coastline: water outside a wobbly outline.
  const isSea = coastShape(mc, w, rng);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sea = y < 3 || isSea(x, y, fbm(noise, x * 0.09, y * 0.14, 3));
      terrain[idx(x, y)] = sea ? T.WATER : T.LAND;
    }
  }

  // An island has sea along every edge; any other coast runs off the bottom.
  const island = !!mc.island;

  // Remove lakes: water not connected to the top row becomes land.
  const seaReach = flood(w, h, (x, y) => y === 0, (i) => terrain[i] === T.WATER);
  for (let i = 0; i < w * h; i++) if (terrain[i] === T.WATER && !seaReach[i]) terrain[i] = T.LAND;

  // Remove stray islands: keep only land connected to the bottom row, or to
  // the middle of the map.
  const landReach = flood(w, h, (x, y) => (island ? x === w >> 1 && y === h >> 1 : y === h - 1), (i) => terrain[i] !== T.WATER);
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
      if (island) {
        // The same on the other three sides, so headlands leave ships room.
        const pad = (mc.shoreClearance ?? 0) + 2;
        if (r.y1 + pad > h - 1 - (mc.openSeaRows ?? 3) || r.x0 - pad < 2 || r.x1 + pad > w - 3) continue;
      }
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

  // The inlet must still be open after the headlands, with a keep on each bank.
  let channel = null;
  if (mc.kind === 'inlet') {
    channel = findChannel(w, h, terrain, isSea.cx);
    if (!channel || channel.end.y < mc.inletDepth) return null;
    if (!keeps.some((k) => k.x < channel.end.x) || !keeps.some((k) => k.x > channel.end.x)) return null;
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

  return { w, h, terrain, keeps, bonusPlots, landingSites, island, channel: channel && channel.end, channelMouth: channel && channel.mouth };
}

// The outline of each coast type, as a test of whether tile (x, y) is sea.
// `n` is that tile's noise, roughly -1 to 1.
function coastShape(mc, w, rng) {
  if (mc.kind === 'inlet') {
    const cx = w / 2 - 0.5 + rng.range(-5, 5);
    const sea = (x, y, n) => {
      if (y < 8 + n * 4) return true;
      const half = Math.max(2.2, 4.8 - Math.max(0, y - 8) * 0.17 + n * 2);
      return Math.abs(x - cx) < half && y < 21 + n * 3;
    };
    sea.cx = cx;
    return sea;
  }
  if (mc.kind === 'peninsula') {
    const cx = w / 2 - 0.5 + rng.range(-2, 2);
    return (x, y, n) => y < 6 + n * 3 || Math.abs(x - cx) > 9.5 + Math.max(0, y - 20) * 1.7 + n * 3;
  }
  if (mc.island) {
    const [rx, ry] = mc.island;
    const cx = w / 2 - 0.5;
    const cy = mc.islandRow;
    return (x, y, n) => x < 2 || x > w - 3 || y > mc.islandRow * 2 - 3 || (Math.abs(x - cx) / rx) ** 2.6 + (Math.abs(y - cy) / ry) ** 2.6 > 1 + n * 0.5;
  }
  return (x, y, n) => y < mc.coastRow + n * mc.coastWobble * 1.6;
}

// Follows an inlet down from the open sea near column `cx` for as long as it
// stays at least three tiles wide. Returns the middle of
// its first row and its last.
function findChannel(w, h, terrain, cx) {
  let x = Math.round(cx);
  let end = null;
  let mouth = null; // the first row with land on both sides
  const wet = (tx, y) => tx >= 0 && tx < w && terrain[y * w + tx] === T.WATER;
  for (let y = 5; y < h; y++) {
    if (!wet(x, y)) x = [x - 1, x + 1].find((tx) => wet(tx, y)) ?? -1;
    if (x < 0) break;
    let l = x;
    let r = x;
    while (wet(l - 1, y)) l--;
    while (wet(r + 1, y)) r++;
    if (r - l < 2) break;
    if (r - l < 14) {
      x = Math.round((l + r) / 2);
      mouth ||= { x, y };
    }
    end = { x, y };
  }
  return mouth && { mouth, end };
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
