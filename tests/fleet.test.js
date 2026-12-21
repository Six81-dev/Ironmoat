import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { makeShip, makeForm, loftHull, animateShip, shipTemplate, WL } from '../src/render/fleet.js';

const TYPES = ['skiff', 'barge', 'galley', 'flagship'];

describe('ship models', () => {
  it('builds every type in every era, with and without armour', () => {
    for (let stage = 1; stage <= 6; stage++) {
      for (const type of TYPES) {
        for (const armoured of [false, true]) {
          const v = makeShip(type, stage, armoured);
          const box = new THREE.Box3().setFromObject(v.group);
          expect(box.isEmpty()).toBe(false);
          // Hulls keep their gameplay size: length within 25% of the old hulls.
          const len = box.max.x - box.min.x;
          expect(len).toBeGreaterThan(1.2);
          expect(len).toBeLessThan(4.6);
          expect(box.min.y).toBeLessThan(WL);
          if (type === 'barge') expect(v.troops).not.toBeNull();
          if (type === 'galley') expect(v.flame).not.toBeNull();
          if (type === 'flagship') expect(v.pennant).not.toBeNull();
        }
      }
    }
  });

  it('gives each era its own rig', () => {
    expect(makeShip('skiff', 1).sails.length).toBeGreaterThan(0);
    expect(makeShip('galley', 2).oars).not.toBeNull();
    expect(makeShip('flagship', 5).smoke.length).toBe(2);
    expect(makeShip('skiff', 6).radar).not.toBeNull();
    expect(makeShip('skiff', 6).sails.length).toBe(0);
  });

  it('clones a shared template instead of rebuilding', () => {
    const a = makeShip('galley', 3);
    const b = makeShip('galley', 3);
    expect(a.group).not.toBe(b.group);
    const geosA = [];
    const geosB = [];
    a.group.traverse((o) => o.isMesh && geosA.push(o.geometry));
    b.group.traverse((o) => o.isMesh && geosB.push(o.geometry));
    expect(geosA).toEqual(geosB);
    expect(shipTemplate('galley', 3)).toBe(shipTemplate('galley', 3));
    // Smoke points are copies, so one ship can't move another's.
    const c = makeShip('flagship', 5);
    c.smoke[0].x += 1;
    expect(makeShip('flagship', 5).smoke[0].x).not.toBe(c.smoke[0].x);
  });

  it('lofts hull sides whose normals face outward and decks that face up', () => {
    const H = makeForm(2, 0.6, { fb: 0.2, sheerBow: 0.05, sheerStern: 0.05, sheerPow: 2, bulwark: 0.06, full: 2.5, stern: 0.5, flare: 0.1, rakeBow: 0.1, rakeStern: 0, draft: 0.15 });
    const parts = loftHull(H, { st: 16, lo: 5, up: 4 });
    for (const [geo, axis, sign] of [
      [parts.topsides, 'z', 1],
      [parts.deck, 'y', 1],
    ]) {
      const pos = geo.attributes.position;
      const nor = geo.attributes.normal;
      let agree = 0;
      let total = 0;
      for (let i = 0; i < pos.count; i++) {
        const side = axis === 'z' ? Math.sign(pos.getZ(i)) : 1;
        if (side === 0) continue;
        const n = axis === 'z' ? nor.getZ(i) : nor.getY(i);
        total++;
        if (n * side * sign > 0) agree++;
      }
      expect(agree / total).toBeGreaterThan(0.95);
    }
  });

  it('rows oars and billows sails over time', () => {
    const v = makeShip('galley', 1);
    animateShip(v, 0.3, 0);
    const a = [...v.oars.morphTargetInfluences];
    const s = v.sails[0].scale.x;
    animateShip(v, 1.1, 0);
    expect(v.oars.morphTargetInfluences).not.toEqual(a);
    expect(v.sails[0].scale.x).not.toBe(s);
  });

  it('stays light enough for phones in every era', () => {
    for (let era = 1; era <= 6; era++) {
      for (const type of ['skiff', 'barge', 'galley', 'flagship']) {
        let calls = 0;
        let tris = 0;
        makeShip(type, era).group.traverse((o) => {
          if (!o.isMesh) return;
          calls += 1;
          tris += (o.geometry.index ?? o.geometry.attributes.position).count / 3;
        });
        expect(calls, `${type} ${era} draw calls`).toBeLessThanOrEqual(26);
        expect(tris, `${type} ${era} triangles`).toBeLessThan(24000);
      }
    }
  });

  it('gives every steel ship smoke and keeps its fittings finite', () => {
    for (const era of [5, 6]) {
      for (const type of ['skiff', 'barge', 'galley', 'flagship']) {
        const v = makeShip(type, era);
        expect(v.smoke.length).toBeGreaterThan(0);
        v.group.traverse((o) => {
          if (o.geometry) expect([...o.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);
        });
      }
    }
  });
});
