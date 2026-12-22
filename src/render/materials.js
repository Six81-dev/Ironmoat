import * as THREE from 'three';
import { packTextureSet } from './texgen.js';
import { quality } from './quality.js';

// PBR materials for Ironmoat. Every surface samples a procedurally painted
// texture set (albedo, normal, occlusion/roughness) by triplanar projection in
// object space, so primitives of any shape and size get evenly scaled detail
// with no UV work, and the texture moves with the model.

const texCache = new Map();
const triUniforms = new WeakMap();

function dataTex(bytes, size, srgb) {
  const t = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// Returns { map, normalMap, ormMap } for a painter kind, generated once.
export function textureSet(kind, seed = 1) {
  const key = kind + ':' + seed;
  if (!texCache.has(key)) {
    const size = quality().texSize;
    const s = packTextureSet(kind, size, seed);
    texCache.set(key, {
      map: dataTex(s.albedo, size, true),
      normalMap: dataTex(s.normal, size, false),
      ormMap: dataTex(s.orm, size, false),
    });
  }
  return texCache.get(key);
}

// ---- triplanar shader patch -------------------------------------------------

const TRI_VERT_PARS = /* glsl */ `
varying vec3 vTriP;
varying vec3 vTriN;
varying vec3 vTriX;
varying vec3 vTriY;
varying vec3 vTriZ;
uniform float triScale;
`;

const TRI_VERT = /* glsl */ `
{
  vec3 tp = position;
  vec3 tn = normal;
  #ifdef USE_INSTANCING
    tp = (instanceMatrix * vec4(position, 1.0)).xyz;
    tn = mat3(instanceMatrix) * normal;
  #endif
  vTriP = tp * triScale;
  vTriN = normalize(tn);
  vTriX = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));
  vTriY = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));
  vTriZ = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));
}
`;

const TRI_FRAG_PARS = /* glsl */ `
varying vec3 vTriP;
varying vec3 vTriN;
varying vec3 vTriX;
varying vec3 vTriY;
varying vec3 vTriZ;
uniform sampler2D triAlbedo;
uniform sampler2D triNormal;
uniform sampler2D triOrm;
uniform float triNormalScale;
uniform float triAlbedoMix;
vec3 triW;
vec4 triSample(sampler2D t) {
  return texture2D(t, vTriP.zy) * triW.x + texture2D(t, vTriP.xz) * triW.y + texture2D(t, vTriP.xy) * triW.z;
}
`;

const TRI_ALBEDO = /* glsl */ `
triW = pow(abs(normalize(vTriN)), vec3(4.0));
triW /= (triW.x + triW.y + triW.z);
vec4 triOrmS = triSample(triOrm);
diffuseColor.rgb *= mix(vec3(1.0), triSample(triAlbedo).rgb, triAlbedoMix);
diffuseColor.rgb *= mix(1.0, triOrmS.r, 0.35);
`;

const TRI_NORMAL = /* glsl */ `
{
  vec3 N = normalize(vTriN);
  vec3 tx = texture2D(triNormal, vTriP.zy).xyz * 2.0 - 1.0;
  vec3 ty = texture2D(triNormal, vTriP.xz).xyz * 2.0 - 1.0;
  vec3 tz = texture2D(triNormal, vTriP.xy).xyz * 2.0 - 1.0;
  tx.xy *= triNormalScale; ty.xy *= triNormalScale; tz.xy *= triNormalScale;
  // Whiteout blend: perturb the surface normal in each projection plane.
  tx = vec3(tx.xy + N.zy, abs(tx.z) * N.x);
  ty = vec3(ty.xy + N.xz, abs(ty.z) * N.y);
  tz = vec3(tz.xy + N.xy, abs(tz.z) * N.z);
  vec3 objN = normalize(tx.zyx * triW.x + ty.xzy * triW.y + tz.xyz * triW.z);
  normal = normalize(objN.x * vTriX + objN.y * vTriY + objN.z * vTriZ) * faceDirection;
}
`;

// Adds triplanar PBR sampling to a MeshStandardMaterial or
// MeshPhysicalMaterial. `scale` is texture repeats per world unit.
export function applyTriplanar(material, set, { scale = 1, normalScale = 1, albedoMix = 1 } = {}) {
  const u = {
    triScale: { value: scale },
    triAlbedo: { value: set.map },
    triNormal: { value: set.normalMap },
    triOrm: { value: set.ormMap },
    triNormalScale: { value: normalScale },
    triAlbedoMix: { value: albedoMix },
  };
  triUniforms.set(material, u);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + TRI_VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + TRI_VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + TRI_FRAG_PARS)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + TRI_ALBEDO)
      .replace('#include <normal_fragment_maps>', TRI_NORMAL)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * mix(0.55, 1.25, triOrmS.g);')
      .replace(
        '#include <aomap_fragment>',
        '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= triOrmS.r;\nreflectedLight.indirectSpecular *= triOrmS.r;',
      );
  };
  material.customProgramCacheKey = () => 'tri';
  return material;
}

// ---- material library ------------------------------------------------------

// Surface kinds and their default texture scale (repeats per world unit).
const SURFACES = {
  stone: { kind: 'stoneBlocks', scale: 0.75, normalScale: 0.45 },
  rock: { kind: 'roughStone', scale: 0.6, normalScale: 1.2 },
  wood: { kind: 'woodPlanks', scale: 1.4, normalScale: 0.9 },
  metal: { kind: 'metal', scale: 1.5, normalScale: 0.6 },
  paint: { kind: 'paint', scale: 0.8, normalScale: 0.5 },
  cloth: { kind: 'cloth', scale: 1.5, normalScale: 0.6 },
  shingle: { kind: 'shingles', scale: 2.2, normalScale: 1.2 },
  leaves: { kind: 'leaves', scale: 1.5, normalScale: 0.9 },
  plain: { kind: 'plain', scale: 1, normalScale: 0.5 },
};

// Builds a PBR material. `surface` picks the texture set; any other options
// pass through to the Three.js material (color, roughness, metalness,
// emissive, clearcoat, sheen...). Physical-only options switch to
// MeshPhysicalMaterial.
export function pbr(color, { surface = 'plain', scale, normalScale, ...opts } = {}) {
  const s = SURFACES[surface] || SURFACES.plain;
  const physical = 'clearcoat' in opts || 'sheen' in opts || 'transmission' in opts;
  const Ctor = physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const m = new Ctor({ color, roughness: 0.85, metalness: 0, envMapIntensity: 1, ...opts });
  if (quality().textures) {
    applyTriplanar(m, textureSet(s.kind, 1), { scale: scale ?? s.scale, normalScale: normalScale ?? s.normalScale });
  }
  return m;
}

// A material that samples a texture set through the model's own UVs, for
// surfaces with a direction, such as the grain of a beam (parts.js sets it).
export function uvPbr(color, kind, { normalScale = 0.6, ...opts } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, ...opts });
  if (quality().textures) {
    const set = textureSet(kind, 1);
    m.map = set.map;
    m.normalMap = set.normalMap;
    m.roughnessMap = set.ormMap;
    m.normalScale.set(normalScale, normalScale);
  }
  return m;
}

// Clone that keeps the triplanar patch (Material.clone drops onBeforeCompile).
export function clonePbr(m) {
  const c = m.clone();
  const u = triUniforms.get(m);
  if (u) {
    applyTriplanar(c, { map: u.triAlbedo.value, normalMap: u.triNormal.value, ormMap: u.triOrm.value }, {
      scale: u.triScale.value,
      normalScale: u.triNormalScale.value,
      albedoMix: u.triAlbedoMix.value,
    });
  }
  return c;
}
