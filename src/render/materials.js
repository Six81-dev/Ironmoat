import * as THREE from 'three';
import { packTextureSet } from './texgen.js';
import { quality } from './quality.js';
import { canLoad, loadSurface } from './surfaces.js';

// PBR materials for Ironmoat. Every surface samples a procedurally painted
// texture set (albedo, normal, occlusion/roughness) by triplanar projection in
// object space, so primitives of any shape and size get evenly scaled detail
// with no UV work, and the texture moves with the model.

const texCache = new Map();
const triUniforms = new WeakMap(); // material -> its triplanar set and scales
const uvSets = new WeakMap(); // material -> the set its own UVs sample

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

const STAND_IN = 64; // size painted while a surface's image loads

function painted(kind, size, seed) {
  const s = packTextureSet(kind, size, seed);
  return { map: dataTex(s.albedo, size, true), normalMap: dataTex(s.normal, size, false), ormMap: dataTex(s.orm, size, false) };
}

// The textures of a surface, made once: { map, normalMap, ormMap }, each held
// as a shader uniform ({ value }) that every material using it shares. With an
// `image` (surfaces.js), a small painted stand-in shows until it has loaded,
// and if it can't be loaded the full painted version stays.
export function textureSet(kind, seed = 1, image = null) {
  const key = `${kind}:${seed}:${image}`;
  if (texCache.has(key)) return texCache.get(key);
  const size = quality().texSize;
  const loads = image && canLoad();
  const first = painted(kind, loads ? STAND_IN : size, seed);
  const set = { map: { value: first.map }, normalMap: { value: first.normalMap }, ormMap: { value: first.ormMap }, waiting: loads ? [] : null };
  texCache.set(key, set);
  if (loads) {
    loadSurface(image)
      .catch((e) => {
        console.warn(`Texture ${image} did not load`, e);
        return painted(kind, size, seed);
      })
      .then((next) => {
        for (const k of ['map', 'normalMap', 'ormMap']) {
          const old = set[k].value;
          set[k].value = next[k];
          old.dispose();
        }
        for (const use of set.waiting) use();
        set.waiting = null;
      });
  }
  return set;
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
    triAlbedo: set.map,
    triNormal: set.normalMap,
    triOrm: set.ormMap,
    triNormalScale: { value: normalScale },
    triAlbedoMix: { value: albedoMix },
  };
  triUniforms.set(material, { set, u });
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
// `kind` is the painter in texgen.js, `image` the file in public/textures.
const SURFACES = {
  stone: { kind: 'stoneBlocks', image: 'castle-wall-stone', scale: 0.75, normalScale: 0.6 },
  cut: { kind: 'plain', image: 'cut-stone', scale: 1.4, normalScale: 0.9 },
  rock: { kind: 'roughStone', image: 'boulder-rock', scale: 0.6, normalScale: 1.2 },
  wood: { kind: 'woodPlanks', image: 'ship-hull-planks', scale: 1.4, normalScale: 0.9 },
  deck: { kind: 'woodPlanks', image: 'ship-deck-planks', scale: 1.4, normalScale: 0.8 },
  bark: { kind: 'woodPlanks', image: 'tree-bark', scale: 1.5, normalScale: 1 },
  metal: { kind: 'metal', image: 'cast-metal', scale: 1.5, normalScale: 0.6 },
  paint: { kind: 'paint', image: 'painted-steel', scale: 0.8, normalScale: 0.7 },
  plates: { kind: 'plain', image: 'ship-steel-plates', scale: 1.5, normalScale: 0.9 },
  cloth: { kind: 'cloth', image: 'sailcloth', scale: 1.5, normalScale: 0.6 },
  sacking: { kind: 'cloth', image: 'burlap', scale: 1.5, normalScale: 0.8 },
  leather: { kind: 'plain', image: 'leather', scale: 1.5, normalScale: 0.8 },
  leaves: { kind: 'leaves', image: 'oak-leaves', scale: 1, normalScale: 0.9 },
  pine: { kind: 'leaves', image: 'pine-needles', scale: 1, normalScale: 0.9 },
  plain: { kind: 'plain', scale: 1, normalScale: 0.5 },
};
export const SURFACE_IMAGES = Object.values(SURFACES).map((s) => s.image).filter(Boolean);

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
    applyTriplanar(m, textureSet(s.kind, 1, s.image), { scale: scale ?? s.scale, normalScale: normalScale ?? s.normalScale });
  }
  return m;
}

// A material that samples a texture set through the model's own UVs, for
// surfaces with a direction, such as the grain of a beam (parts.js sets it).
export function uvPbr(color, kind, { normalScale = 0.6, image = null, ...opts } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, ...opts });
  if (quality().textures) {
    m.normalScale.set(normalScale, normalScale);
    followSet(m, textureSet(kind, 1, image));
  }
  return m;
}

function followSet(m, set) {
  uvSets.set(m, set);
  const use = () => {
    m.map = set.map.value;
    m.normalMap = set.normalMap.value;
    m.roughnessMap = set.ormMap.value;
  };
  use();
  set.waiting?.push(use);
}

// Clone that keeps the triplanar patch (Material.clone drops onBeforeCompile).
export function clonePbr(m) {
  const c = m.clone();
  const tri = triUniforms.get(m);
  if (tri) applyTriplanar(c, tri.set, { scale: tri.u.triScale.value, normalScale: tri.u.triNormalScale.value, albedoMix: tri.u.triAlbedoMix.value });
  if (uvSets.has(m)) followSet(c, uvSets.get(m));
  return c;
}
