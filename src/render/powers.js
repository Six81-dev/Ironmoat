import * as THREE from 'three';
import { MATS, part, boxPart, mat, mergeByMaterial } from './models.js';
import { boulder } from './parts.js';
import { WATER_Y } from './terrain.js';

// The special powers on screen: their shots, the mark on the sea that shows
// where one will fall, and the jets of the airstrike.

const FIRE = mat(0xff7a1a, { emissive: 0xff6a10, emissiveIntensity: 4 });
const SHELL = mat(0xb08a34, { surface: 'metal', metalness: 1, roughness: 0.35 });
const BOMB = mat(0x4a5444, { surface: 'plain', roughness: 0.6 });
const JET = mat(0x5f6b73, { surface: 'plain', roughness: 0.45, metalness: 0.3 });
const JET_DARK = mat(0x39424a, { surface: 'plain', roughness: 0.5 });
const CANOPY = mat(0x1a2a36, { surface: 'plain', roughness: 0.15, metalness: 0.4 });
const BLUE = mat(0x2f6fd0, { surface: 'plain', roughness: 0.5 });
const BURNER = mat(0xffc27a, { emissive: 0xff8a30, emissiveIntensity: 6 });

const forward = (geo) => geo.rotateX(Math.PI / 2); // built along y, flies along +z

// The model of one of a power's shots, or null for a kind that isn't one.
export function makePowerShot(kind) {
  const g = new THREE.Group();
  g.userData.pointed = true;
  switch (kind) {
    case 'firepot':
      return part(new THREE.IcosahedronGeometry(0.2, 2), FIRE);
    case 'boulder':
      return part(boulder(0.75, 3), MATS.ammo);
    case 'chain':
      // Two half balls, joined, tumbling end over end.
      g.userData.pointed = false;
      for (const s of [-1, 1]) g.add(part(new THREE.SphereGeometry(0.13, 10, 8), MATS.iron, s * 0.34, 0, 0));
      for (let k = -2; k <= 2; k++) g.add(part(new THREE.TorusGeometry(0.05, 0.017, 5, 8).rotateX(k % 2 ? Math.PI / 2 : 0), MATS.iron, k * 0.1, 0, 0));
      break;
    case 'creeper':
      g.userData.pointed = false;
      g.add(part(new THREE.SphereGeometry(0.24, 12, 10), MATS.iron));
      break;
    case 'railway':
      g.add(part(forward(new THREE.CylinderGeometry(0.34, 0.34, 1.3, 16)), SHELL));
      g.add(part(forward(new THREE.ConeGeometry(0.34, 0.75, 16)), MATS.iron, 0, 0, 1.02));
      g.add(part(forward(new THREE.CylinderGeometry(0.37, 0.37, 0.12, 16)), MATS.iron, 0, 0, -0.4));
      break;
    case 'bomb':
      g.add(part(forward(new THREE.CapsuleGeometry(0.11, 0.34, 4, 10)), BOMB));
      for (const r of [0, Math.PI / 2]) {
        const fin = boxPart(0.3, 0.015, 0.14, BOMB, 0, 0, -0.27);
        fin.rotation.z = r;
        g.add(fin);
      }
      break;
    default:
      return null;
  }
  mergeByMaterial(g);
  return g;
}

function plate(points, thick, material) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  geo.translate(0, 0, -thick / 2);
  geo.rotateX(Math.PI / 2); // the shape's y becomes +z, the way it flies
  return part(geo, material);
}

// A swept-wing strike jet, nose toward +z, about 3 tiles long.
export function makeJet() {
  const g = new THREE.Group();
  g.add(part(forward(new THREE.CylinderGeometry(0.17, 0.2, 1.7, 12)).scale(1.15, 0.85, 1), JET, 0, 0, -0.15));
  g.add(part(forward(new THREE.ConeGeometry(0.17, 0.9, 12)).scale(1.15, 0.85, 1), JET, 0, 0, 1.15));
  g.add(part(new THREE.SphereGeometry(0.13, 12, 8).scale(0.9, 0.8, 2.6), CANOPY, 0, 0.13, 0.62));
  for (const s of [-1, 1]) {
    g.add(plate([[s * 0.12, 0.55], [s * 1.25, -0.65], [s * 1.25, -0.9], [s * 0.12, -0.7]], 0.045, JET));
    g.add(plate([[s * 0.95, -0.36], [s * 1.25, -0.65], [s * 1.25, -0.9], [s * 0.95, -0.84]], 0.052, BLUE));
    g.add(plate([[s * 0.1, -0.75], [s * 0.62, -1.2], [s * 0.62, -1.36], [s * 0.1, -1.2]], 0.04, JET));
    g.add(boxPart(0.16, 0.2, 0.8, JET_DARK, s * 0.24, -0.02, 0.05));
    const tail = plate([[0, -0.7], [0.5, -1.12], [0.5, -1.3], [0, -1.2]], 0.035, JET);
    tail.rotation.z = Math.PI / 2 - s * 0.3;
    tail.position.set(s * 0.15, 0.1, 0);
    g.add(tail);
    g.add(part(forward(new THREE.CylinderGeometry(0.1, 0.12, 0.2, 12)), JET_DARK, s * 0.11, 0, -1.08));
    g.add(part(forward(new THREE.ConeGeometry(0.075, 0.5, 10)).rotateY(Math.PI), BURNER, s * 0.11, 0, -1.4));
  }
  mergeByMaterial(g);
  return g;
}

const WING = [[0, 0], [-2.4, -2.2], [2.4, -2.2]]; // the flight, as [across, behind]

// Three jets that cross the strip as their bombs fall on it.
export class Jets {
  constructor(root) {
    this.root = root;
    this.run = null;
    this.jets = null;
  }

  // `aim` is the 'power' event and `spec` the era's power, for the timing.
  fly(aim, spec) {
    if (!this.jets) {
      this.jets = WING.map(() => makeJet());
      for (const j of this.jets) {
        j.scale.setScalar(1.15);
        this.root.add(j);
      }
    }
    this.run = { ...aim, t: 0, spec, speed: spec.length / ((spec.shots - 1) * spec.gap) };
  }

  update(dt, effects) {
    const r = this.run;
    if (!r) return;
    r.t += dt;
    const lead = -r.length / 2 - 3.5 + r.speed * (r.t - r.spec.arrive);
    const over = lead > r.length / 2 + 45;
    this.jets.forEach((j, k) => {
      const [across, behind] = WING[k];
      const d = lead + behind;
      j.visible = !over;
      // In low over the sea, then up and away.
      const climb = Math.max(0, d - r.length / 2) ** 1.5 * 0.05;
      j.position.set(r.x + r.dx * d - r.dy * across, r.spec.height + 0.3 + climb, r.y + r.dy * d + r.dx * across);
      j.rotation.set(-Math.min(0.5, climb * 0.12), Math.atan2(r.dx, r.dy), Math.sin(r.t * 3 + k) * 0.06, 'YXZ');
      if (!over && Math.random() < dt * 30) effects.smoke(j.position.x - r.dx * 1.8, j.position.y, j.position.z - r.dy * 1.8, { size: 0.12, grow: 0.7, life: 0.9, color: 0xe8ecef, alpha: 0.35, rise: 0, spread: 0.03, jitter: 0.03 });
    });
    if (over) this.run = null;
  }

  clear() {
    this.run = null;
    for (const j of this.jets || []) j.visible = false;
  }
}

// Where a power will fall: a ring, or a strip with an arrow along it. Bright
// while aiming, and red from launch until the last of it lands.
export class PowerMark {
  constructor(root) {
    this.lit = new THREE.MeshBasicMaterial({ color: 0xffc23a, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.wash = new THREE.MeshBasicMaterial({ color: 0xffc23a, transparent: true, opacity: 0.2, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const flat = (geo, m) => {
      const o = new THREE.Mesh(geo.rotateX(-Math.PI / 2), m);
      o.renderOrder = 9;
      o.visible = false;
      o.frustumCulled = false;
      root.add(o);
      return o;
    };
    this.ring = flat(new THREE.RingGeometry(0.955, 1, 64), this.lit);
    this.disc = flat(new THREE.CircleGeometry(1, 48), this.wash);
    this.strip = flat(new THREE.PlaneGeometry(1, 1), this.wash);
    this.edges = [0, 1].map(() => flat(new THREE.PlaneGeometry(1, 1), this.lit));
    const chevron = new THREE.Shape([[-0.45, 0.7], [0.1, 0], [-0.45, -0.7], [-0.1, -0.7], [0.45, 0], [-0.1, 0.7]].map(([x, y]) => new THREE.Vector2(x, y)));
    this.arrows = [0, 1, 2].map(() => flat(new THREE.ShapeGeometry(chevron), this.lit));
  }

  update(aim, time, { live = false } = {}) {
    const circle = !!aim?.radius;
    const strip = !!aim && !circle;
    this.ring.visible = this.disc.visible = circle;
    this.strip.visible = strip;
    for (const m of [...this.edges, ...this.arrows]) m.visible = strip;
    if (!aim) return;
    const color = live ? 0xff4a24 : 0xffc23a;
    this.lit.color.setHex(color);
    this.wash.color.setHex(color);
    this.wash.opacity = 0.16 + Math.sin(time * (live ? 12 : 5)) * 0.05;
    const y = WATER_Y + 0.12;
    if (circle) {
      for (const m of [this.ring, this.disc]) {
        m.position.set(aim.x, y, aim.y);
        m.scale.set(aim.radius, 1, aim.radius);
      }
      return;
    }
    const turn = -Math.atan2(aim.dy, aim.dx);
    this.strip.position.set(aim.x, y, aim.y);
    this.strip.rotation.y = turn;
    this.strip.scale.set(aim.length, 1, aim.width);
    this.edges.forEach((m, k) => {
      const o = (k ? 1 : -1) * (aim.width / 2);
      m.position.set(aim.x - aim.dy * o, y, aim.y + aim.dx * o);
      m.rotation.y = turn;
      m.scale.set(aim.length, 1, 0.1);
    });
    this.arrows.forEach((m, k) => {
      const d = (((k + time * 0.9) % 3) / 3 - 0.5) * (aim.length - 1.5);
      m.position.set(aim.x + aim.dx * d, y, aim.y + aim.dy * d);
      m.rotation.y = turn;
    });
  }
}
