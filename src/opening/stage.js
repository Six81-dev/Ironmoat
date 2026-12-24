import { CONFIG } from '../config.js';
import { Game } from '../game.js';
import { T } from '../grid.js';
import { makeBoss } from '../bosses.js';
import { flightPoint } from '../render/flight.js';

// One age of the opening: a real Game set up for a Siege, whose ships and
// shots then follow a script and not its rules. Every age has the same coast
// and the same keep, so a shot can cross from one to the next in mid-air.

const SEED = 18;
const KEEP = [20, 17]; // the middle of the keep on that map
export const BATTERY = [[17, 14], [19, 14], [21, 14], [17, 16], [21, 16], [17, 18]];

// A spot by the keep: `s` tiles to its right as seen from the sea wall looking
// out, `o` tiles out toward the sea, `y` up.
export const at = (s, y, o) => [KEEP[0] + s, y, KEEP[1] - o];

const CLEAR = { round: 1, kind: 'clear', wind: null };

export function openingConfig() {
  const cfg = structuredClone(CONFIG);
  for (const era of cfg.eras) Object.assign(era, { keepCount: 5, coastWobble: 3 });
  cfg.arm.firstArm = BATTERY.length;
  cfg.timers.warning = 0;
  cfg.fleet.firstWave = 0;
  return cfg;
}

export class Stage {
  constructor(stage) {
    const g = new Game({ seed: SEED, cfg: openingConfig(), stage });
    g.chooseKeep(KEEP[0] - 1, KEEP[1] - 1);
    for (const [x, y] of BATTERY) g.placeEmplacement(x, y);
    g.endArm();
    g.phaseTime = 999;
    this.sky = CLEAR;
    Object.defineProperty(g, 'sky', { get: () => this.sky });
    g.nextId = stage * 10000; // no two ages share an id
    this.game = g;
    this.walls = g.structures.slice();
    this.heightAt = () => 0; // the world's, once it is built
    this.reset({});
  }

  // Back to the start of a scene. `ships` are { type, at: [s, o], to: [ds, do],
  // speed, hits }, where type 'boss' is the era's own.
  reset({ ships = [], sky = 'clear' }) {
    const g = this.game;
    this.time = 0;
    this.cues = [];
    this.sky = sky === 'storm' ? { round: 1, kind: 'storm', wind: { x: 0.9, y: 0.4, strong: true } } : { ...CLEAR, kind: sky };
    if (g.structures.some((v, i) => v !== this.walls[i])) {
      g.structures.set(this.walls);
      g.structVersion++;
    }
    if (g.scorch.some(Boolean)) {
      g.scorch.fill(0);
      g.scorchVersion++;
    }
    g.projectiles = [];
    g.ships = ships.map((s) => this.ship(s));
    for (const e of g.emplacements) {
      e.ready = true;
      e.facing = -Math.PI / 2;
    }
    g.drainEvents();
  }

  ship({ type, at: [s, o], to = [0, -1], speed = 0.6, hits = 0, state = 'sail' }) {
    const g = this.game;
    const [x, , y] = at(s, 0, o);
    const l = Math.hypot(...to);
    const boss = type === 'boss';
    const maxHits = boss ? g.era.boss.hits : 5;
    return {
      id: g.nextId++, type: boss ? 'flagship' : type, side: 'top', armoured: false, x, y, hx: to[0] / l, hy: -to[1] / l, hits, maxHits, speed,
      fireTimer: 99, turnTimer: 99, blocked: 0, detour: 0, sinking: 0, landed: false, target: null, ...(boss && { boss: { ...makeBoss(g.era.boss), state } }),
    };
  }

  // Calls `fn` `secs` into the scene.
  cue(secs, fn) {
    this.cues.push({ secs, fn });
    this.cues.sort((a, b) => a.secs - b.secs);
  }

  // Schedules a shot to land `land` seconds into the scene; one that takes
  // longer than that to fly is already in the air as the scene opens. `gun` is
  // a place in BATTERY, or `ship` fires. `then` runs as it lands.
  shoot({ gun = 1, ship = null, to: [s, o], land, dur = 1.6, apex = 3, big = false, then }) {
    const g = this.game;
    const e = ship ? null : g.emplacements[gun];
    const [x1, , y1] = at(s, 0, o);
    const shot = {
      id: g.nextId++, owner: ship ? 'enemy' : 'player', kind: ship ? 'shot' : g.era.id, emplId: e?.id, z0: ship ? 0.6 : 0.9,
      x1, y1, wx: 0, wy: 0, t: Math.max(0, dur - land), dur, apex, big, then,
    };
    if (e) [shot.x0, shot.y0] = g.emplacementCenter(e);
    const go = () => {
      if (ship) [shot.x0, shot.y0] = [ship.x, ship.y];
      g.projectiles.push(shot);
      if (shot.t > 0) return;
      if (ship) g.emit('shipFire', { id: ship.id, x: ship.x, y: ship.y });
      else {
        e.ready = false;
        e.facing = Math.atan2(y1 - shot.y0, x1 - shot.x0);
        g.emit('fire', { emplId: e.id, kind: g.era.id, x: shot.x0, y: shot.y0, tx: x1, ty: y1, lock: null });
      }
    };
    if (land <= dur) go();
    else this.cue(land - dur, go);
    return shot;
  }

  hit(ship, damage = 2, [dx, dz] = [0, 0]) {
    ship.hits = Math.min(ship.maxHits, ship.hits + damage);
    this.game.emit('shipHit', { id: ship.id, x: ship.x + dx, y: ship.y - dz, damage });
  }

  sink(ship) {
    if (ship.sinking) return;
    ship.sinking = 0.0001;
    if (ship.boss) ship.boss.state = 'sunk';
    this.game.emit('sink', { id: ship.id, x: ship.x, y: ship.y, ship: ship.type, armoured: false, points: 0 });
  }

  breakWall(s, o) {
    const [x, , y] = at(s, 0, o);
    this.game.strikeTile(Math.floor(x), Math.floor(y));
  }

  // Where a shot is now, and which way it flies, in the world.
  where(shot) {
    const k = Math.min(1, shot.t / shot.dur);
    const p = flightPoint(shot, k, this.game, this.heightAt);
    const n = flightPoint(shot, k + 0.01, this.game, this.heightAt);
    const d = [n[0] - p[0], n[1] - p[1], n[2] - p[2]];
    const l = Math.hypot(...d) || 1;
    return { p, dir: d.map((v) => v / l), k };
  }

  // Moves the scene on and returns what happened.
  step(dt) {
    const g = this.game;
    this.time += dt;
    while (this.cues.length && this.cues[0].secs <= this.time) this.cues.shift().fn();
    for (const s of g.ships) {
      if (s.sinking) s.sinking += dt;
      const v = s.speed * Math.max(0, 1 - s.sinking * 1.2);
      s.x += s.hx * v * dt;
      s.y += s.hy * v * dt;
    }
    g.ships = g.ships.filter((s) => s.sinking < 2.5);
    for (const p of g.projectiles) p.t += dt;
    const landed = g.projectiles.filter((p) => p.t >= p.dur);
    if (landed.length) g.projectiles = g.projectiles.filter((p) => p.t < p.dur);
    for (const p of landed) {
      const water = g.waterAt(p.x1, p.y1);
      g.emit('impact', { shot: p.id, owner: p.owner, kind: p.kind, x: p.x1, y: p.y1, water, big: p.big, splash: g.weapon.splash });
      p.then?.();
    }
    return g.drainEvents();
  }

  // Is there sea under this ship? For checking scripts. Off the seaward edge of
  // the map there is nothing but sea.
  afloat(ship) {
    return this.game.terrainAt(Math.floor(ship.x), Math.max(0, Math.floor(ship.y))) === T.WATER;
  }
}
