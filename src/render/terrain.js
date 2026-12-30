import * as THREE from 'three';
import { T } from '../grid.js';
import { makeNoise2D, fbm } from '../noise.js';
import { makeRng } from '../rng.js';
import { textureSet } from './materials.js';
import { quality } from './quality.js';
import { ringGrid } from './ringgrid.js';
import { WEAR_PAD, eraGround, macroTexture, paintWear } from './ground.js';

// The ground is one continuous height field: flat buildable land, sloping
// beaches, rocky outcrops and a seabed that deepens away from shore. Past the
// play area the coast carries on along both sides, the land rises through
// wooded hills into ridges and cliffs, and the seabed keeps deepening, so the
// board sits in a valley that opens onto the sea. An island has only sea.

export const WATER_Y = -0.3;
export const MARGIN = 26;
const RES = 3; // grid lines per tile on and around the board
const PAD = 6; // tiles past the board that keep the fine grid

// Hills start this many tiles outside the play area.
const HILL_START = 3;

// Height of the field at tile-space point (x, z), where tile (i, j) spans
// [i, i + 1] x [j, j + 1]. Pure so it can be tested and used by game views.
export function makeHeightField(map, w, h, seed = 1) {
  const noise = makeNoise2D(makeRng(seed ^ 0x51ed));
  const hillNoise = makeNoise2D(makeRng(seed ^ 0x2b7d));

  // Where the sea meets the land in the first and last columns; the coast
  // carries on from there past each side, wandering further the further out.
  const edgeCoast = (col) => {
    let y = 0;
    while (y < h && map.terrain[y * w + col] === T.WATER) y++;
    return y;
  };
  const leftCoast = edgeCoast(0);
  const rightCoast = edgeCoast(w - 1);
  // Round an island there is only open sea.
  const coastAt = (x) => {
    if (map.island) return Infinity;
    const out = x < 0 ? -x : x - (w - 1);
    const base = x < 0 ? leftCoast : rightCoast;
    const k = Math.min(1, out / 30);
    return base + fbm(hillNoise, x * 0.035, 3.7, 3) * 16 * k * k;
  };

  const terrainAt = (x, y) => {
    if (x >= 0 && x < w) {
      const cy = Math.min(h - 1, Math.max(0, y));
      return map.terrain[cy * w + x];
    }
    const c = coastAt(x);
    if (y < c) return T.WATER;
    return y < c + 1 ? T.SAND : T.LAND;
  };

  // Distance from each water tile to the nearest dry tile, for seabed depth.
  // Computed over the padded grid so the margin works too.
  const pw = w + MARGIN * 2;
  const ph = h + MARGIN * 2;
  const dist = new Float32Array(pw * ph).fill(1e9);
  const queue = [];
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      if (terrainAt(x - MARGIN, y - MARGIN) !== T.WATER) {
        dist[y * pw + x] = 0;
        queue.push(y * pw + x);
      }
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    const x = i % pw;
    const y = (i - x) / pw;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= pw || ny >= ph) continue;
      const j = ny * pw + nx;
      if (dist[j] > dist[i] + 1) {
        dist[j] = dist[i] + 1;
        queue.push(j);
      }
    }
  }
  // Beyond the padded grid, distance to shore is measured straight up the
  // coast line (or to the board's sea edge), which is plenty for open sea.
  const seaDist = (tx, ty) => {
    const px = tx + MARGIN;
    const py = ty + MARGIN;
    if (px >= 0 && py >= 0 && px < pw && py < ph) return dist[py * pw + px];
    if (tx >= 0 && tx < w) return Math.max(0, -ty) + 8;
    return Math.max(1, coastAt(tx) - ty);
  };

  // Extra height for land outside the play area: rolling wooded hills close
  // in, rising gently into ridges, with mountains only past where the camera
  // can go so they never block the view of the board.
  const lift = (x, z) => {
    const ex = Math.max(0, -x, x - w);
    const ez = Math.max(0, z - h);
    const e = Math.hypot(ex, ez) - HILL_START;
    if (e <= 0) return 0;
    const roll = smooth(0, 12, e) * (1.1 + fbm(hillNoise, x * 0.07, z * 0.07, 3) * 1.3);
    const ridge = 1 - Math.abs(fbm(hillNoise, x * 0.022 + 11, z * 0.022 - 5, 4));
    const rise = smooth(6, 30, e) * Math.min(e, 110) * 0.28 * (0.35 + ridge * 0.85);
    const mount = smooth(55, 130, e) * (8 + ridge * ridge * 38);
    return roll + rise + mount + fbm(noise, x * 0.05, z * 0.05, 3) * smooth(20, 60, e) * 3;
  };

  const target = (tx, ty) => {
    const t = terrainAt(tx, ty);
    if (t === T.LAND) return 0;
    if (t === T.ROCK) return 0.08;
    if (t === T.SAND) return -0.14;
    const d = seaDist(tx, ty);
    return -0.5 - Math.min(d - 1, 7) * 0.16;
  };

  const R = 1.7;
  // Returns { height, wGrass, wSand, wRock, wSea } at (x, z).
  const sample = (x, z, out = {}) => {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    let sum = 0;
    let wsum = 0;
    let land = 0;
    let sandW = 0;
    let rock = 0;
    let sea = 0;
    for (let ty = iz - 2; ty <= iz + 2; ty++) {
      for (let tx = ix - 2; tx <= ix + 2; tx++) {
        const dx = tx + 0.5 - x;
        const dz = ty + 0.5 - z;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d >= R) continue;
        const k = (1 - d / R) ** 2;
        sum += target(tx, ty) * k;
        wsum += k;
        const t = terrainAt(tx, ty);
        if (t === T.LAND) land += k;
        else if (t === T.SAND) sandW += k;
        else if (t === T.ROCK) rock += k;
        else sea += k;
      }
    }
    let hgt = sum / wsum;
    const n1 = fbm(noise, x * 0.18, z * 0.18, 3);
    const n2 = noise(x * 1.3 + 40, z * 1.3 + 40);
    const l = land / wsum;
    const k = rock / wsum;
    const wet = sea / wsum;
    // Keep buildable land close to flat so walls and keeps sit well. Every
    // term fades with its weight, so no tile edge shows in the ground.
    hgt += (Math.max(hgt, -0.05) - hgt) * smooth(0.3, 0.55, l);
    hgt += n1 * (0.025 + wet * 0.1) + n2 * wet * 0.05;
    hgt += smooth(0.2, 0.7, k) * (0.06 + Math.abs(n2) * 0.16);
    // Hills and cliffs beyond the board, only where the ground is dry, so
    // the coast drops steeply into the sea.
    const dry = (land + sandW * 0.3 + rock) / wsum;
    const up = dry > 0 ? lift(x, z) * smooth(0.25, 0.75, dry) : 0;
    hgt += up;
    out.lift = up;
    out.height = hgt;
    out.wGrass = land / wsum;
    out.wSand = sandW / wsum;
    out.wRock = rock / wsum;
    out.wSea = sea / wsum;
    out.noise = n1;
    return out;
  };

  return { sample, heightAt: (x, z) => sample(x, z).height, terrainAt, lift };
}

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const TERRAIN_VERT_PARS = /* glsl */ `
attribute vec4 splat;
varying vec4 vSplat;
varying vec3 vWorldP;
`;
const TERRAIN_VERT = /* glsl */ `
vSplat = splat;
vWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;

const TERRAIN_FRAG_PARS = /* glsl */ `
varying vec4 vSplat;
varying vec3 vWorldP;
uniform sampler2D tGrass;
uniform sampler2D tSand;
uniform sampler2D tRock;
uniform sampler2D tCliff;
uniform sampler2D tDirt;
uniform sampler2D tMud;
uniform sampler2D nGrass;
uniform sampler2D nSand;
uniform sampler2D tTiles;
uniform sampler2D tMacro;
uniform sampler2D tWear;
uniform vec2 eraMud; // mud spread, grass dullness
uniform vec2 gridSize;
uniform float wearPad; // tiles the wear map reaches past the board
uniform vec3 claimColor;
uniform vec4 claimSweep; // center x, z, radius lit so far, glow of its rim
uniform float waterY;
uniform float gridAlpha;
vec4 tw;
vec4 wear;
float strata;
float tide(vec2 t) {
  vec2 on = step(vec2(0.0), t) * step(t, gridSize - 1.0);
  return mix(1.0, texture2D(tTiles, (t + 0.5) / gridSize).a, on.x * on.y);
}
float tiles(vec2 t) {
  return texture2D(tTiles, (t + 0.5) / gridSize).r;
}
`;

const TERRAIN_ALBEDO = /* glsl */ `
vec2 wuv = vWorldP.xz;
// Two reads of a broad noise, turned against each other so no repeat shows.
vec3 mA = texture2D(tMacro, wuv * 0.019).rgb;
vec3 mB = texture2D(tMacro, mat2(0.8, -0.6, 0.6, 0.8) * wuv * 0.057 + 0.37).rgb;
vec3 cGrass = texture2D(tGrass, wuv * 0.33).rgb;
cGrass = mix(cGrass, texture2D(tGrass, mat2(0.6, 0.8, -0.8, 0.6) * wuv * 0.117 + 0.3).rgb, 0.45);
float lum = dot(cGrass, vec3(0.3, 0.6, 0.1));
// Lush, dry and mossy patches.
float dry = smoothstep(0.5, 0.95, mA.r * 0.6 + mB.g * 0.5);
float moss = smoothstep(0.5, 0.9, mB.b * 0.65 + mA.g * 0.4);
cGrass *= mix(0.82, 1.14, mA.b * 0.5 + mB.r * 0.5);
cGrass = mix(cGrass, lum * vec3(1.36, 1.18, 0.42), dry * 0.45);
cGrass = mix(cGrass, lum * vec3(0.55, 1.02, 0.3), moss * 0.6);
cGrass = mix(cGrass, lum * vec3(1.12, 1.04, 0.66), eraMud.y);
vec3 cSand = texture2D(tSand, wuv * 0.28).rgb * mix(0.9, 1.08, mB.r);
// Rock is read from the side on cliffs, where a view from above would smear.
vec3 rN = abs(normalize(vWorldNormalT));
vec3 cRock = texture2D(tRock, wuv * 0.4).rgb;
float cliff = 1.0 - smoothstep(0.6, 0.85, rN.y);
if (cliff > 0.01) {
  vec2 side = rN.x > rN.z ? vWorldP.zy : vWorldP.xy;
  // The ledges melt into plain rock with distance, or they'd shimmer in lines.
  float far = smoothstep(30.0, 90.0, length(vViewPosition));
  vec2 cuv = side * vec2(0.22, 0.26);
  cRock = mix(cRock, mix(texture2D(tCliff, cuv).rgb, texture2D(tCliff, cuv * 0.23, 3.0).rgb, far), cliff);
  strata = sin(vWorldP.y * 2.6 + mB.r * 5.0 + mA.g * 6.0) * 0.5 + 0.5;
  // From far off the layers would run together into stripes.
  float layered = cliff * (1.0 - 0.85 * smoothstep(30.0, 70.0, length(vViewPosition)));
  cRock *= mix(1.0, mix(0.84, 1.1, smoothstep(0.25, 0.7, strata)), layered);
}
vec3 cDirt = texture2D(tDirt, wuv * 0.35).rgb;
// Worn paths, trampled ground and craters, painted a little past the board.
vec2 wearUv = (wuv + wearPad) / (gridSize + 2.0 * wearPad);
float onWear = step(0.0, wearUv.x) * step(0.0, wearUv.y) * step(wearUv.x, 1.0) * step(wearUv.y, 1.0);
wear = mix(vec4(0.0, 0.0, 0.5, 0.5), texture2D(tWear, wearUv), onWear);
tw = clamp(vSplat, 0.0, 1.0) + vec4(1e-3, 0.0, 0.0, 0.0);
// Sharpen the blend using texture detail so transitions look natural.
float hn = texture2D(tDirt, wuv * 0.13).r;
float bare = max(wear.r, smoothstep(1.0 - eraMud.x * 0.9, 1.25 - eraMud.x * 0.7, mA.g * 0.55 + mB.g * 0.65));
bare = smoothstep(0.3, 0.7, bare + (hn - 0.5) * 0.7) * min(1.0, bare * 3.0);
tw.w = max(tw.w, tw.x * bare);
tw.x *= 1.0 - bare;
tw.x *= 0.6 + hn;
tw.y *= 1.4 - hn;
tw.z = clamp(tw.z * 1.6, 0.0, 1.0);
// Beach grass creeps onto the sand in tongues instead of a straight edge.
float creep = smoothstep(0.3, 0.7, tw.x / max(1e-3, tw.x + tw.y) + (mB.b - 0.5) * 0.7 + (hn - 0.5) * 0.4);
float gs = tw.x + tw.y;
tw.x = gs * creep;
tw.y = gs * (1.0 - creep);
tw = max(tw, 0.0);
tw /= max(1e-3, tw.x + tw.y + tw.z + tw.w);
vec3 cMud = texture2D(tMud, wuv * 0.4).rgb;
cDirt = mix(cDirt * vec3(1.18, 1.14, 1.05), mix(cMud, vec3(dot(cMud, vec3(0.3, 0.6, 0.1))), 0.55) * 1.8, eraMud.x * 0.8);
cDirt = mix(cDirt, cMud, wear.g);
// Thrown-up earth rims each crater.
cDirt *= 1.0 + 0.45 * smoothstep(0.02, 0.25, wear.g) * (1.0 - smoothstep(0.25, 0.7, wear.g));
vec3 ground = cGrass * tw.x + cSand * tw.y + cRock * tw.z + cDirt * tw.w;
// Wet sand at and below the waterline, its edge ragged like the last wave's.
float wet = 1.0 - smoothstep(waterY + 0.01, waterY + 0.075, vWorldP.y + (mB.g - 0.5) * 0.06);
ground *= mix(vec3(1.0), vec3(0.56, 0.54, 0.52), wet * (tw.y + tw.w));
// Deeper seabed fades toward blue-green.
float deep = smoothstep(waterY - 0.1, waterY - 1.2, vWorldP.y);
ground = mix(ground, ground * vec3(0.45, 0.62, 0.62), deep);

// Claimed land tint, a bright border where the claim ends, and a faint grid
// on buildable land, all from the per-tile data texture.
vec2 tp = vWorldP.xz;
vec2 ti = floor(tp);
vec2 tf = tp - ti;
float inside = step(0.0, ti.x) * step(0.0, ti.y) * step(ti.x, gridSize.x - 1.0) * step(ti.y, gridSize.y - 1.0);
vec4 tile = texture2D(tTiles, (ti + 0.5) / gridSize) * inside;
float claimed = step(0.5, tile.r);
float sweepAt = distance(tp, claimSweep.xy) - claimSweep.z;
float sweepOn = 1.0 - smoothstep(-0.6, 0.0, sweepAt);
float buildable = step(0.5, tile.g);
float edge = 0.0;
if (claimed > 0.5) {
  float l = 1.0 - step(0.5, tiles(ti + vec2(-1.0, 0.0)));
  float r = 1.0 - step(0.5, tiles(ti + vec2(1.0, 0.0)));
  float d = 1.0 - step(0.5, tiles(ti + vec2(0.0, -1.0)));
  float u = 1.0 - step(0.5, tiles(ti + vec2(0.0, 1.0)));
  float e = min(min(mix(1.0, tf.x, l), mix(1.0, 1.0 - tf.x, r)), min(mix(1.0, tf.y, d), mix(1.0, 1.0 - tf.y, u)));
  edge = 1.0 - smoothstep(0.04, 0.12, e);
}
ground = mix(ground, ground * vec3(0.5, 0.72, 1.7), claimed * 0.85 * sweepOn);
ground = mix(ground, claimColor * 1.3 + 0.1, edge * 0.75 * sweepOn);
ground += vec3(0.06, 0.16, 0.5) * claimed * claimSweep.w * smoothstep(-1.6, -0.1, sweepAt) * sweepOn;
// Ground the sea is about to take: damp, ruled with slanting lines, with a pale
// tide mark along the edge that will be left.
if (tile.a > 0.5) {
  float stripe = smoothstep(0.32, 0.4, abs(fract((tp.x + tp.y) * 0.5) - 0.5));
  float te = min(min(mix(1.0, tf.x, step(tide(ti + vec2(-1.0, 0.0)), 0.5)), mix(1.0, 1.0 - tf.x, step(tide(ti + vec2(1.0, 0.0)), 0.5))),
                 min(mix(1.0, tf.y, step(tide(ti + vec2(0.0, -1.0)), 0.5)), mix(1.0, 1.0 - tf.y, step(tide(ti + vec2(0.0, 1.0)), 0.5))));
  ground = mix(ground, ground * vec3(0.55, 0.8, 0.95), 0.6);
  ground = mix(ground, vec3(0.2, 0.42, 0.5), stripe * 0.3);
  ground = mix(ground, vec3(0.62, 0.86, 0.9), 0.85 * (1.0 - smoothstep(0.08, 0.2, te)));
}
vec2 gd = min(tf, 1.0 - tf);
vec2 fw = fwidth(tp) * 1.2;
float gl = 1.0 - min(smoothstep(0.0, fw.x + 0.01, gd.x), smoothstep(0.0, fw.y + 0.01, gd.y));
ground *= 1.0 - gl * buildable * gridAlpha;
diffuseColor.rgb *= max(ground, 0.0);
`;

const TERRAIN_NORMAL = /* glsl */ `
{
  vec3 nG = texture2D(nGrass, wuv * 0.33).xyz * 2.0 - 1.0;
  vec3 nS = texture2D(nSand, wuv * 0.28).xyz * 2.0 - 1.0;
  vec3 tn = normalize(mix(nG, nS, tw.y + tw.w * 0.5));
  tn.xy *= mix(0.3, 0.45, tw.y + tw.w);
  tn.xy += (wear.ba * 2.0 - 1.0) * 0.9;
  vec3 N = normalize(vWorldNormalT);
  // Top-down projection: texture x -> world x, texture y -> world z.
  vec3 wn = normalize(vec3(tn.x + N.x, abs(tn.z) * N.y, tn.y + N.z));
  normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
}
`;

// Lifts a flat grid onto the height field and paints its texture weights:
// grass, sand, rock (outcrops, plus steep hillsides and cliffs) and dirt.
function shapeGround(geo, field, sink = 0) {
  const pos = geo.attributes.position;
  const splat = new Float32Array(pos.count * 4);
  const lifted = new Float32Array(pos.count);
  const s = {};
  for (let i = 0; i < pos.count; i++) {
    field.sample(pos.getX(i), pos.getZ(i), s);
    pos.setY(i, s.height - sink);
    lifted[i] = s.lift;
    splat[i * 4] = s.wGrass;
    splat[i * 4 + 1] = s.wSand + s.wSea;
    splat[i * 4 + 2] = s.wRock;
    splat[i * 4 + 3] = s.wRock * 0.6 + s.wSea * 0.3;
  }
  geo.computeVertexNormals();
  // Steep ground outside the board turns to bare rock, and high ground to
  // scree, so hills read as cliffs and ridges rather than green walls.
  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    if (lifted[i] <= 0) continue;
    const steep = smooth(0.82, 0.55, nrm.getY(i));
    const high = smooth(10, 24, lifted[i]);
    const r = Math.max(steep, high * 0.8);
    splat[i * 4] *= 1 - r;
    splat[i * 4 + 2] = Math.max(splat[i * 4 + 2], r);
    splat[i * 4 + 3] += r * 0.25;
  }
  geo.setAttribute('splat', new THREE.BufferAttribute(splat, 4));
}

// Grid lines along one axis for a board `n` tiles long, and the inverse: the
// fractional line index at a coordinate.
export function gridLines(n) {
  const out = [];
  for (let c = -MARGIN; c < -PAD; c++) out.push(c);
  for (let i = 0; i < (n + PAD * 2) * RES; i++) out.push(-PAD + i / RES);
  for (let c = n + PAD; c <= n + MARGIN; c++) out.push(c);
  return out;
}

export function lineIndex(c, n) {
  const a = MARGIN - PAD;
  if (c < -PAD) return Math.max(0, c + MARGIN);
  if (c < n + PAD) return a + (c + PAD) * RES;
  return Math.min(a + (n + PAD * 2) * RES + a, a + (n + PAD * 2) * RES + c - n - PAD);
}

// Builds the ground mesh and the per-tile data texture for a game.
export function buildTerrain(game, field, stage = 1) {
  const { w, h } = game;
  const W = w + MARGIN * 2;
  const H = h + MARGIN * 2;
  // Fine where the camera gets close, one quad per tile further out.
  const gx = gridLines(w);
  const gz = gridLines(h);
  const cols = gx.length;
  const geo = new THREE.PlaneGeometry(1, 1, cols - 1, gz.length - 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, gx[i % cols], 0, gz[Math.floor(i / cols)]);
  shapeGround(geo, field);

  const tileData = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) tileData[i * 4 + 1] = game.map.terrain[i] === T.LAND ? 255 : 0;
  const tTiles = new THREE.DataTexture(tileData, w, h, THREE.RGBAFormat);
  tTiles.magFilter = tTiles.minFilter = THREE.NearestFilter;
  tTiles.needsUpdate = true;

  const grass = textureSet('grass', 1, 'grass');
  const sand = textureSet('sand', 1, 'beach-sand');
  const rock = textureSet('roughStone', 1, 'boulder-rock');
  const dirt = textureSet('dirt', 1, 'dirt-path');
  const cliff = textureSet('roughStone', 2, 'cliff-rock');
  const mudTex = textureSet('dirt', 2, 'churned-mud');
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  const wear = paintWear(game, stage, game.map.seed ?? 1);
  const { mud, dull } = eraGround(stage);
  const uniforms = {
    tMacro: { value: macroTexture() },
    tWear: { value: wear.tex },
    wearPad: { value: WEAR_PAD },
    eraMud: { value: new THREE.Vector2(mud, dull) },
    tGrass: grass.map,
    tSand: sand.map,
    tRock: rock.map,
    tCliff: cliff.map,
    tDirt: dirt.map,
    tMud: mudTex.map,
    nGrass: grass.normalMap,
    nSand: sand.normalMap,
    tTiles: { value: tTiles },
    gridSize: { value: new THREE.Vector2(w, h) },
    claimColor: { value: new THREE.Color(0x3d6fe0) },
    claimSweep: { value: new THREE.Vector4(0, 0, 1e4, 0) },
    waterY: { value: WATER_Y },
    gridAlpha: { value: 0.16 },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + TERRAIN_VERT_PARS + 'varying vec3 vWorldNormalT;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + TERRAIN_VERT + 'vWorldNormalT = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + TERRAIN_FRAG_PARS + 'varying vec3 vWorldNormalT;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + TERRAIN_ALBEDO)
      .replace('#include <normal_fragment_maps>', TERRAIN_NORMAL)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.95, 0.38, wet * (tw.y + tw.w));');
  };
  mat.customProgramCacheKey = () => 'terrain';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;

  // The land and seabed beyond, out to the horizon: one coarse ring that
  // tucks a little under the detailed ground and is pushed behind it in
  // depth where the two overlap. It casts no shadows.
  const hz = quality().horizon;
  const OVERLAP = 2;
  const farGeo = ringGrid(
    { x0: -MARGIN + OVERLAP, z0: -MARGIN + OVERLAP, x1: w + MARGIN - OVERLAP, z1: h + MARGIN - OVERLAP },
    { step: hz.step, growth: hz.growth, far: hz.far + OVERLAP, firstStep: hz.step },
  );
  shapeGround(farGeo, field, 0.06);
  const farMat = mat.clone();
  farMat.onBeforeCompile = mat.onBeforeCompile;
  farMat.customProgramCacheKey = mat.customProgramCacheKey;
  farMat.polygonOffset = true;
  farMat.polygonOffsetFactor = 2;
  farMat.polygonOffsetUnits = 4;
  const farMesh = new THREE.Mesh(farGeo, farMat);
  farMesh.receiveShadow = true;
  farMesh.frustumCulled = false;

  // Fast bilinear lookup on the mesh vertices, for effects and placement.
  const hv = new Float32Array(pos.count);
  const readHeights = () => {
    for (let i = 0; i < pos.count; i++) hv[i] = pos.getY(i);
  };
  readHeights();
  const heightAt = (x, z) => {
    const u = Math.min(cols - 1.001, lineIndex(x, w));
    const v = Math.min(gz.length - 1.001, lineIndex(z, h));
    const ix = Math.floor(u);
    const iz = Math.floor(v);
    const fx = u - ix;
    const fz = v - iz;
    const a = hv[iz * cols + ix];
    const b = hv[iz * cols + ix + 1];
    const c = hv[(iz + 1) * cols + ix];
    const d = hv[(iz + 1) * cols + ix + 1];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  };

  // Depth below the waterline, for the water shader (foam, color, opacity).
  const DR = 4;
  const DW = W * DR;
  const DH = H * DR;
  const depth = new Uint8Array(DW * DH * 4);
  const paintDepth = () => {
    for (let y = 0; y < DH; y++) {
      for (let x = 0; x < DW; x++) {
        const wx = -MARGIN + (x + 0.5) / DR;
        const wz = -MARGIN + (y + 0.5) / DR;
        const d = WATER_Y - heightAt(wx, wz);
        const i = (y * DW + x) * 4;
        depth[i] = Math.round(Math.min(1, Math.max(0, (d + 0.5) / 2.5)) * 255);
        depth[i + 3] = 255;
      }
    }
  };
  paintDepth();
  const depthTex = new THREE.DataTexture(depth, DW, DH, THREE.RGBAFormat);
  depthTex.magFilter = depthTex.minFilter = THREE.LinearFilter;
  depthTex.needsUpdate = true;

  return {
    mesh,
    farMesh,
    heightAt,
    tileData,
    tTiles,
    uniforms,
    wear,
    depthTex,
    bounds: { x0: -MARGIN, z0: -MARGIN, W, H },
    // For the film of the sea taking the land: returns a function that puts
    // the ground anywhere between how it lay in `before`, another height field
    // (k = 0), and how it lies now (k = 1).
    morphFrom(before) {
      const parts = [[geo, 0], [farGeo, 0.06]].map(([g, sink]) => {
        const old = g.clone();
        shapeGround(old, before, sink);
        const pair = (name) => ({ live: g.attributes[name], a: old.attributes[name].array, b: g.attributes[name].array.slice() });
        return ['position', 'normal', 'splat'].map(pair);
      });
      return (k) => {
        for (const { live, a, b } of parts.flat()) {
          const out = live.array;
          for (let i = 0; i < out.length; i++) out[i] = k >= 1 ? b[i] : a[i] + (b[i] - a[i]) * k;
          live.needsUpdate = true;
        }
        readHeights();
        paintDepth();
        depthTex.needsUpdate = true;
      };
    },
    // Marks the ground the sea takes next (0 or 1 a tile); null for none.
    setTide(tide) {
      for (let i = 0; i < w * h; i++) tileData[i * 4 + 3] = tide?.[i] ? 255 : 0;
      tTiles.needsUpdate = true;
    },
    dispose() {
      for (const t of [tTiles, depthTex, wear.tex]) t.dispose();
      for (const g of [geo, farGeo]) g.dispose();
      for (const m of [mat, farMat]) m.dispose();
    },
    setClaimed(claimed) {
      for (let i = 0; i < w * h; i++) tileData[i * 4] = claimed[i] ? 255 : 0;
      tTiles.needsUpdate = true;
    },
    // Marks tiles something stands on, so ground cover there tucks away.
    setBuilt(structures) {
      for (let i = 0; i < w * h; i++) tileData[i * 4 + 2] = structures[i] ? 255 : 0;
      tTiles.needsUpdate = true;
    },
  };
}

export { quality };
