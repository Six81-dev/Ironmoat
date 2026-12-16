import * as THREE from 'three';
import { MATS, makeCatapult, part, boxPart, mat, platform, spokedWheel, keepApart, mergeByMaterial } from './models.js';

// Emplacement models, one per era. Each is a 2x2 footprint centred on the
// origin, with a `turret` group that faces +x and is turned to aim. Every
// factory returns { group, turret, animate(ready, dt, time), kick() }.

const W = {
  steel: mat(0x6f747a, { surface: 'paint', metalness: 0.6, roughness: 0.45 }),
  steelDark: mat(0x3a3d42, { surface: 'metal', metalness: 0.7, roughness: 0.5 }),
  olive: mat(0x56603a, { surface: 'plain', roughness: 0.7 }),
  oliveDark: mat(0x3e4628, { surface: 'plain', roughness: 0.75 }),
  // Aged bronze with a hint of verdigris, as on the painted cannon.
  bronze: mat(0x9a7438, { surface: 'metal', metalness: 0.9, roughness: 0.42 }),
  ironCast: mat(0x2e2f33, { surface: 'metal', metalness: 0.75, roughness: 0.55 }),
  black: mat(0x24242a, { surface: 'metal', metalness: 0.7, roughness: 0.55 }),
  sandbag: mat(0xc4b088, { surface: 'cloth', scale: 3 }),
  warhead: mat(0x8d8f88, { surface: 'paint', clearcoat: 0.3 }),
  stripe: mat(0xc23a2c, { surface: 'paint' }),
  lamp: mat(0x58ff7a, { emissive: 0x2aff60, emissiveIntensity: 2.5 }),
  lampOff: mat(0x553322, { emissive: 0x220000 }),
};

const cyl = (rt, rb, h, seg, material, x, y, z) => part(new THREE.CylinderGeometry(rt, rb, h, Math.max(seg, 14)), material, x, y, z);

function wheel(r, w, material, x, y, z) {
  if (material === MATS.woodDark && r > 0.2) return spokedWheel(r, w, x, y, z);
  const m = cyl(r, r, w, 16, material, x, y, z);
  m.rotation.x = Math.PI / 2;
  return m;
}

function base(material = MATS.stoneDark) {
  const g = new THREE.Group();
  g.add(platform(material));
  const turret = new THREE.Group();
  turret.position.y = 0.2;
  g.add(turret);
  return { g, turret };
}

// Approach a value at a fixed rate.
const toward = (a, b, rate) => a + Math.sign(b - a) * Math.min(Math.abs(b - a), rate);

function catapult() {
  const m = makeCatapult();
  return {
    group: m.group,
    turret: m.turret,
    animate(ready, dt) {
      const target = ready ? 1.15 : -0.35;
      m.arm.rotation.z = toward(m.arm.rotation.z, target, (ready ? 3 : 22) * dt);
      m.stone.visible = ready && m.arm.rotation.z > 1.0;
    },
    kick() {},
  };
}

// Trebuchet: tall A-frame, counterweight arm and sling.
function trebuchet() {
  const { g, turret } = base();
  for (const z of [-0.42, 0.42]) {
    turret.add(boxPart(1.5, 0.12, 0.12, MATS.wood, 0, 0.08, z));
    const a = boxPart(0.1, 1.5, 0.1, MATS.wood, -0.25, 0.75, z);
    a.rotation.z = -0.32;
    turret.add(a);
    const b = boxPart(0.1, 1.5, 0.1, MATS.wood, 0.25, 0.75, z);
    b.rotation.z = 0.32;
    turret.add(b);
  }
  for (const x of [-0.65, 0.65]) turret.add(boxPart(0.12, 0.12, 0.96, MATS.woodDark, x, 0.08, 0));
  // Iron straps where the A-frames meet the base and the axle.
  for (const z of [-0.42, 0.42]) {
    for (const x of [-0.48, 0.48]) turret.add(boxPart(0.18, 0.16, 0.15, MATS.iron, x, 0.1, z));
    turret.add(boxPart(0.2, 0.14, 0.15, MATS.iron, 0, 1.38, z));
  }
  const axle = cyl(0.05, 0.05, 1.0, 6, MATS.iron, 0, 1.42, 0);
  axle.rotation.x = Math.PI / 2;
  turret.add(axle);

  const arm = new THREE.Group();
  arm.position.set(0, 1.42, 0);
  arm.add(boxPart(0.08, 1.8, 0.08, MATS.woodDark, 0, 0.45, 0)); // long end up (+y)
  const weight = boxPart(0.36, 0.34, 0.4, MATS.stoneDark, 0, -0.6, 0);
  arm.add(weight);
  arm.add(boxPart(0.03, 0.25, 0.03, MATS.rope, 0, 1.45, 0));
  const stone = keepApart(part(new THREE.DodecahedronGeometry(0.13, 1), MATS.ammo, 0, 1.3, 0));
  arm.add(stone);
  turret.add(arm);
  arm.rotation.z = 1.9;
  return {
    group: g,
    turret,
    animate(ready, dt) {
      // Cocked: long end down at the back. Fired: swung over the top.
      const target = ready ? 1.9 : -0.7;
      arm.rotation.z = toward(arm.rotation.z, target, (ready ? 1.6 : 9) * dt);
      stone.visible = ready && arm.rotation.z > 1.7;
    },
    kick() {},
  };
}

// Cannon on a wooden carriage; the barrel recoils on firing.
function cannon() {
  const { g, turret } = base();
  for (const z of [-0.3, 0.3]) {
    turret.add(boxPart(1.0, 0.36, 0.1, MATS.wood, -0.05, 0.3, z));
    for (const x of [-0.35, 0.25]) turret.add(boxPart(0.05, 0.38, 0.12, MATS.iron, x, 0.3, z));
    turret.add(wheel(0.3, 0.1, MATS.woodDark, 0.25, 0.3, z * 1.45));
    turret.add(wheel(0.24, 0.1, MATS.woodDark, -0.4, 0.24, z * 1.45));
  }
  turret.add(boxPart(1.0, 0.1, 0.5, MATS.woodDark, -0.05, 0.15, 0));
  const barrel = new THREE.Group();
  barrel.position.set(0, 0.55, 0);
  const tube = cyl(0.11, 0.15, 1.2, 12, W.bronze, 0.2, 0, 0);
  tube.rotation.z = -Math.PI / 2;
  barrel.add(tube);
  const muzzle = cyl(0.14, 0.14, 0.1, 12, W.bronze, 0.78, 0, 0);
  muzzle.rotation.z = -Math.PI / 2;
  barrel.add(muzzle);
  for (const x of [-0.15, 0.3]) {
    const ring = cyl(0.16 - x * 0.06, 0.16 - x * 0.06, 0.05, 12, W.bronze, x, 0, 0);
    ring.rotation.z = -Math.PI / 2;
    barrel.add(ring);
  }
  barrel.add(part(new THREE.SphereGeometry(0.12, 8, 6), W.bronze, -0.42, 0, 0));
  barrel.rotation.z = 0.12;
  turret.add(barrel);
  // A small pile of shot beside the gun.
  for (const [x, z] of [
    [-0.6, 0.62],
    [-0.45, 0.66],
    [-0.52, 0.52],
  ])
    g.add(part(new THREE.SphereGeometry(0.08, 8, 6), MATS.iron, x, 0.28, z));
  let recoil = 0;
  return {
    group: g,
    turret,
    animate(ready, dt) {
      recoil = Math.max(0, recoil - dt * (ready ? 2 : 0.8));
      barrel.position.x = -recoil * 0.35;
    },
    kick() {
      recoil = 1;
    },
  };
}

// Mortar: a squat cast-iron tube in a heavy bed, pointing steeply up.
function mortar() {
  const { g, turret } = base();
  g.children[0].children[0].material = MATS.stone;
  for (const [x, z] of [
    [-0.75, -0.75],
    [0.75, -0.75],
    [-0.75, 0.75],
    [0.75, 0.75],
    [0, -0.8],
    [0, 0.8],
    [-0.8, 0],
  ])
    g.add(boxPart(0.32, 0.18, 0.22, W.sandbag, x, 0.29, z));
  turret.add(boxPart(0.8, 0.22, 0.7, MATS.woodDark, 0, 0.11, 0));
  for (const z of [-0.26, 0.26]) turret.add(boxPart(0.5, 0.36, 0.08, MATS.wood, 0, 0.36, z));
  const barrel = new THREE.Group();
  barrel.position.set(0, 0.42, 0);
  const tube = cyl(0.24, 0.27, 0.62, 14, W.ironCast, 0, 0.26, 0);
  barrel.add(tube);
  barrel.add(cyl(0.29, 0.29, 0.08, 14, W.ironCast, 0, 0.56, 0));
  barrel.add(cyl(0.17, 0.17, 0.02, 14, W.black, 0, 0.605, 0));
  const trunnion = cyl(0.06, 0.06, 0.62, 8, MATS.iron, 0, 0, 0);
  trunnion.rotation.x = Math.PI / 2;
  barrel.add(trunnion);
  barrel.rotation.z = -0.5; // tilt the mouth toward +x
  turret.add(barrel);
  const bomb = keepApart(part(new THREE.SphereGeometry(0.14, 14, 10), W.black, -0.55, 0.36, 0.45));
  g.add(bomb);
  let recoil = 0;
  return {
    group: g,
    turret,
    animate(ready, dt) {
      recoil = Math.max(0, recoil - dt * 1.5);
      barrel.position.y = 0.42 - recoil * 0.12;
      bomb.visible = ready;
    },
    kick() {
      recoil = 1;
    },
  };
}

// Field gun: shielded, long barrel, spoked wheels and a split trail.
function artillery() {
  const { g, turret } = base();
  for (const z of [-0.45, 0.45]) {
    turret.add(wheel(0.36, 0.08, MATS.woodDark, 0.1, 0.36, z));
    turret.add(wheel(0.1, 0.12, W.steelDark, 0.1, 0.36, z));
  }
  const axle = cyl(0.04, 0.04, 0.95, 6, W.steelDark, 0.1, 0.36, 0);
  axle.rotation.x = Math.PI / 2;
  turret.add(axle);
  for (const z of [-0.18, 0.18]) {
    const trail = boxPart(1.0, 0.08, 0.08, W.steelDark, -0.45, 0.22, z * 1.6);
    trail.rotation.z = 0.22;
    trail.rotation.y = z > 0 ? -0.2 : 0.2;
    turret.add(trail);
  }
  const shield = boxPart(0.05, 0.5, 0.82, W.steel, 0.28, 0.66, 0);
  turret.add(shield);
  const barrel = new THREE.Group();
  barrel.position.set(0.05, 0.56, 0);
  barrel.add(boxPart(0.5, 0.18, 0.2, W.steelDark, 0, 0, 0));
  const tube = cyl(0.06, 0.075, 1.25, 10, W.steel, 0.75, 0.02, 0);
  tube.rotation.z = -Math.PI / 2;
  barrel.add(tube);
  barrel.rotation.z = 0.1;
  turret.add(barrel);
  let recoil = 0;
  return {
    group: g,
    turret,
    animate(ready, dt) {
      recoil = Math.max(0, recoil - dt * 4);
      barrel.position.x = 0.05 - recoil * 0.28;
    },
    kick() {
      recoil = 1;
    },
  };
}

// Missile launcher: a tracked base with a four-cell box launcher.
function missile() {
  const { g, turret } = base();
  for (const z of [-0.6, 0.6]) {
    g.add(boxPart(1.7, 0.22, 0.3, W.black, 0, 0.31, z));
    for (const x of [-0.6, -0.2, 0.2, 0.6]) g.add(wheel(0.1, 0.32, W.steelDark, x, 0.3, z));
  }
  g.add(boxPart(1.5, 0.22, 1.0, W.olive, 0, 0.43, 0));
  turret.position.y = 0.54;
  turret.add(cyl(0.32, 0.36, 0.14, 10, W.oliveDark, 0, 0.07, 0));
  turret.add(boxPart(0.3, 0.22, 0.28, W.oliveDark, 0.45, 0.2, 0.32)); // cab
  const pod = new THREE.Group();
  pod.position.set(-0.1, 0.28, 0);
  pod.add(boxPart(1.05, 0.42, 0.5, W.olive, 0.1, 0.21, 0));
  const noses = [];
  for (const [y, z] of [
    [0.11, -0.12],
    [0.11, 0.12],
    [0.31, -0.12],
    [0.31, 0.12],
  ]) {
    pod.add(boxPart(0.02, 0.17, 0.2, W.black, 0.635, y, z));
    const nose = keepApart(cyl(0, 0.07, 0.16, 8, W.warhead, 0.7, y, z));
    nose.rotation.z = -Math.PI / 2;
    pod.add(nose);
    noses.push(nose);
  }
  pod.rotation.z = 0.45;
  turret.add(pod);
  const lamp = keepApart(part(new THREE.SphereGeometry(0.045, 8, 6), W.lamp, 0.45, 0.35, 0.32));
  turret.add(lamp);
  let fired = 0;
  return {
    group: g,
    turret,
    animate(ready, dt) {
      fired = Math.max(0, fired - dt * 3);
      pod.rotation.z = 0.45 + fired * 0.08;
      for (const n of noses) n.visible = ready;
      lamp.material = ready ? W.lamp : W.lampOff;
    },
    kick() {
      fired = 1;
    },
  };
}

const FACTORIES = { catapult, trebuchet, cannon, mortar, artillery, missile };

export function makeWeapon(kind) {
  const w = (FACTORIES[kind] || catapult)();
  mergeByMaterial(w.group);
  return w;
}

// ---- projectiles ---------------------------------------------------------

// Elongated shapes are built along +z so they can be pointed with lookAt.
function along(geo) {
  geo.rotateX(Math.PI / 2);
  return geo;
}

function shellGeometry(r, len) {
  const body = along(new THREE.CylinderGeometry(r, r, len, 8));
  return body;
}

const PMATS = {
  fire: mat(0xff7a1a, { emissive: 0xff6a10, emissiveIntensity: 4 }),
  missile: mat(0xe4e0d6, { surface: 'paint', clearcoat: 0.6 }),
  shell: mat(0xc09a40, { surface: 'metal', metalness: 1, roughness: 0.3 }),
};

// Returns a mesh (or group) for a projectile of the given kind.
export function makeProjectile(kind, owner) {
  if (owner === 'enemy') {
    if (kind === 'fire') return part(new THREE.IcosahedronGeometry(0.15, 0), PMATS.fire);
    return part(new THREE.DodecahedronGeometry(0.11), MATS.enemyAmmo);
  }
  switch (kind) {
    case 'trebuchet':
      return part(new THREE.DodecahedronGeometry(0.26), MATS.stoneDark);
    case 'cannon':
      return part(new THREE.SphereGeometry(0.12, 10, 8), MATS.iron);
    case 'mortar':
      return part(new THREE.SphereGeometry(0.17, 10, 8), W.black);
    case 'artillery': {
      const g = new THREE.Group();
      g.add(part(shellGeometry(0.06, 0.26), PMATS.shell));
      const tip = part(along(new THREE.ConeGeometry(0.06, 0.12, 8)), MATS.iron, 0, 0, 0.19);
      g.add(tip);
      g.userData.pointed = true;
      return g;
    }
    case 'missile': {
      const g = new THREE.Group();
      g.add(part(shellGeometry(0.07, 0.6), PMATS.missile));
      g.add(part(along(new THREE.ConeGeometry(0.07, 0.18, 8)), W.stripe, 0, 0, 0.39));
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2;
        const fin = boxPart(0.02, 0.16, 0.14, W.steelDark, Math.cos(a) * 0.1, Math.sin(a) * 0.1, -0.24);
        fin.rotation.z = a - Math.PI / 2;
        g.add(fin);
      }
      g.userData.pointed = true;
      g.userData.trail = true;
      return g;
    }
    default:
      return part(new THREE.DodecahedronGeometry(0.17), MATS.ammo);
  }
}
