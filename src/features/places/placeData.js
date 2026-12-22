/**
 * @file The seas and continents around the Sun: regions with few or many star systems, and their
 * parts. scripts/findPlaces.mjs finds them in the catalogue.
 */
import { fetchWithTimeout } from '../../data/fetchWithTimeout.js';
import { getBodyNumber } from '../../shared/volumeGrid.js';

const FILE = 'data/places.json';

/**
 * The kinds of places. Water is where stars are rare, land where they are many. An ocean, a continent or an
 * island is one body. All others are parts of it. `strength` makes narrow ones stand out, and a core is a
 * volume deep inside.
 */
export const PLACE_TYPES = Object.freeze({
  ocean: { color: '#3f6fe6', label: 'Ocean', isWater: true, isBody: true },
  sea: { color: '#35b3c9', label: 'Seas', isWater: true },
  gulf: { color: '#5a9cf0', label: 'Gulf', isWater: true },
  strait: { color: '#dff4ff', label: 'Straits', isWater: true, strength: 2.4 },
  deep: { color: '#7c5cf0', label: 'Deep', isWater: true, isCore: true },
  lake: { color: '#62c4e6', label: 'Lake', isWater: true, isBody: true },
  continent: { color: '#83b04f', label: 'Continent', isBody: true },
  highlands: { color: '#83b04f', label: 'Highlands' },
  isthmus: { color: '#fff0b8', label: 'Isthmus', strength: 2.4 },
  mountain: { color: '#f08a4b', label: 'Mountains', isCore: true },
  island: { color: '#c2b23f', label: 'Island', isBody: true }
});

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
  map = {
    ...data,
    places: places.map((place, index) => ({ ...place, number: index + 1 })),
    numbers: decodeCells(cells, data.size),
    densities: decodeDensities(densities, data)
  };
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
