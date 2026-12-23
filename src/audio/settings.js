// Volume settings, kept in the browser between visits.
const KEY = 'ironmoat.audio.v1';

export const AUDIO_DEFAULTS = Object.freeze({
  master: 0.8,
  sfx: 0.66,
  music: 0.86,
  ambience: 0.51,
  muted: false,
});

const clamp01 = (v) => Math.min(1, Math.max(0, v));

export function loadAudioSettings(storage = globalThis.localStorage) {
  const s = { ...AUDIO_DEFAULTS };
  try {
    const raw = JSON.parse(storage.getItem(KEY) || '{}');
    for (const k of ['master', 'sfx', 'music', 'ambience']) {
      if (typeof raw[k] === 'number' && Number.isFinite(raw[k])) s[k] = clamp01(raw[k]);
    }
    if (typeof raw.muted === 'boolean') s.muted = raw.muted;
  } catch {
    // unreadable or unavailable storage: defaults
  }
  return s;
}

export function saveAudioSettings(s, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(s));
  } catch {
    // private mode: settings just are not kept
  }
}

// Sliders are linear 0..1; ears are not. A squared curve makes the middle of a
// slider sound like the middle.
export const sliderGain = (v) => clamp01(v) ** 2;
