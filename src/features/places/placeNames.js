/**
 * @file Finds where the names of places stand in a picture that shows one place per field, such as a cut
 * through space or the sky. Every patch of sea or land that is large enough gets a name, so none is a riddle.
 */
import { PLACE_TYPES, getPlaceMap, getPlaceNumbers } from './placeData.js';

const NEIGHBORS = Object.freeze([[-1, 0], [1, 0], [0, -1], [0, 1]]);
const MAX_POINTS = 10;
/** Names stand where a place is at least this share as wide as in its middle. */
const MIN_DEPTH_SHARE = 0.6;
/** Fields from the coast to the middle of patches that are large enough to repeat a name there. */
const MIN_REPEATED_DEPTH = 4;

/** Fields next to one another, as a function from a field to the numbers of its neighbors, or -1 outside. */
const createNeighborFinder = ({ columns, rows, wraps }) => index => NEIGHBORS.map(([right, down]) => {
  const column = index % columns + right;
  const row = Math.floor(index / columns) + down;
  if (row < 0 || row >= rows || (!wraps && (column < 0 || column >= columns))) return -1;
  return row * columns + (column + columns) % columns;
});

/** Numbers all connected areas of the same value from 1. Fields with 0 stay 0. */
export function findPatches(values, grid) {
  const getNeighbors = createNeighborFinder(grid);
  const patches = new Uint16Array(values.length);
  let count = 0;
  for (let start = 0; start < values.length; start += 1) {
    if (!values[start] || patches[start]) continue;
    count += 1;
    patches[start] = count;
    for (const open = [start]; open.length;) {
      getNeighbors(open.pop()).forEach(next => {
        if (next < 0 || patches[next] || values[next] !== values[start]) return;
        patches[next] = count;
        open.push(next);
      });
    }
  }
  return { patches, count };
}

/**
 * The fields for which `isIn` is true that are farthest from the border of their area, best first and at
 * least `apart` from each other, as { index, depth }.
 */
export function findMiddles(isIn, grid) {
  const { columns, rows, apart } = grid;
  const getNeighbors = createNeighborFinder(grid);
  const depths = new Uint8Array(columns * rows);
  for (let index = 0; index < depths.length; index += 1) if (isIn(index)) depths[index] = 1;
  const inside = [...depths.keys()].filter(index => depths[index]);
  for (let layer = inside, depth = 2; layer.length && depth < 60; depth += 1) {
    layer = layer.filter(index => getNeighbors(index).every(next => next >= 0 && depths[next] >= depth - 1));
    layer.forEach(index => { depths[index] = depth; });
  }
  const chosen = [];
  inside.sort((left, right) => depths[right] - depths[left]).some(index => {
    const isApart = chosen.every(other => Math.hypot(
      other.index % columns - index % columns, Math.floor(other.index / columns) - Math.floor(index / columns)
    ) >= apart);
    if (isApart) chosen.push({ index, depth: depths[index] });
    return chosen.length === MAX_POINTS;
  });
  return chosen;
}

/**
 * @param {ArrayLike<number>} seen - Number of the place in every field, or 0.
 * @param {Object} grid - { columns, rows, wraps, apart, margin }: whether the right side continues at the left,
 * the distance between alternative points, and rows at the top and bottom without names.
 * @returns {{place: Object, fields: number[], depth: number, isRepeated: boolean}[]} Fields for each name, best first,
 * and how far the best one is from the border. A place
 * that is seen in several patches has its main name in the largest one and is repeated in others.
 */
export function placeNames(seen, grid) {
  const { places } = getPlaceMap();
  const { columns, rows, margin = 0 } = grid;
  const { patches, count } = findPatches(Array.from(seen, number => (number ? places[number - 1].body : 0)), grid);
  const isUsable = index => index >= margin * columns && index < (rows - margin) * columns;
  const named = new Set();
  const names = places.flatMap(place => {
    const find = numbers => findMiddles(index => isUsable(index) && numbers.has(seen[index]), grid)
      .filter(({ depth }) => depth > 1 || PLACE_TYPES[place.type].isNarrow);
    // Bodies are named where they are open, or over their parts if there is no room.
    let middles = find(new Set([place.number]));
    // Small remains of a place would not explain what it is.
    middles = middles.filter(({ depth }) => depth >= MIN_DEPTH_SHARE * middles[0].depth);
    if (!middles.length) middles = find(getPlaceNumbers(place));
    if (!middles.length) return [];
    const patch = patches[middles[0].index];
    named.add(patch);
    return [{
      place,
      depth: middles[0].depth,
      fields: middles.map(({ index }) => index).filter(index => patches[index] === patch),
      isRepeated: false
    }];
  });
  for (let patch = 1; patch <= count; patch += 1) {
    if (named.has(patch)) continue;
    const middles = findMiddles(index => isUsable(index) && patches[index] === patch, grid).filter(({ depth }) => depth >= MIN_REPEATED_DEPTH);
    if (!middles.length) continue;
    const sizes = new Uint32Array(places.length + 1);
    patches.forEach((other, index) => { if (other === patch) sizes[seen[index]] += 1; });
    names.push({
      place: places[sizes.indexOf(Math.max(...sizes)) - 1],
      depth: middles[0].depth,
      fields: middles.map(({ index }) => index),
      isRepeated: true
    });
  }
  return names;
}
