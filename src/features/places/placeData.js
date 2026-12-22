/**
 * @file The seas and continents around the Sun: regions with few or many star systems, and their
 * parts. scripts/findPlaces.mjs finds them in the catalogue.
 */
import { fetchWithTimeout } from '../../data/fetchWithTimeout.js';
import { getBodyNumber } from '../../shared/volumeGrid.js';

const FILE = 'data/places.json';

/**
 * The kinds of places. Water is where stars are rare, land where they are many. An ocean, a continent or an
 * island is one body. All others are parts of it: narrow ones, and cores deep inside.
 */
export const PLACE_TYPES = Object.freeze({
  ocean: { color: '#3767ad', isWater: true, isBody: true },
  sea: { color: '#4a86bd', isWater: true },
  gulf: { color: '#4a86bd', isWater: true },
  strait: { color: '#6fd2ff', isWater: true, isNarrow: true },
  deep: { color: '#25407f', isWater: true, isCore: true },
  lake: { color: '#5a95c4', isWater: true, isBody: true },
  continent: { color: '#6f9a5c', isBody: true },
  highlands: { color: '#93a35a' },
  isthmus: { color: '#e8cf6a', isNarrow: true },
  mountain: { color: '#c08a58', isCore: true },
  island: { color: '#7f9a5c', isBody: true }
});

/** Main colors of the bodies, and tints that tell their parts apart. */
const BODY_COLORS = Object.freeze({
  water: Object.freeze(['#3f74c4']),
  land: Object.freeze(['#74a868', '#9db458', '#b5a45e', '#c0a470', '#a3a874'])
});
const PART_TINTS = Object.freeze({
  water: Object.freeze(['#37a6cc', '#8a84e0', '#2f9aa0', '#7fb0f4', '#6f62c8', '#9fc0f0']),
  land: Object.freeze(['#cdb457', '#54b45a', '#a9cf6a'])
});
/** Share of its tint in the color of a part. The rest is the color of the body it belongs to. */
const TINT_SHARE = 0.42;

function mixColors(color, other, share) {
  const [from, to] = [color, other].map(value => [1, 3, 5].map(start => parseInt(value.slice(start, start + 2), 16)));
  return `#${from.map((channel, index) => Math.round(channel + (to[index] - channel) * share).toString(16).padStart(2, '0')).join('')}`;
}

let map = null;

/** Turns "count×number" pairs into the number of the place of every cell, 0 for open space. */
export function decodeCells(text, size) {
  const numbers = new Uint8Array(size ** 3);
  let index = 0;
  text.split(' ').forEach(run => {
    const [count, number = 0] = run.split('x').map(Number);
    numbers.fill(number, index, index + count);
    index += count;
  });
  if (index !== numbers.length) throw new Error('The map of the seas and continents is damaged.');
  return numbers;
}

/** Natural logarithms of the density of every cell compared with the average, or NaN outside of the map. */
export function decodeDensities(text, { size, cellSize, radius }) {
  const bytes = Uint8Array.from(atob(text), character => character.charCodeAt(0));
  const densities = new Float32Array(size ** 3).fill(NaN);
  let next = 0;
  for (let index = 0; index < densities.length; index += 1) {
    const [x, y, z] = [Math.floor(index / size / size), Math.floor(index / size) % size, index % size]
      .map(position => position * cellSize - radius);
    if (Math.hypot(x, y, z) > radius) continue;
    densities[index] = bytes[next] / 45 - 4;
    next += 1;
  }
  if (next !== bytes.length) throw new Error('The map of the seas and continents is damaged.');
  return densities;
}

/** @returns {Promise<Object[]>} The places. Every one comes after the one it is a part of. */
export async function loadPlaces() {
  const response = await fetchWithTimeout(FILE);
  if (!response.ok) throw new Error(`Failed to load ${FILE}: ${response.status}`);
  const { cells, densities, places, ...data } = await response.json();
  const { size, cellSize, radius } = data;
  const numbers = decodeCells(cells, size);
  map = {
    ...data,
    numbers,
    densities: decodeDensities(densities, data),
    places: places.map((place, index) => ({ ...place, number: index + 1 }))
  };
  const counts = { bodies: { water: 0, land: 0 }, parts: { water: 0, land: 0 } };
  map.places.forEach(place => {
    /** Number of the ocean, continent or island it belongs to. */
    place.body = getPlacePath(place).at(-1).number;
    const { isWater, isBody, isCore, isNarrow, color } = PLACE_TYPES[place.type];
    const kind = isWater ? 'water' : 'land';
    if (isBody) place.color = BODY_COLORS[kind][counts.bodies[kind]++ % BODY_COLORS[kind].length];
    else if (isCore) place.color = color;
    else {
      const tint = isNarrow ? color : PART_TINTS[kind][counts.parts[kind]++ % PART_TINTS[kind].length];
      place.color = mixColors(map.places[place.body - 1].color, tint, TINT_SHARE);
    }
    // The height above the Sun at which most of it is seen.
    const own = getPlaceNumbers(place);
    const layers = new Uint32Array(size);
    numbers.forEach((number, index) => { if (own.has(number)) layers[Math.floor(index / size) % size] += 1; });
    place.height = layers.indexOf(Math.max(...layers)) * cellSize - radius;
  });
  return map.places;
}

/** The places and the VolumeGrid of the smallest ones at every point, or null while there is none. */
export function getPlaceMap() {
  return map;
}

/** A place and everything it is a part of, the smallest first. */
export function getPlacePath(place) {
  const parent = place && map.places.find(({ name }) => name === place.parent);
  return parent ? [place, ...getPlacePath(parent)] : [place].filter(Boolean);
}

/** The numbers of a place and all of its parts. */
export function getPlaceNumbers(place) {
  return new Set(map.places.filter(other => getPlacePath(other).includes(place)).map(({ number }) => number));
}

/** The smallest place a star lies in, or null. */
export function getPlaceOfStar(star) {
  if (!map || !star.helioPosition) return null;
  const { x, y, z } = star.helioPosition;
  return map.places[getBodyNumber(map, x, y, z) - 1] ?? null;
}

/** Where a place is, seen from the Sun. */
export function getPlacePoint({ point, anchors }) {
  const [x, y, z] = point ?? anchors[0];
  return { x, y, z };
}

/** One line about a place, for the list in the settings. */
export function describePlace({ type, share, systems, between, width, gap, peak }) {
  const size = `${(share * 100).toFixed(share < 0.01 ? 1 : 0)} % of the map`;
  switch (type) {
    case 'strait':
    case 'isthmus':
      return `Joins ${between.join(' and ')}, ${width.toFixed(0)} LY wide`;
    case 'deep':
      return `The emptiest part. Its loneliest point is ${gap.toFixed(1)} LY from the nearest star`;
    case 'mountain':
      return `Up to ${peak.toFixed(1)} times as crowded as the average, ${systems} star systems`;
    default:
      return `${size}, ${systems ? `${systems} star systems` : 'without a single star'}`;
  }
}
