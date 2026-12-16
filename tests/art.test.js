import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PHASE_ART, TOAST_ICONS, TIPS } from '../src/art.js';
import { CONFIG } from '../src/config.js';

// Every painting the game asks for must be in public/art.
const art = (p) => fileURLToPath(new URL(`../public/art/${p}`, import.meta.url));
const has = (p) => expect(existsSync(art(p)), p).toBe(true);

describe('artwork files', () => {
  it('has the backdrops in both cuts', () => {
    const keys = ['title', 'loading', 'pause', 'held', 'won', 'fallen', 'ended'];
    CONFIG.eras.forEach((_, i) => keys.push(`era${i + 1}`));
    for (const k of keys) for (const cut of ['w', 't']) has(`bg/${k}-${cut}.webp`);
  });

  it('has an icon and a flagship for every era', () => {
    CONFIG.eras.forEach((_, i) => {
      has(`era-icon/${i + 1}.webp`);
      has(`flagship/${i + 1}.webp`);
      has(`weapon/${i + 1}.webp`);
    });
  });

  it('has phase emblems, strips, toast icons and tips', () => {
    for (const p of Object.values(PHASE_ART)) {
      has(`emblem/${p}.webp`);
      has(`strip/${p}.webp`);
    }
    for (const s of ['flagship-sunk', 'fleet-broken']) has(`strip/${s}.webp`);
    for (const t of Object.values(TOAST_ICONS)) has(`toast/${t}.webp`);
    for (const t of Object.keys(TIPS)) has(`tip/${t}.webp`);
    for (const f of ['crest-fallen.webp', 'crest-victory.webp', 'sapper-landing.webp', 'share.jpg', 'icon-48.png', 'icon-180.png']) has(f);
  });
});
