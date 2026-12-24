import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PHASE_ART, TOAST_ICONS, TIPS } from '../src/art.js';
import { flagStretch } from '../src/render/keep.js';
import { fitBanners } from '../src/familypick.js';
import { CONFIG } from '../src/config.js';
import { FAMILIES, armsArt, bannerArt, loadFamily, saveFamily } from '../src/families.js';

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

  it('has a banner and arms for every family', () => {
    for (const id of Object.keys(FAMILIES)) {
      has(bannerArt(id));
      has(armsArt(id));
    }
  });
});

describe('the chosen family', () => {
  it('is remembered, and anything unknown is ignored', () => {
    const kept = new Map();
    const store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
    expect(loadFamily(store)).toBe(null);
    saveFamily('smallwood', store);
    expect(loadFamily(store)).toBe('smallwood');
    saveFamily('nobody', store);
    expect(loadFamily(store)).toBe('smallwood');
    kept.set([...kept.keys()][0], 'toString');
    expect(loadFamily(store)).toBe(null);
  });
});

describe('flags', () => {
  it('keep their shape on screen from the play cameras, and stay put overhead', () => {
    for (const pitch of [0, 0.4, 0.92, 1.12]) expect(flagStretch(pitch) * Math.cos(pitch)).toBeCloseTo(1);
    expect(flagStretch(Math.PI / 2)).toBe(1);
  });
});

describe('the family banners', () => {
  it('fit the screen, and scroll only when there are too many', () => {
    for (const n of [2, 4, 9]) {
      for (const [w, h] of [[1256, 590], [388, 640], [756, 260]]) {
        const { cols, width } = fitBanners(n, w, h, 10);
        expect(cols * width + (cols - 1) * 10).toBeLessThanOrEqual(w);
        const rows = Math.ceil(n / cols);
        if (n < 9) expect((rows * width) / 0.75 + (rows - 1) * 10).toBeLessThanOrEqual(h);
      }
    }
    expect(fitBanners(4, 388, 640, 10).cols).toBe(2);
    expect(fitBanners(4, 1256, 590, 10).cols).toBe(4);
  });
});
