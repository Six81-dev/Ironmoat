import * as THREE from 'three';
import { T } from '../grid.js';
import { MARGIN, WATER_Y, makeHeightField } from './terrain.js';
import { buildScenery } from './scenery.js';

// The sea taking the land between two chapters of The Last Keep. The ground
// sinks from the old coast to the new one, and the trees, rocks and grass that
// stood on the drowned part go down with it.

const UNDER = 4; // the tallest trees go this much deeper than the ground they stood on

// Sets the scene as it was on `before`, the old map, and returns { group, to }:
// add `group` to the scene while it lasts, and call to(k) with k from 0 to 1.
// `ctx` is what the new scenery was built with.
export function makeFlood(before, ctx) {
  const { game, field, terrain, heightAt } = ctx;
  const { w, h } = game;
  const old = makeHeightField(before, w, h, before.seed ?? 1);
  const morph = terrain.morphFrom(old);
  const near = (x, z) => x > -MARGIN && z > -MARGIN && x < w + MARGIN && z < h + MARGIN;

  morph(0);
  const group = new THREE.Group();
  buildScenery({ ...ctx, root: group, field: old, game: { w, h, map: before } });
  const heights = (f, x, z) => (near(x, z) ? heightAt(x, z) : f.heightAt(x, z));
  const m = new THREE.Matrix4();
  const things = [];
  for (const mesh of group.children) {
    // What also stands on the new coast is there already.
    let n = 0;
    const kept = [];
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      const [x, y, z] = [m.elements[12], m.elements[13], m.elements[14]];
      const [tx, tz] = [Math.floor(x), Math.floor(z)];
      const now = field.terrainAt(tx, tz);
      if ((now === T.LAND || now === T.ROCK) && old.terrainAt(tx, tz) === now) continue;
      mesh.setMatrixAt(n, m);
      if (mesh.instanceColor) mesh.instanceColor.array.copyWithin(n * 3, i * 3, i * 3 + 3);
      kept.push({ n: n++, x, y, z, a: heights(old, x, z) });
    }
    mesh.count = n;
    mesh.frustumCulled = false;
    if (n) things.push({ mesh, kept });
  }
  morph(1);
  for (const { kept } of things) for (const p of kept) {
    const b = heights(field, p.x, p.z);
    p.drop = Math.min(0, b - p.a);
    p.under = b < WATER_Y ? UNDER : 0;
  }

  return {
    group,
    to(k) {
      morph(k);
      const deep = Math.max(0, (k - 0.3) / 0.7) ** 2;
      for (const { mesh, kept } of things) {
        const a = mesh.instanceMatrix.array;
        for (const p of kept) a[p.n * 16 + 13] = p.y + p.drop * k - p.under * deep;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      for (const mesh of group.children) {
        mesh.geometry.dispose();
        mesh.dispose?.();
      }
    },
  };
}
