import * as THREE from 'three';
import { WATER_Y } from './terrain.js';
import { ringGrid } from './ringgrid.js';

// Stylized PBR sea: layered moving waves, color that deepens with depth,
// shoreline foam, wakes behind ships and ripples where shots land. Built on
// MeshStandardMaterial so it gets the sky reflections, sun glints and shadows.

export const MAX_SHIPS = 16;
export const MAX_RIPPLES = 12;

const WAVES = /* glsl */ `
uniform float uTime;
uniform float uSwell; // 0 calm, 1 a storm
// Sum of directional sine waves; returns height and its gradient.
vec3 waveField(vec2 p) {
  float h = 0.0;
  vec2 g = vec2(0.0);
  vec4 W[4];
  W[0] = vec4(normalize(vec2(1.0, 0.35)), 0.55, 1.1);
  W[1] = vec4(normalize(vec2(-0.6, 1.0)), 0.9, 1.5);
  W[2] = vec4(normalize(vec2(0.2, -1.0)), 1.7, 2.1);
  W[3] = vec4(normalize(vec2(-1.0, -0.3)), 2.9, 2.7);
  float A[4];
  A[0] = 0.045; A[1] = 0.03; A[2] = 0.014; A[3] = 0.007;
  for (int i = 0; i < 4; i++) {
    float k = W[i].z;
    float ph = dot(W[i].xy, p) * k + uTime * W[i].w;
    float a = A[i] * (1.0 + uSwell * 1.1);
    h += a * sin(ph);
    g += a * k * cos(ph) * W[i].xy;
  }
  return vec3(h, g);
}
`;

const VERT_PARS = /* glsl */ `
${WAVES}
varying vec3 vWaterP;
uniform vec4 depthBounds;
`;

const VERT_NORMAL = /* glsl */ `
vec2 wp = (modelMatrix * vec4(position, 1.0)).xz;
vec3 wf = waveField(wp);
// Waves calm toward the horizon, where the sea mesh is too coarse for them.
vec2 wOut = max(abs(wp - depthBounds.xy - depthBounds.zw * 0.5) - depthBounds.zw * 0.5, 0.0);
wf *= 1.0 - smoothstep(20.0, 90.0, length(wOut));
vec3 objectNormal = normalize(vec3(-wf.y, 1.0, -wf.z));
#ifdef USE_TANGENT
  vec3 objectTangent = vec3(1.0, 0.0, 0.0);
#endif
`;

const VERT_POS = /* glsl */ `
vec3 transformed = vec3(position.x, position.y + wf.x, position.z);
vWaterP = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;

const FRAG_PARS = /* glsl */ `
${WAVES}
varying vec3 vWaterP;
uniform sampler2D tDepth;
uniform vec4 depthBounds;
uniform vec3 shallowColor;
uniform vec3 deepColor;
uniform vec4 ships[${MAX_SHIPS}];
uniform vec2 shipSize[${MAX_SHIPS}];
uniform int shipCount;
uniform vec4 ripples[${MAX_RIPPLES}];
uniform float sunGlint;
// The broken sea: past a wandering line it has another era's colors.
uniform float uRift;
uniform vec4 riftLine; // a point on the line, and the way to the far side
uniform vec3 shallowFar;
uniform vec3 deepFar;
float riftGlow;
float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y);
}
float waterDepth;
float foam;
`;

// Wave normals per pixel rather than per vertex: on the coarse open-sea mesh
// a vertex normal paints each triangle with its own flat glint.
const FRAG_NORMAL = /* glsl */ `
{
  vec3 wfN = waveField(vWaterP.xz);
  vec2 wOutN = max(abs(vWaterP.xz - depthBounds.xy - depthBounds.zw * 0.5) - depthBounds.zw * 0.5, 0.0);
  wfN *= 1.0 - smoothstep(20.0, 90.0, length(wOutN));
  // Small moving ripples on top break the sun's highlight into sparkles
  // instead of one smooth sheet following the big wave crests.
  vec2 rp = vWaterP.xz * 3.1 + vec2(uTime * 0.5, -uTime * 0.35);
  vec2 rq = vWaterP.xz * 7.3 + vec2(-uTime * 0.6, uTime * 0.45);
  const float e = 0.08;
  vec2 rg = vec2(wNoise(rp + vec2(e, 0.0)) - wNoise(rp - vec2(e, 0.0)), wNoise(rp + vec2(0.0, e)) - wNoise(rp - vec2(0.0, e))) * (3.1 / (2.0 * e))
          + vec2(wNoise(rq + vec2(e, 0.0)) - wNoise(rq - vec2(e, 0.0)), wNoise(rq + vec2(0.0, e)) - wNoise(rq - vec2(0.0, e))) * (7.3 / (2.0 * e)) * 0.5;
  rg *= 0.007 * (1.0 - smoothstep(20.0, 90.0, length(wOutN)));
  normal = normalize((viewMatrix * vec4(-wfN.y - rg.x, 1.0, -wfN.z - rg.y, 0.0)).xyz);
}
`;

const FRAG_ALBEDO = /* glsl */ `
{
  vec2 duv = (vWaterP.xz - depthBounds.xy) / depthBounds.zw;
  waterDepth = texture2D(tDepth, duv).r * 2.5 - 0.5;
  // Past the depth map the sea is open and deep.
  vec2 dOut = max(max(-duv, duv - 1.0), 0.0);
  waterDepth = mix(waterDepth, 2.0, step(1e-4, dOut.x + dOut.y));
  float n = wNoise(vWaterP.xz * 2.3 + vec2(uTime * 0.3, uTime * 0.2)) * 0.6 + wNoise(vWaterP.xz * 6.0 - uTime * 0.4) * 0.4;
  // Shoreline foam with lapping bands.
  float slow = wNoise(vWaterP.xz * 0.45 + 7.0);
  float swash = sin(uTime * 0.7 + slow * 7.0) * 0.022;
  float shore = (1.0 - smoothstep(0.0, 0.045 + n * 0.05, waterDepth + swash)) * smoothstep(0.1, 0.5, n + 0.1);
  // Thin broken lines rolling in, closer together as the water shallows.
  float roll = fract(sqrt(max(waterDepth, 0.0)) * 4.6 + uTime * 0.16 + slow * 1.1 + n * 0.12);
  float line = smoothstep(0.0, 0.05, roll) * (1.0 - smoothstep(0.05, 0.22, roll));
  float bands = line * smoothstep(0.3, 0.55, n + slow * 0.3) * (1.0 - smoothstep(0.2, 0.62, waterDepth)) * smoothstep(0.0, 0.04, waterDepth);
  foam = max(shore * 0.92, bands * 0.75);
  // White horses on the crests in a storm.
  float crest = waveField(vWaterP.xz).x;
  foam = max(foam, uSwell * smoothstep(0.05, 0.16, crest + (slow - 0.5) * 0.08) * smoothstep(0.5, 0.78, wNoise(vWaterP.xz * vec2(3.0, 8.0) + uTime * 0.5)) * smoothstep(0.3, 1.0, waterDepth) * 0.55);
  // Ship wakes: a V behind each ship and churn along the hull.
  for (int i = 0; i < ${MAX_SHIPS}; i++) {
    if (i >= shipCount) break;
    vec4 s = ships[i];
    vec2 d = vWaterP.xz - s.xy;
    vec2 fwd = s.zw;
    float along = dot(d, fwd);
    float side = abs(d.x * fwd.y - d.y * fwd.x);
    float len = shipSize[i].x;
    float spd = shipSize[i].y;
    float behind = -along - len * 0.5;
    float hull = exp(-pow(max(0.0, abs(along) - len * 0.45), 2.0) * 18.0) * exp(-max(0.0, side - shipSize[i].x * 0.18) * 9.0);
    float vWake = behind > 0.0 ? exp(-behind * 1.1) * (1.0 - smoothstep(0.0, 0.1 + behind * 0.12, abs(side - behind * 0.3))) * 0.6 : 0.0;
    float trail = behind > -len * 0.3 ? exp(-max(behind, 0.0) * 0.9) * (1.0 - smoothstep(0.0, 0.2 + max(behind, 0.0) * 0.1, side)) * 0.55 : 0.0;
    foam = max(foam, (max(hull * 0.6, max(vWake, trail)) * spd) * smoothstep(0.25, 0.75, n + 0.15));
  }
  // Expanding rings where shots land.
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = ripples[i];
    float age = uTime - r.z;
    if (age < 0.0 || age > 1.8 || r.w <= 0.0) continue;
    float rad = age * 1.0 * (0.6 + r.w * 0.4);
    float d = length(vWaterP.xz - r.xy);
    float ring = exp(-(d - rad) * (d - rad) * 60.0) * (1.0 - age / 1.8);
    float core = exp(-d * d * 6.0) * (1.0 - smoothstep(0.0, 1.2, age));
    foam = max(foam, (ring * 0.8 + core) * r.w * (0.6 + n * 0.5));
  }
  foam = clamp(foam, 0.0, 1.0);
  float depthT = smoothstep(0.0, 1.3, waterDepth);
  vec3 col = mix(shallowColor, deepColor, depthT);
  riftGlow = 0.0;
  if (uRift > 0.0) {
    float e = dot(vWaterP.xz - riftLine.xy, riftLine.zw) + (wNoise(vWaterP.xz * 0.35) - 0.5) * 5.0 + (wNoise(vWaterP.xz * 1.6 + uTime * 0.1) - 0.5) * 1.1;
    col = mix(col, mix(shallowFar, deepFar, depthT), smoothstep(-0.25, 0.25, e) * uRift);
    riftGlow = (exp(-abs(e) * 9.0) + exp(-abs(e) * 1.6) * 0.22) * uRift * (0.75 + 0.25 * sin(uTime * 1.7 + vWaterP.x * 0.4)) * smoothstep(0.02, 0.4, waterDepth);
  }
  col = mix(col, vec3(dot(col, vec3(0.3, 0.5, 0.2))) * vec3(0.78, 1.0, 1.08), uSwell * 0.72);
  diffuseColor.rgb = mix(col, vec3(0.82, 0.86, 0.88), foam);
  diffuseColor.a = mix(0.55, 0.94, smoothstep(0.0, 0.7, waterDepth));
  diffuseColor.a = max(diffuseColor.a, foam);
}
`;

export function buildWater(bounds, depthTex, segs) {
  const { x0, z0, W, H } = bounds;
  const geo = new THREE.PlaneGeometry(W + 60, H + 60, segs, Math.round((segs * (H + 60)) / (W + 60)));
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    // Glossy enough to read as water, but not a mirror: at 0.08 the low sun
    // made one tiny, blinding hotspot that bloom then smeared across the sea.
    roughness: 0.15,
    metalness: 0,
    transparent: true,
    envMapIntensity: 1.1,
    specularIntensity: 1,
    ior: 1.33,
  });
  const ships = [];
  const shipSize = [];
  for (let i = 0; i < MAX_SHIPS; i++) {
    ships.push(new THREE.Vector4());
    shipSize.push(new THREE.Vector2());
  }
  const ripples = [];
  for (let i = 0; i < MAX_RIPPLES; i++) ripples.push(new THREE.Vector4(0, 0, -99, 0));
  const uniforms = {
    uTime: { value: 0 },
    uSwell: { value: 0 },
    tDepth: { value: depthTex },
    depthBounds: { value: new THREE.Vector4(x0, z0, W, H) },
    shallowColor: { value: new THREE.Color(0x3fb8b0) },
    deepColor: { value: new THREE.Color(0x0b3f6a) },
    ships: { value: ships },
    shipSize: { value: shipSize },
    shipCount: { value: 0 },
    ripples: { value: ripples },
    // Share of the sun's direct highlight the water keeps (1 = full PBR glare).
    sunGlint: { value: 0.2 },
    uRift: { value: 0 },
    riftLine: { value: new THREE.Vector4(0, 0, 1, 0) },
    shallowFar: { value: new THREE.Color() },
    deepFar: { value: new THREE.Color() },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <beginnormal_vertex>', VERT_NORMAL)
      .replace('#include <begin_vertex>', VERT_POS);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + FRAG_ALBEDO)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.5, 0.45, 1.0) * riftGlow;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.6, foam);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_NORMAL)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= sunGlint * (1.0 - uSwell * 0.85);');
  };
  mat.customProgramCacheKey = () => 'water';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x0 + W / 2, WATER_Y, z0 + H / 2);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;

  // Open sea out to the horizon around the detailed patch, sharing its
  // material so the two meet without a seam.
  const half = { x: (W + 60) / 2, z: (H + 60) / 2 };
  const cx = x0 + W / 2;
  const cz = z0 + H / 2;
  const farGeo = ringGrid({ x0: cx - half.x, z0: cz - half.z, x1: cx + half.x, z1: cz + half.z }, { step: 4, growth: 1.14, far: 900 });
  farGeo.translate(0, WATER_Y, 0);
  const farMesh = new THREE.Mesh(farGeo, mat);
  farMesh.frustumCulled = false;
  farMesh.renderOrder = 1;
  let rippleNext = 0;
  return {
    mesh,
    farMesh,
    uniforms,
    setEra(stage) {
      // Later eras: murkier, greyer water.
      const t = (Math.min(Math.max(stage, 1), 6) - 1) / 5;
      uniforms.shallowColor.value.setHex(0x3fb8b0).lerp(new THREE.Color(0x4f8f8a), t * 0.6);
      uniforms.deepColor.value.setHex(0x0b3f6a).lerp(new THREE.Color(0x163a52), t * 0.7);
    },
    // Splits the sea between an older era and a newer one. The two are pushed
    // further apart than their own waters are, so the line shows.
    breakSea([older, newer]) {
      const t = (older - 1) / 5;
      uniforms.shallowColor.value.setHex(0x46cdbb).lerp(new THREE.Color(0x58a89a), t);
      uniforms.deepColor.value.setHex(0x0a5486).lerp(new THREE.Color(0x14506c), t);
      const s = (newer - 1) / 5;
      uniforms.shallowFar.value.setHex(0x5d8f96).lerp(new THREE.Color(0x64708c), s);
      uniforms.deepFar.value.setHex(0x1c3c50).lerp(new THREE.Color(0x251f42), s);
    },
    setRift(open, x, z, turn) {
      uniforms.uRift.value = open;
      uniforms.riftLine.value.set(x, z, Math.cos(turn), Math.sin(turn));
    },
    // Stills the water, for a cut in a film.
    calm() {
      for (const r of ripples) r.set(0, 0, -99, 0);
    },
    ripple(x, z, strength = 1) {
      ripples[rippleNext].set(x, z, uniforms.uTime.value, strength);
      rippleNext = (rippleNext + 1) % MAX_RIPPLES;
    },
    update(time, shipList) {
      uniforms.uTime.value = time;
      let n = 0;
      for (const s of shipList) {
        if (n >= MAX_SHIPS) break;
        ships[n].set(s.x, s.z, s.fx, s.fz);
        shipSize[n].set(s.len, s.speed);
        n++;
      }
      uniforms.shipCount.value = n;
    },
  };
}
