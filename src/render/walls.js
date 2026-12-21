import { BlockBuilder } from './blocks.js';

// Walls join up: each wall tile is a plain core, and every side that faces
// open ground gets its own dressed face with a crenellated parapet. Posts
// close the corners, and a turret stands where two straight runs meet.

const DIRS4 = [
  [1, 0], // 0: east, the side modelled by sideGeometry
  [0, 1],
  [-1, 0],
  [0, -1],
];

// What stands on the wall tile at (x, y). `isWall(x, y)` answers for any tile.
// Returns { sides, posts, turret }: open side numbers, and corner numbers
// (corner k lies between side k and side k + 1).
export function wallParts(isWall, x, y) {
  const near = DIRS4.map(([dx, dy]) => isWall(x + dx, y + dy));
  const sides = [];
  const posts = [];
  for (let k = 0; k < 4; k++) {
    if (!near[k]) sides.push(k);
    const n = (k + 1) % 4;
    const diag = isWall(x + DIRS4[k][0] + DIRS4[n][0], y + DIRS4[k][1] + DIRS4[n][1]);
    if (near[k] === near[n] && (!near[k] || !diag)) posts.push(k);
  }
  const turret = isCorner(isWall, x, y) && !DIRS4.some(([dx, dy]) => isWall(x + dx, y + dy) && isCorner(isWall, x + dx, y + dy));
  return { sides, posts, turret };
}

function isCorner(isWall, x, y) {
  const [e, s, w, n] = DIRS4.map(([dx, dy]) => isWall(x + dx, y + dy));
  return e !== w && s !== n;
}

const TOP = 0.6; // walkway height
const CORE = [-0.5, -0.4, -0.5, 0.5, TOP, 0.5];
const PALE = [1.12, 1.1, 1.05];
const PATH = [0.8, 0.77, 0.72];

export function coreGeometry() {
  return new BlockBuilder().add(1, 1, 1, 0, TOP - 1, 0, { bevel: 0, seg: 0.5, tint: [0.9, 0.9, 0.9], top: PATH }).build();
}

// The dressed face for an open side, facing +x: a battered footing, a string
// course and a parapet with two merlons, evenly spaced along a run of tiles.
export function sideGeometry() {
  const b = new BlockBuilder();
  const ends = 'z+ z-';
  b.add(0.09, 0.5, 1, 0.495, -0.36, 0, { bevel: 0.03, seg: 0.5, skip: ends, tint: [0.92, 0.93, 0.88] });
  b.add(0.2, 0.07, 1, 0.42, TOP - 0.05, 0, { bevel: 0.018, seg: 0.5, skip: ends, tint: PALE, under: true });
  b.add(0.15, 0.11, 1, 0.42, TOP + 0.02, 0, { bevel: 0.012, seg: 0.25, skip: ends });
  for (const z of [-0.25, 0.25]) {
    b.add(0.16, 0.17, 0.29, 0.42, TOP + 0.12, z, { bevel: 0.015 });
    b.add(0.2, 0.045, 0.33, 0.42, TOP + 0.28, z, { bevel: 0.016, tint: PALE });
  }
  return b.build({ extra: [CORE] });
}

// Corner post between sides 0 (+x) and 1 (+z).
export function postGeometry() {
  const b = new BlockBuilder();
  b.add(0.2, 1.06, 0.2, 0.42, -0.36, 0.42, { bevel: 0.022, seg: 0.35 });
  b.add(0.24, 0.05, 0.24, 0.42, TOP + 0.09, 0.42, { bevel: 0.016, tint: PALE });
  b.add(0.18, 0.2, 0.18, 0.42, TOP + 0.13, 0.42, { bevel: 0.016 });
  b.add(0.23, 0.05, 0.23, 0.42, TOP + 0.32, 0.42, { bevel: 0.018, tint: PALE });
  return b.build({ extra: [CORE] });
}

export function turretGeometry() {
  const b = new BlockBuilder();
  b.add(1.1, 0.5, 1.1, 0, -0.36, 0, { bevel: 0.04, seg: 0.4, tint: [0.92, 0.93, 0.88] });
  b.add(0.98, 0.9, 0.98, 0, 0.12, 0, { bevel: 0.03, seg: 0.33 });
  quoins(b, 0.98, 0, 0, 0.16, 0.92, 4);
  crown(b, 0.98, 0, 0, 0.98, { corbels: 4 });
  return b.build();
}

// Cornerstones: pale blocks that wrap each corner, long side alternating.
export function quoins(b, size, x, z, y0, y1, n, corners = [0, 1, 2, 3]) {
  const h = (y1 - y0) / n;
  const e = size / 2 + 0.012;
  for (const k of corners) {
    const sx = k & 1 ? 1 : -1;
    const sz = k & 2 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const long = i % 2 === 0;
      const w = long ? 0.2 : 0.11;
      const d = long ? 0.11 : 0.2;
      b.add(w, h * 0.92, d, x + sx * (e - w / 2), y0 + h * i, z + sz * (e - d / 2), { bevel: 0.012, tint: PALE, occlude: false });
    }
  }
}

// A flared tower top: corbels carry an overhanging parapet with merlons.
export function crown(b, size, x, z, y, { corbels = 3, flare = 0.07, merlon = 0.19, rise = 0.2 } = {}) {
  const out = size + flare * 2;
  const step = size / corbels;
  for (let k = 0; k < corbels; k++) {
    const t = -size / 2 + step * (k + 0.5);
    for (const s of [-1, 1]) {
      b.add(0.075, 0.12, flare + 0.02, x + t, y - 0.1, z + s * (size / 2 + flare / 2 - 0.01), { bevel: 0, under: true });
      b.add(flare + 0.02, 0.12, 0.075, x + s * (size / 2 + flare / 2 - 0.01), y - 0.1, z + t, { bevel: 0, under: true });
    }
  }
  b.add(out, 0.09, out, x, y, z, { bevel: 0.018, seg: 0.25, under: true, tint: PALE, top: PATH });
  const e = out / 2 - 0.055;
  for (const s of [-1, 1]) {
    b.add(out, 0.09, 0.11, x, y + 0.08, z + s * e, { bevel: 0.012 });
    b.add(0.11, 0.09, out - 0.2, x + s * e, y + 0.08, z, { bevel: 0.012 });
  }
  // Merlons at the corners and evenly between them.
  const between = Math.max(1, Math.round(out / 0.36) - 1);
  for (let i = 0; i <= between + 1; i++) {
    const t = -out / 2 + merlon / 2 + ((out - merlon) * i) / (between + 1);
    for (const s of [-1, 1]) {
      b.add(merlon, rise, 0.12, x + t, y + 0.15, z + s * e, { bevel: 0.018, tint: PALE });
      if (i > 0 && i <= between) b.add(0.12, rise, merlon, x + s * e, y + 0.15, z + t, { bevel: 0.018, tint: PALE });
    }
  }
}
