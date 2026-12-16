// Sound controls: the speaker button (mute toggle, also the M key) and the
// volume sliders shown on the title card and the pause card.

const SLIDERS = [
  ['master', 'Master'],
  ['sfx', 'Effects'],
  ['music', 'Music'],
  ['ambience', 'Ambience'],
];

const ICON_ON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_OFF =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

export function mountSoundControls(engine, { button, panels = [], onClick } = {}) {
  const inputs = [];
  for (const panel of panels) {
    if (!panel) continue;
    panel.innerHTML = '';
    // The pause card resumes on a click; the sliders must not.
    for (const t of ['click', 'pointerdown', 'pointerup']) panel.addEventListener(t, (e) => e.stopPropagation());
    for (const [key, label] of SLIDERS) {
      const row = document.createElement('label');
      row.className = 'sound-row';
      const name = document.createElement('span');
      name.textContent = label;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.step = '1';
      input.dataset.key = key;
      input.setAttribute('aria-label', `${label} volume`);
      input.addEventListener('input', () => {
        engine.unlock();
        engine.set(key, Number(input.value) / 100);
        if (key === 'master' && engine.settings.muted && Number(input.value) > 0) engine.set('muted', false);
      });
      input.addEventListener('change', () => onClick && onClick());
      row.append(name, input);
      panel.appendChild(row);
      inputs.push(input);
    }
    const mute = document.createElement('button');
    mute.className = 'secondary sound-mute';
    mute.addEventListener('click', () => engine.toggleMute());
    panel.appendChild(mute);
    inputs.push(mute);
  }

  if (button) {
    button.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      engine.toggleMute();
    });
  }

  const sync = (s) => {
    for (const el of inputs) {
      if (el.tagName === 'INPUT') el.value = String(Math.round(s[el.dataset.key] * 100));
      else el.textContent = s.muted ? 'Sound off · tap to unmute' : 'Mute all';
    }
    if (button) {
      button.innerHTML = s.muted ? ICON_OFF : ICON_ON;
      button.classList.toggle('muted', s.muted);
      button.setAttribute('aria-label', s.muted ? 'Unmute sound' : 'Mute sound');
    }
  };
  engine.onChange(sync);
  sync(engine.settings);
}
