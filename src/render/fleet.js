import * as THREE from 'three';
import { MATS, part, boxPart, mat, woodTint, keepApart, mergeByMaterial } from './models.js';
import { qualityId } from './quality.js';
import { turned, rod, blockGeometry, METAL } from './parts.js';
import { troopGeometry, TROOP } from './troops.js';

// Enemy ships, styled by era. The roles (skiff, troop barge, fire galley,
// flagship) stay the same; the era changes the vessel: oared longboats, cogs
// with castles, gun-decked galleons, heavier copper-bottomed warships, steam
// ironclads, and finally steel frigates. Bows face +x; the waterline sits at
// y = WL in model space (the view floats the group just above the water).
//
// Hulls are lofted from curved cross-sections (keel, round bilge, flare or
// tumblehome, sheer that rises toward the ends, raked stem) instead of being
// extruded outlines. Every model is built once per (type, era, armour) and
// cloned, so geometry and materials are shared between ships.

export const WL = -0.05;

const DIMS = {
  skiff: { len: 1.65, w: 0.6, d: 0.32 },
  barge: { len: 1.85, w: 0.9, d: 0.3 },
  galley: { len: 2.1, w: 0.62, d: 0.3 },
  flagship: { len: 3.1, w: 1.1, d: 0.42 },
};

// Per-era look. `family` picks the hull form and rig.
const STYLES = [
  { family: 'longboat', hull: 0x7a4e2c, bottom: 0x3a2e26, sail: 0xf0e4c8, stripe: 0xb0352b, trim: 0x4a321e },
  { family: 'cog', hull: 0x76492a, bottom: 0x3a2e26, sail: 0xf2e8d0, cross: true, trim: 0x45301e },
  { family: 'galleon', hull: 0x6a4227, bottom: 0xcfc6b0, sail: 0xf4ecd8, cross: true, band: 0xd8ac30, trim: 0x38261a, ports: 1 },
  { family: 'galleon', hull: 0x3a3430, bottom: 0xb4693a, copper: true, sail: 0xece6d6, footBand: 0xb0352b, band: 0xe6dcc0, trim: 0x26201c, ports: 2 },
  { family: 'ironclad', hull: 0x34363b, bottom: 0x8a3226, band: 0xb0352b, steel: true },
  { family: 'frigate', hull: 0x8a939a, bottom: 0x8a3226, band: 0xb0352b, steel: true },
];

export function styleFor(stage) {
  return STYLES[Math.min(Math.max(stage, 1), STYLES.length) - 1];
}

// Hull form per family; roles adjust it below.
const FORMS = {
  longboat: { fb: 0.15, sheerBow: 0.2, sheerStern: 0.16, sheerPow: 3, bulwark: 0.06, full: 2.1, stern: 0, flare: 0.3, rakeBow: 0.1, rakeStern: 0.1, draft: 0.12 },
  cog: { fb: 0.21, sheerBow: 0.07, sheerStern: 0.08, sheerPow: 2, bulwark: 0.08, full: 2.4, stern: 0.5, flare: 0.14, rakeBow: 0.1, rakeStern: 0.03, draft: 0.15 },
  galleon: { fb: 0.23, sheerBow: 0.07, sheerStern: 0.17, sheerPow: 2, bulwark: 0.08, full: 2.5, stern: 0.6, flare: -0.12, rakeBow: 0.09, rakeStern: 0.02, draft: 0.16 },
  ironclad: { fb: 0.1, sheerBow: 0.02, sheerStern: 0.01, sheerPow: 2, bulwark: 0.02, full: 3, stern: 0.45, flare: -0.04, rakeBow: -0.05, rakeStern: 0.02, draft: 0.16 },
  frigate: { fb: 0.15, sheerBow: 0.08, sheerStern: 0, sheerPow: 2, bulwark: 0.015, full: 3, stern: 0.75, flare: 0.25, rakeBow: 0.13, rakeStern: 0, draft: 0.14, bowPow: 1.6 },
};

// Detail per graphics tier.
const DETAIL = {
  low: { st: 18, lo: 4, up: 3, wales: 2, rig: true, fine: 1, tube: 3 },
  medium: { st: 22, lo: 6, up: 4, wales: 2, rig: true, fine: 1, tube: 4 },
  high: { st: 30, lo: 8, up: 5, wales: 3, rig: true, fine: 2, tube: 5 },
};

// ---- materials ----------------------------------------------------------

const cache = new Map();
function m(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!cache.has(key)) cache.set(key, mat(color, { surface: 'paint', ...opts }));
  return cache.get(key);
}
const woodM = (color, scale = 3) => m(woodTint(color), { surface: 'wood', scale });
const deckM = (color) => m(woodTint(color), { surface: 'deck', scale: 1.6 });
const clothM = (color) => m(color, { surface: 'cloth', scale: 2.5, side: THREE.DoubleSide });

const FIRE = mat(0xff8a2a, { emissive: 0xff6a10, emissiveIntensity: 5 });
const LAMP = mat(0xffd27a, { emissive: 0xffb040, emissiveIntensity: 3 });
const DARK = mat(0x1d1d20, { surface: 'metal', metalness: 0.5 });
const STEEL = mat(0x5a5e64, { surface: 'metal', metalness: 0.7, roughness: 0.45 });
const PORT = mat(0x120e0c, { roughness: 1 });
const WHITE = mat(0xe8e6e0, { surface: 'plain', roughness: 0.65 });
const GLASS = mat(0x1b2630, { metalness: 0.6, roughness: 0.15 });
// Bridge windows, lit from inside so the steel ships read at dusk.
const LIT = mat(0xffd9a0, { emissive: 0xffb860, emissiveIntensity: 1.1, roughness: 0.3 });
const CRIMSON = 0xb3261e;
const GILT = mat(0xe8b43a, { surface: 'plain', metalness: 0.55, roughness: 0.4, side: THREE.DoubleSide });
const BUFF = mat(0xd9b878, { surface: 'plain', roughness: 0.7 });
const CANVAS = mat(0xb9ad90, { surface: 'cloth', scale: 3 });
const ROPE = new THREE.LineBasicMaterial({ color: 0x2a221c });
const RAIL = new THREE.LineBasicMaterial({ color: 0xcbb486 });
const RAIL_LIGHT = new THREE.LineBasicMaterial({ color: 0x838b91 });

const cyl = (rt, rb, h, seg, material, x, y, z) => part(new THREE.CylinderGeometry(rt, rb, h, seg), material, x, y, z);

// ---- hull loft ------------------------------------------------------------

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Hull form helper: half-beam, sheer and stem rake along t in [0, 1]
// (stern to bow).
export function makeForm(L, W, f) {
  const tb = f.tb ?? 0.5;
  const ts = f.ts ?? 0.3;
  const blunt = f.blunt ?? 0;
  const bowPow = f.bowPow ?? 2;
  const deckY = WL + f.fb - f.bulwark;
  const H = {
    L,
    W,
    f,
    deckY,
    bowU: (t) => (t > tb ? (t - tb) / (1 - tb) : 0),
    sternU: (t) => (t < ts ? (ts - t) / ts : 0),
    halfBeam(t) {
      const bs = 1 - (1 - blunt) * Math.pow(H.bowU(t), bowPow);
      const ss = 1 - (1 - f.stern) * Math.pow(H.sternU(t), 2);
      return (W / 2) * Math.max(0, bs) * Math.max(0, ss);
    },
    rim(t) {
      return WL + f.fb + f.sheerBow * Math.pow(Math.max(0, (t - 0.5) / 0.5), f.sheerPow) + f.sheerStern * Math.pow(Math.max(0, (0.5 - t) / 0.5), f.sheerPow);
    },
    draftAt(t) {
      const full = Math.min(1 - Math.pow(H.bowU(t), 2) * (1 - blunt), 1 - Math.pow(H.sternU(t), 2) * (1 - Math.max(f.stern, 0.3)));
      return f.draft * (0.3 + 0.7 * Math.sqrt(Math.max(0, full)));
    },
    // x of a point at height y on station t, with stem and stern rake.
    x(t, y) {
      const rim = H.rim(t);
      const keel = WL - H.draftAt(t);
      const depth = Math.min(1, Math.max(0, (rim - y) / (rim - keel)));
      const bow = smoothstep(0.7, 1, t);
      const stern = smoothstep(0.25, 0, t);
      return -L / 2 + t * L - f.rakeBow * L * depth * depth * bow + f.rakeStern * L * depth * depth * stern;
    },
    // Outer hull point at height y (at or above the waterline).
    side(t, y) {
      const rim = H.rim(t);
      const fr = Math.min(1, Math.max(0, (y - WL) / (rim - WL)));
      return { x: H.x(t, y), z: H.halfBeam(t) * (1 + f.flare * Math.pow(fr, 1.3)) };
    },
  };
  return H;
}

function withUv(geo) {
  const n = geo.attributes.position.count;
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return geo;
}

function gridGeo(rows, j0, j1, mirror = true) {
  // rows[i][j] = [x, y, z] for the +z side. Builds both sides.
  const pos = [];
  const idx = [];
  const cols = j1 - j0 + 1;
  for (const s of mirror ? [1, -1] : [1]) {
    const base = pos.length / 3;
    for (const row of rows) for (let j = j0; j <= j1; j++) pos.push(row[j][0], row[j][1], row[j][2] * s);
    for (let i = 0; i < rows.length - 1; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = base + i * cols + j;
        const b = a + cols;
        const c = a + 1;
        const d = b + 1;
        if (s > 0) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return withUv(geo);
}

// A flat cap across the hull between the two sides, double faced.
function capGeo(row, j0, j1) {
  const pos = [];
  for (let j = j0; j < j1; j++) {
    const [ax, ay, az] = row[j];
    const [cx, cy, cz] = row[j + 1];
    const quad = [
      [ax, ay, az],
      [ax, ay, -az],
      [cx, cy, cz],
      [cx, cy, -cz],
    ];
    for (const [p, q, r] of [
      [0, 2, 1],
      [1, 2, 3],
      [0, 1, 2],
      [1, 3, 2],
    ])
      pos.push(...quad[p], ...quad[q], ...quad[r]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return withUv(geo);
}

// Lofts the hull: bottom (below the waterline), topsides, the inside of the
// bulwarks, the deck, and transom/bow caps. Returns geometries by role.
export function loftHull(H, det) {
  const { f } = H;
  const lo = det.lo;
  const up = det.up;
  const rows = [];
  for (let i = 0; i <= det.st; i++) {
    const t = i / det.st;
    const b = H.halfBeam(t);
    const d = H.draftAt(t);
    const rim = H.rim(t);
    const n = 2 / f.full;
    const row = [];
    for (let j = 0; j <= lo; j++) {
      const th = (Math.PI / 2) * (1 - j / lo);
      const y = WL - d * Math.pow(Math.sin(th), n);
      row.push([H.x(t, y), y, b * Math.pow(Math.cos(th), n)]);
    }
    for (let k = 1; k <= up; k++) {
      const y = WL + (k / up) * (rim - WL);
      const s = H.side(t, y);
      row.push([s.x, y, s.z]);
    }
    const zr = row[row.length - 1][2];
    const th = Math.min(0.022, zr * 0.5);
    const xr = row[row.length - 1][0];
    row.push([xr, rim, Math.max(0, zr - th)]);
    const sd = H.side(t, H.deckY);
    row.push([sd.x, H.deckY, Math.max(0, sd.z - th)]);
    rows.push(row);
  }
  const P = lo + up + 2;
  const out = {
    bottom: gridGeo(rows, 0, lo),
    topsides: gridGeo(rows, lo, lo + up),
    inner: gridGeo(rows, lo + up, P),
  };
  // Deck: across the inner deck edge of every station.
  const deckRows = rows.map((r) => [r[P], [r[P][0], r[P][1], 0]]);
  out.deck = gridGeo(deckRows, 0, 1);
  const caps = [];
  if (f.stern > 0.05) caps.push(capGeo(rows[0], 0, lo + up));
  if ((f.blunt ?? 0) > 0.05) caps.push(capGeo(rows[rows.length - 1], 0, lo + up));
  out.caps = caps;
  out.rows = rows;
  return out;
}

// A rub rail (wale) along the hull at fraction fr of the freeboard.
function wale(H, det, fr, r, material, side = 1, t0 = 0, t1 = 1) {
  const pts = [];
  const n = Math.max(8, Math.round(det.st * (t1 - t0)));
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    const y = WL + fr * (H.rim(t) - WL);
    const s = H.side(t, y);
    pts.push(new THREE.Vector3(s.x, y, side * (s.z + r * 0.6)));
  }
  const geo = withUv(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, r, det.tube, false));
  return part(geo, material);
}

// ---- sails and rigging --------------------------------------------------

// A bellied square sail patch in the yz plane, bulging toward +x. u spans the
// width (z), v the height (y); u0..u1 / v0..v1 cut out a stripe or emblem.
function sailGeo(w, h, bulge, u0 = 0, u1 = 1, v0 = 0, v1 = 1, segs = 6, lift = 0) {
  const nu = Math.max(2, Math.round(segs * (u1 - u0)));
  const nv = Math.max(2, Math.round(segs * (v1 - v0)));
  const pos = [];
  const idx = [];
  for (let a = 0; a <= nv; a++) {
    const v = v0 + ((v1 - v0) * a) / nv;
    for (let b = 0; b <= nu; b++) {
      const u = u0 + ((u1 - u0) * b) / nu;
      const cu = 1 - (2 * u - 1) ** 2;
      const cv = 1 - 0.55 * (2 * v - 1) ** 2;
      pos.push(bulge * cu * cv * (1.1 - 0.3 * v) + lift, (v - 0.5) * h, (u - 0.5) * w * (1 - 0.08 * (1 - v)));
    }
  }
  for (let a = 0; a < nv; a++) {
    for (let b = 0; b < nu; b++) {
      const i = a * (nu + 1) + b;
      idx.push(i, i + 1, i + nu + 1, i + 1, i + nu + 2, i + nu + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return withUv(geo);
}

// A rayed sun laid onto a sail made by sailGeo, following its belly.
function sunGeo(w, h, bulge, radius) {
  const pos = [];
  const at = (a, r) => {
    const z = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    const u = z / w + 0.5;
    const v = y / h + 0.5;
    return [bulge * (1 - (2 * u - 1) ** 2) * (1 - 0.55 * (2 * v - 1) ** 2) * (1.1 - 0.3 * v) + 0.006, y, z];
  };
  const n = 24;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const b = ((k + 1) / n) * Math.PI * 2;
    pos.push(...at(0, 0), ...at(a, radius * 0.55), ...at(b, radius * 0.55));
    if (k % 2 === 0) pos.push(...at(a, radius * 0.62), ...at((a + b) / 2, radius), ...at(b, radius * 0.62));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return withUv(geo);
}

// Adds a mast with yards and square sails. Sails go in their own group so
// they can billow. Returns the mast-top position for rigging.
function mast(ctx, x, height, opts = {}) {
  const { g, st, det, scale } = ctx;
  const deck = ctx.H.deckY;
  const r = 0.03 * scale;
  g.add(cyl(r * 0.75, r, height, det.fine ? 8 : 6, ctx.spar, x, deck + height / 2, 0));
  const sails = new THREE.Group();
  sails.name = 'sails';
  sails.position.set(x + r, 0, 0);
  // Yards braced round a little, as when reaching across the wind.
  sails.rotation.y = opts.brace ?? 0.35;
  const tiers = opts.tiers ?? 1;
  const boss = ctx.type === 'flagship';
  const sailMat = clothM(boss ? CRIMSON : st.sail);
  let y0 = deck + height * 0.28;
  const span = (height * 0.68) / tiers;
  for (let k = 0; k < tiers; k++) {
    const w = (opts.width ?? 0.62) * scale * (1 - k * 0.22);
    const h = span * (k === 0 ? 1.02 : 0.95);
    const yc = y0 + h / 2;
    const segs = det.fine ? 8 : 5;
    const bulge = 0.19 * scale * (1 - k * 0.2);
    // Yard on top of each sail.
    const yard = cyl(r * 0.55, r * 0.55, w * 1.12, 6, ctx.spar, x + r * 1.5, yc + h / 2, 0);
    yard.rotation.x = Math.PI / 2;
    g.add(yard);
    if (st.stripe && k === 0) {
      const n = 5;
      for (let s = 0; s < n; s++) {
        const p = part(sailGeo(w, h, bulge, s / n, (s + 1) / n, 0, 1, segs), s % 2 ? clothM(boss ? 0x8a1f1a : st.stripe) : sailMat, 0, yc, 0);
        sails.add(p);
      }
    } else {
      sails.add(part(sailGeo(w, h, bulge, 0, 1, 0, 1, segs), sailMat, 0, yc, 0));
    }
    if (boss && k === 0 && !opts.plain) {
      sails.add(part(sunGeo(w, h, bulge, Math.min(w, h) * 0.3), GILT, 0, yc, 0));
    } else if (st.cross && k === 0 && !opts.plain) {
      const cm = clothM(0xa8322a);
      sails.add(part(sailGeo(w, h, bulge, 0.43, 0.57, 0.12, 0.92, segs, 0.004), cm, 0, yc, 0));
      sails.add(part(sailGeo(w, h, bulge, 0.18, 0.82, 0.56, 0.7, segs, 0.005), cm, 0, yc, 0));
    }
    if (st.footBand && k === 0 && !boss) sails.add(part(sailGeo(w, h, bulge, 0, 1, 0.04, 0.16, segs, 0.004), clothM(st.footBand), 0, yc, 0));
    y0 += h * 1.02;
  }
  g.add(sails);
  ctx.sails.push(sails);
  // Fighting top on taller masts.
  if (opts.top) g.add(cyl(0.09 * scale, 0.07 * scale, 0.06, det.fine ? 10 : 6, ctx.spar, x, deck + height * 0.72, 0));
  const top = new THREE.Vector3(x, deck + height, 0);
  ctx.mastTops.push(top);
  return top;
}

function flag(ctx, x, y, color, w = 0.22, h = 0.12) {
  const geo = new THREE.PlaneGeometry(w, h);
  geo.translate(w / 2, 0, 0);
  const p = part(withUv(geo), clothM(color), x, y, 0);
  p.rotation.y = Math.PI;
  return p;
}

function rigging(ctx) {
  if (!ctx.det.rig || !ctx.mastTops.length) return;
  const { H } = ctx;
  const pts = [];
  const tops = ctx.mastTops;
  for (const top of tops) {
    const t = (top.x + H.L / 2) / H.L;
    for (const dx of [-0.12, 0, 0.12]) {
      const tt = Math.min(0.97, Math.max(0.03, t + dx / H.L));
      const y = H.rim(tt);
      const s = H.side(tt, y);
      for (const side of [-1, 1]) pts.push(top.x, top.y * 0.92 + H.deckY * 0.08, 0, s.x, y, side * s.z);
    }
  }
  // Stays: bow to fore top, between tops, aft top to stern.
  const bow = new THREE.Vector3(H.x(1, H.rim(1)) + (ctx.bowsprit ?? 0), H.rim(1) + (ctx.bowspritRise ?? 0), 0);
  const chain = [bow, ...[...tops].sort((a, b) => b.x - a.x)];
  for (let k = 0; k < chain.length - 1; k++) pts.push(chain[k].x, chain[k].y, 0, chain[k + 1].x, chain[k + 1].y, 0);
  const last = chain[chain.length - 1];
  pts.push(last.x, last.y, 0, H.x(0, H.rim(0)), H.rim(0), 0);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const lines = new THREE.LineSegments(geo, ROPE);
  lines.name = 'rigging';
  ctx.g.add(lines);
}

// ---- oars (one mesh, rowed with morph targets) ---------------------------

function oarBank(ctx, n, t0, t1, len) {
  const { H } = ctx;
  const shaft = new THREE.BoxGeometry(len, 0.022, 0.022);
  shaft.translate(len / 2 - 0.12, 0, 0);
  const blade = new THREE.BoxGeometry(0.12, 0.008, 0.06);
  blade.translate(len - 0.16, 0, 0);
  const states = [
    { sweep: -0.38, dip: 0.5 },
    { sweep: 0.38, dip: 0.5 },
    { sweep: -0.38, dip: 0.15 },
  ];
  const sets = states.map(() => []);
  const tmp = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  for (let k = 0; k < n; k++) {
    const t = t0 + ((t1 - t0) * k) / (n - 1);
    const y = H.rim(t) - 0.02;
    const s = H.side(t, y);
    for (const side of [-1, 1]) {
      states.forEach((stt, i) => {
        // Oar points out (+z or -z), dips its blade, sweeps fore and aft.
        e.set(0, 0, 0);
        const yaw = side > 0 ? -Math.PI / 2 + stt.sweep : Math.PI / 2 - stt.sweep;
        e.set(0, yaw, -stt.dip, 'YXZ');
        q.setFromEuler(e);
        tmp.compose(new THREE.Vector3(s.x, y, side * s.z), q, one);
        for (const geo of [shaft, blade]) sets[i].push(...geo.clone().applyMatrix4(tmp).toNonIndexed().attributes.position.array);
      });
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(sets[0], 3));
  geo.computeVertexNormals();
  geo.morphAttributes.position = [new THREE.Float32BufferAttribute(sets[1], 3), new THREE.Float32BufferAttribute(sets[2], 3)];
  withUv(geo);
  const mesh = keepApart(part(geo, ctx.spar));
  mesh.name = 'oars';
  ctx.g.add(mesh);
}

// ---- hull and fittings ---------------------------------------------------

function buildHull(ctx) {
  const { g, H, det, st } = ctx;
  const parts = loftHull(H, det);
  const hullMat = st.steel ? m(st.hull, { surface: 'plates', metalness: 0.15, roughness: 0.55 }) : woodM(st.hull);
  const bottomMat = st.copper ? m(st.bottom, { surface: 'metal', metalness: 0.8, roughness: 0.45 }) : m(st.bottom, { roughness: 0.8 });
  const deckMat = st.steel ? ctx.family === 'frigate' ? m(0x5f676d, { surface: 'paint', roughness: 1 }) : deckM(0xa88658) : deckM(0xb8925f);
  const innerMat = st.steel ? hullMat : woodM(0xa47c50);
  g.add(part(parts.bottom, bottomMat));
  g.add(part(parts.topsides, hullMat));
  g.add(part(parts.inner, innerMat));
  g.add(part(parts.deck, deckMat));
  for (const c of parts.caps) g.add(part(c, hullMat));
  ctx.hullMat = hullMat;
  ctx.deckMat = deckMat;

  // Wales / rub rails, a painted band, and a cap rail along the rim.
  const trim = st.steel ? DARK : woodM(st.trim ?? 0x3a2818);
  ctx.trim = trim;
  const r = 0.013 * Math.max(1, ctx.scale * 0.8);
  if (!st.steel) {
    const levels = [0.97, 0.55, 0.25].slice(0, det.wales);
    for (const fr of levels) for (const s of [-1, 1]) g.add(wale(H, det, fr, fr > 0.9 ? r * 1.2 : r, trim, s));
    if (st.band) for (const s of [-1, 1]) g.add(wale(H, det, 0.72, r * 0.9, m(st.band), s, 0.08, 0.92));
  } else {
    // Boot-topping stripe at the waterline and a deck-edge line.
    for (const s of [-1, 1]) {
      g.add(wale(H, det, 0.03, 0.008, DARK, s));
      g.add(wale(H, det, 0.99, 0.01, ctx.family === 'frigate' ? m(0x6a7178) : DARK, s));
    }
  }
}

function gunports(ctx, rows, n, t0 = 0.22, t1 = 0.78) {
  const { g, H, det } = ctx;
  const lid = m(0x8a2a20, { roughness: 0.7 });
  for (let row = 0; row < rows; row++) {
    const fr = rows === 1 ? 0.58 : 0.38 + row * 0.34;
    for (let k = 0; k < n; k++) {
      const t = t0 + ((t1 - t0) * k) / Math.max(1, n - 1) + (row % 2 ? 0.02 : 0);
      const y = WL + fr * (H.rim(t) - WL);
      const s = H.side(t, y);
      const sz = 0.055 * ctx.scale;
      for (const side of [-1, 1]) {
        g.add(boxPart(sz, sz * 0.85, 0.02, PORT, s.x, y, side * (s.z + 0.004)));
        if (det.fine) {
          const l = boxPart(sz * 1.15, sz * 0.9, 0.012, lid, s.x, y + sz * 0.72, side * (s.z + 0.02));
          l.rotation.x = side * 0.9;
          g.add(l);
          if (det.fine > 1) {
            const barrel = cyl(0.011, 0.014, 0.06, 6, MATS.iron, s.x, y - 0.005, side * (s.z + 0.025));
            barrel.rotation.x = Math.PI / 2;
            g.add(barrel);
          }
        }
      }
    }
  }
}

// Castle: a raised box with crenellations, fore or aft.
function castle(ctx, t0, t1, h) {
  const { g, H } = ctx;
  const x0 = H.x(t0, H.rim(t0));
  const x1 = H.x(t1, H.rim(t1));
  const tm = (t0 + t1) / 2;
  const w = H.side(tm, H.rim(tm)).z * 1.85;
  const base = Math.max(H.rim(t0), H.rim(t1)) - 0.02;
  const len = Math.abs(x1 - x0);
  const cx = (x0 + x1) / 2;
  g.add(boxPart(len, h + (base - H.deckY), w, ctx.hullMat, cx, (H.deckY + base + h) / 2, 0));
  const top = base + h;
  const merlon = 0.045;
  const nx = Math.max(2, Math.round(len / 0.1));
  for (let k = 0; k < nx; k++) {
    const x = cx - len / 2 + merlon / 2 + ((len - merlon) * k) / (nx - 1);
    for (const s of [-1, 1]) g.add(boxPart(merlon, 0.05, 0.03, ctx.trim, x, top + 0.025, s * (w / 2 - 0.015)));
  }
  const nz = Math.max(2, Math.round(w / 0.1));
  for (let k = 0; k < nz; k++) {
    const z = -w / 2 + merlon / 2 + ((w - merlon) * k) / (nz - 1);
    for (const s of [-1, 1]) g.add(boxPart(0.03, 0.05, merlon, ctx.trim, cx + s * (len / 2 - 0.015), top + 0.025, z));
  }
  return { top, cx, len, w };
}

// Raised quarterdeck with stern windows and lanterns (galleons).
function sternCastle(ctx, lanterns) {
  const { g, H, det } = ctx;
  const tEnd = 0.24;
  const xs = H.x(0, H.rim(0));
  const xe = H.x(tEnd, H.rim(tEnd));
  const top = H.rim(0) + 0.06 * ctx.scale;
  const w = H.side(0.1, H.rim(0.1)).z * 1.8;
  g.add(boxPart(xe - xs, top - H.deckY, w, ctx.hullMat, (xs + xe) / 2, (top + H.deckY) / 2, 0));
  g.add(boxPart(xe - xs + 0.02, 0.025, w + 0.02, ctx.trim, (xs + xe) / 2, top, 0));
  // Gallery windows across the transom.
  const nw = det.fine ? 4 : 3;
  for (let k = 0; k < nw; k++) {
    const z = (k / (nw - 1) - 0.5) * w * 0.7;
    g.add(boxPart(0.02, 0.045 * ctx.scale, 0.05, LAMP, xs - 0.008, top - 0.07 * ctx.scale, z));
  }
  g.add(boxPart(0.03, 0.02, w * 0.85, ctx.trim, xs - 0.01, top - 0.035 * ctx.scale, 0));
  // Gallery: a balcony with a gilded rail, and carved corner posts.
  const sc = ctx.scale;
  g.add(boxPart(0.06 * sc, 0.018, w * 0.96, ctx.trim, xs - 0.03 * sc, top - 0.115 * sc, 0));
  g.add(boxPart(0.014, 0.014, w * 0.96, GILT, xs - 0.055 * sc, top - 0.082 * sc, 0));
  for (const z of [-0.5, -0.25, 0, 0.25, 0.5]) g.add(boxPart(0.012, 0.035 * sc, 0.012, GILT, xs - 0.055 * sc, top - 0.1 * sc, z * w * 0.92));
  for (const z of [-0.5, 0.5]) g.add(boxPart(0.03, top - H.deckY + 0.05 * sc, 0.03, GILT, xs + 0.004, (top + H.deckY) / 2 + 0.02 * sc, z * w));
  // Rail around the quarterdeck.
  for (const z of [-0.5, 0.5]) {
    g.add(boxPart(xe - xs, 0.016, 0.016, ctx.trim, (xs + xe) / 2, top + 0.07 * sc, z * w));
    for (let k = 0; k <= 5; k++) g.add(boxPart(0.012, 0.07 * sc, 0.012, GILT, xs + ((xe - xs) * k) / 5, top + 0.035 * sc, z * w));
  }
  g.add(boxPart(0.016, 0.016, w, ctx.trim, xs, top + 0.07 * sc, 0));
  if (lanterns) {
    for (const z of [-w * 0.32, 0, w * 0.32]) {
      g.add(cyl(0.006, 0.006, 0.1, 4, DARK, xs - 0.02, top + 0.05, z));
      g.add(part(new THREE.SphereGeometry(0.03, 8, 6), LAMP, xs - 0.02, top + 0.12, z));
    }
  }
  return top;
}

// Carved posts that curl up at bow and stern (longboats).
function postCurl(ctx, bow) {
  const { H, det } = ctx;
  const t = bow ? 1 : 0;
  const x0 = H.x(t, H.rim(t));
  const y0 = H.rim(t);
  const dir = bow ? 1 : -1;
  const s = ctx.scale;
  const pts = [
    new THREE.Vector3(x0 - dir * 0.06, y0 - 0.12, 0),
    new THREE.Vector3(x0, y0, 0),
    new THREE.Vector3(x0 + dir * 0.05 * s, y0 + 0.12 * s, 0),
    new THREE.Vector3(x0 + dir * 0.02 * s, y0 + 0.22 * s, 0),
    new THREE.Vector3(x0 - dir * 0.04 * s, y0 + 0.24 * s, 0),
    new THREE.Vector3(x0 - dir * 0.06 * s, y0 + 0.19 * s, 0),
  ];
  const geo = withUv(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), det.fine ? 16 : 8, 0.022 * s, det.tube, false));
  ctx.g.add(part(geo, ctx.trim));
}

// The longboat flagship's prow: a gilded dragon rearing over the bow.
function dragonHead(ctx) {
  const { H, g, scale: s } = ctx;
  const x = H.x(1, H.rim(1));
  const y = H.rim(1);
  const neck = [[-0.05, -0.1], [0.02, 0.06], [0.03, 0.22], [0.0, 0.34], [0.05, 0.42]].map(([a, b]) => new THREE.Vector3(x + a * s, y + b * s, 0));
  g.add(part(withUv(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(neck), 14, 0.038 * s, 8, false)), woodM(0x9a6236)));
  for (let k = 0; k < 5; k++) {
    const p = new THREE.CatmullRomCurve3(neck).getPoint(0.25 + k * 0.15);
    g.add(part(new THREE.ConeGeometry(0.022 * s, 0.07 * s, 4).rotateZ(1.3), GILT, p.x - 0.045 * s, p.y, 0));
  }
  const hx = x + 0.1 * s;
  const hy = y + 0.44 * s;
  const at = (geo, m, a, b, c, rz = 0) => {
    const q = part(geo, m, hx + a * s, hy + b * s, c * s);
    q.rotation.z = rz;
    g.add(q);
  };
  at(new THREE.SphereGeometry(0.06 * s, 10, 7), GILT, -0.02, 0, 0);
  at(new THREE.ConeGeometry(0.045 * s, 0.17 * s, 6).rotateZ(-Math.PI / 2), GILT, 0.09, 0.015, 0, -0.1);
  at(new THREE.ConeGeometry(0.03 * s, 0.12 * s, 6).rotateZ(-Math.PI / 2), GILT, 0.06, -0.045, 0, -0.45);
  for (const z of [-1, 1]) {
    at(new THREE.ConeGeometry(0.016 * s, 0.13 * s, 5), GILT, -0.07, 0.07, z * 0.035, 0.75);
    at(new THREE.SphereGeometry(0.013 * s, 6, 5), FIRE, 0.025, 0.028, z * 0.045);
  }
}

// Round shields along the rail (longboats).
function shields(ctx, n) {
  const { H, g } = ctx;
  const colors = [0xa8322a, 0xd9ccb0, 0x2b2420];
  for (let k = 0; k < n; k++) {
    const t = 0.25 + (0.5 * k) / (n - 1);
    const y = H.rim(t) - 0.035;
    const s = H.side(t, y);
    for (const side of [-1, 1]) {
      const sh = part(new THREE.CylinderGeometry(0.045, 0.045, 0.012, ctx.det.fine ? 10 : 6), m(colors[(k + (side > 0 ? 0 : 1)) % 3], { roughness: 0.7 }), s.x, y, side * (s.z + 0.012));
      sh.rotation.x = Math.PI / 2;
      g.add(sh);
      if (ctx.det.fine) g.add(part(new THREE.SphereGeometry(0.012, 6, 4), MATS.iron, s.x, y, side * (s.z + 0.02)));
    }
  }
}

// A sloped-sided block, extruded along x (stealth superstructure, casemate).
function slab(len, w, h, inset, material, x, y, z = 0) {
  const shape = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(w / 2 - inset, h), new THREE.Vector2(-w / 2 + inset, h)]);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false });
  geo.translate(0, 0, -len / 2);
  geo.rotateY(Math.PI / 2);
  // Rotating maps shape x to -z; that is symmetric, so nothing else changes.
  return part(withUv(geo), material, x, y, z);
}

// A gun turret on a barbette: rounded, sloped front, barrels with open bores.
export function turret(ctx, x, y, s, material, twin = false, dir = 1) {
  const t = new THREE.Group();
  t.position.set(x, y, 0);
  t.rotation.y = dir > 0 ? 0 : Math.PI;
  ctx.g.add(t);
  t.add(cyl(0.125 * s, 0.13 * s, 0.035 * s, 16, material, 0, 0.017 * s, 0));
  const out = [[-0.13, -0.075], [0.04, -0.105], [0.13, -0.05], [0.13, 0.05], [0.04, 0.105], [-0.13, 0.075]];
  const shape = new THREE.Shape(out.map(([a, b]) => new THREE.Vector2(a * s, b * s)));
  const house = new THREE.ExtrudeGeometry(shape, { depth: 0.055 * s, bevelEnabled: true, bevelThickness: 0.016 * s, bevelSize: 0.016 * s, bevelSegments: 2 }).rotateX(-Math.PI / 2);
  t.add(part(house, material, 0, 0.045 * s, 0));
  t.add(cyl(0.022 * s, 0.024 * s, 0.025 * s, 8, material, -0.05 * s, 0.125 * s, 0.03 * s));
  for (const z of twin ? [-0.036, 0.036] : [0]) {
    const b = new THREE.Group();
    b.position.set(0.1 * s, 0.082 * s, z * s);
    b.rotation.z = 0.1;
    t.add(b);
    turned(b, [[0, 0.024], [0.1, 0.021], [0.1, 0.021], [0.1, 0.016], [0.1, 0.016], [0.29, 0.013], [0.29, 0.018], [0.32, 0.018], [0.32, 0.018], [0.32, 0.008]].map(([a, c]) => [a * s, c * s]), DARK, 0, 0, 0, 8);
  }
  return t;
}

// ---- steel ship fittings ---------------------------------------------------

const block = (g, w, h, d, material, x, y, z) => g.add(part(blockGeometry(w, h, d, Math.min(w, h, d) * 0.1), material, x, y + h / 2, z));

// Guard rails along both deck edges: posts and two wires, drawn as lines.
function railing(ctx, t0 = 0.04, t1 = 0.96) {
  const { H } = ctx;
  const pts = [];
  const n = 16;
  const hgt = 0.055 * Math.max(1, ctx.scale * 0.8);
  for (const side of [-1, 1]) {
    let last = null;
    for (let k = 0; k <= n; k++) {
      const t = t0 + ((t1 - t0) * k) / n;
      const y = H.rim(t);
      const p = H.side(t, y);
      const z = side * Math.max(0, p.z - 0.012);
      pts.push(p.x, y, z, p.x, y + hgt, z);
      if (last) for (const f of [0.5, 1]) pts.push(last[0], last[1] + hgt * f, last[2], p.x, y + hgt * f, z);
      last = [p.x, y, z];
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  ctx.g.add(new THREE.LineSegments(geo, ctx.family === 'frigate' ? RAIL_LIGHT : RAIL));
}

function lifeboat(g, x, y, z, s) {
  const hull = new THREE.SphereGeometry(0.05 * s, 10, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.9, 1, 0.75);
  g.add(part(hull, WHITE, x, y + 0.055 * s, z));
  g.add(part(new THREE.SphereGeometry(0.048 * s, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.85, 0.45, 0.72), CANVAS, x, y + 0.055 * s, z));
  for (const e of [-0.06, 0.06]) rod(g, [x + e * s, y - 0.01, z * 0.86], [x + e * s, y + 0.1 * s, z], 0.005 * s, DARK, 4);
}

function vent(g, x, y, z, s, material) {
  g.add(cyl(0.012 * s, 0.012 * s, 0.07 * s, 7, material, x, y + 0.035 * s, z));
  g.add(part(new THREE.SphereGeometry(0.022 * s, 8, 6), material, x + 0.006 * s, y + 0.075 * s, z));
  g.add(part(new THREE.CircleGeometry(0.015 * s, 8).rotateY(Math.PI / 2), PORT, x + 0.0285 * s, y + 0.077 * s, z));
}

function funnel(ctx, x, y, h, r, rake = 0.1) {
  const f = new THREE.Group();
  f.position.set(x, y, 0);
  f.rotation.z = rake;
  ctx.g.add(f);
  const up = (pts, material, seg = 16) => f.add(part(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a * r, b * h)), seg).scale(1.25, 1, 1), material));
  up([[1.15, 0], [1.15, 0.05], [1, 0.08], [1, 0.74], [1, 0.74]], BUFF);
  up([[1.03, 0.6], [1.03, 0.7]], m(ctx.st.band));
  up([[1.01, 0.74], [1.01, 0.96], [1.1, 0.97], [1.1, 1], [0.86, 1], [0.86, 1], [0.8, 0.8], [0, 0.8]], DARK);
  rod(f, [r * 1.5, 0, 0], [r * 1.5, h * 0.95, 0], 0.006, DARK, 5); // steam pipe
  ctx.smoke.push(new THREE.Vector3(x - Math.sin(rake) * h, y + h + 0.04, 0));
}

function poleMast(ctx, x, h, tops = 1) {
  const { g, H, scale: s } = ctx;
  const y = H.deckY;
  g.add(cyl(0.011 * s, 0.02 * s, h, 7, BUFF, x, y + h / 2, 0));
  for (let k = 0; k < tops; k++) {
    g.add(cyl(0.055 * s, 0.04 * s, 0.045 * s, 10, BUFF, x, y + h * (0.6 + k * 0.2), 0));
    g.add(cyl(0.057 * s, 0.057 * s, 0.008 * s, 10, DARK, x, y + h * (0.6 + k * 0.2) + 0.026 * s, 0));
  }
  rod(g, [x, y + h * 0.88, -0.16 * s], [x, y + h * 0.88, 0.16 * s], 0.006 * s, DARK, 5);
  ctx.mastTops.push(new THREE.Vector3(x, y + h, 0));
}

// Steam ironclad: black hull, buff upperworks, turrets fore and aft.
function ironclad(ctx, L, W) {
  const { g, H, scale: s, type } = ctx;
  const deck = H.deckY;
  const big = type === 'flagship';
  const plank = woodM(0xb08a5c, 2.4);
  if (type === 'barge') {
    block(g, 0.3, 0.18, W * 0.5, BUFF, -L * 0.33, deck, 0);
    block(g, 0.34, 0.022, W * 0.56, DARK, -L * 0.33, deck + 0.18, 0);
    g.add(boxPart(0.012, 0.04, W * 0.38, LIT, -L * 0.33 + 0.152, deck + 0.125, 0));
    funnel(ctx, -L * 0.42, deck + 0.16, 0.34, 0.05, 0.05);
    for (const z of [-1, 1]) for (const t of [0.3, 0.45, 0.6]) {
      const p = H.side(t, H.rim(t) - 0.05);
      g.add(part(new THREE.TorusGeometry(0.035, 0.013, 5, 10), DARK, p.x, H.rim(t) - 0.05, z * (p.z + 0.012)));
    }
    railing(ctx, 0.05, 0.3);
    return;
  }
  // Superstructure in two decks with planked tops.
  const len = L * 0.4;
  const cx = -L * 0.03;
  block(g, len, 0.12 * s, W * 0.6, BUFF, cx, deck, 0);
  block(g, len + 0.03, 0.014 * s, W * 0.66, plank, cx, deck + 0.12 * s, 0);
  const y1 = deck + 0.134 * s;
  // Casemate guns poking out of the sides.
  const n = big ? 4 : 2;
  for (let k = 0; k < n; k++) {
    const x = cx - len / 2 + (len * (k + 0.5)) / n;
    for (const z of [-1, 1]) {
      g.add(cyl(0.04 * s, 0.04 * s, 0.09 * s, 12, BUFF, x, deck + 0.06 * s, z * W * 0.3));
      rod(g, [x, deck + 0.065 * s, z * W * 0.3], [x + 0.09 * s, deck + 0.075 * s, z * (W * 0.3 + 0.1 * s)], 0.011 * s, DARK, 6);
    }
  }
  // Bridge with a wheelhouse, wings and windows all round.
  const bx = cx + len * 0.34;
  block(g, 0.17 * s, 0.09 * s, W * 0.36, BUFF, bx, y1, 0);
  block(g, 0.12 * s, 0.014 * s, W * 0.74, plank, bx, y1 + 0.09 * s, 0);
  block(g, 0.11 * s, 0.075 * s, W * 0.28, WHITE, bx, y1 + 0.104 * s, 0);
  g.add(boxPart(0.114 * s, 0.028 * s, W * 0.285, LIT, bx, y1 + 0.152 * s, 0));
  block(g, 0.14 * s, 0.012 * s, W * 0.32, DARK, bx, y1 + 0.179 * s, 0);
  const funnels = big ? 2 : 1;
  for (let k = 0; k < funnels; k++) funnel(ctx, cx + (big ? 0.1 - k * 0.36 : -0.04) * s * 0.8, y1, 0.4 * s, 0.062 * s);
  for (const z of [-1, 1]) {
    for (let k = 0; k < (big ? 3 : 1); k++) lifeboat(g, cx - len * 0.36 + k * 0.17 * s, y1, z * W * 0.33, s * 0.95);
    vent(g, cx + len * 0.14, y1, z * W * 0.17, s, BUFF);
    vent(g, cx - len * 0.12, y1, z * W * 0.2, s, BUFF);
  }
  poleMast(ctx, L * 0.13, 0.88 * s, big ? 2 : 1);
  if (big) poleMast(ctx, -L * 0.27, 0.72 * s, 1);
  g.add(flag(ctx, L * 0.13, deck + 0.88 * s + 0.03, 0xb0352b, 0.18 * s, 0.1 * s));
  // The flagship's turrets move, so they are fitted apart (bosses.js).
  if (type === 'skiff') turret(ctx, -L * 0.33, deck, s * 0.8, BUFF, false, -1);
  // Anchor and capstan on the foredeck, portholes along the hull.
  g.add(cyl(0.022 * s, 0.028 * s, 0.045 * s, 8, DARK, L * 0.38, deck + 0.022 * s, 0));
  for (let k = 0; k < 9; k++) {
    const t = 0.16 + k * 0.085;
    const y = WL + 0.62 * (H.rim(t) - WL);
    const p = H.side(t, y);
    for (const z of [-1, 1]) g.add(part(new THREE.CylinderGeometry(0.011 * s, 0.011 * s, 0.008, 8).rotateX(Math.PI / 2), METAL.brass, p.x, y, z * (p.z + 0.003)));
  }
  railing(ctx);
}

// Missile-age warship: clean sloped decks bristling with sensors.
function frigate(ctx, L, W) {
  const { g, H, scale: s, type } = ctx;
  const deck = H.deckY;
  const grey = m(0x9aa3aa, { surface: 'plain', roughness: 0.6 });
  const greyD = m(0x727a81, { surface: 'plain', roughness: 0.65 });
  const red = m(0xb0352b, { surface: 'plain' });
  if (type === 'barge') {
    // Landing craft: wheelhouse aft, ribbed sides, roof lamps.
    g.add(slab(0.32, W * 0.52, 0.2, 0.03, grey, -L * 0.35, deck));
    g.add(boxPart(0.014, 0.045, W * 0.36, LIT, -L * 0.35 + 0.155, deck + 0.145, 0));
    for (const z of [-1, 1]) {
      g.add(boxPart(0.2, 0.045, 0.014, LIT, -L * 0.35, deck + 0.145, z * (W * 0.26 - 0.016)));
      for (let k = 0; k < 7; k++) {
        const t = 0.32 + k * 0.09;
        const p = H.side(t, H.rim(t));
        g.add(boxPart(0.018, H.rim(t) - WL, 0.022, greyD, p.x, (H.rim(t) + WL) / 2, z * (p.z + 0.006)));
      }
    }
    rod(g, [-L * 0.4, deck + 0.2, 0], [-L * 0.4, deck + 0.46, 0], 0.01, DARK, 6);
    g.add(boxPart(0.02, 0.03, 0.14, WHITE, -L * 0.4, deck + 0.38, 0));
    ctx.smoke.push(new THREE.Vector3(-L * 0.45, deck + 0.24, 0));
    railing(ctx, 0.05, 0.28);
    return;
  }
  const big = type === 'flagship';
  // Bridge block, stepped back, with a band of windows.
  const bx = L * 0.045;
  g.add(slab(L * 0.24, W * 0.78, 0.15 * s, 0.035 * s, grey, bx, deck));
  g.add(slab(L * 0.17, W * 0.64, 0.11 * s, 0.03 * s, grey, bx - L * 0.01, deck + 0.15 * s));
  const front = bx - L * 0.01 + L * 0.085;
  g.add(boxPart(0.012, 0.036 * s, W * 0.5, LIT, front + 0.002, deck + 0.215 * s, 0));
  for (const z of [-1, 1]) {
    const w = boxPart(L * 0.09, 0.036 * s, 0.01, LIT, front - L * 0.05, deck + 0.215 * s, z * (W * 0.32 - 0.0165 * s));
    w.rotation.x = z * -0.27;
    g.add(w);
    // Bridge wings.
    block(g, 0.06 * s, 0.014 * s, 0.1 * s, greyD, front - 0.05 * s, deck + 0.185 * s, z * W * 0.34);
  }
  // Integrated mast: flat radar faces, yard, spinning array on top.
  const mh = (big ? 0.5 : 0.42) * s;
  const mx = bx - L * 0.03;
  const my = deck + 0.26 * s;
  g.add(part(withUv(new THREE.CylinderGeometry(0.045 * s, 0.1 * s, mh, 4).rotateY(Math.PI / 4)), grey, mx, my + mh / 2, 0));
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const face = part(new THREE.CylinderGeometry(0.034 * s, 0.034 * s, 0.012 * s, 8).rotateZ(Math.PI / 2), greyD, 0, 0, 0);
    face.position.set(mx + Math.cos(a) * 0.055 * s, my + mh * 0.45, Math.sin(a) * 0.055 * s);
    face.rotation.y = -a;
    g.add(face);
  }
  rod(g, [mx, my + mh * 0.8, -0.13 * s], [mx, my + mh * 0.8, 0.13 * s], 0.007 * s, DARK, 5);
  for (const z of [-0.12, -0.07, 0.07, 0.12]) rod(g, [mx, my + mh * 0.8, z * s], [mx, my + mh * 0.8 + 0.1 * s, z * s], 0.004 * s, DARK, 4);
  const radar = keepApart(new THREE.Group());
  radar.position.set(mx, my + mh + 0.02, 0);
  radar.add(part(withUv(new THREE.BoxGeometry(0.022 * s, 0.07 * s, 0.26 * s)), DARK, 0, 0.045 * s, 0));
  radar.add(part(withUv(new THREE.CylinderGeometry(0.018 * s, 0.018 * s, 0.03 * s, 6)), DARK, 0, 0, 0));
  radar.name = 'radar';
  g.add(radar);
  g.add(flag(ctx, mx - 0.06 * s, my + mh * 0.72, 0xb0352b, 0.18 * s, 0.1 * s));
  // Funnel block with vents and a red band, then the hangar.
  const fx = -L * 0.13;
  g.add(slab(L * 0.13, W * 0.58, 0.13 * s, 0.03 * s, grey, fx, deck));
  g.add(slab(L * 0.085, W * 0.36, 0.13 * s, 0.035 * s, greyD, fx, deck + 0.13 * s));
  g.add(boxPart(L * 0.055, 0.012, W * 0.18, PORT, fx, deck + 0.262 * s, 0));
  g.add(slab(L * 0.087, W * 0.335, 0.024 * s, 0.006 * s, red, fx, deck + 0.17 * s));
  ctx.smoke.push(new THREE.Vector3(fx, deck + 0.3 * s, 0));
  g.add(slab(L * 0.1, W * 0.66, 0.15 * s, 0.03 * s, grey, -L * 0.24, deck));
  g.add(boxPart(0.01, 0.1 * s, W * 0.4, greyD, -L * 0.29 - 0.002, deck + 0.055 * s, 0));
  // Angled missile canisters between mast and funnel.
  for (const z of [-1, 1]) {
    for (let k = 0; k < (big ? 4 : 2); k++) {
      const c = part(new THREE.CylinderGeometry(0.02 * s, 0.02 * s, 0.17 * s, 8).rotateX(Math.PI / 2), greyD, -L * 0.055 + k * 0.028 * s - 0.02 * s, deck + 0.05 * s + (k % 2) * 0.042 * s, z * W * 0.2);
      c.rotation.x = z * -0.3;
      g.add(c);
    }
    // Boats and close-in guns.
    const boat = part(new THREE.CapsuleGeometry(0.02 * s, 0.1 * s, 3, 8).rotateZ(Math.PI / 2), m(0xe07a2c, { surface: 'plain' }), fx, deck + 0.06 * s, z * W * 0.335);
    g.add(boat);
  }
  g.add(cyl(0.028 * s, 0.034 * s, 0.05 * s, 10, WHITE, -L * 0.235, deck + 0.175 * s, 0));
  g.add(part(new THREE.SphereGeometry(0.029 * s, 10, 6), WHITE, -L * 0.235, deck + 0.205 * s, 0));
  rod(g, [-L * 0.235, deck + 0.185 * s, 0], [-L * 0.235 - 0.1 * s, deck + 0.2 * s, 0], 0.007 * s, DARK, 6);
  // Vertical launch cells on the foredeck.
  const vx = L * 0.215;
  block(g, 0.17 * s, 0.014, 0.17 * s, greyD, vx, deck, 0);
  for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) g.add(boxPart(0.03 * s, 0.008, 0.04 * s, DARK, vx + (a - 1.5) * 0.04 * s, deck + 0.016, (b - 1) * 0.052 * s));
  // Flight deck: ring, centre line, and the flagship's helicopter.
  const px = -L * 0.39;
  const ring = part(withUv(new THREE.RingGeometry(0.088 * s, 0.104 * s, 24)), WHITE, px, deck + 0.004, 0);
  ring.rotation.x = -Math.PI / 2;
  ring.castShadow = false;
  g.add(ring);
  g.add(boxPart(0.16 * s, 0.003, 0.01, WHITE, px, deck + 0.004, 0));
  if (big) helicopter(g, px, deck, s);
  hullNumber(ctx, big ? '01' : type === 'skiff' ? '27' : '43');
  railing(ctx);
}

function helicopter(g, x, y, s) {
  const body = m(0x4b5355, { surface: 'plain', roughness: 0.6 });
  g.add(part(new THREE.SphereGeometry(0.05 * s, 12, 8).scale(1.5, 0.95, 0.85), body, x, y + 0.075 * s, 0));
  g.add(part(new THREE.SphereGeometry(0.04 * s, 10, 6).scale(1, 0.8, 0.9), GLASS, x + 0.042 * s, y + 0.082 * s, 0));
  rod(g, [x - 0.05 * s, y + 0.09 * s, 0], [x - 0.2 * s, y + 0.105 * s, 0], 0.012 * s, body, 7);
  g.add(boxPart(0.03 * s, 0.07 * s, 0.008 * s, m(0xb0352b, { surface: 'plain' }), x - 0.2 * s, y + 0.13 * s, 0));
  g.add(cyl(0.008 * s, 0.008 * s, 0.05 * s, 6, DARK, x, y + 0.14 * s, 0));
  for (const a of [0.4, 0.4 + Math.PI / 2]) {
    const blade = boxPart(0.36 * s, 0.005 * s, 0.018 * s, DARK, x, y + 0.165 * s, 0);
    blade.rotation.y = a;
    g.add(blade);
  }
  for (const z of [-0.035, 0.035]) rod(g, [x - 0.06 * s, y + 0.012, z * s], [x + 0.07 * s, y + 0.012, z * s], 0.005 * s, DARK, 5);
}

// Hull number painted on both bows (only where a canvas exists).
function hullNumber(ctx, text) {
  if (typeof document === 'undefined') return;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  // Kept in ordinary memory, so it outlives a loss of the graphics memory.
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x) return;
  x.fillStyle = '#f2f2ee';
  x.font = 'bold 54px Inter, Arial, sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(text, 64, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mt = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
  const { H } = ctx;
  const t = 0.8;
  const y = WL + 0.55 * (H.rim(t) - WL);
  const a = H.side(t - 0.03, y);
  const b = H.side(t + 0.03, y);
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.2 * ctx.scale, 0.1 * ctx.scale), mt);
    const yaw = Math.atan2(-(b.z - a.z) * side, b.x - a.x);
    p.position.set((a.x + b.x) / 2, y, side * ((a.z + b.z) / 2 + 0.006));
    p.rotation.y = yaw + (side < 0 ? Math.PI : 0);
    keepApart(p);
    ctx.g.add(p);
  }
}

function troopsGroup(ctx, n) {
  const troops = new THREE.Group();
  troops.name = 'troops';
  const cols = n > 5 ? 3 : 2;
  const geo = troopGeometry(ctx.stage);
  for (let k = 0; k < n; k++) {
    const r = Math.floor(k / cols);
    const c = k % cols;
    const p = part(geo, TROOP, 0.05 + r * 0.22 - 0.12, ctx.H.deckY, (c / (cols - 1) - 0.5) * 0.46);
    p.scale.setScalar(0.62);
    p.rotation.y = ((k * 7) % 5) * 0.12 - 0.24;
    troops.add(p);
  }
  ctx.g.add(troops);
  return troops;
}

function firePot(ctx, x, steel) {
  const { g, H } = ctx;
  const y = H.deckY;
  g.add(cyl(0.012, 0.012, 0.16, 5, steel ? STEEL : MATS.iron, x, y + 0.08, 0));
  g.add(cyl(0.12, 0.07, 0.12, ctx.det.fine ? 12 : 8, steel ? STEEL : MATS.iron, x, y + 0.2, 0));
  g.add(part(new THREE.TorusGeometry(0.115, 0.012, 4, ctx.det.fine ? 14 : 8), MATS.iron, x, y + 0.26, 0).rotateX(Math.PI / 2));
  g.add(part(new THREE.SphereGeometry(0.08, 8, 5), mat(0x2a1a10, { emissive: 0xff5010, emissiveIntensity: 1.5 }), x, y + 0.24, 0));
  const flame = keepApart(part(new THREE.ConeGeometry(0.1, 0.28, 7), FIRE, x, y + 0.38, 0));
  flame.castShadow = false;
  flame.name = 'flame';
  g.add(flame);
}

// ---- the builder ----------------------------------------------------------

function formFor(type, st) {
  const f = { ...FORMS[st.family] };
  if (type === 'barge') {
    Object.assign(f, st.steel ? { blunt: 0.85, full: 7, stern: 0.9, flare: 0.02, rakeBow: 0.02, rakeStern: 0, sheerBow: 0.02, sheerStern: 0, fb: 0.14, bulwark: 0.06, tb: 0.75 } : { blunt: 0.5, full: 4, stern: 0.8, flare: 0.08, rakeBow: 0.04, sheerBow: 0.04, sheerStern: 0.04, tb: 0.6 });
  } else if (type === 'galley' && !st.steel) {
    Object.assign(f, { full: 2.3, flare: Math.max(0.1, f.flare), sheerStern: Math.max(0.1, f.sheerStern) });
  } else if (type === 'skiff' && st.family === 'galleon') {
    // Small fast pinnace rather than a scaled-down galleon.
    Object.assign(f, { sheerStern: 0.06, fb: 0.19, flare: 0.05, stern: 0.55 });
  } else if (type === 'skiff' && st.steel) {
    Object.assign(f, { fb: 0.12, draft: 0.11 });
  }
  if (type === 'flagship') {
    f.fb *= 1.2;
    f.draft *= 1.3;
    f.sheerBow *= 1.2;
    f.sheerStern *= 1.25;
  }
  return f;
}

function build(type, stage, armoured, tier) {
  const st = styleFor(stage);
  const dm = DIMS[type] || DIMS.skiff;
  const det = DETAIL[tier] || DETAIL.medium;
  const H = makeForm(dm.len, dm.w, formFor(type, st));
  const g = new THREE.Group();
  const scale = type === 'flagship' ? 1.45 : type === 'barge' ? 0.85 : 1;
  const ctx = { g, H, st, det, scale, stage, type, family: st.family, sails: [], mastTops: [], spar: woodM(0x5a3a22, 2), smoke: [] };
  buildHull(ctx);
  const L = dm.len;
  const deck = H.deckY;

  if (armoured) {
    // Iron plates bolted over the topsides.
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const t = 0.22 + k * 0.15;
        const y = WL + 0.5 * (H.rim(t) - WL);
        const p = H.side(t, y);
        g.add(boxPart(L * 0.14, (H.rim(t) - WL) * 0.6, 0.025, STEEL, p.x, y, s * (p.z + 0.012)));
        g.add(part(new THREE.SphereGeometry(0.012, 5, 4), DARK, p.x - L * 0.05, y + 0.03, s * (p.z + 0.028)));
        g.add(part(new THREE.SphereGeometry(0.012, 5, 4), DARK, p.x + L * 0.05, y + 0.03, s * (p.z + 0.028)));
      }
    }
  }

  const fam = st.family;
  if (fam === 'longboat') {
    if (type === 'flagship') dragonHead(ctx);
    else postCurl(ctx, true);
    postCurl(ctx, false);
    if (type !== 'barge') shields(ctx, type === 'flagship' ? 7 : 5);
    const masts = type === 'flagship' ? 1 : 1;
    for (let k = 0; k < masts; k++) mast(ctx, type === 'barge' ? -0.35 : -0.05 * L, 1.15 * scale, { width: 0.72 });
    if (type === 'flagship') g.add(flag(ctx, -0.05 * L, deck + 1.15 * scale + 0.06, 0xa8322a, 0.4, 0.14));
  } else if (fam === 'cog') {
    const aft = castle(ctx, 0.0, 0.24, 0.14 * scale);
    if (type !== 'barge') castle(ctx, 0.8, 0.97, 0.1 * scale);
    const masts = type === 'flagship' ? 2 : 1;
    const xs = masts === 1 ? [type === 'barge' ? -0.3 : 0.02 * L] : [0.12 * L, -0.16 * L];
    xs.forEach((x, k) => mast(ctx, x, 1.25 * scale * (k ? 0.75 : 1), { top: k === 0, width: k ? 0.5 : 0.64 }));
    if (det.fine) g.add(cyl(0.012, 0.012, 0.3, 5, ctx.spar, -L / 2 + 0.12 * scale, aft.top + 0.15, 0));
    // Bowsprit.
    const bs = cyl(0.016 * scale, 0.022 * scale, 0.42 * scale, 6, ctx.spar, H.x(1, H.rim(1)) + 0.1 * scale, H.rim(1) + 0.06, 0);
    bs.rotation.z = -1.2;
    g.add(bs);
    ctx.bowsprit = 0.2 * scale;
    ctx.bowspritRise = 0.1;
  } else if (fam === 'galleon') {
    const sternTop = sternCastle(ctx, type === 'flagship');
    if (type !== 'barge') castle(ctx, 0.82, 0.96, 0.08 * scale);
    const masts = type === 'flagship' ? 3 : type === 'skiff' ? 1 : 2;
    const xs = masts === 1 ? [0.02 * L] : masts === 2 ? [0.16 * L, -0.12 * L] : [0.22 * L, -0.02 * L, -0.26 * L];
    xs.forEach((x, k) => {
      const main = masts === 3 ? k === 1 : k === 0;
      const h = 1.3 * scale * (main ? 1 : 0.84);
      mast(ctx, x, h, { tiers: type === 'barge' ? 1 : main || masts === 1 ? 2 : k === masts - 1 ? 1 : 2, top: det.fine > 0 && type !== 'skiff', width: main ? 0.66 : 0.56 });
      if (main || masts === 1) g.add(flag(ctx, x, deck + h + 0.05, 0xa8322a));
    });
    const bs = cyl(0.016 * scale, 0.024 * scale, 0.55 * scale, 6, ctx.spar, H.x(1, H.rim(1)) + 0.14 * scale, H.rim(1) + 0.08 * scale, 0);
    bs.rotation.z = -1.15;
    g.add(bs);
    ctx.bowsprit = 0.27 * scale;
    ctx.bowspritRise = 0.13 * scale;
    // Gilded figurehead under the bowsprit.
    if (type !== 'barge') {
      const fx = H.x(1, H.rim(1));
      const fh = part(new THREE.CapsuleGeometry(0.026 * scale, 0.1 * scale, 3, 8), GILT, fx + 0.035 * scale, H.rim(1) - 0.045 * scale, 0);
      fh.rotation.z = -0.75;
      g.add(fh, part(new THREE.SphereGeometry(0.03 * scale, 8, 6), GILT, fx + 0.085 * scale, H.rim(1) + 0.01 * scale, 0));
    }
    if (type !== 'barge') gunports(ctx, st.ports, type === 'flagship' ? 8 : type === 'skiff' ? 3 : 5, 0.26, type === 'flagship' ? 0.76 : 0.72);
    if (det.fine && type !== 'skiff' && type !== 'barge') g.add(boxPart(0.12, 0.03, 0.12, ctx.trim, 0.05 * L, deck + 0.015, 0));
    void sternTop;
  } else if (fam === 'ironclad') ironclad(ctx, L, dm.w);
  else frigate(ctx, L, dm.w);

  // Bow weapon: a thrower on early boats, a swivel gun, a deck gun, a turret.
  if (type === 'skiff' || type === 'flagship') {
    const bx = L / 2 - L * 0.28;
    if (fam === 'frigate') turret(ctx, bx + L * 0.05, deck, scale * 0.9, m(0x9aa3aa, { surface: 'plain', roughness: 0.6 }));
    else if (fam === 'ironclad') {
      if (type === 'skiff') turret(ctx, bx + L * 0.02, deck, scale * 0.85, BUFF);
    } else if (fam === 'galleon') {
      g.add(boxPart(0.16 * scale, 0.06, 0.12 * scale, ctx.trim, bx, deck + 0.03, 0));
      const tube = cyl(0.026 * scale, 0.034 * scale, 0.3 * scale, 8, MATS.iron, bx + 0.12 * scale, deck + 0.08, 0);
      tube.rotation.z = -Math.PI / 2 + 0.05;
      g.add(tube);
    } else {
      // Small torsion thrower.
      g.add(boxPart(0.2, 0.08, 0.22, ctx.spar, bx, deck + 0.04, 0));
      const arm = boxPart(0.3, 0.035, 0.035, MATS.wood, bx + 0.05, deck + 0.16, 0);
      arm.rotation.z = 0.5;
      g.add(arm);
      g.add(cyl(0.025, 0.025, 0.22, 6, MATS.rope, bx, deck + 0.1, 0).rotateX(Math.PI / 2));
    }
  }

  if (type === 'barge') {
    const ramp = boxPart(0.06, 0.3, dm.w * 0.62, st.steel ? STEEL : ctx.spar, L / 2 - 0.02, deck + 0.13, 0);
    ramp.rotation.z = -0.22;
    g.add(ramp);
    if (!st.steel && det.fine) for (const s of [-1, 1]) g.add(cyl(0.006, 0.006, 0.3, 4, MATS.rope, L / 2 - 0.12, deck + 0.24, s * dm.w * 0.25).rotateZ(-0.9));
    troopsGroup(ctx, det.fine ? 6 : 5);
  }

  if (type === 'galley') {
    if (!st.steel) oarBank(ctx, det.fine ? 6 : 4, 0.24, 0.7, 0.62);
    firePot(ctx, L / 2 - L * 0.28, st.steel);
  }

  if (type === 'flagship') {
    // A long pennant flies from the stern.
    const xp = -L / 2 + 0.15;
    const yp = Math.max(H.rim(0), deck) + 0.55;
    g.add(cyl(0.015, 0.02, 0.6, 6, st.steel ? DARK : ctx.spar, xp, yp - 0.25, 0));
    const pg = new THREE.PlaneGeometry(0.6, 0.18, 1, 1);
    pg.translate(0.3, 0, 0);
    const pennant = keepApart(part(withUv(pg), clothM(0xa8322a), xp, yp, 0));
    pennant.name = 'pennant';
    pennant.rotation.y = Math.PI;
    g.add(pennant);
  }

  rigging(ctx);
  mergeByMaterial(g);
  g.userData.smoke = ctx.smoke;
  g.userData.form = H;
  return g;
}

// Template cache: one model per (type, era, armour, tier); ships clone it.
const templates = new Map();

export function shipTemplate(type, stage, armoured = false) {
  const tier = qualityId();
  const s = Math.min(Math.max(stage, 1), STYLES.length);
  const key = `${type}|${s}|${armoured ? 1 : 0}|${tier}`;
  if (!templates.has(key)) templates.set(key, build(type, s, armoured, tier));
  return templates.get(key);
}

export function prewarmFleet(stage) {
  for (const type of Object.keys(DIMS)) shipTemplate(type, stage, false);
}

export function makeShip(type, stage, armoured = false) {
  const tpl = shipTemplate(type, stage, armoured);
  const group = tpl.clone(true);
  const find = (name) => group.getObjectByName(name) || null;
  const sails = [];
  group.traverse((o) => {
    if (o.name === 'sails') sails.push(o);
  });
  return {
    group,
    troops: find('troops'),
    smoke: tpl.userData.smoke.map((v) => v.clone()),
    flame: find('flame'),
    radar: find('radar'),
    pennant: find('pennant'),
    oars: find('oars'),
    sails,
  };
}

// Per-frame motion for the parts of a ship that move on their own: billowing
// sails and rowing oars. The view handles the rest.
export function animateShip(v, time, phase = 0) {
  for (let k = 0; k < v.sails.length; k++) {
    v.sails[k].scale.x = 1 + Math.sin(time * 1.4 + phase + k * 0.7) * 0.14;
  }
  if (v.oars) {
    const a = time * 2.6 + phase;
    const inf = v.oars.morphTargetInfluences;
    inf[0] = 0.5 - 0.5 * Math.cos(a);
    inf[1] = Math.max(0, Math.sin(a));
  }
}
