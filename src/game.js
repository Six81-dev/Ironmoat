import { CONFIG } from './config.js';
import { makeRng } from './rng.js';
import { generateMap } from './map.js';
import { SIDES, waveSides } from './coasts.js';
import { computeClaim } from './enclosure.js';
import { randomPiece, rotateCells } from './pieces.js';
import { T, S, DIR4 } from './grid.js';
import { stageConfig } from './eras.js';
import { makePower, powerFull, chargePower, usePower, powerImpact, updatePlight } from './powers.js';
import { STORM, forecast, makeWeather, startWeather, updateWeather, windDrift, shine } from './weather.js';
import { makeUpgrade, applyUpgrade, readyIn, heavyEvery, masonStones } from './upgrades.js';
import { makeBoss, readyBoss, updateBoss, hitBoss, hullDistance, canFloat, findBosses } from './bosses.js';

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
  // `cfg` is the base config; the stage's era scales it (see eras.js).
  // `score` carries over between stages, and `retry` applies the retry perks.
  // `touch` is for touch-screen play, which gets a longer Mend, and `coast` is
  // the coast type (see coasts.js), which shapes the map and scales the score.
  // A chapter of The Last Keep (see lastkeep.js) brings its own `map`, and `run`:
  // { chapter, opening, left, tide, carry } with what the castle carries in.
  // Past the last era it also has `fleets` and `bosses`, the eras (by stage
  // number) that the ships and the bosses come from.
  constructor({ seed = (Math.random() * 2 ** 32) >>> 0, cfg = CONFIG, stage = 1, score = 0, retry = false, touch = false, coast = 'shore', map = null, run = null } = {}) {
    const base = cfg;
    cfg = stageConfig(base, stage, { retry, touch, coast });
    this.cfg = cfg;
    // Each era's numbers for its own ships.
    this.fleetEras = run?.fleets ?? [stage];
    this.bossEras = run?.bosses ?? [stage];
    this.fleets = new Map([...this.fleetEras, ...this.bossEras].map((n) => [n, n === stage ? cfg : stageConfig(base, n, { touch, coast })]));
    this.era = cfg.era;
    this.coast = cfg.coast;
    this.weapon = cfg.weapon;
    this.retry = retry;
    this.seed = seed >>> 0;
    this.rng = makeRng(this.seed ^ 0x9e3779b9);
    this.map = map ?? generateMap(this.seed, cfg);
    this.run = run;
    this.w = this.map.w;
    this.h = this.map.h;
    const n = this.w * this.h;
    this.structures = new Uint8Array(n);
    this.owner = new Int32Array(n).fill(-1);
    this.claimed = new Uint8Array(n);
    this.scorch = new Uint8Array(n); // rounds of burn left on each tile
    this.scorchVersion = 0;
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
    this.warnLeft = 0; // heads-up pause before a timed phase starts
    this.warnLength = 0;
    this.round = 0;
    this.stage = stage;
    this.score = score;
    this.startScore = score;
    this.flagshipSpawned = false;
    this.bossesDue = [...this.bossEras]; // those yet to sail
    this.bossesSunk = 0;
    this.bossFate = null; // 'sunk' or 'escaped' once a boss is dealt with
    this.power = makePower(); // see powers.js
    this.weather = makeWeather(cfg, this.seed, stage); // see weather.js
    this.upgrade = makeUpgrade(cfg, this.seed, run?.carry.upgrades); // see upgrades.js
    if (run && run.carry.forgone === run.chapter) this.upgrade.cards = []; // given up for a fallen keep
    this.choosing = false; // the upgrade cards are up, and the Arm clock waits
    this.shotsFired = 0;
    this.sunk = 0;
    this.sappersKilled = 0;
    this.wavesSpawned = 0;
    // Sides ships have come from so far, and any the latest wave opened up.
    this.seenSides = ['top'];
    this.newSides = [];
    this.firstFlank = this.seed & 1;
    this.finalRounds = 0; // Mends since the last wave sailed
    this.armLeft = 0;
    this.armGranted = 0;
    this.firstArm = true;
    this.armEndDelay = -1;
    this.fireRotation = 0;
    this.stageWon = false;
    this.result = null;
    this.piece = null;
    this.nextPiece = null;
    // Mend's stone budget: walls lost since the last Mend set how many stones
    // the next one gets (see endSiege), and stones placed this Mend that
    // don't border claimed land crumble when it ends (see crumbleStray).
    this.wallsLost = 0;
    this.stonesLeft = 0;
    this.stonesGiven = 0;
    this.stonesBonus = 0; // of stonesGiven, the extras that score nothing unused
    this.stonesForKeeps = 0; // of those, the open-keep bonus
    this.mendPlaced = new Set();
    this.armOwed = 0; // weapons the sea took, to place again in the first Arm
    this.events = [];
    this.sapperField = null;
    this.sapperFieldKey = '';
    this.lastMend = null;
    this.played = 0; // seconds of play, for the run's record
    if (run?.carry.home != null) this.carryIn(run.carry);
  }

  // Sets the castle up as the last chapter left it. The weapons are this era's,
  // in good repair, and the home keep always starts walled in.
  carryIn(c) {
    for (const k of this.keeps) {
      k.ruined = c.fallen.includes(k.id);
      k.home = k.id === c.home;
    }
    this.upgrade.owned = [...c.upgrades];
    for (const id of c.upgrades) applyUpgrade(this, id);
    this.power.charge = c.charge;
    this.armOwed = c.owed;
    const n = this.w * this.h;
    for (let i = 0; i < n; i++) {
      const dry = this.map.terrain[i] === T.LAND;
      if (c.scorch[i] && dry) this.scorch[i] = c.scorch[i];
      if (c.structures[i] && dry && this.structures[i] === S.NONE) this.setStructure(i, S.WALL);
    }
    for (const e of c.weapons) this.addEmplacement(e.x, e.y, e.facing);
    this.recomputeClaim();
    this.updateHeld();
    const home = this.keeps.find((k) => k.home);
    if (home.held) return;
    this.buildRing(home);
    this.recomputeClaim();
    this.updateHeld();
    if (home.held) return;
    // A weapon stands where the wall must go: it is handed back to place again.
    const { x0, y0, x1, y1 } = home.ring;
    for (const e of [...this.emplacements]) {
      const on = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && (x === x0 || x === x1 || y === y0 || y === y1);
      if (![0, 1].some((dy) => [0, 1].some((dx) => on(e.x + dx, e.y + dy)))) continue;
      this.removeEmplacement(e, 'moved');
      this.armOwed++;
    }
    this.buildRing(home);
    this.recomputeClaim();
    this.updateHeld();
    this.events = [];
  }

  // Starts a chapter whose home keep is already chosen.
  takeUp() {
    if (this.phase !== PHASE.MUSTER || !this.keeps.some((k) => k.home)) return false;
    this.firstArm = this.run.opening === 'crown';
    this.enterArm();
    return true;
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

  // Points for something worth `n`, with the coast's bonus.
  points(n) {
    return Math.round(n * this.coast.score);
  }

  // How far in the player is, for the points that grow with it.
  get rank() {
    return this.run?.chapter ?? this.stage;
  }

  setScorch(i, rounds) {
    this.scorch[i] = rounds;
    this.scorchVersion++;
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

  // A breach shows at once: the territory tint and the Mend preview follow
  // the walls as they stand. Keeps and emplacements are still only judged at
  // the end of Mend.
  breakWall(i) {
    this.setStructure(i, S.NONE);
    this.wallsLost++;
    this.recomputeClaim();
  }

  recomputeClaim() {
    this.claimed = computeClaim(this.map, this.structures);
    this.claimVersion++;
  }

  // Ships still in the fight: not sinking, and not an emptied barge or a ship
  // sailing home.
  shipsAfloat() {
    return this.ships.filter((s) => s.sinking === 0 && !s.leaving).length;
  }

  heldKeeps() {
    return this.keeps.filter((k) => k.held);
  }

  // Timed phases (Arm, Siege, Mend) open with a short warning: the game is
  // frozen and the player can't act until it runs out, so no phase starts
  // abruptly. 'phase' fires when the warning begins, 'phaseStart' when play does.
  enterPhase(phase, length) {
    this.phase = phase;
    this.phaseTime = length;
    this.phaseLength = length;
    const timed = phase === PHASE.ARM || phase === PHASE.SIEGE || phase === PHASE.MEND;
    this.warnLength = timed ? Math.max(0, this.cfg.timers.warning || 0) : 0;
    this.warnLeft = this.warnLength;
    this.emit('phase', { phase, warning: this.warnLength });
    if (this.warnLeft === 0) this.emit('phaseStart', { phase });
  }

  // True while the heads-up before a phase is still counting down.
  get warning() {
    return this.warnLeft > 0;
  }

  // This round's weather, and the next one's: { kind, wind }.
  get sky() {
    return forecast(this, this.round);
  }

  get nextSky() {
    return forecast(this, this.round + 1);
  }

  get stormy() {
    return this.phase === PHASE.SIEGE && this.sky.kind === STORM;
  }

  // Heavy seas slow every ship.
  get shipPace() {
    return this.stormy ? this.cfg.weather.storm.shipSpeed : 1;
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
      grant = this.run?.opening === 'crown' ? this.cfg.lastKeep.crownArm : a.firstArm;
    } else {
      grant = 0;
      for (const k of this.heldKeeps()) grant += k.home ? a.homeKeep : a.otherKeep;
    }
    grant += this.armOwed;
    this.armOwed = 0;
    this.firstArm = false;
    this.armLeft = grant;
    this.armGranted = grant;
    this.armEndDelay = -1;
    this.round++;
    this.enterPhase(PHASE.ARM, this.cfg.timers.arm);
  }

  canPlaceEmplacement(x, y) {
    if (this.phase !== PHASE.ARM || this.warning || this.choosing || this.armLeft <= 0) return false;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const tx = x + dx;
        const ty = y + dy;
        if (!this.inBounds(tx, ty)) return false;
        const i = this.idx(tx, ty);
        if (!this.claimed[i] || this.structures[i] !== S.NONE || this.scorch[i]) return false;
        if (this.sapperAt(tx, ty)) return false;
      }
    }
    return true;
  }

  placeEmplacement(x, y) {
    if (!this.canPlaceEmplacement(x, y)) return false;
    const e = this.addEmplacement(x, y);
    this.armLeft--;
    this.emit('emplPlaced', { id: e.id, x: x + 1, y: y + 1 });
    if (this.armLeft === 0) this.armEndDelay = 0.8;
    return true;
  }

  // Stands one of the era's weapons on the 2 x 2 tiles from (x, y).
  addEmplacement(x, y, facing = -Math.PI / 2) {
    const e = {
      id: this.nextId++,
      x,
      y,
      kind: this.era.id,
      hp: this.weapon.hp,
      maxHp: this.weapon.hp,
      ready: true,
      inFlight: 0,
      reloadLeft: 0,
      facing,
    };
    this.emplacements.push(e);
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) this.setStructure(this.idx(x + dx, y + dy), S.EMPL, e.id);
    return e;
  }

  // True while a weapon placement can be traded for an upgrade.
  get upgradeReady() {
    const u = this.upgrade;
    return this.phase === PHASE.ARM && !this.warning && this.armLeft > 0 && !u.taken && u.cards.length > 0 && this.round >= this.cfg.upgrades.from;
  }

  // Shows or puts away the cards. The clock stands still while they are up.
  chooseUpgrade(open) {
    this.choosing = open && this.upgradeReady;
    return this.choosing;
  }

  takeUpgrade(id) {
    if (!this.upgradeReady || !this.upgrade.cards.includes(id)) return false;
    this.choosing = false;
    this.upgrade.taken = id;
    this.upgrade.owned.push(id);
    applyUpgrade(this, id);
    this.armLeft--;
    if (this.armLeft === 0) this.armEndDelay = 0.8;
    this.emit('upgrade', { id });
    return true;
  }

  // This stage's upgrade, or in The Last Keep any taken so far in the run.
  hasUpgrade(id) {
    return this.upgrade.owned.includes(id);
  }

  // Every fourth shot is heavy once that upgrade is in. `ahead` counts from the
  // next shot to be fired.
  heavyShot(ahead = 0) {
    return this.hasUpgrade('heavy') && (this.shotsFired + ahead + 1) % heavyEvery(this) === 0;
  }

  endArm() {
    if (this.phase !== PHASE.ARM || this.warning || this.choosing) return;
    if (this.wavesSpawned === 0) this.spawnWave();
    for (const e of this.emplacements) {
      e.ready = true;
      e.inFlight = 0;
      e.reloadLeft = 0;
      e.quickLeft = null;
    }
    for (const s of this.ships) this.armShip(s);
    startWeather(this);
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
      if (Math.hypot(fx - cx, fy - cy) <= this.weapon.range) return e;
    }
    return null;
  }

  readyCount() {
    return this.emplacements.filter((e) => e.ready).length;
  }

  // Guided missiles lock onto the afloat ship nearest the aim point.
  lockTarget(fx, fy) {
    if (!this.weapon.lockRadius) return null;
    const r = this.weapon.lockRadius * (this.stormy ? this.cfg.weather.storm.lockScale : 1);
    let best = null;
    let bestD = r;
    for (const s of this.ships) {
      if (s.sinking > 0) continue;
      const d = hullDistance(s, fx, fy);
      if (d <= bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  // Where a shot aimed at (fx, fy) would land once the wind has had its way
  // with it, or null if no weapon can take it.
  aimLanding(fx, fy) {
    const e = this.nextShooter(fx, fy);
    if (!e) return null;
    const [cx, cy] = this.emplacementCenter(e);
    const [wx, wy] = windDrift(this, this.flightTime(Math.hypot(fx - cx, fy - cy)));
    return { x: fx + wx, y: fy + wy };
  }

  flightTime(d) {
    return this.weapon.flightBase + d * this.weapon.flightPerTile;
  }

  fire(fx, fy) {
    if (this.phase !== PHASE.SIEGE || this.warning) return false;
    const e = this.nextShooter(fx, fy);
    if (!e) {
      this.emit('noShot', { x: fx, y: fy, reason: this.readyCount() ? 'range' : 'reload' });
      return false;
    }
    const w = this.weapon;
    const [cx, cy] = this.emplacementCenter(e);
    const lock = this.lockTarget(fx, fy);
    const burst = w.burst || 1;
    e.ready = false;
    e.inFlight = burst;
    e.facing = Math.atan2(fy - cy, fx - cx);
    this.fireRotation = (this.emplacements.indexOf(e) + 1) % this.emplacements.length;
    for (let k = 0; k < burst; k++) {
      let tx = fx;
      let ty = fy;
      if (k > 0) {
        const a = this.rng.range(0, Math.PI * 2);
        const r = this.rng.range(0, w.burstSpread || 0);
        tx += Math.cos(a) * r;
        ty += Math.sin(a) * r;
      }
      const d = Math.hypot(tx - cx, ty - cy);
      const dur = this.flightTime(d);
      const [wx, wy] = windDrift(this, dur);
      const heavy = this.heavyShot();
      this.shotsFired++;
      if (this.hasUpgrade('crews') && k === burst - 1) e.quickLeft = readyIn(this, k * (w.burstGap || 0) + dur + w.reload);
      this.projectiles.push({
        id: this.nextId++,
        owner: 'player',
        kind: this.era.id,
        emplId: e.id,
        x0: cx,
        y0: cy,
        z0: 0.9,
        x1: tx + wx,
        y1: ty + wy,
        wx, // of that, what the wind did (its path bends by it)
        wy,
        t: -k * (w.burstGap || 0), // later shots in a burst wait their turn
        dur,
        apex: w.apexBase + d * w.apexPerTile,
        damage: w.damage + (heavy ? this.cfg.upgrades.heavy.damage : 0),
        heavy,
        lockId: lock ? lock.id : null,
      });
    }
    this.emit('fire', { emplId: e.id, kind: this.era.id, x: cx, y: cy, tx: fx, ty: fy, lock: lock ? lock.id : null });
    return true;
  }

  // True while the special power can be let go.
  get powerReady() {
    return this.phase === PHASE.SIEGE && !this.warning && powerFull(this) && this.power.usedIn !== this.round;
  }

  usePower(fx, fy, dir = null) {
    if (!this.powerReady) return false;
    usePower(this, fx, fy, dir);
    return true;
  }

  updateEmplacements(dt) {
    for (const e of this.emplacements) {
      if (e.ready) continue;
      if (e.quickLeft != null) {
        // Quick crews load the next shot while the last is still in the air.
        e.quickLeft -= dt;
        if (e.quickLeft > 0) continue;
        e.ready = true;
        e.quickLeft = null;
        e.inFlight = 0;
        continue;
      }
      if (e.inFlight > 0) continue;
      e.reloadLeft -= dt;
      if (e.reloadLeft <= 0) e.ready = true;
    }
  }

  // Homing: a locked missile's aim point chases its ship at a limited rate.
  steerMissiles(dt) {
    const rate = this.weapon.homing || 0;
    for (const p of this.projectiles) {
      if (p.lockId === null || p.lockId === undefined || p.t < 0) continue;
      const s = this.ships.find((x) => x.id === p.lockId);
      if (!s || s.sinking > 0) {
        p.lockId = null;
        continue;
      }
      const dx = s.x - p.x1;
      const dy = s.y - p.y1;
      const d = Math.hypot(dx, dy);
      const step = Math.min(d, rate * dt);
      if (d > 1e-6) {
        p.x1 += (dx / d) * step;
        p.y1 += (dy / d) * step;
      }
    }
  }

  // The numbers of the era a ship comes from.
  fleetOf(s) {
    return this.fleets.get(s.era) ?? this.cfg;
  }

  pickShipType(era = this.stage) {
    const f = this.fleetOf({ era }).fleet;
    const r = this.rng.next();
    if (this.map.landingSites.length && r < f.bargeChance) return 'barge';
    if (r < f.bargeChance + (f.galleyChance || 0)) return 'galley';
    return 'skiff';
  }

  spawnWave() {
    const f = this.cfg.fleet;
    let want = this.wavesSpawned === 0 ? f.firstWave : this.rng.int(f.waveMin, f.waveMax);
    let room = Math.max(0, f.maxShips - this.shipsAfloat());
    let count = 0;
    const sides = waveSides(this.coast.sides, this.wavesSpawned + 1, this.firstFlank);
    if (this.bossDue()) {
      const late = []; // no room to sail in: they come with the next wave
      this.bossesDue.forEach((era, k) => {
        const s = this.spawnShip('flagship', sides[(sides.length - 1 + k) % sides.length], era) || this.spawnShip('flagship', 'top', era);
        if (!s) return late.push(era);
        this.flagshipSpawned = true;
        this.emit('flagship', { id: s.id, boss: s.boss.name, era });
        room--;
        count++;
        want -= this.cfg.boss.replaces;
      });
      this.bossesDue = late;
    }
    const quotaMet = this.sunk >= f.quota;
    const n = Math.max(0, Math.min(quotaMet ? Math.min(want, this.cfg.boss.escort) : want, room));
    const came = new Set();
    for (let k = 0; k < n; k++) {
      const era = this.fleetEras.length > 1 ? this.rng.pick(this.fleetEras) : this.fleetEras[0];
      const s = this.spawnShip(this.pickShipType(era), sides[k % sides.length], era);
      if (!s) continue;
      count++;
      came.add(s.side);
    }
    this.newSides = [...came].filter((s) => !this.seenSides.includes(s));
    this.seenSides.push(...this.newSides);
    this.wavesSpawned++;
    this.emit('wave', { n: this.wavesSpawned, count });
  }

  // A boss, or all of them together, sails once part of the quota is sunk, and no later than the
  // second-to-last wave. It never comes with the first.
  bossDue() {
    const f = this.cfg.fleet;
    if (!f.flagship || !this.bossesDue.length || this.wavesSpawned < 1) return false;
    return this.sunk >= f.quota * this.cfg.boss.arrives || this.wavesSpawned + 1 >= f.waves - 1;
  }

  // All sunk, or gone home. True as well where no boss is coming.
  bossDone() {
    const f = this.cfg.fleet;
    return !f.flagship || (!this.bosses.length && (!this.bossesDue.length || this.wavesSpawned >= f.waves));
  }

  get bosses() {
    return findBosses(this);
  }

  armShip(s) {
    if (s.boss) {
      readyBoss(this, s);
      return;
    }
    const spec = this.fleetOf(s).ships[s.type];
    if (spec.firstShot) s.fireTimer = this.rng.range(spec.firstShot[0], spec.firstShot[1]);
  }

  // A spot just inside the given edge of the map.
  spawnSpot(side) {
    if (side === 'top') return [this.rng.range(1.5, this.w - 1.5), this.rng.range(0.6, 4.5)];
    const off = this.rng.range(0.6, 4.5);
    if (side === 'bottom') return [this.rng.range(1.5, this.w - 1.5), this.h - off];
    return [side === 'left' ? off : this.w - off, this.rng.range(5, this.h * 0.7)];
  }

  // Where a barge that sailed in from `side` lands its sappers. With sea on
  // several sides it takes a beach on its own, not one round the headland.
  pickLanding(side, x, y) {
    let sites = this.map.landingSites;
    if (this.coast.sides.length > 1) {
      const far = (s) => Math.hypot(s.x - x, s.y - y);
      sites = [...sites].sort((a, b) => far(a) - far(b)).slice(0, Math.max(1, Math.ceil(sites.length / 3)));
    }
    return this.rng.pick(sites);
  }

  // `era` is the one the ship comes from, by stage number.
  spawnShip(type, side = 'top', era = this.stage) {
    const cfg = this.fleetOf({ era });
    const spec = cfg.ships[type];
    const armoured = type !== 'flagship' && this.rng.chance(cfg.fleet.armouredChance || 0);
    const hits = spec.hits + (armoured ? 1 : 0);
    for (let tries = 0; tries < 40; tries++) {
      const [x, y] = this.spawnSpot(side);
      if (this.terrainAt(Math.floor(x), Math.floor(y)) !== T.WATER) continue;
      if (this.ships.some((s) => Math.hypot(s.x - x, s.y - y) < 1.8)) continue;
      if (type === 'flagship' && !canFloat(this, x, y)) continue;
      const [hx, hy] = SIDES[side].in;
      const ship = {
        id: this.nextId++,
        type,
        era,
        side,
        armoured,
        x,
        y,
        hx,
        hy,
        hits: 0,
        maxHits: hits,
        speed: spec.speed,
        fireTimer: 99,
        turnTimer: this.rng.range(1, 3),
        blocked: 0,
        detour: 0,
        sinking: 0,
        landed: false,
        target: type === 'barge' ? this.pickLanding(side, x, y) : null,
      };
      if (type === 'flagship') ship.boss = makeBoss(cfg.era.boss);
      if (this.phase === PHASE.SIEGE) this.armShip(ship);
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
      const dNew = hullDistance(o, nx, ny);
      if (dNew < 1.5 && dNew < hullDistance(o, s.x, s.y)) return false;
    }
    return true;
  }

  // Once the last wave has sailed, gunships close on the keeps so a stage
  // can't stall with the fleet idling out of the player's range.
  closingIn() {
    return this.wavesSpawned >= this.cfg.fleet.waves;
  }

  // Heading toward the nearest held keep, or null when the ship is already
  // within striking distance of one.
  closeInHeading(s) {
    const spec = this.fleetOf(s).ships[s.type];
    if (!spec.range) return null;
    let best = null;
    let bestD = Infinity;
    for (const k of this.keeps) {
      if (!k.held) continue;
      const d = Math.hypot(k.x + 1 - s.x, k.y + 1 - s.y);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    if (!best || bestD < spec.range * 0.75) return null;
    const a = Math.round(Math.atan2(best.y + 1 - s.y, best.x + 1 - s.x) / (Math.PI / 4));
    return HEADINGS[(a + 8) % 8];
  }

  // Toward the mouth of the inlet, then up it.
  channelHeading(s) {
    const c = this.map.channel;
    const mouth = this.map.channelMouth;
    const to = s.y < mouth.y - 1 && Math.abs(s.x - mouth.x) > 2 ? mouth : c;
    const a = Math.round(Math.atan2(to.y - s.y, to.x + 0.5 - s.x) / (Math.PI / 4));
    return HEADINGS[(a + 8) % 8];
  }

  randomHeading(s) {
    if (this.closingIn() && this.rng.chance(0.75)) {
      const h = this.closeInHeading(s);
      if (h) {
        [s.hx, s.hy] = h;
        return;
      }
    }
    if (this.map.channel && this.rng.chance(this.coast.channelPull ?? 0)) {
      [s.hx, s.hy] = this.channelHeading(s);
      return;
    }
    // Ships drift toward the coast more often than away.
    const [ix, iy] = SIDES[s.side].in;
    const weighted = HEADINGS.map((h) => {
      const inward = h[0] * ix + h[1] * iy;
      return [h, inward > 0.1 ? 3 : inward < -0.1 ? 1 : 2];
    });
    const [hx, hy] = this.rng.weighted(weighted);
    s.hx = hx;
    s.hy = hy;
  }

  updateShips(dt) {
    for (const s of this.ships) {
      if (s.sinking > 0 || s.leaving) continue;
      const adrift = updatePlight(this, s, dt);
      if (s.sinking > 0) continue;
      if (s.boss) {
        updateBoss(this, s, dt);
        continue;
      }
      if (adrift) {
        this.runGuns(s, dt);
        continue;
      }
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

      const step = s.speed * this.shipPace * dt;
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

      this.runGuns(s, dt);
    }
  }

  runGuns(s, dt) {
    const spec = this.fleetOf(s).ships[s.type];
    if (spec.fireMin === undefined) return;
    s.fireTimer -= dt;
    if (s.fireTimer > 0) return;
    this.shipFire(s, spec.range, !!spec.scorch);
    s.fireTimer = this.rng.range(spec.fireMin, spec.fireMax);
  }

  shipFire(s, range, scorch = false) {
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
    const shot = this.fleetOf(s).shipShot;
    let [tx, ty] = target;
    if (this.rng.chance(shot.missChance + (this.stormy ? this.cfg.weather.storm.miss : 0))) {
      const [dx, dy] = this.rng.pick(DIR4);
      tx += dx;
      ty += dy;
    }
    this.projectiles.push({
      id: this.nextId++,
      owner: 'enemy',
      kind: scorch ? 'fire' : 'shot',
      scorch,
      x0: s.x,
      y0: s.y,
      z0: 0.4,
      x1: tx + 0.5,
      y1: ty + 0.5,
      t: 0,
      dur: shot.flight,
      apex: shot.apex,
    });
    shine(this, s.x, s.y, 2, 1);
    this.emit('shipFire', { id: s.id, x: s.x, y: s.y, ship: s.type });
  }

  landSappers(ship) {
    ship.landed = true;
    ship.turnTimer = 0;
    // An emptied barge has nothing left to do: it backs off and sails home.
    this.withdraw(ship);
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
      if (p.owner === 'player') shine(this, p.x1, p.y1, this.cfg.weather.night.burst, this.cfg.weather.night.burstSecs);
      if (p.power) powerImpact(this, p);
      else if (p.owner === 'player') this.playerImpact(p);
      else this.enemyImpact(p);
    }
  }

  playerImpact(p) {
    const e = this.emplacements.find((x) => x.id === p.emplId);
    if (e && !this.hasUpgrade('crews')) {
      e.inFlight = Math.max(0, e.inFlight - 1);
      if (e.inFlight === 0) {
        e.reloadLeft = this.weapon.reload;
        if (e.reloadLeft <= 0) e.ready = true;
      }
    }
    const w = this.weapon;
    const damage = p.damage ?? w.damage;
    const water = this.waterAt(p.x1, p.y1);
    this.emit('impact', { shot: p.id, owner: 'player', kind: p.kind || this.era.id, x: p.x1, y: p.y1, water, splash: w.splash, heavy: !!p.heavy });
    // Ships are hit within the splash plus half a hull; on touch screens a
    // little more, since a fingertip can't aim as finely as a mouse.
    const reach = w.splash + 0.45 + (this.cfg.touchPlay ? this.cfg.touch?.hitAssist || 0 : 0);
    for (const s of this.ships) {
      if (s.sinking > 0) continue;
      if (hullDistance(s, p.x1, p.y1) <= reach) {
        const dealt = s.boss ? hitBoss(this, s, p.x1, p.y1, reach, damage) : damage;
        s.hits = Math.min(s.maxHits, s.hits + dealt);
        // On a boss the damage shows where the shot struck.
        this.emit('shipHit', { id: s.id, x: s.boss ? p.x1 : s.x, y: s.boss ? p.y1 : s.y, damage: dealt });
        if (s.hits >= s.maxHits) this.sinkShip(s);
      }
    }
    for (const sp of [...this.sappers]) {
      if (Math.hypot(sp.x + 0.5 - p.x1, sp.y + 0.5 - p.y1) <= w.splash) this.killSapper(sp, 'shot');
    }
  }

  // `power`: sunk by the special power, which doesn't pay toward the next.
  sinkShip(s, { power = false } = {}) {
    s.sinking = 0.0001;
    this.sunk++;
    const sc = this.cfg.score;
    const points = this.points(sc.shipPerHit * s.maxHits + (s.boss ? sc.boss * this.rank : 0));
    this.score += points;
    if (s.boss) {
      this.bossFate = 'sunk';
      this.bossesSunk++;
      // Shells still in the air land, but nothing new is aimed.
      s.boss = { ...s.boss, state: 'sunk', marks: null };
    }
    if (!power) chargePower(this, s);
    this.emit('sink', { id: s.id, x: s.x, y: s.y, ship: s.type, armoured: s.armoured, points, ...(s.boss && { boss: s.boss.name, era: s.era }) });
    const quotaMet = this.sunk >= this.cfg.fleet.quota;
    if (quotaMet && this.bossDone() && !this.stageWon) {
      this.stageWon = true;
      this.emit('quota', {});
    } else if (this.sunk === this.cfg.fleet.quota && !this.bossDone()) {
      this.emit('bossLeft', { here: this.bosses.map((b) => b.boss.name) });
    }
  }

  killSapper(sp, how) {
    this.sappers = this.sappers.filter((x) => x !== sp);
    this.sappersKilled++;
    const points = this.points(this.cfg.score.sapper);
    this.score += points;
    this.emit('sapperKilled', { x: sp.x + 0.5, y: sp.y + 0.5, how, points });
  }

  enemyImpact(p) {
    const tx = Math.floor(p.x1);
    const ty = Math.floor(p.y1);
    const water = this.waterAt(p.x1, p.y1);
    this.emit('impact', { shot: p.id, owner: 'enemy', x: p.x1, y: p.y1, water, big: !!p.big });
    if (p.tiles) for (const [x, y] of p.tiles) this.strikeTile(x, y, { scorch: p.scorch, boss: true });
    else this.strikeTile(tx, ty, { scorch: p.scorch });
  }

  // What an enemy hit does to one tile. A weapon covers four tiles, so a boss
  // that catches it with one blast still only costs it one hit.
  strikeTile(tx, ty, { scorch = false, boss = false } = {}) {
    if (!this.inBounds(tx, ty)) return;
    const i = this.idx(tx, ty);
    const burnable = scorch && (this.map.terrain[i] === T.LAND || this.map.terrain[i] === T.SAND);
    if (this.structures[i] === S.WALL) {
      if (scorch && boss) return; // the bomb ship's fire dies against stone
      this.breakWall(i);
      this.emit('wallBroken', { x: tx + 0.5, y: ty + 0.5 });
      if (burnable) this.burn(i, tx, ty);
    } else if (burnable && this.structures[i] === S.NONE) {
      this.burn(i, tx, ty);
    } else if (this.structures[i] === S.EMPL) {
      const e = this.emplacements.find((x) => x.id === this.owner[i]);
      if (!e || (boss && e.struckAt === this.phaseTime)) return;
      if (boss) e.struckAt = this.phaseTime;
      e.hp--;
      this.emit('emplHit', { id: e.id, x: e.x + 1, y: e.y + 1 });
      if (e.hp <= 0) this.removeEmplacement(e, 'destroyed');
    }
  }

  burn(i, x, y) {
    this.setScorch(i, this.cfg.scorch.rounds);
    this.emit('scorched', { x: x + 0.5, y: y + 0.5 });
  }

  removeEmplacement(e, why) {
    this.emplacements = this.emplacements.filter((x) => x !== e);
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) this.setStructure(this.idx(e.x + dx, e.y + dy), S.NONE);
    this.emit('emplLost', { id: e.id, x: e.x + 1, y: e.y + 1, why });
    if (this.fireRotation >= this.emplacements.length) this.fireRotation = 0;
  }

  updateSinking(dt) {
    for (const s of this.ships) {
      if (s.sinking > 0) s.sinking += dt;
      else if (s.leaving) this.sailHome(s, dt);
    }
    this.ships = this.ships.filter((s) => (s.sinking === 0 || s.sinking < 2.5) && !(s.leaving && s.gone));
  }

  // Sends a ship off the map. It no longer fights or counts as afloat, but
  // can still be sunk on its way out.
  withdraw(s) {
    if (s.leaving || s.sinking > 0) return;
    s.leaving = true;
    if (s.boss) {
      s.boss = { ...s.boss, state: 'sail', marks: null };
      this.bossFate ||= 'escaped';
      this.emit('bossLeaves', { boss: s.boss.name });
    }
    s.leaveTime = 0;
    s.fireTimer = 99;
  }

  // A leaving ship heads for the edge it came from, steering round headlands; if it is
  // boxed in for long it just slips away.
  sailHome(s, dt) {
    s.leaveTime += dt;
    const step = Math.max(0.6, s.speed) * 1.4 * dt;
    const { home } = SIDES[s.side];
    const [ox, oy] = HEADINGS[home];
    // How far the ship is from that edge, at most (negative once past it).
    const toEdge = (x, y) => (oy < 0 ? y : oy > 0 ? this.h - y : ox < 0 ? x : this.w - x);
    for (const turn of [0, -1, 1, -2, 2]) {
      const [hx, hy] = HEADINGS[(home + turn + 8) % 8];
      const nx = s.x + hx * step;
      const ny = s.y + hy * step;
      if (toEdge(nx, ny) < 0.8 || (this.waterAt(nx, ny) && this.waterAt(nx + hx * 0.75, ny + hy * 0.75))) {
        s.x = nx;
        s.y = ny;
        s.hx = hx;
        s.hy = hy;
        break;
      }
    }
    if (toEdge(s.x, s.y) < -1.5 || s.leaveTime > 12) s.gone = true;
  }

  // True when the ship's guns reach a held keep or an emplacement.
  threatens(s) {
    const spec = this.fleetOf(s).ships[s.type];
    if (!spec.range) return false;
    const reach = spec.range + 1;
    if (this.keeps.some((k) => k.held && Math.hypot(k.x + 1 - s.x, k.y + 1 - s.y) <= reach)) return true;
    return this.emplacements.some((e) => Math.hypot(e.x + 1 - s.x, e.y + 1 - s.y) <= reach);
  }

  // After the last wave, ships that can't reach the keeps turn for home, and
  // after `fleet.finalRounds` rounds the rest follow, so a stage always ends.
  withdrawFleet() {
    const f = this.cfg.fleet;
    for (const s of this.bosses) if (++s.boss.sieges >= this.cfg.boss.outlast) this.withdraw(s);
    if (this.wavesSpawned < f.waves) return;
    this.finalRounds++;
    const all = this.finalRounds >= (f.finalRounds ?? 2);
    let n = 0;
    for (const s of this.ships) {
      if (s.sinking > 0 || s.leaving) continue;
      if (all || (s.type !== 'flagship' && !this.threatens(s))) {
        this.withdraw(s);
        n++;
      }
    }
    if (n) this.emit('fleetWithdraws', { count: n });
  }

  // The stage's fleet is done for: every boss is sunk or gone, and the quota is
  // sunk or the last wave has sailed and hardly anything is left of it.
  fleetBeaten() {
    const f = this.cfg.fleet;
    if (this.stageWon) return true;
    if (!this.bossDone()) return false;
    return this.sunk >= f.quota || (this.wavesSpawned >= f.waves && this.shipsAfloat() < f.winAfloatBelow);
  }

  // A standing keep that the walls enclose as they are right now (`held` is
  // only judged at the end of Mend).
  keepEnclosed() {
    return this.keeps.some((k) => !k.ruined && this.keepTiles(k).every((i) => this.claimed[i]));
  }

  endSiege() {
    // Nothing left to repair for: the fleet is beaten and a keep still stands
    // enclosed, so the stage is won without a last Mend. It is scored as one
    // where no stone was needed, with the usual spare stones all unused.
    if (this.fleetBeaten() && this.keepEnclosed()) {
      this.stonesLeft = this.cfg.mend.spare;
      this.stonesBonus = 0;
      this.resolveMend();
      return;
    }
    this.projectiles = this.projectiles.filter((p) => p.owner === 'player');
    for (const s of this.ships) s.burn = s.shove = s.halted = null;
    for (const sp of this.sappers) sp.digTarget = -1;
    if (!this.piece) this.piece = randomPiece(this.rng, this.cfg.pieces.weights);
    if (!this.nextPiece) this.nextPiece = randomPiece(this.rng, this.cfg.pieces.weights);
    // Each standing keep the player doesn't hold yet (besides home) adds
    // stones and seconds, so walling in another keep is within reach.
    const bonus = mendBonus(this.openKeeps().length, this.cfg.mend);
    // Master masons bring their own, which score nothing unused either.
    const masons = masonStones(this);
    this.stonesForKeeps = bonus.stones;
    this.stonesBonus = bonus.stones + masons;
    this.stonesLeft = this.stonesGiven = stoneBudget(this.wallsLost, this.cfg.mend) + this.stonesBonus;
    this.wallsLost = 0;
    this.mendPlaced.clear();
    this.enterPhase(PHASE.MEND, this.cfg.timers.mend + bonus.seconds);
  }

  // Standing keeps, other than home, that the player doesn't hold yet.
  openKeeps() {
    return this.keeps.filter((k) => !k.home && !k.ruined && !k.held);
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

  // Whether sappers go for a keep. In The Last Keep every keep is a life, so
  // they leave alone the ones the player has yet to use.
  raided(k) {
    return !k.ruined && (!this.run || k.home || k.held);
  }

  // Distance-to-nearest-keep field, rebuilt whenever walls change or the phase flips.
  getSapperField() {
    const key = this.structVersion + ':' + this.phase + ':' + this.keeps.map((k) => (this.raided(k) ? 1 : 0)).join('');
    if (this.sapperField && this.sapperFieldKey === key) return this.sapperField;
    const { w, h } = this;
    const INF = 1e9;
    const dist = new Float64Array(w * h).fill(INF);
    const heap = new MinHeap();
    for (const k of this.keeps) {
      if (!this.raided(k)) continue;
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
      if (!this.raided(k)) continue;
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
            this.breakWall(sp.digTarget);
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
    if (this.phase !== PHASE.MEND || this.warning || !this.piece) return;
    this.piece = { ...this.piece, cells: rotateCells(this.piece.cells) };
    this.emit('rotate', {});
  }

  canPlacePiece(cells, ox, oy) {
    if (this.phase !== PHASE.MEND || this.warning || this.stonesLeft <= 0) return false;
    for (const [cx, cy] of cells) {
      const x = ox + cx;
      const y = oy + cy;
      if (!this.inBounds(x, y)) return false;
      const i = this.idx(x, y);
      if (this.map.terrain[i] !== T.LAND || this.structures[i] !== S.NONE || this.scorch[i]) return false;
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

  // Why a stone can't go at (ox, oy), for the player; null if it can.
  blockReason(cells, ox, oy) {
    let why = "Can't build there";
    for (const [cx, cy] of cells) {
      const x = ox + cx;
      const y = oy + cy;
      if (!this.inBounds(x, y)) return why;
      const i = this.idx(x, y);
      if (this.scorch[i]) return 'Scorched ground: wait for it to cool';
      if (this.sapperAt(x, y)) why = 'A sapper is in the way';
      else if (this.map.terrain[i] !== T.LAND) why = 'Stone needs solid grass, not sand or rock';
      else if (this.structures[i] !== S.NONE) why = 'Something is already built there';
    }
    return this.canPlacePiece(cells, ox, oy) ? null : why;
  }

  // Tries to drop the stone; a blocked drop says why (event 'dropBlocked').
  tryDrop(ox, oy) {
    if (!this.piece || this.phase !== PHASE.MEND || this.warning) return false;
    if (this.dropPiece(ox, oy)) return true;
    this.emit('dropBlocked', { why: this.blockReason(this.piece.cells, ox, oy) });
    return false;
  }

  dropPiece(ox, oy) {
    if (!this.piece || !this.canPlacePiece(this.piece.cells, ox, oy)) return false;
    const tiles = this.piece.cells.map(([cx, cy]) => [ox + cx, oy + cy]);
    for (const [x, y] of tiles) {
      const i = this.idx(x, y);
      this.setStructure(i, S.WALL);
      this.mendPlaced.add(i);
    }
    const before = this.claimed.reduce((a, b) => a + b, 0);
    this.recomputeClaim();
    const after = this.claimed.reduce((a, b) => a + b, 0);
    this.stonesLeft--;
    if (this.stonesLeft > 0) {
      this.piece = this.nextPiece;
      this.nextPiece = randomPiece(this.rng, this.cfg.pieces.weights);
    } else {
      // Out of stones: nothing in hand, and Mend wraps up after a beat.
      this.piece = null;
      this.phaseTime = Math.min(this.phaseTime, this.cfg.mend.outOfStonesDelay);
    }
    this.emit('pieceDropped', { tiles, newlyClaimed: Math.max(0, after - before), stonesLeft: this.stonesLeft });
    return true;
  }

  // Stones placed this Mend that touch no claimed land (not even corner to
  // corner) did nothing but fill space: they crumble. Stones on or next to
  // a standing keep's ring stay, so a ring can be built over two Mends.
  crumbleStray() {
    const tiles = [];
    for (const i of this.mendPlaced) {
      if (this.structures[i] !== S.WALL) continue;
      const x = i % this.w;
      const y = (i - x) / this.w;
      let touches = false;
      for (let dy = -1; dy <= 1 && !touches; dy++)
        for (let dx = -1; dx <= 1 && !touches; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (this.inBounds(nx, ny) && this.claimed[this.idx(nx, ny)]) touches = true;
        }
      if (!touches && !this.nearKeepRing(x, y)) tiles.push(i);
    }
    this.mendPlaced.clear();
    if (!tiles.length) return 0;
    for (const i of tiles) this.setStructure(i, S.NONE);
    // Removing a stray stone can't open a ring (it borders no claimed land),
    // but recompute anyway so the claim matches the walls exactly.
    this.recomputeClaim();
    this.emit('stonesCrumbled', { tiles: tiles.map((i) => [i % this.w, Math.floor(i / this.w)]) });
    return tiles.length;
  }

  // True when (x, y) is on or next to the starter-ring outline of a standing
  // keep (anywhere from one tile inside the ring to one tile outside it).
  nearKeepRing(x, y) {
    return this.keeps.some((k) => {
      if (k.ruined) return false;
      const { x0, y0, x1, y1 } = k.ring;
      if (x < x0 - 1 || x > x1 + 1 || y < y0 - 1 || y > y1 + 1) return false;
      return x <= x0 + 1 || x >= x1 - 1 || y <= y0 + 1 || y >= y1 - 1;
    });
  }

  resolveMend() {
    const sc = this.cfg.score;
    this.recomputeClaim();
    const crumbled = this.crumbleStray();
    // Unused bonus stones go first, so they never score as spares.
    const spare = Math.max(0, this.stonesLeft - this.stonesBonus);
    this.stonesLeft = 0;
    this.stonesBonus = 0;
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
    this.passCrown();
    let keepPts = 0;
    const held = this.heldKeeps();
    for (const k of held) keepPts += this.points(k.home ? sc.homeKeep : sc.keep);
    let tiles = 0;
    for (let i = 0; i < this.claimed.length; i++) if (this.claimed[i] && this.structures[i] !== S.KEEP) tiles++;
    let bonus = 0;
    for (const b of this.bonusPlots) {
      const bi = this.idx(b.x, b.y);
      b.claimed = !!this.claimed[bi] && !this.sapperAt(b.x, b.y) && !this.scorch[bi];
      if (b.claimed) bonus += this.points(sc.bonus);
    }
    // Unused stones score only if a keep is still held.
    const sparePts = held.length ? this.points(spare * sc.spareStone) : 0;
    const tilePts = this.points(tiles * sc.tile);
    const gained = keepPts + tilePts + bonus + sparePts;
    this.score += gained;
    this.lastMend = { held: held.length, keepPts, tiles, tilePts, bonus, lost: lost.length, trapped, spare, sparePts, crumbled, gained };
    this.emit('mendResult', this.lastMend);
    this.decayScorch();

    const f = this.cfg.fleet;
    this.withdrawFleet();
    if (this.fleetBeaten()) this.stageWon = true;
    if (held.length === 0) {
      this.finish('lost');
    } else if (this.stageWon) {
      this.score += this.points(sc.stageClear * this.rank);
      this.finish('won');
    } else {
      if (this.wavesSpawned < f.waves) this.spawnWave();
      this.enterArm();
    }
  }

  // In The Last Keep a home keep wrecked by sappers is gone for good. If the
  // player holds another, it takes over at once.
  passCrown() {
    const home = this.run && this.keeps.find((k) => k.home);
    const heir = home?.ruined && this.keeps.find((k) => k.held);
    if (!heir) return;
    home.home = false;
    heir.home = true;
    this.emit('crownPassed', { keep: heir.id });
  }

  decayScorch() {
    let changed = false;
    for (let i = 0; i < this.scorch.length; i++) {
      if (this.scorch[i]) {
        this.scorch[i]--;
        changed = true;
      }
    }
    if (changed) this.scorchVersion++;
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
    if (this.choosing) {
      this.updateSinking(dt);
      return;
    }
    if (this.warnLeft > 0) {
      // Frozen: only wrecks already going down keep sinking.
      this.updateSinking(dt);
      this.warnLeft = Math.max(0, this.warnLeft - dt);
      if (this.warnLeft === 0) this.emit('phaseStart', { phase: this.phase });
      return;
    }
    this.phaseTime -= dt;
    this.played += dt;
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
        updateWeather(this, dt);
        this.updateShips(dt);
        this.steerMissiles(dt);
        this.updateProjectiles(dt);
        this.updateEmplacements(dt);
        this.updateSappers(dt);
        const playerShots = this.projectiles.some((p) => p.owner === 'player');
        const clear = this.shipsAfloat() === 0 && !playerShots;
        if (this.phaseTime <= 0 || clear) this.endSiege();
        break;
      }
      case PHASE.MEND:
        this.steerMissiles(dt);
        this.updateProjectiles(dt);
        this.updateEmplacements(dt);
        this.updateSappers(dt);
        if (this.phaseTime <= 0) this.resolveMend();
        break;
      default:
        break;
    }
  }
}

// Stones for one Mend: one per `lostPerStone` wall tiles lost since the last
// Mend (rounded up), plus `spare` for growing the walls.
export function stoneBudget(wallsLost, cfg) {
  return Math.ceil(wallsLost / cfg.lostPerStone) + cfg.spare;
}

// Extra Mend stones and seconds for `open` standing keeps the player could
// still wall in: `stonesPerOpenKeep` and `secondsPerOpenKeep` each, counting at most `openKeepCap` keeps.
export function mendBonus(open, cfg) {
  const n = Math.min(Math.max(0, open), cfg.openKeepCap ?? 0);
  return { stones: n * (cfg.stonesPerOpenKeep ?? 0), seconds: n * (cfg.secondsPerOpenKeep ?? 0) };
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
