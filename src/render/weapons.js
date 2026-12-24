import { makePowerShot } from './powers.js';
import * as THREE from 'three';
import { MATS, part, boxPart, mat, keepApart, mergeByMaterial } from './models.js';
import { BlockBuilder } from './blocks.js';
import { TIMBER, METAL, beam, strut, plate, strap, turned, rod, coil, wheel, keg, shotPile, rivets, blockGeometry, fine } from './parts.js';
import { firstOf } from '../upgrades.js';

// Emplacement models, one per era. Each is a 2x2 footprint centred on the
// origin, with a `turret` group that faces +x and is turned to aim. The sea
// lies toward -z, so props stand on the +z side, clear of the weapon.
//
// A kind has a build(group, turret) that assembles the model, run once, and a
// rig(find) that animates one copy of it, looking up named parts.

const W = {
  steel: mat(0x7d837c, { surface: 'paint', metalness: 0.45, roughness: 0.55 }),
  steelDark: mat(0x55564f, { surface: 'metal', metalness: 0.5, roughness: 0.55 }),
  olive: mat(0x8f9562, { surface: 'paint', roughness: 0.75 }),
  oliveDark: mat(0x6b7249, { surface: 'paint', roughness: 0.8 }),
  ironCast: mat(0x5a5651, { surface: 'metal', metalness: 0.6, roughness: 0.62 }),
  track: mat(0x46423c, { surface: 'metal', metalness: 0.5, roughness: 0.8 }),
  black: mat(0x35332f, { surface: 'metal', metalness: 0.5, roughness: 0.55 }),
  sandbag: mat(0xc9b68e, { surface: 'cloth', scale: 3 }),
  warhead: mat(0xe6e3d8, { surface: 'paint', roughness: 0.6 }),
  stripe: mat(0xc23a2c, { surface: 'paint' }),
  lamp: mat(0x58ff7a, { emissive: 0x2aff60, emissiveIntensity: 2.5 }),
  lampOff: mat(0x553322, { emissive: 0x220000 }),
};

const TOP = 0.2; // platform height

// ---- platform ------------------------------------------------------------

// Uneven flagstones on a footing, with a broken corner of old wall on the
// landward side. Crease shading includes the shadow under the weapon.
let platformGeo = null;
function platformGeometry() {
  if (platformGeo) return platformGeo;
  const b = new BlockBuilder();
  const rnd = (i) => {
    const v = Math.sin(i * 91.7 + 4.1) * 43758.5453;
    return v - Math.floor(v);
  };
  b.add(1.84, 0.34, 1.84, 0, -0.2, 0, { bevel: 0.02, seg: 0.5, tint: [0.72, 0.7, 0.66] });
  const rows = [0.46, 0.5, 0.44, 0.5];
  let z = -0.95;
  let n = 0;
  rows.forEach((d, r) => {
    let x = -0.95;
    const cuts = r % 2 ? [0.42, 0.56, 0.5, 0.42] : [0.56, 0.44, 0.5, 0.4];
    for (const w of cuts) {
      const k = rnd(++n);
      const t = 0.88 + k * 0.24;
      b.add(w - 0.025, 0.3, d - 0.025, x + w / 2, -0.12 + (k - 0.5) * 0.022, z + d / 2, { bevel: 0.026, seg: 0.25, tint: [t, t * 0.985, t * 0.95] });
      x += w;
    }
    z += d;
  });
  const wall = [[0.42, 0.14, 0.66, 0.86, 0], [0.36, 0.13, 0.74, 0.86, 0.14], [0.17, 0.11, 0.84, 0.86, 0.27], [0.3, 0.14, 0.84, 0.6, 0, 1], [0.2, 0.12, 0.84, 0.68, 0.14, 1]];
  for (const [l, h, x, zz, y, turn] of wall) b.add(turn ? 0.18 : l, h, turn ? l : 0.18, x, TOP - 0.01 + y, zz, { bevel: 0.025, tint: [1.08, 1.05, 1] });
  platformGeo = b.build({ extra: [[-0.5, TOP + 0.05, -0.42, 0.5, TOP + 0.5, 0.42]], reach: 0.5 });
  return platformGeo;
}

// ---- helpers -------------------------------------------------------------

// Approach a value at a fixed rate.
const toward = (a, b, rate) => a + Math.sign(b - a) * Math.min(Math.abs(b - a), rate);

const named = (o, name) => {
  o.name = name;
  return o;
};

function group(parent, name, x = 0, y = 0, z = 0) {
  const g = named(new THREE.Group(), name);
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

// A decaying jolt: the frame rocks back on firing and settles.
function jolt(node, amount) {
  let k = 0;
  let t = 0;
  return {
    hit() {
      k = 1;
      t = 0;
    },
    step(dt) {
      if (k <= 0) return;
      t += dt;
      k = Math.max(0, k - dt * 1.8);
      node.rotation.z = Math.sin(t * 26) * amount * k * k;
    },
  };
}

const boulder = (r) => {
  const geo = new THREE.IcosahedronGeometry(r, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.92 + 0.12 * Math.sin(p.getX(i) * 31 / r + p.getY(i) * 17 / r + p.getZ(i) * 23 / r);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  geo.computeVertexNormals();
  return geo;
};

// ---- I: catapult ---------------------------------------------------------

const catapult = {
  build(g, t) {
    const wd = TIMBER.oak;
    for (const z of [-0.38, 0.38]) {
      beam(t, 1.56, 0.15, 0.15, 0, 0.24, z, wd);
      // Upright with a brace either side.
      strut(t, [0.18, 0.28, z], [0.18, 1.0, z], 0.15, 0.15, wd);
      strut(t, [0.68, 0.3, z], [0.2, 0.88, z], 0.1, 0.1, TIMBER.pale);
      strut(t, [-0.26, 0.3, z], [0.14, 0.8, z], 0.1, 0.1, TIMBER.pale);
      strap(t, 0.19, 0.12, 0.18, 0.18, 0.3, z);
      strap(t, 0.18, 0.05, 0.18, 0.18, 0.76, z);
      for (const x of [-0.7, 0.7]) strap(t, 0.07, 0.18, 0.18, x, 0.24, z);
      rivets(t, [0.18, 0.4, z + Math.sign(z) * 0.08], [0.18, 0.7, z + Math.sign(z) * 0.08], 3, 0.016);
      for (const x of [-0.56, 0.56]) wheel(t, 0.23, 0.09, x, 0.23, z * 1.32, { spokes: 8 });
    }
    for (const x of [-0.7, 0.48]) beam(t, 0.76, 0.13, 0.13, x, 0.24, 0, TIMBER.dark).rotation.y = Math.PI / 2;
    // Stop beam with a leather pad, lashed at the ends.
    beam(t, 0.98, 0.15, 0.15, 0.18, 1.02, 0, wd).rotation.y = Math.PI / 2;
    t.add(part(new THREE.CapsuleGeometry(0.095, 0.26, 3, 10).rotateX(Math.PI / 2), MATS.leather, 0.1, 1.0, 0));
    for (const z of [-0.2, 0.2]) coil(t, 0.105, 0.07, 0.12, 1.0, z, 2);
    // Twisted rope bundle that drives the arm, between iron washers.
    coil(t, 0.13, 0.7, -0.22, 0.3, 0, 10);
    for (const z of [-0.47, 0.47]) t.add(part(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 12).rotateX(Math.PI / 2), METAL.iron, -0.22, 0.3, z));
    // Windlass at the back.
    const winch = group(t, 'winch', -0.74, 0.42, 0);
    rod(winch, [0, 0, -0.52], [0, 0, 0.52], 0.04, TIMBER.dark);
    coil(winch, 0.075, 0.3, 0, 0, 0, 6);
    for (const z of [-0.5, 0.5]) for (const a of [0, Math.PI / 2]) strut(winch, [Math.cos(a) * -0.15, Math.sin(a) * -0.15, z], [Math.cos(a) * 0.15, Math.sin(a) * 0.15, z], 0.032, 0.032, TIMBER.pale);
    for (const z of [-0.38, 0.38]) strap(t, 0.09, 0.22, 0.07, -0.74, 0.38, z);

    const arm = group(t, 'arm', -0.22, 0.3, 0);
    strut(arm, [0, -0.08, 0], [0, 1.02, 0], 0.13, 0.12, TIMBER.pale);
    for (const y of [0.35, 0.62, 0.9]) coil(arm, 0.082, 0.07, 0, y, 0, 2).rotation.x = Math.PI / 2;
    const bowl = [[0.02, 0.0], [0.13, 0.03], [0.2, 0.12], [0.2, 0.12], [0.165, 0.125], [0.11, 0.06], [0, 0.04]];
    arm.add(part(new THREE.LatheGeometry(bowl.map(([r, y]) => new THREE.Vector2(r, y)), 14).rotateZ(-Math.PI / 2), MATS.leather, -0.07, 1.12, 0));
    arm.add(keepApart(named(part(boulder(0.15), MATS.ammo, 0.06, 1.12, 0), 'stone')));
    arm.rotation.z = 1.15;
    for (const [x, z, r] of [[-0.8, 0.8, 0.13], [-0.56, 0.86, 0.11], [-0.68, 0.82, 0.09]]) g.add(part(boulder(r), MATS.ammo, x, TOP + (r < 0.1 ? 0.2 : r * 0.8), z));
  },
  rig(find) {
    const arm = find('arm');
    const stone = find('stone');
    const winch = find('winch');
    const shake = jolt(find('turret'), 0.05);
    let since = 9;
    return {
      animate(ready, dt) {
        since += dt;
        shake.step(dt);
        // Swings up on firing, holds, then is winched back down.
        const before = arm.rotation.z;
        if (ready) arm.rotation.z = toward(before, 1.15, 3 * dt);
        else if (since < 0.6) arm.rotation.z = toward(before, -0.3, 22 * dt);
        else arm.rotation.z = toward(before, 0.95, 0.7 * dt);
        if (since > 0.6) winch.rotation.z += (arm.rotation.z - before) * 6;
        stone.visible = ready && arm.rotation.z > 1.0;
      },
      kick() {
        since = 0;
        shake.hit();
      },
    };
  },
};

// ---- II: trebuchet -------------------------------------------------------

const trebuchet = {
  build(g, t) {
    const AX = 1.45;
    for (const z of [-0.42, 0.42]) {
      beam(t, 1.6, 0.13, 0.14, 0, 0.09, z);
      strut(t, [-0.58, 0.12, z], [-0.04, AX, z * 0.86], 0.13, 0.12);
      strut(t, [0.58, 0.12, z], [0.04, AX, z * 0.86], 0.13, 0.12);
      beam(t, 0.72, 0.09, 0.08, 0, 0.66, z * 0.95, TIMBER.pale);
      strut(t, [0, 0.12, z], [0, 1.3, z * 0.88], 0.1, 0.09, TIMBER.dark);
      strap(t, 0.24, 0.17, 0.16, 0, AX, z * 0.86);
      for (const x of [-0.56, 0.56]) strap(t, 0.2, 0.17, 0.17, x, 0.12, z);
      // Raking struts hold the frame upright.
      strut(t, [0, 0.1, z * 1.9], [0, 0.95, z * 0.95], 0.08, 0.08, TIMBER.pale);
    }
    for (const x of [-0.72, -0.25, 0.25, 0.72]) beam(t, 0.86, 0.11, 0.12, x, 0.08, 0, TIMBER.dark).rotation.y = Math.PI / 2;
    beam(t, 1.66, 0.1, 0.12, 0, 0.06, 0, TIMBER.dark).rotation.y = Math.PI / 2;
    rod(t, [0, AX, -0.5], [0, AX, 0.5], 0.055);
    const winch = group(t, 'winch', -0.68, 0.34, 0);
    rod(winch, [0, 0, -0.44], [0, 0, 0.44], 0.045, TIMBER.dark);
    coil(winch, 0.09, 0.36, 0, 0, 0, 7);
    for (const z of [-0.46, 0.46]) for (const a of [0, Math.PI / 2]) strut(winch, [Math.cos(a) * -0.17, Math.sin(a) * -0.17, z], [Math.cos(a) * 0.17, Math.sin(a) * 0.17, z], 0.035, 0.035, TIMBER.pale);
    for (const z of [-0.34, 0.34]) strut(t, [-0.68, 0.1, z], [-0.68, 0.4, z], 0.1, 0.08);

    const arm = group(t, 'arm', 0, AX, 0);
    strut(arm, [0, -0.56, 0], [0, 0.5, 0], 0.16, 0.15, TIMBER.pale);
    strut(arm, [0, 0.4, 0], [0, 1.28, 0], 0.105, 0.1, TIMBER.pale);
    for (const y of [-0.2, 0.14, 0.44]) strap(arm, 0.19, 0.05, 0.18, 0, y, 0);
    for (const y of [0.7, 0.95]) coil(arm, 0.072, 0.06, 0, y, 0, 2).rotation.x = Math.PI / 2;
    // Counterweight: a planked bin of stone, hung on a hinge.
    const bin = group(arm, 'bin', 0, -0.5, 0);
    for (const z of [-0.2, 0.2]) strap(bin, 0.07, 0.3, 0.035, 0, -0.1, z);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        beam(bin, 0.5, 0.135, 0.05, 0, -0.27 - k * 0.14, s * 0.25, k % 2 ? TIMBER.dark : TIMBER.oak);
        beam(bin, 0.46, 0.135, 0.05, s * 0.235, -0.27 - k * 0.14, 0, k % 2 ? TIMBER.oak : TIMBER.dark).rotation.y = Math.PI / 2;
      }
    }
    for (const x of [-0.17, 0.17]) for (const z of [-0.285, 0.285]) strap(bin, 0.05, 0.46, 0.02, x, -0.42, z);
    beam(bin, 0.5, 0.05, 0.5, 0, -0.62, 0, TIMBER.dark);
    for (const [x, z, r] of [[-0.11, -0.1, 0.13], [0.12, -0.08, 0.12], [-0.05, 0.11, 0.13], [0.13, 0.12, 0.1]]) bin.add(part(boulder(r), MATS.rock, x, -0.23, z));
    const sling = group(arm, 'sling', 0, 1.26, 0);
    for (const z of [-0.07, 0.07]) rod(sling, [0, 0, z * 0.2], [0, -0.42, z], 0.012, MATS.rope, 5);
    sling.add(part(new THREE.SphereGeometry(0.1, 10, 5, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.45).scale(1, 0.8, 1.2), MATS.leather, 0, -0.42, 0));
    sling.add(keepApart(named(part(boulder(0.16), MATS.ammo, 0, -0.38, 0), 'stone')));
    arm.rotation.z = 1.9;
    for (const [x, y, z, r] of [[-0.8, 0.12, 0.8, 0.15], [-0.52, 0.11, 0.84, 0.14], [-0.66, 0.31, 0.82, 0.13], [-0.84, 0.1, 0.52, 0.12]]) g.add(part(boulder(r), MATS.ammo, x, TOP + y, z));
  },
  rig(find) {
    const arm = find('arm');
    const bin = find('bin');
    const sling = find('sling');
    const stone = find('stone');
    const winch = find('winch');
    const shake = jolt(find('turret'), 0.03);
    let since = 9;
    let swing = 0;
    let speed = 0;
    return {
      animate(ready, dt) {
        since += dt;
        shake.step(dt);
        const before = arm.rotation.z;
        if (ready) arm.rotation.z = toward(before, 1.9, 1.6 * dt);
        else if (since < 1.1) arm.rotation.z = toward(before, -0.7, 9 * dt);
        else arm.rotation.z = toward(before, 1.6, 0.6 * dt);
        if (since > 1.1) winch.rotation.z += (arm.rotation.z - before) * 6;
        // The bin and sling hang from the arm and swing as it moves.
        speed += (-swing * 40 - speed * 4) * dt - (arm.rotation.z - before) * 1.2;
        swing = Math.max(-0.7, Math.min(0.7, swing + speed * dt));
        bin.rotation.z = -arm.rotation.z + swing;
        sling.rotation.z = -arm.rotation.z - swing * 1.4;
        stone.visible = ready && arm.rotation.z > 1.7;
      },
      kick() {
        since = 0;
        shake.hit();
      },
    };
  },
};

// ---- III: cannon ---------------------------------------------------------

const cannon = {
  build(g, t) {
    // Stepped cheeks of a truck carriage.
    const cheek = [[-0.62, 0], [0.42, 0], [0.42, 0.36], [0.1, 0.36], [0.1, 0.3], [-0.18, 0.3], [-0.18, 0.21], [-0.4, 0.21], [-0.4, 0.12], [-0.62, 0.12]];
    for (const z of [-0.24, 0.24]) {
      const s = Math.sign(z);
      plate(t, cheek, 0.12, 0, 0.18, z, TIMBER.oak);
      for (const x of [-0.28, 0.02, 0.32]) strap(t, 0.05, x < 0 ? 0.24 : 0.36, 0.14, x, x < 0 ? 0.28 : 0.35, z);
      rivets(t, [-0.5, 0.24, z + s * 0.066], [0.2, 0.24, z + s * 0.066], 4, 0.018);
      strap(t, 0.17, 0.05, 0.14, 0.17, 0.56, z); // trunnion cap
      wheel(t, 0.18, 0.11, 0.26, 0.18, z + s * 0.14, { solid: true });
      wheel(t, 0.15, 0.11, -0.44, 0.15, z + s * 0.14, { solid: true });
      if (fine()) t.add(part(new THREE.TorusGeometry(0.045, 0.011, 5, 12), METAL.iron, -0.1, 0.33, z + s * 0.075));
    }
    for (const x of [-0.44, 0.26]) beam(t, 0.62, 0.11, 0.12, x, 0.18, 0, TIMBER.dark).rotation.y = Math.PI / 2;
    beam(t, 0.9, 0.06, 0.38, -0.1, 0.23, 0, TIMBER.dark);
    plate(t, [[-0.17, 0], [0.13, 0], [-0.17, 0.13]], 0.16, -0.36, 0.27, 0, TIMBER.pale); // quoin
    const barrel = group(t, 'barrel', 0.12, 0.56, 0);
    barrel.rotation.z = 0.14;
    turned(
      barrel,
      [
        [-0.72, 0], [-0.7, 0.045], [-0.66, 0.06], [-0.62, 0.04], [-0.59, 0.045], [-0.57, 0.12], [-0.55, 0.19], [-0.55, 0.19], [-0.53, 0.215], [-0.49, 0.215], [-0.47, 0.19], [-0.47, 0.19],
        [-0.2, 0.18], [-0.2, 0.18], [-0.19, 0.2], [-0.15, 0.2], [-0.14, 0.175], [-0.14, 0.175], [0.18, 0.155], [0.18, 0.155], [0.19, 0.175], [0.23, 0.175], [0.24, 0.15], [0.24, 0.15],
        [0.62, 0.122], [0.62, 0.122], [0.63, 0.14], [0.66, 0.14], [0.67, 0.122], [0.74, 0.135], [0.8, 0.165], [0.83, 0.165], [0.84, 0.15], [0.84, 0.15], [0.84, 0.085], [0.84, 0.085],
      ],
      METAL.bronze,
      0, 0, 0, 22,
    );
    turned(barrel, [[0.84, 0.086], [0.6, 0.08], [0.6, 0]], METAL.bore);
    rod(barrel, [0.02, -0.02, -0.33], [0.02, -0.02, 0.33], 0.055, METAL.bronze, 12);
    // Lifting handles and the touch hole.
    for (const z of [-0.07, 0.07]) barrel.add(part(new THREE.TorusGeometry(0.06, 0.016, 5, 10, Math.PI), METAL.bronze, 0.02, 0.155, z));
    barrel.add(part(new THREE.CylinderGeometry(0.02, 0.03, 0.03, 8), METAL.iron, -0.4, 0.195, 0));
    shotPile(g, 0.085, -0.74, TOP, 0.76);
    keg(g, 0.12, 0.29, -0.42, TOP, 0.82);
    keg(g, 0.1, 0.24, -0.18, TOP, 0.85);
  },
  rig(find) {
    return recoilRig(find, { back: 0.3, roll: 0.16, settle: 0.8, jump: 0.05 });
  },
};

// Guns: the barrel slams back and creeps home, the carriage rolls after it.
function recoilRig(find, { back, roll, settle, jump }) {
  const barrel = find('barrel');
  const turret = find('turret');
  const home = barrel.position.clone();
  const tilt = barrel.rotation.z;
  const shake = jolt(turret, 0.02);
  let k = 0;
  const aim = new THREE.Vector3();
  return {
    animate(ready, dt) {
      k = Math.max(0, k - dt * (ready ? 2 : settle));
      shake.step(dt);
      const s = k * k * (3 - 2 * k);
      barrel.position.set(home.x - Math.cos(tilt) * s * back, home.y - Math.sin(tilt) * s * back, home.z);
      barrel.rotation.z = tilt + s * jump;
      // Roll along the way the turret points.
      aim.set(-roll * s, 0, 0).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turret.rotation.y);
      turret.position.x = aim.x;
      turret.position.z = aim.z;
    },
    kick() {
      k = 1;
      shake.hit();
    },
  };
}

// ---- IV: mortar ----------------------------------------------------------

const mortar = {
  build(g, t) {
    const cheek = [[-0.6, 0], [0.6, 0], [0.6, 0.2], [0.42, 0.2], [0.36, 0.3], [0.2, 0.3], [0.13, 0.46], [-0.15, 0.46], [-0.24, 0.3], [-0.42, 0.3], [-0.46, 0.2], [-0.6, 0.2]];
    for (const z of [-0.35, 0.35]) {
      const s = Math.sign(z);
      plate(t, cheek, 0.17, 0, 0.02, z, TIMBER.oak, 0.018);
      for (const x of [-0.5, 0.5]) strap(t, 0.07, 0.23, 0.2, x, 0.12, z);
      for (const x of [-0.31, 0.29]) strap(t, 0.06, 0.33, 0.2, x, 0.17, z);
      strap(t, 0.32, 0.06, 0.2, -0.01, 0.5, z);
      rivets(t, [-0.12, 0.12, z + s * 0.09], [0.12, 0.12, z + s * 0.09], 3, 0.022);
      t.add(part(new THREE.TorusGeometry(0.055, 0.014, 5, 12), METAL.iron, -0.4, 0.12, z + s * 0.11));
    }
    for (const x of [-0.42, 0, 0.42]) beam(t, 0.6, 0.18, 0.2, x, 0.11, 0, TIMBER.dark).rotation.y = Math.PI / 2;
    const barrel = group(t, 'barrel', -0.02, 0.5, 0);
    barrel.rotation.z = 0.96;
    turned(
      barrel,
      [
        [-0.36, 0], [-0.35, 0.09], [-0.3, 0.18], [-0.22, 0.24], [-0.14, 0.26], [-0.14, 0.26], [-0.12, 0.29], [-0.06, 0.29], [-0.04, 0.265], [-0.04, 0.265],
        [0.18, 0.28], [0.18, 0.28], [0.19, 0.31], [0.26, 0.31], [0.27, 0.285], [0.27, 0.285], [0.5, 0.3], [0.5, 0.3], [0.52, 0.345], [0.6, 0.345], [0.62, 0.32], [0.62, 0.32], [0.62, 0.215], [0.62, 0.215],
      ],
      W.ironCast,
      0, 0, 0, 24,
    );
    turned(barrel, [[0.62, 0.216], [0.2, 0.2], [0.2, 0]], METAL.bore, 0, 0, 0, 20);
    rod(barrel, [0, 0, -0.47], [0, 0, 0.47], 0.095, W.ironCast, 14);
    for (const s of [-1, 1]) barrel.add(part(new THREE.TorusGeometry(0.075, 0.018, 5, 12, Math.PI).rotateY(Math.PI / 2), W.ironCast, 0.22, 0.24 * 0, s * 0.3));
    // Sandbags around the pit, sagging where they overlap.
    const bag = new THREE.CapsuleGeometry(0.095, 0.17, 3, 8).rotateZ(Math.PI / 2).scale(1, 0.72, 1.05);
    const bags = [[-0.78, -0.55, 1], [-0.8, -0.18, 1], [-0.8, 0.2, 1], [0.8, -0.5, 1], [0.8, -0.12, 1], [-0.42, 0.84, 0], [-0.05, 0.85, 0], [-0.8, -0.36, 1, 1], [-0.8, 0.02, 1, 1], [-0.24, 0.85, 0, 1], [0.8, -0.31, 1, 1]];
    bags.forEach(([x, z, turn, up], i) => {
      const m = part(bag, W.sandbag, x, TOP + 0.06 + (up ? 0.115 : 0), z);
      m.rotation.y = (turn ? Math.PI / 2 : 0) + ((i * 37) % 7) * 0.04 - 0.12;
      g.add(m);
    });
    g.add(keepApart(named(part(new THREE.SphereGeometry(0.15, 16, 11), W.black, 0.24, TOP + 0.14, 0.78), 'bomb')));
  },
  rig(find) {
    const gun = recoilRig(find, { back: 0.16, roll: 0.05, settle: 1.4, jump: -0.05 });
    const bomb = find('bomb');
    return {
      animate(ready, dt) {
        gun.animate(ready, dt);
        bomb.visible = ready;
      },
      kick: gun.kick,
    };
  },
};

// ---- V: field gun --------------------------------------------------------

const artillery = {
  build(g, t) {
    for (const z of [-0.5, 0.5]) wheel(t, 0.42, 0.09, 0.06, 0.42, z, { spokes: 12, wood: TIMBER.oak });
    rod(t, [0.06, 0.42, -0.52], [0.06, 0.42, 0.52], 0.05, W.steelDark);
    // Split trail with spades that dig in.
    for (const s of [-1, 1]) {
      strut(t, [0, 0.42, s * 0.14], [-0.86, 0.09, s * 0.34], 0.1, 0.08, W.steel);
      const spade = strap(t, 0.06, 0.2, 0.2, -0.88, 0.09, s * 0.345, W.steelDark);
      spade.rotation.z = -0.3;
      rod(t, [-0.8, 0.16, s * 0.33], [-0.8, 0.3, s * 0.33], 0.014, W.steelDark, 6);
    }
    strap(t, 0.36, 0.17, 0.34, 0.02, 0.5, 0, W.steelDark);
    // Shield: a sloped plate in two halves with cut corners and a gap for the
    // barrel, riveted along its edges.
    const half = [[0.09, 0], [0.4, 0], [0.46, 0.1], [0.46, 0.4], [0.36, 0.52], [0.16, 0.52], [0.13, 0.36], [0.09, 0.36]];
    const shield = group(t, 'shield', 0.26, 0.46, 0);
    for (const s of [-1, 1]) {
      const m = plate(shield, half.map(([a, b]) => [a * s, b]), 0.035, 0, 0, 0, W.steel, 0.008);
      m.rotation.set(0, Math.PI / 2 + s * 0.1, 0);
      for (const [a, b] of [[[0.14, 0.05], [0.36, 0.05]], [[0.2, 0.46], [0.34, 0.46]], [[0.42, 0.14], [0.42, 0.36]]]) rivets(shield, [0.028, a[1], -a[0] * s], [0.028, b[1], -b[0] * s], 4, 0.014, W.steelDark);
    }
    shield.rotation.z = 0.12;
    const barrel = group(t, 'barrel', 0.08, 0.66, 0);
    barrel.rotation.z = 0.12;
    turned(
      barrel,
      [
        [-0.34, 0], [-0.34, 0.1], [-0.34, 0.1], [-0.2, 0.1], [-0.2, 0.1], [-0.2, 0.085], [-0.2, 0.085], [0.42, 0.082], [0.42, 0.082], [0.42, 0.064], [0.42, 0.064], [0.98, 0.054], [0.98, 0.054],
        [0.98, 0.078], [0.98, 0.078], [1.1, 0.078], [1.1, 0.078], [1.1, 0.038], [1.1, 0.038],
      ],
      W.steel,
      0, 0, 0, 16,
    );
    turned(barrel, [[1.1, 0.039], [0.92, 0.036], [0.92, 0]], METAL.bore, 0, 0, 0, 10);
    strap(barrel, 0.17, 0.2, 0.2, -0.3, 0.0, 0, W.steelDark); // breech
    rod(barrel, [-0.3, 0.06, 0.1], [-0.42, 0.14, 0.16], 0.014, METAL.brass, 6);
    // Recoil cylinders in a cradle that stays put as the barrel slides.
    const cradle = group(t, 'cradle', 0.08, 0.66, 0);
    cradle.rotation.z = 0.12;
    strap(cradle, 0.74, 0.06, 0.14, 0.16, -0.1, 0, W.steelDark);
    for (const z of [-0.045, 0.045]) rod(cradle, [-0.2, -0.125, z], [0.62, -0.125, z], 0.034, W.steel, 10);
    // Sight and elevation wheel.
    rod(t, [0.02, 0.62, -0.2], [0.02, 0.92, -0.2], 0.018, W.steelDark, 6);
    t.add(part(new THREE.TorusGeometry(0.08, 0.013, 5, 14), W.steelDark, -0.06, 0.56, 0.22));
    // Ammunition: an open crate and brass shells standing by.
    beam(g, 0.46, 0.05, 0.26, -0.68, TOP + 0.03, 0.8, TIMBER.dark);
    for (const z of [0.68, 0.92]) beam(g, 0.48, 0.2, 0.035, -0.68, TOP + 0.1, z, TIMBER.pale);
    for (const x of [-0.92, -0.44]) beam(g, 0.26, 0.2, 0.035, x, TOP + 0.1, 0.8, TIMBER.pale).rotation.y = Math.PI / 2;
    const shell = [[0.05, 0], [0.05, 0], [0.05, 0.2], [0.05, 0.2], [0.043, 0.22], [0.032, 0.3], [0, 0.36]].map(([r, y]) => new THREE.Vector2(r, y));
    const shellGeo = new THREE.LatheGeometry(shell, 10);
    for (const [x, z, y] of [[-0.82, 0.8, 0.05], [-0.68, 0.8, 0.05], [-0.54, 0.8, 0.05], [-0.86, 0.5, 0], [-0.76, 0.56, 0]]) g.add(part(shellGeo, METAL.brass, x, TOP + y, z));
  },
  rig(find) {
    return recoilRig(find, { back: 0.34, roll: 0.05, settle: 3, jump: 0 });
  },
};

// ---- VI: missile launcher ------------------------------------------------

const missile = {
  build(g, t) {
    const hull = group(g, 'hull', 0, TOP, 0);
    hull.rotation.y = Math.PI / 2; // nose toward the sea
    const o = W.olive;
    // Lower hull and sloped upper hull, seen from the side.
    plate(hull, [[-0.78, 0.14], [0.6, 0.14], [0.86, 0.3], [0.62, 0.42], [-0.84, 0.42], [-0.86, 0.26]], 0.74, 0, 0, 0, o, 0.02);
    for (const s of [-1, 1]) {
      // Fenders, stowage and lamps.
      strap(hull, 1.72, 0.035, 0.26, 0, 0.4, s * 0.5, o);
      strap(hull, 0.42, 0.11, 0.17, -0.46, 0.47, s * 0.51, W.oliveDark);
      strap(hull, 0.26, 0.09, 0.15, 0.12, 0.46, s * 0.52, W.oliveDark);
      hull.add(part(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 10).rotateZ(Math.PI / 2), MATS.gold, 0.78, 0.4, s * 0.24));
      // Track: a loop of links around road wheels.
      const loop = [[-0.72, 0.02], [0.62, 0.02], [0.84, 0.2], [0.8, 0.33], [-0.8, 0.33], [-0.86, 0.2]];
      const wrap = [...loop, loop[0]];
      for (let i = 0; i < 6; i++) {
        const [x0, y0] = wrap[i];
        const [x1, y1] = wrap[i + 1];
        const len = Math.hypot(x1 - x0, y1 - y0);
        const a = Math.atan2(y1 - y0, x1 - x0);
        const base = part(blockGeometry(len + 0.03, 0.045, 0.24, 0.01), W.track, (x0 + x1) / 2, (y0 + y1) / 2, s * 0.5);
        base.rotation.z = a;
        hull.add(base);
        const n = Math.max(1, Math.round(len / 0.105));
        for (let k = 0; k < n; k++) {
          const u = (k + 0.5) / n;
          const lug = part(blockGeometry(0.055, 0.075, 0.255, 0.008), W.track, x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, s * 0.5);
          lug.rotation.z = a;
          hull.add(lug);
        }
      }
      for (const x of [-0.6, -0.36, -0.12, 0.12, 0.36, 0.6]) {
        hull.add(part(new THREE.CylinderGeometry(0.115, 0.115, 0.2, 14).rotateX(Math.PI / 2), W.oliveDark, x, 0.15, s * 0.5));
        hull.add(part(new THREE.CylinderGeometry(0.05, 0.05, 0.225, 10).rotateX(Math.PI / 2), W.steelDark, x, 0.15, s * 0.5));
      }
    }
    strap(hull, 0.24, 0.03, 0.24, 0.42, 0.44, 0.17, W.oliveDark); // hatch
    for (let k = 0; k < 4; k++) strap(hull, 0.03, 0.02, 0.4, -0.72 + k * 0.06, 0.43, 0, W.track); // engine grille

    t.position.y = TOP + 0.42;
    t.add(part(new THREE.CylinderGeometry(0.33, 0.37, 0.1, 18), W.oliveDark, 0, 0.05, 0));
    strap(t, 0.52, 0.12, 0.46, 0, 0.14, 0, o);
    for (const z of [-0.19, 0.19]) {
      strut(t, [-0.22, 0.16, z], [-0.1, 0.34, z], 0.08, 0.05, W.steelDark);
      strut(t, [0.16, 0.18, z], [0.3, 0.5, z], 0.055, 0.045, W.steelDark);
    }
    const pod = group(t, 'pod', -0.12, 0.34, 0);
    // Four launch tubes in a ribbed box.
    for (const y of [0.14, 0.4]) {
      for (const z of [-0.14, 0.14]) {
        const wall = 0.03;
        for (const k of [-1, 1]) {
          strap(pod, 1.16, wall, 0.27, 0.14, y + k * 0.115, z, o);
          strap(pod, 1.16, 0.25, wall, 0.14, y, z + k * 0.12, o);
        }
        strap(pod, 0.03, 0.22, 0.22, -0.42, y, z, W.oliveDark);
        strap(pod, 0.02, 0.2, 0.2, 0.3, y, z, METAL.bore);
      }
    }
    for (const x of [-0.36, -0.02, 0.32, 0.64]) {
      for (const k of [-1, 1]) {
        strap(pod, 0.06, 0.58, 0.035, x, 0.27, k * 0.285, W.oliveDark);
        strap(pod, 0.06, 0.035, 0.6, x, 0.27 + k * 0.275, 0, W.oliveDark);
      }
    }
    strap(pod, 0.07, 0.04, 0.5, 0.15, 0.55, 0, W.stripe);
    const noses = keepApart(named(new THREE.Group(), 'noses'));
    pod.add(noses);
    for (const y of [0.14, 0.4]) {
      for (const z of [-0.14, 0.14]) {
        turned(noses, [[0.35, 0.07], [0.62, 0.07], [0.62, 0.07], [0.7, 0.055], [0.77, 0.028], [0.81, 0]], W.warhead, 0, y, z, 12);
        turned(noses, [[0.55, 0.073], [0.59, 0.073]], W.stripe, 0, y, z, 12);
      }
    }
    pod.rotation.z = 0.5;
    // Search radar and a status lamp.
    const radar = group(t, 'radar', -0.3, 0.2, 0.36);
    rod(radar, [0, 0, 0], [0, 0.42, 0], 0.022, W.steelDark);
    radar.add(part(new THREE.SphereGeometry(0.17, 14, 5, 0, Math.PI * 2, 0, 0.95).rotateZ(-Math.PI / 2).scale(0.8, 0.75, 1.15), mat(0x8b9180, { surface: 'paint', side: THREE.DoubleSide }), -0.08, 0.46, 0));
    rod(radar, [0.02, 0.46, 0], [0.13, 0.46, 0], 0.012, W.steelDark, 5);
    strap(t, 0.16, 0.03, 0.16, -0.3, 0.19, 0.32, W.oliveDark);
    t.add(keepApart(named(part(new THREE.SphereGeometry(0.045, 8, 6), W.lamp, 0.2, 0.24, -0.24), 'lamp')));
  },
  rig(find) {
    const pod = find('pod');
    const noses = find('noses');
    const lamp = find('lamp');
    const radar = find('radar');
    const shake = jolt(find('turret'), 0.025);
    let fired = 0;
    return {
      animate(ready, dt, time = 0) {
        fired = Math.max(0, fired - dt * 2);
        shake.step(dt);
        // The pod drops to be reloaded and rises when ready.
        pod.rotation.z = toward(pod.rotation.z, ready ? 0.5 : fired > 0 ? 0.58 : 0.12, (fired > 0 ? 4 : 0.9) * dt);
        noses.visible = ready;
        lamp.material = ready ? W.lamp : W.lampOff;
        radar.rotation.y = time * 1.6;
      },
      kick() {
        fired = 1;
        shake.hit();
      },
    };
  },
};

const KINDS = { catapult, trebuchet, cannon, mortar, artillery, missile };
const templates = new Map();

// Models are built once per kind; every emplacement is a copy that shares
// geometry and materials.
function template(kind) {
  if (!templates.has(kind)) {
    const g = new THREE.Group();
    g.add(part(platformGeometry(), MATS.slab));
    const turret = group(g, 'turret', 0, TOP, 0);
    KINDS[kind].build(g, turret);
    mergeByMaterial(g);
    templates.set(kind, g);
  }
  return templates.get(kind);
}

export function prewarmWeapon(kind) {
  template(KINDS[kind] ? kind : 'catapult');
}

export function makeWeapon(kind) {
  const k = KINDS[kind] ? kind : 'catapult';
  const g = template(k).clone(true);
  const find = (name) => g.getObjectByName(name);
  return { group: g, turret: find('turret'), ...KINDS[k].rig(find) };
}

// ---- upgrades -------------------------------------------------------------

// What a stage's upgrade adds to each weapon, on the landward side.
const KITS = {
  // Loads laid out ready.
  crews(g) {
    keg(g, 0.13, 0.3, 0.8, TOP, 0.8);
    keg(g, 0.13, 0.3, 0.52, TOP, 0.86);
    shotPile(g, 0.085, -0.78, TOP, 0.8);
  },
  // One great shot in a cradle.
  heavy(g) {
    beam(g, 0.5, 0.08, 0.1, 0.74, TOP + 0.04, 0.68);
    beam(g, 0.5, 0.08, 0.1, 0.74, TOP + 0.04, 0.9);
    g.add(part(new THREE.SphereGeometry(0.22, 16, 12), METAL.iron, 0.74, TOP + 0.26, 0.79));
    g.add(part(new THREE.TorusGeometry(0.222, 0.024, 6, 20), METAL.brass, 0.74, TOP + 0.26, 0.79));
  },
  // Powder with a red warning band.
  blast(g) {
    for (const [x, z] of [[0.8, 0.8], [0.5, 0.86], [0.8, 0.5]]) {
      keg(g, 0.14, 0.34, x, TOP, z);
      g.add(part(new THREE.CylinderGeometry(0.146, 0.146, 0.08, 14, 1, true), W.stripe, x, TOP + 0.17, z));
    }
  },
  // A ranging mast with a pennant to read the wind by.
  reach(g) {
    rod(g, [0.84, TOP, 0.84], [0.84, TOP + 1.7, 0.84], 0.03, TIMBER.pale);
    g.add(part(new THREE.SphereGeometry(0.06, 10, 8), METAL.brass, 0.84, TOP + 1.74, 0.84));
    const flag = new THREE.BufferGeometry();
    flag.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0.3, 0, 0.55, 0.15, 0, 0, 0.3, 0, 0, 0, 0, 0.55, 0.15, 0], 3));
    flag.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0.5, 0, 1, 0, 0, 1, 0.5], 2));
    flag.computeVertexNormals();
    g.add(part(flag, METAL.brass, 0.84, TOP + 1.36, 0.84));
  },
  // Sandbags all along the seaward side.
  braced(g) {
    const bag = new THREE.CapsuleGeometry(0.105, 0.2, 3, 8).rotateZ(Math.PI / 2);
    for (const [row, n] of [[0, 5], [1, 4]]) {
      for (let k = 0; k < n; k++) g.add(part(bag, W.sandbag, (k - (n - 1) / 2) * 0.37, TOP + 0.09 + row * 0.17, -0.93));
    }
    for (const s of [-1, 1]) for (const z of [-0.62, -0.28]) g.add(part(bag.clone().rotateY(Math.PI / 2), W.sandbag, s * 0.93, TOP + 0.09, z));
  },
  // Cut stone, stacked for the wall.
  masons(g) {
    const block = blockGeometry(0.3, 0.17, 0.2);
    for (const [x, y, z] of [[0.78, 0, 0.84], [0.45, 0, 0.84], [0.78, 0, 0.6], [0.62, 0.17, 0.8], [0.78, 0.34, 0.8]]) g.add(part(block, MATS.stone, x, TOP + y, z));
  },
};

export function makeKit(id) {
  id = firstOf(id);
  const key = `kit ${id}`;
  if (!templates.has(key)) {
    const g = new THREE.Group();
    KITS[id](g);
    mergeByMaterial(g);
    templates.set(key, g);
  }
  return templates.get(key).clone(true);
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
  const special = makePowerShot(kind);
  if (special) return special;
  if (owner === 'enemy' && kind !== 'missile') {
    if (kind === 'fire') return part(new THREE.IcosahedronGeometry(0.15, 2), PMATS.fire);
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
