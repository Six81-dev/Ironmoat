import { T, S, DIR4 } from './grid.js';

// The boss that leads each era's fleet. It is a ship of type 'flagship' with
// its fight state in `ship.boss`. A fight goes round in a loop: `sail` to a
// spot within reach of the player's weapons, `aim` (the ground it is about to
// hit is marked), strike, then a pause (`open`). Every boss can be hurt more
// in one place or at one moment (see hitBoss). The numbers are in config.js:
// `boss` for what they share and eras[].boss for each one's own.

export const HULL = 1.7; // half the length of the hull that shots can hit
const STERN = -1.6; // the castle ship's tower, along the hull
const TURRETS = [1.4, -1.6]; // the ironclad's guns, fore and aft
const BOW = 2.5; // from the middle of the ship to the tip of its ram
const APART = 7; // bosses fighting together keep this far from each other

const WAYS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

// The bosses still in the fight.
export function findBosses(game) {
  return game.ships.filter((s) => s.boss && s.sinking === 0 && !s.leaving);
}

const along = (s, d) => [s.x + s.hx * d, s.y + s.hy * d];

// How far a spot is from the ship's hull, taken as a line for a boss.
export function hullDistance(s, x, y) {
  if (!s.boss) return Math.hypot(s.x - x, s.y - y);
  const k = Math.max(-HULL, Math.min(HULL, (x - s.x) * s.hx + (y - s.y) * s.hy));
  return Math.hypot(s.x + s.hx * k - x, s.y + s.hy * k - y);
}

// Where the boss can be hurt most: [{ x, y, open }]. `open` says whether it
// is exposed right now.
export function weakSpots(s) {
  const b = s.boss;
  const at = (d, open) => {
    const [x, y] = along(s, d);
    return { x, y, open };
  };
  switch (b.kind) {
    case 'castle':
      return [at(STERN, true)];
    case 'ironclad':
      return TURRETS.map((d, i) => at(d, b.turrets[i] > 0));
    case 'broadside':
    case 'missiles':
      return [at(0, b.state === 'aim')];
    default: // the ram, stuck on the beach, and the bomb ship, reloading
      return [at(0, b.state === 'open' && !b.stunned)];
  }
}

export function makeBoss(spec) {
  return { spec, kind: spec.kind, name: spec.name, state: 'sail', t: 0, marks: null, path: [], goal: null, plan: null, stunned: false, sieges: 0, turrets: spec.turretHits ? [spec.turretHits, spec.turretHits] : null };
}

// ---- finding the way -------------------------------------------------------

// Tiles the boss's middle can be over: water with water all round it.
function navigable(game) {
  if (game.bossWater) return game.bossWater;
  const { w, h } = game;
  const nav = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      let ok = true;
      for (let j = -1; j <= 1 && ok; j++) for (let i = -1; i <= 1 && ok; i++) ok = game.terrainAt(x + i, y + j) === T.WATER;
      nav[y * w + x] = ok ? 1 : 0;
    }
  game.bossWater = nav;
  return nav;
}

export function canFloat(game, x, y) {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  return game.inBounds(tx, ty) && navigable(game)[game.idx(tx, ty)] === 1;
}

// Every tile the ship can reach, with the way there: { from, dist }.
function reach(game, s) {
  const { w } = game;
  const nav = navigable(game);
  const start = game.idx(Math.floor(s.x), Math.floor(s.y));
  const from = new Int32Array(nav.length).fill(-1);
  const dist = new Float32Array(nav.length).fill(Infinity);
  dist[start] = 0;
  const queue = [start];
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    const x = i % w;
    const y = (i - x) / w;
    for (const [dx, dy] of WAYS) {
      const j = game.inBounds(x + dx, y + dy) ? game.idx(x + dx, y + dy) : -1;
      if (j < 0 || !nav[j] || dist[j] < Infinity) continue;
      dist[j] = dist[i] + 1;
      from[j] = i;
      queue.push(j);
    }
  }
  return { from, dist };
}

function clearRun(game, a, b) {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 3);
  for (let k = 1; k <= n; k++) if (!canFloat(game, a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n)) return false;
  return true;
}

// The way to tile `i` as few straight legs.
function pathTo(game, s, ways, i) {
  const tiles = [];
  for (let j = i; j >= 0; j = ways.from[j]) tiles.push([(j % game.w) + 0.5, Math.floor(j / game.w) + 0.5]);
  tiles.reverse();
  const legs = [];
  let at = [s.x, s.y];
  for (let k = 0; k < tiles.length; ) {
    let far = k;
    for (let m = tiles.length - 1; m > k; m--)
      if (clearRun(game, at, tiles[m])) {
        far = m;
        break;
      }
    legs.push(tiles[far]);
    at = tiles[far];
    k = far + 1;
  }
  return legs;
}

// ---- choosing where to go ----------------------------------------------------

function wallsBy(game, x, y, r) {
  const out = [];
  for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(game.h - 1, y + r); j++)
    for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(game.w - 1, x + r); i++) {
      if (game.structures[game.idx(i, j)] !== S.WALL) continue;
      const d = Math.hypot(i + 0.5 - x, j + 0.5 - y);
      if (d <= r) out.push({ x: i, y: j, d });
    }
  return out.sort((a, b) => a.d - b.d);
}

const gunsOn = (game, x, y) => game.emplacements.filter((e) => Math.hypot(e.x + 1 - x, e.y + 1 - y) <= game.weapon.range - 1).length;

// Spots where the ram can run up on the beach: { x, y, hx, hy, bow, walls }.
function beaches(game) {
  const out = [];
  const nav = navigable(game);
  for (let i = 0; i < nav.length; i++) {
    if (!nav[i]) continue;
    const x = (i % game.w) + 0.5;
    const y = Math.floor(i / game.w) + 0.5;
    for (const [dx, dy] of WAYS) {
      const l = Math.hypot(dx, dy);
      const [hx, hy] = [dx / l, dy / l];
      const bow = [x + hx * BOW, y + hy * BOW];
      const t = game.inBounds(Math.floor(bow[0]), Math.floor(bow[1])) ? game.terrainAt(Math.floor(bow[0]), Math.floor(bow[1])) : T.WATER;
      if (t !== T.SAND && t !== T.LAND) continue;
      out.push({ i, x, y, hx, hy, bow });
    }
  }
  return out;
}

// Picks the next spot to fight from. The player's weapons can always reach
// it, as long as any water in reach allows that.
function chooseGoal(game, s) {
  const b = s.boss;
  const { spec } = b;
  const ways = reach(game, s);
  // Where the other bosses are, or are bound for.
  const others = findBosses(game).filter((o) => o !== s).map((o) => o.boss.path.at(-1) || [o.x, o.y]);
  const score = (x, y, i, walls) => {
    const guns = Math.min(3, gunsOn(game, x, y));
    const far = ways.dist[i];
    const crowd = others.some((o) => Math.hypot(o[0] - x, o[1] - y) < APART) ? 8 : 0;
    return guns * 4 + (walls ? 5 : 0) - far * 0.25 - (far < 3 ? 2 : 0) - crowd + game.rng.range(0, 3);
  };
  let best = null;
  const take = (v, spot) => {
    if (!best || v > best.v) best = { v, ...spot };
  };
  if (b.kind === 'ram') {
    for (const p of (game.bossBeaches ||= beaches(game))) {
      if (ways.dist[p.i] === Infinity) continue;
      const walls = wallsBy(game, p.bow[0], p.bow[1], spec.shock);
      take(score(p.x, p.y, p.i, walls.length) - (walls.length ? walls[0].d * 0.4 : 4), { i: p.i, ram: p });
    }
  }
  if (!best) {
    for (let i = 0; i < ways.dist.length; i++) {
      if (ways.dist[i] === Infinity) continue;
      const x = (i % game.w) + 0.5;
      const y = Math.floor(i / game.w) + 0.5;
      // Only every other tile, which is plenty of choice.
      if ((Math.floor(x) + Math.floor(y)) % 2) continue;
      take(score(x, y, i, wallsBy(game, x, y, spec.range).length), { i });
    }
  }
  if (!best) return;
  b.ram = best.ram || null;
  let end = best.i;
  if (b.ram) {
    // Stand off first, for a run-up.
    const p = b.ram;
    for (let k = 1; k <= 4; k++) {
      const [x, y] = [p.x - p.hx * k, p.y - p.hy * k];
      if (!canFloat(game, x, y)) break;
      const i = game.idx(Math.floor(x), Math.floor(y));
      if (ways.dist[i] < Infinity) end = i;
    }
  }
  b.path = pathTo(game, s, ways, end);
}

// ---- the attacks -----------------------------------------------------------

const plus = (x, y) => [[x, y], ...DIR4.map(([dx, dy]) => [x + dx, y + dy])];
const square = (x, y, n) => Array.from({ length: n * n }, (_, k) => [x + (k % n), y + Math.floor(k / n)]);

// What the boss is about to hit: { shells: [{ tiles, delay }], heading }, or
// null if nothing is in reach.
function planAttack(game, s) {
  const { spec } = s.boss;
  const rng = game.rng;
  const b = s.boss;
  if (b.kind === 'ram') {
    if (!b.ram) return null;
    const [bx, by] = b.ram.bow;
    const tiles = wallsBy(game, bx, by, spec.shock).slice(0, spec.breaks).map((w) => [w.x, w.y]);
    return { shells: [{ tiles: [[Math.floor(bx), Math.floor(by)], ...tiles] }], heading: [b.ram.hx, b.ram.hy] };
  }
  if (b.kind === 'bomb') {
    // Fire for the land inside the walls, and any weapon on it. Once the
    // walls are down there is no such land, so it goes for the weapons left.
    const ground = [];
    const inside = game.claimed.some((c) => c);
    for (let y = 0; y < game.h; y++)
      for (let x = 0; x < game.w; x++) {
        const i = game.idx(x, y);
        const st = game.structures[i];
        if ((inside ? game.claimed[i] && (st === S.NONE || st === S.EMPL) : st === S.EMPL) && Math.hypot(x + 0.5 - s.x, y + 0.5 - s.y) <= spec.range) ground.push([x, y], ...(st === S.EMPL ? [[x, y]] : []));
      }
    if (!ground.length) return null;
    const shells = Array.from({ length: spec.shots }, (_, k) => {
      const [x, y] = rng.pick(ground);
      return { tiles: square(x - 1, y - 1, 3), delay: k * spec.gap };
    });
    return { shells, heading: toward(s, shells[0].tiles[4]) };
  }
  const walls = wallsBy(game, s.x, s.y, spec.range);
  if (b.kind === 'castle') {
    if (!walls.length) return null;
    const shells = Array.from({ length: spec.shots }, (_, k) => {
      const w = rng.pick(walls);
      return { tiles: square(w.x - rng.int(0, 1), w.y - rng.int(0, 1), 2), delay: k * spec.gap };
    });
    return { shells, heading: toward(s, shells[0].tiles[0]) };
  }
  if (b.kind === 'broadside') {
    if (!walls.length) return null;
    // The stretch, straight along or across the map, with most wall in it.
    let best = null;
    for (let k = 0; k < 14; k++) {
      const w = rng.pick(walls);
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const off = rng.int(0, spec.shots - 1);
        const line = Array.from({ length: spec.shots }, (_, i) => [w.x + dx * (i - off), w.y + dy * (i - off)]);
        const hits = line.filter(([x, y]) => game.inBounds(x, y) && game.structures[game.idx(x, y)] === S.WALL).length;
        if (!best || hits > best.hits) best = { hits, line, dx, dy };
      }
    }
    const turn = s.hx * best.dx + s.hy * best.dy < 0 ? -1 : 1;
    return { shells: best.line.map((t, k) => ({ tiles: [t], delay: k * spec.gap })), heading: [best.dx * turn, best.dy * turn] };
  }
  if (b.kind === 'ironclad') {
    const guns = b.turrets.filter((t) => t > 0).length;
    const keeps = game.keeps.filter((k) => !k.ruined);
    if (!guns || !keeps.length) return null;
    const far = (k) => Math.hypot(k.x + 1 - s.x, k.y + 1 - s.y) + (k.held ? 0 : 100);
    const keep = keeps.reduce((a, c) => (far(c) < far(a) ? c : a));
    const [kx, ky] = [keep.x + 1, keep.y + 1];
    const l = Math.hypot(s.x - kx, s.y - ky) || 1;
    const shells = [];
    const n = Math.round((spec.shots * guns) / 2);
    for (let k = 0; k < n; k++) {
      const d = 2 + ((n - 1 - k) * spec.walk) / Math.max(1, n - 1);
      shells.push({ tiles: plus(Math.floor(kx + ((s.x - kx) / l) * d), Math.floor(ky + ((s.y - ky) / l) * d)), delay: k * spec.gap });
    }
    // Side on, so both turrets bear.
    return { shells, heading: [-(ky - s.y) / l, (kx - s.x) / l] };
  }
  const targets = [...walls.map((w) => [w.x, w.y]), ...game.emplacements.filter((e) => Math.hypot(e.x + 1 - s.x, e.y + 1 - s.y) <= spec.range).map((e) => [e.x, e.y])];
  const picked = [];
  for (let k = 0; k < 40 && targets.length && picked.length < spec.shots; k++) {
    const t = rng.pick(targets);
    if (picked.every((p) => Math.hypot(p[0] - t[0], p[1] - t[1]) >= 4)) picked.push(t);
  }
  if (!picked.length) return null;
  return { shells: picked.map(([x, y], k) => ({ tiles: plus(x, y), delay: k * spec.gap })), heading: null };
}

function toward(s, [x, y]) {
  const l = Math.hypot(x + 0.5 - s.x, y + 0.5 - s.y) || 1;
  return [(x + 0.5 - s.x) / l, (y + 0.5 - s.y) / l];
}

function fireShells(game, s, plan) {
  const { spec } = s.boss;
  const flight = Math.max(game.cfg.boss.minFlight, game.fleetOf(s).shipShot.flight);
  for (const shell of plan.shells) {
    const tiles = shell.tiles.filter(([x, y]) => game.inBounds(x, y));
    if (!tiles.length) continue;
    const cx = shell.tiles.reduce((a, t) => a + t[0], 0) / shell.tiles.length + 0.5;
    const cy = shell.tiles.reduce((a, t) => a + t[1], 0) / shell.tiles.length + 0.5;
    game.projectiles.push({
      id: game.nextId++,
      owner: 'enemy',
      kind: s.boss.kind === 'missiles' ? 'missile' : spec.scorch ? 'fire' : 'shot',
      scorch: !!spec.scorch,
      big: s.boss.kind !== 'broadside',
      tiles,
      x0: s.x,
      y0: s.y,
      z0: 0.9,
      x1: cx,
      y1: cy,
      t: -shell.delay,
      dur: flight,
      apex: s.boss.kind === 'broadside' ? 1.2 : 5,
    });
  }
  game.emit('bossFire', { id: s.id, x: s.x, y: s.y, kind: s.boss.kind });
}

// ---- the fight ---------------------------------------------------------------

function enter(s, state, secs) {
  s.boss.state = state;
  s.boss.t = secs;
}

function sailOn(game, s, wait) {
  const b = s.boss;
  b.marks = null;
  b.plan = null;
  b.stunned = false;
  b.ramming = false;
  b.wait = wait;
  enter(s, 'sail', 0);
  chooseGoal(game, s);
}

// Called as each Siege opens.
export function readyBoss(game, s) {
  const [a, b] = game.cfg.boss.firstAttack;
  sailOn(game, s, game.rng.range(a, b));
}

export function updateBoss(game, s, dt) {
  const b = s.boss;
  const cfg = game.cfg.boss;
  const { spec } = s.boss;
  b.t -= dt;
  b.wait -= dt;
  pushAside(game, s, dt);
  if (b.ramming) return charge(game, s, dt);
  if (b.state === 'sail') {
    const next = b.path[0];
    if (next) {
      const d = Math.hypot(next[0] - s.x, next[1] - s.y);
      const step = Math.min(d, s.speed * game.shipPace * dt);
      if (d > 1e-3) {
        s.hx = (next[0] - s.x) / d;
        s.hy = (next[1] - s.y) / d;
        s.x += s.hx * step;
        s.y += s.hy * step;
      }
      if (d - step < 0.05) b.path = b.path.slice(1);
    }
    // A long way round doesn't put the attack off for ever, but a ram has
    // to be lined up first.
    if (b.wait <= 0 && (!b.path.length || (b.wait < -cfg.patience && b.kind !== 'ram'))) {
      const plan = planAttack(game, s);
      if (!plan) return sailOn(game, s, 2);
      b.plan = plan;
      b.marks = plan.shells.flatMap((x) => x.tiles).filter(([x, y]) => game.inBounds(x, y));
      if (plan.heading) [s.hx, s.hy] = plan.heading;
      enter(s, 'aim', spec.aim ?? cfg.aim);
      game.emit('bossAim', { id: s.id, x: s.x, y: s.y, kind: b.kind });
    }
  } else if (b.state === 'aim' && b.t <= 0) {
    if (b.kind === 'ram') {
      b.ramming = true;
      return;
    }
    fireShells(game, s, b.plan);
    b.marks = null; // from here the shells in the air carry the marks
    enter(s, 'open', spec.open ?? cfg.open);
  } else if (b.state === 'open' && b.t <= 0) {
    sailOn(game, s, game.rng.range(...(spec.rest ?? cfg.rest)));
  }
}

// The ram's rush for the beach. Where it strikes, the ground shakes walls down.
function charge(game, s, dt) {
  const b = s.boss;
  const p = b.ram;
  const d = Math.hypot(p.x - s.x, p.y - s.y);
  const step = Math.min(d, b.spec.charge * dt);
  if (d > 1e-3) {
    s.x += ((p.x - s.x) / d) * step;
    s.y += ((p.y - s.y) / d) * step;
  }
  if (d - step > 0.02) return;
  b.ramming = false;
  game.emit('bossRam', { id: s.id, x: p.bow[0], y: p.bow[1] });
  for (const [x, y] of b.plan.shells[0].tiles) game.strikeTile(x, y, { boss: true });
  b.marks = null;
  enter(s, 'open', b.spec.open);
}

// Smaller ships are shouldered out of the way, and so is another boss, unless
// it is running for the beach or stuck on it.
function pushAside(game, s, dt) {
  for (const o of game.ships) {
    if (o === s || o.sinking > 0 || (o.boss?.kind === 'ram' && o.boss.state !== 'sail')) continue;
    if (hullDistance(s, o.x, o.y) >= 1.5) continue;
    const k = Math.max(-HULL, Math.min(HULL, (o.x - s.x) * s.hx + (o.y - s.y) * s.hy));
    let dx = o.x - s.x - s.hx * k;
    let dy = o.y - s.y - s.hy * k;
    const l = Math.hypot(dx, dy);
    [dx, dy] = l > 0.05 ? [dx / l, dy / l] : [-s.hy, s.hx];
    const nx = o.x + dx * dt * 1.6;
    const ny = o.y + dy * dt * 1.6;
    if (nx > 0.5 && ny > 0.4 && nx < game.w - 0.5 && ny < game.h - 0.5 && (o.boss ? canFloat(game, nx, ny) : game.waterAt(nx, ny))) {
      o.x = nx;
      o.y = ny;
    }
  }
}

// A player's shot has struck the boss at (x, y), hurting all within `reach`.
// Returns the damage done, which is more on an open weak spot.
export function hitBoss(game, s, x, y, reach, damage) {
  const b = s.boss;
  const { spec } = s.boss;
  const spots = weakSpots(s);
  const near = spots.findIndex((w) => w.open && Math.hypot(w.x - x, w.y - y) <= reach);
  if (b.kind === 'ironclad') {
    if (near < 0) return damage;
    b.turrets = b.turrets.map((t, i) => (i === near ? Math.max(0, t - damage) : t));
    game.emit('bossWeak', { id: s.id, x: spots[near].x, y: spots[near].y, kind: b.kind });
    if (b.turrets[near] > 0) return damage;
    game.emit('bossTurret', { id: s.id, x: spots[near].x, y: spots[near].y });
    return damage + spec.bonus;
  }
  // At a weak moment the whole ship is exposed; a weak place must be hit.
  if (b.kind === 'castle' ? near < 0 : !spots[0].open) return damage;
  game.emit('bossWeak', { id: s.id, x: spots[0].x, y: spots[0].y, kind: b.kind });
  if (b.kind === 'broadside' || b.kind === 'missiles') {
    // Its own powder goes up, and the attack with it.
    b.marks = null;
    b.plan = null;
    b.stunned = true;
    enter(s, 'open', game.cfg.boss.stun);
    game.emit('bossStunned', { id: s.id, x: s.x, y: s.y, kind: b.kind });
    return damage + spec.bonus;
  }
  return damage * 2;
}
