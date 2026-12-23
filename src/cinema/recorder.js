import { PHASE } from '../game.js';
import { S } from '../grid.js';

// Remembers a whole Siege as it is played, so its best moment can be shown
// again. The game is only read. Times are seconds of play since the Siege
// began.

const EVERY = 0.05; // seconds between frames; the replay fills in the rest
const COAST = 0.5; // ships drift on for about this long after the last frame
const WRECK_SECS = 2.5; // a sinking ship is gone after this (see Game.updateSinking)
// What a shot causes, reported straight after its 'impact'.
const CAUSED = new Set(['shipHit', 'sink', 'sapperKilled', 'wallBroken', 'scorched', 'emplHit', 'emplLost', 'bossWeak', 'bossTurret', 'bossStunned']);
const lerp = (a, b, k) => a + (b - a) * k;

export class Recorder {
  constructor() {
    this.clear();
  }

  clear() {
    this.game = null;
    this.round = -1;
    this.time = 0;
    this.used = false; // its replay has been shown, or passed over
    this.frames = [];
    this.grounds = []; // walls, claimed land and scorch, each time they change
    this.events = []; // { time, shot, e }, in order
    this.shots = new Map(); // projectile id -> { id, p, fired, land, effects }
    this.sinkAt = new Map(); // ship id -> when it was sunk
    this.over = false;
    this.queue = null;
    this.seen = 0;
  }

  // Call after each game.update(dt), before the game's events are drained.
  step(game, dt) {
    if (game.phase === PHASE.SIEGE && (this.game !== game || this.round !== game.round)) {
      this.clear();
      this.game = game;
      this.round = game.round;
    }
    if (this.game !== game || this.done) return;
    if (game.warning && game.phase === PHASE.SIEGE) {
      this.skipQueue(game);
      return;
    }
    this.time += dt;
    this.takeEvents(game, dt);
    if (game.phase !== PHASE.SIEGE) return;
    const last = this.frames[this.frames.length - 1];
    if (!last || this.time - last.time >= EVERY - 1e-6) this.takeFrame(game);
    this.takeGround(game, this.time);
  }

  // True once the Siege it holds is over.
  get done() {
    return !!this.over;
  }

  skipQueue(game) {
    this.queue = game.events;
    this.seen = game.events.length;
  }

  takeEvents(game, dt) {
    if (this.queue !== game.events) this.seen = 0;
    let shot = null;
    for (const e of game.events.slice(this.seen)) {
      if (e.type === 'phase' && e.phase !== PHASE.SIEGE) {
        this.over = true;
        break;
      }
      // Judged at the end of the round, not done by any shot.
      if (e.why === 'unclaimed' || e.how === 'walled' || e.type === 'stonesCrumbled') continue;
      let time = this.time;
      if (e.type === 'fire') time -= dt; // fired from input, before this step
      if (e.type === 'impact') {
        shot = this.shots.get(e.shot) || null;
        if (shot) shot.effects.push(e);
      } else if (shot && CAUSED.has(e.type) && e.by !== 'sapper') {
        shot.effects.push(e);
      } else {
        shot = null;
      }
      // A shot lands between two steps; everything it does happens then.
      if (shot) time = Math.min(time, shot.land);
      if (e.type === 'sink') this.sinkAt.set(e.id, time);
      if (e.type === 'wallBroken') this.takeGround(game, time);
      this.events.push({ time, shot: shot ? shot.id : null, e });
    }
    this.skipQueue(game);
  }

  takeFrame(game) {
    const time = this.time;
    for (const p of game.projectiles) {
      let s = this.shots.get(p.id);
      if (!s) {
        s = { id: p.id, fired: time - p.t, land: time - p.t + p.dur, effects: [] };
        this.shots.set(p.id, s);
      }
      s.p = { ...p }; // guided shots bend, so the latest course is kept
    }
    this.frames.push({
      time,
      ships: game.ships.map((s) => (s.boss ? { ...s, boss: { ...s.boss } } : { ...s })),
      emplacements: game.emplacements.map((e) => ({ ...e })),
      sappers: game.sappers.map((s) => ({ ...s })),
      shots: game.projectiles.map((p) => ({ ...p })),
    });
  }

  takeGround(game, time) {
    const last = this.grounds[this.grounds.length - 1];
    if (last && last.struct === game.structVersion && last.scorchV === game.scorchVersion && last.claim === game.claimVersion) return;
    this.grounds.push({
      time,
      struct: game.structVersion,
      scorchV: game.scorchVersion,
      claim: game.claimVersion,
      structures: game.structures.slice(),
      claimed: game.claimed.slice(),
      scorch: game.scorch.slice(),
    });
  }

  // The frames either side of `time`, and how far it is between them.
  around(time) {
    const F = this.frames;
    let lo = 0;
    let hi = F.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (F[mid].time <= time) lo = mid;
      else hi = mid - 1;
    }
    const a = F[lo];
    const b = F[Math.min(lo + 1, F.length - 1)];
    return { a, b, k: b === a ? 0 : Math.min(1, Math.max(0, (time - a.time) / (b.time - a.time))) };
  }

  // Shot `id` as it flew at `time`: its course then, and `t` seconds of flight.
  shotAt(id, time) {
    const s = this.shots.get(id);
    const { a, b, k } = this.around(time);
    const pa = a.shots.find((p) => p.id === id);
    const pb = b.shots.find((p) => p.id === id);
    const near = pa || pb || s.p;
    const x1 = pa && pb ? lerp(pa.x1, pb.x1, k) : near.x1;
    const y1 = pa && pb ? lerp(pa.y1, pb.y1, k) : near.y1;
    return { ...s.p, x1, y1, t: time - s.fired };
  }

  shipsAt(time) {
    const { a, b, k } = this.around(time);
    const last = b === a ? Math.max(0, time - a.time) : 0;
    const before = last > 0 ? this.frames[Math.max(0, this.frames.length - 5)] : null;
    const out = [];
    for (const s of a.ships) {
      const sunk = this.sinkAt.get(s.id);
      const sinking = sunk !== undefined && time > sunk ? time - sunk : 0;
      if (sinking >= WRECK_SECS) continue;
      const n = b.ships.find((x) => x.id === s.id) || s;
      let x = lerp(s.x, n.x, k);
      let y = lerp(s.y, n.y, k);
      const was = before && sinking === 0 && before.ships.find((o) => o.id === s.id);
      if (was && a.time > before.time) {
        const glide = (COAST * (1 - Math.exp(-last / COAST))) / (a.time - before.time);
        x += (s.x - was.x) * glide;
        y += (s.y - was.y) * glide;
      }
      out.push({ ...s, x, y, sinking });
    }
    return out;
  }

  // The game as it stood at `time`, for the view to draw. It answers like the
  // real game but holds its own copies, so nothing shown touches play.
  at(time) {
    const { a } = this.around(time);
    let i = this.grounds.length - 1;
    while (i > 0 && this.grounds[i].time > time) i--;
    const ground = this.grounds[i];
    const projectiles = [];
    for (const s of this.shots.values()) if (time >= s.fired && time < s.land) projectiles.push(this.shotAt(s.id, time));
    return standIn(this.game, {
      replaying: true, // the Siege, whatever phase the game has reached
      ships: this.shipsAt(time),
      sappers: a.sappers,
      emplacements: a.emplacements,
      projectiles,
      structures: ground.structures,
      claimed: ground.claimed,
      scorch: ground.scorch,
      structVersion: `replay ${i}`,
      claimVersion: `replay ${i}`,
      scorchVersion: `replay ${i}`,
    });
  }

  // Events after `from`, up to and including `to`.
  eventsBetween(from, to) {
    return this.events.filter((x) => x.time > from && x.time <= to);
  }
}

// A copy of `game` to draw, with some of its state swapped for `parts`.
export function standIn(game, parts) {
  const g = Object.create(game);
  for (const [key, value] of Object.entries(parts)) Object.defineProperty(g, key, { value, enumerable: true });
  return g;
}

// ---- choosing what to show ---------------------------------------------------

const count = (shot, type) => shot.effects.filter((e) => e.type === type).length;

// How good a player's shot was: sinkings count most, bigger ships more, then
// hits, sappers and long range.
function playerScore(shot) {
  let v = 0;
  for (const e of shot.effects) {
    if (e.type === 'sink') v += 100 + e.points / 10 + (e.ship === 'flagship' ? 1000 : 0);
    if (e.type === 'shipHit') v += 10;
    if (e.type === 'sapperKilled') v += 4;
  }
  return v && v + Math.hypot(shot.p.x1 - shot.p.x0, shot.p.y1 - shot.p.y0) * 0.5;
}

function enemyScore(shot) {
  return count(shot, 'emplLost') * 100 + count(shot, 'wallBroken') * 20 + count(shot, 'emplHit') * 15 + count(shot, 'scorched') * 5;
}

// The shot to replay: the player's best if it sank something, else the
// enemy's best hit, else the player's best hit. null if nobody hit anything.
export function bestShot(rec) {
  let best = null;
  const consider = (shot, value) => {
    // Of equals, the later one is fresher in the mind.
    if (value > 0 && (!best || value >= best.value)) best = { shot, value };
  };
  const landed = [...rec.shots.values()].filter((s) => s.effects.length);
  for (const s of landed) if (s.p.owner === 'player' && count(s, 'sink')) consider(s, playerScore(s));
  if (!best) for (const s of landed) if (s.p.owner === 'enemy') consider(s, enemyScore(s));
  if (!best) for (const s of landed) if (s.p.owner === 'player') consider(s, playerScore(s));
  return best && best.shot;
}

// The biggest gap knocked in the walls this Siege that still stands open:
// { x, z, tiles, total }, or null if the walls held.
export function worstBreach(rec, game = rec.game) {
  const open = new Map();
  for (const { e } of rec.events) {
    if (e.type !== 'wallBroken') continue;
    const x = Math.floor(e.x);
    const y = Math.floor(e.y);
    if (game.structures[game.idx(x, y)] !== S.WALL) open.set(game.idx(x, y), [x, y]);
  }
  const total = open.size;
  let best = null;
  while (open.size) {
    const [first] = open.keys();
    const group = [open.get(first)];
    open.delete(first);
    for (let i = 0; i < group.length; i++)
      for (const [id, [x, y]] of open)
        if (Math.max(Math.abs(x - group[i][0]), Math.abs(y - group[i][1])) <= 2) {
          group.push([x, y]);
          open.delete(id);
        }
    if (!best || group.length > best.length) best = group;
  }
  if (!best) return null;
  const mx = best.reduce((a, t) => a + t[0], 0) / best.length;
  const my = best.reduce((a, t) => a + t[1], 0) / best.length;
  const mid = best.reduce((a, t) => (Math.hypot(t[0] - mx, t[1] - my) < Math.hypot(a[0] - mx, a[1] - my) ? t : a));
  return { x: mid[0] + 0.5, z: mid[1] + 0.5, tiles: best.length, total };
}
