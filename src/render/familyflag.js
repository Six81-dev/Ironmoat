import * as THREE from 'three';
import { FAMILIES, armsArt } from '../families.js';
import { artUrl } from '../art.js';
import { FLAG } from './keep.js';

// The cloth of a family's flags: its arms on ivory, with a border in the
// family's color, or gold for the home keep. Made once each and shared.

const H = 512;
const W = Math.round((H * FLAG.w) / FLAG.h);
const HOME_TRIM = '#e0a81e';
const cache = new Map();

function paint(ctx, trim, arms) {
  ctx.fillStyle = trim;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#f3ead2';
  ctx.fillRect(22, 22, W - 44, H - 44);
  if (!arms) return;
  const h = H - 60;
  const w = (h * arms.naturalWidth) / arms.naturalHeight;
  ctx.drawImage(arms, (W - w) / 2, 30, w, h);
}

export function familyFlag(id, home) {
  const key = `${id}:${home}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const trim = home ? HOME_TRIM : FAMILIES[id].trim;
  paint(ctx, trim, null); // plain cloth until the arms have loaded
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const img = new Image();
  img.onload = () => {
    paint(ctx, trim, img);
    map.needsUpdate = true;
  };
  img.src = artUrl(armsArt(id));
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.85, side: THREE.DoubleSide });
  cache.set(key, m);
  return m;
}
