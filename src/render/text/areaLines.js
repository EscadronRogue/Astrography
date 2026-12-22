/**
 * @file Finds out how the name of an area is written across it, like on the maps of an atlas: along the middle
 * of its shape from end to end, gently bent, as large as there is room for, and spread over most of its length.
 *
 * Areas are given as fields of a coarse picture of the view. All lengths are in fields unless it says pixels.
 */

/** Points of a line that are looked at to see how much room there is. */
const SAMPLES = 40;
/** Ends of a line are looked for where the area is at least this share as wide as in its widest place. */
const MIN_END_DEPTH = 0.3;
/** Vertical ways count a little less, so names of round areas run from left to right. */
const VERTICAL_WEIGHT = 0.8;
/** A name takes this share of the length of its area, if it can be spread so far. */
const FILLED_SHARE = 0.78;
/** Share of the space for its smallest letters that an area needs at least. */
const MIN_FILLING = 0.7;
/** Half of the height of a row that has to be free, in sizes of its letters. */
const HALF_ROW = 0.43;
/** Rows are this many letter sizes apart. */
export const ROW_HEIGHT = 1.12;
/** Largest bend of a line within the size of a letter, in radians. */
const MAX_BEND = 0.2;
/** Largest turn from one end of a name to the other, in radians. */
const MAX_TURN = 1.5;
/** Names prefer to stand in the very middle, on few rows, and not to be steep. */
const SHIFTS = Object.freeze([0, -0.08, 0.08, -0.16, 0.16]);
const SHIFT_COST = 1.6;
const ROW_COST = 0.12;
const STEEP_COST = 0.4;

/** Parts of the middle line from end to end along which a name can run, and their value. */
const STRETCHES = Object.freeze([[0, 1, 1], [0.15, 0.85, 0.95], [0, 0.6, 0.75], [0.4, 1, 0.75]]);

const NEIGHBORS = Object.freeze([[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]);

/**
 * Connected parts of a list of fields, largest first, each as a list of fields. `areJoined` tells whether two of
 * them next to each other belong together, if that is not always so.
 */
export function findPatches(fields, { columns, rows }, areJoined = null) {
  const isOpen = new Uint8Array(columns * rows);
  fields.forEach(field => { isOpen[field] = 1; });
  const patches = [];
  fields.forEach(start => {
    if (!isOpen[start]) return;
    const patch = [start];
    isOpen[start] = 0;
    for (let position = 0; position < patch.length; position += 1) {
      const field = patch[position];
      const column = field % columns;
      for (let side = 0; side < 4; side += 1) {
        const x = column + NEIGHBORS[side][0];
        const next = field + NEIGHBORS[side][0] + NEIGHBORS[side][1] * columns;
        if (x < 0 || x >= columns || !isOpen[next] || (areJoined && !areJoined(field, next))) continue;
        isOpen[next] = 0;
        patch.push(next);
      }
    }
    patches.push(patch);
  });
  return patches.sort((left, right) => right.length - left.length);
}

/** How far every field of a patch is from its border. Fields outside have 0. */
export function getDepths(patch, { columns, rows }) {
  // One more field on every side, so the edge of the picture is a border too.
  const width = columns + 2;
  const depths = new Float32Array(width * (rows + 2));
  patch.forEach(field => { depths[(Math.floor(field / columns) + 1) * width + field % columns + 1] = 1e6; });
  const relax = (index, sides) => {
    if (!depths[index]) return;
    sides.forEach(([step, length]) => { depths[index] = Math.min(depths[index], depths[index + step] + length); });
  };
  const [before, after] = [-1, 1].map(sign => [[sign, 1], [sign * width, 1], [sign * (width - 1), Math.SQRT2], [sign * (width + 1), Math.SQRT2]]);
  for (let index = width; index < depths.length - width; index += 1) relax(index, before);
  for (let index = depths.length - width - 1; index >= width; index -= 1) relax(index, after);
  const result = new Float32Array(columns * rows);
  patch.forEach(field => { result[field] = depths[(Math.floor(field / columns) + 1) * width + field % columns + 1] - 0.5; });
  return result;
}

const STEPS = Object.freeze(NEIGHBORS.map(([right, down]) => Math.hypot(right, down * VERTICAL_WEIGHT)));

/** Shortest ways from a field to all others of its patch. `getCost` makes some of them longer. */
function findWays(start, depths, { columns, rows }, getCost) {
  const lengths = new Float32Array(depths.length).fill(Infinity);
  const origins = new Int32Array(depths.length).fill(-1);
  lengths[start] = 0;
  // Ways of about the same length wait together, which is quicker than keeping them in order.
  const waiting = [[start]];
  for (let round = 0; round < waiting.length; round += 1) {
    const fields = waiting[round];
    if (!fields) continue;
    for (let position = 0; position < fields.length; position += 1) {
      const field = fields[position];
      const length = lengths[field];
      if (Math.floor(length) !== round) continue;
      const column = field % columns;
      const row = (field - column) / columns;
      for (let side = 0; side < 8; side += 1) {
        const x = column + NEIGHBORS[side][0];
        const y = row + NEIGHBORS[side][1];
        const next = y * columns + x;
        if (x < 0 || y < 0 || x >= columns || y >= rows || !depths[next]) continue;
        const total = Math.fround(length + STEPS[side] * getCost(next));
        if (total >= lengths[next] - 1e-4) continue;
        lengths[next] = total;
        origins[next] = field;
        (waiting[Math.floor(total)] ??= []).push(next);
      }
    }
  }
  return { lengths, origins };
}

/** The way through the middle of a patch from one far end to the other, as a list of [column, row]. */
export function findSpine(patch, depths, grid) {
  const deepest = patch.reduce((best, field) => (depths[field] > depths[best] ? field : best));
  const limit = MIN_END_DEPTH * depths[deepest];
  const findFarthest = ({ lengths }) => {
    let best = deepest;
    patch.forEach(field => { if (depths[field] >= limit && lengths[field] < Infinity && lengths[field] > lengths[best]) best = field; });
    return best;
  };
  const first = findFarthest(findWays(deepest, depths, grid, () => 1));
  const last = findFarthest(findWays(first, depths, grid, () => 1));
  const { origins } = findWays(first, depths, grid, field => 0.3 / (0.12 + depths[field] / depths[deepest]) ** 2);
  const path = [];
  for (let field = last; field !== -1; field = origins[field]) {
    path.push([field % grid.columns, Math.floor(field / grid.columns)]);
  }
  return path;
}

/** Points at equal distances along a line. */
function spreadPoints(points, count) {
  const lengths = [0];
  points.slice(1).forEach(([x, y], index) => lengths.push(lengths[index] + Math.hypot(x - points[index][0], y - points[index][1])));
  const total = lengths.at(-1);
  let index = 0;
  return Array.from({ length: count }, (_, step) => {
    const target = total * step / (count - 1);
    while (index < points.length - 2 && lengths[index + 1] < target) index += 1;
    const share = (target - lengths[index]) / (lengths[index + 1] - lengths[index] || 1);
    return points[index].map((value, axis) => value + (points[index + 1][axis] - value) * share);
  });
}

/** Smoothest curve of a degree (1 to 3) through points, which wide places draw more strongly. */
function fitCurve(points, weights, degree) {
  const size = degree + 1;
  const matrix = Array.from({ length: size }, () => new Array(size + 2).fill(0));
  points.forEach(([x, y], index) => {
    const t = 2 * index / (points.length - 1) - 1;
    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) matrix[row][column] += weights[index] * t ** (row + column);
      matrix[row][size] += weights[index] * x * t ** row;
      matrix[row][size + 1] += weights[index] * y * t ** row;
    }
  });
  for (let pivot = 0; pivot < size; pivot += 1) {
    const value = matrix[pivot][pivot] || 1e-9;
    for (let column = 0; column < size + 2; column += 1) matrix[pivot][column] /= value;
    for (let row = 0; row < size; row += 1) {
      if (row === pivot) continue;
      const factor = matrix[row][pivot];
      for (let column = 0; column < size + 2; column += 1) matrix[row][column] -= factor * matrix[pivot][column];
    }
  }
  const evaluate = (t, axis) => matrix.reduce((sum, row, power) => sum + row[size + axis] * t ** power, 0);
  return spreadPoints(Array.from({ length: SAMPLES + 1 }, (_, index) => {
    const t = 2 * index / SAMPLES - 1;
    return [evaluate(t, 0), evaluate(t, 1)];
  }), SAMPLES + 1);
}

/** The longest level line through the area at the height of its middle. */
function getLevelLine(patch, depths, { columns }) {
  const deepest = patch.reduce((best, field) => (depths[field] > depths[best] ? field : best));
  const row = Math.floor(deepest / columns);
  let [from, to] = [deepest, deepest];
  while (from - 1 >= row * columns && depths[from - 1]) from -= 1;
  while (to + 1 < (row + 1) * columns && depths[to + 1]) to += 1;
  return spreadPoints([[from % columns, row], [Math.max(to, from + 1) - row * columns, row]], SAMPLES + 1);
}

/** Turns a line so that text along it is not upside down. Steep text is read from below to above. */
function makeReadable(line) {
  const [right, down] = [line.at(-1)[0] - line[0][0], line.at(-1)[1] - line[0][1]];
  const isReversed = Math.abs(right) > 0.25 * Math.abs(down) ? right < 0 : down > 0;
  return isReversed ? [...line].reverse() : line;
}

/** Largest bend between neighboring points of a part of a line for each unit of length, and the turn of all of it. */
function getBend(line, from, to, step) {
  let [strongest, turn, first] = [0, 0, null];
  let previous = null;
  for (let index = from; index < to; index += 1) {
    const angle = Math.atan2(line[index + 1][1] - line[index][1], line[index + 1][0] - line[index][0]);
    first ??= angle;
    if (previous !== null) {
      const change = Math.atan2(Math.sin(angle - previous), Math.cos(angle - previous));
      strongest = Math.max(strongest, Math.abs(change) / step);
      turn += change;
    }
    previous = angle;
  }
  return { strongest, turn: Math.abs(turn) };
}

/** The largest letters with which text fits onto a line, or null. */
function fitLetters(line, rooms, { widths, rows, fieldSize, minSize, maxSize, maxSpread }) {
  const length = spreadLength(line);
  if (length < 1) return null;
  const step = length / SAMPLES;
  let best = null;
  widths.forEach((width, choice) => {
    const count = rows[choice];
    SHIFTS.forEach(shift => {
      const middle = SAMPLES * (0.5 + shift);
      const reach = Math.min(middle, SAMPLES - middle);
      /** Whether text of a size and length has enough room everywhere. */
      const hasRoom = (size, textLength) => {
        const half = textLength / 2 / step;
        if (half > reach) return false;
        const [from, to] = [Math.floor(middle - half), Math.ceil(middle + half)];
        const free = (count - 1) / 2 * ROW_HEIGHT * size + HALF_ROW * size;
        for (let index = Math.max(0, from); index <= Math.min(SAMPLES, to); index += 1) if (rooms[index] < free) return false;
        const { strongest, turn } = getBend(line, Math.max(0, from), Math.min(SAMPLES, to), step);
        return strongest * size * count <= MAX_BEND && turn <= MAX_TURN;
      };
      let size = maxSize / fieldSize;
      while (size * fieldSize >= minSize && !hasRoom(size, width * size)) size *= 0.93;
      if (size * fieldSize < minSize) return;
      const score = size * (1 - SHIFT_COST * Math.abs(shift)) * (1 - ROW_COST * (count - 1));
      if (best && score <= best.score) return;
      let spread = Math.max(1, Math.min(maxSpread, FILLED_SHARE * length / (width * size)));
      while (spread > 1 && !hasRoom(size, width * size * spread)) spread = Math.max(1, spread - 0.05);
      best = { score, size, choice, spread, middle: middle / SAMPLES, length: width * size * spread, total: length };
    });
  });
  return best;
}

/** The part of a line that the letters fill, with as many points. */
const cutPart = (line, { middle, length, total }) => line.map((_, index) => {
  const position = Math.max(0, Math.min(SAMPLES - 1e-6, (middle + (index / SAMPLES - 0.5) * length / total) * SAMPLES));
  const start = Math.floor(position);
  return line[start].map((value, axis) => value + (line[start + 1][axis] - value) * (position - start));
});

const spreadLength = line => line.slice(1).reduce((sum, [x, y], index) => sum + Math.hypot(x - line[index][0], y - line[index][1]), 0);

/**
 * Finds the best way to write a name across a patch.
 * @param {number[]} patch - Its fields, from findPatches().
 * @param {Object} grid - { columns, rows, fieldSize }, with the size of a field in pixels.
 * @param {Object} text - `widths` of the text for letters of size 1, for every way to break it into rows, how many
 * `rows` that makes, `minSize` and `maxSize` of the letters in pixels, and how far they may be spread (`maxSpread`).
 * @returns {{ points: number[][], size: number, spread: number, choice: number, length: number }|null} Points in
 * pixels from the beginning to the end of the name at equal distances, and the size of its letters in pixels.
 */
export function findAreaLine(patch, { columns: allColumns, fieldSize }, text) {
  // Not even the smallest letters would fit into less than this.
  const smallest = Math.min(...text.widths.map((width, choice) => width * text.rows[choice])) * text.minSize ** 2;
  if (patch.length * fieldSize ** 2 < MIN_FILLING * smallest) return null;
  const [cut, grid, corner] = cutOut(patch, allColumns);
  const line = findLineInside(cut, { ...grid, fieldSize }, text);
  return line && { ...line, points: line.points.map(([x, y]) => [x + corner[0] * fieldSize, y + corner[1] * fieldSize]) };
}

/** The largest circle inside of a patch, as its middle and radius in pixels. */
export function findCircle(patch, { columns: allColumns, fieldSize }) {
  const [cut, grid, corner] = cutOut(patch, allColumns);
  const depths = getDepths(cut, grid);
  const deepest = cut.reduce((best, field) => (depths[field] > depths[best] ? field : best));
  return {
    x: (deepest % grid.columns + corner[0] + 0.5) * fieldSize,
    y: (Math.floor(deepest / grid.columns) + corner[1] + 0.5) * fieldSize,
    radius: depths[deepest] * fieldSize
  };
}

/** The part of the picture around a patch: its fields there, its size, and its left upper corner. */
function cutOut(patch, columns) {
  let [left, top, right, bottom] = [Infinity, Infinity, 0, 0];
  patch.forEach(field => {
    const column = field % columns;
    const row = (field - column) / columns;
    left = Math.min(left, column);
    right = Math.max(right, column);
    top = Math.min(top, row);
    bottom = Math.max(bottom, row);
  });
  const width = right - left + 1;
  const cut = patch.map(field => (Math.floor(field / columns) - top) * width + field % columns - left);
  return [cut, { columns: width, rows: bottom - top + 1 }, [left, top]];
}

function findLineInside(patch, grid, text) {
  const { columns, rows, fieldSize } = grid;
  const depths = getDepths(patch, grid);
  const way = findSpine(patch, depths, grid);
  if (way.length < 2) return null;
  const spine = spreadPoints(way, SAMPLES + 1);
  const getRoom = ([x, y]) => {
    const [column, row] = [Math.round(x), Math.round(y)];
    return column < 0 || row < 0 || column >= columns || row >= rows ? 0 : depths[row * columns + column];
  };
  const weights = spine.map(point => Math.max(0.2, getRoom(point)));
  // Round areas have no direction, so a level name is best there. In long ones it would ignore their shape.
  const elongation = spreadLength(spine) / (2 * Math.max(...patch.map(field => depths[field])));
  const levelValue = Math.max(0.45, Math.min(1.1, 1.1 - 0.5 * (elongation - 1.1)));
  let best = null;
  // Long, winding areas have better stretches than all of their length.
  const curves = STRETCHES.flatMap(([from, to, stretchValue]) => {
    const [first, last] = [Math.round(from * SAMPLES), Math.round(to * SAMPLES)];
    if (stretchValue < 1 && elongation < 3) return [];
    const [points, own] = [spine.slice(first, last + 1), weights.slice(first, last + 1)];
    return [3, 2, 1].map(degree => ({ curve: fitCurve(points, own, degree), value: stretchValue }));
  });
  [...curves, { curve: getLevelLine(patch, depths, grid), value: levelValue }].forEach(({ curve, value }) => {
    const found = fitLetters(curve, curve.map(getRoom), { ...text, fieldSize });
    if (!found) return;
    // The name may only fill a part of the line, which has a direction of its own.
    const line = makeReadable(cutPart(curve, found));
    const chord = [line.at(-1)[0] - line[0][0], line.at(-1)[1] - line[0][1]];
    const steepness = Math.abs(chord[1]) / (Math.hypot(...chord) || 1);
    // Long names along the area are better than large ones across it.
    const score = value * found.score * (0.6 + 0.4 * found.length / found.total) * (1 - STEEP_COST * steepness ** 2);
    if (!best || score > best.score) best = { ...found, line, score };
  });
  if (!best) return null;
  const points = best.line.map(point => point.map(value => (value + 0.5) * fieldSize));
  return { points, size: best.size * fieldSize, spread: best.spread, choice: best.choice, length: best.length * fieldSize };
}
