import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { makeWeapon } from '../src/render/weapons.js';
import { makeSapper, animateSapper } from '../src/render/troops.js';

const KINDS = ['catapult', 'trebuchet', 'cannon', 'mortar', 'artillery', 'missile'];

const triangles = (g) => {
  let n = 0;
  g.traverse((o) => {
    if (o.isMesh) n += (o.geometry.index ?? o.geometry.attributes.position).count / 3;
  });
  return n;
};

describe('weapon models', () => {
  it.each(KINDS)('%s stands on its plot within budget', (kind) => {
    const w = makeWeapon(kind);
    const base = new THREE.Box3().setFromObject(w.group.children.find((c) => c.isMesh));
    expect(Math.max(-base.min.x, base.max.x, -base.min.z, base.max.z)).toBeLessThanOrEqual(1);
    const box = new THREE.Box3().setFromObject(w.group);
    expect(box.max.y).toBeGreaterThan(0.8);
    expect(box.max.y).toBeLessThan(2.4);
    expect(triangles(w.group)).toBeLessThan(11000);
  });

  it.each(KINDS)('%s moves when fired and comes back to rest', (kind) => {
    const w = makeWeapon(kind);
    const pose = () => {
      const out = [];
      w.group.updateMatrixWorld(true);
      w.group.traverse((o) => {
        if (o.name !== 'radar' && o.name !== 'winch' && !o.parent?.name.match(/radar|winch/)) out.push(...o.matrixWorld.elements);
      });
      return out;
    };
    const far = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    for (let i = 0; i < 200; i++) w.animate(true, 0.05, i * 0.05);
    const rest = pose();
    w.kick();
    for (let i = 0; i < 4; i++) w.animate(false, 0.05, i * 0.05);
    const fired = pose();
    expect(fired.every(Number.isFinite)).toBe(true);
    expect(far(rest, fired)).toBeGreaterThan(0.05);
    for (let i = 0; i < 60; i++) w.animate(false, 0.05, i * 0.05);
    for (let i = 0; i < 300; i++) w.animate(true, 0.05, i * 0.05);
    expect(far(rest, pose())).toBeLessThan(0.02);
  });

  it('shares geometry but not pose between copies', () => {
    const a = makeWeapon('cannon');
    const b = makeWeapon('cannon');
    const geo = (w) => w.group.getObjectByName('barrel').children[0].geometry;
    expect(geo(a)).toBe(geo(b));
    a.turret.rotation.y = 1;
    expect(b.turret.rotation.y).toBe(0);
  });
});

describe('sapper models', () => {
  it('dresses for each era in a handful of draw calls', () => {
    for (let stage = 1; stage <= 6; stage++) {
      const v = makeSapper(stage);
      const box = new THREE.Box3().setFromObject(v.group);
      expect(box.min.y).toBeGreaterThan(-0.05);
      expect(box.max.y).toBeLessThan(0.95);
      let meshes = 0;
      v.group.traverse((o) => (meshes += o.isMesh ? 1 : 0));
      expect(meshes).toBeLessThanOrEqual(5);
    }
  });

  it('strides when moving and swings when digging', () => {
    const v = makeSapper(1);
    animateSapper(v, 0.1, 0, true, false);
    expect(v.legL.rotation.z).toBeCloseTo(-v.legR.rotation.z);
    expect(Math.abs(v.legL.rotation.z)).toBeGreaterThan(0.1);
    animateSapper(v, 0.3, 0, false, true);
    expect(v.legL.rotation.z).toBeCloseTo(0);
    expect(v.armR.rotation.z).toBeGreaterThan(0.7);
  });
});
