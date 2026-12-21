import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MATS, part, mat, mergeByMaterial } from './models.js';
import { TIMBER, METAL, strut, strap, turned, blockGeometry } from './parts.js';

// Landing troops, dressed for their era. Feet at y = 0, facing +x, a little
// over half a tile tall with a big head and hands so they read from above.

const cloth = (color) => mat(color, { surface: 'cloth', scale: 3 });

const LOOKS = [
  { coat: cloth(0xa8322a), legs: cloth(0x5a4632), trim: MATS.leather, helm: 'conical', shield: true },
  { coat: cloth(0xa8322a), legs: cloth(0x4a4440), trim: MATS.leather, helm: 'kettle', shield: true, skirt: true },
  { coat: cloth(0xb03a2e), legs: cloth(0xd8cdb4), trim: cloth(0xe8dfc8), helm: 'tricorn', skirt: true, belts: true },
  { coat: cloth(0x98261e), legs: cloth(0xd8d2c4), trim: cloth(0xf0ead8), helm: 'shako', belts: true },
  { coat: cloth(0x7a7048), legs: cloth(0x6a6240), trim: MATS.leather, helm: 'steel', pack: cloth(0x5a5034) },
  { coat: cloth(0x4c5648), legs: cloth(0x3f473c), trim: cloth(0x2c302a), helm: 'modern', pack: cloth(0x363c32), vest: cloth(0x2f352d) },
];
const BLACK = mat(0x1e1c1c, { roughness: 0.8 });
const STEEL_HAT = mat(0x6a6844, { surface: 'plain', roughness: 0.7 });
const MODERN_HAT = mat(0x434b3e, { surface: 'plain', roughness: 0.8 });
const ACCENT = cloth(0xa8322a);

const lookFor = (stage) => LOOKS[Math.min(Math.max(stage, 1), LOOKS.length) - 1];

function helmet(g, kind) {
  const y = 0.52;
  const dome = (r, sy, material) => g.add(part(new THREE.SphereGeometry(r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, sy, 1), material, 0, y, 0));
  const brim = (r, h, material, yy = y) => g.add(part(new THREE.CylinderGeometry(r, r * 1.03, h, 14), material, 0, yy, 0));
  if (kind === 'conical') {
    g.add(part(new THREE.LatheGeometry([[0.1, 0], [0.098, 0.05], [0.06, 0.13], [0, 0.18]].map(([r, h]) => new THREE.Vector2(r, h)), 12), METAL.iron, 0, y - 0.01, 0));
    brim(0.104, 0.022, METAL.brass, y);
    strap(g, 0.014, 0.08, 0.02, 0.098, y - 0.04, 0);
  } else if (kind === 'kettle') {
    dome(0.095, 1, METAL.iron);
    brim(0.145, 0.018, METAL.iron);
  } else if (kind === 'tricorn') {
    dome(0.09, 0.9, BLACK);
    const s = new THREE.Shape();
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI * 2) / 3;
      s[k ? 'lineTo' : 'moveTo'](Math.cos(a) * 0.17, Math.sin(a) * 0.17);
      s.lineTo(Math.cos(a + Math.PI / 3) * 0.1, Math.sin(a + Math.PI / 3) * 0.1);
    }
    g.add(part(new THREE.ExtrudeGeometry(s, { depth: 0.045, bevelEnabled: false }).rotateX(-Math.PI / 2), BLACK, 0, y, 0));
    g.add(part(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 8).rotateX(Math.PI / 2), ACCENT, 0.04, y + 0.06, 0.09));
  } else if (kind === 'shako') {
    g.add(part(new THREE.CylinderGeometry(0.105, 0.09, 0.16, 12), BLACK, 0, y + 0.07, 0));
    strap(g, 0.02, 0.05, 0.05, 0.095, y + 0.07, 0, METAL.brass);
    g.add(part(new THREE.CapsuleGeometry(0.022, 0.06, 2, 6), ACCENT, 0.06, y + 0.19, 0));
    strap(g, 0.09, 0.015, 0.12, 0.09, y - 0.005, 0, BLACK);
  } else if (kind === 'steel') {
    dome(0.1, 0.85, STEEL_HAT);
    brim(0.145, 0.014, STEEL_HAT);
  } else {
    dome(0.105, 1, MODERN_HAT);
    brim(0.107, 0.04, MODERN_HAT, y - 0.01);
    strap(g, 0.03, 0.045, 0.12, 0.09, y + 0.03, 0, BLACK); // goggles
  }
}

function figure(stage, posed) {
  const L = lookFor(stage);
  const g = new THREE.Group();
  const body = new THREE.Group();
  body.name = 'body';
  g.add(body);
  const limb = (name, x, y, z) => {
    const n = new THREE.Group();
    n.name = name;
    n.position.set(x, y, z);
    body.add(n);
    return n;
  };
  for (const s of [-1, 1]) {
    const leg = limb(s < 0 ? 'legL' : 'legR', 0, 0.21, s * 0.05);
    leg.add(part(new THREE.CapsuleGeometry(0.04, 0.09, 2, 8), L.legs, 0, -0.07, 0));
    leg.add(part(blockGeometry(0.11, 0.055, 0.07, 0.015), stage >= 3 ? BLACK : MATS.leather, 0.018, -0.182, 0));
  }
  // Torso, with a coat skirt, belt and era kit.
  turned(body, [[0.17, 0.0], [0.17, L.skirt ? 0.13 : 0.1], [0.24, 0.092], [0.33, 0.115], [0.39, 0.1], [0.425, 0.045]], L.coat, 0, 0, 0, 12).rotation.z = Math.PI / 2;
  body.add(part(new THREE.CylinderGeometry(0.099, 0.099, 0.03, 12), L.trim, 0, 0.245, 0));
  strap(body, 0.012, 0.034, 0.04, 0.098, 0.245, 0, METAL.brass);
  if (L.belts) for (const s of [-1, 1]) strut(body, [0.1, 0.25, s * 0.07], [0.1, 0.39, -s * 0.05], 0.012, 0.026, L.trim);
  if (L.vest) body.add(part(new THREE.CylinderGeometry(0.112, 0.112, 0.12, 12), L.vest, 0, 0.32, 0));
  if (L.pack) body.add(part(blockGeometry(0.09, 0.15, 0.15, 0.025), L.pack, -0.125, 0.32, 0));
  if (L.shield) {
    const sh = part(new THREE.CylinderGeometry(0.12, 0.12, 0.022, 14).rotateZ(Math.PI / 2), TIMBER.pale, -0.125, 0.31, 0);
    body.add(sh);
    body.add(part(new THREE.TorusGeometry(0.12, 0.014, 5, 14).rotateY(Math.PI / 2), METAL.iron, -0.125, 0.31, 0));
    body.add(part(new THREE.SphereGeometry(0.034, 8, 5), METAL.iron, -0.137, 0.31, 0));
  }
  body.add(part(new THREE.SphereGeometry(0.088, 12, 9), MATS.skin, 0.008, 0.49, 0));
  body.add(part(new THREE.SphereGeometry(0.02, 6, 5), MATS.skin, 0.094, 0.485, 0));
  helmet(body, L.helm);
  // Left arm, then the right arm with the pick; both pivot at the shoulder.
  const reach = posed ? 0.5 : 0.7;
  for (const s of [-1, 1]) {
    const arm = limb(s < 0 ? 'armL' : 'armR', 0, 0.37, s * 0.115);
    arm.rotation.z = reach;
    arm.add(part(new THREE.CapsuleGeometry(0.034, 0.1, 2, 8), L.coat, 0, -0.06, 0));
    arm.add(part(new THREE.SphereGeometry(0.036, 8, 6), MATS.skin, 0, -0.155, 0));
    if (s > 0) {
      strut(arm, [-0.1, -0.16, 0], [0.32, -0.16, 0], 0.03, 0.03, TIMBER.pale);
      const head = part(new THREE.TorusGeometry(0.19, 0.02, 5, 9, 1.3), METAL.iron, 0.12, -0.16, 0);
      head.rotation.z = -0.65;
      arm.add(head);
    }
  }
  return mergeByMaterial(flatten(g));
}

// Bakes each part's color into its vertices so a limb is one draw call.
const SKIN = mat(0xffffff, { surface: 'plain', roughness: 0.85, vertexColors: true });
function flatten(g) {
  g.traverse((o) => {
    if (!o.isMesh) return;
    const { r, g: gr, b } = o.material.color;
    const geo = o.geometry.clone();
    const n = geo.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([r, gr, b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    o.geometry = geo;
    o.material = SKIN;
  });
  return g;
}

const templates = new Map();

// One standing figure as a single shared geometry, for troops aboard ships.
const standing = new Map();
export const TROOP = SKIN;
export function troopGeometry(stage) {
  if (!standing.has(stage)) {
    const all = figure(stage, true);
    all.updateMatrixWorld(true);
    const geos = [];
    all.traverse((o) => o.isMesh && geos.push(o.geometry.clone().applyMatrix4(o.matrixWorld)));
    standing.set(stage, mergeGeometries(geos));
  }
  return standing.get(stage);
}

export function makeSapper(stage = 1) {
  if (!templates.has(stage)) templates.set(stage, figure(stage, false));
  const group = templates.get(stage).clone(true);
  const find = (n) => group.getObjectByName(n);
  return { group, body: find('body'), legL: find('legL'), legR: find('legR'), armL: find('armL'), armR: find('armR') };
}

// Strides when moving; swings the pick overhead when digging or wrecking.
export function animateSapper(v, time, phase, moving, working) {
  const step = moving ? Math.sin(time * 11 + phase) : 0;
  v.legL.rotation.z = step * 0.75;
  v.legR.rotation.z = -step * 0.75;
  v.body.position.y = moving ? Math.abs(Math.cos(time * 11 + phase)) * 0.03 : 0;
  v.body.rotation.z = moving ? -0.12 : 0;
  if (working) {
    // Slow lift, fast strike.
    const t = (time * 1.9 + phase * 0.37) % 1;
    const lift = t < 0.65 ? t / 0.65 : 1 - (t - 0.65) / 0.35;
    const swing = 0.35 + lift * lift * 2.1;
    v.armR.rotation.z = swing;
    v.armL.rotation.z = swing * 0.9;
    v.body.rotation.z = -0.28 + lift * 0.36;
  } else {
    v.armR.rotation.z = 0.7 - step * 0.25;
    v.armL.rotation.z = 0.25 + step * 0.6;
  }
}
