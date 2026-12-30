import * as THREE from 'three';
import { Particles, FRAME } from './particles.js';
import { pbr } from './materials.js';
import { WATER_Y } from './terrain.js';

// Effects director: turns game moments (shots, impacts, breaks, fires) into
// layered particles, physical debris, flash lights and water ripples.

const rand = (a, b) => a + Math.random() * (b - a);

// Rigid chunks that fly, spin, bounce and settle, then sink away.
class Debris {
  constructor(scene, capacity, shadows) {
    this.capacity = capacity;
    const rockGeo = new THREE.IcosahedronGeometry(0.5, 0);
    const p = rockGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 0.75 + (Math.sin(i * 12.9898) * 43758.5453 - Math.floor(Math.sin(i * 12.9898) * 43758.5453)) * 0.5;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k);
    }
    rockGeo.computeVertexNormals();
    const plankGeo = new THREE.BoxGeometry(1, 0.25, 0.32);
    this.kinds = {
      stone: this.makeMesh(scene, rockGeo, pbr(0xffffff, { surface: 'plain', scale: 2.2, normalScale: 1, roughness: 0.95 }), shadows),
      rock: this.makeMesh(scene, rockGeo, pbr(0xffffff, { surface: 'rock', scale: 2 }), shadows),
      wood: this.makeMesh(scene, plankGeo, pbr(0xffffff, { surface: 'wood', scale: 2 }), shadows),
      metal: this.makeMesh(scene, plankGeo, pbr(0x6a6a6e, { surface: 'metal', metalness: 0.8, roughness: 0.5 }), shadows),
    };
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.groundAt = () => 0;
    this.onSplash = () => {};
  }

  makeMesh(scene, geo, material, shadows) {
    const m = new THREE.InstancedMesh(geo, material, this.capacity);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = shadows;
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    m.userData.list = [];
    for (let i = 0; i < this.capacity; i++) m.setColorAt(i, new THREE.Color(1, 1, 1));
    scene.add(m);
    return m;
  }

  spawn(kind, x, y, z, { count = 8, speed = 3, up = 4, size = 0.14, color = 0xffffff, life = 3, spread = 0.3 } = {}) {
    const mesh = this.kinds[kind];
    const list = mesh.userData.list;
    for (let k = 0; k < count && list.length < this.capacity; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * rand(0.35, 1);
      this.color.set(color).offsetHSL(0, 0, rand(-0.06, 0.06));
      list.push({
        x: x + rand(-spread, spread),
        y: y + rand(0, spread),
        z: z + rand(-spread, spread),
        vx: Math.cos(a) * s,
        vy: up * rand(0.5, 1.2),
        vz: Math.sin(a) * s,
        rx: rand(0, 6),
        ry: rand(0, 6),
        rz: rand(0, 6),
        sx: rand(-8, 8),
        sy: rand(-8, 8),
        sz: rand(-8, 8),
        size: size * rand(0.6, 1.4),
        age: 0,
        life: life * rand(0.8, 1.2),
        rest: false,
        wet: false,
        c: this.color.clone(),
      });
    }
  }

  update(dt) {
    const d = this.dummy;
    for (const mesh of Object.values(this.kinds)) {
      const list = mesh.userData.list;
      let w = 0;
      for (const p of list) {
        p.age += dt;
        if (p.age >= p.life) continue;
        if (!p.rest) {
          p.vy -= 12 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.rx += p.sx * dt;
          p.ry += p.sy * dt;
          p.rz += p.sz * dt;
          const g = this.groundAt(p.x, p.z);
          if (g < WATER_Y && p.y < WATER_Y && !p.wet) {
            p.wet = true;
            this.onSplash(p.x, p.z, p.size);
            p.vx *= 0.2;
            p.vz *= 0.2;
            p.vy *= 0.1;
          }
          if (p.y < g + p.size * 0.35) {
            p.y = g + p.size * 0.35;
            if (Math.abs(p.vy) < 1.2 || p.wet) {
              p.rest = true;
            } else {
              p.vy *= -0.32;
              p.vx *= 0.55;
              p.vz *= 0.55;
              p.sx *= 0.5;
              p.sy *= 0.5;
              p.sz *= 0.5;
            }
          }
        }
        list[w++] = p;
        const fade = Math.min(1, (p.life - p.age) / 0.6);
        d.position.set(p.x, p.y - (1 - fade) * p.size * 0.6, p.z);
        d.rotation.set(p.rx, p.ry, p.rz);
        d.scale.setScalar(p.size * (0.4 + fade * 0.6));
        d.updateMatrix();
        mesh.setMatrixAt(w - 1, d.matrix);
        mesh.setColorAt(w - 1, p.c);
      }
      list.length = w;
      mesh.count = w;
      if (w) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  clear() {
    for (const mesh of Object.values(this.kinds)) {
      mesh.userData.list.length = 0;
      mesh.count = 0;
    }
  }
}

// A few reusable point lights for muzzle flashes and explosions. The count is
// fixed so materials never need recompiling.
class Flashes {
  constructor(scene, n) {
    this.lights = [];
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 7, 2);
      l.userData = { t: 0, life: 1, peak: 0 };
      scene.add(l);
      this.lights.push(l);
    }
    this.next = 0;
  }

  flash(x, y, z, peak = 30, life = 0.25, color = 0xffaa55) {
    if (!this.lights.length) return;
    const l = this.lights[this.next];
    this.next = (this.next + 1) % this.lights.length;
    l.position.set(x, y, z);
    l.color.setHex(color);
    l.userData = { t: 0, life, peak };
    l.intensity = peak;
  }

  update(dt) {
    for (const l of this.lights) {
      const u = l.userData;
      if (u.peak <= 0) continue;
      u.t += dt;
      const k = Math.max(0, 1 - u.t / u.life);
      l.intensity = u.peak * k * k;
      if (k <= 0) u.peak = 0;
    }
  }
}

export class Effects {
  constructor(scene, q) {
    this.p = new Particles(scene, q.particles);
    this.debris = new Debris(scene, q.debris, q.shadows > 1024);
    this.flashes = new Flashes(scene, q.post ? 3 : 0);
    this.water = null;
    this.night = 0; // 0..1, set by the view: light spreads over a dark sea
    this.close = false; // a film camera is near: blasts must not white it out
    this.groundAt = () => 0;
    this.debris.onSplash = (x, z, s) => this.smallSplash(x, z, s * 3);
  }

  setGround(fn, water) {
    this.groundAt = fn;
    this.water = water;
    this.p.groundAt = fn;
    this.debris.groundAt = fn;
  }

  hideAll() {
    this.p.clear();
    this.debris.clear();
  }

  update(dt) {
    this.p.update(dt);
    this.debris.update(dt);
    this.flashes.update(dt);
  }

  // ---- building blocks -----------------------------------------------------

  smoke(x, y, z, { size = 0.5, grow = 1.4, life = 2, color = 0x6a6660, alpha = 0.7, rise = 0.6, spread = 0.25, count = 1, jitter = 0.2 } = {}) {
    for (let i = 0; i < count; i++) {
      this.p.spawn(x, y, z, { frame: FRAME.SMOKE, size, grow, life, color, alpha, vel: [0.15, rise, 0.05], spread, gravity: -0.1, drag: 1.2, jitter, fadeIn: 0.12 });
    }
  }

  fire(x, y, z, { size = 0.3, life = 0.6, count = 1, rise = 1.1, spread = 0.15, intensity = 3, jitter = 0.15 } = {}) {
    for (let i = 0; i < count; i++) {
      this.p.spawn(x, y, z, { frame: FRAME.FLAME, size, grow: size * 0.3, life, color: 0xffd27a, color2: 0xff4a10, shift: 1.6, intensity, vel: [0, rise, 0], spread, gravity: -0.6, drag: 2, jitter, spin: 1.5 });
    }
  }

  sparks(x, y, z, { count = 10, speed = 3, life = 0.5, size = 0.06, intensity = 6 } = {}) {
    for (let i = 0; i < count; i++) {
      this.p.spawn(x, y, z, { frame: FRAME.GLOW, size, grow: size * 0.4, life, color: 0xffc070, color2: 0xff5a10, intensity, vel: [0, speed * 0.6, 0], spread: speed, gravity: 7, drag: 1, collide: true });
    }
  }

  glow(x, y, z, size = 1.5, life = 0.18, color = 0xffc070, intensity = 5) {
    this.p.spawn(x, y, z, { frame: FRAME.GLOW, size, grow: size * 1.3, life, color, intensity, spread: 0, fadeIn: 0.01, fadePow: 1 });
  }

  // Light a burst throws on the sea around it, at night only.
  seaGlow(x, z, radius, life, color = 0xffc060) {
    if (this.night < 0.05) return;
    const y = Math.max(WATER_Y, this.groundAt(x, z)) + 0.1;
    this.p.spawn(x, y, z, { frame: FRAME.GLOW, flat: true, size: radius * 2.2, grow: radius * 2.6, life, color, intensity: 0.6 * this.night * (this.close ? 0.4 : 1), spread: 0, fadeIn: 0.04, fadePow: 1 });
  }

  // Where lightning comes down: steam and spray, and sparks off a ship.
  lightning(e) {
    this.glow(e.x, 0.4, e.y, 1.6, 0.4, 0xcfdcff, 2);
    if (e.ship === null) {
      this.splash(e.x, e.y, 1);
      return;
    }
    this.sparks(e.x, 0.6, e.y, { count: 18, speed: 3.5, life: 0.8 });
    this.debris.spawn('wood', e.x, 0.8, e.y, { count: 6, speed: 2.5, up: 4, size: 0.14, color: 0x6a5a4a });
    this.smoke(e.x, 0.6, e.y, { count: 4, size: 0.4, grow: 1.6, color: 0x4a4a4e, alpha: 0.6, life: 2.2 });
  }

  ring(x, y, z, radius = 1.5, life = 0.45, color = 0xfff0d0, alpha = 0.7, additive = false) {
    this.p.spawn(x, y, z, { frame: FRAME.RING, flat: true, size: 0.2, grow: radius * 2, life, color, alpha, spread: 0, additive, alphaBlend: !additive, fadeIn: 0.01, fadePow: 1, spin: 0 });
  }

  dust(x, y, z, { count = 6, size = 0.45, color = 0xb9ab92, life = 1.4, speed = 1.2, alpha = 0.55 } = {}) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      this.p.spawn(x, y, z, { frame: FRAME.SMOKE, size, grow: size * 2.6, life, color, alpha, vel: [Math.cos(a) * speed, 0.35, Math.sin(a) * speed], spread: 0.2, gravity: -0.05, drag: 2.5, jitter: 0.3 });
    }
  }

  smallSplash(x, z, s = 0.5) {
    for (let i = 0; i < 4; i++) this.p.spawn(x, WATER_Y, z, { frame: FRAME.SMOKE, size: 0.12 * s + 0.05, grow: 0.25 * s, life: 0.6, color: 0xeef7ff, alpha: 0.8, vel: [0, 2.2 * s + 0.6, 0], spread: 0.5, spreadY: 0.3, gravity: 9, drag: 0.5 });
    this.water?.ripple(x, z, 0.4);
  }

  splash(x, z, scale = 1) {
    const s = scale;
    // Up close the spray stays thin enough to see the ship through it.
    const thin = this.close ? 0.45 : 1;
    for (let i = 0; i < Math.round(14 * s); i++) {
      this.p.spawn(x, WATER_Y, z, { frame: FRAME.SMOKE, size: 0.16 * s, grow: 0.5 * s * (this.close ? 0.6 : 1), life: 1.0, color: 0xf4faff, alpha: 0.95 * (this.close ? 0.7 : 1), vel: [0, rand(3, 6) * Math.sqrt(s), 0], spread: 0.6 * s, spreadY: 0.15, gravity: 10, drag: 0.4, jitter: 0.2 * s });
    }
    for (let i = 0; i < Math.round(6 * s); i++) {
      this.p.spawn(x, WATER_Y + 0.1, z, { frame: FRAME.SMOKE, size: 0.4 * s, grow: 1.3 * s, life: 1.6, color: 0xe8f2f8, alpha: 0.45 * thin, vel: [0, 0.6, 0], spread: 0.8 * s, gravity: -0.1, drag: 2, jitter: 0.4 * s });
    }
    this.ring(x, WATER_Y + 0.04, z, 1.4 * s, 0.7, 0xffffff, 0.6);
    this.water?.ripple(x, z, Math.min(1.5, scale));
  }

  explosion(x, y, z, scale = 1, { water = false } = {}) {
    const s = scale;
    const dim = this.close ? 0.3 : 1;
    this.glow(x, y + 0.3 * s, z, 2.2 * s * (this.close ? 0.7 : 1), 0.2, 0xffd9a0, 8 * dim);
    this.flashes.flash(x, y + 0.8, z, 40 * s * dim, 0.3);
    for (let i = 0; i < Math.round(10 * s); i++) {
      this.p.spawn(x, y + 0.2, z, { frame: FRAME.FLAME, size: 0.35 * s, grow: 0.9 * s, life: 0.5, color: 0xffe0a0, color2: 0xff3a00, shift: 2, intensity: 4 * (this.close ? 0.4 : 1), vel: [0, 1.6 * s, 0], spread: 1.8 * s, spreadY: 0.6, gravity: -1, drag: 4, jitter: 0.3 * s, spin: 2 });
    }
    this.sparks(x, y + 0.2, z, { count: Math.round(14 * s), speed: 4 * s });
    this.ring(x, y + 0.06, z, 2.2 * s, 0.35, 0xfff2d8, 0.55);
    if (water) {
      this.splash(x, z, 1.1 * s);
    } else {
      for (let i = 0; i < Math.round(7 * s); i++) {
        this.p.spawn(x, y + 0.3, z, { frame: FRAME.SMOKE, size: 0.5 * s, grow: 1.6 * s, life: 2.6, color: 0x3c3834, color2: 0x7a756c, shift: 1, alpha: 0.85, vel: [0, 1.4 * s, 0], spread: 0.9 * s, gravity: -0.15, drag: 1.6, jitter: 0.5 * s, fadeIn: 0.05 });
      }
      this.debris.spawn('rock', x, y + 0.1, z, { count: Math.round(6 * s), speed: 3 * s, up: 4.5 * s, size: 0.1, color: 0x8a7a66 });
      this.dust(x, y + 0.1, z, { count: Math.round(4 * s), color: 0x9c8b72 });
    }
  }

  // ---- game moments --------------------------------------------------------

  muzzle(x, y, z, ax, az, kind) {
    const gun = kind !== 'catapult' && kind !== 'trebuchet';
    if (!gun) {
      this.dust(x, 0.05, z, { count: 3, size: 0.35, life: 1 });
      return;
    }
    const big = kind === 'mortar' ? 1.2 : kind === 'missile' ? 1.1 : 1;
    const up = kind === 'mortar' ? 1 : kind === 'missile' ? 0.5 : 0.12;
    this.glow(x, y, z, 1.1 * big, 0.12, 0xffd9a0, 7);
    this.flashes.flash(x, y + 0.2, z, 25 * big, 0.18);
    for (let i = 0; i < 6; i++) {
      this.p.spawn(x, y, z, { frame: FRAME.FLAME, size: 0.25 * big, grow: 0.1, life: 0.16, color: 0xfff0b0, color2: 0xff6a10, shift: 2, intensity: 5, vel: [ax * 5, up * 5, az * 5], spread: 0.6, drag: 6 });
    }
    for (let i = 0; i < 7; i++) {
      const k = rand(0.5, 2.6);
      this.p.spawn(x, y, z, { frame: FRAME.SMOKE, size: 0.35 * big, grow: 1.3 * big, life: rand(1.6, 2.6), color: kind === 'missile' ? 0xd8d6d0 : 0xb0aca4, alpha: 0.75, vel: [ax * k, 0.3 + up * k, az * k], spread: 0.3, gravity: -0.12, drag: 1.8, jitter: 0.1 });
    }
    this.ring(x, 0.05, z, 1.3 * big, 0.3, 0xffffff, 0.35);
    if (kind === 'missile') this.dust(x - ax * 0.6, 0.05, z - az * 0.6, { count: 5, size: 0.5, color: 0xcfc8bc, speed: 2 });
  }

  trail(kind, owner, x, y, z) {
    if (owner === 'enemy' && kind !== 'missile') {
      if (kind === 'fire') {
        this.fire(x, y, z, { size: 0.28, life: 0.35, rise: 0.2, spread: 0.08, intensity: 4 });
        this.smoke(x, y, z, { size: 0.15, grow: 0.5, life: 0.9, color: 0x3a3632, alpha: 0.5, rise: 0.3, spread: 0.08, jitter: 0.05 });
      } else if (Math.random() < 0.5) {
        this.smoke(x, y, z, { size: 0.08, grow: 0.3, life: 0.6, color: 0x9a968e, alpha: 0.35, rise: 0.1, spread: 0.05, jitter: 0.02 });
      }
      return;
    }
    switch (kind) {
      case 'firepot':
        this.fire(x, y, z, { size: 0.36, life: 0.5, rise: 0.2, spread: 0.08, intensity: 4 });
        if (Math.random() < 0.6) this.smoke(x, y, z, { size: 0.2, grow: 0.7, life: 1.1, color: 0x3a3632, alpha: 0.5, rise: 0.3, spread: 0.08, jitter: 0.05 });
        break;
      case 'boulder':
        if (Math.random() < 0.5) this.smoke(x, y, z, { size: 0.35, grow: 1, life: 1, color: 0xc8bca4, alpha: 0.4, rise: 0, spread: 0.1, jitter: 0.2 });
        break;
      case 'creeper':
        this.smoke(x, y, z, { size: 0.16, grow: 0.7, life: 1.4, color: 0xa8a49c, alpha: 0.5, rise: 0.1, spread: 0.06, jitter: 0.03 });
        break;
      case 'railway':
        this.smoke(x, y, z, { size: 0.5, grow: 1.6, life: 2.4, color: 0xd0ccc4, alpha: 0.6, rise: 0.1, spread: 0.1, jitter: 0.1 });
        break;
      case 'chain':
      case 'bomb':
        break;
      case 'missile':
        this.fire(x, y, z, { size: 0.22, life: 0.18, rise: 0, spread: 0.1, intensity: 6, jitter: 0.02 });
        this.smoke(x, y, z, { size: 0.18, grow: 0.9, life: 2.2, color: 0xe4e2de, alpha: 0.7, rise: 0.15, spread: 0.12, jitter: 0.04 });
        break;
      case 'cannon':
      case 'artillery':
        this.smoke(x, y, z, { size: 0.08, grow: 0.35, life: 0.9, color: 0xc4c0b8, alpha: 0.4, rise: 0.1, spread: 0.05, jitter: 0.02 });
        break;
      case 'mortar':
        this.smoke(x, y, z, { size: 0.12, grow: 0.5, life: 1.2, color: 0xa8a49c, alpha: 0.45, rise: 0.1, spread: 0.06, jitter: 0.03 });
        if (Math.random() < 0.6) this.sparks(x, y, z, { count: 1, speed: 0.6, life: 0.3, size: 0.05 });
        break;
      default:
        if (Math.random() < 0.6) this.smoke(x, y, z, { size: 0.07, grow: 0.3, life: 0.7, color: 0xc8bca4, alpha: 0.35, rise: 0, spread: 0.05, jitter: 0.02 });
    }
  }

  // A boss letting fly: smoke and flame from wherever its weapon sits.
  bossFire(e, ship) {
    if (e.kind === 'castle') {
      this.dust(e.x, 0.5, e.y, { count: 5, size: 0.4 });
      return;
    }
    const hx = ship?.hx ?? 1;
    const hy = ship?.hy ?? 0;
    const spots = e.kind === 'broadside' ? [-1.5, -0.9, -0.3, 0.3, 0.9, 1.5] : e.kind === 'ironclad' ? [1.4, -1.6] : e.kind === 'missiles' ? [1.5] : [0.5];
    for (const d of spots) {
      const x = e.x + hx * d;
      const z = e.y + hy * d;
      this.glow(x, 0.6, z, 1.4, 0.15, 0xffd9a0, 6);
      this.smoke(x, 0.6, z, { count: 5, size: 0.4, grow: 1.8, color: 0xb8b2a8, alpha: 0.75, life: 2.4, rise: 0.7, spread: 0.6 });
    }
    this.flashes.flash(e.x, 1.4, e.y, 40, 0.25);
  }

  // The ram strikes the beach and the shock runs out through the ground.
  bossRam(x, z, ground) {
    this.dust(x, ground + 0.1, z, { count: 18, size: 0.8, color: 0xd2c08e, life: 2.2, speed: 3.4, alpha: 0.75 });
    this.debris.spawn('rock', x, ground + 0.2, z, { count: 16, speed: 4.5, up: 6, size: 0.16, color: 0xb8a67c });
    this.splash(x, z, 1.5);
    this.ring(x, ground + 0.08, z, 5, 0.7, 0xf2e2b8, 0.6);
    this.ring(x, ground + 0.08, z, 9, 1, 0xf2e2b8, 0.35);
  }

  // A hit where it hurts: a gold flash and a shower of sparks.
  bossWeak(x, z) {
    this.glow(x, 0.8, z, 2, 0.2, 0xffe08a, 7);
    this.sparks(x, 0.7, z, { count: 22, speed: 5, life: 0.8, size: 0.08 });
    this.ring(x, WATER_Y + 0.1, z, 2.4, 0.4, 0xffe08a, 0.8);
  }

  // A power's shot lands.
  powerImpact(e, ground) {
    const y = e.water ? WATER_Y : ground;
    const { water } = e;
    const near = this.close ? 0.6 : 1; // these blasts would fill a film's frame
    switch (e.kind) {
      case 'firepot':
        // Oil that goes on burning where it falls, sea or no sea.
        this.fire(e.x, y + 0.1, e.y, { count: 9, size: 0.5, life: 0.9, spread: 1.1, intensity: 4, jitter: 0.5 });
        this.fire(e.x, y + 0.05, e.y, { count: 7, size: 0.35, life: 1.9, rise: 0.4, spread: 0.25, intensity: 3.5, jitter: 0.9 });
        this.sparks(e.x, y + 0.2, e.y, { count: 8, speed: 3 });
        this.smoke(e.x, y + 0.4, e.y, { count: 2, size: 0.4, grow: 1.8, color: 0x2e2a26, alpha: 0.6, life: 2.4 });
        this.glow(e.x, y + 0.3, e.y, 1.6, 0.25, 0xffa040, 4);
        break;
      case 'boulder':
        if (water) {
          this.splash(e.x, e.y, 2.8);
          this.ring(e.x, y + 0.05, e.y, 5, 1.1, 0xffffff, 0.75);
          this.ring(e.x, y + 0.05, e.y, 3, 0.8, 0xffffff, 0.6);
          for (let k = 0; k < 10; k++) {
            const a = (k / 10) * Math.PI * 2;
            this.water?.ripple(e.x + Math.cos(a) * 1.6, e.y + Math.sin(a) * 1.6, 1.2);
          }
        } else {
          this.dust(e.x, y, e.y, { count: 16, size: 0.9, speed: 3 });
          this.debris.spawn('rock', e.x, y + 0.3, e.y, { count: 16, speed: 4, up: 6, size: 0.2 });
        }
        break;
      case 'chain':
        if (water) this.splash(e.x, e.y, 0.7);
        else this.dust(e.x, y, e.y, { count: 5 });
        break;
      case 'railway':
        this.explosion(e.x, y + 0.4, e.y, 2.6 * near, { water });
        this.flashes.flash(e.x, 3, e.y, this.close ? 60 : 160, 0.7);
        this.glow(e.x, y + 3, e.y, 4.5 * (this.close ? 0.5 : 1), 0.3, 0xffe0b0, this.close ? 1.5 : 3);
        for (const [r, secs] of [[5, 0.5], [9, 0.9], [14, 1.4]]) this.ring(e.x, y + 0.08, e.y, r, secs, 0xffffff, 0.6);
        // The column it throws up.
        for (let k = 0; k < 16; k++) this.smoke(e.x, y + 0.3 + k * 0.32, e.y, { size: 1, grow: 2.4, life: 3.6, color: k % 3 ? 0x4a4642 : 0xd8dcdc, alpha: 0.8, rise: 1.2 + k * 0.16, spread: 0.5, jitter: 0.5 });
        break;
      default:
        this.explosion(e.x, y, e.y, 1.45 * near, { water });
    }
  }

  impact(e, ground) {
    if (e.power) {
      this.powerImpact(e, ground);
      return;
    }
    if (e.big && e.owner === 'enemy') {
      this.explosion(e.x, e.water ? WATER_Y : ground, e.y, 1.3, { water: e.water });
      return;
    }
    if (e.heavy) {
      const y = e.water ? WATER_Y : ground;
      this.ring(e.x, y + 0.08, e.y, 2, 0.45, 0xffd080, 0.8);
      this.sparks(e.x, y + 0.3, e.y, { count: 14, speed: 4, life: 0.7 });
    }
    const gun = ['cannon', 'mortar', 'artillery', 'missile'].includes(e.kind);
    if (e.owner === 'player' && gun) {
      const scale = e.kind === 'mortar' ? 1.25 : e.kind === 'missile' ? 1.35 : e.kind === 'artillery' ? 1 : 0.8;
      this.explosion(e.x, e.water ? WATER_Y : ground, e.y, scale, { water: e.water });
      return;
    }
    if (e.water) {
      this.splash(e.x, e.y, e.owner === 'player' ? 0.9 : 0.6);
    } else {
      this.dust(e.x, ground + 0.05, e.y, { count: 6, color: 0x9e8c70 });
      this.debris.spawn('rock', e.x, ground + 0.1, e.y, { count: 5, speed: 2.2, up: 3.2, size: 0.08, color: 0x8b7a62 });
      this.ring(e.x, ground + 0.04, e.y, 1, 0.3, 0xe8dcc0, 0.4);
    }
  }

  wallBroken(x, z, ground) {
    this.debris.spawn('stone', x, ground + 0.45, z, { count: 12, speed: 3.2, up: 4.8, size: 0.2, color: 0xd8d2c8, life: 4, spread: 0.35 });
    this.dust(x, ground + 0.3, z, { count: 9, size: 0.55, color: 0xbab0a0, life: 2.2, speed: 1.6, alpha: 0.7 });
    this.smoke(x, ground + 0.4, z, { count: 3, size: 0.5, grow: 1.6, color: 0xa69e90, alpha: 0.5, life: 2.6, rise: 0.5 });
    this.ring(x, ground + 0.05, z, 1.6, 0.4, 0xd8ccb4, 0.5);
  }

  shipHit(x, z) {
    this.debris.spawn('wood', x, 0.1, z, { count: 7, speed: 3, up: 4, size: 0.16, color: 0xc89a6a, life: 2.5 });
    this.fire(x, 0.2, z, { count: 5, size: 0.35, spread: 0.6, intensity: 4 });
    this.sparks(x, 0.2, z, { count: 8, speed: 3 });
    this.smoke(x, 0.3, z, { count: 3, size: 0.3, grow: 1.2, color: 0x4a4440, alpha: 0.7, life: 2 });
  }

  sink(x, z) {
    this.splash(x, z, 1.6);
    this.debris.spawn('wood', x, 0.1, z, { count: 12, speed: 3.5, up: 4.5, size: 0.18, color: 0xb88a5a, life: 4 });
  }

  bubbles(x, z, n = 1) {
    for (let i = 0; i < n; i++) this.p.spawn(x, WATER_Y + 0.02, z, { frame: FRAME.RING, flat: true, size: 0.05, grow: 0.3, life: 0.8, color: 0xffffff, alpha: 0.7, spread: 0.4, jitter: 1, alphaBlend: true });
  }

  emplLost(x, z, ground) {
    this.explosion(x, ground, z, 1.1);
    this.debris.spawn('wood', x, ground + 0.4, z, { count: 10, speed: 3.5, up: 5, size: 0.16, color: 0xc89a6a });
    this.debris.spawn('metal', x, ground + 0.4, z, { count: 4, speed: 3, up: 4, size: 0.14, color: 0x888888 });
  }

  keepWrecked(x, z, ground) {
    this.debris.spawn('stone', x, ground + 1, z, { count: 26, speed: 4, up: 6, size: 0.26, color: 0xd0c8bc, life: 5, spread: 0.7 });
    this.dust(x, ground + 0.5, z, { count: 16, size: 0.8, color: 0xb0a694, life: 3, speed: 2.4, alpha: 0.7 });
    this.fire(x, ground + 0.8, z, { count: 12, size: 0.5, spread: 0.9, intensity: 4, life: 0.9 });
    this.smoke(x, ground + 1, z, { count: 10, size: 0.8, grow: 2.4, color: 0x3c3834, alpha: 0.8, life: 4, rise: 1.2, spread: 0.5 });
    this.flashes.flash(x, ground + 1.5, z, 60, 0.5);
  }

  scorched(x, z, ground) {
    this.fire(x, ground + 0.1, z, { count: 8, size: 0.4, spread: 0.5, intensity: 4 });
    this.sparks(x, ground + 0.1, z, { count: 10, speed: 2.5 });
    this.smoke(x, ground + 0.3, z, { count: 3, size: 0.4, grow: 1.4, color: 0x2e2a26, alpha: 0.7, life: 2.2 });
  }

  landing(x, z, ground) {
    this.dust(x, ground + 0.05, z, { count: 6, size: 0.35, color: 0xd8c79a, life: 1.2 });
    this.smallSplash(x, z, 0.8);
  }

  pieceDropped(tiles, groundAt) {
    for (const [tx, ty] of tiles) {
      const x = tx + 0.5;
      const z = ty + 0.5;
      this.dust(x, groundAt(x, z) + 0.05, z, { count: 2, size: 0.3, color: 0xc8bfae, life: 0.9, speed: 1.4, alpha: 0.5 });
    }
  }

  sapperKilled(x, z, ground) {
    this.dust(x, ground + 0.1, z, { count: 3, size: 0.25, color: 0xa89a80 });
    this.debris.spawn('wood', x, ground + 0.2, z, { count: 3, speed: 1.5, up: 2.5, size: 0.06, color: 0xa02a22, life: 1.5 });
  }
}
