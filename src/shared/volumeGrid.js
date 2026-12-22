/**
 * @file A cube of cells around the Sun that says which body fills each of them: seas, continents or gas clouds.
 *
 * A grid is { numbers, size, cellSize, radius }: the number of the body in every cell, counted from 1
 * (0 for clear space), the cells along each side, their width in light-years, and the distance from
 * the Sun, in the middle, to the sides.
 */

export function createVolumeGrid(radius, cellSize, getNumber) {
  const size = 2 * Math.round(radius / cellSize) + 1;
  const numbers = new Uint8Array(size ** 3);
  let index = 0;
  for (let i = 0; i < size; i += 1) {
    for (let j = 0; j < size; j += 1) {
      for (let k = 0; k < size; k += 1) {
        numbers[index] = getNumber(i * cellSize - radius, j * cellSize - radius, k * cellSize - radius);
        index += 1;
      }
    }
  }
  return { numbers, size, cellSize, radius };
}

/** Index of the cell at a point seen from the Sun, or -1. */
export function getCellIndex({ radius, cellSize, size }, x, y, z) {
  const i = Math.round((x + radius) / cellSize);
  const j = Math.round((y + radius) / cellSize);
  const k = Math.round((z + radius) / cellSize);
  return i < 0 || j < 0 || k < 0 || i >= size || j >= size || k >= size ? -1 : (i * size + j) * size + k;
}

/** Number of the body at a point seen from the Sun, or 0. */
export function getBodyNumber(grid, x, y, z) {
  const index = getCellIndex(grid, x, y, z);
  return index < 0 ? 0 : grid.numbers[index];
}

/** Rounds off a box of zeros and ones, a little along each axis. */
export function smoothBox(values, [, rows, columns], rounds) {
  let current = values;
  for (let round = 0; round < rounds; round += 1) {
    [rows * columns, columns, 1].forEach(stride => {
      const next = new Float32Array(current.length);
      // The outermost cells are clear, so what lies beyond them does not matter.
      for (let index = 0; index < current.length; index += 1) {
        next[index] = ((current[index - stride] ?? 0) + 2 * current[index] + (current[index + stride] ?? 0)) / 4;
      }
      current = next;
    });
  }
  return current;
}

/**
 * The cells for which `isPart(index)` holds in a box that just fits around them, as { values, size, start }:
 * the values from `getValue(index)`, `rest` around the grid, the number of cells along each axis, and the
 * first of them in the grid.
 */
export function cutBox(size, isPart, getValue, { margin = 2, rest = 0 } = {}) {
  const from = [size, size, size];
  const to = [-1, -1, -1];
  for (let index = 0; index < size ** 3; index += 1) {
    if (!isPart(index)) continue;
    [Math.floor(index / size / size), Math.floor(index / size) % size, index % size].forEach((position, axis) => {
      from[axis] = Math.min(from[axis], position);
      to[axis] = Math.max(to[axis], position);
    });
  }
  if (to[0] < 0) return { values: new Float32Array(0), size: [0, 0, 0], start: [0, 0, 0] };
  const start = from.map(value => value - margin);
  const box = to.map((value, axis) => value - from[axis] + 1 + 2 * margin);
  const values = new Float32Array(box[0] * box[1] * box[2]).fill(rest);
  for (let i = Math.max(0, start[0]); i < Math.min(size, start[0] + box[0]); i += 1) {
    for (let j = Math.max(0, start[1]); j < Math.min(size, start[1] + box[1]); j += 1) {
      for (let k = Math.max(0, start[2]); k < Math.min(size, start[2] + box[2]); k += 1) {
        values[((i - start[0]) * box[1] + j - start[1]) * box[2] + k - start[2]] = getValue((i * size + j) * size + k);
      }
    }
  }
  return { values, size: box, start };
}

/** Bodies with the given numbers as one, with values of 1 inside that fall to 0 outside. */
export function getBody({ numbers, size }, wanted, rounds) {
  const isPart = index => wanted.has(numbers[index]);
  const box = cutBox(size, isPart, index => (isPart(index) ? 1 : 0), { margin: rounds + 2 });
  return { ...box, values: smoothBox(box.values, box.size, rounds) };
}

/**
 * How much of what one sees in a direction belongs to each body, from near to far, as if they
 * were colored glass. Returns the share that is covered. `add(number, share)` is called for every step and
 * may return how much of its share it takes.
 */
export function lookThrough(grid, origin, direction, { from, to, density }, add) {
  let clear = 1;
  const covering = 1 - Math.exp(-density * grid.cellSize);
  for (let distance = from + grid.cellSize / 2; distance < to; distance += grid.cellSize) {
    const number = getBodyNumber(
      grid, origin.x + direction.x * distance, origin.y + direction.y * distance, origin.z + direction.z * distance
    );
    if (!number) continue;
    const share = clear * covering;
    clear -= add(number, share) ?? share;
  }
  return 1 - clear;
}
