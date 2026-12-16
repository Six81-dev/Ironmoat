import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { pbr, clonePbr } from './materials.js';

// Every model in Ironmoat is built here from primitives, with PBR materials
// painted in code. No model or image files.

export const COLORS = {
  player: 0x2f63d0,
  playerLight: 0x6f9bff,
  enemy: 0xa8322a,
  neutralRoof: 0xa59a86, // keep pennants when the keep is not held
  rock: 0x85817a,
};

// mat(color, { surface, ...materialOptions }): a PBR material. Surfaces are
// stone, rock, wood, metal, paint, cloth, shingle or plain (the default).
export const mat = (color, opts = {}) => pbr(color, opts);

// Wood albedo is already brown, so tint wood by the ratio of a target color
// to the texture's average to land near that color.
const WOOD_AVG = [0x93 / 255, 0x63 / 255, 0x3b / 255];
export function woodTint(hex) {
  const c = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v, i) => Math.min(255, Math.round((v / 255 / WOOD_AVG[i]) * 255)));
  return (c[0] << 16) | (c[1] << 8) | c[2];
}

export const MATS = {
  // Weathered grey-ochre stone and dark, iron-strapped timber, matching the
  // painted art (public/art).
  stone: mat(0xd9d0bf, { surface: 'stone' }),
  stoneDark: mat(0xaba393, { surface: 'stone' }),
  rock: mat(0xffffff, { surface: 'rock', roughness: 0.95 }),
  wood: mat(woodTint(0x7a5636), { surface: 'wood' }),
  woodDark: mat(woodTint(0x553a28), { surface: 'wood' }),
  rope: mat(0xc9b083, { surface: 'cloth', scale: 4 }),
  hull: mat(woodTint(0x553520), { surface: 'wood' }),
  hullDark: mat(woodTint(0x3a2414), { surface: 'wood' }),
  sailEnemy: mat(0xb8392e, { surface: 'cloth', side: THREE.DoubleSide, sheen: 0.6, sheenRoughness: 0.8, sheenColor: 0xffffff }),
  iron: mat(0x4a4a50, { surface: 'metal', metalness: 0.85, roughness: 0.5 }),
  skin: mat(0xd9a77c, { roughness: 0.7 }),
  tunic: mat(0xa02a22, { surface: 'cloth', scale: 3 }),
  leather: mat(0x6a4a2e, { surface: 'plain', roughness: 0.75 }),
  door: mat(woodTint(0x4b3424), { surface: 'wood' }),
  gold: mat(0xe8b830, { emissive: 0x7a5200, metalness: 1, roughness: 0.25 }),
  ammo: mat(0xc8c2b8, { surface: 'rock' }),
  enemyAmmo: mat(0x38342f, { surface: 'metal', metalness: 0.6, roughness: 0.6 }),
  slit: mat(0x141210, { roughness: 1 }),
};

export function part(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// Rounded boxes soften every silhouette; geometry is shared by size.
const boxCache = new Map();
export function roundedBox(w, h, d, radius) {
  const r = radius ?? Math.min(w, h, d) * 0.14;
  const key = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${r.toFixed(3)}`;
  if (!boxCache.has(key)) boxCache.set(key, new RoundedBoxGeometry(w, h, d, 1, r));
  return boxCache.get(key);
}

export const boxPart = (w, h, d, material, x, y, z) => part(roundedBox(w, h, d), material, x, y, z);

// Marks a mesh that is animated, swapped or toggled on its own, so
// mergeByMaterial leaves it alone.
export function keepApart(mesh) {
  mesh.userData.keep = true;
  return mesh;
}

// Cuts draw calls: inside every group, meshes that share a material are baked
// into one mesh. Groups keep their transforms, so animated sub-assemblies
// (arms, barrels, turrets) still move as before.
export function mergeByMaterial(root) {
  const groups = [];
  root.traverse((o) => {
    if (o.isGroup || o === root) groups.push(o);
  });
  for (const g of groups) {
    const buckets = new Map();
    for (const c of g.children) {
      if (!c.isMesh || c.isInstancedMesh || c.userData.keep || c.children.length) continue;
      const k = c.material.uuid;
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(c);
    }
    for (const list of buckets.values()) {
      if (list.length < 2) continue;
      const geos = list.map((c) => {
        c.updateMatrix();
        const geo = (c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone()).applyMatrix4(c.matrix);
        for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
        geo.clearGroups();
        return geo;
      });
      const merged = mergeGeometries(geos);
      if (!merged) continue;
      const m = new THREE.Mesh(merged, list[0].material);
      m.castShadow = list.some((c) => c.castShadow);
      m.receiveShadow = true;
      for (const c of list) g.remove(c);
      g.add(m);
    }
  }
  return root;
}

function rbox(w, h, d, x, y, z, r) {
  const g = new RoundedBoxGeometry(w, h, d, 1, r ?? Math.min(w, h, d) * 0.14);
  g.translate(x, y, z);
  return g;
}

// Wall unit: a 1x1 stone section with a foundation that runs below grade
// (the ground undulates), a walkway lip and four merlons. One geometry, for
// instancing.
export function wallGeometry() {
  const parts = [
    rbox(1.0, 0.5, 1.0, 0, -0.12, 0, 0.04),
    rbox(0.94, 0.56, 0.94, 0, 0.32, 0, 0.06),
    rbox(1.0, 0.07, 1.0, 0, 0.6, 0, 0.03),
  ];
  for (const [x, z] of [
    [-0.33, -0.33],
    [0.33, -0.33],
    [-0.33, 0.33],
    [0.33, 0.33],
  ]) {
    parts.push(rbox(0.27, 0.24, 0.27, x, 0.75, z, 0.045));
  }
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

// Keep: 2x2 footprint, centred on the origin.
export function makeKeep() {
  const g = new THREE.Group();
  // Pennants on the corner towers show who holds the keep (blue when held);
  // the array is still called `roofs` for the view code.
  const roofMat = mat(COLORS.neutralRoof, { surface: 'cloth', side: THREE.DoubleSide, scale: 3 });
  const flagMat = mat(0xe8e2d0, { surface: 'cloth', side: THREE.DoubleSide, scale: 3 });
  const bodyMat = clonePbr(MATS.stone);
  g.add(part(roundedBox(1.7, 1.25, 1.7, 0.05), bodyMat, 0, 0.38, 0));
  // Square corner towers with a corbelled parapet and merlons, as in the art.
  const towerGeo = roundedBox(0.62, 1.75, 0.62, 0.04);
  const capGeo = roundedBox(0.74, 0.14, 0.74, 0.03);
  const merlonGeo = roundedBox(0.17, 0.2, 0.17, 0.025);
  const poleGeo = new THREE.CylinderGeometry(0.016, 0.02, 0.62, 6);
  const pennantGeo = new THREE.BufferGeometry();
  pennantGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.13, 0, 0, -0.13, 0, 0.46, 0, 0], 3));
  pennantGeo.computeVertexNormals();
  const corners = [
    [-0.72, -0.72],
    [0.72, -0.72],
    [-0.72, 0.72],
    [0.72, 0.72],
  ];
  for (const [x, z] of corners) {
    g.add(part(towerGeo, bodyMat, x, 0.62, z));
    g.add(part(capGeo, bodyMat, x, 1.5, z));
    for (const [mx, mz] of [
      [-0.25, -0.25],
      [0.25, -0.25],
      [-0.25, 0.25],
      [0.25, 0.25],
      [0, -0.25],
      [0, 0.25],
      [-0.25, 0],
      [0.25, 0],
    ])
      g.add(part(merlonGeo, bodyMat, x + mx, 1.66, z + mz));
    g.add(part(poleGeo, MATS.woodDark, x, 1.85, z));
    const pen = part(pennantGeo, roofMat, x + 0.01, 2.04, z);
    pen.rotation.y = Math.atan2(z, -x) * 0.25 - 0.3;
    g.add(pen);
    // Arrow slits facing outward.
    const sx = Math.sign(x);
    const sz = Math.sign(z);
    g.add(boxPart(0.04, 0.2, 0.06, MATS.slit, x + sx * 0.32, 1.0, z));
    g.add(boxPart(0.06, 0.2, 0.04, MATS.slit, x, 1.0, z + sz * 0.32));
  }
  // Curtain-wall merlons around the roof of the main block.
  for (let k = 0; k < 4; k++) {
    for (const t of [-0.3, 0, 0.3]) {
      const along = k < 2;
      const sgn = k % 2 ? 1 : -1;
      g.add(boxPart(0.18, 0.16, 0.18, bodyMat, along ? t : sgn * 0.76, 1.08, along ? sgn * 0.76 : t));
    }
  }
  // Central donjon.
  g.add(part(roundedBox(0.9, 2.0, 0.9, 0.05), bodyMat, 0, 1.0, 0));
  for (const [x, z] of [
    [-0.33, -0.33],
    [0.33, -0.33],
    [-0.33, 0.33],
    [0.33, 0.33],
    [0, -0.33],
    [0, 0.33],
    [-0.33, 0],
    [0.33, 0],
  ]) {
    g.add(boxPart(0.18, 0.2, 0.18, bodyMat, x, 2.08, z));
  }
  for (const [x, z] of [
    [0.46, 0],
    [-0.46, 0],
    [0, 0.46],
    [0, -0.46],
  ]) {
    g.add(boxPart(Math.abs(x) > 0 ? 0.04 : 0.08, 0.22, Math.abs(z) > 0 ? 0.04 : 0.08, MATS.slit, x, 1.55, z));
  }
  // Gatehouse: timber door with iron bands under a stone arch.
  g.add(boxPart(0.5, 0.6, 0.1, bodyMat, 0, 0.3, 0.86));
  g.add(boxPart(0.32, 0.46, 0.06, MATS.door, 0, 0.23, 0.9));
  for (const y of [0.1, 0.32]) g.add(boxPart(0.34, 0.035, 0.03, MATS.iron, 0, y, 0.94));
  const pole = part(new THREE.CylinderGeometry(0.022, 0.026, 0.95, 8), MATS.woodDark, 0, 2.6, 0);
  g.add(pole);
  g.add(part(new THREE.SphereGeometry(0.04, 10, 8), MATS.gold, 0, 3.09, 0));
  const flagGeo = new THREE.PlaneGeometry(0.6, 0.34, 10, 3);
  flagGeo.translate(0.3, 0, 0);
  const flag = keepApart(part(flagGeo, flagMat, 0.02, 2.88, 0));
  flag.userData.base = Float32Array.from(flagGeo.attributes.position.array);
  g.add(flag);
  mergeByMaterial(g);
  return { group: g, roofs: g.children.filter((c) => c.material === roofMat), roofMat, flag, flagMat, bodyMat };
}

// Ripples a flag or banner mesh made by makeKeep (or any PlaneGeometry whose
// base positions are stored in userData.base). Displaces along z.
export function waveFlag(mesh, time, phase = 0, amp = 0.05) {
  const base = mesh.userData.base;
  const pos = mesh.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = base[i * 3];
    pos.array[i * 3 + 2] = Math.sin(x * 9 - time * 6 + phase) * amp * x * 2.2;
  }
  pos.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

// Catapult emplacement: 2x2 footprint, faces +x. `arm` pivots about z.
export function makeCatapult() {
  const g = new THREE.Group();
  g.add(platform());
  const turret = new THREE.Group();
  turret.position.y = 0.2;
  g.add(turret);
  for (const z of [-0.36, 0.36]) {
    turret.add(boxPart(1.4, 0.13, 0.13, MATS.wood, 0, 0.2, z));
    turret.add(boxPart(0.13, 0.62, 0.13, MATS.wood, 0.15, 0.55, z));
    // Iron straps at the joints.
    for (const y of [0.3, 0.78]) turret.add(boxPart(0.16, 0.045, 0.16, MATS.iron, 0.15, y, z));
    for (const x of [-0.6, 0.6]) turret.add(boxPart(0.16, 0.16, 0.045, MATS.iron, x, 0.2, z));
    const brace = boxPart(0.09, 0.5, 0.09, MATS.wood, 0.38, 0.45, z);
    brace.rotation.z = 0.6;
    turret.add(brace);
    for (const x of [-0.55, 0.55]) turret.add(spokedWheel(0.19, 0.08, x, 0.19, z * 1.27));
  }
  for (const x of [-0.6, 0.6]) turret.add(boxPart(0.13, 0.13, 0.85, MATS.wood, x, 0.2, 0));
  turret.add(boxPart(0.13, 0.13, 0.85, MATS.woodDark, 0.15, 0.86, 0)); // stop beam
  turret.add(boxPart(0.14, 0.16, 0.12, MATS.leather, 0.15, 0.78, 0)); // padding
  const bundle = part(new THREE.CylinderGeometry(0.1, 0.1, 0.75, 12), MATS.rope, -0.2, 0.28, 0); // torsion bundle
  bundle.rotation.x = Math.PI / 2;
  turret.add(bundle);
  for (const z of [-0.3, 0.3]) {
    const ring = part(new THREE.TorusGeometry(0.11, 0.025, 6, 14), MATS.iron, -0.2, 0.28, z);
    turret.add(ring);
  }

  const arm = new THREE.Group();
  arm.position.set(-0.2, 0.28, 0);
  arm.add(boxPart(0.09, 1.05, 0.09, MATS.wood, 0, 0.52, 0));
  const cup = part(new THREE.SphereGeometry(0.15, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), MATS.woodDark, 0, 1.12, 0);
  arm.add(cup);
  const stone = keepApart(part(new THREE.DodecahedronGeometry(0.1, 1), MATS.ammo, 0, 1.13, 0));
  arm.add(stone);
  turret.add(arm);
  arm.rotation.z = 1.15;
  return { group: g, turret, arm, stone };
}

// Stone platform shared by emplacements: dressed slabs on a sunk footing.
export function platform(material = MATS.stone) {
  const g = new THREE.Group();
  g.add(part(roundedBox(1.92, 0.4, 1.92, 0.05), material, 0, 0.0, 0));
  return g;
}

export function spokedWheel(r, w, x, y, z, material = MATS.woodDark) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const rim = part(new THREE.TorusGeometry(r * 0.88, r * 0.13, 6, 16), material);
  rim.scale.z = w / (r * 0.26);
  g.add(rim);
  g.add(part(new THREE.CylinderGeometry(r * 0.22, r * 0.22, w * 1.2, 10), MATS.iron).rotateX(Math.PI / 2));
  for (let k = 0; k < 6; k++) {
    const s = part(roundedBox(r * 0.12, r * 1.7, w * 0.5, 0.01), material);
    s.rotation.z = (k * Math.PI) / 6;
    g.add(s);
  }
  return g;
}

export function hullGeometry(points, depth) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const bevel = Math.min(0.05, depth * 0.15);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 });
  geo.translate(0, 0, bevel);
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export function sail(width, height, material) {
  const geo = new THREE.PlaneGeometry(width, height, 6, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const bulge = 0.14 * (1 - (2 * x) / width) * (1 + (2 * x) / width) * (0.8 + 0.2 * (1 - (2 * y) / height));
    pos.setZ(i, bulge);
  }
  geo.computeVertexNormals();
  geo.rotateY(Math.PI / 2);
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  return m;
}

// Sapper: a foot soldier with a pick. About half a tile tall.
export function makeSapper() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  body.add(boxPart(0.07, 0.16, 0.07, MATS.leather, 0, 0.08, -0.05));
  body.add(boxPart(0.07, 0.16, 0.07, MATS.leather, 0, 0.08, 0.05));
  body.add(part(new THREE.CylinderGeometry(0.085, 0.11, 0.22, 10), MATS.tunic, 0, 0.27, 0));
  body.add(part(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 10), MATS.leather, 0, 0.2, 0)); // belt
  body.add(part(new THREE.SphereGeometry(0.072, 12, 10), MATS.skin, 0, 0.44, 0));
  const helm = part(new THREE.SphereGeometry(0.084, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), MATS.iron, 0, 0.46, 0);
  body.add(helm);
  body.add(part(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 12), MATS.iron, 0, 0.46, 0)); // brim
  const pick = new THREE.Group();
  pick.position.set(0.05, 0.3, 0.12);
  pick.add(boxPart(0.03, 0.3, 0.03, MATS.wood, 0, 0.1, 0));
  pick.add(boxPart(0.2, 0.04, 0.04, MATS.iron, 0, 0.25, 0));
  body.add(pick);
  mergeByMaterial(g);
  return { group: g, body, pick };
}

export function makeBonusPlot() {
  const g = new THREE.Group();
  g.add(part(new THREE.CylinderGeometry(0.3, 0.38, 0.3, 12), MATS.stone, 0, 0.0, 0));
  g.add(part(new THREE.CylinderGeometry(0.2, 0.24, 0.12, 12), MATS.stoneDark, 0, 0.2, 0));
  const gem = keepApart(part(new THREE.OctahedronGeometry(0.17), clonePbr(MATS.gold), 0, 0.55, 0));
  g.add(gem);
  return { group: g, gem };
}

// ---- scenery ----------------------------------------------------------------

// A lumpy boulder: a subdivided icosahedron pushed around by a seeded hash.
export function boulderGeometry(seed) {
  const geo = new THREE.IcosahedronGeometry(0.5, 1);
  const p = geo.attributes.position;
  const h = (i) => {
    const s = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  // Displace shared vertices consistently by keying on position.
  const disp = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!disp.has(key)) disp.set(key, 0.78 + h(disp.size) * 0.4);
    const k = disp.get(key);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.75, p.getZ(i) * k);
  }
  geo.computeVertexNormals();
  return geo;
}

// Trees for the land beyond the play area: a pine and a broadleaf.
export function treeGeometries() {
  const trunk = new THREE.CylinderGeometry(0.06, 0.09, 0.6, 5, 1, true);
  trunk.translate(0, 0.3, 0);
  const pine = mergeGeometries([
    new THREE.ConeGeometry(0.45, 0.8, 7, 1, true).translate(0, 0.75, 0),
    new THREE.ConeGeometry(0.36, 0.7, 7, 1, true).translate(0, 1.1, 0),
    new THREE.ConeGeometry(0.25, 0.55, 7).translate(0, 1.42, 0),
  ]);
  const leafy = mergeGeometries([
    new THREE.IcosahedronGeometry(0.45, 0).translate(0, 0.95, 0),
    new THREE.IcosahedronGeometry(0.32, 0).translate(0.22, 1.2, 0.1),
    new THREE.IcosahedronGeometry(0.3, 0).translate(-0.2, 1.15, -0.12),
  ]);
  return { trunk, pine, leafy };
}
