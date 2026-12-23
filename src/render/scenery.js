import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from '../grid.js';
import { mat } from './models.js';
import { MARGIN, WATER_Y } from './terrain.js';

// Everything that grows or lies on the land: woods, bushes, rock outcrops,
// grass tufts, wildflowers and what the tide leaves on the beach. All of it is
// instanced, shaded by colors baked into the vertices, and seeded by position.

export function hash(i) {
  let x = (i * 374761393) ^ 0x5bd1e995;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

// One clock for everything that sways.
export const windTime = { value: 0 };

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Bends a material's instances in the wind, more the higher up the vertex. With
// `tiles`, instances also shrink away on tiles something is built on.
function swaying(material, amount, tiles = null) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey?.() ?? '';
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    shader.uniforms.windTime = windTime;
    shader.uniforms.windAmount = { value: amount };
    if (tiles) {
      shader.uniforms.tBuilt = { value: tiles.tex };
      shader.uniforms.builtSize = { value: new THREE.Vector2(tiles.w, tiles.h) };
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float windTime;\nuniform float windAmount;${tiles ? '\nuniform sampler2D tBuilt;\nuniform vec2 builtSize;' : ''}`)
      .replace('#include <project_vertex>', /* glsl */ `
#ifdef USE_INSTANCING
{
  vec2 root = instanceMatrix[3].xz;
  float ph = dot(root, vec2(0.55, 0.38));
  float gust = sin(windTime * 1.1 + ph) * 0.65 + sin(windTime * 2.7 + ph * 2.3) * 0.35;
  float up = max(transformed.y, 0.0);
  vec2 push = vec2(1.0, 0.45) * (0.35 + gust) * windAmount * up * up;
  // The push is in world directions; undo the instance's turn.
  vec2 ax = normalize(instanceMatrix[0].xz);
  transformed.xz += vec2(dot(push, ax), dot(push, vec2(-ax.y, ax.x)));
  ${tiles ? 'transformed *= 1.0 - step(0.5, texture2D(tBuilt, (floor(root) + 0.5) / builtSize).b);' : ''}
}
#endif
#include <project_vertex>`);
  };
  material.customProgramCacheKey = () => `${key}sway${tiles ? 'b' : ''}`;
  return material;
}

// ---- geometry ---------------------------------------------------------------

const tint = new THREE.Color();
function paint(geo, shade) {
  const p = geo.attributes.position;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    shade(p.getX(i), p.getY(i), p.getZ(i), i);
    c.set([tint.r, tint.g, tint.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}

// A crown made of several lumpy balls of leaves. Triangles buried inside a
// neighboring ball are dropped, and the shading runs from dark underneath to
// sunlit on top.
export function crownGeometry(balls, seed, detail = 1) {
  const pos = [];
  const nrm = [];
  const col = [];
  const top = Math.max(...balls.map((b) => b[1] + b[3]));
  const bottom = Math.min(...balls.map((b) => b[1] - b[3]));
  const v = new THREE.Vector3();
  balls.forEach(([bx, by, bz, r], bi) => {
    const geo = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv'));
    const p = geo.attributes.position;
    const pts = [];
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const k = r * (0.8 + hash(seed * 97 + bi * 131 + i) * 0.4);
      pts.push([bx + v.x * k, by + v.y * k * 0.88, bz + v.z * k, v.x, v.y, v.z]);
    }
    const ix = geo.index.array;
    for (let t = 0; t < ix.length; t += 3) {
      const tri = [pts[ix[t]], pts[ix[t + 1]], pts[ix[t + 2]]];
      const buried = balls.some(([ox, oy, oz, or], oi) => oi !== bi && tri.every((q) => Math.hypot(q[0] - ox, (q[1] - oy) / 0.88, q[2] - oz) < or * 0.84));
      if (buried) continue;
      for (const q of tri) {
        pos.push(q[0], q[1], q[2]);
        // Normals lean up and outward from the whole crown, for soft light.
        v.set(q[3] + q[0] * 0.8, q[4] + 0.25, q[5] + q[2] * 0.8).normalize();
        nrm.push(v.x, v.y, v.z);
        const s = 0.5 + smooth(bottom, top, q[1]) * 0.42 + q[4] * 0.16;
        col.push(s * (0.98 + q[4] * 0.06), s, s * 0.86);
      }
    }
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

// A pine: tiers of drooping boughs with ragged tips, light at the ends and
// dark near the trunk.
export function pineGeometry(seed, tiers = 5, sides = 9, slim = 1) {
  const pos = [];
  const col = [];
  const nrm = [];
  const H = 1.75;
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers;
    const y0 = 0.34 + f * (H - 0.5);
    const r = (0.56 - f * 0.42) * slim;
    const h = 0.5 - f * 0.12;
    const spin = hash(seed * 31 + t) * 6.28;
    const rim = [];
    for (let k = 0; k < sides * 2; k++) {
      const a = spin + (k / (sides * 2)) * Math.PI * 2;
      const tip = k % 2 === 0;
      const rr = r * (tip ? 0.92 + hash(seed * 17 + t * 41 + k) * 0.25 : 0.66);
      rim.push([Math.cos(a) * rr, y0 + (tip ? -0.07 : 0.05) * (1 - f * 0.4), Math.sin(a) * rr, tip]);
    }
    for (let k = 0; k < rim.length; k++) {
      const a = rim[k];
      const b = rim[(k + 1) % rim.length];
      for (const [x, y, z, s] of [[0, y0 + h, 0, 0.62 + f * 0.2], [b[0], b[1], b[2], b[3] ? 1.08 : 0.66], [a[0], a[1], a[2], a[3] ? 1.08 : 0.66]]) {
        pos.push(x, y, z);
        const l = Math.hypot(x, z) || 1;
        const n = new THREE.Vector3(x / l, 0.75, z / l).normalize();
        nrm.push(n.x, n.y, n.z);
        const g = s * (0.78 + f * 0.3);
        col.push(g * 0.95, g, g * 0.9);
      }
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

const CROWNS = {
  // Broad oak, tall elm, and a low bush: [x, y, z, radius] per ball.
  oak: [[0, 1.08, 0, 0.38], [0.36, 0.9, 0.14, 0.27], [-0.33, 0.95, 0.2, 0.26], [-0.1, 0.86, -0.36, 0.28], [0.16, 1.36, 0.1, 0.25], [-0.2, 1.3, -0.12, 0.24], [0.12, 0.84, 0.36, 0.22], [0.3, 1.12, -0.24, 0.23]],
  elm: [[0, 0.85, 0, 0.36], [0.14, 1.2, 0.08, 0.32], [-0.14, 1.12, -0.12, 0.3], [0.02, 1.52, 0, 0.23]],
  bush: [[0, 0.16, 0, 0.28], [0.24, 0.12, 0.1, 0.2], [-0.2, 0.12, -0.12, 0.21]],
};

function trunkGeometry() {
  const g = new THREE.CylinderGeometry(0.05, 0.1, 0.85, 6, 1, true).translate(0, 0.35, 0);
  return g;
}

const MOSS = new THREE.Color(0.36, 0.5, 0.14);

// Layered rock: a lump whose sides step in and out in beds, its flat tops
// gone to moss and its foot dark with damp.
export function outcropGeometry(seed) {
  const geo = new THREE.IcosahedronGeometry(0.5, 3);
  const p = geo.attributes.position;
  const lump = (x, y, z) =>
    Math.sin(x * 5.1 + seed * 2.1) * Math.cos(z * 4.7 - seed) * 0.13 + Math.sin(x * 9.7 + z * 8.3 + y * 4 + seed * 5) * 0.05;
  const BEDS = 4;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    let y = p.getY(i);
    let z = p.getZ(i);
    // Square the lump off a little, then cut it into beds.
    const m = Math.max(Math.abs(x), Math.abs(z)) || 1;
    const box = 1 + (Math.hypot(x, z) / m - 1) * 0.55;
    const k = box * (1 + lump(x, y, z));
    const b = (y + 0.5 + x * 0.12) * BEDS;
    const bed = Math.floor(b);
    const f = b - bed;
    const step = 1.08 - bed * 0.07 + (hash(seed * 7 + bed) - 0.5) * 0.3 - smooth(0.7, 1, f) * 0.1;
    x *= k * step;
    z *= k * step * 0.86;
    y = ((bed + smooth(0.3, 0.95, f)) / BEDS - 0.5 - x * 0.12) * 0.95;
    p.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  return paint(geo, (x, y, z, i) => {
    const up = n.getY(i);
    const s = 0.62 + smooth(-0.2, 0.4, y) * 0.32 + (hash(Math.floor((y + 0.5) * BEDS) + seed * 3) - 0.5) * 0.12;
    tint.setRGB(s * 1.02, s, s * 0.95);
    const moss = smooth(0.55, 0.85, up) * smooth(-0.15, 0.1, y) * (0.75 + 0.35 * Math.sin(x * 9 + z * 11 + seed));
    tint.lerp(MOSS, Math.min(1, Math.max(0, moss)) * 0.9);
  });
}

function tuftGeometry(blades) {
  const pos = [];
  const col = [];
  for (let k = 0; k < blades; k++) {
    const a = (k / blades) * 6.28 + hash(k + 3) * 0.8;
    const r = 0.02 + hash(k * 5 + 1) * 0.07;
    const h = 0.12 + hash(k * 9 + 2) * 0.12;
    const lean = 0.05 + hash(k * 13) * 0.07;
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const wx = -Math.sin(a) * 0.016;
    const wz = Math.cos(a) * 0.016;
    pos.push(bx - wx, -0.02, bz - wz, bx + wx, -0.02, bz + wz, bx + Math.cos(a) * lean, h, bz + Math.sin(a) * lean);
    col.push(0.62, 0.68, 0.55, 0.62, 0.68, 0.55, 1.2, 1.18, 0.95);
  }
  return upright(pos, col);
}

// A sprig of three or four blooms on thin stems, seen mostly from above.
function flowerGeometry() {
  const pos = [];
  const col = [];
  for (let k = 0; k < 4; k++) {
    const a = k * 1.7;
    const x = Math.cos(a) * 0.07 * (0.5 + k * 0.3);
    const z = Math.sin(a) * 0.07 * (0.5 + k * 0.3);
    const y = 0.1 + hash(k * 3 + 5) * 0.07;
    const s = 0.024 + hash(k + 8) * 0.012;
    const ring = [0, 1, 2, 3, 4].map((i) => [x + Math.cos(i * 1.257) * s, y, z + Math.sin(i * 1.257) * s]);
    for (let i = 0; i < 5; i++) {
      pos.push(x, y - 0.006, z, ...ring[(i + 1) % 5], ...ring[i]);
      col.push(1, 0.75, 0.25, 1, 1, 1, 1, 1, 1);
    }
    pos.push(x - 0.004, 0, z, x + 0.004, 0, z, x, y, z);
    for (let i = 0; i < 3; i++) col.push(0.2, 0.3, 0.1);
  }
  return upright(pos, col);
}

// Lit like the ground it stands on, whichever way a blade faces.
function upright(pos, col) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function driftwoodGeometry() {
  const limb = (pts, r0, r1) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const g = new THREE.TubeGeometry(curve, 6, 1, 5, false);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = Math.floor(i / 6) / 6;
      const c = curve.getPointAt(t);
      const r = r0 + (r1 - r0) * t;
      p.setXYZ(i, c.x + (p.getX(i) - c.x) * r, c.y + (p.getY(i) - c.y) * r, c.z + (p.getZ(i) - c.z) * r);
    }
    g.computeVertexNormals();
    return g;
  };
  return mergeGeometries([
    limb([[-0.42, 0.03, 0], [-0.1, 0.05, 0.05], [0.2, 0.06, -0.02], [0.45, 0.13, 0.04]], 0.055, 0.02),
    limb([[0.05, 0.05, 0.02], [0.16, 0.12, 0.12], [0.24, 0.2, 0.24]], 0.03, 0.01),
    limb([[-0.2, 0.05, 0.02], [-0.24, 0.1, -0.1], [-0.2, 0.13, -0.2]], 0.025, 0.008),
  ]);
}

// A scatter of shells and pale pebbles.
function shellGeometry() {
  const parts = [];
  for (let k = 0; k < 5; k++) {
    const g = new THREE.ConeGeometry(0.03 + hash(k) * 0.02, 0.025, 6, 1, true);
    parts.push(g.scale(1, 1, 0.75).rotateY(k * 2).translate(Math.cos(k * 2.4) * 0.05 * (k + 1), 0.01, Math.sin(k * 2.4) * 0.05 * (k + 1)));
  }
  return mergeGeometries(parts);
}

// ---- placing ----------------------------------------------------------------

const dummy = new THREE.Object3D();
const color = new THREE.Color();

function instanced(root, geo, material, max, { cast = false, cull = true } = {}) {
  const m = new THREE.InstancedMesh(geo, material, Math.max(1, max));
  m.count = 0;
  m.castShadow = cast;
  m.receiveShadow = true;
  m.frustumCulled = cull;
  root.add(m);
  return m;
}

function put(m, x, y, z, { turn = 0, tilt = 0, roll = 0, sx = 1, sy = sx, sz = sx } = {}, c = null) {
  dummy.position.set(x, y, z);
  dummy.rotation.set(tilt, turn, roll);
  dummy.scale.set(sx, sy, sz);
  dummy.updateMatrix();
  m.setMatrixAt(m.count, dummy.matrix);
  if (c) m.setColorAt(m.count, c);
  m.count++;
}

const foliage = (hex, roughness = 0.85) => swaying(mat(hex, { surface: 'leaves', roughness, vertexColors: true, side: THREE.DoubleSide }), 0.018);

function treeColor(r, r2, dull) {
  return color.setHSL(0.25 + (r2 - 0.5) * 0.09, (0.42 + r * 0.2) * (1 - dull * 0.45), 0.6 + r2 * 0.22);
}

// Scenery for a stage. `ctx` holds the root to add to, the game, the height
// field, ground height lookup, terrain, quality tier and era ground.
export function buildScenery(ctx) {
  buildRocks(ctx);
  const far = buildTrees(ctx);
  buildCover(ctx);
  buildBeach(ctx);
  return { farTreeCount: far };
}

function buildRocks({ root, game, heightAt }) {
  const { w, map } = game;
  const tiles = [];
  for (let i = 0; i < map.terrain.length; i++) if (map.terrain[i] === T.ROCK) tiles.push(i);
  const shore = [];
  for (let i = 0; i < map.terrain.length; i++) {
    if (map.terrain[i] === T.SAND && hash(i * 17 + 3) < 0.16) shore.push(i);
  }
  const rockMat = mat(0xffffff, { surface: 'rock', scale: 0.55, normalScale: 0.8, vertexColors: true });
  const meshes = [1, 2, 3].map((s) => instanced(root, outcropGeometry(s), rockMat, tiles.length * 2 + 2, { cast: true }));
  const rubble = instanced(root, rubbleGeometry(), rockMat, tiles.length * 5 + shore.length * 3, { cast: true });
  const tone = (k) => color.setHSL(0.09, 0.08, 0.8 + hash(k) * 0.18);
  for (const i of tiles) {
    const x = i % w;
    const z = (i - x) / w;
    for (let j = 0; j < 2; j++) {
      const m = meshes[Math.floor(hash(i * 3 + j) * 3)];
      const px = x + 0.5 + (hash(i * 5 + j) - 0.5) * (j ? 0.7 : 0.15);
      const pz = z + 0.5 + (hash(i * 7 + j) - 0.5) * (j ? 0.7 : 0.15);
      const s = j ? 0.55 + hash(i * 9) * 0.3 : 1.05 + hash(i * 9) * 0.35;
      put(m, px, heightAt(px, pz) + s * 0.16, pz, { turn: hash(i + j * 3) * 6.28, roll: (hash(i * 13 + j) - 0.5) * 0.2, sx: s, sy: s * (0.85 + hash(i * 15 + j) * 0.5) }, tone(i * 11 + j));
    }
    for (let j = 0; j < 5; j++) {
      const a = hash(i * 21 + j) * 6.28;
      const d = 0.5 + hash(i * 23 + j) * 0.35;
      const px = x + 0.5 + Math.cos(a) * d;
      const pz = z + 0.5 + Math.sin(a) * d;
      const s = 0.09 + hash(i * 25 + j) * 0.13;
      put(rubble, px, heightAt(px, pz) + s * 0.2, pz, { turn: a * 3, tilt: a, sx: s }, tone(i * 27 + j));
    }
  }
  // Tide rocks at the water's edge.
  for (const i of shore) {
    const x = i % w;
    const z = (i - x) / w;
    for (let j = 0; j < 3; j++) {
      const px = x + 0.5 + (hash(i * 31 + j) - 0.5) * 0.9;
      const pz = z + (hash(i * 33 + j) - 0.6) * 0.8;
      const s = 0.12 + hash(i * 35 + j) * 0.2;
      put(rubble, px, heightAt(px, pz) + s * 0.1, pz, { turn: hash(i + j) * 6, sx: s * 1.2, sy: s * 0.8, sz: s }, tone(i * 37 + j).multiplyScalar(0.72));
    }
  }
}

function rubbleGeometry() {
  const geo = new THREE.IcosahedronGeometry(0.6, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 0.88 + Math.sin(x * 7 + z * 5) * 0.14 + Math.sin(y * 9 - x * 4) * 0.08;
    p.setXYZ(i, x * k, y * k * 0.75, z * k);
  }
  geo.computeVertexNormals();
  return paint(geo, (x, y) => tint.setScalar(0.7 + smooth(-0.3, 0.4, y) * 0.3));
}

// Woods on the land beyond the play area, thinning toward the coast, and a
// sparser forest on the hills out to the horizon. Returns the far count.
function buildTrees({ root, game, field, heightAt, terrain, q, dull }) {
  const { w, h } = game;
  const lite = q.scenery < 1;
  const near = [];
  const deep = []; // inside the woods, where only the tops show
  const bushes = [];
  for (let y = -MARGIN; y < h + MARGIN; y++) {
    for (let x = -MARGIN; x < w + MARGIN; x++) {
      if (x >= -1 && y >= -1 && x <= w && y <= h) continue;
      if (field.terrainAt(x, y) !== T.LAND) continue;
      const k = (y + 1000) * 4096 + (x + 1000);
      const out = Math.hypot(Math.max(0, -x, x - w), Math.max(0, -y, y - h));
      const px = x + 0.2 + hash(k * 3) * 0.6;
      const pz = y + 0.2 + hash(k * 5) * 0.6;
      if (heightAt(px, pz) < -0.1) continue;
      // Low bushes along the edge of the woods, trees behind them.
      // None grow in a crater that reaches past the board.
      if (out < 5 && hash(k * 19) < 0.3 && terrain.wear.at(px + 0.35, pz - 0.3) < 0.3) bushes.push([px + 0.35, pz - 0.3, hash(k * 23), hash(k * 29)]);
      if (out > 18 || hash(k) > 0.2 + Math.min(out, 6) * 0.065 || terrain.wear.at(px, pz) > 0.3) continue;
      if (out > (lite ? 6 : 12)) deep.push([px, heightAt(px, pz), pz, hash(k * 7), hash(k * 11)]);
      else near.push([px, pz, hash(k * 7), hash(k * 11)]);
    }
  }
  const hills = farSpots({ game, field, keep: q.horizon.trees });
  const far = [...deep, ...hills];

  const pines = lite ? [pineGeometry(1, 4, 7)] : [pineGeometry(1, 6, 9), pineGeometry(2, 5, 8, 1.15)];
  const balls = (b) => (lite ? b.slice(0, 5) : b);
  const leafy = [crownGeometry(balls(CROWNS.oak), 1), crownGeometry(balls(CROWNS.elm), 2)];
  const pineMat = foliage(0x4f7f45);
  const leafMat = foliage(0x7fa544);
  const trunkMat = mat(0x8f7f6a, { surface: 'wood', scale: 3 });
  const trunks = instanced(root, trunkGeometry(), trunkMat, near.length, { cast: true });
  const crowns = [...pines.map((g) => instanced(root, g, pineMat, near.length, { cast: true })), ...leafy.map((g) => instanced(root, g, leafMat, near.length, { cast: true }))];
  for (const [x, z, r, r2] of near) {
    const s = 0.95 + r2 * 0.7;
    const y = heightAt(x, z) - 0.05;
    const pose = { turn: r * 40, sx: s, sy: s * (0.92 + r * 0.35), roll: (r2 - 0.5) * 0.08 };
    put(trunks, x, y, z, pose);
    const pick = Math.floor(r2 * 997) % 2;
    const m = r < 0.55 ? crowns[pick % pines.length] : crowns[pines.length + pick];
    put(m, x, y, z, pose, treeColor(r, r2, dull));
  }
  const bushMesh = instanced(root, crownGeometry(CROWNS.bush, 3, 1), leafMat, bushes.length, { cast: true });
  for (const [x, z, r, r2] of bushes) {
    const s = 0.7 + r * 0.8;
    put(bushMesh, x, heightAt(x, z), z, { turn: r2 * 6.28, sx: s, sy: s * 0.9 }, treeColor(r2, r, dull));
  }

  // Far trees: simple crowns, no shadows and no trunks.
  const farPine = instanced(root, pineGeometry(4, 3, 5), pineMat, far.length, { cull: false });
  const farLeaf = instanced(root, crownGeometry([[0, 0.85, 0, 0.5], [0.2, 1.15, 0.05, 0.36]], 5, lite ? 0 : 1), leafMat, far.length, { cull: false });
  for (const [x, y, z, r, r2] of far) {
    const s = 1.05 + r2 * 0.85;
    put(r < 0.35 + Math.min(0.5, y * 0.05) ? farPine : farLeaf, x, y - 0.15, z, { turn: r * 6.28, sx: s, sy: s * (0.9 + r * 0.4) }, treeColor(r, r2, dull));
  }
  return hills.length;
}

function farSpots({ game, field, keep }) {
  const { w, h } = game;
  const spots = [];
  const STEP = 2;
  for (let z = -70; z < h + 150; z += STEP) {
    for (let x = -150; x < w + 150; x += STEP) {
      const ex = Math.max(0, -x, x - w);
      const ez = Math.max(0, -z, z - h);
      if (Math.max(ex, ez) <= 18) continue;
      const e = Math.hypot(ex, ez);
      const k = (z + 1000) * 4096 + (x + 1000);
      const px = x + hash(k * 3) * STEP;
      const pz = z + hash(k * 5) * STEP;
      if (field.terrainAt(Math.floor(px), Math.floor(pz)) !== T.LAND) continue;
      // Woods come in patches; fewer trees the further out.
      const patch = 0.5 + 0.5 * Math.sin(px * 0.11 + Math.sin(pz * 0.07) * 2.5) * Math.cos(pz * 0.09 - px * 0.03);
      const p = keep * (0.15 + patch * 0.75) * (1 - smooth(60, 150, e) * 0.7);
      if (hash(k) > p) continue;
      const y = field.heightAt(px, pz);
      if (y < 0.05 || y > 17 + hash(k * 13) * 4) continue;
      const slope = Math.abs(field.heightAt(px + 0.7, pz) - y) + Math.abs(field.heightAt(px, pz + 0.7) - y);
      if (slope > 0.9) continue;
      spots.push([px, y, pz, hash(k * 7), hash(k * 11)]);
    }
  }
  return spots;
}

// Grass tufts in drifts, with wildflowers among them, on open ground on and
// just around the board. They tuck away where something is built.
function buildCover({ root, game, field, heightAt, terrain, q, mud, dull }) {
  const { w, h } = game;
  const tufts = [];
  const flowers = [];
  const RIM = 4;
  const per = q.scenery < 1 ? 2 : 4;
  for (let y = -RIM; y < h + RIM; y++) {
    for (let x = -RIM; x < w + RIM; x++) {
      if (field.terrainAt(x, y) !== T.LAND) continue;
      const k = (y + 50) * 211 + x + 50;
      const drift = 0.5 + 0.5 * Math.sin(x * 0.7 + Math.sin(y * 0.5) * 2) * Math.cos(y * 0.6 - x * 0.2);
      for (let j = 0; j < per; j++) {
        if (hash(k * 41 + j) > 0.22 + drift * 0.6) continue;
        const px = x + hash(k * 43 + j);
        const pz = y + hash(k * 47 + j);
        if (terrain.wear.at(px, pz) > 0.3 || hash(k * 49 + j) < mud * 0.8) continue;
        tufts.push([px, pz, hash(k * 53 + j), drift]);
      }
      if (hash(k * 59) < 0.05 + Math.max(0, drift - 0.6) * 0.9 * (1 - mud)) {
        const px = x + 0.1 + hash(k * 61) * 0.8;
        const pz = y + 0.1 + hash(k * 67) * 0.8;
        if (terrain.wear.at(px, pz) < 0.2) flowers.push([px, pz, hash(k * 71), Math.sin(x * 0.4) + Math.cos(y * 0.37)]);
      }
    }
  }
  const tiles = { tex: terrain.tTiles, w, h };
  const cover = (hex) => swaying(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.9, vertexColors: true, side: THREE.DoubleSide }), 0.9, tiles);
  const tuftMesh = instanced(root, tuftGeometry(q.scenery < 1 ? 5 : 8), cover(0xffffff), tufts.length);
  for (const [x, z, r, drift] of tufts) {
    const s = 0.75 + r * 0.6;
    color.setHSL(0.235 + drift * 0.035 - r * 0.02, 0.5 * (1 - dull * 0.5), 0.2 + r * 0.08);
    put(tuftMesh, x, heightAt(x, z), z, { turn: r * 40, sx: s }, color);
  }
  const petals = [0xf6f1e2, 0xf3c93c, 0xd8433a, 0x8d6bd0];
  const flowerMesh = instanced(root, flowerGeometry(), cover(0xffffff), flowers.length);
  for (const [x, z, r, bed] of flowers) {
    const s = 1 + r * 0.7;
    // Mostly one kind per bed.
    const kind = r < 0.75 ? Math.floor(((bed + 2) / 4) * 3.99) : Math.floor(r * 97) % 4;
    put(flowerMesh, x, heightAt(x, z), z, { turn: r * 40, sx: s }, color.setHex(petals[kind]));
  }
}

function buildBeach({ root, game, heightAt }) {
  const { w, map } = game;
  const wood = [];
  const shells = [];
  for (let i = 0; i < map.terrain.length; i++) {
    if (map.terrain[i] !== T.SAND) continue;
    const x = (i % w) + 0.2 + hash(i * 73) * 0.6;
    const z = Math.floor(i / w) + 0.35 + hash(i * 79) * 0.5;
    const y = heightAt(x, z);
    if (y < WATER_Y + 0.05) continue;
    if (hash(i * 83) < 0.12) wood.push([x, y, z, hash(i * 89)]);
    else if (hash(i * 97) < 0.4) shells.push([x, y, z, hash(i * 101)]);
  }
  const woodMesh = instanced(root, driftwoodGeometry(), mat(0xc4b49c, { surface: 'wood', scale: 3 }), wood.length, { cast: true });
  for (const [x, y, z, r] of wood) put(woodMesh, x, y, z, { turn: r * 6.28, sx: 0.8 + r * 0.5 });
  const shellMesh = instanced(root, shellGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide }), shells.length);
  for (const [x, y, z, r] of shells) put(shellMesh, x, y, z, { turn: r * 40, sx: 0.9 + r * 0.6 }, color.setHSL(0.07, 0.35, 0.78 + r * 0.14));
}
