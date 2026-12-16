import { describe, it, expect } from 'vitest';
import { packTextureSet, PAINTERS, periodicNoise } from '../src/render/texgen.js';
import { makeHeightField, WATER_Y } from '../src/render/terrain.js';
import { detectTier, TIERS } from '../src/render/quality.js';
import { generateMap } from '../src/map.js';
import { T } from '../src/grid.js';

describe('procedural textures', () => {
  it('paints every surface deterministically', () => {
    for (const kind of Object.keys(PAINTERS)) {
      const a = packTextureSet(kind, 32, 5);
      const b = packTextureSet(kind, 32, 5);
      expect(a.albedo).toEqual(b.albedo);
      expect(a.normal).toEqual(b.normal);
      expect(a.orm).toEqual(b.orm);
      expect(a.albedo.length).toBe(32 * 32 * 4);
    }
  });

  it('produces unit-length, outward normals', () => {
    const { normal } = packTextureSet('stoneBlocks', 32, 1);
    for (let i = 0; i < normal.length; i += 4) {
      const x = normal[i] / 127.5 - 1;
      const y = normal[i + 1] / 127.5 - 1;
      const z = normal[i + 2] / 127.5 - 1;
      expect(Math.abs(Math.hypot(x, y, z) - 1)).toBeLessThan(0.03);
      expect(z).toBeGreaterThan(0);
    }
  });

  it('tiles seamlessly', () => {
    const n = periodicNoise(3, 8);
    for (let y = 0; y < 8; y += 0.37) expect(n(0, y)).toBeCloseTo(n(8, y), 6);
  });

  it('varies with the seed', () => {
    expect(packTextureSet('grass', 16, 1).albedo).not.toEqual(packTextureSet('grass', 16, 2).albedo);
  });
});

describe('height field', () => {
  const map = generateMap(42);
  const field = makeHeightField(map, map.w, map.h, 42);

  it('keeps buildable land near flat and the sea below the waterline', () => {
    let deepest = 0;
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) {
        const t = map.terrain[y * map.w + x];
        const h = field.heightAt(x + 0.5, y + 0.5);
        expect(Number.isFinite(h)).toBe(true);
        if (t === T.LAND) expect(Math.abs(h)).toBeLessThan(0.1);
        if (t === T.WATER) {
          expect(h).toBeLessThan(WATER_Y);
          deepest = Math.min(deepest, h);
        }
      }
    }
    expect(deepest).toBeLessThan(-1);
  });

  it('extends past the play area', () => {
    expect(Number.isFinite(field.heightAt(-20, -20))).toBe(true);
    expect(field.heightAt(map.w / 2, -15)).toBeLessThan(WATER_Y);
    expect(field.heightAt(map.w / 2, map.h + 10)).toBeGreaterThan(WATER_Y);
  });

  it('rises into hills inland and on the flanks, with open sea out front', () => {
    expect(field.heightAt(map.w / 2, map.h + 60)).toBeGreaterThan(5);
    expect(field.heightAt(-60, map.h)).toBeGreaterThan(5);
    expect(field.heightAt(map.w + 60, map.h)).toBeGreaterThan(5);
    expect(field.heightAt(map.w / 2, -200)).toBeLessThan(-1);
    // The coast carries on past both sides: sea in front, land behind.
    for (const x of [-40, map.w + 40]) {
      expect(field.heightAt(x, -40)).toBeLessThan(WATER_Y);
      expect(field.heightAt(x, map.h)).toBeGreaterThan(WATER_Y);
    }
  });
});

describe('quality tiers', () => {
  it('picks a tier from the device', () => {
    expect(detectTier({ navigator: { userAgent: 'iPhone', hardwareConcurrency: 8 } })).toBe('low');
    expect(detectTier({ navigator: { userAgent: 'Desktop', hardwareConcurrency: 16, deviceMemory: 16 } })).toBe('high');
    expect(detectTier({ navigator: { userAgent: 'Desktop', hardwareConcurrency: 4, deviceMemory: 8 } })).toBe('medium');
    for (const t of Object.values(TIERS)) expect(t.texSize & (t.texSize - 1)).toBe(0);
  });
});
