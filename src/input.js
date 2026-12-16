import { PHASE } from './game.js';
import { pieceAnchor } from './pieces.js';

// Turns mouse and keyboard into game actions and keeps the cursor state the
// view needs for ghosts and the reticle.
export class Input {
  constructor(view, { onPause } = {}) {
    this.view = view;
    this.onPause = onPause;
    this.state = { hasCursor: false, fx: 0, fy: 0 };
    this.client = null;
    this.previewKey = '';
    this.enabled = false;

    const c = view.canvas;
    c.addEventListener('pointermove', (e) => {
      this.client = [e.clientX, e.clientY];
    });
    c.addEventListener('pointerleave', () => {
      this.client = null;
    });
    c.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  setGame(game) {
    this.game = game;
    this.previewKey = '';
  }

  refresh() {
    const g = this.game;
    const s = this.state;
    s.hasCursor = !!this.client && this.enabled;
    if (!s.hasCursor) return;
    const planeY = g.phase === PHASE.SIEGE ? -0.15 : 0;
    const p = this.view.groundPoint(this.client[0], this.client[1], planeY);
    if (!p) {
      s.hasCursor = false;
      return;
    }
    s.fx = p.x;
    s.fy = p.y;
    s.tx = Math.floor(p.x);
    s.ty = Math.floor(p.y);
    s.hoverKeep = null;
    s.pieceCells = null;
    s.emplAnchor = null;

    if (g.warning) {
      // Frozen heads-up before a phase: no reticle or ghost until play starts.
      this.view.canvas.style.cursor = 'default';
    } else if (g.phase === PHASE.MUSTER) {
      const k = g.keepAt(s.tx, s.ty);
      s.hoverKeep = k ? k.id : null;
      this.view.canvas.style.cursor = k ? 'pointer' : 'default';
    } else if (g.phase === PHASE.ARM) {
      s.emplAnchor = [Math.round(p.x - 1), Math.round(p.y - 1)];
      s.emplValid = g.canPlaceEmplacement(s.emplAnchor[0], s.emplAnchor[1]);
      this.view.canvas.style.cursor = 'default';
    } else if (g.phase === PHASE.SIEGE) {
      s.reticleOk = !!g.nextShooter(p.x, p.y);
      const lock = g.lockTarget(p.x, p.y);
      s.lockId = lock ? lock.id : null;
      this.view.canvas.style.cursor = 'none';
    } else if (g.phase === PHASE.MEND && g.piece) {
      s.pieceCells = g.piece.cells;
      s.pieceAnchor = pieceAnchor(g.piece.cells, p.x, p.y);
      s.pieceValid = g.canPlacePiece(s.pieceCells, s.pieceAnchor[0], s.pieceAnchor[1]);
      const key = `${s.pieceAnchor}|${JSON.stringify(s.pieceCells)}|${g.structVersion}|${g.claimVersion}`;
      if (key !== this.previewKey) {
        this.previewKey = key;
        s.preview = s.pieceValid ? g.previewClaim(s.pieceCells, s.pieceAnchor[0], s.pieceAnchor[1]) : [];
      }
      this.view.canvas.style.cursor = 'default';
    } else {
      this.view.canvas.style.cursor = 'default';
    }
  }

  onPointerDown(e) {
    if (!this.enabled) return;
    this.client = [e.clientX, e.clientY];
    this.refresh();
    const g = this.game;
    const s = this.state;
    if (!s.hasCursor) return;
    if (e.button === 2) {
      if (g.phase === PHASE.MEND) g.rotatePiece();
      return;
    }
    if (e.button !== 0) return;
    switch (g.phase) {
      case PHASE.MUSTER:
        g.chooseKeep(s.tx, s.ty);
        break;
      case PHASE.ARM:
        if (s.emplAnchor) g.placeEmplacement(s.emplAnchor[0], s.emplAnchor[1]);
        break;
      case PHASE.SIEGE:
        g.fire(s.fx, s.fy);
        break;
      case PHASE.MEND:
        if (s.pieceAnchor) g.dropPiece(s.pieceAnchor[0], s.pieceAnchor[1]);
        break;
      default:
        break;
    }
  }

  onKey(e) {
    if (!this.enabled || !this.game) return;
    const g = this.game;
    const k = e.key.toLowerCase();
    if (k === 'p' || k === 'escape') {
      if (this.onPause) this.onPause();
      return;
    }
    if (k === 'r' && g.phase === PHASE.MEND) {
      g.rotatePiece();
    } else if (k === ' ' && g.phase === PHASE.MEND) {
      e.preventDefault();
      this.refresh();
      if (this.state.pieceAnchor) g.dropPiece(this.state.pieceAnchor[0], this.state.pieceAnchor[1]);
    } else if (k === 'enter' && g.phase === PHASE.ARM) {
      g.endArm();
    }
  }
}
