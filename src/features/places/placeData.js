/**
 * @file The landscape around the Sun: seas with few star systems, continents with many, shallow water and
 * coasts in between, and the parts of all of them. scripts/findPlaces.mjs finds them in the catalogue.
 */
import { fetchWithTimeout } from '../../data/fetchWithTimeout.js';
import { getBodyNumber } from '../../shared/volumeGrid.js';

const FILE = 'data/places.json';

/**
 * The zones of the landscape, from the emptiest to the most crowded space. Each lies between two levels of the
 * place map, and the average is the line between water and land. A zone is shown when all of its `settings` are on.
 * Bodies have one of the `bodies` colors, and `tints` tell their parts apart. Zones with the same `skin` are drawn
 * as one layer in space: each alone would be too thin.
 */
export const ZONES = Object.freeze({
  sea: {
    isWater: true, settings: ['showSeas'], from: null, to: 'sea', bodies: ['#3f74c4'],
    tints: ['#37a6cc', '#8a84e0', '#2f9aa0', '#7fb0f4', '#6f62c8', '#9fc0f0']
  },
  shelf: {
    isWater: true, settings: ['showSeas', 'showMargins'], from: 'sea', to: 'average', skin: 'margins', bodies: ['#7cb4dc'],
    tints: ['#8ccadc', '#76a4dc', '#a0d0e8', '#66b2c8', '#a2bcea', '#84d2d6']
  },
  coast: {
    isWater: false, settings: ['showLand', 'showMargins'], from: 'average', to: 'land', skin: 'margins', bodies: ['#c6b684'],
    tints: ['#dac692', '#a8b272', '#cfae7c', '#b6c08c', '#e0ca9e']
  },
  land: {
    isWater: false, settings: ['showLand'], from: 'land', to: null,
    bodies: ['#74a868', '#9db458', '#b5a45e', '#c0a470', '#a3a874'], tints: ['#cdb457', '#54b45a', '#a9cf6a']
  }
});

/** Settings that show zones, with the names of their inputs. */
export const ZONE_SETTINGS = Object.freeze({ showSeas: 'show-seas', showMargins: 'show-margins', showLand: 'show-land' });

/**
 * The kinds of places. Oceans, continents and islands are bodies of their own, and so are the shelf and the coast
 * between them. All others are parts of a body: narrow ones, and cores deep inside.
 */
export const PLACE_TYPES = Object.freeze({
  ocean: { zone: 'sea', isBody: true },
  sea: { zone: 'sea' },
  gulf: { zone: 'sea' },
  strait: { zone: 'sea', isNarrow: true, color: '#6fd2ff' },
  deep: { zone: 'sea', isCore: true, color: '#25407f' },
  lake: { zone: 'sea', isBody: true },
  shelf: { zone: 'shelf', isBody: true },
  shallows: { zone: 'shelf' },
  coast: { zone: 'coast', isBody: true },
  shore: { zone: 'coast' },
  continent: { zone: 'land', isBody: true },
  highlands: { zone: 'land' },
  isthmus: { zone: 'land', isNarrow: true, color: '#e8cf6a' },
  mountain: { zone: 'land', isCore: true, color: '#c08a58' },
  island: { zone: 'land', isBody: true }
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
  const counts = Object.fromEntries(Object.keys(ZONES).map(zone => [zone, { bodies: 0, parts: 0 }]));
  map.places.forEach(place => {
    /** Number of the body it belongs to. */
    place.body = getPlacePath(place).at(-1).number;
    const { zone, isBody, isCore, isNarrow, color } = PLACE_TYPES[place.type];
    const { bodies, tints } = ZONES[zone];
    if (isBody) place.color = bodies[counts[zone].bodies++ % bodies.length];
    else if (isCore) place.color = color;
    else {
      const tint = isNarrow ? color : tints[counts[zone].parts++ % tints.length];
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

/** The zone of a place, one of ZONES. */
export const getZone = ({ type }) => ZONES[PLACE_TYPES[type].zone];

/** One line about a place, for the list in the settings. Names are Latin, so it says what kind of place it is. */
export function describePlace({ type, share, systems, between, width, gap, peak }) {
  const kind = type[0].toUpperCase() + type.slice(1);
  switch (type) {
    case 'strait':
    case 'isthmus':
      return `${kind} between ${between.join(' and ')}, ${width.toFixed(0)} LY wide`;
    case 'deep':
      return `${kind}, the emptiest part. Its loneliest point is ${gap.toFixed(1)} LY from the nearest star`;
    case 'mountain':
      return `${kind}, up to ${peak.toFixed(1)} times as crowded as the average, ${systems} star systems`;
    default:
      return `${kind}, ${(share * 100).toFixed(share < 0.01 ? 1 : 0)} % of the map, ${systems ? `${systems} star systems` : 'without a single star'}`;
  }
}
