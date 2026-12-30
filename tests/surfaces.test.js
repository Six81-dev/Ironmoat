import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { surfaceFiles } from '../src/render/surfaces.js';
import { SURFACE_IMAGES, pbr, uvPbr, clonePbr, textureSet } from '../src/render/materials.js';

const DIR = new URL('../public/textures/', import.meta.url);
const GROUND = ['grass', 'beach-sand', 'dirt-path', 'churned-mud', 'cliff-rock'];
const NAMES = [...new Set([...SURFACE_IMAGES, ...GROUND, 'timber-beam'])];

describe('surface images', () => {
  it('has every file a surface can ask for, and no others', () => {
    const wanted = [...NAMES.flatMap(surfaceFiles), 'particles.webp', 'scorch-mark.webp'].sort();
    for (const f of wanted) expect(existsSync(new URL(f, DIR)), f).toBe(true);
    expect(readdirSync(DIR).sort()).toEqual(wanted);
  });

  it('stays small enough for a phone to download', () => {
    const small = readdirSync(DIR).filter((f) => !/-(1024|n512)\.webp$/.test(f));
    const bytes = small.reduce((n, f) => n + statSync(new URL(f, DIR)).size, 0);
    expect(bytes).toBeLessThan(2.5e6);
  });

  it('shares one set of textures between a material and its clones', () => {
    const uniforms = (m) => {
      const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
      m.onBeforeCompile(shader);
      return shader.uniforms;
    };
    const m = pbr(0xffffff, { surface: 'stone' });
    const set = textureSet('stoneBlocks', 1, 'castle-wall-stone');
    expect(uniforms(m).triAlbedo).toBe(set.map);
    expect(uniforms(clonePbr(m)).triAlbedo).toBe(set.map);
    const beam = uvPbr(0xffffff, 'timber', { image: 'timber-beam' });
    expect(clonePbr(beam).map).toBe(beam.map);
  });
});
