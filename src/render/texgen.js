// Procedural PBR texture painting, with no DOM or WebGL so it can run (and be
// tested) anywhere. Each painter fills square, seamlessly tiling layers:
//   albedo  RGB 0..1 (treated as sRGB)
//   height  0..1, turned into a normal map
//   rough   0..1 roughness
//   ao      0..1 ambient occlusion
// packTextureSet() turns those into three RGBA byte arrays: albedo, normal and
// ORM (R = occlusion, G = roughness, B = unused).

// ---- seeded, periodic noise -----------------------------------------------

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Value noise on a lattice that wraps every `period` cells.
export function periodicNoise(seed, period) {
  const rnd = mulberry(seed);
  const vals = new Float32Array(period * period);
  for (let i = 0; i < vals.length; i++) vals[i] = rnd();
  const s = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = s(x - ix);
    const fy = s(y - iy);
    const x0 = ((ix % period) + period) % period;
    const y0 = ((iy % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const a = vals[y0 * period + x0];
    const b = vals[y0 * period + x1];
    const c = vals[y1 * period + x0];
    const d = vals[y1 * period + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

// Fractal sum of periodic noise in 0..1. u, v are 0..1 texture coordinates.
export function makeFbm(seed, basePeriod, octaves = 4) {
  const layers = [];
  for (let o = 0; o < octaves; o++) layers.push(periodicNoise(seed + o * 101, basePeriod << o));
  return (u, v) => {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      const p = basePeriod << o;
      sum += layers[o](u * p, v * p) * amp;
      norm += amp;
      amp *= 0.5;
    }
    return sum / norm;
  };
}

// Periodic cellular noise: distance to the nearest and second nearest feature
// point, plus the nearest cell's random id.
export function makeCells(seed, cells) {
  const rnd = mulberry(seed);
  const pts = new Float32Array(cells * cells * 3);
  for (let i = 0; i < cells * cells; i++) {
    pts[i * 3] = rnd();
    pts[i * 3 + 1] = rnd();
    pts[i * 3 + 2] = rnd();
  }
  const out = { f1: 0, f2: 0, id: 0 };
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let f1 = 9;
    let f2 = 9;
    let id = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const gx = cx + dx;
        const gy = cy + dy;
        const wx = ((gx % cells) + cells) % cells;
        const wy = ((gy % cells) + cells) % cells;
        const k = (wy * cells + wx) * 3;
        const px = gx + pts[k] * 0.8 + 0.1;
        const py = gy + pts[k + 1] * 0.8 + 0.1;
        const d = Math.hypot(px - x, py - y);
        if (d < f1) {
          f2 = f1;
          f1 = d;
          id = pts[k + 2];
        } else if (d < f2) f2 = d;
      }
    }
    out.f1 = f1;
    out.f2 = f2;
    out.id = id;
    return out;
  };
}

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

// ---- painters ---------------------------------------------------------------
// Each painter returns { at(u, v, px) } where px is filled with
// [r, g, b, height, rough, ao]. `size` lets painters scale fine detail.

function stoneBlocks(seed) {
  // Coursed ashlar: rows of blocks in running bond, chipped edges, mortar.
  const n = makeFbm(seed, 4, 5);
  const fine = makeFbm(seed + 7, 16, 3);
  const rows = 6;
  const rnd = mulberry(seed + 3);
  const rowOff = [];
  const blockLen = [];
  for (let r = 0; r < rows; r++) {
    rowOff.push(rnd());
    const cuts = [0];
    while (cuts[cuts.length - 1] < 1) cuts.push(cuts[cuts.length - 1] + 0.2 + rnd() * 0.18);
    // Rescale so the row tiles: last cut lands exactly on 1.
    const total = cuts[cuts.length - 1];
    blockLen.push(cuts.map((c) => c / total));
  }
  const light = hex(0xe6dcc6);
  const dark = hex(0xbfb096);
  const mortar = hex(0x9c8f7a);
  return (u, v, px) => {
    const rv = v * rows;
    const r = Math.min(rows - 1, Math.floor(rv));
    const fy = rv - r;
    let uu = (u + rowOff[r]) % 1;
    const cuts = blockLen[r];
    let k = 1;
    while (cuts[k] < uu) k++;
    const bx0 = cuts[k - 1];
    const bx1 = cuts[k];
    const ex = Math.min(uu - bx0, bx1 - uu) * rows; // edge distance in row units
    const ey = Math.min(fy, 1 - fy);
    const wob = (n(u, v) - 0.5) * 0.09;
    const edge = Math.min(ex, ey) + wob;
    const blockId = ((r * 31 + k * 17) % 23) / 23;
    const inMortar = smooth(0.03, 0.09, edge);
    const bevel = smooth(0.02, 0.14, edge);
    const tone = clamp01(0.35 + blockId * 0.45 + (n(u * 2, v * 2) - 0.5) * 0.5);
    const f = fine(u, v);
    let cr = mix(dark[0], light[0], tone);
    let cg = mix(dark[1], light[1], tone);
    let cb = mix(dark[2], light[2], tone);
    const grime = smooth(0.4, 0.8, n(u + 0.3, v)) * 0.15;
    cr = mix(mortar[0], cr * (0.9 + f * 0.2) - grime, inMortar);
    cg = mix(mortar[1], cg * (0.9 + f * 0.2) - grime, inMortar);
    cb = mix(mortar[2], cb * (0.9 + f * 0.2) - grime * 0.8, inMortar);
    px[0] = cr;
    px[1] = cg;
    px[2] = cb;
    px[3] = 0.15 + bevel * 0.6 + (f - 0.5) * 0.18 + (n(u * 3, v * 3) - 0.5) * 0.1;
    px[4] = mix(0.95, 0.78 + (1 - f) * 0.15, inMortar);
    px[5] = mix(0.65, 1, smooth(0.0, 0.12, edge));
  };
}

function roughStone(seed) {
  // Natural rock: layered fbm with a few wandering cracks. The cracks follow
  // cellular edges, bent by noise and broken off, so they never close into
  // cells that would read as paving.
  const n = makeFbm(seed, 4, 6);
  const cells = makeCells(seed + 9, 4);
  const bend = makeFbm(seed + 13, 4, 4);
  const fine = makeFbm(seed + 17, 24, 3);
  const a = hex(0x9a958c);
  const b = hex(0x6c675f);
  const moss = hex(0x5f6b3a);
  return (u, v, px) => {
    const h = n(u, v);
    const f = fine(u, v);
    const bx = bend(u, v) - 0.5;
    const by = bend(u + 0.5, v + 0.25) - 0.5;
    const c = cells(u + bx * 0.35, v + by * 0.35);
    const open = smooth(0.5, 0.66, bend(u + 0.25, v + 0.6));
    const crack = 1 - (1 - smooth(0.0, 0.05, c.f2 - c.f1)) * open;
    const t = clamp01(h * 1.6 - 0.3 + (f - 0.5) * 0.5);
    const m = smooth(0.55, 0.75, n(u + 0.21, v + 0.7)) * 0.5;
    px[0] = mix(mix(b[0], a[0], t), moss[0], m) * (0.6 + crack * 0.4);
    px[1] = mix(mix(b[1], a[1], t), moss[1], m) * (0.6 + crack * 0.4);
    px[2] = mix(mix(b[2], a[2], t), moss[2], m) * (0.6 + crack * 0.4);
    px[3] = h * 0.75 + crack * 0.2 + f * 0.12;
    px[4] = 0.88 - h * 0.12;
    px[5] = 0.55 + crack * 0.45;
  };
}

function woodPlanks(seed) {
  // Planks run along u; grain streaks, knots and dark seams.
  const grain = makeFbm(seed, 2, 5);
  const knots = makeCells(seed + 5, 3);
  const n = makeFbm(seed + 2, 8, 3);
  const planks = 4;
  const light = hex(0xb07a48);
  const dark = hex(0x6e4424);
  return (u, v, px) => {
    const pv = v * planks;
    const p = Math.floor(pv);
    const fy = pv - p;
    const id = ((p * 7919) % 13) / 13;
    const uu = u;
    const g = grain(uu * 1, (v + id * 0.37) * 8);
    const streak = Math.sin((v * planks * 9 + g * 6 + id * 3) * Math.PI) * 0.5 + 0.5;
    const k = knots((u + id * 0.5) % 1, v);
    const knot = 1 - smooth(0.0, 0.12, k.f1 + (k.id > 0.3 ? 1 : 0));
    const seam = smooth(0.0, 0.06, Math.min(fy, 1 - fy));
    const t = clamp01(0.25 + streak * 0.35 + id * 0.3 - knot * 0.5 + (n(u, v) - 0.5) * 0.25);
    px[0] = mix(dark[0], light[0], t) * (0.55 + seam * 0.45);
    px[1] = mix(dark[1], light[1], t) * (0.55 + seam * 0.45);
    px[2] = mix(dark[2], light[2], t) * (0.55 + seam * 0.45);
    px[3] = 0.4 + seam * 0.4 + streak * 0.08 - knot * 0.15 + (g - 0.5) * 0.1;
    px[4] = 0.72 + (1 - t) * 0.18;
    px[5] = 0.5 + seam * 0.5;
  };
}

function metal(seed) {
  // Cast and forged metal: near-white so it can be tinted, with a gently
  // uneven skin, darker staining in the hollows and a few pits.
  const n = makeFbm(seed, 4, 4);
  const pits = makeFbm(seed + 4, 32, 2);
  return (u, v, px) => {
    const h = n(u, v);
    const p = smooth(0.68, 0.78, pits(u, v));
    const stain = smooth(0.52, 0.3, h);
    const g = 0.94 - stain * 0.2 - p * 0.12;
    px[0] = g;
    px[1] = g * (0.99 - stain * 0.02);
    px[2] = g * (0.98 - stain * 0.05);
    px[3] = 0.5 + (h - 0.5) * 0.22 - p * 0.08;
    px[4] = clamp01(0.42 + stain * 0.35 + p * 0.25);
    px[5] = 1 - p * 0.25;
  };
}

function timber(seed) {
  // Hewn beam: long grain along u, with checks (drying cracks) and knots.
  // Near-white so it can be tinted. Sampled with UVs that follow each beam.
  const n = makeFbm(seed, 2, 4);
  const fine = makeFbm(seed + 3, 32, 2);
  const knots = makeCells(seed + 5, 3);
  return (u, v, px) => {
    const warp = n(u, v) * 2.4;
    const ring = Math.sin((v * 9 + warp) * Math.PI * 2) * 0.5 + 0.5;
    const thin = Math.sin((v * 27 + warp * 2) * Math.PI * 2) * 0.5 + 0.5;
    const crack = smooth(0.93, 0.99, Math.sin((v * 5 + n(u, v + 0.4) * 1.3) * Math.PI * 2) * 0.5 + 0.5) * smooth(0.45, 0.6, n(u * 2, v));
    const k = knots(u, v);
    const knot = k.id > 0.55 ? 1 - smooth(0.03, 0.1, k.f1) : 0;
    const f = fine(u, v);
    const t = 0.98 - ring * 0.22 - thin * 0.1 - knot * 0.35 - crack * 0.5 + (f - 0.5) * 0.12;
    px[0] = t;
    px[1] = t * 0.97;
    px[2] = t * 0.92;
    px[3] = 0.6 - ring * 0.12 - crack * 0.5 - knot * 0.1 + (f - 0.5) * 0.1;
    px[4] = 0.78 + ring * 0.12;
    px[5] = 1 - crack * 0.5;
  };
}

function paint(seed) {
  // Painted steel: smooth, with speckled wear and a few rust streaks.
  const n = makeFbm(seed, 4, 5);
  const streak = makeFbm(seed + 3, 8, 3);
  const rust = hex(0x7a4a2a);
  return (u, v, px) => {
    const h = n(u, v);
    const wear = smooth(0.68, 0.74, h);
    const s = smooth(0.62, 0.8, streak(u * 4, v)) * 0.6;
    const base = 0.86 + (h - 0.5) * 0.1;
    px[0] = mix(base, rust[0] * 1.6, s * 0.5) * (1 - wear * 0.3);
    px[1] = mix(base, rust[1] * 1.6, s * 0.5) * (1 - wear * 0.3);
    px[2] = mix(base, rust[2] * 1.6, s * 0.5) * (1 - wear * 0.3);
    px[3] = 0.6 - wear * 0.2 + (h - 0.5) * 0.05;
    px[4] = 0.38 + wear * 0.35 + s * 0.25;
    px[5] = 1 - wear * 0.2;
  };
}

function cloth(seed) {
  // Canvas weave, neutral for tinting.
  const n = makeFbm(seed, 4, 4);
  return (u, v, px) => {
    const w = 64;
    const a = Math.sin(u * w * Math.PI * 2) * 0.5 + 0.5;
    const b = Math.sin(v * w * Math.PI * 2) * 0.5 + 0.5;
    const weave = (a * 0.5 + b * 0.5) * 0.6 + 0.4;
    const h = n(u, v);
    const g = 0.82 + (h - 0.5) * 0.18 - (1 - weave) * 0.1;
    px[0] = g;
    px[1] = g * 0.98;
    px[2] = g * 0.94;
    px[3] = weave * 0.5 + h * 0.2;
    px[4] = 0.9;
    px[5] = 0.85 + weave * 0.15;
  };
}

function shingles(seed) {
  // Overlapping roof shingles in offset rows.
  const n = makeFbm(seed, 4, 4);
  const rows = 8;
  const per = 6;
  return (u, v, px) => {
    const rv = v * rows;
    const r = Math.floor(rv);
    const fy = rv - r;
    const uu = (u * per + (r % 2) * 0.5) % per;
    const c = Math.floor(uu);
    const fx = uu - c;
    const id = (((r * 13 + c * 7) % 11) / 11) * 0.3;
    const edge = smooth(0.0, 0.1, Math.min(fx, 1 - fx));
    const h = n(u, v);
    const t = 0.65 + id + (h - 0.5) * 0.3;
    px[0] = t * (0.6 + fy * 0.4) * (0.7 + edge * 0.3);
    px[1] = t * (0.6 + fy * 0.4) * (0.7 + edge * 0.3);
    px[2] = t * (0.6 + fy * 0.4) * (0.7 + edge * 0.3);
    px[3] = fy * 0.7 + edge * 0.2 + h * 0.1;
    px[4] = 0.85;
    px[5] = 0.55 + fy * 0.45;
  };
}

function plain(seed) {
  // Subtle neutral variation for anything without a specific surface.
  const n = makeFbm(seed, 4, 5);
  return (u, v, px) => {
    const h = n(u, v);
    px[0] = px[1] = px[2] = 0.9 + (h - 0.5) * 0.16;
    px[3] = h * 0.5;
    px[4] = 0.85 + (h - 0.5) * 0.1;
    px[5] = 1;
  };
}

function grass(seed) {
  const n = makeFbm(seed, 4, 5);
  const blades = makeFbm(seed + 1, 64, 2);
  const flowers = makeCells(seed + 2, 14);
  const a = hex(0x86a650);
  const b = hex(0x52742f);
  const dry = hex(0xa3a45a);
  return (u, v, px) => {
    const h = n(u, v);
    const bl = blades(u, v);
    const d = smooth(0.58, 0.72, n(u + 0.5, v + 0.1));
    const t = clamp01(h * 1.2 - 0.1 + (bl - 0.5) * 0.3);
    let r = mix(b[0], a[0], t);
    let g = mix(b[1], a[1], t);
    let bb = mix(b[2], a[2], t);
    r = mix(r, dry[0], d * 0.5);
    g = mix(g, dry[1], d * 0.5);
    bb = mix(bb, dry[2], d * 0.5);
    const f = flowers(u, v);
    if (f.f1 < 0.05 && f.id > 0.82) {
      const yellow = f.id > 0.91;
      r = yellow ? 0.92 : 0.95;
      g = yellow ? 0.82 : 0.93;
      bb = yellow ? 0.3 : 0.9;
    }
    px[0] = r;
    px[1] = g;
    px[2] = bb;
    px[3] = bl * 0.35 + h * 0.5;
    px[4] = 0.92;
    px[5] = 0.7 + bl * 0.3;
  };
}

// A canopy seen close: overlapping leaf clumps with dark gaps between.
function leaves(seed) {
  const n = makeFbm(seed, 4, 4);
  const big = makeCells(seed + 1, 7);
  const small = makeCells(seed + 2, 17);
  return (u, v, px) => {
    const g = big(u, v);
    const clump = 1 - smooth(0.1, 0.75, g.f1);
    const s = small(u, v);
    const leaf = 1 - smooth(0.15, 0.7, s.f1);
    const t = clamp01(0.25 + clump * 0.35 + leaf * 0.4 + (n(u, v) - 0.5) * 0.4 + (s.id - 0.5) * 0.2);
    px[0] = mix(0.42, 1.0, t);
    px[1] = mix(0.5, 1.0, t);
    px[2] = mix(0.38, 0.82, t);
    px[3] = clump * 0.5 + leaf * 0.5;
    px[4] = 0.85;
    px[5] = 0.45 + t * 0.55;
  };
}

function sand(seed) {
  const n = makeFbm(seed, 4, 5);
  const grain = makeFbm(seed + 1, 128, 1);
  const pebbles = makeCells(seed + 3, 20);
  const a = hex(0xe2cf9c);
  const b = hex(0xc2a874);
  return (u, v, px) => {
    const h = n(u, v);
    const ripple = Math.sin((u * 6 + v * 2 + h * 1.5) * Math.PI * 2) * 0.5 + 0.5;
    const gr = grain(u, v);
    const p = pebbles(u, v);
    const peb = p.id > 0.85 ? 1 - smooth(0.04, 0.07, p.f1) : 0;
    const t = clamp01(h * 0.9 + gr * 0.25 - 0.1);
    px[0] = mix(mix(b[0], a[0], t), 0.55, peb * 0.7);
    px[1] = mix(mix(b[1], a[1], t), 0.52, peb * 0.7);
    px[2] = mix(mix(b[2], a[2], t), 0.48, peb * 0.7);
    px[3] = ripple * 0.35 + gr * 0.15 + peb * 0.4;
    px[4] = 0.95 - peb * 0.2;
    px[5] = 0.85 + ripple * 0.15;
  };
}

function dirt(seed) {
  const n = makeFbm(seed, 4, 5);
  const stones = makeCells(seed + 4, 12);
  const a = hex(0x8f7a58);
  const b = hex(0x62503a);
  return (u, v, px) => {
    const h = n(u, v);
    const s = stones(u, v);
    const st = s.id > 0.7 ? 1 - smooth(0.05, 0.1, s.f1) : 0;
    const t = clamp01(h * 1.3 - 0.15);
    px[0] = mix(mix(b[0], a[0], t), 0.6, st * 0.6);
    px[1] = mix(mix(b[1], a[1], t), 0.57, st * 0.6);
    px[2] = mix(mix(b[2], a[2], t), 0.52, st * 0.6);
    px[3] = h * 0.6 + st * 0.4;
    px[4] = 0.95;
    px[5] = 0.7 + st * 0.3;
  };
}

export const PAINTERS = { stoneBlocks, roughStone, woodPlanks, timber, metal, paint, cloth, shingles, plain, grass, leaves, sand, dirt };

// ---- packing ---------------------------------------------------------------

// Paints a texture set at `size` x `size` and returns byte arrays ready for
// textures: { albedo, normal, orm } (RGBA, row-major, size*size*4 each).
export function packTextureSet(kind, size, seed = 1, normalStrength = 3) {
  const paintFn = PAINTERS[kind](seed);
  const n = size * size;
  const albedo = new Uint8Array(n * 4);
  const normal = new Uint8Array(n * 4);
  const orm = new Uint8Array(n * 4);
  const height = new Float32Array(n);
  const px = [0, 0, 0, 0, 0, 0];
  const to8 = (x) => Math.round(clamp01(x) * 255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      paintFn((x + 0.5) / size, (y + 0.5) / size, px);
      albedo[i * 4] = to8(px[0]);
      albedo[i * 4 + 1] = to8(px[1]);
      albedo[i * 4 + 2] = to8(px[2]);
      albedo[i * 4 + 3] = 255;
      height[i] = px[3];
      orm[i * 4] = to8(px[5]);
      orm[i * 4 + 1] = to8(px[4]);
      orm[i * 4 + 2] = 0;
      orm[i * 4 + 3] = 255;
    }
  }
  // Normals from the wrapped height field (Sobel), scaled to texel size.
  const k = normalStrength * (size / 256);
  const H = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1);
      const dy = H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1);
      let nx = -dx * k;
      let ny = -dy * k;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * size + x) * 4;
      normal[i] = Math.round((nx * 0.5 + 0.5) * 255);
      normal[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normal[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normal[i + 3] = 255;
    }
  }
  return { albedo, normal, orm, size };
}
