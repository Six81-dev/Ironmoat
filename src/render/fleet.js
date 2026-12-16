import * as THREE from 'three';
import { MATS, part, boxPart, mat, hullGeometry, sail, woodTint, keepApart, mergeByMaterial } from './models.js';

// Enemy ships, styled by era. The roles (skiff, troop barge, fire galley,
// flagship) stay the same; the era changes how they look: oared sail boats,
// then cogs with castles, gun-ported sailing ships, steam ironclads, and
// finally steel warships. Bows face +x; the waterline is near y = 0.

const STYLES = [
  { rig: 'sail', masts: 1, hull: 0x6b4426, sail: 0xb8392e },
  { rig: 'sail', masts: 1, hull: 0x5a3a20, sail: 0xd9ccb0, cross: true, castles: true },
  { rig: 'sail', masts: 2, hull: 0x3e2a1a, sail: 0xe3dccb, cross: true, castles: true, gunports: true, bowGun: true },
  { rig: 'sail', masts: 2, hull: 0x2e2a28, sail: 0xe8e2d4, cross: true, castles: true, gunports: true, bowGun: true, band: 0xc9a227 },
  { rig: 'steam', hull: 0x3d3f44, band: 0xa8322a, bowGun: true, steel: true },
  { rig: 'modern', hull: 0x7d858c, band: 0xa8322a, bowGun: true, steel: true },
];

const DIMS = {
  skiff: { len: 1.65, w: 0.6, d: 0.32 },
  barge: { len: 1.85, w: 0.9, d: 0.3 },
  galley: { len: 2.1, w: 0.62, d: 0.3 },
  flagship: { len: 3.1, w: 1.1, d: 0.42 },
};

const cache = new Map();
function m(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!cache.has(key)) cache.set(key, mat(color, { surface: 'paint', ...opts }));
  return cache.get(key);
}
// Wooden parts in a target color.
const woodM = (color) => m(woodTint(color), { surface: 'wood' });
const clothM = (color) => m(color, { surface: 'cloth', scale: 2.5, side: THREE.DoubleSide, sheen: 0.5, sheenRoughness: 0.8, sheenColor: 0xffffff });

const FIRE = mat(0xff8a2a, { emissive: 0xff6a10, emissiveIntensity: 5 });
const CROSS = mat(0xa8322a, { surface: 'cloth', side: THREE.DoubleSide });
const DARK = mat(0x1d1d20, { surface: 'metal', metalness: 0.5 });
const STEEL = mat(0x5a5e64, { surface: 'metal', metalness: 0.7, roughness: 0.45 });

const cyl = (rt, rb, h, seg, material, x, y, z) => part(new THREE.CylinderGeometry(rt, rb, h, Math.max(seg, 12)), material, x, y, z);

export function styleFor(stage) {
  return STYLES[Math.min(Math.max(stage, 1), STYLES.length) - 1];
}

export function makeShip(type, stage, armoured = false) {
  const st = styleFor(stage);
  const dm = DIMS[type] || DIMS.skiff;
  const { len: L, w: Wd, d: D } = dm;
  const g = new THREE.Group();
  const hullMat = st.steel ? m(st.hull, { metalness: 0.45, roughness: 0.5 }) : woodM(st.hull);
  const deckMat = st.steel ? m(0x55585d, { surface: 'metal', metalness: 0.4 }) : MATS.wood;
  const out = { group: g, troops: null, smoke: [], flame: null, radar: null };

  // Hull: pointed bow, square stern. Barges get a blunt bow.
  const h2 = Wd / 2;
  const pts =
    type === 'barge'
      ? [
          [-L / 2, -h2],
          [L / 2 - 0.3, -h2],
          [L / 2, -h2 * 0.45],
          [L / 2, h2 * 0.45],
          [L / 2 - 0.3, h2],
          [-L / 2, h2],
        ]
      : [
          [-L / 2, -h2 * 0.9],
          [L / 2 - L * 0.27, -h2],
          [L / 2, 0],
          [L / 2 - L * 0.27, h2],
          [-L / 2, h2 * 0.9],
        ];
  g.add(part(hullGeometry(pts, D), hullMat, 0, -0.15, 0));
  const top = -0.15 + D;
  g.add(boxPart(L * 0.72, 0.04, Wd * 0.8, deckMat, -L * 0.06, top + 0.02, 0));

  if (st.band) {
    for (const z of [-1, 1]) g.add(boxPart(L * 0.7, 0.05, 0.02, m(st.band), -L * 0.08, top - 0.04, z * h2 * 0.93));
  }
  if (st.gunports) {
    const n = Math.max(2, Math.round(L * 2));
    for (let k = 0; k < n; k++) {
      const x = -L / 2 + 0.25 + (k * (L * 0.62)) / (n - 1);
      for (const z of [-1, 1]) g.add(boxPart(0.09, 0.07, 0.02, DARK, x, top - 0.1, z * h2 * 0.93));
    }
  }
  if (armoured) {
    for (const z of [-1, 1]) {
      const plate = boxPart(L * 0.62, 0.16, 0.04, STEEL, -L * 0.08, top - 0.12, z * (h2 * 0.92 + 0.02));
      g.add(plate);
      for (let k = 0; k < 4; k++) g.add(boxPart(0.04, 0.04, 0.02, DARK, -L * 0.36 + k * L * 0.18, top - 0.08, z * (h2 * 0.92 + 0.05)));
    }
  }

  const scale = type === 'flagship' ? 1.45 : type === 'barge' ? 0.85 : 1;

  if (st.rig === 'sail') {
    const masts = st.masts + (type === 'flagship' ? 1 : 0);
    const sailMat = clothM(st.sail);
    for (let k = 0; k < masts; k++) {
      const x = masts === 1 ? (type === 'barge' ? -0.4 : -0.05) : -L * 0.3 + (k * L * 0.55) / (masts - 1);
      const hgt = 1.25 * scale * (k === Math.floor(masts / 2) ? 1 : 0.85);
      g.add(cyl(0.035 * scale, 0.045 * scale, hgt, 6, MATS.woodDark, x, top + hgt / 2, 0));
      const s = sail(0.62 * scale, 0.68 * scale * (hgt / (1.25 * scale)), sailMat);
      s.position.set(x + 0.04, top + hgt * 0.6, 0);
      g.add(s);
      if (st.cross) {
        const c1 = new THREE.Mesh(new THREE.PlaneGeometry(0.06 * scale, 0.44 * scale), CROSS);
        c1.rotation.y = Math.PI / 2;
        c1.position.set(x + 0.17, top + hgt * 0.6, 0);
        const c2 = c1.clone();
        c2.rotation.x = Math.PI / 2;
        c2.scale.set(1, 0.8, 1);
        g.add(c1, c2);
      }
    }
    if (st.castles) {
      g.add(boxPart(0.34 * scale, 0.22, Wd * 0.78, hullMat, -L / 2 + 0.2 * scale, top + 0.11, 0));
      g.add(boxPart(0.24 * scale, 0.16, Wd * 0.5, hullMat, L / 2 - L * 0.26, top + 0.08, 0));
    }
  } else if (st.rig === 'steam') {
    const funnels = type === 'flagship' ? 2 : 1;
    g.add(boxPart(0.36 * scale, 0.26, Wd * 0.5, m(0x4b4e54), -L * 0.22, top + 0.13, 0));
    for (let k = 0; k < funnels; k++) {
      const x = -L * 0.02 - k * 0.5;
      g.add(cyl(0.09 * scale, 0.1 * scale, 0.62 * scale, 10, m(0x2a2a2c), x, top + 0.31 * scale, 0));
      g.add(cyl(0.1 * scale, 0.1 * scale, 0.08, 10, m(st.band), x, top + 0.5 * scale, 0));
      out.smoke.push(new THREE.Vector3(x, top + 0.66 * scale, 0));
    }
    g.add(cyl(0.025, 0.025, 0.9 * scale, 6, DARK, L * 0.15, top + 0.45 * scale, 0));
  } else {
    // Modern: angular superstructure, mast with a turning radar.
    g.add(boxPart(0.6 * scale, 0.3, Wd * 0.62, m(0x9aa1a8), -L * 0.12, top + 0.15, 0));
    g.add(boxPart(0.32 * scale, 0.2, Wd * 0.5, m(0x9aa1a8), -L * 0.05, top + 0.4, 0));
    g.add(boxPart(0.04, 0.05, Wd * 0.46, DARK, -L * 0.05 + 0.165 * scale, top + 0.43, 0));
    g.add(cyl(0.025, 0.03, 0.6 * scale, 6, DARK, -L * 0.12, top + 0.75 * scale, 0));
    const radar = keepApart(boxPart(0.04, 0.08, 0.34 * scale, DARK, -L * 0.12, top + 1.0 * scale, 0));
    g.add(radar);
    out.radar = radar;
    g.add(boxPart(0.26 * scale, 0.14, 0.22 * scale, m(0x6b7278), -L * 0.36, top + 0.07, 0));
    out.smoke.push(new THREE.Vector3(-L * 0.36, top + 0.18, 0));
  }

  // Bow weapon: a thrower on early boats, a gun or turret later.
  if (type === 'skiff' || type === 'flagship') {
    const bx = L / 2 - L * 0.3;
    if (st.bowGun) {
      g.add(boxPart(0.2 * scale, 0.12, 0.2 * scale, st.steel ? STEEL : MATS.woodDark, bx, top + 0.06, 0));
      const tube = cyl(0.035 * scale, 0.04 * scale, 0.36 * scale, 8, st.steel ? STEEL : MATS.iron, bx + 0.2 * scale, top + 0.1, 0);
      tube.rotation.z = -Math.PI / 2;
      g.add(tube);
    } else {
      g.add(boxPart(0.22, 0.14, 0.26, MATS.woodDark, bx, top + 0.06, 0));
      g.add(boxPart(0.3, 0.05, 0.05, MATS.wood, bx + 0.12, top + 0.15, 0));
    }
  }

  if (type === 'barge') {
    const ramp = boxPart(0.08, 0.36, 0.6, st.steel ? STEEL : MATS.wood, L / 2 - 0.04, top + 0.14, 0);
    ramp.rotation.z = -0.25;
    g.add(ramp);
    const troops = new THREE.Group();
    const helm = st.steel ? m(0x4d5a35) : MATS.iron;
    for (const [x, z] of [
      [0.05, -0.22],
      [0.05, 0.22],
      [0.4, -0.2],
      [0.4, 0.2],
      [0.22, 0],
    ]) {
      troops.add(cyl(0.07, 0.08, 0.2, 6, st.steel ? m(0x6b5a3a) : MATS.tunic, x, top + 0.12, z));
      troops.add(part(new THREE.SphereGeometry(0.065, 8, 6), helm, x, top + 0.27, z));
    }
    g.add(troops);
    out.troops = troops;
  }

  if (type === 'galley') {
    if (!st.steel) {
      const n = 5;
      for (let k = 0; k < n; k++) {
        const x = -L * 0.32 + (k * L * 0.55) / (n - 1);
        for (const z of [-1, 1]) {
          const oar = boxPart(0.03, 0.03, 0.55, MATS.woodDark, x, top - 0.06, z * (h2 + 0.18));
          oar.rotation.x = z * 0.45;
          g.add(oar);
        }
      }
    }
    // Fire pot at the bow, glowing.
    const bx = L / 2 - L * 0.3;
    g.add(cyl(0.12, 0.09, 0.14, 8, st.steel ? STEEL : MATS.iron, bx, top + 0.07, 0));
    const flame = keepApart(part(new THREE.ConeGeometry(0.1, 0.26, 7), FIRE, bx, top + 0.27, 0));
    flame.castShadow = false;
    g.add(flame);
    out.flame = flame;
  }

  if (type === 'flagship') {
    // A long pennant marks the boss.
    const pole = cyl(0.02, 0.02, 0.5, 6, MATS.woodDark, -L / 2 + 0.15, top + 0.6, 0);
    g.add(pole);
    const pennant = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.18), clothM(0xa8322a));
    pennant.position.set(-L / 2 + 0.45, top + 0.78, 0);
    g.add(pennant);
    out.pennant = keepApart(pennant);
  }

  mergeByMaterial(g);
  return out;
}
