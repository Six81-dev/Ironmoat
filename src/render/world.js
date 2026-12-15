import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { T, S } from '../grid.js';
import { PHASE } from '../game.js';
import {
  COLORS,
  MATS,
  wallGeometry,
  makeKeep,
  makeSapper,
  makeBonusPlot,
} from './models.js';
import { makeWeapon, makeProjectile } from './weapons.js';
import { makeShip } from './fleet.js';
import { Effects } from './effects.js';

// Sky and fog shift a little with each era, from clear ancient skies to
// industrial haze and a modern dusk.
const ERA_SKY = [0x9cc6e6, 0xa9c8dc, 0xb4c4cf, 0xb9bfc4, 0xa7a9ab, 0x9fb2c9];
const GUNPOWDER = new Set(['cannon', 'mortar', 'artillery', 'missile']);

const WATER_Y = -0.3;
const TOP = { [T.WATER]: -0.95, [T.SAND]: -0.12, [T.LAND]: 0, [T.ROCK]: 0 };

function hash(i) {
  let x = (i * 374761393) ^ 0x5bd1e995;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

// WorldView owns the Three.js scene and mirrors a Game's state each frame.
export class WorldView {
  constructor(container) {
    this.container = container;
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    container.appendChild(r.domElement);
    this.renderer = r;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9cc6e6);
    this.scene.fog = new THREE.Fog(0x9cc6e6, 55, 120);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: null };
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.42;
    this.controls.minDistance = 14;
    this.controls.maxDistance = 70;
    this.controls.enablePan = false;

    const hemi = new THREE.HemisphereLight(0xdfeeff, 0x4a5a3a, 1.1);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff1d8, 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -32;
    sun.shadow.camera.right = 32;
    sun.shadow.camera.top = 32;
    sun.shadow.camera.bottom = -32;
    sun.shadow.camera.far = 120;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    this.sun = sun;
    this.scene.add(sun);
    this.scene.add(sun.target);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.effects = new Effects(this.scene);
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.dummy = new THREE.Object3D();
    this.tmpColor = new THREE.Color();
    this.shake = 0;
    this.time = 0;

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  get canvas() {
    return this.renderer.domElement;
  }

  // ---- building ----------------------------------------------------------

  setGame(game) {
    this.game = game;
    for (const c of [...this.root.children]) this.root.remove(c);
    this.effects.hideAll();
    const { w, h } = game;
    this.w = w;
    this.h = h;

    const cx = w / 2;
    const cz = h / 2;
    this.controls.target.set(cx, 0, cz + 1.5);
    this.camera.position.set(cx, 31, cz + 25);
    this.controls.update();
    this.sun.position.set(cx - 18, 40, cz + 14);
    this.sun.target.position.set(cx, 0, cz);

    const sky = ERA_SKY[Math.min(ERA_SKY.length, game.stage) - 1];
    this.scene.background.setHex(sky);
    this.scene.fog.color.setHex(sky);

    this.buildTerrain(game);
    this.buildWater(game);
    this.buildRocks(game);
    this.buildScorch(game);

    this.walls = new THREE.InstancedMesh(wallGeometry(), MATS.stone.clone(), w * h);
    this.walls.castShadow = true;
    this.walls.receiveShadow = true;
    this.walls.count = 0;
    this.root.add(this.walls);
    this.wallVersion = -1;
    this.claimVersion = -1;

    this.keepViews = game.keeps.map((k) => {
      const m = makeKeep();
      m.group.position.set(k.x + 1, 0, k.y + 1);
      this.root.add(m.group);
      return m;
    });

    this.bonusViews = game.bonusPlots.map((b) => {
      const m = makeBonusPlot();
      m.group.position.set(b.x + 0.5, 0, b.y + 0.5);
      this.root.add(m.group);
      return m;
    });

    this.emplViews = new Map();
    this.shipViews = new Map();
    this.sapperViews = new Map();
    this.projViews = new Map();
    this.buildGhosts();
  }

  buildTerrain(game) {
    const { w, h } = game;
    const n = w * h;
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }),
      n,
    );
    mesh.receiveShadow = true;
    const bottom = -1.6;
    this.baseColors = [];
    const c = new THREE.Color();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const t = game.map.terrain[i];
        const top = TOP[t];
        this.dummy.position.set(x + 0.5, (top + bottom) / 2, y + 0.5);
        this.dummy.scale.set(1, top - bottom, 1);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(i, this.dummy.matrix);
        const r = hash(i);
        if (t === T.LAND) c.set(r < 0.5 ? COLORS.grass : COLORS.grassDark);
        else if (t === T.SAND) c.set(COLORS.sand);
        else if (t === T.ROCK) c.set(COLORS.grassDark);
        else c.set(COLORS.seabed);
        const checker = (x + y) % 2 === 0 ? 0.015 : -0.015;
        c.offsetHSL(0, 0, checker + (r - 0.5) * 0.04);
        this.baseColors.push(c.clone());
        mesh.setColorAt(i, c);
      }
    }
    this.terrain = mesh;
    this.root.add(mesh);
  }

  buildWater(game) {
    const geo = new THREE.PlaneGeometry(game.w + 90, game.h + 90, 64, 56);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: COLORS.water,
      transparent: true,
      opacity: 0.82,
      roughness: 0.25,
      metalness: 0.15,
      flatShading: true,
    });
    const water = new THREE.Mesh(geo, mat);
    water.position.set(game.w / 2, WATER_Y, game.h / 2);
    water.receiveShadow = true;
    this.water = water;
    this.waterBase = Float32Array.from(geo.attributes.position.array);
    this.root.add(water);
  }

  buildRocks(game) {
    const tiles = [];
    for (let i = 0; i < game.map.terrain.length; i++) if (game.map.terrain[i] === T.ROCK) tiles.push(i);
    const mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.55, 0), new THREE.MeshStandardMaterial({ color: COLORS.rock, flatShading: true, roughness: 1 }), Math.max(1, tiles.length * 2));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    let k = 0;
    for (const i of tiles) {
      const x = i % game.w;
      const y = (i - x) / game.w;
      for (let j = 0; j < 2; j++) {
        const r = hash(i * 3 + j);
        this.dummy.position.set(x + 0.3 + r * 0.4, 0.15 + j * 0.12, y + 0.3 + hash(i * 7 + j) * 0.4);
        this.dummy.rotation.set(r * 6, r * 3, r * 2);
        const s = j === 0 ? 0.9 + r * 0.3 : 0.5 + r * 0.3;
        this.dummy.scale.set(s, s * 0.8, s);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(k++, this.dummy.matrix);
      }
    }
    mesh.count = k;
    this.dummy.rotation.set(0, 0, 0);
    this.root.add(mesh);
  }

  buildScorch(game) {
    const mesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.46, 0.5, 0.04, 9),
      new THREE.MeshStandardMaterial({ color: 0x1f1813, roughness: 1, flatShading: true }),
      game.w * game.h,
    );
    mesh.receiveShadow = true;
    mesh.count = 0;
    this.scorchMesh = mesh;
    this.scorchTiles = [];
    this.scorchVersion = -1;
    this.root.add(mesh);
  }

  syncScorch() {
    const g = this.game;
    const tiles = [];
    let k = 0;
    for (let i = 0; i < g.scorch.length; i++) {
      if (!g.scorch[i]) continue;
      const x = i % g.w;
      const y = (i - x) / g.w;
      const top = TOP[g.map.terrain[i]] ?? 0;
      const fade = 0.55 + 0.45 * (g.scorch[i] / g.cfg.scorch.rounds);
      this.dummy.position.set(x + 0.5, top + 0.02, y + 0.5);
      this.dummy.rotation.set(0, hash(i) * 6, 0);
      this.dummy.scale.set(fade, 1, fade);
      this.dummy.updateMatrix();
      this.scorchMesh.setMatrixAt(k++, this.dummy.matrix);
      tiles.push([x + 0.5, top, y + 0.5]);
    }
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(1, 1, 1);
    this.scorchMesh.count = k;
    this.scorchMesh.instanceMatrix.needsUpdate = true;
    this.scorchTiles = tiles;
    this.scorchVersion = g.scorchVersion;
  }

  buildGhosts() {
    const ghostMat = new THREE.MeshBasicMaterial({ color: 0x66ff88, transparent: true, opacity: 0.55, depthWrite: false });
    this.pieceGhost = new THREE.InstancedMesh(new THREE.BoxGeometry(0.96, 0.7, 0.96), ghostMat, 6);
    this.pieceGhost.count = 0;
    this.pieceGhost.renderOrder = 2;
    this.root.add(this.pieceGhost);

    const tintMat = new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.4, depthWrite: false });
    this.previewTint = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.04, 1), tintMat, this.w * this.h);
    this.previewTint.count = 0;
    this.previewTint.renderOrder = 1;
    this.root.add(this.previewTint);

    this.emplGhost = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.5, 1.9),
      new THREE.MeshBasicMaterial({ color: 0x66ff88, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    this.emplGhost.visible = false;
    this.root.add(this.emplGhost);

    const ret = new THREE.Group();
    const retMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 32), retMat);
    ring.rotation.x = -Math.PI / 2;
    ret.add(ring);
    for (let k = 0; k < 4; k++) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.08), retMat);
      bar.rotation.x = -Math.PI / 2;
      const a = (k * Math.PI) / 2;
      bar.position.set(Math.cos(a) * 0.95, 0, Math.sin(a) * 0.95);
      bar.rotation.z = -a;
      ret.add(bar);
    }
    ret.renderOrder = 10;
    ret.visible = false;
    this.reticle = ret;
    this.reticleMat = retMat;
    this.root.add(ret);

    // Missile lock marker: a red ring under the locked ship.
    const lock = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.12, 32),
      new THREE.MeshBasicMaterial({ color: 0xff3b2f, transparent: true, opacity: 0.85, depthTest: false }),
    );
    lock.rotation.x = -Math.PI / 2;
    lock.renderOrder = 11;
    lock.visible = false;
    this.lockRing = lock;
    this.root.add(lock);
  }

  // ---- picking -----------------------------------------------------------

  groundPoint(clientX, clientY, planeY = 0) {
    const rect = this.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(plane, hit)) return null;
    return { x: hit.x, y: hit.z };
  }

  // ---- per-frame sync ----------------------------------------------------

  update(dt, ui) {
    const g = this.game;
    this.time += dt;
    this.controls.update();
    this.animateWater();
    if (this.wallVersion !== g.structVersion) this.syncWalls();
    if (this.claimVersion !== g.claimVersion) this.syncClaimTint();
    if (this.scorchVersion !== g.scorchVersion) this.syncScorch();
    this.animateScorch(dt);
    this.syncKeeps(ui);
    this.syncBonus();
    this.syncEmplacements(dt);
    this.syncShips(dt);
    this.syncSappers(dt);
    this.syncProjectiles();
    this.syncGhosts(ui);
    this.effects.update(dt);

    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5);
      const s = this.shake * 0.12;
      this.root.position.set((Math.random() - 0.5) * s, 0, (Math.random() - 0.5) * s);
    } else {
      this.root.position.set(0, 0, 0);
    }
    this.renderer.render(this.scene, this.camera);
  }

  animateWater() {
    const pos = this.water.geometry.attributes.position;
    const base = this.waterBase;
    const t = this.time;
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3];
      const z = base[i * 3 + 2];
      pos.array[i * 3 + 1] = Math.sin(x * 0.7 + t * 1.3) * 0.05 + Math.cos(z * 0.9 + t * 1.1) * 0.05;
    }
    pos.needsUpdate = true;
    this.water.geometry.computeVertexNormals();
  }

  syncWalls() {
    const g = this.game;
    let k = 0;
    for (let i = 0; i < g.structures.length; i++) {
      if (g.structures[i] !== S.WALL) continue;
      const x = i % g.w;
      const y = (i - x) / g.w;
      this.dummy.position.set(x + 0.5, 0, y + 0.5);
      this.dummy.scale.set(1, 0.92 + hash(i) * 0.16, 1);
      this.dummy.updateMatrix();
      this.walls.setMatrixAt(k, this.dummy.matrix);
      this.tmpColor.setHSL(0.09, 0.08, 0.56 + (hash(i * 5) - 0.5) * 0.1);
      this.walls.setColorAt(k, this.tmpColor);
      k++;
    }
    this.dummy.scale.set(1, 1, 1);
    this.walls.count = k;
    this.walls.instanceMatrix.needsUpdate = true;
    if (this.walls.instanceColor) this.walls.instanceColor.needsUpdate = true;
    this.walls.computeBoundingSphere();
    this.wallVersion = this.game.structVersion;
  }

  animateScorch(dt) {
    for (const [x, y, z] of this.scorchTiles) {
      if (Math.random() < dt * 0.6) {
        this.effects.burst(x, y + 0.05, z, { count: 1, color: 0xff7a22, speed: 0.15, up: 1.2, gravity: -0.3, size: 0.07, life: 0.9 });
      }
    }
  }

  syncClaimTint() {
    const g = this.game;
    const tint = new THREE.Color(COLORS.playerLight);
    for (let i = 0; i < this.baseColors.length; i++) {
      this.tmpColor.copy(this.baseColors[i]);
      if (g.claimed[i]) this.tmpColor.lerp(tint, 0.38);
      this.terrain.setColorAt(i, this.tmpColor);
    }
    this.terrain.instanceColor.needsUpdate = true;
    this.claimVersion = g.claimVersion;
  }

  syncKeeps(ui) {
    const g = this.game;
    g.keeps.forEach((k, i) => {
      const v = this.keepViews[i];
      const hover = g.phase === PHASE.MUSTER && ui && ui.hoverKeep === k.id;
      v.bodyMat.emissive.setHex(hover ? 0x5a5030 : 0x000000);
      const held = k.held && !k.ruined;
      v.roofMat.color.setHex(held ? COLORS.player : COLORS.neutralRoof);
      v.flagMat.color.setHex(k.home ? 0xf2c230 : held ? COLORS.player : 0xe8e2d0);
      v.flag.rotation.y = Math.sin(this.time * 2 + i) * 0.25;
      if (k.ruined) {
        v.roofs.forEach((r) => (r.visible = false));
        v.flag.visible = false;
        v.bodyMat.color.setHex(0x5b554e);
        v.group.rotation.z = 0.06;
      }
    });
  }

  syncBonus() {
    const g = this.game;
    g.bonusPlots.forEach((b, i) => {
      const v = this.bonusViews[i];
      const lit = g.claimed[g.idx(b.x, b.y)];
      v.gem.rotation.y = this.time * 1.5;
      v.gem.position.y = 0.55 + Math.sin(this.time * 2 + i) * 0.06;
      v.gem.material.emissive.setHex(lit ? 0xb08000 : 0x4a3400);
      v.group.visible = g.structures[g.idx(b.x, b.y)] !== S.WALL;
    });
  }

  syncEmplacements(dt) {
    const g = this.game;
    const live = new Set();
    for (const e of g.emplacements) {
      live.add(e.id);
      let v = this.emplViews.get(e.id);
      if (!v) {
        v = makeWeapon(e.kind);
        v.group.position.set(e.x + 1, 0, e.y + 1);
        v.turret.rotation.y = -e.facing;
        this.root.add(v.group);
        this.emplViews.set(e.id, v);
      }
      const target = -e.facing;
      let d = target - v.turret.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      v.turret.rotation.y += d * Math.min(1, dt * 12);
      v.animate(e.ready, dt, this.time);
      if (e.hp < e.maxHp && Math.random() < dt * 2) {
        this.effects.burst(e.x + 1, 0.6, e.y + 1, { count: 1, color: 0x555555, speed: 0.2, up: 1.2, gravity: -0.5, size: 0.25, life: 1.4 });
      }
    }
    for (const [id, v] of this.emplViews) {
      if (!live.has(id)) {
        this.root.remove(v.group);
        this.emplViews.delete(id);
      }
    }
  }

  syncShips(dt) {
    const g = this.game;
    const live = new Set();
    for (const s of g.ships) {
      live.add(s.id);
      let v = this.shipViews.get(s.id);
      if (!v) {
        v = makeShip(s.type, g.stage, s.armoured);
        v.angle = -Math.atan2(s.hy, s.hx);
        this.root.add(v.group);
        this.shipViews.set(s.id, v);
      }
      if (s.sinking === 0) {
        const target = -Math.atan2(s.hy, s.hx);
        let d = target - v.angle;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        v.angle += d * Math.min(1, dt * 3);
      }
      const bob = Math.sin(this.time * 2 + s.id) * 0.05;
      v.group.position.set(s.x, WATER_Y + 0.05 + bob - s.sinking * 0.45, s.y);
      v.group.rotation.set(Math.sin(this.time * 1.6 + s.id) * 0.04 + s.sinking * 0.5, v.angle, s.sinking * 0.25);
      if (v.troops) v.troops.visible = !s.landed;
      if (v.radar) v.radar.rotation.y = this.time * 3;
      if (v.flame) {
        const f = 1 + Math.sin(this.time * 17 + s.id) * 0.15;
        v.flame.scale.set(f, 1 + Math.sin(this.time * 11 + s.id * 3) * 0.25, f);
        v.flame.visible = s.sinking === 0;
      }
      if (v.pennant) v.pennant.rotation.y = Math.sin(this.time * 3) * 0.3;
      if (s.sinking === 0) {
        for (const local of v.smoke) {
          if (Math.random() < dt * 5) {
            const wp = v.group.localToWorld(local.clone());
            this.effects.burst(wp.x, wp.y, wp.z, { count: 1, color: 0x3a3a3a, speed: 0.15, up: 1.0, gravity: -0.6, size: 0.22, life: 1.6, spread: 0.05 });
          }
        }
      }
      if (s.hits > 0 && s.sinking === 0 && Math.random() < dt * 3) {
        this.effects.burst(s.x, 0.4, s.y, { count: 1, color: 0x444444, speed: 0.2, up: 1.4, gravity: -0.6, size: 0.25, life: 1.2 });
      }
    }
    for (const [id, v] of this.shipViews) {
      if (!live.has(id)) {
        this.root.remove(v.group);
        this.shipViews.delete(id);
      }
    }
  }

  syncSappers(dt) {
    const g = this.game;
    const live = new Set();
    for (const sp of g.sappers) {
      live.add(sp.id);
      let v = this.sapperViews.get(sp.id);
      const tx = sp.x + 0.5;
      const tz = sp.y + 0.5;
      const ground = TOP[g.map.terrain[g.idx(sp.x, sp.y)]] ?? 0;
      if (!v) {
        v = makeSapper();
        v.group.position.set(tx, ground, tz);
        this.root.add(v.group);
        this.sapperViews.set(sp.id, v);
      }
      const p = v.group.position;
      const dx = tx - p.x;
      const dz = tz - p.z;
      const dist = Math.hypot(dx, dz);
      const step = Math.min(dist, dt * 1.6);
      if (dist > 0.01) {
        p.x += (dx / dist) * step;
        p.z += (dz / dist) * step;
        v.group.rotation.y = Math.atan2(-dz, dx);
      }
      p.y += (ground - p.y) * Math.min(1, dt * 8);
      const working = sp.digTarget >= 0 || sp.wreckTimer > 0;
      v.body.position.y = dist > 0.01 ? Math.abs(Math.sin(this.time * 12 + sp.id)) * 0.05 : 0;
      v.pick.rotation.x = working ? Math.sin(this.time * 14) * 1.1 : 0;
      if (working && sp.digTarget >= 0) {
        const wx = sp.digTarget % g.w;
        const wy = (sp.digTarget - wx) / g.w;
        v.group.rotation.y = Math.atan2(-(wy - sp.y), wx - sp.x);
        if (Math.random() < dt * 4) this.effects.burst(wx + 0.5, 0.5, wy + 0.5, { count: 2, color: 0x9a948a, speed: 1, up: 2, size: 0.08, life: 0.5 });
      }
    }
    for (const [id, v] of this.sapperViews) {
      if (!live.has(id)) {
        this.root.remove(v.group);
        this.sapperViews.delete(id);
      }
    }
  }

  projectilePos(p, t, out) {
    const g = this.game;
    const endY = g.waterAt(p.x1, p.y1) ? WATER_Y : 0.3;
    return out.set(
      p.x0 + (p.x1 - p.x0) * t,
      p.z0 * (1 - t) + endY * t + 4 * p.apex * t * (1 - t),
      p.y0 + (p.y1 - p.y0) * t,
    );
  }

  syncProjectiles() {
    const g = this.game;
    const live = new Set();
    const ahead = new THREE.Vector3();
    for (const p of g.projectiles) {
      live.add(p.id);
      let m = this.projViews.get(p.id);
      if (!m) {
        m = makeProjectile(p.kind, p.owner);
        this.root.add(m);
        this.projViews.set(p.id, m);
      }
      m.visible = p.t >= 0;
      if (p.t < 0) continue;
      const t = Math.min(1, p.t / p.dur);
      this.projectilePos(p, t, m.position);
      if (m.userData.pointed) {
        this.projectilePos(p, Math.min(1.02, t + 0.02), ahead);
        m.lookAt(ahead);
        if (m.userData.trail && Math.random() < 0.8) {
          this.effects.burst(m.position.x, m.position.y, m.position.z, { count: 1, color: 0xd8d8d8, speed: 0.1, up: 0.3, gravity: -0.2, size: 0.16, life: 0.8, spread: 0.02 });
        }
      } else {
        m.rotation.set(t * 9, t * 7, 0);
      }
      if (p.kind === 'fire' && Math.random() < 0.6) {
        this.effects.burst(m.position.x, m.position.y, m.position.z, { count: 1, color: 0xff8a2a, speed: 0.1, up: 0.2, gravity: -0.4, size: 0.1, life: 0.4, spread: 0.02 });
      }
    }
    for (const [id, m] of this.projViews) {
      if (!live.has(id)) {
        this.root.remove(m);
        this.projViews.delete(id);
      }
    }
  }

  syncGhosts(ui) {
    const g = this.game;
    this.pieceGhost.count = 0;
    this.previewTint.count = 0;
    this.emplGhost.visible = false;
    this.reticle.visible = false;
    this.lockRing.visible = false;
    if (!ui || !ui.hasCursor || g.warning) return;

    if (g.phase === PHASE.MEND && ui.pieceCells) {
      const [ox, oy] = ui.pieceAnchor;
      ui.pieceCells.forEach(([cx, cy], k) => {
        this.dummy.position.set(ox + cx + 0.5, 0.36, oy + cy + 0.5);
        this.dummy.updateMatrix();
        this.pieceGhost.setMatrixAt(k, this.dummy.matrix);
      });
      this.pieceGhost.count = ui.pieceCells.length;
      this.pieceGhost.material.color.setHex(ui.pieceValid ? 0x66ff88 : 0xff5544);
      this.pieceGhost.instanceMatrix.needsUpdate = true;
      const prev = ui.preview || [];
      prev.forEach((i, k) => {
        const x = i % g.w;
        const y = (i - x) / g.w;
        const top = TOP[g.map.terrain[i]];
        this.dummy.position.set(x + 0.5, top + 0.03, y + 0.5);
        this.dummy.updateMatrix();
        this.previewTint.setMatrixAt(k, this.dummy.matrix);
      });
      this.previewTint.count = prev.length;
      this.previewTint.instanceMatrix.needsUpdate = true;
    } else if (g.phase === PHASE.ARM && g.armLeft > 0 && ui.emplAnchor) {
      const [x, y] = ui.emplAnchor;
      this.emplGhost.visible = true;
      this.emplGhost.position.set(x + 1, 0.25, y + 1);
      this.emplGhost.material.color.setHex(ui.emplValid ? 0x66ff88 : 0xff5544);
    } else if (g.phase === PHASE.SIEGE) {
      const water = g.waterAt(ui.fx, ui.fy);
      this.reticle.visible = true;
      this.reticle.position.set(ui.fx, (water ? WATER_Y : 0) + 0.06, ui.fy);
      const locked = ui.lockId != null && g.ships.find((s) => s.id === ui.lockId);
      if (locked) {
        this.lockRing.visible = true;
        this.lockRing.position.set(locked.x, WATER_Y + 0.1, locked.y);
        const pulse = 1 + Math.sin(this.time * 8) * 0.08;
        this.lockRing.scale.set(pulse, pulse, pulse);
      }
      this.reticle.rotation.y = this.time * 0.8;
      this.reticleMat.color.setHex(ui.reticleOk ? 0xffffff : 0xff5544);
    }
  }

  // ---- event effects -----------------------------------------------------

  handleEvents(events) {
    const fx = this.effects;
    for (const e of events) {
      switch (e.type) {
        case 'impact':
          if (e.owner === 'player' && GUNPOWDER.has(e.kind)) {
            const big = e.kind === 'mortar' || e.kind === 'missile';
            const y = e.water ? WATER_Y : 0.1;
            fx.burst(e.x, y, e.y, { count: big ? 22 : 12, color: 0xffa040, speed: big ? 2.6 : 1.8, up: 2.5, size: big ? 0.2 : 0.14, life: 0.45 });
            fx.burst(e.x, y + 0.2, e.y, { count: big ? 12 : 6, color: 0x4a4a4a, speed: 0.8, up: 1.4, gravity: -0.4, size: big ? 0.4 : 0.28, life: 1.3 });
            if (big) this.shake = Math.max(this.shake, 0.2);
          }
          if (e.water) {
            fx.burst(e.x, WATER_Y, e.y, { count: e.owner === 'player' ? 16 : 8, color: 0xdff4ff, speed: 1.4, up: 4.5, size: 0.14, life: 0.9 });
          } else {
            fx.burst(e.x, 0.1, e.y, { count: 10, color: 0x8b6b45, speed: 1.6, up: 3, size: 0.12, life: 0.7 });
          }
          if (e.owner === 'enemy') this.shake = Math.max(this.shake, 0.25);
          break;
        case 'wallBroken':
          fx.burst(e.x, 0.5, e.y, { count: 18, color: 0xa49d90, speed: 2.4, up: 4, size: 0.18, life: 1.0 });
          this.shake = Math.max(this.shake, 0.4);
          break;
        case 'shipHit':
          fx.burst(e.x, 0.2, e.y, { count: 12, color: 0x7a4c28, speed: 2, up: 3.5, size: 0.12, life: 0.9 });
          break;
        case 'sink':
          fx.burst(e.x, WATER_Y, e.y, { count: 30, color: 0xdff4ff, speed: 2.2, up: 5, size: 0.16, life: 1.2 });
          fx.burst(e.x, 0.2, e.y, { count: 14, color: 0x6b4426, speed: 2.5, up: 3, size: 0.16, life: 1.4 });
          break;
        case 'sapperKilled':
          fx.burst(e.x, 0.3, e.y, { count: 10, color: 0xa02a22, speed: 1.4, up: 2.5, size: 0.08, life: 0.7 });
          break;
        case 'fire': {
          const v = this.emplViews.get(e.emplId);
          if (v) v.kick();
          if (GUNPOWDER.has(e.kind)) {
            const a = Math.atan2(e.ty - e.y, e.tx - e.x);
            const mx = e.x + Math.cos(a) * 0.9;
            const mz = e.y + Math.sin(a) * 0.9;
            fx.burst(mx, 0.8, mz, { count: 8, color: 0xffc060, speed: 1.6, up: 1.2, size: 0.12, life: 0.25 });
            fx.burst(mx, 0.8, mz, { count: 8, color: 0x8a8a8a, speed: 0.7, up: 1.0, gravity: -0.4, size: 0.3, life: 1.4 });
          } else {
            fx.burst(e.x, 0.3, e.y, { count: 6, color: 0xb59b74, speed: 1, up: 1.5, size: 0.12, life: 0.6 });
          }
          break;
        }
        case 'scorched':
          fx.burst(e.x, 0.2, e.y, { count: 16, color: 0xff7a22, speed: 1.4, up: 2.5, size: 0.14, life: 0.7 });
          fx.burst(e.x, 0.3, e.y, { count: 6, color: 0x333333, speed: 0.5, up: 1.4, gravity: -0.5, size: 0.3, life: 1.6 });
          break;
        case 'shipFire':
          fx.burst(e.x, 0.5, e.y, { count: 5, color: 0x777777, speed: 0.6, up: 1.5, gravity: -0.5, size: 0.18, life: 0.8 });
          break;
        case 'emplLost':
          fx.burst(e.x, 0.5, e.y, { count: 24, color: 0x8a5a32, speed: 2.4, up: 4, size: 0.16, life: 1.1 });
          break;
        case 'keepWrecked':
          fx.burst(e.x, 1, e.y, { count: 40, color: 0x8f877a, speed: 3, up: 5, size: 0.22, life: 1.4 });
          this.shake = 0.8;
          break;
        case 'pieceDropped':
          for (const [x, y] of e.tiles) fx.burst(x + 0.5, 0.05, y + 0.5, { count: 4, color: 0xc8bfae, speed: 1.2, up: 1.2, size: 0.1, life: 0.5 });
          break;
        case 'landing':
          fx.burst(e.x + 0.5, -0.1, e.y + 0.5, { count: 12, color: 0xe5d4a0, speed: 1.5, up: 2, size: 0.1, life: 0.7 });
          break;
        default:
          break;
      }
    }
  }
}
