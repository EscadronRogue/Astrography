/**
 * @file The landscape around the Sun: seas with few star systems, continents with many, shallow water and
 * coasts in between, and the parts of all of them. findPlaces.js finds them. Those up to 20 light-years from the Sun today
 * are in a file, and those of other distances, years and viewpoints are found when they are shown.
 */
import { fetchWithTimeout } from '../../data/fetchWithTimeout.js';
import { fromEquatorFrame, getBase, toEquatorFrame } from '../../shared/celestialFrame.js';
import { getBodyNumber } from '../../shared/volumeGrid.js';
import { getStarId } from '../../shared/starUtils.js';
import { getConstellationDirections, getSurroundings } from './findPlaces.js';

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
 * The kinds of places. Oceans, lakes, continents and islands are bodies of their own, and so are the shelf and the coast
 * between them. A sea can be one as well. All others are parts of a body: narrow ones, and cores deep inside.
 */
export const PLACE_TYPES = Object.freeze({
  ocean: { zone: 'sea' },
  sea: { zone: 'sea' },
  gulf: { zone: 'sea' },
  strait: { zone: 'sea', isNarrow: true, color: '#6fd2ff' },
  deep: { zone: 'sea', isCore: true, color: '#25407f' },
  lake: { zone: 'sea' },
  shelf: { zone: 'shelf' },
  shallows: { zone: 'shelf' },
  coast: { zone: 'coast' },
  shore: { zone: 'coast' },
  continent: { zone: 'land' },
  highlands: { zone: 'land' },
  isthmus: { zone: 'land', isNarrow: true, color: '#e8cf6a' },
  mountain: { zone: 'land', isCore: true, color: '#c08a58' },
  island: { zone: 'land' }
});

/** Whether a place is no part of another one. */
export const isBody = ({ parent }) => !parent;

/** Share of its tint in the color of a part. The rest is the color of the body it belongs to. */
const TINT_SHARE = 0.42;

function mixColors(color, other, share) {
  const [from, to] = [color, other].map(value => [1, 3, 5].map(start => parseInt(value.slice(start, start + 2), 16)));
  return `#${from.map((channel, index) => Math.round(channel + (to[index] - channel) * share).toString(16).padStart(2, '0')).join('')}`;
}

/** Landscapes that are kept, apart from that of the file. */
const MAX_KEPT = 12;

/** Light-years that the smallest landscape reaches. If less is shown, it is a part of it. */
const MIN_REACH = 20;

/** What tells a landscape apart from others: the year, the star in the middle, and how many light-years it reaches. */
const getRequestKey = ({ years, viewpoint, reach }) => [years, viewpoint ? getStarId(viewpoint) : 'Sun', Math.max(MIN_REACH, reach)].join('|');
const FILE_KEY = getRequestKey({ years: 0, viewpoint: null, reach: MIN_REACH });

/**
 * Every landscape that was shown, as its map for every base plane that was used. That of the equator is the one that was
 * found, and all others are made from it. All lengths are light-years around the viewpoint.
 */
const landscapes = new Map();
let shown = FILE_KEY;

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
export function decodeDensities(text, { size }) {
  const middle = (size - 1) / 2;
  const bytes = Uint8Array.from(atob(text), character => character.charCodeAt(0));
  const densities = new Float32Array(size ** 3).fill(NaN);
  let next = 0;
  for (let index = 0; index < densities.length; index += 1) {
    // In whole cells, so that it is exact.
    const [x, y, z] = [Math.floor(index / size / size), Math.floor(index / size) % size, index % size].map(position => position - middle);
    if (Math.hypot(x, y, z) > middle) continue;
    densities[index] = bytes[next] / 45 - 4;
    next += 1;
  }
  if (next !== bytes.length) throw new Error('The map of the seas and continents is damaged.');
  return densities;
}

/** The zone in which a density lies, by its natural logarithm. */
const findZone = (density, levels) => Object.keys(ZONES).find(zone => ZONES[zone].to === null || density < Math.log(levels[ZONES[zone].to]));

/** The cells of a map turned onto the base plane: their densities between those of the file, and the places they lie in. */
function turnCells(original) {
  const { size, cellSize, radius, levels, numbers, densities, places } = original;
  const turned = { numbers: new Uint8Array(numbers.length), densities: new Float32Array(numbers.length).fill(NaN) };
  const zones = [null, ...places.map(({ type }) => PLACE_TYPES[type].zone)];
  const getIndex = (i, j, k) => (i < 0 || j < 0 || k < 0 || i >= size || j >= size || k >= size ? -1 : (i * size + j) * size + k);
  for (let index = 0; index < numbers.length; index += 1) {
    const [x, y, z] = [Math.floor(index / size / size), Math.floor(index / size) % size, index % size].map(position => position * cellSize - radius);
    if (Math.hypot(x, y, z) > radius) continue;
    const place = toEquatorFrame({ x, y, z });
    const at = [place.x, place.y, place.z].map(value => (value + radius) / cellSize);
    const from = at.map(Math.floor);
    let [sum, total] = [0, 0];
    for (let corner = 0; corner < 8; corner += 1) {
      const steps = [corner >> 2, (corner >> 1) & 1, corner & 1];
      const weight = steps.reduce((product, step, axis) => product * (step ? at[axis] - from[axis] : 1 - at[axis] + from[axis]), 1);
      const density = densities[getIndex(...from.map((value, axis) => value + steps[axis]))];
      if (!(density > -Infinity)) continue;
      sum += weight * density;
      total += weight;
    }
    if (!total) continue;
    turned.densities[index] = sum / total;
    if (getEdgeDistance(original, place.x, place.y, place.z) < 0) continue;
    // The nearest place in the same zone, so that skins and places keep fitting together.
    const zone = findZone(sum / total, levels);
    const middle = at.map(Math.round);
    let nearest = Infinity;
    for (let step = 0; step < 27; step += 1) {
      const cell = [Math.floor(step / 9) - 1, Math.floor(step / 3) % 3 - 1, step % 3 - 1].map((move, axis) => middle[axis] + move);
      const distance = Math.hypot(...cell.map((value, axis) => value - at[axis]));
      const number = numbers[getIndex(...cell)];
      if (distance >= nearest || number === undefined || (number && zones[number] !== zone)) continue;
      // Clear space of the same zone is a body too small to have a name.
      if (!number && findZone(densities[getIndex(...cell)], levels) !== zone) continue;
      nearest = distance;
      turned.numbers[index] = number;
    }
  }
  return turned;
}

/** The height above the base plane at which most of every place is seen. */
function measureHeights(map) {
  const { size, cellSize, radius, numbers, places } = map;
  places.forEach(place => {
    const own = getPlaceNumbers(place, map);
    const layers = new Uint32Array(size);
    numbers.forEach((number, index) => { if (own.has(number)) layers[Math.floor(index / size) % size] += 1; });
    place.height = layers.indexOf(Math.max(...layers)) * cellSize - radius;
  });
}

/** The same landscape on the base plane that the maps lie on now. */
function turnMap(original) {
  const turn = ([x, y, z]) => { const vector = fromEquatorFrame({ x, y, z }); return [vector.x, vector.y, vector.z]; };
  const map = {
    ...original,
    ...turnCells(original),
    ...(original.known && { known: { ...original.known, center: turn(original.known.center) } }),
    places: original.places.map(place => ({
      ...place, ...(place.point && { point: turn(place.point) }), ...(place.anchors && { anchors: place.anchors.map(turn) })
    }))
  };
  measureHeights(map);
  return map;
}

/** Prepares what findPlaces() found. Every place comes after the one it is a part of. */
function addLandscape(key, { cells, densities, places, ...data }) {
  const map = {
    ...data,
    numbers: decodeCells(cells, data.size),
    densities: decodeDensities(densities, data),
    places: places.map((place, index) => ({ ...place, number: index + 1 }))
  };
  const counts = Object.fromEntries(Object.keys(ZONES).map(zone => [zone, { bodies: 0, parts: 0 }]));
  map.places.forEach(place => {
    /** Number of the body it belongs to. */
    place.body = getPlacePath(place, map).at(-1).number;
    const { zone, isCore, isNarrow, color } = PLACE_TYPES[place.type];
    const { bodies, tints } = ZONES[zone];
    if (isBody(place)) place.color = bodies[counts[zone].bodies++ % bodies.length];
    else if (isCore) place.color = color;
    else {
      const tint = isNarrow ? color : tints[counts[zone].parts++ % tints.length];
      place.color = mixColors(map.places[place.body - 1].color, tint, TINT_SHARE);
    }
  });
  measureHeights(map);
  landscapes.set(key, new Map([['equator', map]]));
  const kept = [...landscapes.keys()].filter(other => other !== FILE_KEY && other !== shown);
  if (kept.length > MAX_KEPT) landscapes.delete(kept[0]);
  return map.places;
}

/** Loads the landscape around the Sun today. @returns {Promise<Object[]>} The places. */
export async function loadPlaces() {
  const response = await fetchWithTimeout(FILE);
  if (!response.ok) throw new Error(`Failed to load ${FILE}: ${response.status}`);
  return addLandscape(FILE_KEY, await response.json());
}

const find = (stars, request) => new Promise((resolve, reject) => {
  const worker = new Worker(new URL('./placeWorker.js', import.meta.url), { type: 'module' });
  const finish = (settle, value) => {
    worker.terminate();
    settle(value);
  };
  worker.addEventListener('message', ({ data: { landscape, error } }) => (landscape ? finish(resolve, landscape) : finish(reject, new Error(error))));
  worker.addEventListener('error', ({ message }) => finish(reject, new Error(message || 'The worker did not start.')));
  worker.postMessage({ surroundings: getSurroundings(stars, request), directions: getConstellationDirections(stars) });
});

/** Whether a landscape { years, viewpoint, reach } can be shown at once. */
export const hasLandscape = request => landscapes.has(getRequestKey(request));

/** Finds a landscape, which takes about a second. */
export async function prepareLandscape(stars, request) {
  if (hasLandscape(request)) return;
  const complete = { ...request, reach: Math.max(MIN_REACH, request.reach) };
  addLandscape(getRequestKey(complete), await find(stars, complete));
}

/** Says which landscape the maps show. If it was not prepared, there is none. */
export function showLandscape(request) {
  shown = getRequestKey(request);
}

/** What tells the shown landscape apart from others. */
export const getLandscapeKey = () => `${getBase()}|${shown}`;

/** The places and the VolumeGrid of the smallest ones at every point, or null while there is none. */
export function getPlaceMap() {
  const maps = landscapes.get(shown);
  const base = getBase();
  if (maps && !maps.has(base)) maps.set(base, turnMap(maps.get('equator')));
  return maps?.get(base) ?? null;
}

/** A place and everything it is a part of, the smallest first. */
export function getPlacePath(place, map = getPlaceMap()) {
  const parent = place && map.places.find(({ name }) => name === place.parent);
  return parent ? [place, ...getPlacePath(parent, map)] : [place].filter(Boolean);
}

/** The numbers of a place and all of its parts. */
export function getPlaceNumbers(place, map = getPlaceMap()) {
  return new Set(map.places.filter(other => getPlacePath(other, map).some(({ number }) => number === place.number)).map(({ number }) => number));
}

/** The smallest place a star lies in, or null. */
export function getPlaceOfStar(star) {
  // In the map of the file, so that it does not depend on the base plane.
  const map = landscapes.get(shown)?.get('equator');
  if (!map || !star.truePosition) return null;
  const { x, y, z } = toEquatorFrame(star.truePosition);
  return getPlaceMap().places[getBodyNumber(map, x, y, z) - 1] ?? null;
}

/** Where a place is, seen from the viewpoint. */
export function getPlacePoint({ point, anchors }) {
  const [x, y, z] = point ?? anchors[0];
  return { x, y, z };
}

/** Light-years from a point to the edge of the map, or of what is known. Beyond it, they are below zero. */
export function getEdgeDistance({ mapRadius, known }, x, y, z) {
  const inside = mapRadius - Math.sqrt(x * x + y * y + z * z);
  if (!known) return inside;
  const [right, up, back] = known.center;
  return Math.min(inside, known.radius - Math.sqrt((x - right) ** 2 + (y - up) ** 2 + (z - back) ** 2));
}

/** The zone of a place, one of ZONES. */
export const getZone = ({ type }) => ZONES[PLACE_TYPES[type].zone];

/** One line about a place, for the list in the settings. Names are Latin, so it says what kind of place it is. */
export function describePlace({ type, systems, width, gap, peak }) {
  const kind = type[0].toUpperCase() + type.slice(1);
  switch (type) {
    case 'strait':
    case 'isthmus':
      return `${kind}, ${width.toFixed(0)} LY wide`;
    case 'deep':
      return `${kind}, ${gap.toFixed(1)} LY from the nearest star`;
    case 'mountain':
      return `${kind}, ${peak.toFixed(1)} × average density`;
    default:
      return systems ? `${kind}, ${systems} star ${systems === 1 ? 'system' : 'systems'}` : `${kind}, no stars`;
  }
}
