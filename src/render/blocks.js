import * as THREE from 'three';

// Stonework built from chamfered blocks, with crease shading (ambient
// occlusion) baked into vertex colors. A chamfer borrows the normals of the
// faces it joins, so edges catch the light like worn stone for very few
// triangles, and the baked shading costs nothing per frame.

const FACES = [
  { n: [1, 0, 0], u: 2, v: 1, a: 0 },
  { n: [-1, 0, 0], u: 2, v: 1, a: 0 },
  { n: [0, 1, 0], u: 0, v: 2, a: 1 },
  { n: [0, -1, 0], u: 0, v: 2, a: 1 },
  { n: [0, 0, 1], u: 0, v: 1, a: 2 },
  { n: [0, 0, -1], u: 0, v: 1, a: 2 },
];

const TINT = [1, 1, 1];

// Collects blocks, then bakes them into one geometry.
export class BlockBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.boxes = []; // occluders: [x0, y0, z0, x1, y1, z1]
  }

  tri(a, b, c, na, nb, nc, tint) {
    // Wind to agree with the normals.
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    const s = gx * (na[0] + nb[0] + nc[0]) + gy * (na[1] + nb[1] + nc[1]) + gz * (na[2] + nb[2] + nc[2]);
    const pts = s >= 0 ? [[a, na], [b, nb], [c, nc]] : [[a, na], [c, nc], [b, nb]];
    for (const [p, n] of pts) {
      this.pos.push(...p);
      this.nor.push(...n);
      this.col.push(...tint);
    }
  }

  quad(a, b, c, d, na, nb, nc, nd, tint) {
    this.tri(a, b, c, na, nb, nc, tint);
    this.tri(a, c, d, na, nc, nd, tint);
  }

  // A w x h x d block standing on `y`, centred on x and z.
  //   bevel: chamfer width (0 for a plain box)
  //   seg: longest face step, so baked shading has vertices to live on
  //   skip: faces to leave out, any of 'x+ x- y+ y- z+ z-' (the underside is
  //     left out unless `under` is set)
  //   occlude: whether the block shades its neighbours
  add(w, h, d, x, y, z, { bevel = 0.02, seg = 0.4, tint = TINT, top = null, skip = '', under = false, occlude = true } = {}) {
    const half = [w / 2, h / 2, d / 2];
    const c = [x, y + h / 2, z];
    if (occlude) this.boxes.push([x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2]);
    const off = new Set(skip.split(' '));
    if (!under) off.add('y-');
    const has = (f) => !off.has('xyz'[f.a] + (f.n[f.a] > 0 ? '+' : '-'));
    const point = (f, su, sv) => {
      const p = [0, 0, 0];
      p[f.a] = c[f.a] + f.n[f.a] * half[f.a];
      p[f.u] = c[f.u] + su * (half[f.u] - bevel);
      p[f.v] = c[f.v] + sv * (half[f.v] - bevel);
      return p;
    };
    for (const f of FACES) {
      if (!has(f)) continue;
      const nu = Math.max(1, Math.ceil((2 * half[f.u]) / seg));
      const nv = Math.max(1, Math.ceil((2 * half[f.v]) / seg));
      const t = top && f.a === 1 && f.n[1] > 0 ? top : tint;
      for (let i = 0; i < nu; i++) {
        for (let j = 0; j < nv; j++) {
          const u0 = (i / nu) * 2 - 1, u1 = ((i + 1) / nu) * 2 - 1;
          const v0 = (j / nv) * 2 - 1, v1 = ((j + 1) / nv) * 2 - 1;
          this.quad(point(f, u0, v0), point(f, u1, v0), point(f, u1, v1), point(f, u0, v1), f.n, f.n, f.n, f.n, t);
        }
      }
    }
    if (!bevel) return this;
    // Chamfers along the edges two present faces share.
    for (let i = 0; i < 6; i++) {
      for (let j = i + 1; j < 6; j++) {
        const f = FACES[i], g = FACES[j];
        if (f.a === g.a || !has(f) || !has(g)) continue;
        const e = 3 - f.a - g.a;
        const at = (face, other, s) => {
          const p = [0, 0, 0];
          p[face.a] = c[face.a] + face.n[face.a] * half[face.a];
          p[other.a] = c[other.a] + other.n[other.a] * (half[other.a] - bevel);
          p[e] = c[e] + s * (half[e] - bevel);
          return p;
        };
        this.quad(at(f, g, -1), at(f, g, 1), at(g, f, 1), at(g, f, -1), f.n, f.n, g.n, g.n, tint);
      }
    }
    for (const sx of [0, 1]) for (const sy of [2, 3]) for (const sz of [4, 5]) {
      const fs = [FACES[sx], FACES[sy], FACES[sz]];
      if (!fs.every(has)) continue;
      const ps = fs.map((f) => {
        const p = fs.map((g) => c[g.a] + g.n[g.a] * (half[g.a] - bevel));
        p[f.a] = c[f.a] + f.n[f.a] * half[f.a];
        return p;
      });
      this.tri(ps[0], ps[1], ps[2], fs[0].n, fs[1].n, fs[2].n, tint);
    }
    return this;
  }

  // Adds a ready-made geometry (arches and the like). It receives shading but
  // casts none; pass boxes through `add` for that.
  addGeometry(geo, tint = TINT) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(...tint);
    }
    return this;
  }

  // Returns the merged geometry. `extra` lists occluders that are not part of
  // it (say, the wall a parapet stands on). The ground is at y = 0.
  build({ reach = 0.7, strength = 0.85, extra = [], ground = true } = {}) {
    const geo = new THREE.BufferGeometry();
    const ao = bakeOcclusion(this.pos, this.nor, [...this.boxes, ...extra], reach, ground);
    const col = new Float32Array(this.col.length);
    for (let i = 0; i < ao.length; i++) {
      const k = 1 - strength * (1 - ao[i]);
      for (let c = 0; c < 3; c++) col[i * 3 + c] = this.col[i * 3 + c] * k;
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((this.pos.length / 3) * 2), 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return geo;
  }
}

// Fixed directions spread evenly over the sphere (golden spiral).
const DIRS = Array.from({ length: 48 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 48;
  const r = Math.sqrt(1 - y * y);
  const a = i * 2.399963;
  return [Math.cos(a) * r, y, Math.sin(a) * r];
});

// How open to the sky each vertex is, 0 (buried) to 1 (clear), from short
// rays against boxes. Nearer blockers count for more.
export function bakeOcclusion(pos, nor, boxes, reach, ground = true) {
  const n = pos.length / 3;
  const out = new Float32Array(n);
  const seen = new Map();
  for (let i = 0; i < n; i++) {
    const nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2];
    const key = `${Math.round(pos[i * 3] * 500)},${Math.round(pos[i * 3 + 1] * 500)},${Math.round(pos[i * 3 + 2] * 500)},${Math.round(nx * 9)},${Math.round(ny * 9)},${Math.round(nz * 9)}`;
    const hit = seen.get(key);
    if (hit !== undefined) {
      out[i] = hit;
      continue;
    }
    const x = pos[i * 3] + nx * 0.012, y = pos[i * 3 + 1] + ny * 0.012, z = pos[i * 3 + 2] + nz * 0.012;
    const near = boxes.filter((b) => b[0] < x + reach && b[3] > x - reach && b[1] < y + reach && b[4] > y - reach && b[2] < z + reach && b[5] > z - reach);
    let open = 0, total = 0;
    for (const d of DIRS) {
      const w = d[0] * nx + d[1] * ny + d[2] * nz;
      if (w <= 0.05) continue;
      total += w;
      let t = reach;
      if (ground && d[1] < 0) t = Math.min(t, Math.max(0, y) / -d[1]);
      for (const b of near) t = Math.min(t, rayBox(x, y, z, d, b, t));
      open += w * (t / reach);
    }
    const v = total ? open / total : 1;
    seen.set(key, v);
    out[i] = v;
  }
  return out;
}

function rayBox(x, y, z, d, b, best) {
  let t0 = 0, t1 = best;
  const o = [x, y, z];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-6) {
      if (o[a] < b[a] || o[a] > b[a + 3]) return best;
      continue;
    }
    let n = (b[a] - o[a]) / d[a];
    let f = (b[a + 3] - o[a]) / d[a];
    if (n > f) [n, f] = [f, n];
    t0 = Math.max(t0, n);
    t1 = Math.min(t1, f);
    if (t0 > t1) return best;
  }
  return t0;
}
