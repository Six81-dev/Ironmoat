// The recorded score: loops and stings made with Gemini's music model, in
// public/music. Each loop file carries 0.1 s of the loop's own end before
// `start` and of its own start after `end`, so the loop seam is clean even if
// a browser's MP3 decoder shifts the audio by a few milliseconds.
// `bars` is the number of bars between start and end, used to change tracks
// on a bar line.
//
// The guided-missile era has no recordings of its own; it reuses the
// field-artillery set, the closest in sound.

export const LOOPS = {
  'artillery-arm': { start: 0.1, end: 51.53959, bars: 24 },
  'artillery-mend': { start: 0.1, end: 64.12662, bars: 20 },
  'artillery-muster': { start: 0.1, end: 51.30002, bars: 16 },
  'artillery-siege': { start: 0.1, end: 52.46467, bars: 24 },
  'cannon-arm': { start: 0.1, end: 57.93363, bars: 20 },
  'cannon-mend': { start: 0.1, end: 50.5949, bars: 16 },
  'cannon-muster': { start: 0.1, end: 50.64113, bars: 16 },
  'cannon-siege': { start: 0.1, end: 26.28145, bars: 12 },
  'catapult-arm': { start: 0.1, end: 56.56757, bars: 20 },
  'catapult-mend': { start: 0.1, end: 38.718, bars: 16 },
  'catapult-muster': { start: 0.1, end: 51.29898, bars: 16 },
  'catapult-siege': { start: 0.1, end: 52.4483, bars: 24 },
  'mortar-arm': { start: 0.1, end: 45.81179, bars: 16 },
  'mortar-mend': { start: 0.1, end: 58.51222, bars: 24 },
  'mortar-muster': { start: 0.1, end: 64.0842, bars: 20 },
  'mortar-siege': { start: 0.1, end: 43.73621, bars: 20 },
  'title': { start: 0.1, end: 43.72946, bars: 12 },
  'trebuchet-arm': { start: 0.1, end: 56.57624, bars: 20 },
  'trebuchet-mend': { start: 0.1, end: 56.57125, bars: 24 },
  'trebuchet-muster': { start: 0.1, end: 51.29984, bars: 16 },
  'trebuchet-siege': { start: 0.1, end: 61.19612, bars: 28 },
};

export const STINGS = ['sting-flagship', 'sting-victory', 'sting-defeat'];

// Music mood (see music.js) -> phase name used in the file names.
const PHASE = { title: 'title', calm: 'muster', build: 'arm', siege: 'siege', mend: 'mend' };

// After this phase, the one most likely to come next (prefetched early).
const NEXT = { title: 'muster', muster: 'arm', arm: 'siege', siege: 'mend', mend: 'arm' };

const ERAS = ['catapult', 'trebuchet', 'cannon', 'mortar', 'artillery', 'missile'];
const ALIAS = { missile: 'artillery' };

// The era whose recordings an era plays.
export function musicEra(era) {
  return ALIAS[era] || era;
}

// The loop for a mood in an era, or null when there is no recording.
export function trackFor(mood, era) {
  era = musicEra(era);
  const phase = PHASE[mood];
  if (!phase) return null;
  const name = phase === 'title' ? 'title' : `${era}-${phase}`;
  return LOOPS[name] ? name : null;
}

// The loop most likely to play after `name`.
export function nextTrack(name, era) {
  era = musicEra(era);
  if (!name) return null;
  const phase = name === 'title' ? 'title' : name.slice(name.lastIndexOf('-') + 1);
  const n = `${era}-${NEXT[phase]}`;
  return LOOPS[n] ? n : null;
}

// Every file an era can use, in the order they are wanted: the current
// track first, then the rest of the era's loops, then the stings, then the
// next era's opening loop so a stage win moves straight into music.
export function eraFiles(era, first) {
  era = musicEra(era);
  const out = [];
  const add = (n) => n && !out.includes(n) && out.push(n);
  add(first);
  add(nextTrack(first, era));
  for (const p of ['muster', 'arm', 'siege', 'mend']) if (LOOPS[`${era}-${p}`]) add(`${era}-${p}`);
  for (const s of STINGS) add(s);
  const after = ERAS[ERAS.indexOf(era) + 1];
  if (after) add(trackFor('calm', after));
  return out;
}

// Seconds from `pos` (seconds into the loop body) to its next bar line.
export function toNextBar(pos, loop) {
  const len = loop.end - loop.start;
  const bar = len / loop.bars;
  const p = ((pos % len) + len) % len;
  const left = bar - (p % bar);
  return left > bar - 0.02 ? 0 : left;
}
