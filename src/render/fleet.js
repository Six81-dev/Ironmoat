import * as THREE from 'three';
import { MATS, part, boxPart, mat, woodTint, keepApart, mergeByMaterial } from './models.js';
import { qualityId } from './quality.js';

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
  { family: 'longboat', hull: 0x7a4e2c, bottom: 0x2b2420, sail: 0xd9ccb0, stripe: 0xa8322a, trim: 0x3a2818 },
  { family: 'cog', hull: 0x6a4426, bottom: 0x2b2420, sail: 0xe0d5bc, cross: true, trim: 0x3a2818 },
  { family: 'galleon', hull: 0x4a3020, bottom: 0xcfc6b0, sail: 0xe6dfcd, cross: true, band: 0xc9a227, trim: 0x2a1c12, ports: 1 },
  { family: 'galleon', hull: 0x2e2a28, bottom: 0xb4693a, copper: true, sail: 0xd8d4c8, footBand: 0xa8322a, band: 0xc9a227, trim: 0x1c1a18, ports: 2 },
  { family: 'ironclad', hull: 0x3d3f44, bottom: 0x6e2a22, band: 0xa8322a, steel: true },
  { family: 'frigate', hull: 0x7d858c, bottom: 0x6e2a22, band: 0xa8322a, steel: true },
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
  low: { st: 14, lo: 4, up: 3, wales: 1, rig: false, fine: 0, tube: 3 },
  medium: { st: 22, lo: 6, up: 4, wales: 2, rig: false, fine: 1, tube: 4 },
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
const clothM = (color) => m(color, { surface: 'cloth', scale: 2.5, side: THREE.DoubleSide, sheen: 0.5, sheenRoughness: 0.8, sheenColor: 0xffffff });

const FIRE = mat(0xff8a2a, { emissive: 0xff6a10, emissiveIntensity: 5 });
const LAMP = mat(0xffd27a, { emissive: 0xffb040, emissiveIntensity: 3 });
const DARK = mat(0x1d1d20, { surface: 'metal', metalness: 0.5 });
const STEEL = mat(0x5a5e64, { surface: 'metal', metalness: 0.7, roughness: 0.45 });
const PORT = mat(0x120e0c, { roughness: 1 });
const WHITE = mat(0xe8e6e0, { roughness: 0.6 });
const GLASS = mat(0x1b2630, { metalness: 0.6, roughness: 0.15 });
const ROPE = new THREE.LineBasicMaterial({ color: 0x2a221c });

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
  const sailMat = clothM(st.sail);
  let y0 = deck + height * 0.28;
  const span = (height * 0.68) / tiers;
  for (let k = 0; k < tiers; k++) {
    const w = (opts.width ?? 0.62) * scale * (1 - k * 0.22);
    const h = span * (k === 0 ? 1.02 : 0.95);
    const yc = y0 + h / 2;
    const segs = det.fine ? 8 : 5;
    const bulge = 0.12 * scale * (1 - k * 0.2);
    // Yard on top of each sail.
    const yard = cyl(r * 0.55, r * 0.55, w * 1.12, 6, ctx.spar, x + r * 1.5, yc + h / 2, 0);
    yard.rotation.x = Math.PI / 2;
    g.add(yard);
    if (st.stripe && k === 0) {
      const n = 5;
      for (let s = 0; s < n; s++) {
        const p = part(sailGeo(w, h, bulge, s / n, (s + 1) / n, 0, 1, segs), s % 2 ? clothM(st.stripe) : sailMat, 0, yc, 0);
        sails.add(p);
      }
    } else {
      sails.add(part(sailGeo(w, h, bulge, 0, 1, 0, 1, segs), sailMat, 0, yc, 0));
    }
    if (st.cross && k === 0 && !opts.plain) {
      const cm = clothM(0xa8322a);
      sails.add(part(sailGeo(w, h, bulge, 0.43, 0.57, 0.12, 0.92, segs, 0.004), cm, 0, yc, 0));
      sails.add(part(sailGeo(w, h, bulge, 0.18, 0.82, 0.56, 0.7, segs, 0.005), cm, 0, yc, 0));
    }
    if (st.footBand && k === 0) sails.add(part(sailGeo(w, h, bulge, 0, 1, 0.04, 0.16, segs, 0.004), clothM(st.footBand), 0, yc, 0));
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
  const hullMat = st.steel ? m(st.hull, { surface: 'plain', metalness: 0.35, roughness: 0.55 }) : woodM(st.hull);
  const bottomMat = st.copper ? m(st.bottom, { surface: 'metal', metalness: 0.8, roughness: 0.45 }) : m(st.bottom, { roughness: 0.8 });
  const deckMat = st.steel ? m(ctx.family === 'frigate' ? 0x5d6266 : 0x4f4a44, { surface: 'plain', roughness: 0.8 }) : woodM(0x9c7a58, 2.4);
  const innerMat = st.steel ? hullMat : woodM(0x9a7450);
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

function turret(ctx, x, y, s, material, twin = false) {
  const g = ctx.g;
  g.add(slab(0.24 * s, 0.2 * s, 0.09 * s, 0.04 * s, material, x, y));
  for (const z of twin ? [-0.035 * s, 0.035 * s] : [0]) {
    const b = cyl(0.014 * s, 0.018 * s, 0.3 * s, 8, material, x + 0.2 * s, y + 0.05 * s, z);
    b.rotation.z = -Math.PI / 2 + 0.06;
    g.add(b);
  }
}

// Hull number painted on both bows (only where a canvas exists).
function hullNumber(ctx, text) {
  if (typeof document === 'undefined') return;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const x = c.getContext('2d');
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
  const { H, st } = ctx;
  const troops = new THREE.Group();
  troops.name = 'troops';
  const coat = st.steel ? m(0x5b5a3a, { surface: 'cloth', scale: 3 }) : MATS.tunic;
  const helm = st.steel ? m(0x4d5a35, { roughness: 0.6 }) : MATS.iron;
  const y0 = H.deckY;
  const spots = [];
  const cols = n > 5 ? 3 : 2;
  const rows = Math.ceil(n / cols);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols && spots.length < n; c++) spots.push([0.05 + r * 0.2 - 0.1, (c / (cols - 1) - 0.5) * 0.44]);
  for (const [x, z] of spots) {
    troops.add(cyl(0.055, 0.07, 0.18, 6, coat, x, y0 + 0.09, z));
    troops.add(part(new THREE.SphereGeometry(0.045, 8, 6), MATS.skin, x, y0 + 0.22, z));
    const hm = part(new THREE.SphereGeometry(0.055, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), helm, x, y0 + 0.23, z);
    troops.add(hm);
    if (ctx.stage <= 4 && ctx.det.fine) troops.add(cyl(0.008, 0.008, 0.42, 4, MATS.woodDark, x + 0.05, y0 + 0.24, z + 0.03));
    if (ctx.stage >= 5 && ctx.det.fine) {
      const gun = boxPart(0.16, 0.02, 0.02, DARK, x + 0.06, y0 + 0.15, z + 0.05);
      gun.rotation.z = 0.5;
      troops.add(gun);
    }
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
    postCurl(ctx, true);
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
    if (type !== 'barge') gunports(ctx, st.ports, type === 'flagship' ? 8 : type === 'skiff' ? 3 : 5, 0.26, type === 'flagship' ? 0.76 : 0.72);
    if (det.fine && type !== 'skiff' && type !== 'barge') g.add(boxPart(0.12, 0.03, 0.12, ctx.trim, 0.05 * L, deck + 0.015, 0));
    void sternTop;
  } else if (fam === 'ironclad') {
    const cm = m(0x4b4e54, { surface: 'plain', metalness: 0.4, roughness: 0.55 });
    if (type !== 'barge') {
      // Armoured casemate with gun ports.
      const len = L * (type === 'flagship' ? 0.42 : 0.34);
      const cx = -L * 0.06;
      g.add(slab(len, dm.w * 0.66, 0.15 * scale, 0.07 * scale, cm, cx, deck));
      const n = type === 'flagship' ? 4 : 3;
      for (let k = 0; k < n; k++) {
        const x = cx - len / 2 + (len * (k + 0.5)) / n;
        for (const s of [-1, 1]) {
          const port = boxPart(0.045, 0.04, 0.02, PORT, x, deck + 0.07 * scale, s * (dm.w * 0.33 - 0.035 * scale));
          port.rotation.x = s * 0.45;
          g.add(port);
        }
      }
      if (det.fine > 1) {
        for (let k = 0; k <= 6; k++) {
          for (const s of [-1, 1]) g.add(part(new THREE.SphereGeometry(0.008, 4, 3), DARK, cx - len / 2 + (len * k) / 6, deck + 0.012, s * (dm.w * 0.33 - 0.004)));
        }
      }
      // Pilot house.
      g.add(boxPart(0.13 * scale, 0.09, 0.13 * scale, cm, cx + len / 2 + 0.08, deck + 0.045, 0));
    }
    const funnels = type === 'flagship' ? 2 : 1;
    for (let k = 0; k < funnels; k++) {
      const x = (type === 'barge' ? -L * 0.32 : -L * 0.08) - k * 0.42;
      const base = type === 'barge' ? deck : deck + 0.14 * scale;
      const h = 0.5 * scale;
      const fn = cyl(0.075 * scale, 0.085 * scale, h, det.fine ? 12 : 8, m(0x2a2a2c, { surface: 'plain', roughness: 0.7 }), x, base + h / 2, 0);
      fn.rotation.z = 0.08;
      g.add(fn);
      g.add(cyl(0.088 * scale, 0.088 * scale, 0.06, det.fine ? 12 : 8, m(st.band), x - 0.02, base + h * 0.82, 0));
      ctx.smoke.push(new THREE.Vector3(x - 0.035, base + h + 0.04, 0));
    }
    if (type !== 'barge') {
      const mh = 0.85 * scale;
      g.add(cyl(0.018, 0.022, mh, 6, DARK, L * 0.16, deck + mh / 2, 0));
      const yard = cyl(0.01, 0.01, 0.4 * scale, 5, DARK, L * 0.16, deck + mh * 0.82, 0);
      yard.rotation.x = Math.PI / 2;
      g.add(yard);
      g.add(flag(ctx, L * 0.16, deck + mh + 0.04, 0xa8322a, 0.18, 0.1));
      ctx.mastTops.push(new THREE.Vector3(L * 0.16, deck + mh, 0));
    }
    // Plate seams on the topsides.
    if (det.fine) {
      for (let k = 1; k < 6; k++) {
        const t = k / 6;
        const y = WL + 0.5 * (H.rim(t) - WL);
        const p = H.side(t, y);
        for (const s of [-1, 1]) g.add(boxPart(0.008, H.rim(t) - WL, 0.008, DARK, p.x, y, s * (p.z + 0.002)));
      }
    }
  } else if (fam === 'frigate') {
    const grey = m(0x838b92, { surface: 'plain', roughness: 0.6 });
    const greyD = m(0x6b7278, { surface: 'plain', roughness: 0.65 });
    if (type !== 'barge') {
      const big = type === 'flagship';
      // Stepped, slope-sided superstructure.
      const sx = -L * 0.1;
      const slen = L * (big ? 0.36 : 0.32);
      g.add(slab(slen, dm.w * 0.74, 0.17 * scale, 0.04 * scale, grey, sx, deck));
      g.add(slab(slen * 0.55, dm.w * 0.6, 0.13 * scale, 0.04 * scale, grey, sx + slen * 0.18, deck + 0.17 * scale));
      // Bridge windows.
      g.add(boxPart(0.015, 0.03 * scale, dm.w * 0.46, GLASS, sx + slen * 0.18 + slen * 0.275, deck + 0.24 * scale, 0));
      // Pyramid mast with the radar on top.
      const mh = 0.55 * scale;
      const mastGeo = new THREE.CylinderGeometry(0.03 * scale, 0.09 * scale, mh, 4);
      mastGeo.rotateY(Math.PI / 4);
      g.add(part(withUv(mastGeo), grey, sx + slen * 0.1, deck + 0.3 * scale + mh / 2, 0));
      const radar = keepApart(new THREE.Group());
      radar.position.set(sx + slen * 0.1, deck + 0.3 * scale + mh + 0.03, 0);
      radar.add(part(withUv(new THREE.BoxGeometry(0.03, 0.07 * scale, 0.36 * scale)), DARK, 0, 0.03, 0));
      radar.add(part(withUv(new THREE.CylinderGeometry(0.02, 0.02, 0.04, 6)), DARK, 0, -0.02, 0));
      radar.name = 'radar';
      g.add(radar);
      // Angular funnel.
      g.add(slab(0.18 * scale, dm.w * 0.36, 0.16 * scale, 0.03 * scale, greyD, sx - slen * 0.3, deck + 0.17 * scale));
      ctx.smoke.push(new THREE.Vector3(sx - slen * 0.3, deck + 0.36 * scale, 0));
      // Missile hatches on the foredeck.
      if (det.fine) {
        const vx = L * 0.2;
        g.add(boxPart(0.2 * scale, 0.012, 0.18 * scale, greyD, vx, deck + 0.006, 0));
        for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) g.add(boxPart(0.035 * scale, 0.006, 0.04 * scale, DARK, vx - 0.075 * scale + a * 0.05 * scale, deck + 0.014, (b - 1) * 0.05 * scale));
      }
      // Flight deck marking at the stern.
      if (big || det.fine) {
        const ring = part(withUv(new THREE.RingGeometry(0.1 * scale, 0.115 * scale, det.fine ? 24 : 12)), WHITE, -L * 0.4, deck + 0.004, 0);
        ring.rotation.x = -Math.PI / 2;
        ring.castShadow = false;
        g.add(ring);
      }
      hullNumber(ctx, type === 'flagship' ? '01' : type === 'skiff' ? '27' : '43');
      g.add(flag(ctx, sx + slen * 0.1, deck + 0.3 * scale + mh + 0.14, 0xa8322a, 0.16, 0.09));
    } else {
      // Landing craft: wheelhouse aft.
      g.add(slab(0.3, dm.w * 0.5, 0.2, 0.03, grey, -L * 0.36, deck));
      g.add(boxPart(0.015, 0.03, dm.w * 0.32, GLASS, -L * 0.36 + 0.15, deck + 0.15, 0));
      ctx.smoke.push(new THREE.Vector3(-L * 0.42, deck + 0.24, 0));
    }
  }

  // Bow weapon: a thrower on early boats, a swivel gun, a deck gun, a turret.
  if (type === 'skiff' || type === 'flagship') {
    const bx = L / 2 - L * 0.28;
    if (fam === 'frigate') turret(ctx, bx, deck, scale, m(0x838b92, { surface: 'plain', roughness: 0.6 }), type === 'flagship');
    else if (fam === 'ironclad') {
      turret(ctx, bx, deck, scale, STEEL, type === 'flagship');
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
