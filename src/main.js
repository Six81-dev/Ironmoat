import '@fontsource/cinzel/latin-600.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import { Game, PHASE } from './game.js';
import { WorldView } from './render/world.js';
import { UI, eraTitle } from './ui.js';
import { setBackdrop } from './art.js';
import { Input } from './input.js';
import { CONFIG } from './config.js';
import { STAGE_COUNT, eraFor, loadUnlocked, unlockStage } from './eras.js';
import { newRun, runAt, chapterGame, endChapter, rebuildKeep, keepsLeft, chapterName, coastsOf, coastOf, saveRun, clearRun, loadRun, saveRunScore, loadRunScores } from './lastkeep.js';
import { coastFor, coastOffers } from './coasts.js';
import { pickCoast } from './coastpick.js';
import { pickFamily } from './familypick.js';
import { isFamily, loadFamily, saveFamily } from './families.js';
import { EdgeArrows } from './edgearrows.js';
import { TIERS, quality, qualityId, setQuality } from './render/quality.js';
import { isTouchDevice } from './touch.js';
import { Vector3 } from 'three';
import { AudioEngine } from './audio/engine.js';
import { SoundDirector } from './audio/director.js';
import { Cinema } from './cinema/cinema.js';
import { Opening } from './opening/opening.js';
import { StudioIntro } from './intro/intro.js';
import { CINE_MODES, loadCineMode, openingSkipped, saveCineMode, skipOpeningOnce } from './cinema/settings.js';
import { loadFlashes, saveFlashes } from './flashes.js';
import { showUpgrades, hideUpgrades } from './upgradepick.js';
import { mountSoundControls } from './audio/controls.js';

const params = new URLSearchParams(location.search);
const seedParam = params.get('seed');
// ?era=N (or #eraN, where query strings can't be used) opens eras up to N on
// the title screen, for trying later weapons.
const hashEra = /^#era(\d)$/.exec(location.hash);
const eraParam = Number(params.get('era') || (hashEra && hashEra[1]));
if (eraParam >= 1) unlockStage(Math.min(STAGE_COUNT, Math.floor(eraParam)));

const view = new WorldView(document.getElementById('app'));

// Graphics quality picker on the title screen. Textures and render targets are
// built once, so a change reloads the page.
const qualityBox = document.getElementById('quality-select');
for (const [id, tier] of Object.entries(TIERS)) {
  const b = document.createElement('button');
  b.textContent = tier.name;
  b.classList.toggle('sel', id === qualityId());
  b.addEventListener('click', () => {
    if (id === qualityId()) return;
    setQuality(id);
    skipOpeningOnce();
    location.reload();
  });
  qualityBox.appendChild(b);
}
const ui = new UI();
ui.screenWay = (dx, dy) => view.screenWay(dx, dy);
ui.screenAngle = (dx, dy) => view.screenAngle(dx, dy);
const edgeArrows = new EdgeArrows(document.getElementById('edge-arrows'));
const toScreen = (x, y) => view.toScreen(x, y);

// Sound: recorded effects and music (src/audio). The context starts on the
// first tap or key press, as mobile browsers require.
const audio = new AudioEngine({ touch: isTouchDevice() });
audio.attach();
const panPoint = new Vector3();
const sound = new SoundDirector(audio, (x, y) => {
  // Stereo position from where the spot sits on screen; quieter off screen.
  panPoint.set(x, 0, y).project(view.camera);
  const off = Math.max(0, Math.abs(panPoint.x) - 1, Math.abs(panPoint.y) - 1);
  return { pan: Math.max(-1, Math.min(1, panPoint.x * 0.8)), vol: Math.max(0.35, 1 - off * 0.6) };
});
mountSoundControls(audio, {
  button: document.getElementById('sound-btn'),
  panels: [document.getElementById('sound-title'), document.getElementById('sound-pause')],
});
// Menu and card buttons click.
document.addEventListener('click', (e) => {
  if (e.target instanceof Element && e.target.closest('button')) sound.sfx.uiClick();
});
window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'm' && !e.repeat) audio.toggleMute();
});
let paused = false;
const togglePause = () => {
  if (game.phase === PHASE.OVER) return;
  paused = !paused;
  ui.setPaused(paused);
};

// Phones and tablets: finger hints and on-screen buttons, and a longer Mend
// (CONFIG.touch.mendBonus). ?touch forces this on a desktop for testing.
const touch = isTouchDevice() || params.has('touch');
document.body.classList.toggle('touch', touch);
const input = new Input(view, { onPause: togglePause, touch, padRect: () => document.getElementById('dpad').getBoundingClientRect() });
view.touchTopDown = touch; // touch Mend: straight top-down view
// Keep the browser's own pinch-zoom and Safari's gesture zoom out of play, so
// two fingers always reach the map. One-finger scrolling (the title card on a
// short screen) still works.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false },
);
ui.touch = touch;
const tapButton = (id, fn) => {
  const el = document.getElementById(id);
  // pointerdown fires sooner than click on phones; stop it reaching the map.
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    fn();
  });
};
tapButton('touch-mend', () => input.rotate());
tapButton('touch-place', () => input.placePad());
// D-pad: a press moves the stone a tile; held, it repeats (Input.tick).
for (const [id, dx, dy] of [['pad-up', 0, -1], ['pad-down', 0, 1], ['pad-left', -1, 0], ['pad-right', 1, 0]]) {
  const el = document.getElementById(id);
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    input.padPress(dx, dy);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => input.padRelease());
}
tapButton('piece-current', () => input.rotate());
tapButton('touch-arm', () => {
  if (input.enabled && game.phase === PHASE.ARM && !game.warning) game.endArm();
});
tapButton('power-btn', () => {
  if (!cinema.playing && !paused) input.togglePower();
});
// The upgrade cards. They come up by themselves once a stage, and the button
// brings them back.
let upgradesShown = null; // the game they last came up for
function openUpgrades() {
  if (cinema.playing || paused || !game.chooseUpgrade(true)) return;
  upgradesShown = game;
  showUpgrades(game, { onPick: closeUpgrades, onSkip: () => closeUpgrades() });
}
function closeUpgrades(id = null) {
  hideUpgrades();
  if (id) game.takeUpgrade(id);
  game.chooseUpgrade(false);
}
tapButton('upgrade-btn', openUpgrades);
window.addEventListener(
  'keydown',
  (e) => {
    const k = e.key.toLowerCase();
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !input.enabled) return;
    if (!game.choosing) {
      if (k === 'u') openUpgrades();
      return;
    }
    // Only the cards listen while they are up. Tab, Enter and Space still work them.
    if (k === 'm' || k === 'tab' || k === ' ' || k === 'enter') {
      if (k !== 'm') e.stopImmediatePropagation();
      return;
    }
    e.stopImmediatePropagation();
    if (k === 'u' || k === 'escape') closeUpgrades();
    else if (game.upgrade.cards[Number(k) - 1]) closeUpgrades(game.upgrade.cards[Number(k) - 1]);
  },
  true,
);
tapButton('touch-pause', () => {
  if (input.enabled) togglePause();
});
document.getElementById('pause-screen').addEventListener('click', () => {
  if (paused) togglePause();
});

// Films in the gaps between phases, with their setting on the title and pause
// cards.
const cinema = new Cinema({ view, ui, sound, mode: loadCineMode() });
ui.onTally = (i) => audio.running && sound.sfx.tally(i);
// A setting shown on both cards as a row of buttons. `options` is
// { id: name }; `get` and `set` read and change it.
function mountChoice(selector, options, get, set) {
  const buttons = [];
  const show = () => {
    for (const b of buttons) {
      b.classList.toggle('sel', b.dataset.mode === get());
      b.setAttribute('aria-pressed', String(b.dataset.mode === get()));
    }
  };
  for (const box of document.querySelectorAll(selector)) {
    // The pause card resumes on a click; its buttons must not.
    box.parentElement.addEventListener('click', (e) => e.stopPropagation());
    for (const [id, name] of Object.entries(options)) {
      const b = document.createElement('button');
      b.textContent = name;
      b.dataset.mode = id;
      b.addEventListener('click', () => {
        set(id);
        sound.sfx.uiClick();
        show();
      });
      box.appendChild(b);
      buttons.push(b);
    }
  }
  show();
}
mountChoice('.cine-select', CINE_MODES, () => cinema.mode, (id) => {
  cinema.mode = id;
  saveCineMode(id);
});
view.weather.flashes = loadFlashes();
mountChoice('.flash-select', { on: 'On', off: 'Off' }, () => (view.weather.flashes ? 'on' : 'off'), (id) => {
  view.weather.flashes = id === 'on';
  saveFlashes(view.weather.flashes);
});
// Any tap or key skips a film. Presses in its first moments are left over
// from play (firing, the last weapon placed), so they don't count.
const SKIP_AFTER = 0.6;
const skipFilm = () => {
  if (opening.playing) opening.skip();
  if (cinema.time >= SKIP_AFTER) cinema.skip();
};
document.getElementById('cine').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  skipFilm();
});
window.addEventListener(
  'keydown',
  (e) => {
    if (!(cinema.playing || opening.playing) || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() === 'm') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) skipFilm();
  },
  true,
);

// The opening film: once each time the game is opened, and again from the menu.
const opening = new Opening({
  view,
  ui,
  sound,
  onMenu: () => showMenu(true),
  onEnd: () => (last = performance.now()),
});
document.getElementById('opening-btn').addEventListener('click', () => {
  if (opening.playing || document.getElementById('opening-cover').classList.contains('on')) return;
  // The menu goes dark first, since building the ages takes a moment.
  const cover = document.getElementById('opening-cover');
  cover.classList.add('on');
  sound.awaitOpening();
  setTimeout(() => {
    opening.start();
    document.getElementById('title-screen').classList.add('hidden');
    cover.classList.remove('on');
  }, 350);
});

let game;
let overShown = false;
// The run in progress: which stage, the score it began with, and retries left.
const campaign = { stage: 1, startScore: 0, retries: CONFIG.campaign.retries, seed: 0, coast: 'shore' };

// The painted loading screen in index.html: fade it once the title is up.
function hideLoading() {
  const el = document.getElementById('loading');
  if (!el || el.classList.contains('done')) return;
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('done')));
  setTimeout(() => el.remove(), 900);
}

// The Last Keep run in progress (see lastkeep.js), or null in the campaign.
let run = null;

const randomSeed = () => (Math.random() * 2 ** 32) >>> 0;

// Puts a new game on the screen and in the player's hands. `before` is the map
// the sea is about to change, if a film is to show it.
function enter(next, before = null) {
  game = next;
  overShown = false;
  paused = false;
  hideUpgrades();
  cinema.setGame(game);
  view.setGame(game, { before });
  input.setGame(game);
  ui.setStage(game);
  sound.setGame(game);
  if (params.has('debug')) window.ironmoat = { game, view, campaign, run, input, audio, sound, cinema, opening };
  input.enabled = true;
}

function startStage({ stage, score, retry = false, seed, coast }) {
  campaign.stage = stage;
  campaign.startScore = score;
  campaign.seed = seed;
  campaign.coast = coast;
  run = null;
  enter(new Game({ seed, stage, score, retry, touch, coast }));
  const sub = retry ? `Retry · ${campaign.retries} left after this` : `Stage ${stage} of ${STAGE_COUNT} · ${coastFor(coast).name} · choose your home keep`;
  // The painting gives way to the coast itself, seen from the sea. A retry
  // goes straight back to work.
  if (!retry) cinema.arrive();
  ui.eraIntro(stage, cinema.playing ? 2.6 : 3.2);
  ui.banner(eraTitle(game.era), sub, 3);
  ui.tip('muster');
}

// Whose arms fly on the keeps. Asked at the start of every campaign and run.
function setFamily(id) {
  view.family = id;
  saveFamily(id);
}

function chooseFamily(then) {
  if (opening.playing) opening.finish(); // begun while the film was still fading out
  const pick = (id) => {
    setFamily(id);
    then(id);
  };
  pickFamily({ last: loadFamily(), onPick: pick, onBack: toTitle });
}

function newCampaign(stage) {
  campaign.retries = CONFIG.campaign.retries;
  const first = seedParam !== null && stage === 1 ? Number(seedParam) : null;
  chooseFamily(() => chooseCoast({ stage, score: 0, seed: first, onBack: () => newCampaign(stage) }));
}

// Lets the player pick the stage's coast, each on a map of its own. Where
// only one is on offer the stage starts straight away.
function chooseCoast({ stage, score, seed = null, onBack = null }) {
  const options = coastOffers(stage).map((coast) => ({ coast, seed: seed ?? randomSeed() }));
  const start = (o) => startStage({ stage, score, ...o });
  if (options.length === 1) {
    start(options[0]);
    return;
  }
  const era = eraFor(stage);
  document.getElementById('coast-sub').textContent = `${eraTitle(era)} · Stage ${stage} of ${STAGE_COUNT}`;
  setBackdrop(document.getElementById('coast-screen'), `era${stage}`);
  pickCoast({ stage, options, onPick: start, onBack });
}

// ---- The Last Keep ---------------------------------------------------------

// #keepN, like #eraN, tries out a later chapter.
const hashKeep = Number(/^#keep(\d+)$/.exec(location.hash)?.[1]);

function startRun(r) {
  if (opening.playing) opening.finish(); // begun while the film was still fading out
  run = r;
  setFamily(run.family);
  // Left with a fallen keep still to rebuild or not: ask again.
  if (run.offer) heldCard(chapterGame(run, { touch }), run.chapter - 1);
  else startChapter();
}

function startChapter() {
  const flood = run.opening === 'flood' && cinema.mode !== 'off';
  const next = chapterGame(run, { touch });
  enter(next, flood ? coastsOf(run.seed)[coastOf(run.chapter - 1)] : null);
  if (run.home === null) {
    cinema.arrive();
    ui.eraIntro(game.stage, cinema.playing ? 2.6 : 3.2);
    ui.banner('The Last Keep', 'Hold through the ages · choose your home keep', 3);
    ui.tip('muster');
    return;
  }
  view.focusHome(game.keeps.find((k) => k.home));
  if (run.opening !== 'crown') ui.eraIntro(game.run.fleets?.[0] ?? game.stage, 1.8);
  game.takeUp();
  if (run.owed) ui.toast(`${run.owed} drowned ${run.owed === 1 ? 'weapon' : 'weapons'} to place again`, 'good');
}

function chapterOver() {
  input.enabled = false;
  const reached = run.chapter;
  const next = endChapter(run, game);
  const left = keepsLeft(run);
  if (next === 'over') {
    clearRun();
    endRun(reached);
    return;
  }
  saveRun(run);
  if (next === 'next') {
    heldCard(game, reached);
    return;
  }
  ui.showOver(game, {
    title: 'Your home keep has fallen',
    sub: `It is lost for good. The crown passes to another keep, with fresh walls and ${game.cfg.lastKeep.crownArm} ${game.era.plural.toLowerCase()}, and ${chapterName(reached)} begins again. ${left === 1 ? 'This is your last keep.' : `You have ${left} keeps left.`} Sink ${game.bossEras.length > 1 ? 'every boss' : 'the boss'} and you can rebuild one.`,
    art: 'fallen',
    crest: 'fallen',
    run,
    reached,
    primary: ['Pass the crown', startChapter],
    secondary: ['Save and leave', toTitle],
  });
}

// Between chapters: what comes next, and the choice to rebuild a fallen keep
// if sinking the boss has earned it.
function heldCard(g, reached) {
  const left = keepsLeft(run);
  const next = chapterName(run.chapter);
  let coming = 'There is no new age to come, only stronger fleets.';
  if (reached < STAGE_COUNT) coming = `Your weapons will be rebuilt as ${eraFor(run.chapter).plural.toLowerCase()}.`;
  else if (reached === STAGE_COUNT) coming = 'Time itself is breaking. Fleets from two ages will sail together, each with its boss.';
  const lines = [coming];
  if (run.opening === 'flood') lines.push('The sea is coming for the marked ground.');
  if (run.offer) lines.push(`<b>You sank ${reached > STAGE_COUNT ? 'every boss' : 'the boss'}, so you may rebuild a fallen keep.</b> It stands bare until you wall it in, and ${next} will offer no upgrade.`);
  lines.push(`You have ${left === 1 ? 'one keep' : `${left} keeps`} left. The run is saved.`);
  const onward = [`On to ${next}`, startChapter];
  const rebuild = () => {
    rebuildKeep(run);
    saveRun(run);
    startChapter();
    ui.toast('A fallen keep stands again. Wall it in', 'good');
  };
  const turnDown = () => {
    run.offer = false;
    saveRun(run);
    startChapter();
  };
  ui.showOver(g, {
    title: `${chapterName(reached)} held!`,
    sub: lines.join(' '),
    art: 'held',
    crest: 'victory',
    unlock: reached < STAGE_COUNT && !run.offer ? run.chapter : null, // the choice needs the room
    run,
    reached,
    primary: run.offer ? ['Rebuild a keep', rebuild] : onward,
    other: run.offer ? ['Keep the upgrade', turnDown] : null,
    secondary: ['Save and leave', toTitle],
  });
}

function endRun(reached) {
  ui.showOver(game, {
    title: 'The last keep has fallen',
    sub: reached > STAGE_COUNT ? `Your castle outlived every era and stood until chapter ${reached}.` : `Your castle stood until ${chapterName(reached)}, the ${eraFor(reached).age} age.`,
    art: 'ended',
    crest: 'fallen',
    run,
    reached,
    scores: saveRunScore(run),
    primary: ['Start a new run', () => startRun({ ...newRun(randomSeed()), family: run.family })],
    secondary: ['Main menu', toTitle],
  });
}

function toTitle() {
  run = null;
  input.enabled = false;
  hideLoading();
  showMenu();
}

// `fade`: it comes up over the end of the opening film.
function showMenu(fade = false) {
  document.getElementById('title-screen').classList.toggle('rising', fade);
  const saved = loadRun();
  ui.showTitle(loadUnlocked(), newCampaign, {
    saved,
    scores: loadRunScores(),
    // Runs saved before there were families are asked for theirs.
    onResume: () => (isFamily(saved.family) ? startRun(saved) : chooseFamily((family) => startRun({ ...saved, family }))),
    onStart: () => {
      const seed = seedParam !== null ? Number(seedParam) : randomSeed();
      const fresh = hashKeep > 1 ? runAt(Math.min(hashKeep, 30), seed) : newRun(seed);
      chooseFamily((family) => startRun({ ...fresh, family }));
    },
  });
  sound.title(eraFor(loadUnlocked()).id);
}

function stageOver() {
  if (run) {
    chapterOver();
    return;
  }
  input.enabled = false;
  const g = game;
  if (g.result === 'won') {
    if (g.stage < STAGE_COUNT) {
      const next = eraFor(g.stage + 1);
      const fresh = unlockStage(g.stage + 1);
      ui.showOver(g, {
        title: `Era ${g.era.numeral} held!`,
        sub: `${fresh ? '<span class="unlock">Unlocked:</span> ' : 'Next: '}Era ${next.numeral}, ${next.age}. Your arsenal becomes ${next.plural.toLowerCase()}, and the fleet modernizes with you.`,
        art: 'held',
        crest: 'victory',
        unlock: g.stage + 1,
        primary: [`On to Era ${next.numeral}`, () => chooseCoast({ stage: g.stage + 1, score: g.score })],
      });
    } else {
      ui.showOver(g, {
        title: 'The coast holds through every era!',
        sub: 'From catapults to guided missiles, the keeps never fell. Campaign won.',
        art: 'won',
        crest: 'victory',
        primary: ['Play again', toTitle],
        record: 'won',
      });
    }
  } else if (campaign.retries > 0) {
    ui.showOver(g, {
      title: 'The keeps have fallen',
      art: 'fallen',
      crest: 'fallen',
      sub: `No keep was enclosed at the end of Mend. Retry this stage with 4 ${g.era.plural.toLowerCase()} on the first Arm and faster-fading scorch (${campaign.retries} ${campaign.retries === 1 ? 'retry' : 'retries'} left).`,
      primary: ['Retry stage', () => {
        campaign.retries--;
        startStage({ stage: g.stage, score: campaign.startScore, retry: true, seed: campaign.seed, coast: campaign.coast });
      }],
      secondary: ['End campaign', () => {
        ui.showOver(g, { title: 'Campaign ended', sub: `You reached Era ${g.era.numeral}.`, art: 'ended', crest: 'fallen', primary: ['Play again', toTitle], record: 'lost' });
      }],
    });
  } else {
    ui.showOver(g, {
      title: 'The keeps have fallen',
      art: 'ended',
      crest: 'fallen',
      sub: `No retries left. You reached Era ${g.era.numeral}, ${g.era.age}.`,
      primary: ['Play again', toTitle],
      record: 'lost',
    });
  }
}

// A quiet map behind the title screen.
view.family = loadFamily();
game = new Game({ seed: seedParam !== null ? Number(seedParam) : randomSeed() });
view.setGame(game);
input.setGame(game);

let last = performance.now();

// The studio's logo asks for a tap, which is also what lets the browser make a
// sound, and the ages of the film are built behind it. The tap plays the
// studio intro, and the film follows.
let intro = null;
function awaitOpening() {
  const el = document.getElementById('loading');
  sound.awaitOpening();
  const film = () => {
    opening.start({ short: cinema.mode === 'short' });
    last = performance.now();
  };
  intro = new StudioIntro({
    renderer: view.renderer,
    paths: [...document.querySelectorAll('#studio-letters path')].map((p) => p.getAttribute('d')),
    q: quality(),
    sound: sound.intro,
    flashes: view.weather.flashes,
    onEnd: () => {
      intro = null;
      window.removeEventListener('keydown', begin, true);
      el.removeEventListener('click', begin);
      if (built) {
        film();
        el.remove();
        return;
      }
      // Tapped before the ages were built: the painting stands in for the rest.
      el.classList.remove('intro', 'ready');
      el.classList.add('painted');
      setTimeout(() => {
        film();
        hideLoading();
      }, 60);
    },
  });
  intro.warm();
  el.classList.add('ready');
  let built = false;
  let timer = 0;
  const build = () => {
    if (opening.prepare()) timer = setTimeout(build, 30);
    else built = true;
  };
  timer = setTimeout(build, 60);
  const begin = (e) => {
    if (e.type === 'keydown' && (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key === 'Shift')) return;
    if (intro.playing && e.key?.toLowerCase() === 'm') return; // mutes
    if (e.type === 'keydown') e.stopImmediatePropagation();
    if (intro.playing) {
      intro.skip();
      return;
    }
    clearTimeout(timer); // building would hold up the picture
    el.classList.add('intro');
    intro.start();
    last = performance.now();
  };
  el.addEventListener('click', begin);
  window.addEventListener('keydown', begin, true);
}
// Links that open a set map or era, and test runs, go straight to the menu.
const direct = !params.has('opening') && (params.has('debug') || params.has('seed') || eraParam >= 1 || hashKeep >= 1);
if (params.has('debug')) window.ironmoat = { game, view, campaign, run, input, audio, sound, cinema, opening };
if (openingSkipped() || direct || cinema.mode === 'off') toTitle();
else awaitOpening();
if (params.has('debug')) window.ironmoat.intro = intro;

// The simulation steps at most STEP seconds at a time, and a slow frame runs
// several steps, so timers keep real time down to 1 / MAX_FRAME fps. Longer
// gaps (a background tab) are dropped rather than played out at once.
const STEP = 0.05;
const MAX_FRAME = 0.25;
const edgeArrowBox = document.getElementById('edge-arrows');
const bossBar = document.getElementById('boss-bar');
const hudBottom = () => Math.max(document.querySelector('.subbar').getBoundingClientRect().bottom, bossBar.getBoundingClientRect().bottom); // 0 while hidden
function frame(now) {
  view.adaptResolution((now - last) / 1000);
  const dt = Math.min(MAX_FRAME, Math.max(0, (now - last) / 1000));
  last = now;
  if (intro?.playing) {
    intro.frame(dt);
    requestAnimationFrame(frame);
    return;
  }
  if (opening.playing) {
    opening.frame(Math.min(dt, 0.1), input.state);
    requestAnimationFrame(frame);
    return;
  }
  // The game holds still while a film plays.
  if (input.enabled && !paused && !cinema.playing) {
    let left = dt;
    while (left > 1e-6 && game.phase !== PHASE.OVER) {
      const step = Math.min(STEP, left);
      game.update(step);
      cinema.recorder.step(game, step);
      left -= step;
    }
  }
  input.tick(dt);
  const events = [...cinema.update(Math.min(dt, 0.1)), ...cinema.intercept(game.drainEvents())];
  view.handleEvents(events);
  ui.handleEvents(events, game);
  sound.handleEvents(events, game);
  if (upgradesShown !== game && events.some((e) => e.type === 'phaseStart') && game.upgradeReady) openUpgrades();
  input.refresh();
  view.update(paused ? 0 : Math.min(dt, 0.1) * cinema.rate, input.state);
  ui.aiming = input.aiming;
  ui.update(game, dt);
  // Ships show from the start of Arm, so the arrows do too.
  const fighting = input.enabled && !cinema.playing && (game.phase === PHASE.ARM || game.phase === PHASE.SIEGE);
  edgeArrowBox.classList.toggle('hidden', !fighting);
  if (fighting) edgeArrows.update(game.ships.filter((s) => s.sinking === 0 && !s.leaving), toScreen, hudBottom());
  sound.update(game, { playing: input.enabled && !paused });
  if (game.phase === PHASE.OVER && !overShown && !cinema.playing) {
    overShown = true;
    setTimeout(stageOver, 1500);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
