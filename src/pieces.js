// Stone pieces: polyominoes of 1 to 5 tiles.
const SHAPES = {
  1: [[[0, 0]]],
  2: [[[0, 0], [1, 0]]],
  3: [
    [[0, 0], [1, 0], [2, 0]],
    [[0, 0], [1, 0], [0, 1]],
  ],
  4: [
    [[0, 0], [1, 0], [2, 0], [3, 0]],
    [[0, 0], [0, 1], [0, 2], [1, 2]],
    [[1, 0], [1, 1], [1, 2], [0, 2]],
    [[0, 0], [1, 0], [2, 0], [1, 1]],
    [[1, 0], [2, 0], [0, 1], [1, 1]],
    [[0, 0], [1, 0], [1, 1], [2, 1]],
    [[0, 0], [1, 0], [0, 1], [1, 1]],
  ],
  5: [
    [[0, 0], [0, 1], [0, 2], [0, 3], [1, 3]],
    [[0, 0], [1, 0], [2, 0], [1, 1], [1, 2]],
    [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1]],
    [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2]],
    [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]],
    [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2]],
    [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]],
  ],
};

export function normalize(cells) {
  const minX = Math.min(...cells.map((c) => c[0]));
  const minY = Math.min(...cells.map((c) => c[1]));
  return cells.map(([x, y]) => [x - minX, y - minY]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

export function rotateCells(cells) {
  return normalize(cells.map(([x, y]) => [-y, x]));
}

export function randomPiece(rng, weights) {
  const size = rng.weighted(Object.entries(weights).map(([k, w]) => [Number(k), w]));
  let cells = normalize(rng.pick(SHAPES[size]));
  const turns = rng.int(0, 3);
  for (let i = 0; i < turns; i++) cells = rotateCells(cells);
  return { cells, size };
}

// Top-left tile that centres the piece's bounding box on a cursor position.
export function pieceAnchor(cells, fx, fy) {
  const bw = Math.max(...cells.map((c) => c[0])) + 1;
  const bh = Math.max(...cells.map((c) => c[1])) + 1;
  return [Math.round(fx - bw / 2), Math.round(fy - bh / 2)];
}

export { SHAPES };
