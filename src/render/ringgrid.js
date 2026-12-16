import * as THREE from 'three';

// One axis of a ring grid: evenly spaced across [a, b], then outward from
// each end with steps that grow by `growth` until `far` beyond it.
export function ringAxis(a, b, step, growth, far, firstStep = step) {
  const n = Math.max(1, Math.round((b - a) / step));
  const mid = [];
  for (let i = 0; i <= n; i++) mid.push(a + ((b - a) * i) / n);
  const out = [];
  let d = 0;
  let s = firstStep;
  while (d < far) {
    d = Math.min(far, d + s);
    out.push(d);
    s *= growth;
  }
  return [...out.map((o) => a - o).reverse(), ...mid, ...out.map((o) => b + o)];
}

// A flat grid (y = 0) spanning `far` past the rectangle `hole` on every side,
// dense near the hole and coarse far away, with the cells inside the hole
// left out so another mesh can fill it.
export function ringGrid(hole, { step = 2, growth = 1.08, far = 400, firstStep = step } = {}) {
  const xs = ringAxis(hole.x0, hole.x1, step, growth, far, firstStep);
  const zs = ringAxis(hole.z0, hole.z1, step, growth, far, firstStep);
  const nx = xs.length;
  const nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = (j * nx + i) * 3;
      pos[k] = xs[i];
      pos[k + 2] = zs[j];
    }
  }
  const index = [];
  const eps = 1e-4;
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const inside = xs[i] >= hole.x0 - eps && xs[i + 1] <= hole.x1 + eps && zs[j] >= hole.z0 - eps && zs[j + 1] <= hole.z1 + eps;
      if (inside) continue;
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(index);
  return geo;
}
