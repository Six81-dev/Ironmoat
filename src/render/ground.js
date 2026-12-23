import * as THREE from 'three';
import { T } from '../grid.js';
import { makeNoise2D, fbm } from '../noise.js';
import { makeRng } from '../rng.js';
import { makeFbm } from './texgen.js';

// What time and people do to the ground, painted into textures the terrain
// shader reads: worn paths between keeps, shell craters in the later eras,
// and a broad noise that breaks the grass into lush, dry and mossy patches.

export const WEAR_RES = 6; // texels per tile
// Tiles painted past each side of the board, so a crater or path near the edge
// runs out in full instead of being cut off there.
export const WEAR_PAD = 4;

// Per era: how far the grass gives way to mud, how dull it turns, and the
// number and size of craters.
const ERA_GROUND = [
  { mud: 0.0, dull: 0.0, craters: 0, size: 0 },
  { mud: 0.08, dull: 0.05, craters: 0, size: 0 },
  { mud: 0.2, dull: 0.15, craters: 7, size: 0.5 },
  { mud: 0.32, dull: 0.25, craters: 12, size: 0.75 },
  { mud: 0.55, dull: 0.45, craters: 20, size: 0.9 },
  { mud: 0.4, dull: 0.35, craters: 15, size: 0.95 },
];

export function eraGround(stage) {
  return ERA_GROUND[Math.min(Math.max(stage, 1), ERA_GROUND.length) - 1];
}

// Center lines of the worn paths: one joining each keep's gate to the nearest
// keep already on the network.
export function keepPaths(keeps) {
  const gates = keeps.map((k) => [k.x + 1, k.y + 2.3]);
  const joined = gates.slice(0, 1);
  const rest = gates.slice(1);
  const paths = [];
  while (rest.length) {
    let best = null;
    rest.forEach((r, i) => joined.forEach((j) => {
      const d = Math.hypot(r[0] - j[0], r[1] - j[1]);
      if (!best || d < best.d) best = { d, i, j };
    }));
    const [r] = rest.splice(best.i, 1);
    paths.push([best.j, r]);
    joined.push(r);
  }
  return paths;
}

export function craterSpots(map, keeps, stage, seed) {
  const { craters, size } = eraGround(stage);
  const rng = makeRng(seed ^ 0xc4a7);
  const out = [];
  for (let tries = 0; out.length < craters && tries < craters * 30; tries++) {
    const x = rng.next() * map.w;
    const z = rng.next() * map.h;
    const r = size * (0.45 + rng.next() * 0.55);
    if (map.terrain[Math.floor(z) * map.w + Math.floor(x)] !== T.LAND) continue;
    if (keeps.some((k) => Math.max(Math.abs(k.x + 1 - x), Math.abs(k.y + 1 - z)) < 1.4 + r)) continue;
    if (out.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + r)) continue;
    out.push({ x, z, r });
  }
  return out;
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function segDist(px, pz, [ax, az], [bx, bz]) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

// Paints the wear map: R = worn to dirt, G = churned dark earth, BA = surface
// slope, so ruts and crater rims catch the light without extra geometry.
// `at(x, z)` reads the wear back for placing grass and flowers.
export function paintWear(game, stage, seed) {
  const { w, h } = game;
  const W = (w + WEAR_PAD * 2) * WEAR_RES;
  const H = (h + WEAR_PAD * 2) * WEAR_RES;
  const noise = makeNoise2D(makeRng(seed ^ 0x77e1));
  const paths = keepPaths(game.keeps);
  const craters = craterSpots(game.map, game.keeps, stage, seed);
  const wear = new Float32Array(W * H);
  const churn = new Float32Array(W * H);
  const relief = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = (i + 0.5) / WEAR_RES - WEAR_PAD;
      const z = (j + 0.5) / WEAR_RES - WEAR_PAD;
      // Bend the straight lines so paths wander.
      const px = x + fbm(noise, x * 0.22, z * 0.22, 2) * 1.6;
      const pz = z + fbm(noise, x * 0.22 + 31, z * 0.22 + 7, 2) * 1.6;
      const rough = noise(x * 2.1, z * 2.1) * 0.12 + noise(x * 5, z * 5) * 0.06;
      let a = 0;
      for (const [p, q] of paths) a = Math.max(a, 1 - smooth(0.1, 0.62, segDist(px, pz, p, q) + rough));
      a *= 0.8;
      for (const k of game.keeps) {
        // Trodden ground around the keep, most of all at the gate.
        const d = Math.hypot(Math.max(0, Math.abs(x - k.x - 1) - 1), Math.max(0, Math.abs(z - k.y - 1) - 1));
        a = Math.max(a, (1 - smooth(0.1, 0.85, d + rough * 2)) * 0.9);
        a = Math.max(a, 1 - smooth(0.3, 1.1, Math.hypot(x - k.x - 1, z - k.y - 2.4) + rough * 2));
      }
      let c = 0;
      let y = -a * 0.05 + noise(x * 4, z * 4) * 0.012 * a;
      for (const cr of craters) {
        const d = (Math.hypot(x - cr.x, z - cr.z) + rough * 0.7 * cr.r) / cr.r;
        if (d > 1.7) continue;
        c = Math.max(c, 1 - smooth(0.45, 1.0, d));
        a = Math.max(a, 1 - smooth(0.9, 1.6, d + rough));
        y += (d < 1 ? d * d - 0.75 : 0.25 * (1 - smooth(1, 1.6, d))) * 0.34 * cr.r;
      }
      wear[j * W + i] = a;
      churn[j * W + i] = c;
      relief[j * W + i] = y;
    }
  }
  const data = new Uint8Array(W * H * 4);
  const rel = (i, j) => relief[Math.min(H - 1, Math.max(0, j)) * W + Math.min(W - 1, Math.max(0, i))];
  const enc = (v) => Math.round((Math.min(1, Math.max(-1, v)) * 0.5 + 0.5) * 255);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      data[k * 4] = Math.round(wear[k] * 255);
      data[k * 4 + 1] = Math.round(churn[k] * 255);
      data[k * 4 + 2] = enc(((rel(i - 1, j) - rel(i + 1, j)) * WEAR_RES) / 2);
      data[k * 4 + 3] = enc(((rel(i, j - 1) - rel(i, j + 1)) * WEAR_RES) / 2);
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return {
    tex,
    craters,
    at(x, z) {
      const i = Math.floor((x + WEAR_PAD) * WEAR_RES);
      const j = Math.floor((z + WEAR_PAD) * WEAR_RES);
      return i < 0 || j < 0 || i >= W || j >= H ? 0 : wear[j * W + i];
    },
  };
}

// A tiling noise read at a scale of tens of tiles. R, G and B are unrelated.
let macro = null;
export function macroTexture() {
  if (macro) return macro;
  const n = 128;
  const f = [11, 23, 37].map((s) => makeFbm(s, 4, 4));
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      for (let c = 0; c < 3; c++) d[(y * n + x) * 4 + c] = Math.round(smooth(0.25, 0.75, f[c](x / n, y / n)) * 255);
      d[(y * n + x) * 4 + 3] = 255;
    }
  }
  macro = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  macro.wrapS = macro.wrapT = THREE.RepeatWrapping;
  macro.magFilter = THREE.LinearFilter;
  macro.minFilter = THREE.LinearMipmapLinearFilter;
  macro.generateMipmaps = true;
  macro.needsUpdate = true;
  return macro;
}
