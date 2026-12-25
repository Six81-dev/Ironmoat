import * as THREE from 'three';
import { FAMILIES, armsArt } from '../families.js';
import { artUrl } from '../art.js';
import { FLAG } from './keep.js';

// The cloth of a family's flags: its arms on ivory, with a border in the
// family's color, or gold for the home keep. Made once each and shared.
//
// The texture keeps its own copy of the pixels. A phone can drop a page's
// graphics memory at any time (switching apps is enough), canvases included,
// and a texture made from a canvas would come back black.

const SIZE = 512;
const H = 512; // the flag is laid out at this height, then fitted to the square
const W = (H * FLAG.w) / FLAG.h;
const HOME_TRIM = '#e0a81e';
const cache = new Map();

// Paints the flag, bottom row first as textures are, and returns its pixels.
function paint(trim, arms) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(SIZE / W, 0, 0, -SIZE / H, 0, SIZE);
  ctx.fillStyle = trim;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#f3ead2';
  ctx.fillRect(22, 22, W - 44, H - 44);
  if (arms) {
    const h = H - 60;
    const w = (h * arms.naturalWidth) / arms.naturalHeight;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(arms, (W - w) / 2, 30, w, h);
  }
  return new Uint8Array(ctx.getImageData(0, 0, SIZE, SIZE).data.buffer);
}

export function familyFlag(id, home) {
  const key = `${id}:${home}`;
  if (cache.has(key)) return cache.get(key);
  const trim = home ? HOME_TRIM : FAMILIES[id].trim;
  const map = new THREE.DataTexture(paint(trim, null), SIZE, SIZE, THREE.RGBAFormat); // plain cloth until the arms have loaded
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  const img = new Image();
  img.onload = () => {
    map.image.data.set(paint(trim, img));
    map.needsUpdate = true;
  };
  img.src = artUrl(armsArt(id));
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.85, side: THREE.DoubleSide });
  cache.set(key, m);
  return m;
}
