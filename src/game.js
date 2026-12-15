import { CONFIG } from './config.js';
import { makeRng } from './rng.js';
import { generateMap } from './map.js';
import { computeClaim } from './enclosure.js';
import { randomPiece, rotateCells } from './pieces.js';
import { T, S, DIR4 } from './grid.js';

export const PHASE = {
  MUSTER: 'muster',
  ARM: 'arm',
  SIEGE: 'siege',
  MEND: 'mend',
  OVER: 'over',
};

const HEADINGS = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
].map(([x, y]) => {
  const l = Math.hypot(x, y);
  return [x / l, y / l];
});

// Game holds the whole simulation and knows nothing about rendering. The view
// reads its state each frame and drains `events` for effects and sounds.
export class Game {
  constructor({ seed = (Math.random() * 2 ** 32) >>> 0, cfg = CONFIG } = {}) {
    this.cfg = cfg;
    this.seed = seed >>> 0;
    this.rng = makeRng(this.seed ^ 0x9e3779b9);
    this.map = generateMap(this.seed, cfg);
    this.w = this.map.w;
    this.h = this.map.h;
    const n = this.w * this.h;
    this.structures = new Uint8Array(n);
    this.owner = new Int32Array(n).fill(-1);
    this.claimed = new Uint8Array(n);
    this.structVersion = 0;
    this.claimVersion = 0;

    this.keeps = this.map.keeps.map((k, id) => ({
      id,
      x: k.x,
      y: k.y,
      ring: k.ring,
      held: false,
      home: false,
      ruined: false,
    }));
    for (const k of this.keeps) {
      for (const i of this.keepTiles(k)) {
        this.structures[i] = S.KEEP;
        this.owner[i] = k.id;
      }
    }
    this.bonusPlots = this.map.bonusPlots.map((b) => ({ ...b, claimed: false }));

    this.emplacements = [];
    this.ships = [];
    this.sappers = [];
    this.projectiles = [];
    this.nextId = 1;

    this.phase = PHASE.MUSTER;
    this.phaseTime = 0;
    this.phaseLength = 0;
    this.round = 0;
    this.stage = cfg.stage;
    this.score = 0;
    this.sunk = 0;
    this.sappersKilled = 0;
    this.wavesSpawned = 0;
    this.armLeft = 0;
    this.armGranted = 0;
    this.firstArm = true;
    this.armEndDelay = -1;
    this.fireRotation = 0;
    this.stageWon = false;
    this.result = null;
    this.piece = null;
    this.nextPiece = null;
    this.events = [];
    this.sapperField = null;
    this.sapperFieldKey = '';
    this.lastMend = null;
  }

  // ---- helpers -----------------------------------------------------------

  idx(x, y) {
    return y * this.w + x;
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  terrainAt(x, y) {
    return this.map.terrain[this.idx(x, y)];
  }

  keepTiles(k) {
    return [this.idx(k.x, k.y), this.idx(k.x + 1, k.y), this.idx(k.x, k.y + 1), this.idx(k.x + 1, k.y + 1)];
  }

  keepAt(tx, ty) {
    if (!this.inBounds(tx, ty)) return null;
    const i = this.idx(tx, ty);
    return this.structures[i] === S.KEEP ? this.keeps[this.owner[i]] : null;
  }

  sapperAt(x, y) {
    return this.sappers.some((s) => s.x === x && s.y === y);
  }

  emit(type, data = {}) {
    this.events.push({ type, ...data });
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  setStructure(i, kind, owner = -1) {
    this.structures[i] = kind;
    this.owner[i] = owner;
    this.structVersion++;
  }

  recomputeClaim() {
    this.claimed = computeClaim(this.map, this.structures);
    this.claimVersion++;
  }

  shipsAfloat() {
    return this.ships.filter((s) => s.sinking === 0).length;
  }

  heldKeeps() {
    return this.keeps.filter((k) => k.held);
  }

  enterPhase(phase, length) {
    this.phase = phase;
    this.phaseTime = length;
    this.phaseLength = length;
    this.emit('phase', { phase });
  }

  // ---- Muster ------------------------------------------------------------

  chooseKeep(tx, ty) {
    if (this.phase !== PHASE.MUSTER) return false;
    const keep = this.keepAt(tx, ty);
    if (!keep) return false;
    keep.home = true;
    this.buildRing(keep);
    this.recomputeClaim();
    this.updateHeld();
    this.emit('homeChosen', { keep: keep.id });
    this.enterArm();
    return true;
  }

  buildRing(keep) {
    const { x0, y0, x1, y1 } = keep.ring;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (x !== x0 && x !== x1 && y !== y0 && y !== y1) continue;
        const i = this.idx(x, y);
        if (this.map.terrain[i] === T.LAND && this.structures[i] === S.NONE) this.setStructure(i, S.WALL);
      }
    }
  }

  updateHeld() {
    for (const k of this.keeps) {
      k.held = !k.ruined && this.keepTiles(k).every((i) => this.claimed[i]);
    }
  }

  // ---- Arm ---------------------------------------------------------------

  enterArm() {
    const a = this.cfg.arm;
    let grant;
    if (this.firstArm) {
      grant = a.firstArm;
    } else {
      grant = 0;
      for (const k of this.heldKeeps()) grant += k.home ? a.homeKeep : a.otherKeep;
    }
    this.firstArm = false;
    this.armLeft = grant;
    this.armGranted = grant;
    this.armEndDelay = -1;
    this.round++;
    this.enterPhase(PHASE.ARM, this.cfg.timers.arm);
  }

  canPlaceEmplacement(x, y) {
    if (this.phase !== PHASE.ARM || this.armLeft <= 0) return false;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const tx = x + dx;
        const ty = y + dy;
        if (!this.inBounds(tx, ty)) return false;
        const i = this.idx(tx, ty);
        if (!this.claimed[i] || this.structures[i] !== S.NONE) return false;
        if (this.sapperAt(tx, ty)) return false;
      }
    }
    return true;
  }

  placeEmplacement(x, y) {
    if (!this.canPlaceEmplacement(x, y)) return false;
    const e = {
      id: this.nextId++,
      x,
      y,
      hp: this.cfg.catapult.hp,
      ready: true,
      facing: -Math.PI / 2,
    };
    this.emplacements.push(e);
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) this.setStructure(this.idx(x + dx, y + dy), S.EMPL, e.id);
    this.armLeft--;
    this.emit('emplPlaced', { id: e.id, x: x + 1, y: y + 1 });
    if (this.armLeft === 0) this.armEndDelay = 0.8;
    return true;
  }

  endArm() {
    if (this.phase !== PHASE.ARM) return;
    if (this.wavesSpawned === 0) this.spawnWave();
    for (const e of this.emplacements) e.ready = true;
    for (const s of this.ships) {
      const [a, b] = this.cfg.ships.skiff.firstShot;
      s.fireTimer = this.rng.range(a, b);
    }
    this.enterPhase(PHASE.SIEGE, this.cfg.timers.siege);
  }

  // ---- Siege -------------------------------------------------------------

  emplacementCenter(e) {
    return [e.x + 1, e.y + 1];
  }

  // Returns the emplacement that would fire at (fx, fy), without firing it.
  nextShooter(fx, fy) {
    const n = this.emplacements.length;
    for (let k = 0; k < n; k++) {
      const e = this.emplacements[(this.fireRotation + k) % n];
      if (!e.ready) continue;
      const [cx, cy] = this.emplacementCenter(e);
      if (Math.hypot(fx - cx, fy - cy) <= this.cfg.catapult.range) return e;
    }
    return null;
  }

  readyCount() {
    return this.emplacements.filter((e) => e.ready).length;
  }

  fire(fx, fy) {
    if (this.phase !== PHASE.SIEGE) return false;
    const e = this.nextShooter(fx, fy);
    if (!e) {
      this.emit('noShot', { x: fx, y: fy, reason: this.readyCount() ? 'range' : 'reload' });
      return false;
    }
    const c = this.cfg.catapult;
    const [cx, cy] = this.emplacementCenter(e);
    const d = Math.hypot(fx - cx, fy - cy);
    e.ready = false;
    e.facing = Math.atan2(fy - cy, fx - cx);
    this.fireRotation = (this.emplacements.indexOf(e) + 1) % this.emplacements.length;
    const p = {
      id: this.nextId++,
      owner: 'player',
      emplId: e.id,
      x0: cx,
      y0: cy,
      z0: 0.9,
      x1: fx,
      y1: fy,
      t: 0,
      dur: c.flightBase + d * c.flightPerTile,
      apex: c.apexBase + d * c.apexPerTile,
    };
    this.projectiles.push(p);
    this.emit('fire', { emplId: e.id, x: cx, y: cy, tx: fx, ty: fy });
    return true;
  }

  spawnWave() {
    const f = this.cfg.fleet;
    const want = this.wavesSpawned === 0 ? f.firstWave : this.rng.int(f.waveMin, f.waveMax);
    const room = Math.max(0, f.maxShips - this.shipsAfloat());
    const count = Math.min(want, room);
    for (let k = 0; k < count; k++) {
      const type =
        this.map.landingSites.length && this.rng.chance(f.bargeChance) ? 'barge' : 'skiff';
      this.spawnShip(type);
    }
    this.wavesSpawned++;
    this.emit('wave', { n: this.wavesSpawned, count });
  }

  spawnShip(type) {
    const spec = this.cfg.ships[type];
    for (let tries = 0; tries < 40; tries++) {
      const x = this.rng.range(1.5, this.w - 1.5);
      const y = this.rng.range(0.6, 4.5);
      if (this.terrainAt(Math.floor(x), Math.floor(y)) !== T.WATER) continue;
      if (this.ships.some((s) => Math.hypot(s.x - x, s.y - y) < 1.8)) continue;
      const [hx, hy] = HEADINGS[2];
      const ship = {
        id: this.nextId++,
        type,
        x,
        y,
        hx,
        hy,
        hits: 0,
        maxHits: spec.hits,
        speed: spec.speed,
        fireTimer: 99,
        turnTimer: this.rng.range(1, 3),
        blocked: 0,
        detour: 0,
        sinking: 0,
        landed: false,
        target: type === 'barge' ? this.rng.pick(this.map.landingSites) : null,
      };
      this.ships.push(ship);
      return ship;
    }
    return null;
  }

  waterAt(x, y) {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    return this.inBounds(tx, ty) && this.terrainAt(tx, ty) === T.WATER;
  }

  shipCanMove(s, nx, ny) {
    if (nx < 0.5 || ny < 0.4 || nx > this.w - 0.5 || ny > this.h - 0.5) return false;
    if (!this.waterAt(nx, ny) || !this.waterAt(nx + s.hx * 0.75, ny + s.hy * 0.75)) return false;
    for (const o of this.ships) {
      if (o === s) continue;
      const dNew = Math.hypot(o.x - nx, o.y - ny);
      if (dNew < 1.5 && dNew < Math.hypot(o.x - s.x, o.y - s.y)) return false;
    }
    return true;
  }

  randomHeading(s) {
    // Ships drift toward the coast (down the map) more often than away.
    const weighted = HEADINGS.map((h) => [h, h[1] > 0.1 ? 3 : h[1] < -0.1 ? 1 : 2]);
    const [hx, hy] = this.rng.weighted(weighted);
    s.hx = hx;
    s.hy = hy;
  }

  updateShips(dt) {
    for (const s of this.ships) {
      if (s.sinking > 0) continue;
      if (s.type === 'barge' && !s.landed && s.target) {
        const tx = s.target.ax + 0.5;
        const ty = s.target.ay + 0.5;
        const d = Math.hypot(tx - s.x, ty - s.y);
        if (d < 1.0 || (d < 2.2 && s.blocked > 0.4)) {
          this.landSappers(s);
        } else if (s.detour > 0) {
          s.detour -= dt;
        } else {
          const a = Math.round(Math.atan2(ty - s.y, tx - s.x) / (Math.PI / 4));
          [s.hx, s.hy] = HEADINGS[(a + 8) % 8];
        }
      } else {
        s.turnTimer -= dt;
        if (s.turnTimer <= 0) {
          this.randomHeading(s);
          s.turnTimer = this.rng.range(2.5, 5);
        }
      }

      const step = s.speed * dt;
      const nx = s.x + s.hx * step;
      const ny = s.y + s.hy * step;
      if (this.shipCanMove(s, nx, ny)) {
        s.x = nx;
        s.y = ny;
        s.blocked = 0;
      } else {
        s.blocked += dt;
        if (s.blocked > 0.7) {
          this.randomHeading(s);
          s.blocked = s.type === 'barge' ? 0.41 : 0;
          if (s.type === 'barge' && !s.landed) s.detour = 1.2;
          s.turnTimer = this.rng.range(1.5, 3);
        }
      }

      if (s.type === 'skiff') {
        s.fireTimer -= dt;
        if (s.fireTimer <= 0) {
          const spec = this.cfg.ships.skiff;
          this.shipFire(s, spec.range);
          s.fireTimer = this.rng.range(spec.fireMin, spec.fireMax);
        }
      }
    }
  }

  shipFire(s, range) {
    const walls = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.structures[this.idx(x, y)] !== S.WALL) continue;
        if (Math.hypot(x + 0.5 - s.x, y + 0.5 - s.y) <= range) walls.push([x, y]);
      }
    }
    const empls = this.emplacements.filter((e) => Math.hypot(e.x + 1 - s.x, e.y + 1 - s.y) <= range);
    let target = null;
    if (empls.length && (this.rng.chance(0.3) || !walls.length)) {
      const e = this.rng.pick(empls);
      target = [e.x + this.rng.int(0, 1), e.y + this.rng.int(0, 1)];
    } else if (walls.length) {
      target = this.rng.pick(walls);
    }
    if (!target) return;
    let [tx, ty] = target;
    if (this.rng.chance(this.cfg.shipShot.missChance)) {
      const [dx, dy] = this.rng.pick(DIR4);
      tx += dx;
      ty += dy;
    }
    this.projectiles.push({
      id: this.nextId++,
      owner: 'enemy',
      x0: s.x,
      y0: s.y,
      z0: 0.4,
      x1: tx + 0.5,
      y1: ty + 0.5,
      t: 0,
      dur: this.cfg.shipShot.flight,
      apex: this.cfg.shipShot.apex,
    });
    this.emit('shipFire', { id: s.id, x: s.x, y: s.y });
  }

  landSappers(ship) {
    ship.landed = true;
    ship.turnTimer = 0;
    const site = ship.target;
    const want = this.cfg.ships.barge.sappers;
    const seen = new Set([this.idx(site.x, site.y)]);
    const queue = [[site.x, site.y]];
    const spots = [];
    while (queue.length && spots.length < want && seen.size < 200) {
      const [x, y] = queue.shift();
      const i = this.idx(x, y);
      const t = this.map.terrain[i];
      if ((t === T.SAND || t === T.LAND) && this.structures[i] === S.NONE && !this.sapperAt(x, y)) spots.push([x, y]);
      for (const [dx, dy] of DIR4) {
        const nx = x + dx;
        const ny = y + dy;
        if (!this.inBounds(nx, ny)) continue;
        const j = this.idx(nx, ny);
        const tj = this.map.terrain[j];
        if (seen.has(j) || tj === T.WATER || tj === T.ROCK) continue;
        seen.add(j);
        queue.push([nx, ny]);
      }
    }
    for (const [x, y] of spots) {
      this.sappers.push({
        id: this.nextId++,
        x,
        y,
        stepTimer: this.rng.range(0.5, 1.5),
        digTarget: -1,
        digTimer: 0,
        wreckTimer: 0,
      });
    }
    if (spots.length) this.emit('landing', { x: site.x, y: site.y, count: spots.length });
  }

  updateProjectiles(dt) {
    const done = [];
    for (const p of this.projectiles) {
      p.t += dt;
      if (p.t >= p.dur) done.push(p);
    }
    if (!done.length) return;
    this.projectiles = this.projectiles.filter((p) => p.t < p.dur);
    for (const p of done) {
      if (p.owner === 'player') this.playerImpact(p);
      else this.enemyImpact(p);
    }
  }

  playerImpact(p) {
    const e = this.emplacements.find((x) => x.id === p.emplId);
    if (e) e.ready = true;
    const c = this.cfg.catapult;
    const water = this.waterAt(p.x1, p.y1);
    this.emit('impact', { owner: 'player', x: p.x1, y: p.y1, water });
    for (const s of this.ships) {
      if (s.sinking > 0) continue;
      if (Math.hypot(s.x - p.x1, s.y - p.y1) <= c.splash + 0.45) {
        s.hits++;
        this.emit('shipHit', { id: s.id, x: s.x, y: s.y });
        if (s.hits >= s.maxHits) this.sinkShip(s);
      }
    }
    for (const sp of [...this.sappers]) {
      if (Math.hypot(sp.x + 0.5 - p.x1, sp.y + 0.5 - p.y1) <= c.splash) this.killSapper(sp, 'shot');
    }
  }

  sinkShip(s) {
    s.sinking = 0.0001;
    this.sunk++;
    this.score += this.cfg.score.shipPerHit * s.maxHits;
    this.emit('sink', { id: s.id, x: s.x, y: s.y, type: s.type, points: this.cfg.score.shipPerHit * s.maxHits });
    if (this.sunk >= this.cfg.fleet.quota && !this.stageWon) {
      this.stageWon = true;
      this.emit('quota', {});
    }
  }

  killSapper(sp, how) {
    this.sappers = this.sappers.filter((x) => x !== sp);
    this.sappersKilled++;
    this.score += this.cfg.score.sapper;
    this.emit('sapperKilled', { x: sp.x + 0.5, y: sp.y + 0.5, how, points: this.cfg.score.sapper });
  }

  enemyImpact(p) {
    const tx = Math.floor(p.x1);
    const ty = Math.floor(p.y1);
    const water = this.waterAt(p.x1, p.y1);
    this.emit('impact', { owner: 'enemy', x: p.x1, y: p.y1, water });
    if (!this.inBounds(tx, ty)) return;
    const i = this.idx(tx, ty);
    if (this.structures[i] === S.WALL) {
      this.setStructure(i, S.NONE);
      this.emit('wallBroken', { x: tx + 0.5, y: ty + 0.5 });
    } else if (this.structures[i] === S.EMPL) {
      const e = this.emplacements.find((x) => x.id === this.owner[i]);
      if (e) {
        e.hp--;
        this.emit('emplHit', { id: e.id, x: e.x + 1, y: e.y + 1 });
        if (e.hp <= 0) this.removeEmplacement(e, 'destroyed');
      }
    }
  }

  removeEmplacement(e, why) {
    this.emplacements = this.emplacements.filter((x) => x !== e);
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) this.setStructure(this.idx(e.x + dx, e.y + dy), S.NONE);
    this.emit('emplLost', { id: e.id, x: e.x + 1, y: e.y + 1, why });
    if (this.fireRotation >= this.emplacements.length) this.fireRotation = 0;
  }

  updateSinking(dt) {
    for (const s of this.ships) if (s.sinking > 0) s.sinking += dt;
    this.ships = this.ships.filter((s) => s.sinking === 0 || s.sinking < 2.5);
  }

  endSiege() {
    this.projectiles = this.projectiles.filter((p) => p.owner === 'player');
    for (const sp of this.sappers) sp.digTarget = -1;
    if (!this.piece) this.piece = randomPiece(this.rng, this.cfg.pieces.weights);
    if (!this.nextPiece) this.nextPiece = randomPiece(this.rng, this.cfg.pieces.weights);
    this.enterPhase(PHASE.MEND, this.cfg.timers.mend);
  }

  // ---- Sappers -----------------------------------------------------------

  sapperNode(i) {
    const t = this.map.terrain[i];
    if (t !== T.LAND && t !== T.SAND) return false;
    const s = this.structures[i];
    return s === S.NONE || (s === S.WALL && this.phase === PHASE.SIEGE);
  }

  enterCost(i) {
    return this.structures[i] === S.WALL ? this.cfg.sapper.wallCost : 1;
  }

  // Distance-to-nearest-keep field, rebuilt whenever walls change or the phase flips.
  getSapperField() {
    const key = this.structVersion + ':' + this.phase + ':' + this.keeps.filter((k) => k.ruined).length;
    if (this.sapperField && this.sapperFieldKey === key) return this.sapperField;
    const { w, h } = this;
    const INF = 1e9;
    const dist = new Float64Array(w * h).fill(INF);
    const heap = new MinHeap();
    for (const k of this.keeps) {
      if (k.ruined) continue;
      for (let y = k.y - 1; y <= k.y + 2; y++) {
        for (let x = k.x - 1; x <= k.x + 2; x++) {
          const corner = (x === k.x - 1 || x === k.x + 2) && (y === k.y - 1 || y === k.y + 2);
          if (corner || !this.inBounds(x, y)) continue;
          const i = this.idx(x, y);
          if (this.structures[i] === S.KEEP || !this.sapperNode(i)) continue;
          dist[i] = 0;
          heap.push(0, i);
        }
      }
    }
    while (heap.size) {
      const [d, u] = heap.pop();
      if (d > dist[u]) continue;
      const cu = this.enterCost(u);
      const ux = u % w;
      const uy = (u - ux) / w;
      for (const [dx, dy] of DIR4) {
        const vx = ux + dx;
        const vy = uy + dy;
        if (!this.inBounds(vx, vy)) continue;
        const v = this.idx(vx, vy);
        if (!this.sapperNode(v)) continue;
        const nd = d + cu;
        if (nd < dist[v]) {
          dist[v] = nd;
          heap.push(nd, v);
        }
      }
    }
    this.sapperField = dist;
    this.sapperFieldKey = key;
    return dist;
  }

  adjacentKeep(sp) {
    for (const k of this.keeps) {
      if (k.ruined) continue;
      const nearX = sp.x >= k.x - 1 && sp.x <= k.x + 2;
      const nearY = sp.y >= k.y - 1 && sp.y <= k.y + 2;
      const corner = (sp.x === k.x - 1 || sp.x === k.x + 2) && (sp.y === k.y - 1 || sp.y === k.y + 2);
      if (nearX && nearY && !corner) return k;
    }
    return null;
  }

  updateSappers(dt) {
    if (!this.sappers.length) return;
    const siege = this.phase === PHASE.SIEGE;
    const sc = this.cfg.sapper;
    for (const sp of this.sappers) {
      const keep = this.adjacentKeep(sp);
      if (keep) {
        if (siege) {
          sp.wreckTimer += dt;
          if (sp.wreckTimer >= sc.wreckTime) {
            keep.ruined = true;
            keep.held = false;
            sp.wreckTimer = 0;
            this.emit('keepWrecked', { keep: keep.id, x: keep.x + 1, y: keep.y + 1 });
          }
        }
        continue;
      }
      sp.wreckTimer = 0;
      if (sp.digTarget >= 0) {
        if (!siege) {
          sp.digTarget = -1;
          continue;
        }
        sp.digTimer -= dt;
        if (sp.digTimer <= 0) {
          if (this.structures[sp.digTarget] === S.WALL) {
            this.setStructure(sp.digTarget, S.NONE);
            const x = sp.digTarget % this.w;
            this.emit('wallBroken', { x: x + 0.5, y: (sp.digTarget - x) / this.w + 0.5, by: 'sapper' });
          }
          sp.digTarget = -1;
        }
        continue;
      }
      sp.stepTimer -= dt;
      if (sp.stepTimer > 0) continue;
      sp.stepTimer = sc.stepTime;
      const field = this.getSapperField();
      let best = -1;
      let bestScore = Infinity;
      for (const [dx, dy] of DIR4) {
        const nx = sp.x + dx;
        const ny = sp.y + dy;
        if (!this.inBounds(nx, ny)) continue;
        const i = this.idx(nx, ny);
        if (!this.sapperNode(i) || field[i] >= 1e9 || this.sapperAt(nx, ny)) continue;
        const score = field[i] + this.enterCost(i);
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      }
      if (best < 0) continue;
      const here = this.inBounds(sp.x, sp.y) ? field[this.idx(sp.x, sp.y)] : Infinity;
      if (bestScore > here + 0.5 && here < 1e9) continue; // no progress available; wait
      if (this.structures[best] === S.WALL) {
        sp.digTarget = best;
        sp.digTimer = sc.digTime;
        this.emit('sapperDig', { x: sp.x, y: sp.y });
      } else {
        sp.x = best % this.w;
        sp.y = (best - sp.x) / this.w;
      }
    }
  }

  // ---- Mend --------------------------------------------------------------

  rotatePiece() {
    if (this.phase !== PHASE.MEND || !this.piece) return;
    this.piece = { ...this.piece, cells: rotateCells(this.piece.cells) };
    this.emit('rotate', {});
  }

  canPlacePiece(cells, ox, oy) {
    if (this.phase !== PHASE.MEND) return false;
    for (const [cx, cy] of cells) {
      const x = ox + cx;
      const y = oy + cy;
      if (!this.inBounds(x, y)) return false;
      const i = this.idx(x, y);
      if (this.map.terrain[i] !== T.LAND || this.structures[i] !== S.NONE) return false;
      if (this.sapperAt(x, y)) return false;
    }
    return true;
  }

  // Tiles a drop would newly claim (for the ghost outline).
  previewClaim(cells, ox, oy) {
    const extra = new Set(cells.map(([cx, cy]) => this.idx(ox + cx, oy + cy)));
    const next = computeClaim(this.map, this.structures, extra);
    const out = [];
    for (let i = 0; i < next.length; i++) if (next[i] && !this.claimed[i]) out.push(i);
    return out;
  }

  dropPiece(ox, oy) {
    if (!this.piece || !this.canPlacePiece(this.piece.cells, ox, oy)) return false;
    const tiles = this.piece.cells.map(([cx, cy]) => [ox + cx, oy + cy]);
    for (const [x, y] of tiles) this.setStructure(this.idx(x, y), S.WALL);
    const before = this.claimed.reduce((a, b) => a + b, 0);
    this.recomputeClaim();
    const after = this.claimed.reduce((a, b) => a + b, 0);
    this.piece = this.nextPiece;
    this.nextPiece = randomPiece(this.rng, this.cfg.pieces.weights);
    this.emit('pieceDropped', { tiles, newlyClaimed: Math.max(0, after - before) });
    return true;
  }

  resolveMend() {
    const sc = this.cfg.score;
    this.recomputeClaim();
    const lost = [];
    for (const e of [...this.emplacements]) {
      const ok = [0, 1].every((dy) => [0, 1].every((dx) => this.claimed[this.idx(e.x + dx, e.y + dy)]));
      if (!ok) {
        lost.push(e.id);
        this.removeEmplacement(e, 'unclaimed');
      }
    }
    let trapped = 0;
    for (const sp of [...this.sappers]) {
      if (this.claimed[this.idx(sp.x, sp.y)]) {
        this.killSapper(sp, 'walled');
        trapped++;
      }
    }
    this.updateHeld();
    let keepPts = 0;
    const held = this.heldKeeps();
    for (const k of held) keepPts += k.home ? sc.homeKeep : sc.keep;
    let tiles = 0;
    for (let i = 0; i < this.claimed.length; i++) if (this.claimed[i] && this.structures[i] !== S.KEEP) tiles++;
    let bonus = 0;
    for (const b of this.bonusPlots) {
      b.claimed = !!this.claimed[this.idx(b.x, b.y)] && !this.sapperAt(b.x, b.y);
      if (b.claimed) bonus += sc.bonus;
    }
    const gained = keepPts + tiles * sc.tile + bonus;
    this.score += gained;
    this.lastMend = { held: held.length, keepPts, tiles, tilePts: tiles * sc.tile, bonus, lost: lost.length, trapped, gained };
    this.emit('mendResult', this.lastMend);

    const f = this.cfg.fleet;
    if (!this.stageWon && this.wavesSpawned >= f.waves && this.shipsAfloat() < f.winAfloatBelow) {
      this.stageWon = true;
    }
    if (held.length === 0) {
      this.finish('lost');
    } else if (this.stageWon) {
      this.score += sc.stageClear * this.stage;
      this.finish('won');
    } else {
      if (this.wavesSpawned < f.waves) this.spawnWave();
      this.enterArm();
    }
  }

  finish(result) {
    this.result = result;
    this.projectiles = [];
    this.enterPhase(PHASE.OVER, 0);
    this.emit('gameOver', { result, score: this.score });
  }

  // ---- main tick ---------------------------------------------------------

  update(dt) {
    if (this.phase === PHASE.OVER || this.phase === PHASE.MUSTER) {
      this.updateSinking(dt);
      return;
    }
    this.phaseTime -= dt;
    this.updateSinking(dt);
    switch (this.phase) {
      case PHASE.ARM:
        if (this.armEndDelay >= 0) {
          this.armEndDelay -= dt;
          if (this.armEndDelay < 0) this.endArm();
        }
        if (this.phase === PHASE.ARM && this.phaseTime <= 0) this.endArm();
        break;
      case PHASE.SIEGE: {
        this.updateShips(dt);
        this.updateProjectiles(dt);
        this.updateSappers(dt);
        const playerShots = this.projectiles.some((p) => p.owner === 'player');
        const clear = this.shipsAfloat() === 0 && !playerShots;
        if (this.phaseTime <= 0 || clear) this.endSiege();
        break;
      }
      case PHASE.MEND:
        this.updateProjectiles(dt);
        this.updateSappers(dt);
        if (this.phaseTime <= 0) this.resolveMend();
        break;
      default:
        break;
    }
  }
}

class MinHeap {
  constructor() {
    this.k = [];
    this.v = [];
  }
  get size() {
    return this.k.length;
  }
  push(key, val) {
    const k = this.k;
    const v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop() {
    const k = this.k;
    const v = this.v;
    const top = [k[0], v[0]];
    const lk = k.pop();
    const lv = v.pop();
    if (k.length) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}
