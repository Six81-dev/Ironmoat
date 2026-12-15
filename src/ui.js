import { PHASE } from './game.js';

const PHASE_INFO = {
  [PHASE.MUSTER]: { name: 'Muster', hint: 'Click a keep to make it your home keep. A starter wall will be raised around it.' },
  [PHASE.ARM]: { name: 'Arm', hint: 'Click inside your claimed (blue) land to place catapults. Enter to finish early.' },
  [PHASE.SIEGE]: { name: 'Siege', hint: 'Aim and click to fire. Each click fires the next loaded catapult. Lead moving ships.' },
  [PHASE.MEND]: { name: 'Mend', hint: 'Lay stone to close breaches and enclose more keeps. R or right-click rotates, click or Space drops.' },
  [PHASE.OVER]: { name: 'Stage over', hint: '' },
};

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

const fmt = (n) => Math.round(n).toLocaleString('en-US');
const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.el = {
      hud: $('hud'),
      phase: $('phase-name'),
      hint: $('phase-hint'),
      timer: $('timer-fill'),
      timerText: $('timer-text'),
      score: $('stat-score'),
      sunk: $('stat-sunk'),
      wave: $('stat-wave'),
      keeps: $('stat-keeps'),
      extra: $('stat-extra'),
      pieces: $('pieces'),
      cur: $('piece-current'),
      next: $('piece-next'),
      banner: $('banner'),
      bannerTitle: $('banner-title'),
      bannerSub: $('banner-sub'),
      toasts: $('toasts'),
      title: $('title-screen'),
      over: $('over-screen'),
      pause: $('pause-screen'),
    };
    this.bannerTimer = 0;
    this.lastPieceKey = '';
  }

  showTitle(onStart) {
    this.renderScores($('title-scores'), loadHighScores(), -1);
    this.el.title.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    const btn = $('start-btn');
    const go = () => {
      btn.removeEventListener('click', go);
      this.el.title.classList.add('hidden');
      this.el.hud.classList.remove('hidden');
      onStart();
    };
    btn.addEventListener('click', go);
  }

  setPaused(p) {
    this.el.pause.classList.toggle('hidden', !p);
  }

  banner(title, sub = '', secs = 2) {
    this.el.bannerTitle.textContent = title;
    this.el.bannerSub.textContent = sub;
    this.el.banner.classList.remove('hidden');
    this.el.banner.classList.remove('fade');
    void this.el.banner.offsetWidth;
    this.el.banner.classList.add('show');
    this.bannerTimer = secs;
  }

  toast(text, kind = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + kind;
    d.textContent = text;
    this.el.toasts.appendChild(d);
    setTimeout(() => d.remove(), 2600);
  }

  handleEvents(events, game) {
    for (const e of events) {
      switch (e.type) {
        case 'phase':
          if (e.phase === PHASE.ARM) {
            this.banner('Arm', `${game.armLeft} catapult${game.armLeft === 1 ? '' : 's'} to place`, 1.6);
          } else if (e.phase === PHASE.SIEGE) this.banner('Siege!', 'Fire on the fleet', 1.6);
          else if (e.phase === PHASE.MEND) this.banner('Mend', 'Close the breaches', 1.6);
          break;
        case 'homeChosen':
          this.toast('Home keep chosen. Walls raised.');
          break;
        case 'sink':
          this.toast(`Ship sunk  +${fmt(e.points)}`, 'good');
          break;
        case 'quota':
          this.banner('Fleet broken!', 'Make your last repairs', 2.2);
          break;
        case 'sapperKilled':
          this.toast(e.how === 'walled' ? `Sapper walled in  +${e.points}` : `Sapper down  +${e.points}`, 'good');
          break;
        case 'landing':
          this.toast(`Sappers landed! (${e.count})`, 'bad');
          break;
        case 'keepWrecked':
          this.toast('A keep was wrecked by sappers!', 'bad');
          break;
        case 'emplLost':
          this.toast(e.why === 'unclaimed' ? 'Catapult lost: outside your walls' : 'Catapult destroyed', 'bad');
          break;
        case 'wave':
          if (e.n > 1) this.toast(`Wave ${e.n}: ${e.count} more ships sighted`, 'bad');
          break;
        case 'noShot':
          this.toast(e.reason === 'range' ? 'Out of range' : 'Reloading…', 'muted');
          break;
        case 'mendResult': {
          const parts = [`${e.held} keep${e.held === 1 ? '' : 's'} held +${fmt(e.keepPts)}`, `${e.tiles} tiles +${fmt(e.tilePts)}`];
          if (e.bonus) parts.push(`bonus plots +${fmt(e.bonus)}`);
          this.toast(parts.join(' · '), e.held ? 'good' : 'bad');
          break;
        }
        default:
          break;
      }
    }
  }

  update(game, dt) {
    const info = PHASE_INFO[game.phase];
    this.el.phase.textContent = info.name;
    this.el.hint.textContent = info.hint;
    const len = game.phaseLength || 1;
    const frac = game.phase === PHASE.MUSTER || game.phase === PHASE.OVER ? 0 : Math.max(0, game.phaseTime / len);
    this.el.timer.style.width = (frac * 100).toFixed(1) + '%';
    this.el.timer.classList.toggle('urgent', frac > 0 && game.phaseTime < 5);
    this.el.timerText.textContent = frac > 0 ? Math.ceil(game.phaseTime) + 's' : '';
    this.el.score.textContent = fmt(game.score);
    this.el.sunk.textContent = `${game.sunk} / ${game.cfg.fleet.quota}`;
    this.el.wave.textContent = `${game.wavesSpawned} / ${game.cfg.fleet.waves}`;
    this.el.keeps.textContent = `${game.heldKeeps().length} / ${game.keeps.length}`;
    let extra = '';
    if (game.phase === PHASE.ARM) extra = `Catapults to place: ${game.armLeft}`;
    else if (game.phase === PHASE.SIEGE) extra = `Loaded: ${game.readyCount()} / ${game.emplacements.length} · Ships afloat: ${game.shipsAfloat()}`;
    else if (game.phase === PHASE.MEND && game.sappers.length) extra = `Sappers ashore: ${game.sappers.length}`;
    this.el.extra.textContent = extra;

    const mend = game.phase === PHASE.MEND && game.piece;
    this.el.pieces.classList.toggle('hidden', !mend);
    if (mend) {
      const key = JSON.stringify([game.piece.cells, game.nextPiece && game.nextPiece.cells]);
      if (key !== this.lastPieceKey) {
        this.lastPieceKey = key;
        drawPiece(this.el.cur, game.piece.cells);
        drawPiece(this.el.next, game.nextPiece ? game.nextPiece.cells : []);
      }
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.el.banner.classList.add('fade');
    }
  }

  showGameOver(game, onRestart) {
    const entry = { score: game.score, result: game.result, date: new Date().toISOString().slice(0, 10) };
    const { list, rank } = saveHighScore(entry);
    $('over-title').textContent = game.result === 'won' ? 'The coast holds!' : 'The keeps have fallen';
    $('over-sub').textContent =
      game.result === 'won'
        ? 'The catapult era is yours. Later eras will bring heavier guns and stronger fleets.'
        : 'No keep was enclosed at the end of Mend.';
    $('over-score').textContent = fmt(game.score);
    $('over-stats').textContent = `Ships sunk ${game.sunk} · Sappers stopped ${game.sappersKilled} · Rounds ${game.round}`;
    this.renderScores($('over-scores'), list, rank);
    this.el.over.classList.remove('hidden');
    const btn = $('restart-btn');
    const go = () => {
      btn.removeEventListener('click', go);
      this.el.over.classList.add('hidden');
      onRestart();
    };
    btn.addEventListener('click', go);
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
      li.textContent = `${fmt(s.score)} · ${s.result === 'won' ? 'held' : 'fell'} · ${s.date}`;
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
  const size = Math.min(16, Math.floor(Math.min(W / (bw + 1), H / (bh + 1))));
  const ox = (W - bw * size) / 2;
  const oy = (H - bh * size) / 2;
  for (const [x, y] of cells) {
    ctx.fillStyle = '#b9b1a3';
    ctx.fillRect(ox + x * size, oy + y * size, size - 1, size - 1);
    ctx.fillStyle = '#8a8377';
    ctx.fillRect(ox + x * size, oy + y * size + size - 4, size - 1, 3);
  }
}
