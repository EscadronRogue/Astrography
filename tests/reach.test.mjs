/** Seas and continents as far as the user looks, and the stars that they are made of. */
import { afterEach, test } from 'node:test';
import { assert, assertClose, assertEqual } from './assertions.mjs';
import { createRandom, findStar, loadCatalogue } from './support.mjs';
import { projectStars } from '../src/app/starPreprocessor.js';
import {
  createConstellationFinder, findPlaces, getContrast, getKnownShare, getSurroundings
} from '../src/features/places/findPlaces.js';
import {
  getEdgeDistance, getPlaceMap, getPlaceOfStar, getPlacePath, hasLandscape, isBody, loadPlaces, prepareLandscape, showLandscape
} from '../src/features/places/placeData.js';
import { equatorialToGalactic } from '../src/shared/celestialFrame.js';
import { fitRanges, restoreFormState } from '../src/shared/formUtils.js';
import { setTime } from '../src/shared/starMotion.js';
import { getStarSystemName } from '../src/shared/starUtils.js';
import { setViewpointStar } from '../src/shared/viewpoint.js';

/** Runs the worker of the page within the test. */
globalThis.Worker = class {
  listeners = {};
  addEventListener(type, listener) { this.listeners[type] = listener; }
  postMessage({ surroundings, directions }) {
    setTimeout(() => this.listeners.message({ data: { landscape: findPlaces(surroundings, createConstellationFinder(directions)) } }));
  }
  terminate() {}
};

const stars = loadCatalogue();
await loadPlaces();
const SUN = { years: 0, viewpoint: null, reach: 20 };
const show = async request => {
  await prepareLandscape(stars, request);
  setTime(request.years);
  setViewpointStar(request.viewpoint);
  projectStars(stars);
  showLandscape(request);
  return getPlaceMap();
};
afterEach(() => show(SUN));

test('there is a whole landscape at every distance', async () => {
  for (const reach of [35, 60, 100]) {
    const map = await show({ ...SUN, reach });
    assertClose(map.mapRadius, reach, 1e-9, 'As far as one looks');
    const getShare = zones => map.places.filter(place => isBody(place) && zones.includes(place.type)).reduce((sum, { share }) => sum + share, 0);
    const [sea, land] = [getShare(['ocean', 'sea', 'lake']), getShare(['continent', 'island'])];
    assert(sea > 0.25 && sea < 0.5, `${reach} LY: ${Math.round(100 * sea)} % open sea`);
    assert(land > 0.12 && land < 0.35, `${reach} LY: ${Math.round(100 * land)} % high land`);
    assertEqual(new Set(map.places.map(({ name }) => name)).size, map.places.length, 'Every name is there once');
    assert(map.places.length > 20 && map.places.length < 60, `${map.places.length} places can be read`);
    map.places.forEach(place => {
      assert(/^#[0-9a-f]{6}$/.test(place.color), `${place.name} has a color`);
      assert(isBody(getPlacePath(place).at(-1)), `${place.name} belongs to a body`);
      place.anchors.forEach(point => assert(getEdgeDistance(map, ...point) > -1.5 * map.cellSize, `${place.name} is on the map`));
    });
  }
});

test('nothing is said about space where stars are missing', async () => {
  const map = await show({ ...SUN, reach: 100 });
  assert(map.known.radius < 93, 'The catalogue ends there');
  const { size, numbers, cellSize, radius } = map;
  numbers.forEach((number, index) => {
    if (!number) return;
    const place = [Math.floor(index / size / size), Math.floor(index / size) % size, index % size].map(value => value * cellSize - radius);
    assert(Math.hypot(...place) <= map.known.radius + 1e-6, 'No place lies beyond');
  });
  // Close to the edge a part of the surroundings is unknown, which must not look like water.
  const random = createRandom(5);
  [[0, 30], [26, 30], [30, 30], [20, 30]].forEach(([distance, edge]) => {
    let known = 0;
    for (let round = 0; round < 40000; round += 1) {
      const [x, y, z] = [0, 0, 0].map(() => 3 * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random()));
      if (Math.hypot(x + distance, y, z) < edge) known += 1;
    }
    assertClose(getKnownShare(distance, edge), known / 40000, 0.012, `At ${distance} of ${edge}`);
  });
});

test('a landscape lies around the star from which it is seen', async () => {
  const sirius = findStar(stars, 'Sirius A');
  await show({ years: 0, viewpoint: sirius, reach: 20 });
  assert(getPlaceOfStar(findStar(stars, 'Procyon A')), 'Its neighbors lie in it');
  assertEqual(getPlaceOfStar(findStar(stars, 'Altair')), null, 'What is far from there does not, though it is close to the Sun');
});

test('every year has a landscape, also with a sea of its own', async () => {
  const map = await show({ ...SUN, years: 42000 });
  assert(map.places.every(({ color }) => color), 'All places have a color');
  assert(hasLandscape({ ...SUN, years: 42000 }) && !hasLandscape({ ...SUN, years: 41000 }), 'It is kept');
  showLandscape({ ...SUN, years: 41000 });
  assertEqual(getPlaceMap(), null, 'Nothing is shown before it was found');
});

test('levels come closer to the average as the cells grow', () => {
  assertEqual(getContrast(1), 1, 'Unchanged up to 20 light-years');
  assert(getContrast(2.5) < 0.3 && getContrast(5) < getContrast(2.5), 'And smaller beyond');
  const { cellSize } = getSurroundings(stars, { ...SUN, reach: 12 });
  assertEqual(cellSize, 1, 'Closer up, there would only be single stars');
});

test('stars are spread evenly, so crowds are real', () => {
  // Before the stars with a wrong distance were left out, there were 14 times too many toward the center of the galaxy.
  const systems = [...new Map(stars.map(star => [getStarSystemName(star), star])).values()];
  [[30, 50], [50, 70], [70, 92]].forEach(([from, to]) => {
    const shell = systems.filter(({ distance }) => distance > from && distance <= to);
    const density = shell.length / (4 / 3 * Math.PI * (to ** 3 - from ** 3));
    assertClose(density, 2.25e-3, 0.12e-3, `From ${from} to ${to} light-years`);
    const near = shell.filter(star => Math.abs(Math.sin(equatorialToGalactic(star.RA_in_radian, star.DEC_in_radian).b)) < 0.25).length;
    assertClose(near / shell.length, 0.25, 0.02, 'As many in the plane of the galaxy as elsewhere');
  });
});

test('the height of the cut fits every distance, and survives a return', () => {
  const create = (id, value, reach) => ({ id, type: 'range', dataset: reach ? { reach } : {}, min: -18, max: 18, value });
  const inputs = [create('max-distance-slider', '20'), create('place-height-slider', '5', '0.9')];
  // Like an input of a browser, which limits its value.
  let own = '5';
  Object.defineProperty(inputs[1], 'value', { get: () => own, set(value) { own = String(Math.max(this.min, Math.min(this.max, Number(value)))); } });
  const form = { querySelectorAll: () => inputs, querySelector: () => inputs[0] };
  restoreFormState(form, { 'max-distance-slider': '60', 'place-height-slider': '40' });
  assertEqual(own, '40', 'A height that only fits after the distance was set');
  inputs[0].value = '30';
  fitRanges(form);
  assertEqual(inputs[1].max, 27, 'Up to nine tenths of the distance');
});
