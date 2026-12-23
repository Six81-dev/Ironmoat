// Arrows at the edge of the screen toward ships out of view, mainly for
// upright phones, which show only part of the map.

// Groups ships that are off screen by where they lie. `points` are
// { x, y, behind } in screen pixels; `box` is the clear part of the screen,
// { l, t, r, b }. Returns [{ x, y, angle, count }], one per eighth of a turn.
export function edgeMarks(points, box, screen) {
  const cx = (box.l + box.r) / 2;
  const cy = (box.t + box.b) / 2;
  const groups = new Map();
  for (const p of points) {
    if (!p.behind && p.x >= 0 && p.y >= 0 && p.x <= screen.w && p.y <= screen.h) continue;
    // A point behind the camera projects mirrored through the centre.
    const dx = p.behind ? cx - p.x : p.x - cx;
    const dy = p.behind ? cy - p.y : p.y - cy;
    const l = Math.hypot(dx, dy) || 1;
    const key = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
    const g = groups.get(key) || { dx: 0, dy: 0, count: 0 };
    g.dx += dx / l;
    g.dy += dy / l;
    g.count++;
    groups.set(key, g);
  }
  return [...groups.values()].map(({ dx, dy, count }) => {
    const k = Math.min((box.r - box.l) / 2 / Math.max(1e-6, Math.abs(dx)), (box.b - box.t) / 2 / Math.max(1e-6, Math.abs(dy)));
    return { x: cx + dx * k, y: cy + dy * k, angle: Math.atan2(dy, dx), count };
  });
}

export class EdgeArrows {
  constructor(el) {
    this.el = el;
    this.pool = [];
  }

  // `project(x, y)` turns a map spot into a screen point (WorldView.toScreen).
  update(ships, project, top) {
    const screen = { w: window.innerWidth, h: window.innerHeight };
    const box = { l: 34, t: top + 34, r: screen.w - 34, b: screen.h - 110 };
    const marks = ships.length ? edgeMarks(ships.map((s) => project(s.x, s.y)), box, screen) : [];
    while (this.pool.length < marks.length) {
      const d = document.createElement('div');
      d.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4l12 8-12 8z"/></svg><b></b>';
      this.el.appendChild(d);
      this.pool.push(d);
    }
    this.pool.forEach((d, i) => {
      const m = marks[i];
      d.classList.toggle('hidden', !m);
      if (!m) return;
      d.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)`;
      d.firstChild.style.transform = `rotate(${m.angle.toFixed(3)}rad)`;
      d.lastChild.textContent = m.count;
    });
  }
}
