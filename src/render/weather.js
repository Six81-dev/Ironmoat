import * as THREE from 'three';
import { PHASE } from '../game.js';
import { STORM, NIGHT, shipSeen } from '../weather.js';
import { S } from '../grid.js';
import { clonePbr } from './materials.js';
import { KEEP } from './keep.js';
import { wallParts } from './walls.js';
import { WATER_Y } from './terrain.js';

// How storms and night sieges look: rain and lightning, torches along the
// walls and lanterns on the ships. The sky and the light themselves are in
// environment.js, the swell in water.js.

const GATHER = 0.4; // how much of it shows during Arm, as a sign of what is coming
const TURN_SECS = 2.2; // for the weather to turn from one to the other
const DROP_SPEED = 26;

// Torches throw light on this much ground, and only every so often.
const TORCH_EVERY = 4;

let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const n = 64;
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.min(1, Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2);
      const v = Math.round(255 * (1 - r) ** 2);
      d.set([v, v, v, 255], (y * n + x) * 4);
    }
  }
  glowTex = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  glowTex.magFilter = THREE.LinearFilter;
  glowTex.minFilter = THREE.LinearFilter;
  glowTex.needsUpdate = true;
  return glowTex;
}

const glowMat = (color, extra = {}) => new THREE.MeshBasicMaterial({ map: glowTexture(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, ...extra });

// Falling streaks in a box that moves with the camera. Each drop keeps its
// place in the world as the box passes over it.
function makeRain(count) {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 3));
  geo.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { time: { value: 0 }, middle: { value: new THREE.Vector3() }, size: { value: 30 }, fall: { value: new THREE.Vector3(0, -1, 0) }, level: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 seed;
      uniform float time; uniform vec3 middle; uniform float size; uniform vec3 fall;
      varying float vAlong;
      varying float vDim;
      void main() {
        float pace = 0.8 + seed.x * 0.4;
        vec3 p = seed * size + fall * ${DROP_SPEED.toFixed(1)} * pace * time;
        p = middle + mod(p - middle, size) - size * 0.5;
        vec3 dir = normalize(fall);
        vec3 across = normalize(cross(dir, cameraPosition - p));
        // Streaks keep a similar size on screen however far the camera is.
        p += dir * position.y * size * 0.03 + across * position.x * size * 0.0011;
        vAlong = position.y * 2.0;
        // Drops right by the camera would be great white bars.
        vDim = (0.5 + seed.z * 0.5) * smoothstep(size * 0.15, size * 0.4, distance(cameraPosition, p));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float level;
      varying float vAlong;
      varying float vDim;
      void main() { gl_FragColor = vec4(vec3(0.72, 0.8, 0.88), (1.0 - abs(vAlong)) * vDim * level * 0.55); }
    `,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  mesh.visible = false;
  return mesh;
}

// A forked bolt, as flat ribbons facing the camera, from the clouds to (x, z).
export function boltGeometry(rng = Math.random) {
  const pos = [];
  const ribbon = (points, w) => {
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const [wa, wb] = [w * (1 - i / points.length * 0.5), w * (1 - (i + 1) / points.length * 0.5)];
      pos.push(a[0] - wa, a[1], 0, a[0] + wa, a[1], 0, b[0] + wb, b[1], 0, a[0] - wa, a[1], 0, b[0] + wb, b[1], 0, b[0] - wb, b[1], 0);
    }
  };
  const walk = (x, y, toX, toY, n, jag) => Array.from({ length: n + 1 }, (_, i) => {
    const k = i / n;
    const free = i === 0 || i === n ? 0 : 1;
    return [x + (toX - x) * k + (rng() - 0.5) * jag * free, y + (toY - y) * k];
  });
  const trunk = walk((rng() - 0.5) * 6, 24, 0, 0, 13, 1.7);
  ribbon(trunk, 0.1);
  for (const at of [3, 6, 8]) {
    const [x, y] = trunk[at];
    ribbon(walk(x, y, x + (rng() < 0.5 ? -1 : 1) * (2 + rng() * 2), y - 3.5 - rng() * 3, 5, 0.9), 0.045);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

export class WeatherView {
  constructor(scene, q) {
    this.storm = 0; // 0..1, how much of each shows now
    this.night = 0;
    this.flash = 0; // the glow of lightning, 0..1
    this.flashes = true; // the player's setting
    this.wind = [0, 0];
    this.lit = 1; // 0..1, how many of the torches burn
    this.turning = null; // { storm, night } set by a film, whatever the game's weather
    this.lamps = 1; // the size of ships' lanterns; a close camera wants them small
    this.time = 0;
    this.rain = makeRain(q.rain);
    scene.add(this.rain);
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xdfe8ff, transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    this.bolt.visible = false;
    this.bolt.renderOrder = 9;
    this.bolt.frustumCulled = false;
    scene.add(this.bolt);
    this.boltAge = 9;
    this.flameGeo = new THREE.PlaneGeometry(1, 1);
    this.poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    // Shared by every ship: its lantern, and the light it throws on the sea.
    this.lampMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffb860, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.lampSeaMat = glowMat(0x7a4a1c);
  }

  // A new stage: its torches go in `root`.
  setGame(game, root, heightAt) {
    this.storm = this.night = this.flash = 0;
    this.boltAge = 9;
    this.heightAt = heightAt;
    this.version = -1;
    const max = 160;
    const make = (geo, material, order) => {
      const m = new THREE.InstancedMesh(geo, material, max);
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = order;
      m.visible = false;
      root.add(m);
      return m;
    };
    this.flames = make(this.flameGeo, glowMat(0xffa040), 7);
    this.pools = make(this.poolGeo, glowMat(0x9a6428), 3);
    this.max = max;
    this.torches = [];
  }

  // This stage's torches, to swap back in later (see WorldView.showWorld).
  world() {
    const { heightAt, version, keepsHeld, flames, pools, torches, max } = this;
    return { heightAt, version, keepsHeld, flames, pools, torches, max };
  }

  showWorld(world) {
    Object.assign(this, world);
    this.boltAge = 9;
  }

  // What the weather should be showing for the game as it stands: 0..1 each.
  // A replay shows the Siege, so it has the Siege's weather.
  wanted(game) {
    const kind = game.sky.kind;
    const k = game.replaying || game.phase === PHASE.SIEGE ? 1 : game.phase === PHASE.ARM ? GATHER : 0;
    return { storm: kind === STORM ? k : 0, night: kind === NIGHT ? k : 0 };
  }

  // Lightning comes down at (x, z).
  strike(x, z) {
    this.bolt.geometry.dispose();
    this.bolt.geometry = boltGeometry();
    this.bolt.position.set(x, WATER_Y, z);
    this.boltAge = 0;
  }

  // `jump`: a cut in a film, so no time for the weather to turn.
  update(game, dt, camera, target, jump = false) {
    this.time += dt;
    const want = this.wanted(game);
    const step = jump ? 1 : dt / TURN_SECS;
    for (const k of ['storm', 'night']) this[k] += Math.max(-step, Math.min(step, want[k] - this[k]));
    if (this.turning) Object.assign(this, this.turning);
    const wind = game.sky.wind;
    if (wind) this.wind = [wind.x, wind.y];

    // One swell of light that dies away: never a flicker.
    this.boltAge += dt;
    const a = this.boltAge;
    const swell = a < 0.14 ? a / 0.14 : Math.max(0, 1 - (a - 0.14) / 0.9) ** 2;
    this.flash = this.flashes ? swell : 0;
    this.bolt.visible = a < 0.6;
    if (this.bolt.visible) {
      this.bolt.material.opacity = Math.max(0, 1 - a / 0.6) * (this.flashes ? 1 : 0.35);
      this.bolt.rotation.y = Math.atan2(camera.position.x - this.bolt.position.x, camera.position.z - this.bolt.position.z);
    }
    this.updateRain(camera, target);
    this.updateTorches(game, camera);
  }

  updateRain(camera, target) {
    const { rain } = this;
    rain.visible = this.storm > 0.02;
    if (!rain.visible) return;
    const u = rain.material.uniforms;
    const d = Math.min(42, Math.max(9, camera.position.distanceTo(target) * 0.62));
    u.size.value = d * 1.5;
    camera.getWorldDirection(u.middle.value).multiplyScalar(d * 0.8).add(camera.position);
    u.fall.value.set(this.wind[0] * 0.35, -1, this.wind[1] * 0.35);
    u.time.value = this.time % 600;
    u.level.value = this.storm;
  }

  placeTorches(game) {
    const list = [];
    const isWall = (x, y) => game.inBounds(x, y) && game.structures[game.idx(x, y)] === S.WALL;
    for (let y = 0; y < game.h; y++) {
      for (let x = 0; x < game.w; x++) {
        if (!isWall(x, y) || list.length >= this.max - 24) continue;
        const turret = wallParts(isWall, x, y).turret;
        if (turret || (x + y) % TORCH_EVERY === 0) list.push([x + 0.5, this.heightAt(x + 0.5, y + 0.5) * 0.5 + (turret ? 1.55 : 1.05), y + 0.5]);
      }
    }
    for (const k of game.keeps) {
      if (k.ruined || list.length >= this.max) continue;
      const base = this.heightAt(k.x + 1, k.y + 1);
      list.push([k.x + 1, base + KEEP.donjonTop + 0.3, k.y + 1.9]);
      if (k.held) for (const s of [-1, 1]) list.push([k.x + 1 + s * KEEP.towerAt, base + KEEP.towerTop + 0.35, k.y + 1 + KEEP.towerAt]);
    }
    this.torches = list.slice(0, this.max);
    const m = new THREE.Matrix4();
    this.torches.forEach(([x, , z], i) => {
      const y = this.heightAt(x, z) + 0.12;
      this.pools.setMatrixAt(i, m.makeScale(4.6, 1, 4.6).setPosition(x, y, z));
    });
    this.pools.count = this.flames.count = this.torches.length;
    this.pools.instanceMatrix.needsUpdate = true;
    this.version = game.structVersion;
    this.keepsHeld = game.heldKeeps().length;
  }

  updateTorches(game, camera) {
    const on = this.night > 0.02;
    this.flames.visible = this.pools.visible = on;
    if (!on) return;
    if (this.version !== game.structVersion || this.keepsHeld !== game.heldKeeps().length) this.placeTorches(game);
    const m = new THREE.Matrix4();
    const at = new THREE.Vector3();
    const size = new THREE.Vector3();
    this.torches.forEach(([x, y, z], i) => {
      const f = (0.62 * (0.4 + 0.6 * this.lamps)) + Math.sin(this.time * 7 + i * 2.4) * 0.05 + Math.sin(this.time * 11.3 + i) * 0.04;
      this.flames.setMatrixAt(i, m.compose(at.set(x, y, z), camera.quaternion, size.set(f, f * 1.35, f)));
    });
    this.flames.count = this.pools.count = Math.round(this.torches.length * this.lit);
    this.flames.instanceMatrix.needsUpdate = true;
    this.flames.material.color.setHex(0xffa040).multiplyScalar(this.night * 1.6);
    this.pools.material.color.setHex(0x9a6428).multiplyScalar(this.night * 0.55);
  }

  // A ship's lantern, and how much of the ship the dark leaves to be seen.
  // `v` is its view from fleet.js.
  dressShip(game, s, v, dt) {
    const dark = this.night;
    if (dark < 0.02) {
      if (v.lantern) v.lantern.visible = v.seaLight.visible = false;
      if (v.shaded && v.seen !== 1) this.shade(v, 1);
      return;
    }
    if (!v.lantern) {
      v.lantern = new THREE.Sprite(this.lampMat);
      v.lantern.position.set(s.boss ? -1.3 : -0.55, s.boss ? 1.1 : 0.62, 0);
      v.seaLight = new THREE.Mesh(this.poolGeo, this.lampSeaMat);
      v.seaLight.position.set(0, 0.06, 0);
      v.seaLight.scale.setScalar(s.boss ? 7 : 2.8);
      v.seaLight.renderOrder = 3;
      v.group.add(v.lantern, v.seaLight);
    }
    v.lantern.visible = v.seaLight.visible = s.sinking < 0.5;
    v.lantern.scale.setScalar((s.boss ? 1.5 : 0.75) * this.lamps);
    this.lampMat.opacity = dark;
    this.lampSeaMat.opacity = dark;
    if (s.boss) return; // lit from bow to stern
    const seen = game.replaying ? 1 : shipSeen(game, s);
    v.eased = v.eased === undefined ? seen : v.eased + (seen - v.eased) * Math.min(1, dt * 5);
    this.shade(v, 1 - (1 - v.eased) * dark * 0.85);
  }

  // Ships share their materials, so one that is to go dark gets its own.
  shade(v, k) {
    if (!v.shaded) {
      const own = new Map();
      v.group.traverse((o) => {
        if (!o.material || o === v.lantern || o === v.seaLight) return;
        if (!own.has(o.material)) {
          const c = clonePbr(o.material);
          own.set(o.material, { m: c, color: c.color?.clone(), glow: c.emissiveIntensity });
        }
        o.material = own.get(o.material).m;
      });
      v.shaded = [...own.values()];
    }
    if (v.seen !== undefined && Math.abs(v.seen - k) < 0.004) return;
    v.seen = k;
    for (const { m, color, glow } of v.shaded) {
      if (color) m.color.copy(color).multiplyScalar(k);
      if (glow !== undefined) m.emissiveIntensity = glow * (0.25 + 0.75 * k);
    }
  }

  // Frees what a ship was given of its own.
  dropShip(v) {
    if (v.shaded) for (const { m } of v.shaded) m.dispose();
  }
}

// The wind's say in a shot: a line from where it was aimed to a ring where it
// will come down, and rings for shots already on their way.
export class DriftMark {
  constructor(root) {
    this.group = new THREE.Group();
    const material = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.95, depthTest: false });
    const flat = (geo) => {
      const m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), material);
      m.renderOrder = 12;
      return m;
    };
    this.ring = flat(new THREE.RingGeometry(0.34, 0.48, 28));
    this.dot = flat(new THREE.CircleGeometry(0.12, 16));
    this.line = flat(new THREE.PlaneGeometry(1, 0.09));
    this.group.add(this.ring, this.dot, this.line);
    this.falling = Array.from({ length: 8 }, () => {
      const m = new THREE.Mesh(this.ring.geometry, new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.6, depthTest: false }));
      m.renderOrder = 12;
      m.visible = false;
      root.add(m);
      return m;
    });
    this.group.visible = false;
    root.add(this.group);
  }

  // `from` is the aim and `to` where it lands, or null; `shots` are in the air.
  update(from, to, shots) {
    const y = WATER_Y + 0.08;
    this.group.visible = !!to;
    if (to) {
      const dx = to.x - from.x;
      const dz = to.y - from.y;
      const d = Math.hypot(dx, dz);
      this.ring.position.set(to.x, y, to.y);
      this.dot.position.copy(this.ring.position);
      this.line.position.set(from.x + dx / 2, y, from.y + dz / 2);
      this.line.scale.x = Math.max(0.01, d - 0.8);
      this.line.rotation.y = -Math.atan2(dz, dx);
      this.line.visible = d > 0.9;
    }
    this.falling.forEach((m, i) => {
      const p = shots[i];
      m.visible = !!p;
      if (p) m.position.set(p.x1, y, p.y1);
    });
  }
}
