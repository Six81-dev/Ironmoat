import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Every model in Ironmoat is built here from primitives. No model files.

export const COLORS = {
  player: 0x2f63d0,
  playerLight: 0x6f9bff,
  enemy: 0xa8322a,
  neutralRoof: 0x7b6a58,
  grass: 0x6f9a48,
  grassDark: 0x5d8a3c,
  sand: 0xd8c38e,
  rock: 0x85817a,
  seabed: 0x3c6a73,
  water: 0x2a6f9a,
};

const mat = (color, opts = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, flatShading: true, ...opts });

export const MATS = {
  stone: mat(0xa49d90),
  stoneDark: mat(0x7a746b),
  wood: mat(0x8a5a32),
  woodDark: mat(0x5e3b1f),
  rope: mat(0xc9b083),
  hull: mat(0x6b4426),
  hullDark: mat(0x4a2e18),
  sailEnemy: mat(0xb8392e, { side: THREE.DoubleSide }),
  iron: mat(0x3a3a3e, { metalness: 0.4, roughness: 0.5 }),
  skin: mat(0xd9a77c),
  tunic: mat(0xa02a22),
  door: mat(0x3b2a1c),
  gold: mat(0xe8b830, { emissive: 0x6a4a00, metalness: 0.6, roughness: 0.3 }),
  ammo: mat(0x8e877b),
  enemyAmmo: mat(0x2e2c2a),
};

function part(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const boxPart = (w, h, d, material, x, y, z) => part(new THREE.BoxGeometry(w, h, d), material, x, y, z);

// Wall unit: a 1x1 block with merlons, merged into one geometry for instancing.
export function wallGeometry() {
  const parts = [];
  const base = new THREE.BoxGeometry(1, 0.62, 1);
  base.translate(0, 0.31, 0);
  parts.push(base);
  for (const [x, z] of [
    [-0.32, -0.32],
    [0.32, -0.32],
    [-0.32, 0.32],
    [0.32, 0.32],
  ]) {
    const m = new THREE.BoxGeometry(0.3, 0.24, 0.3);
    m.translate(x, 0.74, z);
    parts.push(m);
  }
  return mergeGeometries(parts);
}

// Keep: 2x2 footprint, centred on the origin.
export function makeKeep() {
  const g = new THREE.Group();
  const roofMat = mat(COLORS.neutralRoof);
  const flagMat = mat(0xe8e2d0, { side: THREE.DoubleSide });
  const bodyMat = MATS.stone.clone();
  g.add(boxPart(1.6, 1.0, 1.6, bodyMat, 0, 0.5, 0));
  const towerGeo = new THREE.CylinderGeometry(0.3, 0.34, 1.5, 8);
  const roofGeo = new THREE.ConeGeometry(0.38, 0.55, 8);
  const roofs = [];
  for (const [x, z] of [
    [-0.72, -0.72],
    [0.72, -0.72],
    [-0.72, 0.72],
    [0.72, 0.72],
  ]) {
    g.add(part(towerGeo, bodyMat, x, 0.75, z));
    const r = part(roofGeo, roofMat, x, 1.77, z);
    roofs.push(r);
    g.add(r);
  }
  g.add(boxPart(0.85, 1.9, 0.85, bodyMat, 0, 0.95, 0));
  for (const [x, z] of [
    [-0.32, -0.32],
    [0.32, -0.32],
    [-0.32, 0.32],
    [0.32, 0.32],
  ]) {
    g.add(boxPart(0.2, 0.2, 0.2, bodyMat, x, 2.0, z));
  }
  g.add(boxPart(0.34, 0.5, 0.06, MATS.door, 0, 0.25, 0.81));
  const pole = part(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 6), MATS.woodDark, 0, 2.35, 0);
  g.add(pole);
  const flagGeo = new THREE.PlaneGeometry(0.55, 0.32, 4, 1);
  flagGeo.translate(0.275, 0, 0);
  const flag = part(flagGeo, flagMat, 0.02, 2.62, 0);
  g.add(flag);
  return { group: g, roofs, roofMat, flag, flagMat, bodyMat };
}

// Catapult emplacement: 2x2 footprint, faces +x. `arm` pivots about z.
export function makeCatapult() {
  const g = new THREE.Group();
  g.add(boxPart(1.85, 0.2, 1.85, MATS.stoneDark, 0, 0.1, 0));
  const turret = new THREE.Group();
  turret.position.y = 0.2;
  g.add(turret);
  for (const z of [-0.36, 0.36]) {
    turret.add(boxPart(1.4, 0.13, 0.13, MATS.wood, 0, 0.2, z));
    turret.add(boxPart(0.13, 0.62, 0.13, MATS.wood, 0.15, 0.55, z));
    for (const x of [-0.55, 0.55]) {
      const wheel = part(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 10), MATS.woodDark, x, 0.18, z * 1.25);
      wheel.rotation.x = Math.PI / 2;
      turret.add(wheel);
    }
  }
  for (const x of [-0.6, 0.6]) turret.add(boxPart(0.13, 0.13, 0.85, MATS.wood, x, 0.2, 0));
  turret.add(boxPart(0.13, 0.13, 0.85, MATS.woodDark, 0.15, 0.86, 0)); // stop beam
  turret.add(boxPart(0.2, 0.2, 0.75, MATS.rope, -0.2, 0.28, 0)); // torsion bundle

  const arm = new THREE.Group();
  arm.position.set(-0.2, 0.28, 0);
  arm.add(boxPart(0.09, 1.05, 0.09, MATS.wood, 0, 0.52, 0));
  const cup = part(new THREE.CylinderGeometry(0.14, 0.1, 0.1, 8), MATS.woodDark, 0, 1.06, 0);
  arm.add(cup);
  const stone = part(new THREE.DodecahedronGeometry(0.1), MATS.ammo, 0, 1.13, 0);
  arm.add(stone);
  turret.add(arm);
  arm.rotation.z = 1.15;
  return { group: g, turret, arm, stone };
}

function hullGeometry(points, depth) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function sail(width, height, material) {
  const geo = new THREE.PlaneGeometry(width, height, 4, 4);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const bulge = 0.12 * (1 - (2 * x) / width) * (1 + (2 * x) / width);
    pos.setZ(i, bulge);
  }
  geo.computeVertexNormals();
  geo.rotateY(Math.PI / 2);
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  return m;
}

// Skiff: a small raiding galley with a sail and a bow thrower. Bow faces +x.
export function makeSkiff() {
  const g = new THREE.Group();
  const hull = part(
    hullGeometry(
      [
        [-0.75, -0.28],
        [0.45, -0.3],
        [0.88, 0],
        [0.45, 0.3],
        [-0.75, 0.28],
      ],
      0.32,
    ),
    MATS.hull,
    0,
    -0.15,
    0,
  );
  g.add(hull);
  g.add(boxPart(1.15, 0.04, 0.48, MATS.wood, -0.1, 0.18, 0));
  g.add(part(new THREE.CylinderGeometry(0.035, 0.04, 1.25, 6), MATS.woodDark, -0.05, 0.78, 0));
  const s = sail(0.62, 0.7, MATS.sailEnemy);
  s.position.set(0.0, 0.9, 0);
  g.add(s);
  g.add(boxPart(0.22, 0.14, 0.26, MATS.woodDark, 0.5, 0.27, 0));
  g.add(boxPart(0.3, 0.05, 0.05, MATS.wood, 0.62, 0.36, 0));
  return g;
}

// Troop barge: broad, flat, crowded with sappers. Bow faces +x.
export function makeBarge() {
  const g = new THREE.Group();
  g.add(
    part(
      hullGeometry(
        [
          [-0.9, -0.45],
          [0.65, -0.45],
          [0.95, -0.2],
          [0.95, 0.2],
          [0.65, 0.45],
          [-0.9, 0.45],
        ],
        0.3,
      ),
      MATS.hullDark,
      0,
      -0.15,
      0,
    ),
  );
  g.add(boxPart(1.6, 0.04, 0.78, MATS.wood, -0.05, 0.16, 0));
  g.add(part(new THREE.CylinderGeometry(0.035, 0.04, 0.95, 6), MATS.woodDark, -0.4, 0.62, 0));
  const s = sail(0.7, 0.5, MATS.sailEnemy);
  s.position.set(-0.4, 0.75, 0);
  g.add(s);
  const ramp = boxPart(0.08, 0.36, 0.6, MATS.wood, 0.9, 0.3, 0);
  ramp.rotation.z = -0.25;
  g.add(ramp);
  const troops = new THREE.Group();
  for (const [x, z] of [
    [0.1, -0.2],
    [0.1, 0.2],
    [0.45, -0.18],
    [0.45, 0.18],
  ]) {
    troops.add(part(new THREE.CylinderGeometry(0.07, 0.08, 0.2, 6), MATS.tunic, x, 0.28, z));
    troops.add(part(new THREE.SphereGeometry(0.065, 8, 6), MATS.iron, x, 0.43, z));
  }
  g.add(troops);
  return { group: g, troops };
}

// Sapper: a foot soldier with a pick. About half a tile tall.
export function makeSapper() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  body.add(boxPart(0.07, 0.16, 0.07, MATS.woodDark, 0, 0.08, -0.05));
  body.add(boxPart(0.07, 0.16, 0.07, MATS.woodDark, 0, 0.08, 0.05));
  body.add(part(new THREE.CylinderGeometry(0.09, 0.11, 0.22, 6), MATS.tunic, 0, 0.27, 0));
  body.add(part(new THREE.SphereGeometry(0.075, 8, 6), MATS.skin, 0, 0.44, 0));
  const helm = part(new THREE.SphereGeometry(0.085, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), MATS.iron, 0, 0.46, 0);
  body.add(helm);
  const pick = new THREE.Group();
  pick.position.set(0.05, 0.3, 0.12);
  pick.add(boxPart(0.03, 0.3, 0.03, MATS.wood, 0, 0.1, 0));
  pick.add(boxPart(0.2, 0.04, 0.04, MATS.iron, 0, 0.25, 0));
  body.add(pick);
  return { group: g, body, pick };
}

export function makeBonusPlot() {
  const g = new THREE.Group();
  g.add(part(new THREE.CylinderGeometry(0.3, 0.36, 0.14, 8), MATS.stone, 0, 0.07, 0));
  const gem = part(new THREE.OctahedronGeometry(0.17), MATS.gold.clone(), 0, 0.55, 0);
  g.add(gem);
  return { group: g, gem };
}

export const projectileGeos = {
  player: new THREE.DodecahedronGeometry(0.17),
  enemy: new THREE.DodecahedronGeometry(0.11),
};
