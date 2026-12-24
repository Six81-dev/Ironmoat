import * as THREE from 'three';
import { makeShip, shipTemplate, turret, WL } from './fleet.js';
import { MATS, part, boxPart, mat, woodTint, mergeByMaterial } from './models.js';
import { METAL, turned, rod } from './parts.js';

// The bosses: each era's flagship drawn larger, with the moving parts that
// show what it is about to do and where it can be hurt. Everything here is in
// the flagship model's own space, bow toward +x, before BOSS_SCALE.

export const BOSS_SCALE = 1.6;

const WOOD = mat(woodTint(0x6b4629), { surface: 'wood', scale: 2.5 });
const DARKWOOD = mat(woodTint(0x3f2a1c), { surface: 'wood', scale: 2.5 });
const CRIMSON = mat(0xa8231c, { surface: 'cloth', scale: 2.5, side: THREE.DoubleSide });
const IRON = mat(0x2a2a2e, { surface: 'metal', metalness: 0.6, roughness: 0.5 });
const GREY = mat(0x8d969d, { surface: 'plain', roughness: 0.6 });
const RED = mat(0xb0352b, { surface: 'plain', roughness: 0.6 });
const BUFF = mat(0xd9b878, { surface: 'plain', roughness: 0.7 });
const WHITE = mat(0xe8e6e0, { surface: 'plain', roughness: 0.5 });
// Fire seen through an opening; each boss has its own, so it can brighten.
const ember = () => mat(0x3a1206, { emissive: 0xff5a14, emissiveIntensity: 0 });

const group = (parent, x = 0, y = 0, z = 0) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
};
const seat = (r0, r1, h, m, x, y, z, seg = 14) => part(new THREE.CylinderGeometry(r0, r1, h, seg), m, x, y, z);

// Each builder adds to `g` and returns pose(boss, open, dt, time). `open` runs
// 0..1 as the ship readies its attack or lays itself bare.
const BUILD = {
  // A bronze ram at the waterline and two banks of oars.
  ram(g, H) {
    const tip = H.x(1, WL);
    turned(g, [[-0.35, 0.1], [0, 0.11], [0, 0.11], [0.3, 0.05], [0.42, 0.012]], METAL.bronze, tip + 0.05, WL + 0.02, 0, 12);
    for (const y of [-0.05, 0.05]) g.add(boxPart(0.34, 0.022, 0.2, METAL.bronze, tip + 0.1, WL + 0.02 + y, 0));
    const banks = [-1, 1].map((side) => {
      const oars = [];
      for (let k = 0; k < 9; k++) {
        const t = 0.2 + k * 0.065;
        const p = H.side(t, H.deckY);
        const o = group(g, p.x, H.deckY + 0.05, side * p.z * 0.94);
        o.add(part(new THREE.CylinderGeometry(0.012, 0.014, 0.8, 5).rotateX(Math.PI / 2), WOOD, 0, 0, side * 0.34));
        o.add(boxPart(0.075, 0.012, 0.2, WOOD, 0, 0, side * 0.78));
        mergeByMaterial(o);
        oars.push(o);
      }
      return { side, oars };
    });
    let phase = 0;
    return (b, open, dt) => {
      const stuck = b.state === 'open';
      const rate = b.ramming ? 11 : b.state === 'aim' ? 1.2 : stuck ? 5 : 3.2;
      phase += dt * rate;
      for (const { side, oars } of banks)
        oars.forEach((o, k) => {
          // Stuck on the beach, the crew flail out of time.
          const a = phase + (stuck ? k * 1.7 : k * 0.12);
          o.rotation.y = -side * Math.cos(a) * 0.42;
          o.rotation.x = side * (0.3 + Math.sin(a) * 0.17);
        });
    };
  },

  // A siege tower on the stern and a stone thrower on the foredeck.
  castle(g, H) {
    const y = H.deckY;
    const t = group(g, -1, y, 0);
    t.add(boxPart(0.56, 0.62, 0.62, WOOD, 0, 0.31, 0));
    t.add(boxPart(0.48, 0.5, 0.54, DARKWOOD, 0, 0.86, 0));
    t.add(boxPart(0.66, 0.06, 0.72, DARKWOOD, 0, 0.64, 0), boxPart(0.64, 0.06, 0.7, WOOD, 0, 1.13, 0));
    for (let k = 0; k < 4; k++)
      for (const s of [-1, 1]) {
        t.add(boxPart(0.1, 0.12, 0.05, WOOD, -0.24 + k * 0.16, 1.21, s * 0.32));
        t.add(boxPart(0.05, 0.12, 0.1, WOOD, s * 0.29, 1.21, -0.24 + k * 0.16));
      }
    for (const z of [-0.16, 0.16]) for (const [x, r] of [[0.245, 0.86], [0.285, 0.36]]) t.add(boxPart(0.02, 0.16, 0.07, MATS.window, x, r, z));
    for (const s of [-1, 1]) t.add(boxPart(0.3, 0.42, 0.015, CRIMSON, 0, 0.84, s * 0.285));
    rod(t, [0, 1.15, 0], [0, 1.75, 0], 0.014, DARKWOOD, 6);
    t.add(boxPart(0.34, 0.2, 0.012, CRIMSON, -0.18, 1.62, 0));
    mergeByMaterial(t);

    const f = group(g, 0.86, y, 0);
    for (const s of [-1, 1]) {
      rod(f, [-0.2, 0, s * 0.16], [0, 0.46, s * 0.12], 0.026, WOOD, 6);
      rod(f, [0.2, 0, s * 0.16], [0, 0.46, s * 0.12], 0.026, WOOD, 6);
    }
    rod(f, [0, 0.46, -0.14], [0, 0.46, 0.14], 0.024, IRON, 7);
    const arm = group(f, 0, 0.46, 0);
    arm.add(boxPart(0.86, 0.05, 0.05, WOOD, -0.2, 0, 0), boxPart(0.2, 0.2, 0.22, IRON, 0.26, -0.06, 0));
    const stone = part(new THREE.DodecahedronGeometry(0.1), MATS.stoneDark, -0.6, 0.08, 0);
    arm.add(stone);
    let swing = 0;
    return (b, open, dt) => {
      const thrown = b.state === 'open';
      swing += ((thrown ? -2.1 : 0.45 * open) - swing) * Math.min(1, dt * (thrown ? 12 : 2.5));
      arm.rotation.z = 0.35 + swing;
      stone.visible = !thrown;
    };
  },

  // A row of heavy guns each side, run out behind lifting port lids.
  broadside(g, H) {
    const fire = ember();
    const y = WL + 0.2;
    const ports = [-1, 1].flatMap((side) => Array.from({ length: 7 }, (_, k) => ({ side, p: H.side(0.26 + k * 0.078, y) })));
    const glow = group(g);
    for (const { side, p } of ports) glow.add(boxPart(0.115, 0.1, 0.012, fire, p.x, y, side * (p.z + 0.006)));
    mergeByMaterial(glow);
    // Each side's guns run out together, so they are one mesh.
    const rows = [-1, 1].map((side) => {
      const row = group(g);
      for (const { p } of ports.filter((q) => q.side === side)) {
        row.add(part(new THREE.CylinderGeometry(0.026, 0.036, 0.26, 9).rotateX((side * Math.PI) / 2), IRON, p.x, y - 0.005, side * (p.z - 0.06)));
        row.add(part(new THREE.CylinderGeometry(0.033, 0.033, 0.03, 9).rotateX(Math.PI / 2), IRON, p.x, y - 0.005, side * (p.z + 0.06)));
      }
      mergeByMaterial(row);
      return { side, row };
    });
    const lids = new THREE.InstancedMesh(new THREE.BoxGeometry(0.125, 0.11, 0.016).translate(0, -0.055, 0), RED, ports.length);
    lids.castShadow = lids.receiveShadow = true;
    lids.frustumCulled = false;
    g.add(lids);
    const hinge = new THREE.Object3D();
    return (b, open) => {
      fire.emissiveIntensity = open * 3.2;
      for (const { side, row } of rows) {
        row.position.z = side * (-0.1 + 0.2 * open);
        row.visible = open > 0.05;
      }
      ports.forEach(({ side, p }, k) => {
        hinge.position.set(p.x, y + 0.055, side * (p.z + 0.014));
        hinge.rotation.x = -side * open * 1.9;
        hinge.updateMatrix();
        lids.setMatrixAt(k, hinge.matrix);
      });
      lids.instanceMatrix.needsUpdate = true;
    };
  },

  // A great mortar in a pit amidships, under two iron doors.
  bomb(g, H) {
    const y = H.deckY;
    const fire = ember();
    const pit = group(g, 0.32, y, 0);
    pit.add(boxPart(0.62, 0.16, 0.66, DARKWOOD, 0, 0.08, 0), boxPart(0.5, 0.02, 0.54, fire, 0, 0.165, 0));
    for (const s of [-1, 1]) pit.add(boxPart(0.68, 0.06, 0.06, IRON, 0, 0.18, s * 0.32), boxPart(0.06, 0.06, 0.66, IRON, s * 0.31, 0.18, 0));
    const doors = [-1, 1].map((s) => {
      const d = group(pit, 0, 0.21, s * 0.29);
      d.add(boxPart(0.56, 0.03, 0.29, IRON, 0, 0, -s * 0.145), boxPart(0.5, 0.02, 0.04, RED, 0, 0.02, -s * 0.145));
      mergeByMaterial(d);
      return { s, d };
    });
    const tube = group(pit, 0, 0.08, 0);
    turned(tube, [[-0.1, 0.02], [-0.1, 0.15], [0, 0.17], [0.34, 0.15], [0.34, 0.18], [0.42, 0.18], [0.42, 0.11], [0.2, 0.1]], IRON, 0, 0, 0, 16);
    let up = 0;
    return (b, open, dt) => {
      up += (open - up) * Math.min(1, dt * 5);
      for (const { s, d } of doors) d.rotation.x = s * open * 1.9;
      tube.rotation.z = 1.15;
      tube.position.y = -0.3 + up * 0.38;
      tube.visible = open > 0.03;
      fire.emissiveIntensity = b.state === 'open' ? open * 4.5 : open * 1.5;
    };
  },

  // Two heavy twin turrets, which swing on to the target and can be wrecked.
  ironclad(g, H) {
    const guns = [[1.4, 1], [-1.6, -1]].map(([x, dir]) => {
      const at = group(g, x / BOSS_SCALE, H.deckY, 0);
      const t = turret({ g: at }, 0, 0, 2.1, BUFF, true);
      t.add(boxPart(0.12, 0.02, 0.3, RED, -0.08, 0.27, 0));
      mergeByMaterial(t);
      return { at, t, rest: dir > 0 ? 0 : Math.PI, a: dir > 0 ? 0 : Math.PI };
    });
    return (b, open, dt, time, s) => {
      guns.forEach((q, i) => {
        const dead = b.turrets[i] <= 0;
        let want = q.rest;
        const aim = b.state === 'aim' && b.marks?.length ? b.marks[b.marks.length - 1] : null;
        if (aim) want = Math.atan2(s.hy, s.hx) - Math.atan2(aim[1] - s.y, aim[0] - s.x);
        if (!dead) q.a += Math.atan2(Math.sin(want - q.a), Math.cos(want - q.a)) * Math.min(1, dt * 2.5);
        q.t.rotation.set(dead ? 0.16 : 0, q.a, dead ? -0.2 : 0);
        q.t.position.y = dead ? -0.03 : 0;
      });
    };
  },

  // Three launch hatches on the foredeck, with the missiles rising in them.
  missiles(g, H) {
    const fire = ember();
    const deck = group(g, 0.98, H.deckY, 0);
    deck.add(boxPart(0.36, 0.1, 0.66, GREY, 0, 0.05, 0));
    const cells = [-0.2, 0, 0.2].map((z) => {
      deck.add(boxPart(0.2, 0.012, 0.15, fire, 0, 0.104, z));
      const lid = group(deck, -0.11, 0.12, z);
      lid.add(boxPart(0.22, 0.026, 0.17, RED, 0.11, 0, 0));
      const nose = group(deck, 0, 0, z);
      nose.add(seat(0.05, 0.05, 0.24, WHITE, 0, 0, 0), part(new THREE.ConeGeometry(0.05, 0.12, 12), RED, 0, 0.18, 0));
      return { lid, nose };
    });
    return (b, open) => {
      fire.emissiveIntensity = open * 3.5;
      for (const { lid, nose } of cells) {
        lid.rotation.z = open * 1.75;
        nose.position.y = -0.2 + open * 0.24;
        nose.visible = open > 0.05 && b.state === 'aim';
      }
    };
  },
};

// The states in which each boss's parts are readied or laid open.
const OPENS = { ram: ['open'], castle: ['aim'], broadside: ['aim'], bomb: ['aim', 'open'], ironclad: ['aim'], missiles: ['aim'] };

export function makeBossShip(kind, stage) {
  const v = makeShip('flagship', stage);
  const fittings = new THREE.Group();
  v.group.add(fittings);
  const pose = BUILD[kind](fittings, shipTemplate('flagship', stage).userData.form);
  v.group.scale.setScalar(BOSS_SCALE);
  v.scale = BOSS_SCALE;
  v.open = 0;
  // Moves the parts to match the fight.
  v.poseBoss = (s, dt, time) => {
    const b = s.boss;
    const want = OPENS[kind].includes(b.state) && !b.stunned ? 1 : 0;
    v.open += (want - v.open) * Math.min(1, dt * 6);
    pose(b, v.open, dt, time, s);
  };
  return v;
}

// ---- marks on the ground and round the weak spot ----------------------------

function tileTexture() {
  const n = 32;
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const edge = Math.min(x, y, n - 1 - x, n - 1 - y);
      const stripe = (x + y) % 16 < 8;
      const i = (y * n + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = edge < 1 ? 0 : edge < 4 ? 255 : stripe ? 120 : 60;
    }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const MAX_MARKS = 128; // three bosses at once
const SOON = new THREE.Color(0xffc23a);
const NOW = new THREE.Color(0xff2a14);

// Every tile a boss is about to hit, with the seconds left: first from its
// aim, then from the shells in the air.
export function strikeMarks(game) {
  const out = new Map();
  const add = (tiles, left) => {
    for (const [x, y] of tiles) {
      const key = `${x},${y}`;
      if (!out.has(key) || out.get(key).left > left) out.set(key, { x, y, left });
    }
  };
  for (const s of game.ships) if (s.boss?.marks) add(s.boss.marks, Math.max(0, s.boss.t) + (s.boss.kind === 'ram' ? 0.6 : 1));
  for (const p of game.projectiles) if (p.tiles) add(p.tiles, p.dur - p.t);
  return [...out.values()];
}

export class BossMarks {
  constructor(root) {
    const geo = new THREE.PlaneGeometry(0.98, 0.98).rotateX(-Math.PI / 2);
    // Drawn over everything, since most marks lie on walls.
    this.tiles = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: tileTexture(), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }), MAX_MARKS);
    this.tiles.frustumCulled = false;
    this.tiles.renderOrder = 8;
    this.tiles.count = 0;
    this.tiles.setColorAt(0, SOON);
    const ring = new THREE.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2);
    const gold = new THREE.MeshBasicMaterial({ color: 0xffd65a, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, toneMapped: false });
    this.rings = [0, 1, 2, 3].map(() => {
      const m = new THREE.Mesh(ring, gold);
      m.renderOrder = 9;
      m.visible = false;
      root.add(m);
      return m;
    });
    this.gold = gold;
    root.add(this.tiles);
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
  }

  update({ marks, spots, time, heightAt, sea }) {
    let n = 0;
    for (const m of marks) {
      if (n >= MAX_MARKS) break;
      const near = Math.min(1, Math.max(0, 1 - (m.left - 0.3) / 2.4));
      const k = 0.92 + Math.sin(time * (6 + near * 10)) * 0.06;
      this.dummy.position.set(m.x + 0.5, Math.max(sea, heightAt(m.x + 0.5, m.y + 0.5)) + 0.06, m.y + 0.5);
      this.dummy.scale.set(k, 1, k);
      this.dummy.updateMatrix();
      this.tiles.setMatrixAt(n, this.dummy.matrix);
      this.tiles.setColorAt(n++, this.color.copy(SOON).lerp(NOW, near));
    }
    this.tiles.count = n;
    if (n) {
      this.tiles.instanceMatrix.needsUpdate = true;
      this.tiles.instanceColor.needsUpdate = true;
    }
    this.rings.forEach((r, i) => {
      const w = spots[i];
      r.visible = !!w;
      if (!w) return;
      const k = w.size * (1 + Math.sin(time * 7) * 0.08);
      r.position.set(w.x, sea + 0.1, w.y);
      r.scale.set(k, 1, k);
    });
  }
}
