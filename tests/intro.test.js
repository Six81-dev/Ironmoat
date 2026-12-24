import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { LOGO, DEPTH, edgeGeometry, inside, letterGeometry, packMap, parseRings, pointAt, reach } from '../src/intro/letters.js';
import { T, along, burnTime, burnt, cameraKeys, liftAt } from '../src/intro/timeline.js';
import { frontDistance } from '../src/intro/intro.js';
import { score } from '../src/audio/introsound.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const group = html.slice(html.indexOf('id="studio-letters"'), html.indexOf('</g>', html.indexOf('id="studio-letters"')));
const letters = [...group.matchAll(/<path d="([^"]+)"/g)].map((m) => parseRings(m[1]));

const flatArea = (g) => {
  const p = g.attributes.position.array;
  const f = g.attributes.face.array;
  let a = 0;
  for (let i = 0; i < f.length; i += 3) {
    if (!f[i]) continue;
    const [ax, ay, , bx, by, , cx, cy] = p.slice(i * 3, i * 3 + 9);
    a += ((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
  }
  return a;
};
const ringArea = (r) => Math.abs(r.reduce((a, [x, y], i) => a + x * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * y, 0) / 2);

describe('the logo', () => {
  it('has seven letters, and holes only in the A and the D', () => {
    expect(letters.map((l) => l.length)).toEqual([1, 2, 1, 1, 2, 1, 1]);
    for (const [x, y] of letters.flat(2)) {
      expect(Math.abs(x)).toBeLessThan((LOGO.w * LOGO.scale) / 2);
      expect(Math.abs(y)).toBeLessThan((LOGO.h * LOGO.scale) / 2);
    }
  });

  it('makes solid letters that cover their outlines, holes left out', () => {
    for (const rings of letters) {
      const g = letterGeometry(rings);
      const want = ringArea(rings[0]) - rings.slice(1).reduce((a, r) => a + ringArea(r), 0);
      expect(flatArea(g)).toBeCloseTo(want, 3);
      const p = g.attributes.position.array;
      expect(p.every(Number.isFinite)).toBe(true);
      expect(Math.min(...p.filter((_, i) => i % 3 === 2))).toBeCloseTo(-DEPTH, 5);
    }
  });

  it('turns the sides outward', () => {
    const g = letterGeometry([[[0, 0], [1, 0], [1, 1], [0, 1]]]);
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) {
      if (n[i + 2] === 1) continue;
      expect((p[i] - 0.5) * n[i] + (p[i + 1] - 0.5) * n[i + 1]).toBeGreaterThan(0);
    }
  });

  it('burns both ways round from the leftmost point', () => {
    for (const ring of letters.flat()) {
      const k = reach(ring);
      expect(k[0]).toBe(0);
      expect(k.at(-1)).toBeCloseTo(0, 6);
      expect(Math.max(...k)).toBeGreaterThan(0.9);
      expect(pointAt(ring, 0, 1)).toEqual(ring[0]);
      const [a, b] = [pointAt(ring, 0.4, 1), pointAt(ring, 0.4, -1)];
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(0.05);
    }
    const e = edgeGeometry(letters[3]);
    expect(e.attributes.position.array.every(Number.isFinite)).toBe(true);
  });

  it('maps distance in from the edge, and which way the face leans', () => {
    const w = 60;
    const mask = Float32Array.from({ length: w * w }, (_, i) => (i % w > 14 && i % w < 45 && i / w > 15 && i / w < 45 ? 1 : 0));
    const d = inside(mask, w, w);
    expect(d[30 * w + 5]).toBe(0);
    expect(d[30 * w + 30]).toBeGreaterThan(d[30 * w + 18]);
    const m = packMap(mask, w, w);
    expect(m[(30 * w + 16) * 4]).toBeLessThan(127); // the left side leans left
    expect(m[(17 * w + 30) * 4 + 1]).toBeGreaterThan(128); // the top leans up
  });
});

describe('the intro', () => {
  it('has every letter burnt before they draw back, and all down at the strike', () => {
    for (let i = 0; i < 7; i++) {
      expect(burnt(i, 0)).toBe(0);
      expect(burnt(i, burnTime(i, 0.5))).toBeCloseTo(0.5, 6);
      expect(burnt(i, T.slam - 0.2)).toBe(1);
      expect(liftAt(i, T.slam - 0.1)).toBeGreaterThan(1);
      expect(liftAt(i, T.slam)).toBe(0);
    }
  });

  it('moves the camera smoothly and ends inside the wall of letters', () => {
    for (const aspect of [0.5, 1.78]) {
      const keys = cameraKeys(frontDistance(aspect < 1 ? 50 : 35, aspect), aspect < 1);
      let was = along(keys, 0);
      expect(was).toEqual(keys[0].slice(1));
      const top = Math.max(...keys.map((k) => k[3]));
      for (let t = 0; t <= T.end; t += 1 / 60) {
        const p = along(keys, t);
        expect(p[2]).toBeGreaterThan(0.5);
        expect(p[2]).toBeLessThanOrEqual(top + 1e-6);
        expect(Math.hypot(p[0] - was[0], p[1] - was[1])).toBeLessThan(0.6);
        was = p;
      }
    }
  });

  it('starts the camera where the still logo fills the same part of the screen', () => {
    const seen = (fov, aspect) => (LOGO.w * LOGO.scale) / (2 * Math.tan((fov * Math.PI) / 360) * frontDistance(fov, aspect) * aspect);
    expect(seen(50, 0.5)).toBeCloseTo(0.92, 6);
    expect(seen(35, 1.9)).toBeCloseTo((0.6 / 1.9) * (LOGO.w / LOGO.h), 6);
    expect(readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')).toMatch(/#studio svg \{[^}]*width: 92%; height: 60%/);
  });

  it('leaves out sounds that fell before it could start', () => {
    const count = (from) => {
      const starts = [];
      const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
      const node = () => ({ connect() {}, frequency: param(), Q: param(), gain: param(), detune: param(), playbackRate: param(), start: (t) => starts.push(t), stop() {} });
      const ctx = { createOscillator: node, createGain: node, createBiquadFilter: node, createBufferSource: node };
      const buf = { duration: 2 };
      score({ ctx, white: buf, brown: buf, pink: buf }, {}, 10, from);
      return starts;
    };
    const all = count(0);
    const late = count(1);
    expect(late.length).toBeLessThan(all.length);
    expect(Math.min(...late)).toBeGreaterThanOrEqual(11);
  });

  it('is the first thing the page shows', () => {
    const page = html.slice(html.indexOf('<div id="loading"'), html.indexOf('id="art-flash"'));
    expect(page).toContain('id="studio"');
    expect(existsSync('public/art/bg/loading-t.webp')).toBe(true);
    expect(html).toMatch(/id="title-screen" class="overlay hidden"/);
  });
});
