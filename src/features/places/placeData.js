/**
 * @file The seas and continents around the Sun: regions with few or many star systems, and
 * landmarks in them. scripts/findPlaces.mjs finds them in the catalogue.
 */
import { fetchWithTimeout } from '../../data/fetchWithTimeout.js';
import { getBodyNumber } from '../../shared/volumeGrid.js';

const FILE = 'data/places.json';

/** What the kinds of places are called and how they are colored. Water is where stars are rare, land where they are many. */
export const PLACE_TYPES = Object.freeze({
  ocean: { color: '#4a86f0', isWater: true },
  sea: { color: '#4f9fe8', isWater: true },
  lake: { color: '#62c4e6', isWater: true },
  continent: { color: '#93bd62' },
  land: { color: '#b9b45c' },
  mountain: { color: '#e0a868', isLandmark: true },
  strait: { color: '#8fc4f2', isLandmark: true, isWater: true },
  isthmus: { color: '#c9c07a', isLandmark: true },
  deep: { color: '#8f9cff', isLandmark: true, isWater: true }
});

let map = null;

/** Turns "count×number" pairs into the number of the region of every cell, 0 for open space. */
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

/** @returns {Promise<Object[]>} The places, regions first. */
export async function loadPlaces() {
  const response = await fetchWithTimeout(FILE);
  if (!response.ok) throw new Error(`Failed to load ${FILE}: ${response.status}`);
  const { cells, ...data } = await response.json();
  map = { ...data, numbers: decodeCells(cells, data.size) };
  return map.places;
}

/** The places and the VolumeGrid of the regions, or null while there is none. */
export function getPlaceMap() {
  return map;
}

/** The sea or continent a star lies in, or null. */
export function getPlaceOfStar(star) {
  if (!map || !star.helioPosition) return null;
  const { x, y, z } = star.helioPosition;
  return map.places[getBodyNumber(map, x, y, z) - 1] ?? null;
}

/** Where a place is, seen from the Sun: the point of a landmark or the middle of a region. */
export function getPlacePoint({ point, anchors }) {
  const [x, y, z] = point ?? anchors[0];
  return { x, y, z };
}

/** One line about a place, for the list in the settings. */
export function describePlace({ type, share, systems, density, between, gap, within }) {
  switch (type) {
    case 'ocean':
    case 'sea':
    case 'lake':
      return `${(share * 100).toFixed(0)} % of the map, ${systems ? `${systems} star systems` : 'without a single star'}`;
    case 'continent':
    case 'land':
      return `${(share * 100).toFixed(0)} % of the map, ${systems} star systems`;
    case 'mountain':
      return `${density.toFixed(1)} times as crowded as the average, on ${within}`;
    case 'deep':
      return `The loneliest point: ${gap.toFixed(1)} LY to the nearest star`;
    default:
      return `Between ${between.join(' and ')}`;
  }
}
