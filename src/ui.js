import { PHASE } from './game.js';
import { CONFIG } from './config.js';
import { STAGE_COUNT } from './eras.js';
import { chapterName } from './lastkeep.js';
import { FAMILIES, armsArt, bannerArt } from './families.js';
import { SIDES } from './coasts.js';
import { STORM, NIGHT } from './weather.js';
import { UPGRADES } from './upgrades.js';
import { upgradeIcon } from './upgradepick.js';
import { weakSpots } from './bosses.js';
import { artUrl, setBackdrop, preload, PHASE_ART, TOAST_ICONS, toastIcon, TIPS, tipSeen, markTip } from './art.js';

// What each era's weapon does, in a line, for the title screen and banners.
const WEAPON_NOTES = {
  catapult: 'Slow, high arc, short range. Stones splash a little.',
  trebuchet: 'Very slow, long range. Each stone hits twice as hard.',
  cannon: 'Flat, fast shots. Easier to hit moving ships.',
  mortar: 'Steep lob. Shells burst over a 3 x 3 area, deadly to sappers.',
  artillery: 'Fast shells, long range, two-shot bursts.',
  missile: 'Slow launch, then homes on the ship nearest your aim.',
};

// Hints for finger play; see Input for how touch maps to actions.
function touchPhaseInfo(phase, era) {
  const w = era.plural.toLowerCase();
  switch (phase) {
    case PHASE.MUSTER:
      return { name: 'Muster', hint: 'Tap a keep to make it your home keep.' };
    case PHASE.ARM:
      return { name: 'Arm', hint: `Tap your claimed (blue) land to place ${w}.` };
    case PHASE.SIEGE:
      return {
        name: 'Siege',
        hint: era.id === 'missile' ? 'Tap near a ship to launch at it.' : 'Tap to fire. Lead moving ships.',
      };
    case PHASE.MEND:
      return { name: 'Mend', hint: 'Drag the stone or use the arrows, then tap Place. Tapping the map drops it there.' };
    default:
      return phaseInfo(phase, era);
  }
}

function phaseInfo(phase, era) {
  const w = era.plural.toLowerCase();
  const one = era.weapon.toLowerCase();
  switch (phase) {
    case PHASE.MUSTER:
      return { name: 'Muster', hint: 'Click a keep to make it your home keep. A starter wall will be raised around it.' };
    case PHASE.ARM:
      return { name: 'Arm', hint: `Click inside your claimed (blue) land to place ${w}. Enter to finish early.` };
    case PHASE.SIEGE:
      return {
        name: 'Siege',
        hint:
          era.id === 'missile'
            ? 'Aim near a ship and click. A red ring shows the lock; the missile follows that ship.'
            : `Aim and click to fire. Each click fires the next loaded ${one}. Lead moving ships.`,
      };
    case PHASE.MEND:
      return { name: 'Mend', hint: 'Lay stone to close breaches and enclose more keeps. R or right-click rotates, click or Space drops.' };
    default:
      return { name: 'Stage over', hint: '' };
  }
}

const WAY_WORDS = { left: '← Ships closing on the left', right: 'Ships closing on the right →', up: '↑ Ships closing from ahead', down: '↓ Ships closing from behind' };

// The warning for sides the newest wave has opened up, or '' if none.
function sideWarning(game, screenWay) {
  if (!game.newSides.length || !screenWay) return '';
  return game.newSides
    .map((side) => {
      const [x, y] = SIDES[side].in;
      return WAY_WORDS[screenWay(-x, -y)];
    })
    .join(' · ');
}

// What the forecast says of a round's weather, for the banner before Arm.
function forecastLine(game) {
  if (game.sky.kind === STORM) return game.weapon.homing ? 'Storm: missiles lock from closer' : 'Storm: wind will push your shots';
  if (game.sky.kind === NIGHT) return 'Night siege: your fire lights the sea';
  return '';
}

// The weather notice under the top bar: what is here, or what is coming.
export function weatherNote(game) {
  const { sky } = game;
  if (game.phase === PHASE.MEND) {
    const next = game.nextSky.kind;
    return next === STORM ? 'Next round: storm' : next === NIGHT ? 'Next round: night siege' : '';
  }
  if (game.phase !== PHASE.ARM && game.phase !== PHASE.SIEGE) return '';
  const coming = game.phase === PHASE.ARM;
  if (sky.kind === NIGHT) return coming ? 'Forecast: night siege' : 'Night siege';
  if (sky.kind !== STORM) return '';
  const lead = coming ? 'Forecast: storm' : 'Storm';
  if (game.weapon.homing) return `${lead} · shorter missile lock`;
  return `${lead} · ${sky.wind.strong ? 'strong' : 'fresh'} wind`;
}

// Banner text for the start of a timed phase: `name` for the countdown,
// `go` once it begins, and a one-line `sub` saying what to do.
export function phaseBanner(phase, game, screenWay) {
  switch (phase) {
    case PHASE.ARM: {
      const what = game.armLeft === 1 ? game.era.weapon.toLowerCase() : game.era.plural.toLowerCase();
      return { name: 'Arm', go: 'Arm', sub: forecastLine(game) || sideWarning(game, screenWay) || `${game.armLeft} ${what} to place` };
    }
    case PHASE.SIEGE:
      return { name: 'Siege', go: 'Siege!', sub: 'Fire on the fleet' };
    case PHASE.MEND:
      return { name: 'Mend', go: 'Mend', sub: 'Close the breaches' };
    default:
      return null;
  }
}

export function eraTitle(era) {
  return `Era ${era.numeral} · ${era.age} · ${era.plural}`;
}

const HS_KEY = 'ironmoat.highscores.v1';

export function loadHighScores() {
  try {
    return JSON.parse(localStorage.getItem(HS_KEY)) || [];
  } catch {
    return [];
  }
}

export function saveHighScore(entry) {
  const list = loadHighScores();
  list.push(entry);
  list.sort((a, b) => b.score - a.score);
  const top = list.slice(0, 5);
  try {
    localStorage.setItem(HS_KEY, JSON.stringify(top));
  } catch {
    // storage may be unavailable (private mode); scores just are not kept
  }
  return { list: top, rank: top.indexOf(entry) };
}

// A boss's name in the middle of a sentence.
const midName = (name) => name.replace(/^The /, 'the ');

// Bosses by name: "The Dragon, the Ironclad and the Bomb Ship".
const listNames = (names, start = false) => {
  const list = names.map((n, i) => (start && i === 0 ? n : midName(n)));
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
};
const bossNames = (game) => game.bossEras.map((n) => game.fleets.get(n).era.boss.name);

// "Ancient and Modern fleets", for a chapter whose ships come from two eras.
export const fleetLine = (game) => `${game.fleetEras.map((n) => game.fleets.get(n).era.age).join(' and ')} fleets`;

const SHIP_NAMES = { skiff: 'Skiff', barge: 'Troop barge', galley: 'Fire galley', flagship: 'Flagship' };

// Notices: how long each stays up, its fade-out, and how many show at once.
const TOAST_MS = 2600;
const TOAST_FADE_MS = 500;
const TOAST_MAX = 3;
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const $ = (id) => document.getElementById(id);

// Line drawings for the power button, on a 24 x 24 grid.
const POWER_ICONS = {
  volley: '<path d="M12 3c.6 3.6 5 5.4 5 10a5 5 0 0 1-10 0c0-2 1-3.2 2-4 .2 1.5 1 2.3 1.8 2.5C10.5 8.5 11 5.5 12 3z"/><path d="M5 21h14"/>',
  boulders: '<path d="M8 4l6-1 4 4-1 6-6 1-5-4z"/><path d="M8 4l3 4 7-1M11 8l0 6"/><path d="M3 19c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>',
  chain: '<circle cx="5.5" cy="17.5" r="3.2"/><circle cx="18.5" cy="6.5" r="3.2"/><path d="M8.2 15.4l1.6-1.4M11 13l2-1.8M14.3 10l1.6-1.3"/>',
  creeping: '<path d="M3 20h18"/><path d="M5 16l1-4 1 4M11 16l1.3-7 1.3 7M17 16l1.5-11L20 16"/>',
  railway: '<path d="M3 18h18M5 18v-3h10v3"/><circle cx="7.5" cy="19.5" r="1.4"/><circle cx="12.5" cy="19.5" r="1.4"/><path d="M7 14L19 5l1.6 2L10 14.8"/>',
  airstrike: '<path d="M12 2.5l1.5 6L21 14v2l-7.5-2.5-.5 5 2.5 2v1L12 20.5 8.5 21.5v-1l2.5-2-.5-5L3 16v-2l7.5-5.5z"/>',
};

export class UI {
  constructor() {
    this.el = {
      hud: $('hud'),
      phase: $('phase-name'),
      hint: $('phase-hint'),
      timer: $('timer-fill'),
      timerText: $('timer-text'),
      score: $('stat-score'),
      stage: $('stat-stage'),
      eraLabel: $('era-label'),
      sunk: $('stat-sunk'),
      wave: $('stat-wave'),
      keeps: $('stat-keeps'),
      extra: $('stat-extra'),
      weather: $('weather'),
      weatherText: $('weather-text'),
      windArrow: $('wind-arrow'),
      upgradeBtn: $('upgrade-btn'),
      upgradeChip: $('upgrade-chip'),
      pieces: $('pieces'),
      cur: $('piece-current'),
      stonesLabel: $('stones-label'),
      next: $('piece-next'),
      banner: $('banner'),
      bannerTitle: $('banner-title'),
      bannerSub: $('banner-sub'),
      toasts: $('toasts'),
      title: $('title-screen'),
      over: $('over-screen'),
      pause: $('pause-screen'),
      touchMend: $('touch-mend'),
      touchArm: $('touch-arm'),
      touchPlace: $('touch-place'),
      dpad: $('dpad'),
      emblem: $('phase-emblem'),
      bannerArt: $('banner-art'),
      flash: $('art-flash'),
      tip: $('tip'),
      tipImg: $('tip-img'),
      tipText: $('tip-text'),
      cine: $('cine'),
      cineTitle: $('cine-title'),
      cineSub: $('cine-sub'),
      cineTally: $('cine-tally'),
      boss: $('boss-bar'),
      power: $('power-btn'),
      powerIcon: $('power-icon'),
      powerLabel: $('power-label'),
    };
    this.emblemKey = '';
    this.tipTimer = 0;
    this.tipQueue = [];
    this.el.tip.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.hideTip();
    });
    setBackdrop(this.el.pause, 'pause');
    preload(...Object.values(TOAST_ICONS).map((n) => `toast/${n}.webp`), ...Object.keys(PHASE_ART).map((p) => `emblem/${p}.webp`));
    this.touch = false;
    this.screenWay = null; // WorldView.screenWay, set by main.js
    this.bannerTimer = 0;
    this.lastPieceKey = '';
  }

  // Title screen with an era picker; locked eras are greyed out.
  // `lastKeep`: { saved, scores, onStart, onResume } for the endless run.
  showTitle(unlocked, onStart, lastKeep = null) {
    this.renderScores($('title-scores'), loadHighScores(), -1);
    setBackdrop(this.el.title, 'title');
    this.el.title.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    this.hideTip(true);
    const box = $('era-select');
    const detail = $('era-detail');
    box.innerHTML = '';
    let chosen = unlocked;
    const buttons = CONFIG.eras.map((era, i) => {
      const b = document.createElement('button');
      const stage = i + 1;
      b.innerHTML = `<img src="${artUrl(`era-icon/${stage}.webp`)}" alt=""><b>${era.numeral}</b>${era.weapon}`;
      b.disabled = stage > unlocked;
      b.title = b.disabled ? 'Clear the stage before it to unlock' : eraTitle(era);
      b.addEventListener('click', () => select(stage));
      box.appendChild(b);
      return b;
    });
    const select = (stage) => {
      chosen = stage;
      buttons.forEach((b, i) => b.classList.toggle('sel', i + 1 === stage));
      const era = CONFIG.eras[stage - 1];
      detail.textContent = `Stage ${stage}: ${era.age} era. ${WEAPON_NOTES[era.id]}`;
    };
    select(unlocked);
    const leave = (fn) => () => {
      this.el.title.classList.add('hidden');
      this.el.hud.classList.remove('hidden');
      fn();
    };
    preload(...Object.keys(FAMILIES).flatMap((id) => [bannerArt(id), armsArt(id)]));
    $('start-btn').onclick = leave(() => onStart(chosen));
    if (!lastKeep) return;
    const { saved, scores, onResume } = lastKeep;
    const resume = $('keep-resume');
    resume.classList.toggle('hidden', !saved);
    if (saved) resume.textContent = `Continue · ${chapterName(saved.chapter)}`;
    resume.onclick = leave(onResume);
    const fresh = $('keep-start');
    fresh.textContent = saved ? 'New run' : 'Start a run';
    fresh.classList.toggle('secondary', !!saved);
    fresh.onclick = leave(lastKeep.onStart);
    $('keep-best').textContent = scores.length ? `Best: ${fmt(scores[0].score)} points · reached ${chapterName(scores[0].chapter)}` : '';
  }

  // Called when a new stage starts.
  setStage(game) {
    this.el.eraLabel.textContent = eraTitle(game.era);
    $('stat-stage-label').textContent = game.run ? 'Chapter' : 'Stage';
    this.el.stage.textContent = game.run ? game.run.chapter : `${game.stage} / ${STAGE_COUNT}`;
    $('tide-chip').classList.toggle('hidden', !game.run?.tide);
    $('upgrade-lasts').textContent = game.run ? 'You get one per chapter, and it lasts for the whole run.' : 'You get one per stage, and it lasts until the stage ends.';
    this.landingShown = false;
    this.el.powerIcon.innerHTML = POWER_ICONS[game.era.power.kind];
    this.el.power.setAttribute('aria-label', game.era.power.name);
    preload('sapper-landing.webp');
    preload(...game.bossEras.map((n) => `flagship/${n}.webp`), 'strip/flagship-sunk.webp', 'strip/fleet-broken.webp');
    for (const p of Object.keys(PHASE_ART)) preload(`strip/${p}.webp`);
  }

  // The era's painting fills the screen for `secs` behind the era banner.
  eraIntro(stage, secs = 3) {
    const f = this.el.flash;
    setBackdrop(f, `era${stage}`);
    f.style.setProperty('--dur', secs + 's');
    f.classList.remove('hidden', 'play');
    void f.offsetWidth;
    f.classList.add('play');
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => f.classList.add('hidden'), secs * 1000 + 100);
  }

  // A first-time tip card; each id shows once per browser.
  tip(id) {
    if (!TIPS[id] || tipSeen(id) || this.tipQueue.includes(id) || this.tipId === id) return;
    if (this.tipTimer > 0) {
      this.tipQueue.push(id);
      return;
    }
    markTip(id);
    this.tipId = id;
    this.el.tipImg.src = artUrl(`tip/${id}.webp`);
    this.el.tipText.textContent = TIPS[id];
    this.el.tip.classList.remove('hidden', 'out');
    this.tipTimer = 8;
  }

  hideTip(all = false) {
    if (all) this.tipQueue = [];
    if (this.tipTimer <= 0 && this.el.tip.classList.contains('hidden')) return;
    this.tipTimer = 0;
    this.tipId = null;
    this.el.tip.classList.add('out');
    clearTimeout(this.tipHide);
    this.tipHide = setTimeout(() => {
      this.el.tip.classList.add('hidden');
      const next = this.tipQueue.shift();
      if (next) this.tip(next);
    }, 600);
  }

  // ---- films between phases (src/cinema) ----------------------------------

  // Black bars, a caption and, after Mend, the round's score. Notices wait
  // until the film is over.
  beginFilm(kind, game, caption = null) {
    this.film = { kind, lines: [], total: 0 };
    this.heldToasts = [];
    this.hideTip(true); // tips still waiting belong to the phase just gone
    const n = game.shipsAfloat();
    const [title, sub] =
      kind === 'fleet'
        ? [`${n} ${n === 1 ? 'ship' : 'ships'} on the horizon`, `Round ${game.round} · Era ${game.era.numeral}`]
        : [`${game.heldKeeps().length} of ${game.keeps.length} keeps held`, `Round ${game.round - 1} complete`];
    this.el.cineTitle.textContent = title;
    this.el.cineSub.textContent = sub;
    const m = kind === 'banners' ? game.lastMend : null;
    if (m) {
      const lines = [['Keeps held', m.keepPts], ['Land', m.tilePts], ['Bonus plots', m.bonus], ['Spare stones', m.sparePts]].filter(([, v]) => v > 0);
      this.film.lines = lines.map(([label, value]) => ({ label, value }));
      this.film.total = m.gained;
    }
    this.el.cineTally.innerHTML = '';
    for (const line of this.film.lines) {
      const row = document.createElement('div');
      const label = document.createElement('span');
      label.textContent = line.label;
      line.out = document.createElement('b');
      row.append(label, line.out);
      this.el.cineTally.append(row);
      line.row = row;
    }
    if (m) {
      const row = document.createElement('div');
      row.className = 'total';
      row.innerHTML = '<span>This round</span><b></b>';
      this.film.sum = row.lastChild;
      this.el.cineTally.append(row);
    }
    this.el.cineTally.classList.toggle('hidden', !m);
    if (caption) this.filmCaption(caption, game);
    clearTimeout(this.cineHide);
    this.el.cine.classList.remove('hidden', 'out');
    void this.el.cine.offsetWidth;
    this.el.cine.classList.add('on');
    document.body.classList.add('film');
    this.filmProgress(0);
  }

  // ---- the opening film (src/opening) ----

  beginOpening() {
    const { cine, cineTally } = this.el;
    this.film = null;
    cineTally.classList.add('hidden');
    this.openingCaption(null);
    clearTimeout(this.cineHide);
    cine.classList.remove('hidden', 'out', 'titled');
    void cine.offsetWidth;
    cine.classList.add('on');
    document.body.classList.add('film');
  }

  openingCaption(era) {
    this.el.cineTitle.textContent = era ? era.plural : '';
    this.el.cineSub.textContent = era ? `Era ${era.numeral} · ${era.age}` : '';
  }

  // The game's name, over the last scene.
  openingTitle() {
    this.el.cine.classList.add('titled');
  }

  // The menu is coming up behind.
  openingOut() {
    this.el.cine.classList.add('out');
    this.el.cine.classList.remove('on');
    document.body.classList.remove('film');
  }

  endOpening() {
    this.el.cine.classList.add('hidden');
    this.el.cine.classList.remove('titled');
  }

  // The words under a replay (see cinema/replay.js).
  filmCaption(c, game) {
    const round = `Round ${game.round}`;
    let title;
    let sub;
    if (c.part === 'arrival') {
      title = `Era ${game.era.numeral} · ${game.era.age}`;
      sub = `${game.keeps.length} keeps on this coast`;
    } else if (c.part === 'flood') {
      title = 'The sea takes the land';
      sub = eraTitle(game.era);
    } else if (c.part === 'age') {
      title = game.run.chapter > STAGE_COUNT ? `Chapter ${game.run.chapter}` : `Era ${game.era.numeral} · ${game.era.age}`;
      sub = game.run.fleets ? `${fleetLine(game)} sail together` : 'The castle stands. A stronger fleet is coming';
    } else if (c.part === 'break') {
      title = 'Time breaks';
      sub = `${fleetLine(game)} sail together`;
    } else if (c.part === 'crown') {
      title = 'The crown passes';
      sub = game.run.left === 1 ? 'This is your last keep' : `${game.run.left} keeps left`;
    } else if (c.part === 'walls') {
      title = 'Your home keep';
      sub = 'The walls go up';
    } else if (c.part === 'sappers') {
      title = 'Sappers ashore';
      sub = `${round} · Wall them in or shell them`;
    } else if (c.part === 'flagship') {
      title = c.boss.name;
      sub = c.boss.attack;
      this.el.cineTally.classList.add('hidden');
    } else if (c.part === 'won') {
      title = `Era ${game.era.numeral} held`;
      sub = 'The fleet turns for home';
    } else if (c.part === 'fallen') {
      title = game.run?.left > 1 ? 'Your home keep has fallen' : game.run ? 'The last keep has fallen' : 'The keeps have fallen';
      sub = `Era ${game.era.numeral} · Round ${game.round}`;
    } else if (c.part === 'breach') {
      title = c.total === 1 ? 'A gap in the walls' : `${c.total} gaps in the walls`;
      sub = `${round} · Time to mend`;
    } else if (c.owner === 'enemy') {
      title = c.weaponLost ? `${game.era.weapon} lost` : c.wall ? 'The wall is breached' : 'The enemy strikes';
      sub = `${round} · Enemy shot of the round`;
    } else {
      const names = c.sunk.map((s) => SHIP_NAMES[s] || s); // a boss by its own name
      title = names.length > 1 ? `${names.length} ships sunk with one shot` : names.length ? `${names[0]} sunk` : c.hit ? 'A solid hit' : 'Sappers stopped';
      sub = c.power ? `${round} · ${game.era.power.name}` : `${round} · Shot of the round · ${c.tiles} tiles`;
    }
    this.el.cineTitle.textContent = title;
    this.el.cineSub.textContent = sub;
  }

  // Counts the score up, a line at a time. Returns true each time a new line
  // starts, for its sound.
  filmProgress(k) {
    const f = this.film;
    if (!f || !f.sum) return;
    const n = f.lines.length;
    const at = Math.min(1, Math.max(0, (k - 0.08) / 0.6)) * n;
    let sum = 0;
    f.lines.forEach((line, i) => {
      const part = Math.min(1, Math.max(0, at - i));
      const v = Math.round(line.value * part);
      sum += v;
      line.row.classList.toggle('shown', part > 0);
      line.out.textContent = `+${fmt(v)}`;
      if (part > 0 && !line.rung) {
        line.rung = true;
        this.onTally?.(i);
      }
    });
    f.sum.textContent = `+${fmt(sum)}`;
  }

  endFilm(last = false) {
    // Nothing said before a stage's last film still matters after it.
    if (last) {
      this.bannerTimer = 0;
      this.el.banner.classList.remove('show');
      this.el.banner.classList.add('fade');
    }
    const kind = this.film?.kind;
    this.film = null;
    document.body.classList.remove('film');
    this.el.cine.classList.remove('on');
    this.el.cine.classList.add('out');
    this.cineHide = setTimeout(() => this.el.cine.classList.add('hidden'), 500);
    for (const { score, args } of this.heldToasts) {
      // The film already counted the score up.
      if (!(score && kind === 'banners')) this.toast(...args);
    }
    this.heldToasts = [];
  }

  setPaused(p) {
    this.el.pause.classList.toggle('hidden', !p);
  }

  // `art`: { strip: 'siege' } for a painted strip behind the words, or
  // { cutout: 'flagship/3' } for a cut-out above them.
  banner(title, sub = '', secs = 2, art = null) {
    const a = this.el.bannerArt;
    a.classList.toggle('hidden', !art);
    this.el.banner.classList.toggle('with-cutout', !!(art && art.cutout));
    if (art) {
      const path = art.strip ? `strip/${art.strip}` : art.cutout;
      const url = artUrl(`${path}.webp`);
      if (!a.src.endsWith(url)) a.src = url;
      a.className = art.strip ? 'strip' : 'cutout';
    }
    this.el.bannerTitle.textContent = title;
    this.el.bannerSub.textContent = sub;
    this.el.banner.classList.remove('hidden');
    this.el.banner.classList.remove('fade');
    void this.el.banner.offsetWidth;
    this.el.banner.classList.add('show');
    this.bannerTimer = secs;
  }

  // Short notices above the bottom edge. They never pile up: a notice whose
  // `key` (its text, or a shared slot such as 'feedback') is already showing
  // just updates that one and keeps it up; at most TOAST_MAX show at once,
  // the oldest leaving first.
  toast(text, kind = '', icon = '', key = text) {
    if (this.film) {
      this.heldToasts.push({ args: [text, kind, icon, key], score: icon === TOAST_ICONS.mendResult });
      return;
    }
    this.toastsLive ||= new Map(); // key -> { d, label, timers }
    let t = this.toastsLive.get(key);
    if (!t) {
      const d = document.createElement('div');
      const label = document.createElement('span');
      d.append(label);
      t = { d, label, img: null, timers: [] };
      this.toastsLive.set(key, t);
      this.el.toasts.appendChild(d);
      while (this.toastsLive.size > TOAST_MAX) this.dropToast(this.toastsLive.keys().next().value);
    }
    t.d.className = 'toast ' + kind + (icon ? ' has-icon' : '');
    if (icon && !t.img) {
      t.img = document.createElement('img');
      t.img.alt = '';
      t.d.prepend(t.img);
    }
    if (icon) {
      t.img.src = toastIcon(icon);
    } else if (t.img) {
      t.img.remove();
      t.img = null;
    }
    t.label.textContent = text;
    for (const id of t.timers) clearTimeout(id);
    t.timers = [
      setTimeout(() => t.d.classList.add('out'), TOAST_MS - TOAST_FADE_MS),
      setTimeout(() => this.dropToast(key), TOAST_MS),
    ];
  }

  dropToast(key) {
    const t = this.toastsLive.get(key);
    if (!t) return;
    for (const id of t.timers) clearTimeout(id);
    t.d.remove();
    this.toastsLive.delete(key);
  }

  handleEvents(events, game) {
    for (const e of events) {
      switch (e.type) {
        case 'phase': {
          // Heads-up: name the coming phase and count down while the game is frozen.
          const b = phaseBanner(e.phase, game, this.screenWay);
          if (b && e.warning > 0) {
            this.banner(`${b.name} in ${Math.ceil(e.warning)}`, b.sub, e.warning + 0.2, { strip: e.phase });
            this.warnShown = Math.ceil(e.warning);
          }
          break;
        }
        case 'phaseStart': {
          const b = phaseBanner(e.phase, game);
          if (b) this.banner(b.go, b.sub, 1.2, { strip: e.phase });
          this.warnShown = 0;
          this.phaseTip(e.phase, game);
          if (e.phase === PHASE.MEND && game.stonesForKeeps > 0) {
            const n = game.stonesForKeeps;
            const secs = game.phaseLength - game.cfg.timers.mend;
            this.toast(`Keeps to claim: +${n} stones${secs > 0 ? `, +${secs}s` : ''}`, 'good', TOAST_ICONS.homeChosen);
          }
          break;
        }
        case 'crownPassed':
          this.toast('Your home keep is gone. The crown passes to another', 'bad', TOAST_ICONS.homeChosen);
          break;
        case 'homeChosen':
          this.toast('Home keep chosen. Walls raised.', '', TOAST_ICONS.homeChosen);
          break;
        case 'sink':
          this.toast(`${e.boss || SHIP_NAMES[e.ship] || 'Ship'} sunk  +${fmt(e.points)}`, 'good', TOAST_ICONS[e.ship]);
          if (e.boss) this.banner(`${e.boss} sunk!`, game.bosses.length ? `${listNames(game.bosses.map((s) => s.boss.name), true)} ${game.bosses.length > 1 ? 'fight' : 'fights'} on` : 'The enemy fleet is leaderless', 2.6, { strip: 'flagship-sunk' });
          break;
        case 'flagship':
          if (game.bossEras.length === 1) {
            this.banner(e.boss, game.era.boss.weak, 3.2, { cutout: `flagship/${e.era}` });
          } else if (e === events.find((x) => x.type === 'flagship')) {
            const names = events.filter((x) => x.type === 'flagship').map((x) => x.boss);
            this.banner(names.length > 2 ? 'Three bosses!' : names.length > 1 ? 'Two bosses!' : e.boss, `${listNames(names, true)} ${names.length > 1 ? 'attack together' : 'attacks'}`, 3.6, { cutout: `flagship/${e.era}` });
          }
          break;
        case 'bossLeft':
          this.banner('Quota sunk!', e.here.length ? `Now finish ${listNames(e.here)}` : `${listNames(bossNames(game), true)} ${game.bossEras.length > 1 ? 'are' : 'is'} still to come`, 2.4, { strip: 'fleet-broken' });
          break;
        case 'bossLeaves':
          this.toast(`${e.boss} sails away`, 'bad', TOAST_ICONS.fleetWithdraws);
          break;
        case 'bossStunned':
          this.toast('Direct hit! Its attack is broken', 'good', TOAST_ICONS.flagship);
          break;
        case 'bossTurret':
          this.toast('Turret knocked out!', 'good', TOAST_ICONS.flagship);
          break;
        case 'powerReady':
          this.toast(`${game.era.power.name} ready! ${this.touch ? 'Tap the gold button' : 'Press F'}`, 'good');
          break;
        case 'upgrade':
          this.toast(`${UPGRADES[e.id].name} ${game.run ? 'for the rest of the run' : 'until the stage ends'}`, 'good');
          break;
        case 'power':
          this.toast(`${game.era.power.name}!`, 'good');
          break;
        case 'scorched':
          this.tip('scorch');
          break;
        case 'quota':
          this.banner(events.find((x) => x.type === 'sink' && x.boss)?.boss.concat(' sunk!') ?? 'Fleet broken!', game.keepEnclosed() ? 'Hold your walls until the Siege ends' : 'Close a wall around a keep to win', 2.2, { strip: 'fleet-broken' });
          break;
        case 'sapperKilled':
          this.toast(e.how === 'walled' ? `Sapper walled in  +${e.points}` : `Sapper down  +${e.points}`, 'good', TOAST_ICONS.sapperKilled);
          break;
        case 'landing':
          this.toast(`Sappers landed! (${e.count})`, 'bad', TOAST_ICONS.landing);
          // The first landing of a stage gets a banner with the painted cut-out.
          if (!this.landingShown) {
            this.landingShown = true;
            this.banner('Sappers landed!', 'Wall them in or shell them', 2.2, { cutout: 'sapper-landing' });
          }
          this.tip('sappers');
          break;
        case 'keepWrecked':
          this.toast('A keep was wrecked by sappers!', 'bad', TOAST_ICONS.keepWrecked);
          break;
        case 'emplLost':
          this.toast(e.why === 'unclaimed' ? `${game.era.weapon} lost: outside your walls` : `${game.era.weapon} destroyed`, 'bad', TOAST_ICONS.emplLost);
          break;
        case 'wave':
          if (e.n > 1 && game.newSides.length) this.toast(sideWarning(game, this.screenWay), 'bad', TOAST_ICONS.wave, 'side');
          if (e.n > 1) this.toast(`Wave ${e.n}: ${e.count} more ships sighted`, 'bad', TOAST_ICONS.wave);
          break;
        case 'fleetWithdraws':
          this.toast(`${e.count} ship${e.count === 1 ? '' : 's'} turn${e.count === 1 ? 's' : ''} for home`, 'good', TOAST_ICONS.fleetWithdraws);
          break;
        case 'dropBlocked':
          this.toast(e.why || "Can't build there", 'muted', '', 'feedback');
          break;
        case 'noShot':
          this.toast(e.reason === 'range' ? 'Out of range' : 'Reloading…', 'muted', '', 'feedback');
          break;
        case 'mendResult': {
          const parts = [`${e.held} keep${e.held === 1 ? '' : 's'} held +${fmt(e.keepPts)}`, `${e.tiles} tiles +${fmt(e.tilePts)}`];
          if (e.bonus) parts.push(`bonus plots +${fmt(e.bonus)}`);
          if (e.sparePts) parts.push(`${e.spare} spare stone${e.spare === 1 ? '' : 's'} +${fmt(e.sparePts)}`);
          if (e.crumbled) parts.push(`${e.crumbled} stray tile${e.crumbled === 1 ? '' : 's'} crumbled`);
          this.toast(parts.join(' · '), e.held ? 'good' : 'bad', TOAST_ICONS.mendResult);
          break;
        }
        default:
          break;
      }
    }
  }

  update(game, dt) {
    if (game.warning && this.warnShown) {
      const n = Math.ceil(game.warnLeft);
      if (n !== this.warnShown) {
        this.warnShown = n;
        this.el.bannerTitle.textContent = `${phaseBanner(game.phase, game).name} in ${n}`;
      }
    }
    const info = (this.touch ? touchPhaseInfo : phaseInfo)(game.phase, game.era);
    this.el.phase.textContent = info.name;
    const ek = PHASE_ART[game.phase] || '';
    if (ek !== this.emblemKey) {
      this.emblemKey = ek;
      this.el.emblem.classList.toggle('hidden', !ek);
      if (ek) this.el.emblem.src = artUrl(`emblem/${ek}.webp`);
    }
    if (this.tipTimer > 0 && !this.film) {
      this.tipTimer -= dt;
      if (this.tipTimer <= 0) this.hideTip();
    }
    this.el.hint.textContent = info.hint;
    const len = game.phaseLength || 1;
    const frac = game.phase === PHASE.MUSTER || game.phase === PHASE.OVER ? 0 : Math.max(0, game.phaseTime / len);
    this.el.timer.style.width = (frac * 100).toFixed(1) + '%';
    this.el.timer.classList.toggle('urgent', frac > 0 && game.phaseTime < 5);
    this.el.timerText.textContent = frac > 0 ? Math.ceil(game.phaseTime) + 's' : '';
    this.el.score.textContent = fmt(game.score);
    this.el.sunk.textContent = `${game.sunk} / ${game.cfg.fleet.quota}`;
    this.el.wave.textContent = `${game.wavesSpawned} / ${game.cfg.fleet.waves}`;
    this.el.keeps.textContent = `${game.heldKeeps().length} / ${game.run ? game.keeps.filter((k) => !k.ruined).length : game.keeps.length}`;
    let extra = '';
    if (game.phase === PHASE.ARM) extra = `${game.era.plural} to place: ${game.armLeft}`;
    else if (game.phase === PHASE.SIEGE) extra = `Loaded: ${game.readyCount()} / ${game.emplacements.length} · Ships afloat: ${game.shipsAfloat()}`;
    else if (game.phase === PHASE.MEND) {
      const bits = [];
      if (game.sappers.length) bits.push(`Sappers ashore: ${game.sappers.length}`);
      let burnt = 0;
      for (let i = 0; i < game.scorch.length; i++) if (game.scorch[i]) burnt++;
      if (burnt) bits.push(`Scorched tiles: ${burnt}`);
      extra = bits.join(' · ');
    }
    this.el.extra.textContent = extra;
    this.updateWeather(game);
    this.updateBoss(game);
    this.updatePower(game);
    this.updateUpgrade(game);

    const mend = game.phase === PHASE.MEND && game.piece;
    this.el.pieces.classList.toggle('hidden', !mend);
    if (this.touch) {
      this.el.touchMend.classList.toggle('hidden', !mend || game.warning);
      this.el.touchPlace.classList.toggle('hidden', !mend || game.warning);
      this.el.dpad.classList.toggle('hidden', !mend || game.warning);
      document.body.classList.toggle('pad-on', !!mend && !game.warning);
      this.el.touchArm.classList.toggle('hidden', game.phase !== PHASE.ARM || game.warning);
    }
    if (mend) {
      const label = `Stones ${game.stonesLeft}`;
      if (this.el.stonesLabel.textContent !== label) this.el.stonesLabel.textContent = label;
      const key = JSON.stringify([game.piece.cells, game.nextPiece && game.nextPiece.cells]);
      if (key !== this.lastPieceKey) {
        this.lastPieceKey = key;
        drawPiece(this.el.cur, game.piece.cells);
        drawPiece(this.el.next, game.nextPiece ? game.nextPiece.cells : []);
      }
    }

    if (this.bannerTimer > 0 && !this.film) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.el.banner.classList.add('fade');
    }
  }

  // The forecast or the weather, with an arrow for the wind as it blows
  // across the screen (`this.screenAngle` is set by main.js).
  updateWeather(game) {
    const note = weatherNote(game);
    this.el.weather.classList.toggle('hidden', !note);
    if (!note) return;
    if (this.el.weatherText.textContent !== note) this.el.weatherText.textContent = note;
    const wind = game.phase !== PHASE.MEND && !game.weapon.homing ? game.sky.wind : null;
    this.el.windArrow.classList.toggle('hidden', !wind);
    this.el.windArrow.classList.toggle('strong', !!wind?.strong);
    if (wind && this.screenAngle) this.el.windArrow.style.transform = `rotate(${this.screenAngle(wind.x, wind.y).toFixed(2)}rad)`;
  }

  // The button that brings the cards back, and a chip for the one picked.
  updateUpgrade(game) {
    this.el.upgradeBtn.classList.toggle('hidden', !game.upgradeReady || game.choosing);
    const { owned } = game.upgrade;
    const taken = owned[owned.length - 1];
    const chip = this.el.upgradeChip;
    chip.classList.toggle('hidden', !taken || game.phase === PHASE.OVER);
    if (!taken) return;
    const now = game.phase === PHASE.SIEGE && game.heavyShot();
    const text = now ? 'Heavy shot next' : owned.length > 1 ? `${owned.length} upgrades` : UPGRADES[taken].name;
    if (chip.dataset.text !== text) {
      chip.dataset.text = text;
      // A second version stands in for the first.
      chip.innerHTML = (now ? ['heavy'] : owned.filter((id) => !owned.includes(`${id}2`))).map(upgradeIcon).join('') + text;
      chip.title = owned.map((id) => UPGRADES[id].name).join(', ');
      chip.classList.toggle('now', now);
    }
  }

  // The power button. `this.aiming` is set by main.js from the input.
  updatePower(game) {
    const b = this.el.power;
    const show = game.cfg.power.on && game.phase === PHASE.SIEGE;
    b.classList.toggle('hidden', !show);
    if (!show) return;
    const { charge, usedIn } = game.power;
    const aiming = !!this.aiming;
    const spec = game.era.power;
    b.style.setProperty('--fill', charge.toFixed(3));
    b.classList.toggle('ready', game.powerReady && !aiming);
    b.classList.toggle('aiming', aiming);
    if (aiming) this.el.hint.textContent = `${this.touch ? 'Tap' : 'Click'} where the ${spec.name.toLowerCase()} should fall${spec.radius ? '' : '. Drag to turn it'}.`;
    const key = this.touch || !game.powerReady ? '' : ' (F)';
    const label = aiming ? 'Cancel' : charge >= 1 && usedIn === game.round ? 'Ready next Siege' : charge >= 1 ? spec.name + key : `${spec.name} ${Math.floor(charge * 100)}%`;
    if (this.el.powerLabel.textContent !== label) this.el.powerLabel.textContent = label;
  }

  // Each boss's name, how much of it is left, and what it is up to. Several at
  // once stand side by side, with shorter notes.
  updateBoss(game) {
    const list = game.phase === PHASE.ARM || game.phase === PHASE.SIEGE ? game.bosses : [];
    const box = this.el.boss;
    box.classList.toggle('hidden', !list.length);
    document.body.classList.toggle('boss-up', !!list.length);
    if (!list.length) return;
    while (box.children.length < list.length) box.append(box.firstElementChild.cloneNode(true));
    while (box.children.length > list.length) box.lastElementChild.remove();
    const several = list.length > 1;
    box.classList.toggle('several', several);
    list.forEach((s, i) => {
      const { spec, state, kind, stunned, ramming } = s.boss;
      const open = game.phase === PHASE.SIEGE && !game.warning && weakSpots(s).some((w) => w.open);
      const placed = kind === 'castle' || kind === 'ironclad'; // a weak place, not a moment
      let note = placed && open ? spec.short : spec.weak;
      if (stunned) note = 'Stunned!';
      else if (open && !placed) note = several ? 'Hit it now!' : spec.short;
      else if (state === 'aim' || ramming) note = several ? 'Taking aim!' : 'It is about to strike!';
      else if (several) note = placed && open ? `Hit the ${kind === 'castle' ? 'tower' : 'turrets'}` : '\u00a0';
      const el = box.children[i];
      const put = (sel, text) => {
        const t = el.querySelector(sel);
        if (t.textContent !== text) t.textContent = text;
      };
      put('.boss-name', several ? spec.name.replace(/^The /, '') : spec.name);
      put('.boss-hits', `${s.maxHits - s.hits} / ${s.maxHits}`);
      put('.boss-note', note);
      el.querySelector('.boss-fill').style.width = `${(100 * (s.maxHits - s.hits)) / s.maxHits}%`;
      el.classList.toggle('weak', stunned || (open && !placed));
      el.classList.toggle('danger', !(open && !placed) && (state === 'aim' || !!ramming));
    });
  }

  // End-of-stage card. `opts`: { title, sub, primary: [label, fn], secondary?: [label, fn], other?: [label, fn], record? }
  // When `record` is set the run is over and its score goes on the high-score table.
  phaseTip(phase, game) {
    if (phase === PHASE.SIEGE) this.tip(game.era.id === 'missile' ? 'missile' : 'siege');
    else if (phase === PHASE.MEND) this.tip(tipSeen('mend') ? 'walled' : 'mend');
    else if (phase === PHASE.ARM || phase === PHASE.MUSTER) this.tip(phase);
  }

  // In The Last Keep `opts.run` is the run so far, and `opts.scores`, once it
  // is over, { list, rank } of the best runs.
  // `opts.art`: backdrop key; `opts.crest`: 'victory' or 'fallen' for a crest
  // over the title; `opts.unlock`: stage number whose weapon to show.
  showOver(game, opts) {
    this.hideTip(true);
    setBackdrop(this.el.over, opts.art || null);
    const crest = $('over-crest');
    crest.classList.toggle('hidden', !opts.crest);
    if (opts.crest) crest.src = artUrl(`crest-${opts.crest}.webp`);
    const unlock = $('over-unlock');
    unlock.classList.toggle('hidden', !opts.unlock);
    if (opts.unlock) unlock.src = artUrl(`weapon/${opts.unlock}.webp`);
    let list = loadHighScores();
    let rank = -1;
    if (opts.record) {
      const entry = { score: game.score, result: opts.record, era: game.era.numeral, date: new Date().toISOString().slice(0, 10) };
      ({ list, rank } = saveHighScore(entry));
    }
    $('over-title').textContent = opts.title;
    $('over-sub').innerHTML = opts.sub;
    $('over-score').textContent = fmt(game.score);
    const { run } = opts;
    $('over-stats').textContent = run
      ? `${chapterName(opts.reached)} · Ships sunk ${run.sunk} · Bosses sunk ${run.bosses} · Rounds ${run.rounds} · ${Math.max(1, Math.round(run.secs / 60))} min`
      : `Stage ${game.stage} · Ships sunk ${game.sunk} · Sappers stopped ${game.sappersKilled} · Rounds ${game.round}`;
    $('over-scores-box').classList.toggle('hidden', !opts.record && !opts.scores);
    $('over-scores-title').textContent = run ? 'Best runs' : 'High scores';
    if (opts.scores) ({ list, rank } = opts.scores);
    this.renderScores($('over-scores'), list, rank);
    this.el.over.classList.remove('hidden');
    const primary = $('restart-btn');
    const secondary = $('over-secondary');
    const other = $('over-other');
    primary.textContent = opts.primary[0];
    secondary.classList.toggle('hidden', !opts.secondary);
    if (opts.secondary) secondary.textContent = opts.secondary[0];
    other.classList.toggle('hidden', !opts.other);
    if (opts.other) other.textContent = opts.other[0];
    primary.parentElement.classList.toggle('three', !!opts.other);
    const done = (fn) => () => {
      primary.onclick = null;
      secondary.onclick = null;
      other.onclick = null;
      this.el.over.classList.add('hidden');
      fn();
    };
    primary.onclick = done(opts.primary[1]);
    secondary.onclick = opts.secondary ? done(opts.secondary[1]) : null;
    other.onclick = opts.other ? done(opts.other[1]) : null;
  }

  renderScores(el, list, highlight) {
    el.innerHTML = '';
    if (!list.length) {
      el.innerHTML = '<li class="muted">No scores yet</li>';
      return;
    }
    list.forEach((s, i) => {
      const li = document.createElement('li');
      if (i === highlight) li.className = 'mine';
      let how = s.result === 'won' ? 'held' : 'fell';
      if (s.chapter) how = `reached ${chapterName(s.chapter)}`;
      else if (s.era) how = s.result === 'won' ? 'campaign won' : `fell in Era ${s.era}`;
      li.textContent = `${fmt(s.score)} · ${how} · ${s.date}`;
      el.appendChild(li);
    });
  }
}

function drawPiece(canvas, cells) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (!cells.length) return;
  const bw = Math.max(...cells.map((c) => c[0])) + 1;
  const bh = Math.max(...cells.map((c) => c[1])) + 1;
  const size = Math.floor(Math.min(W / 3.2, W / (bw + 0.5), H / (bh + 0.5)));
  const ox = (W - bw * size) / 2;
  const oy = (H - bh * size) / 2;
  const gap = Math.max(1, size * 0.08);
  const edge = Math.max(2, size * 0.16);
  for (const [x, y] of cells) {
    const px = ox + x * size + gap / 2;
    const py = oy + y * size + gap / 2;
    const s = size - gap;
    // A dressed stone block: light face, darker lower lip, faint top highlight.
    ctx.fillStyle = '#c9c0ae';
    ctx.fillRect(px, py, s, s);
    ctx.fillStyle = '#8d8574';
    ctx.fillRect(px, py + s - edge, s, edge);
    ctx.fillStyle = 'rgba(255, 250, 235, 0.45)';
    ctx.fillRect(px, py, s, Math.max(1, edge * 0.45));
  }
}
