import * as THREE from 'three';
import { quality } from './quality.js';

// The painted surface images (public/textures), made from Josh's Nano Banana
// originals. Each surface has a color image, a normal map and an occlusion and
// roughness map, stored bottom row first like the textures painted in code.
// Colors are evened out to match the code-painted averages, so a surface can
// use either kind without changing its tint.

const BASE = 'textures/';

// Surfaces that fill enough of the screen to have a 1024 px color image.
export const BIG = new Set(['castle-wall-stone', 'boulder-rock', 'cliff-rock', 'grass', 'beach-sand', 'dirt-path', 'ship-hull-planks', 'ship-deck-planks']);

const files = (name, sharp) => [
  `${name}-${sharp && BIG.has(name) ? 1024 : 512}.webp`,
  `${name}-${sharp ? 'n512' : 'n256'}.webp`,
  `${name}-orm.webp`,
];
// Everything a surface may load, on any quality tier.
export const surfaceFiles = (name) => [...new Set([...files(name, true), ...files(name, false)])];

export const canLoad = () => typeof document !== 'undefined' && typeof Image !== 'undefined';

// Loads one image as a texture. Decoded ahead, so it doesn't stall a frame.
export async function loadTexture(file, { srgb = false, repeat = false } = {}) {
  const img = new Image();
  img.src = BASE + file;
  await img.decode();
  const t = new THREE.Texture(img);
  t.flipY = false;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// The three maps of a surface: { map, normalMap, ormMap }.
export async function loadSurface(name) {
  const [c, n, o] = files(name, quality().sharp);
  const [map, normalMap, ormMap] = await Promise.all([
    loadTexture(c, { srgb: true, repeat: true }),
    loadTexture(n, { repeat: true }),
    loadTexture(o, { repeat: true }),
  ]);
  return { map, normalMap, ormMap };
}
