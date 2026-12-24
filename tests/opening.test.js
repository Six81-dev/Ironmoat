import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { BEAT, SCENES, cameraAt, script } from '../src/opening/scenes.js';
import { Stage } from '../src/opening/stage.js';
import { OpeningTrack } from '../src/audio/openingtrack.js';
import { openingSkipped, skipOpeningOnce } from '../src/cinema/settings.js';

const stages = new Map();
const stageFor = (n) => stages.get(n) || stages.set(n, new Stage(n)).get(n);

// Runs a scene from its start, calling `each(secs, stage, events)` every step.
function run(scene, secs, each = () => {}) {
  const st = stageFor(scene.stage);
  st.reset(scene);
  scene.set?.(st);
  for (let t = 0; t <= secs; t += 1 / 30) {
    const to = scene.clock ? scene.clock(t) : t;
    each(t, st, st.step(Math.max(1e-6, to - st.time)));
  }
  return st;
}

describe('opening film', () => {
  const { scenes, start, end } = script();

  it('runs for 20 bars without a gap', () => {
    expect(start).toBe(0);
    expect(end).toBeCloseTo(80 * BEAT, 5);
    scenes.slice(1).forEach((s, i) => expect(s.from).toBeCloseTo(scenes[i].from + scenes[i].secs, 6));
    expect(existsSync('public/music/opening.mp3')).toBe(true);
  });

  it('has a short cut that keeps every age and the title', () => {
    const short = script(true);
    expect(short.end).toBe(end);
    expect(short.end - short.start).toBeCloseTo(24 * BEAT, 5);
    expect(new Set(short.scenes.map((s) => s.stage)).size).toBe(6);
    expect(short.scenes.at(-1).title).toBeDefined();
  });

  it('has one keep and one coast through all six ages', () => {
    const first = stageFor(1).game;
    for (let n = 2; n <= 6; n++) {
      const g = stageFor(n).game;
      expect([...g.map.terrain]).toEqual([...first.map.terrain]);
      expect(g.emplacements.length).toBe(6);
      expect(g.era.numeral).not.toBe(first.era.numeral);
    }
  });

  it('fires every weapon and sinks a ship in every age', () => {
    const fired = new Set();
    const sunk = new Set();
    for (const scene of scenes)
      run(scene, scene.secs, (t, st, events) => {
        for (const e of events) {
          if (e.type === 'fire') fired.add(e.kind);
          if (e.type === 'sink') sunk.add(scene.stage);
        }
      });
    expect(fired.size).toBe(6);
    expect(sunk.size).toBe(6);
  });

  it('keeps ships on the water and the camera above it', () => {
    for (const scene of scenes)
      run(scene, scene.secs, (t, st) => {
        for (const s of st.game.ships) expect(st.afloat(s), `stage ${scene.stage} ${s.type} at ${t.toFixed(1)}`).toBe(true);
        const c = cameraAt(scene, t, st);
        expect([...c.pos, ...c.target, c.fov, c.focus].every(Number.isFinite)).toBe(true);
        expect(c.pos[1]).toBeGreaterThan(-0.1);
      });
  });

  it('carries the shot from one age to the next without a jump', () => {
    for (const [a, b] of [[1, 2], [2, 3], [5, 6]]) {
      const i = scenes.findIndex((s) => s.stage === b && s.label);
      const before = run(scenes[i - 1], scenes[i - 1].secs - 1 / 30 + 1e-4);
      const p = before.where(before.link).p;
      const after = stageFor(b);
      after.reset(scenes[i]);
      scenes[i].set(after);
      const q = after.where(after.link).p;
      expect(Math.hypot(...p.map((v, k) => v - q[k])), `${a} to ${b}`).toBeLessThan(0.7);
    }
  });

  it('never cuts more than three times a second', () => {
    const cuts = SCENES.flatMap((s, i) => s.shots.map(([b]) => scenes[i].from + b * BEAT));
    for (let i = 3; i < cuts.length; i++) expect(cuts[i] - cuts[i - 3]).toBeGreaterThan(1);
  });

  it('puts the walls back when an age is shown again', () => {
    const guns = SCENES.find((s) => s.stage === 5);
    const st = run(guns, scenes.find((s) => s.stage === 5).secs);
    expect([...st.game.structures]).not.toEqual([...st.walls]);
    st.reset({});
    expect([...st.game.structures]).toEqual([...st.walls]);
  });
});

describe('opening music', () => {
  const rig = (running = true) => {
    const node = () => ({ connect() {}, start() {}, stop() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} } });
    const ctx = { currentTime: 10, createBufferSource: node, createGain: node };
    const rec = { enabled: true, decoded: new Map([['opening', { duration: 35 }]]), request() {}, decode() {} };
    return { ctx, track: new OpeningTrack({ running, ctx, duck: {} }, rec) };
  };

  it('keeps film time in step with the track', () => {
    const { ctx, track } = rig();
    track.begin(0);
    expect(track.follow(0.02, 0.02)).toBe(0.02); // the track starts here
    ctx.currentTime += 1;
    expect(track.follow(0.5, 0.02)).toBeCloseTo(1.02, 5); // slow frames: catch up
    expect(track.follow(1.2, 0.02)).toBeCloseTo(1.194, 5); // too far on: ease off
  });

  it('runs on the wall clock with no sound', () => {
    const { track } = rig(false);
    track.begin(0);
    expect(track.follow(3, 0.02)).toBe(3);
  });
});

describe('opening setting', () => {
  it('is passed over once after the page reloads itself', () => {
    const m = new Map();
    const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
    expect(openingSkipped(store)).toBe(false);
    skipOpeningOnce(store);
    expect(openingSkipped(store)).toBe(true);
    expect(openingSkipped(store)).toBe(false);
  });
});

describe('the page before the film', () => {
  it('keeps the menu hidden until something shows it', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toMatch(/id="title-screen" class="overlay hidden"/);
  });
});
