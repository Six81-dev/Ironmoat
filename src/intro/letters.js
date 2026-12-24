import * as THREE from 'three';

// Turns the logo's outlines (the SVG paths in index.html, one a letter) into
// solid letters, a glowing line along their edges, and a map of how far each
// point is from an edge.

// The logo picture's size, and how many of its pixels make one unit.
export const LOGO = { w: 1633, h: 608, scale: 0.01 };
export const DEPTH = 0.55; // how thick the letters are
// The map reaches past the logo, so the glow around it has room to fade.
export const MAP = { pad: 240, w: 1024 };

const toX = (x) => (x - LOGO.w / 2) * LOGO.scale;
const toY = (y) => (LOGO.h / 2 - y) * LOGO.scale;
export const toWorld = (x, y) => [toX(x), toY(y)];

// 'M1 2L3 4L5 6Z...' as rings of [x, y] in units: the outline, then its holes.
// Every ring starts at its leftmost point, where the fuse lights it.
export function parseRings(d) {
  return d
    .split('M')
    .slice(1)
    .map((part) => {
      const pts = part.replace('Z', '').split('L').map((p) => {
        const [x, y] = p.trim().split(' ').map(Number);
        return [toX(x), toY(y)];
      });
      let first = 0;
      pts.forEach((p, i) => {
        if (p[0] < pts[first][0]) first = i;
      });
      return [...pts.slice(first), ...pts.slice(0, first)];
    });
}

const area = (r) => r.reduce((a, [x, y], i) => a + x * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * y, 0) / 2;

// How far round a ring each point is, from 0 at its start to 1 on the far
// side, the same both ways round.
export function reach(ring) {
  const at = [0];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length];
    at.push(at[i] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  });
  const all = at[ring.length];
  return at.map((d) => 1 - Math.abs((2 * d) / all - 1));
}

const SHARP = Math.cos((35 * Math.PI) / 180); // corners tighter than this stay hard

// A letter with its front at z = 0. `face` is 1 on the front and 0 on the
// sides; no back, since it is never seen.
export function letterGeometry(rings) {
  const pos = [];
  const nor = [];
  const face = [];
  const loops = rings.map((r, i) => (area(r) > 0 === (i === 0) ? r : [...r].reverse()));
  const vecs = loops.map((r) => r.map(([x, y]) => new THREE.Vector2(x, y)));
  const flat = loops.flat();
  for (const tri of THREE.ShapeUtils.triangulateShape(vecs[0], vecs.slice(1))) {
    for (const i of tri) {
      pos.push(flat[i][0], flat[i][1], 0);
      nor.push(0, 0, 1);
      face.push(1);
    }
  }
  for (const r of loops) {
    const n = r.length;
    const out = r.map((p, i) => {
      const q = r[(i + 1) % n];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return [(q[1] - p[1]) / l, (p[0] - q[0]) / l];
    });
    // The normal at an end of side i, shared with the next side if they turn gently.
    const shared = (i, j) => {
      const a = out[i];
      const b = out[(j + n) % n];
      if (a[0] * b[0] + a[1] * b[1] < SHARP) return a;
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
      return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    };
    for (let i = 0; i < n; i++) {
      const p = r[i];
      const q = r[(i + 1) % n];
      const np = shared(i, i - 1);
      const nq = shared(i, i + 1);
      for (const [v, m, z] of [[p, np, 0], [p, np, -DEPTH], [q, nq, 0], [q, nq, 0], [p, np, -DEPTH], [q, nq, -DEPTH]]) {
        pos.push(v[0], v[1], z);
        nor.push(m[0], m[1], 0);
        face.push(0);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('face', new THREE.Float32BufferAttribute(face, 1));
  return g;
}

// A flat ribbon along every edge. `across` runs -1..1 over its width and
// `reach` is how far round the fuse has to burn to get there.
export function edgeGeometry(rings, width = 0.16) {
  const pos = [];
  const across = [];
  const far = [];
  const index = [];
  for (const r of rings) {
    const n = r.length;
    const k = reach(r);
    const base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const a = r[(i - 1 + n) % n];
      const p = r[i % n];
      const b = r[(i + 1) % n];
      const u = new THREE.Vector2(p[0] - a[0], p[1] - a[1]).normalize();
      const v = new THREE.Vector2(b[0] - p[0], b[1] - p[1]).normalize();
      const m = new THREE.Vector2(-(u.y + v.y), u.x + v.x);
      if (m.lengthSq() < 0.05) m.set(-v.y, v.x);
      m.normalize();
      for (const s of [-1, 1]) {
        pos.push(p[0] + m.x * s * width, p[1] + m.y * s * width, 0.02);
        across.push(s);
        far.push(k[i]);
      }
      if (i < n) index.push(base + i * 2, base + i * 2 + 1, base + i * 2 + 2, base + i * 2 + 2, base + i * 2 + 1, base + i * 2 + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('across', new THREE.Float32BufferAttribute(across, 1));
  g.setAttribute('reach', new THREE.Float32BufferAttribute(far, 1));
  g.setIndex(index);
  return g;
}

// Where the ring is at `k` of the way round (0..1), going one way or the other.
export function pointAt(ring, k, way) {
  const far = reach(ring);
  const n = ring.length;
  const step = way > 0 ? 1 : -1;
  for (let j = 0, i = way > 0 ? 0 : n; j < n; j++, i += step) {
    const a = far[i];
    const b = far[i + step];
    if (b < a) return ring[i % n];
    if (b >= k) {
      const f = (k - a) / (b - a || 1);
      const p = ring[i % n];
      const q = ring[(i + step) % n];
      return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
    }
  }
  return ring[0];
}

// ---- the map ----------------------------------------------------------------

// Mean of the 2r+1 cells around each, along rows (step 1) or columns.
function slide(src, w, h, r, rows) {
  const out = new Float32Array(src.length);
  const [lines, len, step, jump] = rows ? [h, w, 1, w] : [w, h, w, 1];
  for (let l = 0; l < lines; l++) {
    const o = l * jump;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += src[o + Math.min(len - 1, Math.max(0, i)) * step];
    for (let i = 0; i < len; i++) {
      out[o + i * step] = sum / (2 * r + 1);
      sum += src[o + Math.min(len - 1, i + r + 1) * step] - src[o + Math.max(0, i - r) * step];
    }
  }
  return out;
}

export function blur(src, w, h, r) {
  let a = src;
  for (let i = 0; i < 3; i++) a = slide(slide(a, w, h, r, true), w, h, r, false);
  return a;
}

// Distance from each filled cell to the nearest empty one, in cells.
export function inside(mask, w, h) {
  const d = Float32Array.from(mask, (m) => (m > 0.5 ? 1e6 : 0));
  const D = Math.SQRT2;
  const pass = (from, to, dir) => {
    for (let y = from[1]; y !== to[1]; y += dir) {
      for (let x = from[0]; x !== to[0]; x += dir) {
        const i = y * w + x;
        if (!d[i]) continue;
        const up = i - dir * w;
        d[i] = Math.min(d[i], d[i - dir] + 1, d[up] + 1, d[up - dir] + D, d[up + dir] + D);
      }
    }
  };
  pass([1, 1], [w - 1, h - 1], 1);
  pass([w - 2, h - 2], [0, 0], -1);
  return d;
}

// Packs coverage (0..1 a cell) into a texture: which way the face leans (r, g),
// distance from the edge over 80 picture pixels (b) and the glow around (a).
export function packMap(mask, w, h) {
  const px = (LOGO.w + 2 * MAP.pad) / w; // picture pixels a cell
  const d = inside(mask, w, h);
  const swell = blur(d.map((v) => 9 * (1 - Math.exp((-v * px) / 9)) + 16 * (1 - Math.exp((-v * px) / 40))), w, h, 2);
  const near = blur(mask, w, h, Math.round(9 / px));
  const wide = blur(mask, w, h, Math.round(52 / px));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const gx = (swell[y * w + Math.min(w - 1, x + 1)] - swell[y * w + Math.max(0, x - 1)]) / (2 * px);
      const gy = (swell[Math.min(h - 1, y + 1) * w + x] - swell[Math.max(0, y - 1) * w + x]) / (2 * px);
      const l = Math.sqrt(1 + gx * gx + gy * gy);
      // Rows run down the picture, so up in the scene is -gy.
      out[i * 4] = 127.5 - (gx / l) * 127;
      out[i * 4 + 1] = 127.5 + (gy / l) * 127;
      out[i * 4 + 2] = Math.min(255, (d[i] * px * 255) / 80);
      out[i * 4 + 3] = Math.min(255, 255 * (0.45 * near[i] + 1.1 * wide[i]));
    }
  }
  return out;
}

export function logoMap(paths) {
  const w = MAP.w;
  const s = w / (LOGO.w + 2 * MAP.pad);
  const h = Math.round((LOGO.h + 2 * MAP.pad) * s);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.setTransform(s, 0, 0, s, MAP.pad * s, MAP.pad * s);
  for (const d of paths) g.fill(new Path2D(d), 'evenodd');
  const img = g.getImageData(0, 0, w, h).data;
  const mask = Float32Array.from({ length: w * h }, (_, i) => img[i * 4 + 3] / 255);
  const t = new THREE.DataTexture(packMap(mask, w, h), w, h);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
