/**
 * @file Dashed lines where parts of the same sea or continent meet, so one sees that they belong together.
 */
import * as THREE from '../../vendor/three.js';
import { SegmentBuffer, createLineLayer } from '../../render/layers/lineLayer.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getPlaceMap } from './placeData.js';

const COLOR = hexToUnitRgb('#f3efe2');
const WIDTH = 1.5;
const ALPHA = 0.8;
/** Lengths of dashes and gaps: on bodies in cells of the landscape, on the sky in fields of the picture. */
const DASHES = Object.freeze({ space: Object.freeze([0.75, 0.55]), sky: Object.freeze([0.95, 0.75]) });
/** Rounds in which the corners are taken out of a line. */
const SMOOTHING = 12;
/** Cells between a line and the skin below it. */
export const LINE_LIFT = 0.18;
/** Shorter lines are only remains of where three places meet. */
const MIN_LENGTH = 1.6;

/**
 * Joins pieces [from, to] to lines, each a list of nodes. Lines end where more or less than two pieces meet.
 * Nodes are the same if they are equal.
 */
export function joinPieces(pieces) {
  const open = new Map();
  pieces.forEach(piece => piece.forEach(node => {
    if (!open.has(node)) open.set(node, new Set());
    open.get(node).add(piece);
  }));
  const isEnd = new Map([...open].map(([node, own]) => [node, own.size !== 2]));
  const lines = [];
  const follow = (start, first) => {
    const line = [start];
    let [node, piece] = [start, first];
    while (piece) {
      open.get(piece[0]).delete(piece);
      open.get(piece[1]).delete(piece);
      node = piece[0] === node ? piece[1] : piece[0];
      line.push(node);
      piece = isEnd.get(node) ? null : [...open.get(node)][0];
    }
    lines.push(line);
  };
  // What is left after all lines with ends are rings.
  [true, false].forEach(wantsEnd => open.forEach((own, node) => {
    if (isEnd.get(node) !== wantsEnd) return;
    while (own.size) follow(node, [...own][0]);
  }));
  return lines;
}

/** Takes the corners out of a line of points, given as lists of numbers. Its ends stay, unless it is a ring. */
export function smoothLine(points, rounds = SMOOTHING) {
  const last = points.length - 1;
  const isRing = last > 2 && points[0].every((value, axis) => value === points[last][axis]);
  let current = points;
  for (let round = 0; round < rounds; round += 1) {
    const before = current;
    current = before.map((point, index) => {
      const isEnd = index === 0 || index === last;
      if (isEnd && !isRing) return point;
      const [previous, next] = isEnd ? [before[last - 1], before[1]] : [before[index - 1], before[index + 1]];
      return point.map((value, axis) => (previous[axis] + 2 * value + next[axis]) / 4);
    });
  }
  return current;
}

const getLength = points => points.slice(1).reduce((sum, point, index) => (
  sum + Math.hypot(...point.map((value, axis) => value - points[index][axis]))
), 0);

/** Cuts a line into dashes, each a list of points. It begins and ends with a whole dash. */
export function cutDashes(points, [dash, gap]) {
  const length = getLength(points);
  const count = Math.max(1, Math.round((length + gap) / (dash + gap)));
  const scale = length / (count * dash + (count - 1) * gap);
  const [on, period] = [dash * scale, (dash + gap) * scale];
  const dashes = Array.from({ length: count }, () => []);
  let passed = 0;
  points.slice(1).forEach((end, index) => {
    const start = points[index];
    const step = Math.hypot(...end.map((value, axis) => value - start[axis]));
    if (!step) return;
    const at = distance => start.map((value, axis) => value + (end[axis] - value) * (distance - passed) / step);
    for (let number = Math.floor(passed / period); number < count && number * period < passed + step; number += 1) {
      const from = Math.max(passed, number * period);
      const to = Math.min(passed + step, number * period + on);
      if (to <= from) continue;
      if (!dashes[number].length) dashes[number].push(at(from));
      dashes[number].push(at(to));
    }
    passed += step;
  });
  return dashes.filter(points => points.length > 1);
}

/**
 * Lines between fields of a picture with different numbers, as lists of [column, row]. Whole numbers are the
 * corners of the fields.
 * @param {ArrayLike<number>} seen - The number of the place in every field, or 0.
 * @param {Function} belongTogether - (number, other) → whether they are parts of the same body.
 */
export function getPictureBorders(seen, { columns, rows, wraps = false }, belongTogether) {
  const nodes = new Map();
  const getNode = (column, row) => {
    const key = row * (columns + 1) + column;
    if (!nodes.has(key)) nodes.set(key, [column, row]);
    return nodes.get(key);
  };
  const areApart = (number, other) => number !== other && number && other && belongTogether(number, other);
  const pieces = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const number = seen[row * columns + column];
      if ((wraps || column + 1 < columns) && areApart(number, seen[row * columns + (column + 1) % columns])) {
        pieces.push([getNode(column + 1, row), getNode(column + 1, row + 1)]);
      }
      if (row + 1 < rows && areApart(number, seen[(row + 1) * columns + column])) {
        pieces.push([getNode(column, row + 1), getNode(column + 1, row + 1)]);
      }
    }
  }
  return joinPieces(pieces).map(line => smoothLine(line)).filter(line => getLength(line) > MIN_LENGTH);
}

/**
 * Lines on the skin of a body where another part becomes the strongest, as lists of [x, y, z].
 * @param {Object} surface - `points` as x, y, z for every corner, and the `indices` of its triangles.
 * @param {Float32Array} weights - How strong each part is at every corner.
 * @param {Function} areApart - Whether there is a line between two parts, given by their positions.
 */
export function getSkinBorders({ points, indices }, weights, count, areApart) {
  const strongest = Array.from({ length: weights.length / count }, (_, corner) => {
    let best = 0;
    for (let part = 1; part < count; part += 1) if (weights[corner * count + part] > weights[corner * count + best]) best = part;
    return best;
  });
  const getPoint = corner => [points[corner * 3], points[corner * 3 + 1], points[corner * 3 + 2]];
  const crossings = new Map();
  /** Where both parts are equally strong on the edge between two corners. */
  const getCrossing = (from, to) => {
    const key = Math.min(from, to) * strongest.length + Math.max(from, to);
    if (!crossings.has(key)) {
      const [own, other] = [strongest[from], strongest[to]];
      const [start, end] = [from, to].map(corner => weights[corner * count + own] - weights[corner * count + other]);
      const share = start - end > 1e-9 ? start / (start - end) : 0.5;
      const target = getPoint(to);
      crossings.set(key, getPoint(from).map((value, axis) => value + (target[axis] - value) * share));
    }
    return crossings.get(key);
  };
  const pieces = [];
  for (let index = 0; index < indices.length; index += 3) {
    const corners = [indices[index], indices[index + 1], indices[index + 2]];
    const crossed = corners
      .map((corner, position) => [corner, corners[(position + 1) % 3]])
      .filter(([from, to]) => strongest[from] !== strongest[to] && areApart(strongest[from], strongest[to]))
      .map(([from, to]) => getCrossing(from, to));
    if (crossed.length === 2) pieces.push(crossed);
    if (crossed.length === 3) {
      const middle = crossed[0].map((_, axis) => (crossed[0][axis] + crossed[1][axis] + crossed[2][axis]) / 3);
      crossed.forEach(point => pieces.push([point, middle]));
    }
  }
  return joinPieces(pieces).map(line => smoothLine(line)).filter(line => getLength(line) > MIN_LENGTH * getPlaceMap().cellSize);
}

/**
 * Draws lines in space, given as lists of [x, y, z] in light-years from the viewpoint.
 * @param {Function} accepts - Whether something is shown at a point.
 * @param {boolean} [options.isDashed] - Borders inside of a sea or continent are, the coast is not.
 */
export function buildBorders(lines, accepts, { color = COLOR, width = WIDTH, alpha = 1, isDashed = true, renderOrder }) {
  const dashes = DASHES.space.map(length => length * getPlaceMap().cellSize);
  const segments = new SegmentBuffer();
  const split = isDashed ? line => cutDashes(line, dashes) : line => line.slice(1).map((point, index) => [line[index], point]);
  lines.flatMap(split).filter(dash => dash.every(accepts)).forEach(dash => {
    segments.pushPolyline(dash.map(([x, y, z]) => new THREE.Vector3(x, y, z)), { color, width, alpha: Math.min(1, ALPHA * alpha) });
  });
  return createLineLayer(segments, { renderOrder });
}

/** Draws lines on the sky. `getPoint` turns a [column, row] into a point of the projection. */
export function buildSkyBorders(projection, lines, getPoint) {
  const segments = new SegmentBuffer();
  lines.flatMap(line => cutDashes(line, DASHES.sky)).forEach(dash => {
    const points = dash.map(getPoint);
    points.slice(1).forEach((point, index) => projection.addSegment(segments, points[index], point, { color: COLOR, width: WIDTH, alpha: ALPHA }));
  });
  return createLineLayer(segments, { renderOrder: 1.5 });
}

/** Lifts lines a little off a skin, so it does not cut into them. */
export const liftLines = (lines, skin) => lines.map(line => line.map(point => {
  const place = skin.project(point, skin.getNormal(point), 2);
  return place ? place.point.map((value, axis) => value + place.normal[axis] * LINE_LIFT * getPlaceMap().cellSize) : point;
}));
