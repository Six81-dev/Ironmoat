// The studio intro's script, in seconds from the tap. Everything on the screen
// and in the sound is worked out from these, so the two stay together.

export const T = {
  fuse: 0.2, // the first letter is lit
  gap: 0.17, // between one letter and the next
  burn: 0.95, // a fuse's way round its letter
  lift: 2.12, // the white-hot letters draw back
  slam: 2.5, // and strike the wall
  gild: 3.45, // the edge of light that turns the steel to gold
  gilded: 4.15,
  dive: 4.95, // into the eye of the big E
  end: 5.85,
};

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// How far round letter `i` its fuse has burnt: 0..1.
export function burnt(i, t) {
  const k = clamp((t - T.fuse - i * T.gap) / T.burn);
  return k * (1.6 - 0.6 * k);
}

// When the fuse on letter `i` gets to `k`.
export function burnTime(i, k) {
  const s = (1.6 - Math.sqrt(2.56 - 2.4 * k)) / 1.2;
  return T.fuse + i * T.gap + s * T.burn;
}

// How far the letters stand off the wall.
export function liftAt(i, t) {
  if (t < T.lift) return 0;
  if (t < T.slam) {
    const k = (t - T.lift) / (T.slam - T.lift);
    // Up slowly, down in the last fifth.
    return k < 0.8 ? 1.5 * smooth(0, 0.8, k) * (1 + 0.12 * Math.sin(i * 2.1)) : 1.5 * (1 - ((k - 0.8) / 0.2) ** 2);
  }
  return 0;
}

// The camera: [seconds, x, y, z, target x, y, z]. `front` is the distance the
// whole logo fits at.
export function cameraKeys(front, portrait) {
  const c = portrait ? 1.25 : 1; // an upright screen needs more room round a letter
  return [
    [0, 0, 0, front, 0, 0, 0],
    [0.62, -8.6, -2.3, 4.6 * c, -5.9, 0.3, 0],
    [1.25, -2.6, -2.5, 4.3 * c, -0.6, 0.2, 0],
    [1.85, 4.6, -1.7, 5 * c, 4.4, 0.1, 0],
    [2.42, 0, -0.5, front * 1.02, 0, 0, 0],
    [T.dive - 0.25, 0, 0, front * 0.93, 0, 0, 0],
    [T.end, -0.42, 1.12, 0.7, -0.42, 1.12, -4],
  ];
}

// A smooth path through the keys that never swings past one.
export function along(keys, t) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0;
  while (t >= keys[i + 1][0]) i++;
  const h = keys[i + 1][0] - keys[i][0];
  const s = (t - keys[i][0]) / h;
  const rate = (j, c) => (keys[j + 1][c] - keys[j][c]) / (keys[j + 1][0] - keys[j][0]);
  const slope = (j, c) => {
    if (j === 0 || j === n - 1) return 0;
    const a = rate(j - 1, c);
    const b = rate(j, c);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  return keys[0].slice(1).map((_, k) => {
    const c = k + 1;
    const [p, q] = [keys[i][c], keys[i + 1][c]];
    return (
      p * (1 + 2 * s) * (1 - s) ** 2 + slope(i, c) * h * s * (1 - s) ** 2 + q * s * s * (3 - 2 * s) + slope(i + 1, c) * h * s * s * (s - 1)
    );
  });
}
