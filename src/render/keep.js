import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BlockBuilder } from './blocks.js';
import { quoins, crown } from './walls.js';

// The keep's shared geometry: a curtain wall with four flared towers, a tall
// donjon and a gatehouse facing +z. Built once and shared by every keep.

const TOWER = 0.6;
const T_AT = 0.68;
const T_TOP = 1.42;
const DONJON = 0.86;
const D_TOP = 2.3;

export const KEEP = { towerTop: T_TOP, donjonTop: D_TOP, towerAt: T_AT };

// The flag on the donjon, its pole, and the height of its middle up the pole.
export const FLAG = { w: 1.08, h: 0.9, pole: 1.5, y: 1.0 };

// How much taller to draw a flag seen from `pitch` radians above, so that it
// keeps its shape on screen: from the play camera it would look squashed to
// half its height. Seen from nearly overhead (touch Mend) it is left alone.
export function flagStretch(pitch) {
  const k = Math.min(1, Math.max(0, (1.4 - pitch) / 0.2));
  return 1 + (1 / Math.cos(Math.min(Math.max(pitch, 0), 1.15)) - 1) * k;
}

let shared = null;

export function keepGeometry() {
  if (!shared) shared = build();
  return shared;
}

// A round-headed opening `w` wide and `h` tall, standing on y = 0, facing +z.
function archShape(w, h, grow = 0) {
  const r = w / 2 + grow;
  const s = new THREE.Shape();
  s.moveTo(-r, -grow);
  s.lineTo(-r, h - w / 2);
  s.absarc(0, h - w / 2, r, Math.PI, 0, true);
  s.lineTo(r, -grow);
  s.closePath();
  return s;
}

// The raised stone surround of an arch.
function archFrame(w, h, thick, depth) {
  const s = archShape(w, h, thick);
  s.holes.push(new THREE.Path(archShape(w, h).getPoints(5)));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 5 });
}

function build() {
  const b = new BlockBuilder();
  const footing = [0.9, 0.92, 0.86];
  b.add(1.62, 0.62, 1.62, 0, -0.5, 0, { bevel: 0.03, seg: 0.4, tint: footing });
  b.add(1.5, 0.95, 1.5, 0, 0, 0, { bevel: 0.02, seg: 0.25, top: [0.8, 0.77, 0.72] });
  // Curtain-wall parapet.
  for (const s of [-1, 1]) {
    b.add(1.0, 0.06, 0.16, 0, 0.93, s * 0.72, { bevel: 0.014, under: true, tint: [1.1, 1.08, 1.04] });
    b.add(0.16, 0.06, 1.0, s * 0.72, 0.93, 0, { bevel: 0.014, under: true, tint: [1.1, 1.08, 1.04] });
    for (const t of [-0.26, 0, 0.26]) {
      b.add(0.15, 0.16, 0.12, t, 0.98, s * 0.72, { bevel: 0.016 });
      b.add(0.12, 0.16, 0.15, s * 0.72, 0.98, t, { bevel: 0.016 });
    }
  }
  const glass = [];
  const grille = [];
  const window = (w, h, x, y, z, turn) => {
    const place = (g) => g.rotateY(turn).translate(x, y, z);
    b.addGeometry(place(archFrame(w, h, 0.03, 0.035)), [1.15, 1.12, 1.06]);
    if (w > 0.1) {
      // Leading across the larger windows.
      grille.push(place(new THREE.BoxGeometry(0.014, h - 0.01, 0.014).translate(0, h / 2, 0.014)));
      for (const t of [0.3, 0.62]) grille.push(place(new THREE.BoxGeometry(w, 0.014, 0.014).translate(0, h * t, 0.014)));
    }
    glass.push(place(new THREE.ShapeGeometry(archShape(w, h), 5).translate(0, 0, 0.008)));
  };
  let k = 0;
  for (const z of [-T_AT, T_AT]) {
    for (const x of [-T_AT, T_AT]) {
      b.add(TOWER + 0.1, 0.62, TOWER + 0.1, x, -0.5, z, { bevel: 0.035, seg: 0.35, tint: footing });
      b.add(TOWER, T_TOP, TOWER, x, 0, z, { bevel: 0.02, seg: 0.24 });
      // The corner that faces the donjon is hidden, so it gets no quoins.
      quoins(b, TOWER, x, z, 0.14, T_TOP - 0.12, 7, [0, 1, 2, 3].filter((c) => c !== 3 - k));
      crown(b, TOWER, x, z, T_TOP);
      window(0.09, 0.24, x, 0.92, z + (Math.sign(z) * TOWER) / 2, z > 0 ? 0 : Math.PI);
      window(0.09, 0.24, x + (Math.sign(x) * TOWER) / 2, 0.92, z, x > 0 ? Math.PI / 2 : -Math.PI / 2);
      k++;
    }
  }
  b.add(DONJON, D_TOP, DONJON, 0, 0, 0, { bevel: 0.022, seg: 0.25 });
  quoins(b, DONJON, 0, 0, 0.98, D_TOP - 0.12, 6);
  crown(b, DONJON, 0, 0, D_TOP, { corbels: 5, flare: 0.08 });
  for (let s = 0; s < 4; s++) {
    const a = (s * Math.PI) / 2;
    for (const o of [-0.2, 0.2]) window(0.13, 0.32, Math.sin(a) * (DONJON / 2) + Math.cos(a) * o, 1.55, Math.cos(a) * (DONJON / 2) - Math.sin(a) * o, a);
  }
  // Gatehouse: two slim piers and a lintel around a deep arch.
  for (const s of [-1, 1]) {
    b.add(0.17, 0.82, 0.3, s * 0.27, -0.06, 0.84, { bevel: 0.018, seg: 0.25 });
    b.add(0.21, 0.05, 0.34, s * 0.27, 0.75, 0.84, { bevel: 0.014, tint: [1.12, 1.1, 1.05], under: true });
    b.add(0.13, 0.12, 0.13, s * 0.27, 0.79, 0.92, { bevel: 0.016 });
  }
  b.add(0.4, 0.2, 0.2, 0, 0.56, 0.84, { bevel: 0.012, under: true });
  b.add(0.42, 0.05, 0.12, 0, -0.01, 1.0, { bevel: 0.015, tint: [0.95, 0.93, 0.9] });
  b.addGeometry(archFrame(0.3, 0.5, 0.045, 0.06).translate(0, 0.03, 0.9), [1.15, 1.12, 1.06]);
  const stone = b.build({ reach: 0.6 });

  // The dark passage behind the gate, and the iron grille across it.
  const passage = new THREE.ShapeGeometry(archShape(0.36, 0.53), 6).translate(0, 0, 0.765);
  const bars = [...grille];
  for (const x of [-0.11, -0.055, 0, 0.055, 0.11]) bars.push(new THREE.BoxGeometry(0.016, Math.abs(x) > 0.1 ? 0.42 : 0.5, 0.016).translate(x, 0.28, 0.9));
  for (const y of [0.14, 0.25, 0.36]) bars.push(new THREE.BoxGeometry(0.3, 0.016, 0.016).translate(0, y, 0.905));
  // The towers' flagpoles. The donjon's stands apart (models.js).
  const poles = [];
  for (const z of [-T_AT, T_AT]) for (const x of [-T_AT, T_AT]) poles.push(new THREE.CylinderGeometry(0.012, 0.016, 0.62, 5).translate(x, T_TOP + 0.38, z));

  // Cloth in the holder's color: pennants on the towers, long banners beside
  // the gate and on the donjon, and a canopy that shows from straight above.
  const cloth = [];
  for (const z of [-T_AT, T_AT]) {
    for (const x of [-T_AT, T_AT]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.12, 0, 0, -0.12, 0, 0.46, 0, 0.05], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(6), 2));
      g.computeVertexNormals();
      cloth.push(g.rotateY(-0.25 + x * 0.3).translate(x, T_TOP + 0.55, z));
    }
  }
  const hanging = (w, h, x, y, z, turn) => {
    const s = new THREE.Shape([[-w / 2, 0], [-w / 2, -h], [0, -h + w * 0.45], [w / 2, -h], [w / 2, 0]].map(([a, c]) => new THREE.Vector2(a, c)));
    cloth.push(new THREE.ShapeGeometry(s).rotateY(turn).translate(x, y, z));
  };
  for (const s of [-1, 1]) hanging(0.2, 0.62, s * T_AT, 0.86, T_AT + TOWER / 2 + 0.03, 0);
  for (let s = 0; s < 4; s++) {
    const a = (s * Math.PI) / 2;
    hanging(0.17, 0.72, Math.sin(a) * (DONJON / 2 + 0.03), 2.12, Math.cos(a) * (DONJON / 2 + 0.03), a);
  }
  const canopy = new THREE.ConeGeometry(0.5, 0.26, 4, 1, true).rotateY(Math.PI / 4).translate(0, D_TOP + 0.36, 0);
  cloth.push(canopy);
  const plain = (list) =>
    mergeGeometries(
      list.map((g) => {
        const o = g.index ? g.toNonIndexed() : g;
        for (const n of Object.keys(o.attributes)) if (!['position', 'normal', 'uv'].includes(n)) o.deleteAttribute(n);
        return o;
      }),
    );
  return { stone, glass: plain(glass), passage, bars: plain(bars), poles: plain(poles), cloth: plain(cloth) };
}
