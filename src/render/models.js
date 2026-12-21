import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { pbr, clonePbr } from './materials.js';
import { keepGeometry, KEEP } from './keep.js';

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
  // Castle stone, for geometry with shading baked into vertex colors.
  masonry: mat(0xf4ead6, { surface: 'stone', vertexColors: true }),
  // Single cut stones, whose joints are modelled rather than painted.
  slab: mat(0xbfae8c, { surface: 'plain', scale: 2.2, normalScale: 1, roughness: 0.95, vertexColors: true }),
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
  gold: mat(0xe8b830, { emissive: 0x7a5200, metalness: 1, roughness: 0.25 }),
  ammo: mat(0xc8c2b8, { surface: 'rock' }),
  enemyAmmo: mat(0x38342f, { surface: 'metal', metalness: 0.6, roughness: 0.6 }),
  window: mat(0x3a2408, { emissive: 0xff9a30, emissiveIntensity: 0.7 }),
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
      const names = ['position', 'normal', 'uv'];
      if (list[0].material.vertexColors) names.push('color');
      const geos = list.map((c) => {
        c.updateMatrix();
        const geo = (c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone()).applyMatrix4(c.matrix);
        for (const name of Object.keys(geo.attributes)) if (!names.includes(name)) geo.deleteAttribute(name);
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

// Keep: 2x2 footprint, centred on the origin, gate facing +z. Geometry is
// shared by every keep (keep.js); materials that change with the holder,
// hovering or ruin are per keep.
export function makeKeep() {
  const g = new THREE.Group();
  const geo = keepGeometry();
  // Pennants, banners and the canopy show who holds the keep (blue when
  // held); the array is still called `roofs` for the view code.
  const roofMat = mat(COLORS.neutralRoof, { surface: 'cloth', side: THREE.DoubleSide, scale: 3 });
  const flagMat = mat(0xe8e2d0, { surface: 'cloth', side: THREE.DoubleSide, scale: 3 });
  const bodyMat = clonePbr(MATS.masonry);
  g.add(part(geo.stone, bodyMat));
  const flat = (geometry, material) => {
    const m = part(geometry, material);
    m.castShadow = false;
    g.add(m);
    return m;
  };
  const windows = flat(geo.glass, MATS.window);
  flat(geo.passage, MATS.slit);
  flat(geo.bars, MATS.iron);
  g.add(part(geo.poles, MATS.woodDark));
  const cloth = part(geo.cloth, roofMat);
  g.add(cloth);
  g.add(part(new THREE.SphereGeometry(0.045, 10, 8), MATS.gold, 0, KEEP.donjonTop + 1.07, 0));
  const flagGeo = new THREE.PlaneGeometry(0.85, 0.46, 12, 4);
  flagGeo.translate(0.425, 0, 0);
  const flag = part(flagGeo, flagMat, 0.02, KEEP.donjonTop + 0.8, 0);
  flag.userData.base = Float32Array.from(flagGeo.attributes.position.array);
  g.add(flag);
  return { group: g, roofs: [cloth, windows], roofMat, flag, flagMat, bodyMat };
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

export function makeBonusPlot() {
  const g = new THREE.Group();
  g.add(part(new THREE.CylinderGeometry(0.3, 0.38, 0.3, 12), MATS.stone, 0, 0.0, 0));
  g.add(part(new THREE.CylinderGeometry(0.2, 0.24, 0.12, 12), MATS.stoneDark, 0, 0.2, 0));
  const gold = clonePbr(MATS.gold);
  gold.roughness = 0.45; // broad sheen; a mirror finish flares as it turns to the sun
  const gem = keepApart(part(new THREE.OctahedronGeometry(0.17), gold, 0, 0.55, 0));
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
