import * as THREE from 'three';
import { makeFbm } from './texgen.js';
import { canLoad, loadTexture } from './surfaces.js';
import { WATER_Y } from './terrain.js';

// Billboard particles from an atlas (an image, painted in code until it loads;
// both have the same layout), in two pools: one
// alpha-blended (smoke, dust, spray) and one additive (fire, sparks, glows).
// Frames: 0 smoke puff, 1 flame, 2 glow, 3 ring (drawn flat on the ground).

export const FRAME = { SMOKE: 0, FLAME: 1, GLOW: 2, RING: 3 };

const LOBES = [
  [0.5, 0.55, 0.3],
  [0.36, 0.45, 0.2],
  [0.64, 0.44, 0.21],
  [0.5, 0.34, 0.2],
  [0.4, 0.64, 0.18],
  [0.62, 0.64, 0.18],
];
const smooth01 = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function paintAtlas(cell = 64) {
  const size = cell * 2;
  const data = new Uint8Array(size * size * 4);
  const n = makeFbm(11, 4, 4);
  const n2 = makeFbm(23, 6, 4);
  for (let f = 0; f < 4; f++) {
    const ox = (f % 2) * cell;
    const oy = Math.floor(f / 2) * cell;
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const u = (x + 0.5) / cell;
        const v = (y + 0.5) / cell;
        const dx = u - 0.5;
        const dy = v - 0.5;
        const r = Math.sqrt(dx * dx + dy * dy) * 2;
        let a = 0;
        let lum = 1;
        if (f === 0) {
          // Billowy puff: a few overlapping soft lobes, lit from above.
          const t = n(u, v);
          let d = 1e9;
          for (const [cx, cy, cr] of LOBES) d = Math.min(d, Math.hypot(u - cx, v - cy) / cr);
          a = 1 - smooth01(0.55, 1.0, d + (t - 0.5) * 0.5);
          a *= 0.75 + t * 0.4;
          lum = 0.62 + (0.5 - dy) * 0.55 + (t - 0.5) * 0.35;
        } else if (f === 1) {
          const t = n2(u, v);
          const stretch = Math.sqrt(dx * dx * 1.6 + (dy + 0.08) * (dy + 0.08) * 0.8) * 2;
          a = Math.max(0, 1 - stretch * (0.8 + t * 0.5)) ** 1.2;
          lum = 0.6 + a * 0.6;
        } else if (f === 2) {
          a = Math.max(0, 1 - r) ** 2.4;
        } else {
          a = Math.exp(-((r - 0.78) ** 2) * 90) * (r < 1 ? 1 : 0);
        }
        const i = ((oy + y) * size + ox + x) * 4;
        const l = Math.round(Math.min(1, Math.max(0, lum)) * 255);
        data[i] = data[i + 1] = data[i + 2] = l;
        data[i + 3] = Math.round(Math.min(1, Math.max(0, a)) * 255);
      }
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iColor;
attribute vec3 iData; // size, rotation, frame + 4 * flat
varying vec2 vUv;
varying vec4 vColor;
varying float vRise; // height over the sea, in fade lengths
void main() {
  float frame = mod(iData.z, 4.0);
  float flatOnGround = step(3.5, iData.z);
  float c = cos(iData.y);
  float s = sin(iData.y);
  vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * iData.x;
  vUv = (uv + vec2(mod(frame, 2.0), floor(frame / 2.0))) * 0.5;
  vColor = iColor;
  vRise = 1.0;
  vec4 mv;
  if (flatOnGround > 0.5) {
    mv = viewMatrix * vec4(iPos + vec3(q.x, 0.0, -q.y), 1.0); // facing up
  } else {
    mv = viewMatrix * vec4(iPos, 1.0);
    mv.xy += q;
    // Seen from low down, a puff standing in the sea would end in a hard line
    // where the water cuts it, so it thins out just above. From high up it
    // lies flatter than that and needs no help.
    float low = smoothstep(0.75, 0.95, viewMatrix[1].y);
    float y = iPos.y + dot(viewMatrix[1].xy, q);
    vRise = mix(1.0, (y - SEA) / clamp(iData.x * 0.4, 0.05, 0.6), low);
  }
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
uniform sampler2D atlas;
uniform float additive;
varying vec2 vUv;
varying vec4 vColor;
varying float vRise;
void main() {
  vec4 t = texture2D(atlas, vUv);
  float a = t.a * vColor.a * smoothstep(0.0, 1.0, vRise);
  if (a < 0.003) discard;
  if (additive > 0.5) gl_FragColor = vec4(vColor.rgb * a, 1.0);
  else gl_FragColor = vec4(vColor.rgb * t.rgb * a, a);
}
`;

class Pool {
  constructor(scene, atlas, capacity, additive) {
    this.capacity = capacity;
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aData = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.aPos);
    geo.setAttribute('iColor', this.aColor);
    geo.setAttribute('iData', this.aData);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      defines: { SEA: WATER_Y.toFixed(3) },
      fragmentShader: FRAG,
      uniforms: { atlas, additive: { value: additive ? 1 : 0 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.CustomBlending : THREE.NormalBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    if (!additive) {
      mat.blending = THREE.CustomBlending;
      mat.blendSrc = THREE.OneFactor;
      mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    }
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 6 : 5;
    scene.add(this.mesh);
    this.list = [];
  }

  add(p) {
    if (this.list.length >= this.capacity) return;
    this.list.push(p);
  }

  update(dt, groundAt) {
    const L = this.list;
    let w = 0;
    const P = this.aPos.array;
    const C = this.aColor.array;
    const D = this.aData.array;
    for (let r = 0; r < L.length; r++) {
      const p = L[r];
      p.age += dt;
      if (p.age >= p.life) continue;
      const t = p.age / p.life;
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vy = p.vy * drag - p.g * dt;
      p.vz *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.collide) {
        const gy = groundAt(p.x, p.z);
        if (p.y < gy) {
          p.y = gy;
          p.vy *= -0.2;
          p.vx *= 0.5;
          p.vz *= 0.5;
        }
      }
      p.rot += p.spin * dt;
      L[w++] = p;
      const k = w - 1;
      P[k * 3] = p.x;
      P[k * 3 + 1] = p.y;
      P[k * 3 + 2] = p.z;
      // Fade in quickly, out smoothly; color can shift toward `c2`.
      const fadeIn = Math.min(1, t / p.fadeIn);
      const fadeOut = 1 - Math.pow(t, p.fadePow);
      const ct = Math.min(1, t * p.shift);
      C[k * 4] = p.r + (p.r2 - p.r) * ct;
      C[k * 4 + 1] = p.gC + (p.g2 - p.gC) * ct;
      C[k * 4 + 2] = p.b + (p.b2 - p.b) * ct;
      C[k * 4 + 3] = p.a * fadeIn * fadeOut;
      D[k * 3] = p.size0 + (p.size1 - p.size0) * (1 - (1 - t) * (1 - t));
      D[k * 3 + 1] = p.rot;
      D[k * 3 + 2] = p.frame + (p.flat ? 4 : 0);
    }
    L.length = w;
    this.mesh.geometry.instanceCount = w;
    if (w) {
      this.aPos.needsUpdate = true;
      this.aColor.needsUpdate = true;
      this.aData.needsUpdate = true;
    }
  }

  clear() {
    this.list.length = 0;
    this.mesh.geometry.instanceCount = 0;
  }
}

const tmpC = new THREE.Color();
const tmpC2 = new THREE.Color();

// Spawns a particle. Options (all optional):
//  frame, color, color2, shift (how fast color moves to color2), alpha,
//  size, grow (end size), life, vel [x,y,z], spread (random velocity),
//  gravity (negative rises), drag, spin, lean (stay upright, give or take this
//  angle), flat, collide, intensity.
export class Particles {
  constructor(scene, capacity) {
    const atlas = { value: paintAtlas(64) };
    if (canLoad()) loadTexture('particles.webp').then((t) => { atlas.value = t; }, () => {});
    this.alpha = new Pool(scene, atlas, Math.round(capacity * 0.6), false);
    this.add = new Pool(scene, atlas, Math.round(capacity * 0.4), true);
    this.groundAt = () => -10;
  }

  spawn(x, y, z, o = {}) {
    const additive = o.frame === FRAME.FLAME || o.frame === FRAME.GLOW || o.additive;
    const pool = additive && !o.alphaBlend ? this.add : this.alpha;
    const sp = o.spread ?? 0.5;
    const v = o.vel || [0, 0, 0];
    tmpC.set(o.color ?? 0xffffff);
    tmpC2.set(o.color2 ?? o.color ?? 0xffffff);
    const k = o.intensity ?? 1;
    const jitter = o.jitter ?? 0;
    const life = (o.life ?? 1) * (1 + (Math.random() - 0.5) * 0.4);
    pool.add({
      x: x + (Math.random() - 0.5) * jitter,
      y: y + (Math.random() - 0.5) * jitter * 0.5,
      z: z + (Math.random() - 0.5) * jitter,
      vx: v[0] + (Math.random() - 0.5) * 2 * sp,
      vy: v[1] + (Math.random() - 0.5) * 2 * sp * (o.spreadY ?? 1),
      vz: v[2] + (Math.random() - 0.5) * 2 * sp,
      g: o.gravity ?? 0,
      drag: o.drag ?? 1.5,
      age: 0,
      life,
      size0: (o.size ?? 0.5) * (0.75 + Math.random() * 0.5),
      size1: (o.grow ?? o.size ?? 0.5) * (0.75 + Math.random() * 0.5),
      rot: o.lean ? (Math.random() - 0.5) * 2 * o.lean : Math.random() * Math.PI * 2,
      spin: (o.spin ?? 0.6) * (Math.random() - 0.5) * 2,
      frame: o.frame ?? FRAME.SMOKE,
      flat: !!o.flat,
      collide: !!o.collide,
      r: tmpC.r * k,
      gC: tmpC.g * k,
      b: tmpC.b * k,
      r2: tmpC2.r * k,
      g2: tmpC2.g * k,
      b2: tmpC2.b * k,
      shift: o.shift ?? 1,
      a: o.alpha ?? 1,
      fadeIn: o.fadeIn ?? 0.08,
      fadePow: o.fadePow ?? 1.6,
    });
  }

  update(dt) {
    this.alpha.update(dt, this.groundAt);
    this.add.update(dt, this.groundAt);
  }

  clear() {
    this.alpha.clear();
    this.add.clear();
  }
}
