/**
 * @file Which part of a sea or continent one sees where on the sky. A line of sight often passes through several
 * parts. If the largest one counted everywhere, they would fall into splinters. So the picture is looked at as a whole.
 */
import { cartesianToDirection, directionToCartesian } from '../../shared/celestialFrame.js';
import { PLACE_TYPES, getPlacePath } from './placeData.js';
import { blurSky, lookInDirection } from './placeRelief.js';

/** Narrow parts and cores show where one sees at least this share of the most one sees of them anywhere. */
const CENTER_SHARE = 0.5;
/** Splinters of other parts are smaller than this share of the largest piece, and than this share of the sky. */
const SPLINTER = 0.3;
const SPLINTER_SKY = 0.006;

/** Connected pieces of a picture of the sky, each as a list of fields with the same value. */
export function getPieces(picture, columns, rows) {
  const isDone = new Uint8Array(picture.length);
  const pieces = [];
  picture.forEach((value, start) => {
    if (isDone[start] || !value) return;
    const piece = [start];
    isDone[start] = 1;
    for (let position = 0; position < piece.length; position += 1) {
      getNeighbors(piece[position], columns, rows).forEach(next => {
        if (isDone[next] || picture[next] !== value) return;
        isDone[next] = 1;
        piece.push(next);
      });
    }
    pieces.push(piece);
  });
  return pieces;
}

function getNeighbors(field, columns, rows) {
  const column = field % columns;
  const row = field - column;
  const neighbors = [row + (column + 1) % columns, row + (column + columns - 1) % columns];
  if (row > 0) neighbors.push(field - columns);
  if (row < (rows - 1) * columns) neighbors.push(field + columns);
  return neighbors;
}

/** Share of the sky that a field covers. They become narrower toward the poles. */
const getArea = (field, columns, rows) => Math.PI / 2 / columns / rows * Math.cos((0.5 - (Math.floor(field / columns) + 0.5) / rows) * Math.PI);

/** Gives small pieces that touch another part of their body to that part. */
function joinSplinters(seen, bodyOf, columns, rows) {
  const measure = piece => piece.reduce((sum, field) => sum + getArea(field, columns, rows), 0);
  const pieces = getPieces(seen, columns, rows).map(fields => ({ fields, number: seen[fields[0]], area: measure(fields) }));
  const largest = new Map();
  pieces.forEach(({ number, area }) => largest.set(number, Math.max(area, largest.get(number) ?? 0)));
  pieces.sort((left, right) => left.area - right.area).forEach(({ fields, number, area }) => {
    if (area >= SPLINTER_SKY || area >= SPLINTER * largest.get(number)) return;
    const around = new Map();
    fields.forEach(field => getNeighbors(field, columns, rows).forEach(next => {
      const other = seen[next];
      if (other !== number && bodyOf[other] === bodyOf[number]) around.set(other, (around.get(other) ?? 0) + 1);
    }));
    const [closest] = [...around].sort(([, left], [, right]) => right - left);
    if (closest) fields.forEach(field => { seen[field] = closest[0]; });
  });
}

/**
 * The part one sees in every direction, as the numbers of places in a picture of the sky, or 0.
 * @param {Object} view - From getView().
 */
export function getSkyParts(view, columns, rows) {
  const { places } = view.map;
  const bodyOf = [0, ...places.map(({ body }) => body)];
  const bodies = new Uint8Array(columns * rows);
  const shares = places.map(() => new Float32Array(columns * rows));
  for (let field = 0; field < bodies.length; field += 1) {
    const [longitude, latitude] = [(field % columns + 0.5) / columns * 2 * Math.PI, (0.5 - (Math.floor(field / columns) + 0.5) / rows) * Math.PI];
    const { body, shares: own } = lookInDirection(view, directionToCartesian(longitude, latitude));
    bodies[field] = body;
    places.forEach(({ number }) => { shares[number - 1][field] = own[number]; });
  }
  const isCenter = ({ type }) => Boolean(PLACE_TYPES[type].isCore || PLACE_TYPES[type].isNarrow);
  // What lies in the center of a larger part belongs to that one as well.
  places.filter(isCenter).forEach(place => {
    const around = shares[getPlacePath(place)[1].number - 1];
    shares[place.number - 1].forEach((share, field) => { around[field] += share; });
  });
  shares.forEach((field, index) => { shares[index] = blurSky(field, columns, rows); });

  const seen = bodies.map((body, field) => {
    let best = body;
    places.forEach(place => {
      if (place.body === body && !isCenter(place) && shares[place.number - 1][field] > shares[best - 1][field]) best = place.number;
    });
    return best;
  });

  // The centers are one area each: around the point they are named after, or where one sees the most of them.
  places.filter(isCenter).forEach(place => {
    const own = shares[place.number - 1].map((share, field) => (bodies[field] === place.body ? share : 0));
    let middle = own.indexOf(Math.max(...own));
    let level = CENTER_SHARE * own[middle];
    if (place.point) {
      const { x, y, z } = view.origin;
      const { longitude, latitude } = cartesianToDirection(place.point[0] - x, place.point[1] - y, place.point[2] - z);
      const field = Math.min(rows - 1, Math.floor((0.5 - latitude / Math.PI) * rows)) * columns + Math.floor(longitude / 2 / Math.PI * columns) % columns;
      if (own[field] > 0.1 * own[middle]) [middle, level] = [field, Math.min(level, 0.9 * own[field])];
    }
    if (!(level > 0)) return;
    const piece = getPieces(own.map(share => (share >= level ? 1 : 0)), columns, rows).find(fields => fields.includes(middle));
    piece.forEach(field => { seen[field] = place.number; });
  });
  joinSplinters(seen, bodyOf, columns, rows);
  return seen;
}
