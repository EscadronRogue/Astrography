/**
 * @file Paths over the skin of a body along which its name can be written, so the letters bend with it.
 *
 * A path runs as straight as the skin allows. It starts level, or on skin that looks up or down
 * in one of several directions, so that there is one that can be read from every side.
 */

/** Light-years over which the skin is evened out under the letters, and up to which its corners count. */
const SOFTNESS = 0.9;
const REACH = 2.2;
/** Light-years between two points of a path. */
const STEP = 0.6;
/** Letters float this far above the skin, so it does not cut into them. */
const LIFT = 0.16;
/** A name may bend away from its middle until this cosine. */
const MAX_BEND = 0.2;
/** Share of a name that has to lie inside of its region. */
const MIN_INSIDE = 0.9;
/** A size of letters is good when there is room for the name on this share of all sides. */
const MIN_SIDES = 0.6;
const SAMPLES_PER_SIDE = 7;
/** So many lines are kept for each side, at least this many light-years apart. */
const SPOTS_PER_SIDE = 4;
const SPOT_GAP = 2.5;
/** Rows are this many letter sizes apart. */
export const ROW_HEIGHT = 1.12;
/** Skin that looks up or down more than this has no direction that is level for every viewer. */
const STEEP = 0.62;
const TURNS = 6;
const SIDES = [];
for (const x of [-1, 0, 1]) {
  for (const y of [-1, 0, 1]) {
    for (const z of [-1, 0, 1]) if (x || y || z) SIDES.push([x, y, z].map(value => value / Math.hypot(x, y, z)));
  }
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, share) => [a[0] + b[0] * share, a[1] + b[1] * share, a[2] + b[2] * share];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = a => {
  const length = Math.sqrt(dot(a, a)) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};
/** The best few lines that are not almost at the same place. */
function pickApart(lines) {
  const chosen = [];
  const getQuality = ({ inside, bend }) => inside + 0.4 * bend;
  lines.sort((left, right) => getQuality(right) - getQuality(left)).some(line => {
    if (chosen.every(({ start }) => Math.hypot(...add(start, line.start, -1)) > SPOT_GAP)) chosen.push(line);
    return chosen.length === SPOTS_PER_SIDE;
  });
  return chosen;
}

/** The part of a direction that lies in the skin. */
const flatten = (direction, normal) => normalize(add(direction, normal, -dot(direction, normal)));

export class Skin {
  /**
   * @param {Object} surface - From buildSurface().
   * @param {Object} grid - The VolumeGrid it was made from.
   * @param {ArrayLike<number>} owners - Number of the part at every corner.
   */
  constructor({ positions, normals }, { cellSize, radius }, owners) {
    this.points = Float32Array.from(positions, value => value * cellSize - radius);
    this.normals = normals;
    this.owners = owners;
    this.count = owners.length;
    /** Corners by the box of the size REACH they are in. */
    this.radius = radius + REACH;
    this.columns = Math.ceil(2 * this.radius / REACH) + 1;
    this.boxes = Array.from({ length: this.columns ** 3 }, () => []);
    for (let index = 0; index < this.count; index += 1) this.boxes[this.getBox(...this.getCorner(this.points, index))].push(index);
    /** Results of findLines() by their key. */
    this.lines = new Map();
  }

  getCorner(values, index) {
    return [values[index * 3], values[index * 3 + 1], values[index * 3 + 2]];
  }

  getBox(x, y, z) {
    const { columns, radius } = this;
    return (Math.floor((x + radius) / REACH) * columns + Math.floor((y + radius) / REACH)) * columns + Math.floor((z + radius) / REACH);
  }

  /** Where the skin looks at the corner closest to a point. */
  getNormal([x, y, z]) {
    let [best, closest] = [0, Infinity];
    for (let index = 0; index < this.count; index += 1) {
      const gap = (this.points[index * 3] - x) ** 2 + (this.points[index * 3 + 1] - y) ** 2 + (this.points[index * 3 + 2] - z) ** 2;
      if (gap >= closest) continue;
      closest = gap;
      best = index;
    }
    return this.getCorner(this.normals, best);
  }

  /** The middle of the body, and how far it reaches from there in a direction. */
  getReach([right, up, back]) {
    if (!this.center) {
      this.center = [0, 0, 0];
      this.points.forEach((value, index) => { this.center[index % 3] += value / this.count; });
    }
    const { center, points } = this;
    let reach = 0;
    for (let index = 0; index < points.length; index += 3) {
      reach = Math.max(reach, (points[index] - center[0]) * right + (points[index + 1] - center[1]) * up + (points[index + 2] - center[2]) * back);
    }
    return { center, reach };
  }

  /**
   * The closest point of the evened skin, as { point, normal, owner }, or null where there is none.
   * It takes more rounds from farther away. This runs very often, so it does without arrays.
   */
  project([x, y, z], [right, up, back], rounds = 1) {
    const { boxes, columns, points, normals } = this;
    const limit = this.radius - REACH / 2;
    let owner = 0;
    for (let round = 0; round < rounds; round += 1) {
      if (Math.abs(x) > limit || Math.abs(y) > limit || Math.abs(z) > limit) return null;
      const box = this.getBox(x, y, z);
      let [total, closest] = [0, Infinity];
      let [centerX, centerY, centerZ, sumX, sumY, sumZ] = [0, 0, 0, 0, 0, 0];
      for (let step = 0; step < 27; step += 1) {
        const corners = boxes[box + (Math.floor(step / 9) - 1) * columns * columns + (Math.floor(step / 3) % 3 - 1) * columns + step % 3 - 1];
        if (!corners) continue;
        for (let position = 0; position < corners.length; position += 1) {
          const index = corners[position] * 3;
          const [gapX, gapY, gapZ] = [points[index] - x, points[index + 1] - y, points[index + 2] - z];
          const gap = gapX * gapX + gapY * gapY + gapZ * gapZ;
          // The other side of a thin part is not meant.
          if (gap > REACH * REACH || normals[index] * right + normals[index + 1] * up + normals[index + 2] * back < 0.1) continue;
          const weight = Math.exp(-gap / (2 * SOFTNESS * SOFTNESS));
          total += weight;
          centerX += gapX * weight;
          centerY += gapY * weight;
          centerZ += gapZ * weight;
          sumX += normals[index] * weight;
          sumY += normals[index + 1] * weight;
          sumZ += normals[index + 2] * weight;
          if (gap >= closest) continue;
          closest = gap;
          owner = this.owners[corners[position]];
        }
      }
      if (total < 0.05) return null;
      const length = Math.sqrt(sumX * sumX + sumY * sumY + sumZ * sumZ) || 1;
      right = sumX / length;
      up = sumY / length;
      back = sumZ / length;
      const height = (centerX * right + centerY * up + centerZ * back) / total;
      x += right * height;
      y += up * height;
      z += back * height;
    }
    return { point: [x, y, z], normal: [right, up, back], owner };
  }

  /** Goes a way over the skin. Returns the place and the direction there, or null if the skin ends. */
  walk({ point, normal }, direction, distance) {
    const count = Math.max(1, Math.ceil(distance / STEP));
    let place = { point, normal };
    let way = direction;
    for (let index = 0; index < count; index += 1) {
      place = this.project(add(place.point, way, distance / count), place.normal);
      if (!place) return null;
      way = flatten(way, place.normal);
    }
    return { place, way };
  }

  /**
   * Writes rows of text around a point.
   * @param {number[]} rows - Lengths of the rows.
   * @param {Set<number>|null} own - Parts on which the text should stand, or null for any.
   * @returns {{ rows: Object[][], inside: number, bend: number }|null} For each row its points from left to
   * right as { point, right, up, at }, with their distance `at` from the middle.
   */
  createLine(start, right, rows, rowHeight, own) {
    const up = cross(start.normal, right);
    let [outside, count, bend] = [0, 0, 1];
    /** A name that leaves its region too often need not be finished. */
    const allowed = (1 - MIN_INSIDE) * rows.reduce((sum, length) => sum + length / STEP + 3, 0);
    const paths = [];
    for (let row = 0; row < rows.length; row += 1) {
      const shift = ((rows.length - 1) / 2 - row) * rowHeight;
      let middle = { place: start, way: up };
      if (shift) middle = this.walk(start, shift > 0 ? up : up.map(value => -value), Math.abs(shift));
      if (!middle) return null;
      const { place } = middle;
      const level = flatten(right, place.normal);
      const path = [];
      const visit = ({ point, normal, owner }, way, at) => {
        count += 1;
        if (own && owner !== undefined && !own.has(owner)) outside += 1;
        bend = Math.min(bend, dot(normal, start.normal));
        path.push({ point: add(point, normal, LIFT), normal, right: way, up: cross(normal, way), at });
      };
      for (const side of [-1, 1]) {
        let current = { place, way: level.map(value => value * side) };
        if (side === 1) visit(place, level, 0);
        for (let at = STEP; at < rows[row] / 2 + STEP; at += STEP) {
          current = this.walk(current.place, current.way, STEP);
          if (!current || bend < MAX_BEND || outside > allowed) return null;
          visit(current.place, side < 0 ? current.way.map(value => -value) : current.way, side * at);
        }
        if (side < 0) path.reverse();
      }
      paths.push(path);
    }
    return { rows: paths, start: start.point, inside: 1 - outside / count, bend };
  }

  /** Corners of some parts to try, for every side to which they look. */
  getStarts(own) {
    const groups = SIDES.map(() => []);
    for (let index = 0; index < this.count; index += 1) {
      if (!own.has(this.owners[index])) continue;
      const normal = this.getCorner(this.normals, index);
      let best = 0;
      for (let side = 1; side < SIDES.length; side += 1) if (dot(SIDES[side], normal) > dot(SIDES[best], normal)) best = side;
      groups[best].push(index);
    }
    return groups.filter(group => group.length > 2).map(group => {
      const points = new Map(group.map(index => [index, this.getCorner(this.points, index)]));
      // Those in the middle of the group first.
      const center = [0, 1, 2].map(axis => [...points.values()].reduce((sum, point) => sum + point[axis], 0) / group.length);
      const gaps = new Map(group.map(index => [index, Math.hypot(...add(points.get(index), center, -1))]));
      const sorted = [...group].sort((left, right) => gaps.get(left) - gaps.get(right));
      const step = Math.max(1, sorted.length / SAMPLES_PER_SIDE);
      const chosen = Array.from({ length: Math.min(SAMPLES_PER_SIDE, sorted.length) }, (_, index) => sorted[Math.floor(index * step)]);
      return chosen.map(index => this.project(points.get(index), this.getCorner(this.normals, index), 2)).filter(Boolean);
    });
  }

  getDirections(normal) {
    const level = Math.abs(normal[1]) < 0.9 ? [normalize(cross([0, 1, 0], normal))] : [];
    if (Math.abs(normal[1]) < STEEP) return level;
    return Array.from({ length: TURNS }, (_, index) => {
      const angle = index / TURNS * 2 * Math.PI;
      return flatten([Math.cos(angle), 0, Math.sin(angle)], normal);
    });
  }

  /**
   * Finds where a name can stand, on as many sides of its region as possible.
   * @param {Object} options
   * @param {string} options.key - Tells apart what has been asked before.
   * @param {Set<number>} options.own - Numbers of the parts that make up the region.
   * @param {boolean} [options.canOverflow] - For regions that are smaller than their name.
   * @param {number[][]} options.choices - Lengths of the rows for letters of size 1, for every way to break the name.
   * @param {number[]} options.sizes - Sizes of the letters in light-years, best first.
   * This takes a while, so it is a generator that can be left at every `yield`.
   * @returns {{ size: number, choice: number, lines: Object[] }}
   */
  * findLines({ key, own, canOverflow = false, choices, sizes }) {
    if (this.lines.has(key)) return this.lines.get(key);
    const groups = this.getStarts(own);
    yield;
    let best = { size: sizes.at(-1), choice: choices.length - 1, lines: [], share: -1 };
    for (const size of sizes) {
      for (let choice = 0; choice < choices.length && best.share < MIN_SIDES; choice += 1) {
        const rows = choices[choice].map(length => length * size);
        const lines = [];
        let count = 0;
        for (const starts of groups) {
          const found = [];
          for (const start of starts) {
            this.getDirections(start.normal).forEach((right, turn) => {
              const line = this.createLine(start, right, rows, size * ROW_HEIGHT, canOverflow ? null : own);
              if (line && line.inside >= MIN_INSIDE) found.push({ turn, ...line });
            });
            yield;
          }
          if (found.length) count += 1;
          // The best ones for every direction.
          Map.groupBy(found, ({ turn }) => turn).forEach(same => lines.push(...pickApart(same)));
        }
        const share = count / Math.max(1, groups.length);
        // Smaller letters have to be worth it.
        if (share > best.share + 0.12) best = { size, choice, lines, share };
      }
      if (best.share >= MIN_SIDES) break;
    }
    this.lines.set(key, best);
    return best;
  }
}

/** The place on a path at a distance from its middle. */
export function getPathPoint(path, at) {
  const first = path[0].at;
  const position = Math.max(0, Math.min(path.length - 1.001, (at - first) / STEP));
  const index = Math.floor(position);
  const share = position - index;
  const [from, to] = [path[index], path[index + 1]];
  const mix = name => from[name].map((value, axis) => value + (to[name][axis] - value) * share);
  const right = normalize(mix('right'));
  const normal = flatten(mix('normal'), right);
  return { point: mix('point'), right, up: cross(normal, right), normal };
}
