import * as THREE from 'three';

// Gradient sky dome with a sun glow, used both as the visible backdrop and,
// baked through PMREM, as the image-based lighting for every PBR surface.
function makeSkyDome(radius, disc = 1) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      ground: { value: new THREE.Color() },
      sunColor: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunGlow: { value: 1 },
      disc: { value: disc },
      // The broken sky: a second sky past a glowing crack, which has opened
      // `rift` of the way (0..1). `riftDir` points to the second side.
      rift: { value: 0 },
      riftDir: { value: new THREE.Vector3(1, 0, 0) },
      zenithB: { value: new THREE.Color() },
      horizonB: { value: new THREE.Color() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float rift; uniform vec3 riftDir; uniform vec3 zenithB; uniform vec3 horizonB;
      uniform vec3 zenith; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunColor; uniform vec3 sunDir; uniform float sunGlow; uniform float disc;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 hor = horizon;
        vec3 zen = zenith;
        float glow = 0.0;
        if (rift > 0.0) {
          // A jagged line across the sky, tearing up from the horizon.
          float w = d.y * 7.0;
          float jag = (abs(fract(w) - 0.5) - 0.25) * 0.16 + (abs(fract(w * 2.7 + 0.3) - 0.5) - 0.25) * 0.08 + sin(d.y * 23.0) * 0.01;
          float e = dot(d, riftDir) + jag;
          float open = smoothstep(0.0, 0.12, rift * 1.25 - max(d.y, 0.0));
          float side = smoothstep(-0.006, 0.006, e) * open;
          hor = mix(hor, horizonB, side);
          zen = mix(zen, zenithB, side);
          glow = (exp(-abs(e) * 90.0) * 2.6 + exp(-abs(e) * 11.0) * 0.4) * open * smoothstep(-0.12, 0.02, h);
        }
        vec3 c = h > 0.0 ? mix(hor, zen, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(hor, ground, smoothstep(0.0, 0.25, -h));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        c += sunColor * (pow(s, 8.0) * 0.35 + pow(s, 64.0) * 1.2) * sunGlow;
        c += sunColor * smoothstep(0.9993, 0.9997, s) * 30.0 * sunGlow * disc;
        c += vec3(0.72, 0.66, 1.0) * glow;
        gl_FragColor = vec4(c, 1.0);
        // Does nothing when post-processing or the bake draws the sky; when it
        // goes straight to the screen (Low), it keeps sky and fog in step.
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), material);
  mesh.frustumCulled = false;
  return mesh;
}

// Per-era sky, sun and grade: clear ancient mornings, warm hazy gunpowder
// afternoons, a smoky industrial day and a cool modern dusk. `azim` is the
// sun's bearing in degrees: 0 is behind the default camera, 90 to the right,
// so faces turned to the player are lit.
export const ERA_LIGHT = [
  { elev: 42, azim: 48, sun: 0xfff0d6, sunI: 3.0, hemiSky: 0xcfe4ff, hemiGround: 0x5a6640, hemiI: 0.55, zenith: 0x5d93d6, ground: 0x5a6a48, fog: 0xa9c9e4, exposure: 0.95, env: 0.9, sat: 1.08, tint: [1.0, 1.0, 1.0] },
  { elev: 38, azim: 54, sun: 0xffe9c4, sunI: 3.0, hemiSky: 0xd4e2f4, hemiGround: 0x5e6440, hemiI: 0.55, zenith: 0x6c97c8, ground: 0x5e6648, fog: 0xb3c8da, exposure: 0.95, env: 0.9, sat: 1.05, tint: [1.02, 1.0, 0.97] },
  { elev: 32, azim: 60, sun: 0xffdcaa, sunI: 2.9, hemiSky: 0xdcdcd8, hemiGround: 0x625e40, hemiI: 0.55, zenith: 0x8aa2b8, ground: 0x66604a, fog: 0xc2c3be, exposure: 0.95, env: 0.85, sat: 1.0, tint: [1.04, 1.0, 0.94] },
  { elev: 28, azim: 64, sun: 0xffcf96, sunI: 2.8, hemiSky: 0xd8d0c4, hemiGround: 0x5e5638, hemiI: 0.55, zenith: 0x9aa3ac, ground: 0x625a46, fog: 0xc4bcae, exposure: 0.95, env: 0.8, sat: 0.97, tint: [1.05, 1.0, 0.92] },
  { elev: 36, azim: 45, sun: 0xf2e6d2, sunI: 2.5, hemiSky: 0xbcc0c4, hemiGround: 0x4c4c40, hemiI: 0.6, zenith: 0x8a9098, ground: 0x4e4e46, fog: 0xa9abaa, exposure: 0.95, env: 0.8, sat: 0.88, tint: [1.0, 0.99, 0.97] },
  { elev: 20, azim: 70, sun: 0xffb98a, sunI: 2.7, hemiSky: 0x8fa6c8, hemiGround: 0x3e4438, hemiI: 0.6, zenith: 0x3f5f92, ground: 0x3a4038, fog: 0x8d9cb4, exposure: 1.0, env: 0.9, sat: 1.0, tint: [0.97, 0.98, 1.05] },
];

// What a storm and a night siege turn each era's light toward. Night is kept
// bright enough to play by on a phone outdoors. The moon stands where the sun
// did, so shadows don't swing round.
export const STORM_LIGHT = { sun: 0xb0bcc8, sunI: 0.75, hemiSky: 0x94a2b0, hemiGround: 0x4a4e4c, hemiI: 0.95, zenith: 0x3c4650, ground: 0x3a4240, fog: 0x66727c, exposure: 0.95, env: 0.5, sat: 0.82, tint: [0.95, 1.0, 1.04], glow: 0 };
export const NIGHT_LIGHT = { sun: 0xa8c4ff, sunI: 1.15, hemiSky: 0x6f90d8, hemiGround: 0x2c3440, hemiI: 0.7, zenith: 0x0c1834, ground: 0x141c28, fog: 0x1e3050, exposure: 1.0, env: 0.2, sat: 0.9, tint: [0.92, 0.98, 1.1], glow: 0.35 };

const COLORS = ['sun', 'hemiSky', 'hemiGround', 'zenith', 'ground', 'fog'];
const LEVELS = ['sunI', 'hemiI', 'exposure', 'env', 'sat', 'glow'];

// `L` with `storm` and `night` (0..1 each) worked in. Colors come out as
// THREE.Color.
export function weatherLight(L, storm, night) {
  const out = {};
  for (const k of COLORS) out[k] = new THREE.Color(L[k]).lerp(new THREE.Color(STORM_LIGHT[k]), storm).lerp(new THREE.Color(NIGHT_LIGHT[k]), night);
  const mix = (a, b, c) => { const s = a + (b - a) * storm; return s + (c - s) * night; };
  for (const k of LEVELS) out[k] = mix(L[k] ?? 1, STORM_LIGHT[k], NIGHT_LIGHT[k]);
  out.tint = L.tint.map((v, i) => mix(v, STORM_LIGHT.tint[i], NIGHT_LIGHT.tint[i]));
  return out;
}

// Light `k` of the way from A to B.
export function mixLight(A, B, k) {
  const out = { ...A };
  for (const c of COLORS) out[c] = new THREE.Color(A[c]).lerp(new THREE.Color(B[c]), k);
  for (const l of LEVELS) out[l] = THREE.MathUtils.lerp(A[l] ?? 1, B[l] ?? 1, k);
  out.tint = A.tint.map((v, i) => THREE.MathUtils.lerp(v, B.tint[i], k));
  return out;
}

export function eraLight(stage) {
  return ERA_LIGHT[Math.min(Math.max(stage, 1), ERA_LIGHT.length) - 1];
}

// Owns the sky dome, sun, fill light and the image-based lighting baked from
// the sky. apply(stage, center) re-dresses it for an era.
export class Environment {
  constructor(renderer, scene, shadowSize, softShadows) {
    this.renderer = renderer;
    this.scene = scene;
    this.sky = makeSkyDome(250);
    this.sky.renderOrder = -1;
    scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 0.5);
    scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    const r = 27;
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 140 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = softShadows ? 3 : 1;
    sun.shadow.blurSamples = 12;
    this.sun = sun;
    scene.add(sun, sun.target);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    // The sun's own highlight comes from the directional light, so the baked
    // environment leaves the disc out to avoid doubled glare.
    this.envSky = makeSkyDome(40, 0);
    this.envScene.add(this.envSky);
    this.envRT = null;
    this.sunDir = new THREE.Vector3();
    this.current = ERA_LIGHT[0];
  }

  apply(stage, cx, cz) {
    const L = eraLight(stage);
    this.stage = stage;
    this.current = L;
    const phi = THREE.MathUtils.degToRad(90 - L.elev);
    const theta = THREE.MathUtils.degToRad(L.azim);
    this.sunDir.setFromSphericalCoords(1, phi, theta);

    for (const sky of [this.sky, this.envSky]) {
      const u = sky.material.uniforms;
      u.zenith.value.setHex(L.zenith);
      u.horizon.value.setHex(L.fog);
      u.ground.value.setHex(L.ground);
      u.sunColor.value.setHex(L.sun);
      u.sunDir.value.copy(this.sunDir);
    }
    this.sky.position.set(cx, 0, cz);

    this.sun.color.setHex(L.sun);
    this.sun.intensity = L.sunI;
    this.sun.position.set(cx + this.sunDir.x * 60, this.sunDir.y * 60, cz + this.sunDir.z * 60);
    this.sun.target.position.set(cx, 0, cz);
    this.hemi.color.setHex(L.hemiSky);
    this.hemi.groundColor.setHex(L.hemiGround);
    this.hemi.intensity = L.hemiI;

    const kept = this.bakes?.get(stage);
    if (this.envRT && !this.bakes) this.envRT.dispose();
    this.envRT = kept || this.pmrem.fromScene(this.envScene, 0.02);
    this.bakes?.set(stage, this.envRT);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = L.env;
    this.scene.fog.color.setHex(L.fog);
    this.renderer.toneMappingExposure = L.exposure;
    this.sky.material.uniforms.sunGlow.value = 1;
    this.weatherKey = '0 0 0';
    this.broken = null;
    this.sky.material.uniforms.rift.value = 0;
  }

  // The baked skies live only in graphics memory. When the browser has dropped
  // that and given it back, they have to be baked again.
  restore() {
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.bakes?.clear();
    this.envRT = this.pmrem.fromScene(this.envScene, 0.02);
    this.bakes?.set(this.stage, this.envRT);
    this.scene.environment = this.envRT.texture;
  }

  // Splits the sky between two eras, for as long as this stage lasts.
  breakSky(eras) {
    this.broken = eras.map(eraLight);
  }

  // `open` is how far the crack runs, `sway` (0..1) which era's light falls on
  // the land just now, and `turn` the crack's bearing in radians.
  setRift(open, sway, turn) {
    if (!this.broken) return;
    const u = this.sky.material.uniforms;
    u.rift.value = open;
    u.riftDir.value.set(Math.cos(turn), 0, Math.sin(turn));
    // In small steps, so the light isn't worked out afresh every frame.
    this.sway = Math.round(sway * 100) / 100;
    this.current = mixLight(...this.broken, this.sway);
  }

  // While on, each era's baked sky is kept, so changing back to it is free.
  keepBakes(on) {
    if (on) {
      this.bakes ||= new Map();
      return;
    }
    for (const rt of this.bakes?.values() || []) if (rt !== this.envRT) rt.dispose();
    this.bakes = null;
  }

  // Turns the era's light toward a storm or a night, 0..1 each; `flash` is
  // lightning. Returns the light to grade by if anything changed. The baked
  // sky reflections stay the era's own, dimmed.
  setWeather(storm, night, flash) {
    const key = `${storm.toFixed(3)} ${night.toFixed(3)} ${flash.toFixed(3)}${this.broken ? ` ${this.sway}` : ''}`;
    if (key === this.weatherKey) return null;
    this.weatherKey = key;
    const W = weatherLight(this.current, storm, night);
    const pale = new THREE.Color(0xc4d4ee);
    const u = this.sky.material.uniforms;
    const paint = (zenith, horizon, L) => {
      zenith.value.copy(L.zenith).lerp(pale, flash * 0.28);
      horizon.value.copy(L.fog).lerp(pale, flash * 0.4);
    };
    paint(u.zenith, u.horizon, W);
    if (this.broken) {
      // Each side of the crack keeps its own era's sky.
      paint(u.zenith, u.horizon, weatherLight(this.broken[0], storm, night));
      paint(u.zenithB, u.horizonB, weatherLight(this.broken[1], storm, night));
    }
    u.ground.value.copy(W.ground);
    u.sunColor.value.copy(W.sun);
    u.sunGlow.value = W.glow;
    this.scene.fog.color.copy(W.fog).lerp(pale, flash * 0.4);
    this.sun.color.copy(W.sun);
    this.sun.intensity = W.sunI;
    this.hemi.color.copy(W.hemiSky);
    this.hemi.groundColor.copy(W.hemiGround);
    this.hemi.intensity = W.hemiI + flash * 1.3;
    this.scene.environmentIntensity = W.env;
    this.renderer.toneMappingExposure = W.exposure;
    return W;
  }
}
