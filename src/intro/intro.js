import * as THREE from 'three';
import { makePost } from '../render/post.js';
import { LOGO, MAP, DEPTH, parseRings, letterGeometry, edgeGeometry, pointAt, logoMap, toWorld } from './letters.js';
import { T, along, burnt, burnTime, cameraKeys, clamp, liftAt, smooth } from './timeline.js';
import { edgeShader, flareShader, letterShader, sparkShader, stoneShader, wallShader } from './shaders.js';

// The studio's logo at the start of the game. A fuse burns round the edges of
// seven iron letters, they go white hot, strike the wall, cool through the
// colours of tempered steel and turn to gold, and the camera goes through the
// eye of the big E into the dark. Drawn on the game's own canvas; everything
// is worked out from the time, so any moment can be drawn by itself.

const WALL = -DEPTH - 0.06;
const STAR = toWorld(1604, 238); // the last E's upper tip, where the light ends

// The camera distance at which the logo is as big as #studio in index.html
// shows it: 92% of the width or 60% of the height, whichever is less.
export function frontDistance(fov, aspect) {
  const wide = Math.min(0.92, (0.6 / aspect) * (LOGO.w / LOGO.h)); // of the screen's width
  const across = (LOGO.w * LOGO.scale) / wide;
  return across / aspect / 2 / Math.tan((fov * Math.PI) / 360);
}

// A steady stream of numbers, so the sparks fly the same way every time.
function dice(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function sparks(letters, share) {
  const rnd = dice(77);
  const from = [];
  const thrown = [];
  const life = [];
  const fall = [];
  const add = (p, v, l, g) => {
    from.push(...p);
    thrown.push(...v);
    life.push(...l);
    fall.push(g);
  };
  // Off the burning fuse.
  letters.forEach((rings, i) => {
    for (const ring of rings) {
      const n = Math.round((ring === rings[0] ? 130 : 45) * share);
      for (let j = 0; j < n; j++) {
        const k = rnd();
        const p = pointAt(ring, k, j % 2 ? 1 : -1);
        const a = rnd() * Math.PI * 2;
        const v = 1 + rnd() * rnd() * 7;
        add([p[0], p[1], 0.03], [Math.cos(a) * v, Math.sin(a) * v + 1.2, rnd() * 5], [burnTime(i, k), 0.25 + rnd() * 0.6, 0.012 + rnd() * 0.012, 2.5], 3.5);
      }
    }
  });
  // The strike throws them off every edge.
  const edges = letters.flat().flat();
  for (let j = 0; j < 800 * share; j++) {
    const p = edges[Math.floor(rnd() * edges.length)];
    const a = Math.atan2(p[1], p[0]) + (rnd() - 0.5) * 2.4;
    const v = 3 + rnd() * rnd() * 26;
    add([p[0], p[1], -0.2], [Math.cos(a) * v, Math.sin(a) * v + 2, 1 + rnd() * rnd() * 22], [T.slam + rnd() * 0.04, 0.5 + rnd() * 1.5, 0.014 + rnd() * 0.024, 1.8], 2.2);
  }
  // Behind the edge of light as it gilds the letters.
  for (let j = 0; j < 160 * share; j++) {
    const p = edges[Math.floor(rnd() * edges.length)];
    const at = T.gild + ((gildAt(p) + 10) / 20) * (T.gilded - T.gild);
    add([p[0], p[1], 0.03], [1 + rnd() * 5, (rnd() - 0.3) * 4, rnd() * 4], [at, 0.3 + rnd() * 0.7, 0.01 + rnd() * 0.01, 2.5], 1.5);
  }
  // Embers drifting up all the way through.
  for (let j = 0; j < 150 * share; j++) {
    add([(rnd() - 0.5) * 24, -6 + rnd() * 10, WALL + rnd() * 7], [(rnd() - 0.5) * 0.8, 0.4 + rnd() * 1.1, (rnd() - 0.5) * 0.4], [-2 + rnd() * 6.5, 1.5 + rnd() * 2.5, 0.01 + rnd() * 0.014, 0.05], 0);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('from', new THREE.InstancedBufferAttribute(new Float32Array(from), 3));
  g.setAttribute('thrown', new THREE.InstancedBufferAttribute(new Float32Array(thrown), 3));
  g.setAttribute('life', new THREE.InstancedBufferAttribute(new Float32Array(life), 4));
  g.setAttribute('fall', new THREE.InstancedBufferAttribute(new Float32Array(fall), 1));
  g.instanceCount = fall.length;
  return g;
}

// The edge of light leans, as the shader's does.
const gildAt = (p) => p[0] + 0.45 * p[1];

export class StudioIntro {
  // `paths` are the letters' SVG outlines, `q` the graphics tier. `flashes` off
  // keeps the strike from lighting up the whole screen. `onEnd(skipped)` is
  // called once, on a black screen.
  constructor({ renderer, paths, q, sound, flashes = true, onEnd }) {
    Object.assign(this, { renderer, sound, flashes, onEnd });
    this.playing = false;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x030304);
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
    this.trash = [];
    const keep = (x) => {
      this.trash.push(x);
      return x;
    };
    const s = LOGO.scale;
    const box = new THREE.Vector4(-(LOGO.w / 2 + MAP.pad) * s, -(LOGO.h / 2 + MAP.pad) * s, (LOGO.w + 2 * MAP.pad) * s, (LOGO.h + 2 * MAP.pad) * s);
    const map = keep(logoMap(paths));
    const rings = paths.map(parseRings);
    const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    this.t = { value: 0 };
    this.letters = rings.map((r) => {
      const xs = r[0].map((p) => p[0]);
      const metal = keep(
        new THREE.ShaderMaterial({
          ...letterShader,
          uniforms: { uMap: { value: map }, uMapBox: { value: box }, uT: this.t, uFront: { value: 0 }, uHeat: { value: 0 }, uCool: { value: 0 }, uGild: { value: -99 } },
        }),
      );
      const edge = keep(
        new THREE.ShaderMaterial({ ...edgeShader, ...glow, side: THREE.DoubleSide, uniforms: { uT: this.t, uBurnt: { value: 0 }, uEmber: { value: 1 } } }),
      );
      const group = new THREE.Group();
      group.add(new THREE.Mesh(keep(letterGeometry(r)), metal), new THREE.Mesh(keep(edgeGeometry(r)), edge));
      this.scene.add(group);
      return { group, metal: metal.uniforms, edge: edge.uniforms, min: Math.min(...xs), max: Math.max(...xs) };
    });

    this.stone = keep(new THREE.WebGLRenderTarget(1024, 512, { depthBuffer: false }));
    this.stone.texture.wrapS = this.stone.texture.wrapT = THREE.MirroredRepeatWrapping;
    this.drawStone();
    const wall = keep(
      new THREE.ShaderMaterial({
        ...wallShader,
        uniforms: { uMap: { value: map }, uStone: { value: this.stone.texture }, uMapBox: { value: box }, uFire: { value: 0 }, uGlow: { value: 0 }, uLit: { value: -20 }, uShock: { value: -1 } },
      }),
    );
    this.wall = wall.uniforms;
    const slab = new THREE.Mesh(keep(new THREE.PlaneGeometry(120, 120)), wall);
    slab.position.z = WALL;
    this.scene.add(slab);

    this.sparkMat = keep(new THREE.ShaderMaterial({ ...sparkShader, ...glow, side: THREE.DoubleSide, uniforms: { uT: this.t, uAspect: { value: 1 }, uPixel: { value: 0.002 } } }));
    this.sparks = new THREE.Mesh(keep(sparks(rings, q.particles >= 1400 ? 1 : 0.6)), this.sparkMat);
    const quad = keep(new THREE.PlaneGeometry(2, 2));
    const flare = (color, star) => {
      const m = keep(
        new THREE.ShaderMaterial({ ...flareShader, ...glow, depthTest: false, uniforms: { uAt: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector2(1, 1) }, uPower: { value: 0 }, uStar: { value: star }, uHaze: { value: star ? 0.06 : 0.22 }, uColor: { value: new THREE.Color(...color) } } }),
      );
      const mesh = new THREE.Mesh(quad, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      this.scene.add(mesh);
      return { mesh, u: m.uniforms };
    };
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 1;
    this.scene.add(this.sparks);
    this.burst = flare([1, 0.62, 0.3], 0);
    this.star = flare([1, 0.86, 0.6], 1);

    this.post = makePost(renderer, this.scene, this.camera, q);
    if (this.post) {
      this.post.bloom.threshold = 1.3;
      this.post.bloom.strength = 0.16;
      this.post.bloom.radius = 0.45;
      this.post.setEra({ sat: 1.05, tint: [1, 1, 1] });
    }
    this.size = new THREE.Vector2();
  }

  drawStone() {
    const m = new THREE.ShaderMaterial(stoneShader);
    const g = new THREE.PlaneGeometry(2, 2);
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    const { renderer } = this;
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(this.stone);
    renderer.render(mesh, this.camera);
    renderer.setRenderTarget(was);
    m.dispose();
    g.dispose();
  }

  // Draws one frame early, behind the cover, so the first real one is quick.
  warm() {
    this.draw(T.slam + 0.05);
  }

  start() {
    this.playing = true;
    this.time = 0;
    this.leaving = null;
    this.sound?.begin();
  }

  // `dt` is the real time gone by, so the picture stays with the sound.
  frame(dt) {
    this.time += dt;
    this.sound?.follow(this.time);
    if (this.leaving !== null) this.leaving += dt;
    const out = this.leaving === null ? 0 : clamp(this.leaving / 0.3);
    this.draw(Math.min(this.time, T.end), 1 - out);
    if (this.time >= T.end || out >= 1) this.finish();
  }

  skip() {
    if (!this.playing || this.leaving !== null) return;
    this.leaving = 0;
    this.sound?.stop();
  }

  draw(t, light = 1) {
    const { renderer, camera } = this;
    this.t.value = t;
    // The camera.
    renderer.getSize(this.size);
    const aspect = this.size.x / this.size.y;
    const upright = aspect < 1;
    const fov = upright ? 50 : 35;
    if (camera.aspect !== aspect || camera.fov !== fov) {
      camera.aspect = aspect;
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    const px = renderer.getPixelRatio();
    if (this.post && (this.fitted !== `${this.size.x} ${this.size.y} ${px}`)) {
      this.fitted = `${this.size.x} ${this.size.y} ${px}`;
      this.post.setSize(this.size.x, this.size.y);
    }
    const [x, y, z, tx, ty, tz] = along(cameraKeys(frontDistance(fov, aspect), upright), t);
    const since = t - T.slam;
    const jolt = since > 0 ? Math.exp(-since * 5.5) * 0.014 * z : 0;
    camera.position.set(x + Math.sin(t * 71) * jolt, y + Math.sin(t * 83 + 1) * jolt, z);
    camera.up.set(Math.sin(t * 59) * jolt * 0.04, 1, 0);
    camera.lookAt(tx + Math.sin(t * 67) * jolt * 0.5, ty, tz);

    // The letters.
    const hot = smooth(T.fuse, T.lift, t);
    const gild = -11 + 22 * clamp((t - T.gild) / (T.gilded - T.gild));
    let lit = -12;
    this.letters.forEach((l, i) => {
      const b = burnt(i, t);
      const { metal, edge } = l;
      metal.uFront.value = l.min - 0.3 + b * (l.max - l.min + 1.8) + 2.5 * smooth(T.lift - 0.4, T.lift + 0.1, t);
      metal.uHeat.value = b > 0 ? 0.6 + 0.36 * smooth(T.lift - 0.35, T.slam, t) : 0;
      metal.uCool.value = since > 0 ? clamp((since - 0.12 - i * 0.02) / 1.15) : 0;
      metal.uGild.value = t < T.gild ? -99 : t >= T.gilded ? 99 : gild;
      edge.uBurnt.value = b;
      const settled = 0.08 + 0.04 * Math.sin(t * 5 + i);
      edge.uEmber.value = since > 0 ? Math.max(settled, 0.7 - since * 0.7) : b > 0 ? 0.7 : 0.55 + 0.2 * Math.sin(t * 9);
      l.group.position.z = liftAt(i, t);
      if (b > 0) lit = Math.max(lit, l.min + b * (l.max - l.min));
    });

    // What they light.
    const w = this.wall;
    w.uFire.value = since < 0 ? 0.4 * hot + 0.25 * smooth(T.lift, T.slam, t) : 1.1 * Math.exp(-since * 1.9);
    w.uLit.value = since > 0 ? 40 : lit;
    w.uGlow.value = smooth(T.gild, T.gilded + 0.2, t) * (0.6 + 0.06 * Math.sin(t * 7));
    w.uShock.value = since;
    this.sparkMat.uniforms.uAspect.value = aspect;
    this.sparkMat.uniforms.uPixel.value = 1 / (this.size.y * px);

    // Flares: the strike, then the light coming off the last tip.
    const front = this.burst.u;
    front.uPower.value = since > 0 ? 1.6 * Math.exp(-since * 9) * (this.flashes ? 1 : 0.35) : 0;
    front.uAt.value.set(0, 0, 0.4);
    front.uSize.value.set(16, 9);
    const tip = this.star.u;
    const glint = t - T.gilded + 0.06;
    tip.uPower.value = glint > 0 && t < T.dive + 0.3 ? 2.2 * Math.min(1, glint / 0.07) * Math.exp(-Math.max(0, glint - 0.07) * 3.2) : 0;
    tip.uAt.value.set(STAR[0], STAR[1], 0.15);
    const wide = upright ? 5.2 : 3.6;
    tip.uSize.value.set(wide, wide);
    this.burst.mesh.visible = front.uPower.value > 0.01;
    this.star.mesh.visible = tip.uPower.value > 0.01;

    // Up from the still picture, a jump at the strike, and dark at the end.
    const pop = since > 0 && this.flashes ? 1.1 * Math.exp(-since * 14) : 0;
    const was = renderer.toneMappingExposure;
    renderer.toneMappingExposure = (1 + pop) * (1 - smooth(T.end - 0.42, T.end - 0.06, t)) * light;
    if (this.post) this.post.render(0);
    else renderer.render(this.scene, camera);
    renderer.toneMappingExposure = was;
  }

  finish() {
    if (!this.playing) return;
    this.playing = false;
    this.dispose();
    this.onEnd?.();
  }

  dispose() {
    for (const x of this.trash) x.dispose();
    if (this.post) {
      for (const p of this.post.composer.passes) p.dispose?.();
      this.post.composer.dispose();
      for (const rt of [this.post.composer.renderTarget1, this.post.composer.renderTarget2]) rt.depthTexture?.dispose();
    }
    this.trash = [];
  }
}
