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
      uniform vec3 zenith; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunColor; uniform vec3 sunDir; uniform float sunGlow; uniform float disc;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 c = h > 0.0 ? mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(horizon, ground, smoothstep(0.0, 0.25, -h));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        c += sunColor * (pow(s, 8.0) * 0.35 + pow(s, 64.0) * 1.2) * sunGlow;
        c += sunColor * smoothstep(0.9993, 0.9997, s) * 30.0 * sunGlow * disc;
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
    const key = `${storm.toFixed(3)} ${night.toFixed(3)} ${flash.toFixed(3)}`;
    if (key === this.weatherKey) return null;
    this.weatherKey = key;
    const W = weatherLight(this.current, storm, night);
    const pale = new THREE.Color(0xc4d4ee);
    const u = this.sky.material.uniforms;
    u.zenith.value.copy(W.zenith).lerp(pale, flash * 0.28);
    u.horizon.value.copy(W.fog).lerp(pale, flash * 0.4);
    u.ground.value.copy(W.ground);
    u.sunColor.value.copy(W.sun);
    u.sunGlow.value = W.glow;
    this.scene.fog.color.copy(u.horizon.value);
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
