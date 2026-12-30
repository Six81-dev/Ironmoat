import * as THREE from 'three';
import { BlockBuilder } from './blocks.js';
import { uvPbr } from './materials.js';
import { MATS, part, mat } from './models.js';
import { qualityId } from './quality.js';

// Building parts shared by weapons, props and troops: beams whose grain runs
// along their length, turned barrels, wheels, straps and barrels of powder.
// Builders add to a group and return the mesh.

export const TIMBER = {
  oak: uvPbr(0x9a6c42, 'timber', { image: 'timber-beam' }),
  dark: uvPbr(0x6b4629, 'timber', { image: 'timber-beam' }),
  pale: uvPbr(0xb98a58, 'timber', { image: 'timber-beam' }),
};

export const METAL = {
  iron: mat(0x5f5b56, { surface: 'metal', metalness: 0.55, roughness: 0.68 }),
  bronze: mat(0xc08a42, { surface: 'metal', metalness: 0.92, roughness: 0.48 }),
  brass: mat(0xe0b050, { surface: 'metal', metalness: 1, roughness: 0.4 }),
  bore: mat(0x0b0a0a, { roughness: 1 }),
};

// Small fittings are dropped on Low, where they would be under a pixel.
export const fine = () => qualityId() !== 'low';

const GRAIN = 1.25; // texture repeats per world unit
let beamCount = 0;
const beams = new Map();

// A chamfered beam along x, centred, with UVs that follow the grain. Four
// texture offsets are shared around, so neighbours don't match.
function beamGeometry(len, h, d, bevel = Math.min(h, d) * 0.12) {
  const shift = beamCount++ % 4;
  const key = [len, h, d, bevel].map((v) => v.toFixed(3)).join('|') + '|' + shift;
  if (!beams.has(key)) {
    const b = new BlockBuilder().add(len, h, d, 0, -h / 2, 0, { bevel, seg: 9, under: true });
    const geo = b.build({ strength: 0 });
    const { position: p, normal: n, uv } = geo.attributes;
    for (let i = 0; i < p.count; i++) {
      const ends = Math.abs(n.getX(i)) > 0.7;
      const side = Math.abs(n.getY(i)) > 0.7;
      const u = ends ? p.getY(i) * 0.3 : p.getX(i);
      const v = side || ends ? p.getZ(i) : p.getY(i);
      uv.setXY(i, u * GRAIN + shift * 0.27, v * GRAIN + shift * 0.39);
    }
    beams.set(key, geo);
  }
  return beams.get(key);
}

// A beam centred at (x, y, z), len along x.
export function beam(g, len, h, d, x, y, z, material = TIMBER.oak) {
  const m = part(beamGeometry(len, h, d), material, x, y, z);
  g.add(m);
  return m;
}

const X = new THREE.Vector3(1, 0, 0);

// A beam from point a to point b, `h` by `d` in section.
export function strut(g, a, b, h, d = h, material = TIMBER.oak) {
  const from = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(from);
  const len = dir.length();
  const m = part(beamGeometry(len, h, d), material);
  m.position.copy(from).addScaledVector(dir, 0.5);
  dir.normalize();
  // Turn about z where possible, so the section stays upright.
  if (Math.abs(dir.z) < 1e-4) m.rotation.z = Math.atan2(dir.y, dir.x);
  else m.quaternion.setFromUnitVectors(X, dir);
  g.add(m);
  return m;
}

// A flat plate cut to an outline in the xy plane, `depth` thick along z.
export function plate(g, points, depth, x, y, z, material = TIMBER.oak, bevel = 0.012) {
  const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 6 });
  geo.translate(0, 0, -(depth - bevel * 2) / 2);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * GRAIN, uv.getY(i) * GRAIN);
  const m = part(geo, material, x, y, z);
  g.add(m);
  return m;
}

// A lumpy natural stone of radius r. Pair it with a rock material: the `stone`
// surface is coursed masonry and shows brick joints on a boulder.
export const boulder = (r, detail = 1) => {
  const geo = new THREE.IcosahedronGeometry(r, detail);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.92 + 0.12 * Math.sin(p.getX(i) * 31 / r + p.getY(i) * 17 / r + p.getZ(i) * 23 / r);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  geo.computeVertexNormals();
  return geo;
};

// A plain chamfered block of iron (or anything), centred.
export function strap(g, w, h, d, x, y, z, material = METAL.iron) {
  const geo = blockGeometry(w, h, d);
  const m = part(geo, material, x, y, z);
  g.add(m);
  return m;
}

const blocks = new Map();
export function blockGeometry(w, h, d, bevel = Math.min(w, h, d) * 0.16) {
  const key = [w, h, d, bevel].map((v) => v.toFixed(3)).join('|');
  if (!blocks.has(key)) blocks.set(key, new BlockBuilder().add(w, h, d, 0, -h / 2, 0, { bevel, seg: 9, under: true }).build({ strength: 0 }));
  return blocks.get(key);
}

// A shape turned on a lathe about the x axis: profile = [[x, radius], ...].
// Steps in the profile get crisp edges by doubling their points.
export function turned(g, profile, material, x = 0, y = 0, z = 0, seg = 18) {
  const pts = profile.map(([a, r]) => new THREE.Vector2(r, a));
  const geo = new THREE.LatheGeometry(pts, seg);
  geo.rotateZ(-Math.PI / 2);
  const m = part(geo, material, x, y, z);
  g.add(m);
  return m;
}

// A round bar between two points.
export function rod(g, a, b, r, material = METAL.iron, seg = 8) {
  const from = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(from);
  const m = part(new THREE.CylinderGeometry(r, r, dir.length(), seg), material);
  m.position.copy(from).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  g.add(m);
  return m;
}

// Rope wound on a drum along z: a ribbed cylinder.
export function coil(g, r, len, x, y, z, turns = 7) {
  const pts = [new THREE.Vector2(r * 0.6, -len / 2)];
  for (let i = 0; i < turns; i++) {
    const a = -len / 2 + (len * i) / turns;
    const s = len / turns;
    pts.push(new THREE.Vector2(r * 0.88, a + s * 0.06), new THREE.Vector2(r, a + s * 0.5), new THREE.Vector2(r * 0.88, a + s * 0.94));
  }
  pts.push(new THREE.Vector2(r * 0.6, len / 2));
  const geo = new THREE.LatheGeometry(pts, 12);
  geo.rotateX(Math.PI / 2);
  const m = part(geo, MATS.rope, x, y, z);
  g.add(m);
  return m;
}

// Spoked wheel with an iron tyre, axis along z.
export function wheel(g, r, w, x, y, z, { spokes = 10, wood = TIMBER.dark, solid = false } = {}) {
  const at = (m) => {
    m.position.set(x, y, z);
    g.add(m);
  };
  const ring = (r0, r1, width) => {
    const h = width / 2;
    const geo = new THREE.LatheGeometry([[r0, -h], [r1, -h], [r1, -h], [r1, h], [r1, h], [r0, h], [r0, h], [r0, -h]].map(([a, b]) => new THREE.Vector2(a, b)), 20);
    return geo.rotateX(Math.PI / 2);
  };
  if (solid) {
    at(part(new THREE.CylinderGeometry(r * 0.94, r * 0.94, w, 18).rotateX(Math.PI / 2), wood));
  } else {
    at(part(ring(r * 0.76, r * 0.95, w), wood));
    for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2;
      strut(g, [x + Math.cos(a) * r * 0.15, y + Math.sin(a) * r * 0.15, z], [x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8, z], r * 0.11, w * 0.5, wood);
    }
  }
  at(part(ring(r * 0.93, r, w * 1.04), METAL.iron));
  at(part(new THREE.CylinderGeometry(r * 0.2, r * 0.2, w * 1.5, 10).rotateX(Math.PI / 2), wood));
  at(part(new THREE.CylinderGeometry(r * 0.1, r * 0.1, w * 1.75, 8).rotateX(Math.PI / 2), METAL.iron));
}

// A coopered keg standing on y.
export function keg(g, r, h, x, y, z) {
  const pts = [[0, 0], [r * 0.82, 0], [r * 0.82, 0], [r * 0.96, h * 0.28], [r, h * 0.5], [r * 0.96, h * 0.72], [r * 0.82, h], [r * 0.82, h], [r * 0.76, h * 0.96], [0, h * 0.96]];
  const body = part(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 14), TIMBER.pale, x, y, z);
  const uv = body.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * h * GRAIN, uv.getX(i) * r * 6 * GRAIN);
  g.add(body);
  for (const t of [0.16, 0.34, 0.66, 0.84]) {
    const rr = r * (0.84 + 0.17 * Math.sin(t * Math.PI));
    g.add(part(new THREE.CylinderGeometry(rr, rr, h * 0.07, 14, 1, true), METAL.iron, x, y + h * t, z));
  }
}

// A pyramid of round shot.
export function shotPile(g, r, x, y, z) {
  const ball = new THREE.SphereGeometry(r, 10, 7);
  const s = r * 1.02;
  for (const [a, b, c] of [[-s, r, -s], [s, r, -s], [-s, r, s], [s, r, s], [0, r * 2.42, 0]]) g.add(part(ball, METAL.iron, x + a, y + b, z + c));
}

// Rivets along a line, only where they can be seen.
export function rivets(g, a, b, n, r = 0.014, material = METAL.iron) {
  if (!fine()) return;
  const geo = new THREE.SphereGeometry(r, 5, 4);
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    g.add(part(geo, material, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t));
  }
}
