import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { shapeChanged } from '../touch.js';
import { T, S } from '../grid.js';
import { PHASE } from '../game.js';
import {
  COLORS,
  MATS,
  makeKeep,
  makeBonusPlot,
  waveFlag,
  mat,
} from './models.js';
import { clonePbr } from './materials.js';
import { makeWeapon, makeKit, prewarmWeapon, makeProjectile } from './weapons.js';
import { makeSapper, animateSapper } from './troops.js';
import { makeShip, animateShip, prewarmFleet, shipTemplate } from './fleet.js';
import { makeBossShip, BossMarks, strikeMarks } from './bosses.js';
import { Jets, PowerMark } from './powers.js';
import { weakSpots } from '../bosses.js';
import { Effects } from './effects.js';
import { WeatherView, DriftMark } from './weather.js';
import { Environment } from './environment.js';
import { makeHeightField, buildTerrain, WATER_Y, MARGIN } from './terrain.js';
import { buildScenery, hash, windTime } from './scenery.js';
import { eraGround } from './ground.js';
import { buildWater } from './water.js';
import { makeFlood } from './flood.js';
import { makePost } from './post.js';
import { quality } from './quality.js';

import { FLAG, KEEP, flagStretch } from './keep.js';
import { familyFlag } from './familyflag.js';
import { coreGeometry, sideGeometry, postGeometry, turretGeometry, wallParts } from './walls.js';
import { flightPoint } from './flight.js';
import { ResolutionGovernor } from './resolution.js';
import { canLoad, loadTexture } from './surfaces.js';

const NO_SHIFT = [0, 0];
const SHIP_LEN = { skiff: 1.65, barge: 1.85, galley: 2.1, flagship: 5 };

// Soft charred-ground decal texture for scorch marks.
function scorchTexture() {
  const n = 64;
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n - 0.5;
      const dy = (y + 0.5) / n - 0.5;
      const a = Math.atan2(dy, dx);
      const r = Math.hypot(dx, dy) * 2 * (1 + Math.sin(a * 5) * 0.08 + Math.sin(a * 11 + 1) * 0.05);
      const i = (y * n + x) * 4;
      const ember = r > 0.25 && r < 0.45 ? 0.12 * Math.max(0, Math.sin(a * 7 + r * 20)) : 0;
      d[i] = 24 + ember * 255;
      d[i + 1] = 18 + ember * 70;
      d[i + 2] = 14;
      d[i + 3] = Math.round(Math.max(0, Math.min(1, (1 - r) * 1.6)) * 235);
    }
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// WorldView owns the Three.js scene and mirrors a Game's state each frame.
// Screens narrower than this (width / height) count as upright phones.
const PORTRAIT_ASPECT = 0.85;
// Tiles across an upright phone once the home keep is chosen.
const PORTRAIT_SPAN = 22;
const UP = new THREE.Vector3(0, 1, 0);
// Touch Mend's top-down view shows at least this many rows, and glides in
// and out over GLIDE_SECS.
const TOP_DOWN_ROWS = 16;
const GLIDE_SECS = 0.6;
// The lens for play, and how long the camera takes to come back from a film.
const FOV = 42;
const RETURN_SECS = 1.3;
// Steepest two-finger tilt (radians from straight down).
const MIN_TILT = 0.05;

function makeWallMeshes(tiles) {
  const material = clonePbr(MATS.masonry);
  const make = (geo, n) => {
    const m = new THREE.InstancedMesh(geo, material, n);
    m.castShadow = true;
    m.receiveShadow = true;
    m.count = 0;
    return m;
  };
  return { core: make(coreGeometry(), tiles), side: make(sideGeometry(), tiles * 4), post: make(postGeometry(), tiles * 4), turret: make(turretGeometry(), tiles) };
}

// What setGame builds and update keeps in step for one stage. The opening film
// swaps between several, built beforehand (see buildWorld).
const WORLD = [
  'root', 'game', 'w', 'h', 'field', 'terrain', 'heightAt', 'water', 'farTreeCount',
  'scorchMesh', 'scorchTiles', 'scorchVersion', 'walls', 'wallVersion', 'wallRise', 'builtVersion', 'claimVersion',
  'keepViews', 'bonusViews', 'emplViews', 'shipViews', 'sapperViews', 'projViews',
  'pieceGhost', 'previewTint', 'emplGhost', 'reticle', 'reticleMat', 'lockRing', 'bossMarks', 'powerMark', 'driftMark', 'jets', 'strike',
];

export class WorldView {
  constructor(container) {
    this.container = container;
    const q = quality();
    this.q = q;
    this.governor = new ResolutionGovernor(Math.min(window.devicePixelRatio, q.pixelRatio));
    const r = new THREE.WebGLRenderer({ antialias: !q.post, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    r.setPixelRatio(this.governor.ratio);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    container.appendChild(r.domElement);
    this.renderer = r;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xa9c9e4, 45, 115);

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1400);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: null };
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.42;
    this.controls.minDistance = 14;
    this.controls.maxDistance = 70;
    // Touch: one finger belongs to the game (aim, drag stone); two-finger pan
    // and pinch are handled by Input through touchGesture(), so every phone
    // browser behaves the same. The mouse has no pan button, so it can't pan.
    this.controls.touches = { ONE: null, TWO: null };
    this.controls.enablePan = false;

    this.env = new Environment(r, this.scene, q.shadows, q.softShadows);
    this.sun = this.env.sun;
    // After three.js has put its own state back (it listened first).
    r.domElement.addEventListener('webglcontextrestored', () => this.env.restore());
    this.post = makePost(r, this.scene, this.camera, q);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.effects = new Effects(this.scene, q);
    this.weather = new WeatherView(this.scene, q);
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.dummy = new THREE.Object3D();
    this.tmpColor = new THREE.Color();
    this.tmpV = new THREE.Vector3();
    this.shake = 0;
    this.time = 0;
    this.scorchTex = { value: scorchTexture() };
    if (canLoad()) {
      loadTexture('scorch-mark.webp', { srgb: true }).then((t) => {
        this.scorchTex.value = t;
        if (this.scorchMesh) this.scorchMesh.material.map = t;
      }, () => {});
    }
    this.heightAt = () => 0;

    this.fitAspect = 0;
    this.touchTopDown = false; // set by main on touch screens
    this.topDown = false;
    this.glide = null;
    this.film = null; // the camera of a film in progress (see beginFilm)
    this.filmHome = null;
    this.realGame = null; // the game itself, while a film shows a stand-in
    this.shipShift = new Map(); // ship id -> [dx, dz] drawn away from its real place
    this.family = null; // whose arms fly on the held keeps (families.js)
    this.flagRaise = null; // { id, k } while a won keep's flag goes up
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // Phone browsers send resize events while their toolbars slide in and out,
  // often in the middle of a gesture. Only a real change of screen shape (such
  // as turning the phone) re-frames the map; otherwise the player's pan and
  // zoom are kept.
  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    if (this.post) this.post.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (shapeChanged(this.fitAspect, this.camera.aspect)) this.fitCamera();
  }

  // Frames the map for the screen shape. Wide screens get the classic view;
  // narrow and portrait screens pull back (and look down more steeply) until
  // the whole coast fits across, and can pinch in from there.
  //
  // On an upright phone the whole coast is only ~10 px a tile, too small to
  // place stone by finger, so once a home keep is chosen the view frames a
  // narrower strip (PORTRAIT_SPAN tiles) around it. Two fingers pan from there.
  fitCamera() {
    if (!this.w) return;
    const aspect = this.camera.aspect;
    const portrait = aspect < PORTRAIT_ASPECT;
    const focused = portrait && this.focusX != null;
    const span = focused ? Math.min(PORTRAIT_SPAN, this.w - 6) : this.w - 6;
    const cx = focused ? THREE.MathUtils.clamp(this.focusX, span / 2, this.w - span / 2) : this.w / 2;
    // Zoomed in on a phone, sit a little further out to sea: more room to
    // aim at ships, less forest below the map.
    const tz = this.h / 2 + (focused ? -1 : 1.5);
    const halfTan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const base = Math.hypot(31, 23.5);
    const fit = span / 2 / (halfTan * aspect);
    const dist = Math.max(base, fit);
    // Tilt from vertical: the classic angle, steeper as the view pulls back.
    const t = Math.min(1, (dist - base) / base);
    const tilt = THREE.MathUtils.lerp(Math.atan2(23.5, 31), 0.45, t);
    this.controls.maxDistance = Math.max(70, dist * 1.15);
    const view = {
      target: new THREE.Vector3(cx, 0, tz),
      pos: new THREE.Vector3(cx, dist * Math.cos(tilt), tz + dist * Math.sin(tilt)),
    };
    this.glide = null;
    // In touch Mend the view stays top-down; this framing is where it
    // returns to afterwards.
    if (this.topDown) {
      this.savedView = view;
      this.setView(this.topDownView());
    } else {
      this.setView(view);
    }
    this.fitAspect = aspect;
  }

  // Frames the home keep (upright phones zoom in on it; see fitCamera).
  focusHome(keep) {
    this.focusX = keep ? keep.x + 1 : null;
    this.focusZ = keep ? keep.y + 1 : null;
    if (this.camera.aspect < PORTRAIT_ASPECT) this.fitCamera();
  }

  // ---- touch Mend: straight top-down view ---------------------------------

  currentView() {
    return { target: this.controls.target.clone(), pos: this.camera.position.clone() };
  }

  setView(v) {
    // A film has the camera: this is where it will come back to.
    if (this.film) {
      this.filmHome = v;
      return;
    }
    this.setLens(FOV);
    this.controls.target.copy(v.target);
    this.camera.position.copy(v.pos);
    this.controls.update();
  }

  // Straight down on the home keep, north up, wide enough to see the walls
  // around it (an upright phone frames PORTRAIT_SPAN tiles across).
  topDownView() {
    const aspect = this.camera.aspect;
    const span = aspect < PORTRAIT_ASPECT ? Math.min(PORTRAIT_SPAN, this.w - 6) : this.w - 6;
    const halfTan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const dist = Math.max(span / 2 / (halfTan * aspect), TOP_DOWN_ROWS / 2 / halfTan);
    const halfW = Math.min(this.w / 2, dist * halfTan * aspect);
    const halfH = Math.min(this.h / 2, dist * halfTan);
    const t = this.controls.target;
    const x = THREE.MathUtils.clamp(this.focusX ?? t.x, halfW, this.w - halfW);
    const z = THREE.MathUtils.clamp(this.focusZ ?? t.z, halfH, this.h - halfH);
    // A hair south of straight down keeps north at the top of the screen.
    return { target: new THREE.Vector3(x, 0, z), pos: new THREE.Vector3(x, dist, z + dist * 1e-3) };
  }

  // On touch screens Mend glides to the top-down view and back afterwards.
  syncTopDown() {
    if (!this.touchTopDown || !this.game) return;
    const want = this.game.phase === PHASE.MEND;
    if (want === this.topDown) return;
    this.topDown = want;
    if (want) {
      this.finishGlide();
      this.savedView = this.currentView();
      this.glideTo(this.topDownView());
    } else if (this.savedView) {
      this.glideTo(this.savedView);
      this.savedView = null;
    }
  }

  glideTo(v) {
    this.glide = { from: this.currentView(), to: v, t: 0, secs: GLIDE_SECS };
  }

  setLens(fov) {
    if (this.camera.fov === fov) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  // ---- films between phases (src/cinema) ----------------------------------

  // Hands the camera over. The player's own view is kept for afterwards, and
  // nothing the player does moves the camera until the film is done.
  beginFilm() {
    this.finishGlide();
    this.filmHome = this.currentView();
    this.film = {};
    this.controls.enabled = false;
    this.effects.close = true;
  }

  // Draws `game` (a stand-in, see cinema/recorder.js) in place of the real
  // one until the film ends. A `cut` is a jump in time: ships, shots, troops
  // and smoke start afresh from it.
  showGame(game, cut = false) {
    this.realGame ||= this.game;
    this.game = game;
    if (cut) this.cutPending = true;
  }

  // Stone by stone, the walls around `center` climb out of the ground; k runs
  // 0..1 and 1 leaves them standing as in play.
  raiseWalls(center, k) {
    this.wallRise = k < 1 ? { center, k } : null;
    this.wallVersion = -1;
  }

  // Smoke from ruins at [x, y, z] points, over `dt` seconds.
  smoulder(points, dt) {
    for (const [x, y, z] of points) {
      if (Math.random() < dt * 5) this.effects.smoke(x, y, z, { size: 0.35, grow: 1.7, color: 0x2e2a27, alpha: 0.55, life: 3.4, rise: 1.1, spread: 0.2, jitter: 0.3 });
      if (Math.random() < dt * 4) this.effects.fire(x, y, z, { size: 0.22, life: 0.6, jitter: 0.5 });
      if (Math.random() < dt * 1.5) this.effects.sparks(x, y, z, { count: 1, speed: 0.8, life: 1.1, size: 0.04 });
    }
  }

  clearActors() {
    for (const views of [this.emplViews, this.shipViews, this.sapperViews]) {
      for (const v of views.values()) this.root.remove(v.group);
      views.clear();
    }
    for (const m of this.projViews.values()) this.root.remove(m);
    this.projViews.clear();
    this.jets.clear();
    this.effects.hideAll();
    this.water.calm();
    this.shake = 0;
    this.cutPending = false;
  }

  // Places the film camera: { pos, target, fov, focus, blur }. Upright screens get
  // a taller lens, so the subject still fits across.
  poseFilm(shot) {
    const f = this.film;
    f.pos = new THREE.Vector3(...shot.pos);
    f.target = new THREE.Vector3(...shot.target);
    const half = Math.tan(THREE.MathUtils.degToRad(shot.fov / 2));
    const tall = Math.max(half, Math.min(half * 1.6, (half * 0.95) / this.camera.aspect));
    f.fov = THREE.MathUtils.radToDeg(Math.atan(tall)) * 2;
    f.focus = shot.focus;
    f.blur = shot.blur;
  }

  // Gives the camera back with a sweep to where play goes on: the player's
  // view, or the top-down one if touch Mend comes next. After the `last` film of
  // a stage what it showed stays, since the game is over.
  endFilm(last = false) {
    const from = this.film;
    const home = this.filmHome;
    this.film = null;
    this.filmHome = null;
    this.controls.enabled = true;
    this.effects.close = false;
    if (this.realGame) {
      if (!last) {
        this.game = this.realGame;
        this.cutPending = true;
      }
      this.realGame = null;
    }
    this.setView(home);
    this.syncTopDown();
    const to = this.glide ? this.glide.to : home;
    this.flagRaise = null;
    if (this.wallRise) this.raiseWalls(null, 1);
    this.setClaimSweep(null);
    this.endFlood();
    if (this.post) this.post.setFocus(0, 0);
    if (!from.pos) return;
    this.glide = { from: { target: from.target, pos: from.pos }, to, t: 0, secs: RETURN_SECS, fov: from.fov };
  }

  applyFilm() {
    const f = this.film;
    this.camera.position.copy(f.pos);
    this.camera.lookAt(f.target);
    this.setLens(f.fov);
    this.scene.fog.near = 45;
    this.scene.fog.far = 230;
    if (this.post) this.post.setFocus(f.focus, f.blur);
  }

  // Lights the claimed land from `center` outwards: k runs 0..1. null lights
  // all of it, as in play.
  setClaimSweep(center, k = 1) {
    const u = this.terrain?.uniforms.claimSweep.value;
    if (!u) return;
    if (!center || k >= 1) u.set(0, 0, 1e4, 0);
    else u.set(center[0], center[1], 1 + k * k * 24, 1 - k * 0.6);
  }

  stepGlide(dt) {
    const gl = this.glide;
    if (!gl) return;
    gl.t = Math.min(1, gl.t + dt / gl.secs);
    const k = gl.t * gl.t * (3 - 2 * gl.t);
    this.controls.target.lerpVectors(gl.from.target, gl.to.target, k);
    this.camera.position.lerpVectors(gl.from.pos, gl.to.pos, k);
    if (gl.fov) {
      // Coming back from a film: climb first, so the camera clears the walls.
      this.camera.position.y = THREE.MathUtils.lerp(gl.from.pos.y, gl.to.pos.y, 1 - (1 - gl.t) ** 2.4);
      this.setLens(THREE.MathUtils.lerp(gl.fov, FOV, k));
      this.camera.lookAt(this.controls.target);
    }
    if (gl.t >= 1) this.glide = null;
  }

  // A gesture mid-glide starts from where the glide was heading.
  finishGlide() {
    if (!this.glide) return;
    this.setView(this.glide.to);
    this.glide = null;
  }

  // Two fingers sliding up or down together: `dy` px up tilts toward the
  // horizon, down toward straight down.
  tiltBy(dy) {
    if (this.film) return;
    this.finishGlide();
    const c = this.controls;
    const off = this.tmpV.copy(this.camera.position).sub(c.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    const k = (Math.PI * 0.6) / (this.canvas.clientHeight || 800);
    sph.phi = THREE.MathUtils.clamp(sph.phi - dy * k, MIN_TILT, c.maxPolarAngle);
    off.setFromSpherical(sph);
    this.camera.position.copy(c.target).add(off);
    this.clampView();
    this.camera.updateMatrixWorld();
  }

  // Where a map spot at sea level falls on the screen, in page pixels.
  toScreen(x, y) {
    const p = this.tmpV.set(x, 0, y).project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, behind: p.z > 1 };
  }

  // Which way a map direction points on screen: 'left', 'right', 'up' or
  // 'down', however the view is turned.
  screenWay(dx, dy) {
    const cam = this.camera.position;
    const t = this.controls.target;
    const len = Math.hypot(t.x - cam.x, t.z - cam.z) || 1;
    const [fx, fz] = [(t.x - cam.x) / len, (t.z - cam.z) / len];
    const ahead = dx * fx + dy * fz;
    const right = dy * fx - dx * fz;
    if (Math.abs(right) >= Math.abs(ahead)) return right > 0 ? 'right' : 'left';
    return ahead > 0 ? 'up' : 'down';
  }

  // The same, as an angle: radians clockwise from right, for turning an icon.
  screenAngle(dx, dy) {
    const { x, z } = this.controls.target;
    const a = this.toScreen(x, z);
    const b = this.toScreen(x + dx, z + dy);
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  // Keyboard pan: moves the view `right` and `forward` tiles relative to
  // where the camera faces, scaled by zoom so a key press feels the same at
  // any distance.
  panBy(right, forward) {
    if (this.film) return;
    this.finishGlide();
    const c = this.controls;
    const cam = this.camera;
    const fx = c.target.x - cam.position.x;
    const fz = c.target.z - cam.position.z;
    const len = Math.hypot(fx, fz) || 1;
    const k = cam.position.distanceTo(c.target) / 40;
    const dx = ((fx / len) * forward - (fz / len) * right) * k;
    const dz = ((fz / len) * forward + (fx / len) * right) * k;
    c.target.x += dx;
    c.target.z += dz;
    cam.position.x += dx;
    cam.position.z += dz;
    this.clampView();
  }

  // A two-finger step: the ground under the fingers' old midpoint `a` follows
  // them to the new midpoint `b`, the view zooms by `scale` (above 1 is a
  // pinch out, so closer) and turns with the fingers by `turn` radians
  // (positive is clockwise on screen). Points are client [x, y].
  touchGesture(a, b, scale, turn = 0) {
    if (this.film) return;
    this.finishGlide();
    const c = this.controls;
    const cam = this.camera;
    const anchor = this.groundPoint(a[0], a[1]);
    if (scale !== 1 || turn) {
      const off = this.tmpV.copy(cam.position).sub(c.target);
      if (scale !== 1) off.setLength(THREE.MathUtils.clamp(off.length() / scale, c.minDistance, c.maxDistance));
      // Orbiting the camera one way turns the map the other way on screen,
      // so the map follows the fingers.
      if (turn) off.applyAxisAngle(UP, turn);
      cam.position.copy(c.target).add(off);
      cam.lookAt(c.target);
    }
    cam.updateMatrixWorld();
    const now = this.groundPoint(b[0], b[1]);
    if (anchor && now) {
      const dx = anchor.x - now.x;
      const dz = anchor.y - now.y;
      c.target.x += dx;
      c.target.z += dz;
      cam.position.x += dx;
      cam.position.z += dz;
    }
    this.clampView();
    cam.updateMatrixWorld();
  }

  // Two-finger pans stay over the map, and fog keeps its distance from the
  // camera so a pulled-back view isn't washed out.
  clampView() {
    const c = this.controls;
    if (!this.w) return;
    const tx = Math.min(this.w, Math.max(0, c.target.x));
    const tz = Math.min(this.h, Math.max(0, c.target.z));
    if (tx !== c.target.x || tz !== c.target.z) {
      const dx = tx - c.target.x;
      const dz = tz - c.target.z;
      c.target.x = tx;
      c.target.z = tz;
      this.camera.position.x += dx;
      this.camera.position.z += dz;
    }
    // Never sink into the hills beyond the board.
    if (this.field) {
      const p = this.camera.position;
      const floor = this.field.heightAt(p.x, p.z) + 3;
      if (p.y < floor) p.y = floor;
    }
    const d = this.camera.position.distanceTo(c.target);
    // The far reach stretches so hills and sea fade into the sky at the
    // horizon rather than ending.
    this.scene.fog.near = Math.max(45, d + 6);
    this.scene.fog.far = Math.max(230, d + 190);
  }

  get canvas() {
    return this.renderer.domElement;
  }

  // ---- building ----------------------------------------------------------

  // ---- several worlds at once, for the opening film ------------------------

  world() {
    return { fields: Object.fromEntries(WORLD.map((k) => [k, this[k]])), weather: this.weather.world() };
  }

  // Builds `game`'s world to show later. The one on show is put back.
  buildWorld(game) {
    const now = this.world();
    this.scene.remove(this.root);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.terrain = this.water = null; // or setGame would free the ones on show
    this.setGame(game);
    const made = this.world();
    if (now.fields.game) this.showWorld(now);
    return made;
  }

  // Swaps in a world from buildWorld or world(), with its own light and sky.
  showWorld(world) {
    this.scene.remove(this.root);
    Object.assign(this, world.fields);
    this.scene.add(this.root);
    this.weather.showWorld(world.weather);
    this.env.apply(this.game.stage, this.w / 2, this.h / 2);
    if (this.post) this.post.setEra(this.env.current);
    this.setGround();
    this.shipShift.clear();
    this.cutPending = true;
  }

  // Frees what buildWorld made. It must not be on show.
  freeWorld(world) {
    const f = world.fields;
    f.terrain.dispose();
    for (const m of [f.water.mesh, f.water.farMesh]) m?.geometry.dispose();
    f.root.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
    });
  }

  // Tells the effects what they land on.
  setGround() {
    this.effects.setGround((x, z) => Math.max(this.heightAt(x, z), WATER_Y), this.water);
    this.effects.debris.groundAt = this.heightAt;
  }

  // `before` is the map the sea is about to change, for the film of it (see
  // flood.js and floodTo).
  setGame(game, { before = null } = {}) {
    this.game = game;
    this.endFlood();
    for (const c of [...this.root.children]) {
      this.root.remove(c);
      // Scenery and stone are made afresh each time.
      if (c.isInstancedMesh) {
        c.geometry.dispose();
        c.dispose();
      }
    }
    // The ground and sea are rebuilt for every stage; free the old ones.
    this.terrain?.dispose();
    for (const m of [this.water?.mesh, this.water?.farMesh]) m?.geometry.dispose();
    this.effects.hideAll();
    const { w, h } = game;
    this.w = w;
    this.h = h;

    const cx = w / 2;
    const cz = h / 2;
    this.focusX = null;
    this.focusZ = null;
    this.shipShift.clear();
    this.topDown = false;
    this.savedView = null;
    this.fitCamera();
    this.env.apply(game.stage, cx, cz);
    // Build this era's ship models now, not mid-wave on first spawn.
    for (const era of game.fleetEras) prewarmFleet(era);
    for (const era of game.bossEras) shipTemplate('flagship', era);
    prewarmWeapon(game.era.id);
    if (this.post) this.post.setEra(this.env.current);

    this.field = makeHeightField(game.map, w, h, game.map.seed ?? 1);
    this.terrain = buildTerrain(game, this.field, game.stage);
    this.heightAt = this.terrain.heightAt;
    this.root.add(this.terrain.mesh, this.terrain.farMesh);
    this.water = buildWater(this.terrain.bounds, this.terrain.depthTex, this.q.waterSegs);
    this.water.setEra(game.stage);
    this.rift = game.run?.fleets ? 1 : 0; // how far time has broken (see syncRift)
    if (this.rift) {
      this.env.breakSky(game.run.fleets);
      this.water.breakSea(game.run.fleets);
    }
    this.root.add(this.water.mesh, this.water.farMesh);
    this.setGround();
    const scene = { root: this.root, game, field: this.field, heightAt: this.heightAt, terrain: this.terrain, q: this.q, ...eraGround(game.stage) };
    this.farTreeCount = buildScenery(scene).farTreeCount;
    this.buildScorch(game);

    this.walls = makeWallMeshes(w * h);
    for (const m of Object.values(this.walls)) this.root.add(m);
    this.wallVersion = -1;
    this.wallRise = null;
    this.builtVersion = -1;
    this.claimVersion = -1;

    this.keepViews = game.keeps.map((k) => {
      const m = makeKeep();
      m.group.position.set(k.x + 1, this.groundUnder(k.x + 1, k.y + 1, 1), k.y + 1);
      this.root.add(m.group);
      return m;
    });

    this.bonusViews = game.bonusPlots.map((b) => {
      const m = makeBonusPlot();
      m.group.position.set(b.x + 0.5, this.heightAt(b.x + 0.5, b.y + 0.5), b.y + 0.5);
      this.root.add(m.group);
      return m;
    });

    this.emplViews = new Map();
    this.shipViews = new Map();
    this.sapperViews = new Map();
    this.projViews = new Map();
    this.buildGhosts();
    this.bossMarks = new BossMarks(this.root);
    this.powerMark = new PowerMark(this.root);
    this.driftMark = new DriftMark(this.root);
    this.weather.setGame(game, this.root, this.heightAt);
    this.jets = new Jets(this.root);
    this.strike = null; // the power now falling, to keep its mark up
    if (before) {
      this.flood = makeFlood(before, scene);
      this.root.add(this.flood.group);
      this.floodTo(0);
    } else {
      this.terrain.setTide(game.run?.tide);
    }
  }

  // How far the sea has come: k runs from 0, the old coast, to 1, the new one.
  floodTo(k) {
    if (!this.flood) return;
    this.flood.to(k);
    this.wallVersion = -1; // walls and weapons stand on ground that moves
    for (const v of this.emplViews.values()) v.group.position.y = this.groundUnder(v.group.position.x, v.group.position.z, 0.9) + 0.02;
  }

  endFlood() {
    if (!this.flood) return;
    this.floodTo(1);
    this.root.remove(this.flood.group);
    this.flood.dispose();
    this.flood = null;
    this.terrain.setTide(this.game.run?.tide); // the next one, once this is over
  }

  // Lowest ground under a square footprint, so models never float.
  groundUnder(x, z, r) {
    return Math.min(this.heightAt(x - r, z - r), this.heightAt(x + r, z - r), this.heightAt(x - r, z + r), this.heightAt(x + r, z + r), this.heightAt(x, z));
  }

  buildScorch(game) {
    const geo = new THREE.PlaneGeometry(1.6, 1.6);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.InstancedMesh(
      geo,
      new THREE.MeshStandardMaterial({ map: this.scorchTex.value, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }),
      game.w * game.h,
    );
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.renderOrder = 2;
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
      const top = this.heightAt(x + 0.5, y + 0.5);
      const fade = 0.6 + 0.4 * (g.scorch[i] / g.cfg.scorch.rounds);
      this.dummy.position.set(x + 0.5, top + 0.035, y + 0.5);
      this.dummy.rotation.set(0, hash(i) * 6, 0);
      this.dummy.scale.set(fade, 1, fade);
      this.dummy.updateMatrix();
      this.scorchMesh.setMatrixAt(k++, this.dummy.matrix);
      tiles.push([x + 0.5, top, y + 0.5, g.scorch[i] / g.cfg.scorch.rounds]);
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
    // Instances move every frame; a cached bounding sphere would cull them.
    this.pieceGhost.frustumCulled = false;
    this.root.add(this.pieceGhost);

    const tintMat = new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.4, depthWrite: false });
    this.previewTint = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.04, 1), tintMat, this.w * this.h);
    this.previewTint.count = 0;
    this.previewTint.renderOrder = 1;
    this.previewTint.frustumCulled = false;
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
    const jump = this.cutPending;
    if (jump) this.clearActors();
    const g = this.game;
    this.time += dt;
    if (this.film) this.applyFilm();
    else {
      this.syncTopDown();
      const sweeping = !!this.glide?.fov;
      this.stepGlide(dt);
      // The orbit controls would push a low film camera up and away at once.
      if (!sweeping || !this.glide) {
        this.controls.update();
        this.clampView();
      }
      this.settleShips(dt);
    }
    this.syncWeather(dt, jump);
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
    this.syncBossMarks();
    this.syncPower(ui);
    this.jets.update(dt, this.effects);
    this.syncGhosts(ui);
    this.effects.update(dt);
    windTime.value = this.time;
    this.water.update(this.time, this.wakes || []);

    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5);
      const s = this.shake * 0.12;
      this.root.position.set((Math.random() - 0.5) * s, 0, (Math.random() - 0.5) * s);
    } else {
      this.root.position.set(0, 0, 0);
    }
    if (this.post) this.post.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  // Past the last era the sky and the sea are split between two eras. The
  // crack wanders, and the light on the land sways from one era to the other.
  syncRift() {
    if (!this.game.run?.fleets) return;
    const t = this.time;
    const turn = Math.sin(t * 0.05) * 0.35;
    const across = Math.sin(t * 0.037) * 7;
    this.env.setRift(this.rift, (0.5 + 0.5 * Math.sin(t * 0.16)) * this.rift, turn);
    this.water.setRift(this.rift, this.w / 2 + Math.cos(turn) * across, this.h / 2 + Math.sin(turn) * across, turn);
  }

  syncWeather(dt, jump) {
    const w = this.weather;
    this.syncRift();
    w.update(this.game, dt, this.camera, this.film ? this.film.target : this.controls.target, jump);
    const light = this.env.setWeather(w.storm, w.night, w.flash);
    if (light && this.post) this.post.setEra(light);
    this.water.uniforms.uSwell.value = w.storm;
    this.effects.night = w.night;
  }

  // Draws the scene at a lower or higher resolution as the frame rate allows.
  // `dt` is the real time since the last frame.
  adaptResolution(dt) {
    if (!this.governor.frame(dt)) return;
    this.renderer.setPixelRatio(this.governor.ratio);
    if (this.post) this.post.setSize(this.container.clientWidth || window.innerWidth, this.container.clientHeight || window.innerHeight);
  }

  syncWalls() {
    const g = this.game;
    const rise = this.wallRise;
    const { core, side, post, turret } = this.walls;
    const isWall = (x, y) => x >= 0 && y >= 0 && x < g.w && y < g.h && g.structures[y * g.w + x] === S.WALL;
    for (const m of Object.values(this.walls)) m.count = 0;
    const put = (m, quarter = 0) => {
      this.dummy.rotation.y = (-quarter * Math.PI) / 2;
      this.dummy.updateMatrix();
      m.setMatrixAt(m.count, this.dummy.matrix);
      m.setColorAt(m.count++, this.tmpColor);
    };
    for (let i = 0; i < g.structures.length; i++) {
      if (g.structures[i] !== S.WALL) continue;
      const x = i % g.w;
      const y = (i - x) / g.w;
      this.dummy.position.set(x + 0.5, this.heightAt(x + 0.5, y + 0.5) * 0.5, y + 0.5);
      if (rise) {
        // Round the ring from both sides of the back wall to the sea front.
        const turn = Math.abs(Math.atan2(x + 0.5 - rise.center[0], y + 0.5 - rise.center[1])) / Math.PI;
        const up = Math.min(1, Math.max(0, (rise.k - turn * 0.68) / 0.32));
        this.dummy.position.y -= 1.45 * (1 - up) ** 2;
        if (up > 0 && up < 0.8 && Math.random() < 0.12) this.effects.dust(x + 0.5, this.heightAt(x + 0.5, y + 0.5) + 0.05, y + 0.5, { count: 1, size: 0.3, color: 0xb8a988, life: 1.3, speed: 0.8, alpha: 0.45 });
      }
      this.tmpColor.setHSL(0.09, 0.12, 0.93 + (hash(i * 5) - 0.5) * 0.08);
      const parts = wallParts(isWall, x, y);
      put(core);
      for (const k of parts.sides) put(side, k);
      for (const k of parts.posts) put(post, k);
      if (parts.turret) put(turret);
    }
    this.dummy.rotation.set(0, 0, 0);
    for (const m of Object.values(this.walls)) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
    if (this.builtVersion !== g.structVersion) this.terrain.setBuilt(g.structures);
    this.builtVersion = g.structVersion;
    this.wallVersion = this.game.structVersion;
  }

  // Burning ground: low flames, embers and a smoke plume, dying down as the
  // scorch fades.
  animateScorch(dt) {
    const fx = this.effects;
    for (const [x, y, z, heat] of this.scorchTiles) {
      if (Math.random() < dt * 5 * heat) fx.fire(x, y + 0.05, z, { size: 0.22 + heat * 0.15, life: 0.55, rise: 0.8, spread: 0.12, jitter: 0.6, intensity: 3.5 });
      if (Math.random() < dt * 2) fx.sparks(x, y + 0.1, z, { count: 1, speed: 0.6, life: 0.9, size: 0.04, intensity: 5 });
      if (Math.random() < dt * 1.5) fx.smoke(x, y + 0.3, z, { size: 0.3, grow: 1.1, color: 0x2c2926, alpha: 0.45, life: 2.4, rise: 0.7 });
    }
  }

  syncClaimTint() {
    this.terrain.setClaimed(this.game.claimed);
    this.claimVersion = this.game.claimVersion;
  }

  syncKeeps(ui) {
    const g = this.game;
    g.keeps.forEach((k, i) => {
      const v = this.keepViews[i];
      const hover = g.phase === PHASE.MUSTER && ui && ui.hoverKeep === k.id;
      v.bodyMat.emissive.setHex(hover ? 0x5a5030 : 0x000000);
      const held = k.held && !k.ruined;
      v.roofMat.color.setHex(held ? COLORS.player : COLORS.neutralRoof);
      // Held keeps fly the family's arms; the rest fly plain cloth.
      v.flag.material = this.family && (held || k.home) ? familyFlag(this.family, k.home) : v.flagMat;
      v.flagMat.color.setHex(k.home ? 0xf2c230 : held ? COLORS.player : 0xe8e2d0);
      v.flag.rotation.y = Math.sin(this.time * 0.7 + i) * 0.2;
      waveFlag(v.flag, this.time, i);
      const up = this.flagRaise && this.flagRaise.id === k.id ? this.flagRaise.k : 1;
      v.flag.position.y = FLAG.y - (1 - up) * 0.62;
      const from = this.tmpV.copy(this.camera.position).sub(v.group.position);
      const tall = flagStretch(Math.atan2(from.y - KEEP.donjonTop, Math.hypot(from.x, from.z)));
      v.mast.scale.y = tall;
      v.ball.position.y = KEEP.donjonTop + FLAG.pole * tall;
      if (k.ruined) {
        v.roofs.forEach((r) => (r.visible = false));
        v.flag.visible = false;
        v.bodyMat.color.setHex(0x6b655e);
        v.group.rotation.z = 0.06;
        if (Math.random() < 0.05) this.effects.smoke(v.group.position.x, 1.6, v.group.position.z, { size: 0.4, grow: 1.4, color: 0x34302c, alpha: 0.5, life: 3, rise: 0.8 });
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
      v.gem.material.emissive.setHex(lit ? 0xffb000 : 0x4a3400);
      v.gem.material.emissiveIntensity = lit ? 1.6 + Math.sin(this.time * 3 + i) * 0.4 : 1;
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
        v.group.position.set(e.x + 1, this.groundUnder(e.x + 1, e.y + 1, 0.9) + 0.02, e.y + 1);
        v.turret.rotation.y = -e.facing;
        this.root.add(v.group);
        this.emplViews.set(e.id, v);
      }
      // The newest upgrade shows on the weapon.
      const kit = g.upgrade.owned[g.upgrade.owned.length - 1];
      if (kit && v.kit !== kit) {
        if (v.kitModel) v.group.remove(v.kitModel);
        v.kit = kit;
        v.kitModel = makeKit(kit);
        v.group.add(v.kitModel);
      }
      const target = -e.facing;
      let d = target - v.turret.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      // In a film the crews heave their weapons round; in play they snap to aim.
      v.turret.rotation.y += d * Math.min(1, dt * (this.film ? 2 : 12));
      v.animate(e.ready, dt, this.time);
      if (e.hp < e.maxHp) {
        if (Math.random() < dt * 3) this.effects.smoke(e.x + 1, 0.6, e.y + 1, { size: 0.3, grow: 1.2, color: 0x3a3632, alpha: 0.6, life: 2.2, rise: 0.8 });
        if (Math.random() < dt * 3) this.effects.fire(e.x + 1, 0.45, e.y + 1, { size: 0.22, life: 0.5, jitter: 0.6 });
      }
    }
    for (const [id, v] of this.emplViews) {
      if (!live.has(id)) {
        this.root.remove(v.group);
        this.emplViews.delete(id);
      }
    }
  }

  // Ships still short of their places when a film is skipped sail the rest of
  // the way while the camera comes back.
  settleShips(dt) {
    if (!this.shipShift.size) return;
    const k = Math.exp(-dt * 5);
    let far = 0;
    for (const d of this.shipShift.values()) {
      d[0] *= k;
      d[1] *= k;
      far = Math.max(far, Math.hypot(d[0], d[1]));
    }
    if (far < 0.02 || !this.game.warning) this.shipShift.clear();
  }

  syncShips(dt) {
    const g = this.game;
    const live = new Set();
    const wakes = [];
    const fx = this.effects;
    for (const s of g.ships) {
      live.add(s.id);
      let v = this.shipViews.get(s.id);
      if (!v) {
        v = s.boss ? makeBossShip(s.boss.kind, s.era ?? g.stage) : makeShip(s.type, s.era ?? g.stage, s.armoured);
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
      const [shiftX, shiftZ] = this.shipShift.get(s.id) || NO_SHIFT;
      const px = s.x + shiftX;
      const pz = s.y + shiftZ;
      const heave = 1 + this.weather.storm * 1.6; // ships roll in a storm
      const bob = Math.sin(this.time * 2 + s.id) * 0.05 * heave;
      v.group.position.set(px, WATER_Y + 0.05 + bob - s.sinking * 0.45, pz);
      v.group.rotation.set(Math.sin(this.time * 1.6 + s.id) * 0.04 * heave * heave + s.sinking * 0.5, v.angle, Math.sin(this.time * 1.1 + s.id * 1.7) * 0.025 * heave * heave + s.sinking * 0.25);
      animateShip(v, this.time, s.id);
      if (s.halted > 0 || v.torn) {
        // Chain shot has brought the sails down; they are hauled up again.
        v.torn = Math.max(0, Math.min(1, (v.torn || 0) + dt * (s.halted > 0 ? 3 : -0.7)));
        for (const sail of v.sails) sail.scale.y = 1 - v.torn * 0.6;
      }
      if (s.burn && s.sinking === 0 && Math.random() < dt * 26) {
        const d = (Math.random() - 0.5) * (SHIP_LEN[s.type] || 1.8) * 0.8;
        fx.fire(px + s.hx * d, 0.35, pz + s.hy * d, { size: 0.4, life: 0.7, rise: 1.5, spread: 0.2, jitter: 0.2, intensity: 4 });
        if (Math.random() < 0.3) fx.smoke(px, 0.8, pz, { size: 0.35, grow: 1.6, color: 0x24221f, alpha: 0.7, life: 2.6, rise: 1.2 });
      }
      if (s.boss) {
        v.poseBoss(s, dt, this.time);
        this.bossSmoke(s, v, dt);
      }
      this.weather.dressShip(g, s, v, dt);
      if (v.troops) v.troops.visible = !s.landed;
      if (v.radar) v.radar.rotation.y = this.time * 3;
      if (v.flame) {
        const f = 1 + Math.sin(this.time * 17 + s.id) * 0.15;
        v.flame.scale.set(f, 1 + Math.sin(this.time * 11 + s.id * 3) * 0.25, f);
        v.flame.visible = s.sinking === 0;
      }
      if (v.pennant) v.pennant.rotation.y = Math.sin(this.time * 3) * 0.3;
      // Wake data for the water shader: position, heading, length, speed.
      const moving = s.sinking === 0 ? 1 : Math.max(0, 1 - s.sinking * 2);
      wakes.push({ x: px, z: pz, fx: Math.cos(v.angle), fz: -Math.sin(v.angle), len: SHIP_LEN[s.type] || 1.8, speed: moving });
      if (s.sinking === 0) {
        for (const local of v.smoke) {
          if (Math.random() < dt * 8) {
            const wp = v.group.localToWorld(this.tmpV.copy(local));
            fx.smoke(wp.x, wp.y, wp.z, { size: 0.16, grow: 0.9, color: 0x2e2c2a, alpha: 0.65, life: 2.4, rise: 0.9, spread: 0.08, jitter: 0.05 });
          }
        }
        if (v.flame && Math.random() < dt * 10) {
          const wp = v.flame.getWorldPosition(this.tmpV);
          fx.fire(wp.x, wp.y, wp.z, { size: 0.16, life: 0.35, rise: 0.9, spread: 0.05, jitter: 0.06, intensity: 4 });
        }
      }
      // Damaged ships burn: flames on deck and a dark smoke column.
      if (s.hits > 0 && s.sinking < 0.8) {
        const L = (SHIP_LEN[s.type] || 1.8) / (v.scale || 1);
        const flames = s.boss ? Math.ceil((3 * s.hits) / s.maxHits) : Math.min(3, s.hits);
        const heat = Math.min(1, 0.45 + s.hits * 0.3);
        if (!v.burnSpots) v.burnSpots = [0, 1, 2].map((k) => new THREE.Vector3((hash(s.id * 3 + k) - 0.5) * L * 0.6, 0.3, (hash(s.id * 7 + k) - 0.5) * 0.3));
        for (let k = 0; k < flames; k++) {
          if (Math.random() < dt * 9 * heat) {
            const wp = v.group.localToWorld(this.tmpV.copy(v.burnSpots[k]));
            fx.fire(wp.x, wp.y, wp.z, { size: 0.28, life: 0.55, rise: 1.1, spread: 0.12, jitter: 0.12, intensity: 4 });
          }
        }
        if (Math.random() < dt * 4 * heat) {
          const wp = v.group.localToWorld(this.tmpV.copy(v.burnSpots[0]));
          fx.smoke(wp.x, wp.y + 0.3, wp.z, { size: 0.3, grow: 1.6, color: 0x24221f, alpha: 0.75, life: 3, rise: 1.0, spread: 0.12 });
        }
        if (Math.random() < dt * 3 * heat) fx.sparks(px, 0.4, pz, { count: 1, speed: 1, life: 1, size: 0.05 });
      }
      if (s.sinking > 0 && Math.random() < dt * 14) fx.bubbles(s.x, s.y, 1);
    }
    this.wakes = wakes;
    for (const [id, v] of this.shipViews) {
      if (!live.has(id)) {
        this.root.remove(v.group);
        this.weather.dropShip(v);
        this.shipViews.delete(id);
      }
    }
  }

  // Wrecked turrets smoke, and a ship aground churns up the shallows.
  bossSmoke(s, v, dt) {
    const fx = this.effects;
    const b = s.boss;
    if (s.sinking > 0) return;
    if (b.turrets) {
      weakSpots(s).forEach((w) => {
        if (w.open) return;
        if (Math.random() < dt * 9) fx.fire(w.x, 0.55, w.y, { size: 0.3, life: 0.5, rise: 1, spread: 0.15, intensity: 4 });
        if (Math.random() < dt * 6) fx.smoke(w.x, 0.7, w.y, { size: 0.35, grow: 1.6, color: 0x24221f, alpha: 0.75, life: 2.6, rise: 1.1 });
      });
    }
    if (b.kind !== 'ram') return;
    if (b.ramming && Math.random() < dt * 30) fx.smallSplash(s.x + s.hx * 2.4, s.y + s.hy * 2.4, 1.3);
    if (b.state === 'open') {
      v.group.position.y += 0.07;
      v.group.rotation.z += 0.05;
      if (Math.random() < dt * 8) fx.smallSplash(s.x - s.hx * 1.2, s.y - s.hy * 1.2, 0.8);
    }
  }

  // The mark of the power being aimed, or of the one on its way down.
  syncPower(ui) {
    const g = this.game;
    if (this.film || g.phase !== PHASE.SIEGE) {
      this.strike = null;
      this.powerMark.update(null, 0);
      return;
    }
    if (this.strike && !g.projectiles.some((p) => p.power)) this.strike = null;
    this.powerMark.update(ui?.powerAim || this.strike, this.time, { live: !ui?.powerAim });
  }

  // Marks the tiles bosses are about to hit, and their weak spots while they show.
  syncBossMarks() {
    const g = this.game;
    const bosses = !this.film && !g.warning && g.phase === PHASE.SIEGE ? g.bosses : [];
    const marks = this.film || g.phase !== PHASE.SIEGE ? [] : strikeMarks(g);
    const spots = bosses.flatMap((s) => weakSpots(s).filter((w) => w.open).map((w) => ({ ...w, size: s.boss.kind === 'castle' || s.boss.kind === 'ironclad' ? 0.9 : 1.7 })));
    this.bossMarks.update({ marks, spots, time: this.time, heightAt: this.heightAt, sea: WATER_Y });
  }

  syncSappers(dt) {
    const g = this.game;
    const live = new Set();
    for (const sp of g.sappers) {
      live.add(sp.id);
      let v = this.sapperViews.get(sp.id);
      const tx = sp.x + 0.5;
      const tz = sp.y + 0.5;
      const ground = Math.max(WATER_Y - 0.1, this.heightAt(tx, tz));
      if (!v) {
        v = makeSapper(g.stage);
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
      animateSapper(v, this.time, sp.id, dist > 0.01, working);
      if (working && sp.digTarget >= 0) {
        const wx = sp.digTarget % g.w;
        const wy = (sp.digTarget - wx) / g.w;
        v.group.rotation.y = Math.atan2(-(wy - sp.y), wx - sp.x);
        if (Math.random() < dt * 4) {
          this.effects.dust(wx + 0.5, 0.4, wy + 0.5, { count: 1, size: 0.18, color: 0xb0a898, life: 0.8, speed: 0.6, alpha: 0.5 });
          this.effects.debris.spawn('stone', wx + 0.5, 0.5, wy + 0.5, { count: 1, speed: 1.2, up: 2, size: 0.05, color: 0xd0c8bc, life: 1.5 });
        }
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
    return out.set(...flightPoint(p, t, this.game, this.heightAt));
  }

  syncProjectiles() {
    const g = this.game;
    const live = new Set();
    const ahead = this.tmpV;
    for (const p of g.projectiles) {
      live.add(p.id);
      let m = this.projViews.get(p.id);
      if (!m) {
        m = makeProjectile(p.kind, p.owner);
        if (p.big) m.scale.setScalar(p.kind === 'missile' ? 1.3 : 2);
        if (p.heavy) m.scale.setScalar(1.55);
        m.userData.last = null;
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
      } else {
        m.rotation.set(t * 9, t * 7, 0);
      }
      // Trails: drop puffs at even spacing along the flight path.
      const last = m.userData.last;
      const pos = m.position;
      if (!last) {
        m.userData.last = pos.clone();
      } else {
        const d = last.distanceTo(pos);
        const step = p.kind === 'missile' ? 0.12 : p.kind === 'railway' ? 0.5 : 0.22;
        const n = Math.min(8, Math.floor(d / step));
        if (n) {
          const dir = pos.clone().sub(last).divideScalar(d);
          for (let k = 0; k < n; k++) {
            last.addScaledVector(dir, step);
            this.effects.trail(p.kind, p.owner, last.x, last.y, last.z);
            if (p.heavy) this.effects.glow(last.x, last.y, last.z, 0.3, 0.35, 0xffb040, 1.4);
          }
        }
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
    this.syncDrift(ui);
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
        const top = this.heightAt(x + 0.5, y + 0.5);
        this.dummy.position.set(x + 0.5, top + 0.05, y + 0.5);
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
      if (ui.powerAim) return;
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

  // In a wind: where the shot now aimed will land, and those in the air.
  syncDrift(ui) {
    const g = this.game;
    if (this.film || g.warning || !g.stormy || g.weapon.homing) {
      this.driftMark.update(null, null, []);
      return;
    }
    const aimed = ui && ui.hasCursor && !ui.powerAim ? g.aimLanding(ui.fx, ui.fy) : null;
    this.driftMark.update(aimed && { x: ui.fx, y: ui.fy }, aimed, g.projectiles.filter((p) => p.owner === 'player' && !p.power && p.t >= 0));
  }

  // ---- event effects -----------------------------------------------------

  handleEvents(events) {
    const fx = this.effects;
    const gy = (x, z) => this.heightAt(x, z);
    for (const e of events) {
      switch (e.type) {
        case 'homeChosen':
          this.focusHome(this.game.keeps[e.keep]);
          break;
        case 'impact':
          fx.impact(e, gy(e.x, e.y));
          fx.seaGlow(e.x, e.y, e.owner === 'player' ? this.game.cfg.weather.night.burst : 2.5, e.owner === 'player' ? this.game.cfg.weather.night.burstSecs : 0.8);
          if (e.power) this.shake = Math.max(this.shake, { railway: 2, boulder: 0.8, creeper: 0.5, bomb: 0.5 }[e.kind] || 0.1);
          if (e.owner === 'player' && (e.kind === 'mortar' || e.kind === 'missile')) this.shake = Math.max(this.shake, 0.25);
          if (e.owner === 'enemy') this.shake = Math.max(this.shake, e.big ? 0.6 : 0.25);
          break;
        case 'lightning':
          this.weather.strike(e.x, e.y);
          fx.lightning(e);
          break;
        case 'wallBroken':
          fx.wallBroken(e.x, e.y, gy(e.x, e.y));
          this.shake = Math.max(this.shake, 0.4);
          break;
        case 'shipHit':
          fx.shipHit(e.x, e.y);
          break;
        case 'sink':
          fx.sink(e.x, e.y);
          break;
        case 'sapperKilled':
          fx.sapperKilled(e.x, e.y, gy(e.x, e.y));
          break;
        case 'fire': {
          const v = this.emplViews.get(e.emplId);
          if (v) v.kick();
          const a = Math.atan2(e.ty - e.y, e.tx - e.x);
          const ax = Math.cos(a);
          const az = Math.sin(a);
          const reach = e.kind === 'mortar' ? 0.3 : e.kind === 'missile' ? 0.5 : 0.95;
          const y = e.kind === 'mortar' ? 1.0 : e.kind === 'missile' ? 1.1 : 0.75;
          fx.muzzle(e.x + ax * reach, y, e.y + az * reach, ax, az, e.kind);
          break;
        }
        case 'power':
          this.letFly(e);
          break;
        case 'scorched':
          fx.scorched(e.x, e.y, gy(e.x, e.y));
          break;
        case 'shipFire': {
          // Enemy guns: a small flash and puff at the ship.
          fx.glow(e.x, 0.3, e.y, 0.7, 0.12, 0xffd9a0, 5);
          fx.seaGlow(e.x, e.y, 2, 0.8);
          fx.smoke(e.x, 0.35, e.y, { count: 3, size: 0.2, grow: 0.9, color: 0x8a867e, alpha: 0.6, life: 1.6, rise: 0.4 });
          break;
        }
        case 'bossFire':
          fx.bossFire(e, this.game.ships.find((s) => s.id === e.id));
          this.shake = Math.max(this.shake, 0.3);
          break;
        case 'bossRam':
          fx.bossRam(e.x, e.y, Math.max(WATER_Y, gy(e.x, e.y)));
          this.shake = Math.max(this.shake, 1);
          break;
        case 'bossWeak':
          fx.bossWeak(e.x, e.y);
          break;
        case 'bossTurret':
        case 'bossStunned':
          fx.explosion(e.x, 0.6, e.y, 1.7);
          fx.debris.spawn(this.game.stage >= 5 ? 'metal' : 'wood', e.x, 0.6, e.y, { count: 14, speed: 4, up: 6, size: 0.18, color: this.game.stage >= 5 ? 0x9a9a9a : 0xb88a5a, life: 3 });
          this.shake = Math.max(this.shake, 0.7);
          break;
        case 'emplHit':
          fx.explosion(e.x, gy(e.x, e.y) + 0.3, e.y, 0.6);
          fx.debris.spawn('wood', e.x, 0.6, e.y, { count: 4, speed: 2.5, up: 3.5, size: 0.12, color: 0xc89a6a });
          break;
        case 'upgrade':
          for (const o of this.game.emplacements) fx.dust(o.x + 1, gy(o.x + 1, o.y + 1) + 0.05, o.y + 1, { count: 6, size: 0.35, color: 0xe8c878, life: 1, speed: 1.5, alpha: 0.5 });
          break;
        case 'emplPlaced':
          fx.dust(e.x, gy(e.x, e.y) + 0.05, e.y, { count: 8, size: 0.4, color: 0xc0b49c, life: 1.2, speed: 1.8, alpha: 0.5 });
          break;
        case 'emplLost':
          fx.emplLost(e.x, e.y, gy(e.x, e.y));
          break;
        case 'keepWrecked':
          fx.keepWrecked(e.x, e.y, gy(e.x, e.y));
          this.shake = 0.8;
          break;
        case 'pieceDropped':
          fx.pieceDropped(e.tiles, gy);
          break;
        case 'stonesCrumbled':
          for (const [x, y] of e.tiles.slice(0, 40)) fx.wallBroken(x + 0.5, y + 0.5, gy(x + 0.5, y + 0.5));
          this.shake = Math.max(this.shake, 0.3);
          break;
        case 'landing':
          fx.landing(e.x + 0.5, e.y + 0.5, gy(e.x + 0.5, e.y + 0.5));
          break;
        default:
          break;
      }
    }
  }

  // A power is let go: jets come in, or guns fire from behind the walls.
  letFly(e) {
    const fx = this.effects;
    const g = this.game;
    this.strike = e;
    if (e.kind === 'airstrike') {
      this.jets.fly(e, g.era.power);
      return;
    }
    const home = g.keeps.find((k) => k.home) || g.keeps[0];
    const [hx, hz] = [home.x + 1, home.y + 1];
    const l = Math.hypot(e.x - hx, e.y - hz) || 1;
    const [ax, az] = [(e.x - hx) / l, (e.y - hz) / l];
    for (const id of e.guns) {
      const v = this.emplViews.get(id);
      if (!v) continue;
      v.kick();
      const p = v.group.position;
      const d = Math.hypot(e.x - p.x, e.y - p.z) || 1;
      fx.muzzle(p.x + (e.x - p.x) / d, 0.75, p.z + (e.y - p.z) / d, (e.x - p.x) / d, (e.y - p.z) / d, 'cannon');
    }
    if (e.kind === 'railway') {
      fx.glow(hx - ax * 6, 2.5, hz - az * 6, 9, 0.4, 0xffd9a0, 7);
      fx.smoke(hx - ax * 8, 2, hz - az * 8, { count: 14, size: 1.2, grow: 4, color: 0xb8b2a8, alpha: 0.7, life: 3.4, rise: 1.4, spread: 1.6, jitter: 1.5 });
      this.shake = Math.max(this.shake, 1);
    } else if (e.kind !== 'chain') {
      fx.dust(hx, 0.3, hz, { count: 12, size: 0.6, speed: 2.4 });
      if (e.kind === 'volley') fx.fire(hx, 1.6, hz, { count: 12, size: 0.45, spread: 0.9, intensity: 4 });
      if (e.kind === 'creeping') fx.smoke(hx, 1.4, hz, { count: 8, size: 0.6, grow: 2.2, color: 0xb0aca4, life: 2.6, rise: 1.2, spread: 0.8 });
    }
  }
}
