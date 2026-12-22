/** Other years: where stars were and will be, and what follows them. */
import { afterEach, test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { DEFAULT_FILTERS, findStar, loadCatalogue } from './support.mjs';
import { projectStars } from '../src/app/starPreprocessor.js';
import { applyFilters } from '../src/features/filters/pipeline/index.js';
import { loadStellarClassData } from '../src/features/filters/logic/stellarClassData.js';
import { getSurroundings } from '../src/features/places/findPlaces.js';
import { getMoreRows } from '../src/render/interactions/starCard.js';
import { setBase } from '../src/shared/celestialFrame.js';
import { formatTime, getPlaceAt, getSpeed, hasPlace, setTime } from '../src/shared/starMotion.js';
import { getStarSystemName } from '../src/shared/starUtils.js';
import { getFrameKey, setViewpointStar } from '../src/shared/viewpoint.js';

const stars = loadCatalogue();
await loadStellarClassData();
const show = years => {
  setTime(years);
  projectStars(stars);
};
afterEach(() => {
  setViewpointStar(null);
  setBase('equator');
  show(0);
});
/** When a star is closest to the Sun, in years from now, and how close that is. */
const getClosest = name => {
  const star = findStar(stars, name);
  return Array.from({ length: 1601 }, (_, index) => (index - 800) * 100)
    .map(years => ({ years, distance: getPlaceAt(star, years).distance }))
    .reduce((left, right) => (left.distance <= right.distance ? left : right));
};

test('stars pass the Sun when astronomers say they do', () => {
  // García-Sánchez et al. 2001 and Bailer-Jones et al. 2018.
  [["Barnard's Star", 9800, 3.76], ['Alpha Centauri A', 27500, 3.0], ['Ross 248', 36500, 3.05], ['Lalande 21185', 20000, 4.7]].forEach(([name, years, distance]) => {
    const closest = getClosest(name);
    assertClose(closest.years, years, 1500, `${name}: when`);
    assertClose(closest.distance, distance, 0.25, `${name}: how close`);
  });
});

test('stars move across the sky as fast as was measured', () => {
  const barnard = findStar(stars, "Barnard's Star");
  const [now, later] = [getPlaceAt(barnard, 0), getPlaceAt(barnard, 100)];
  // 10.4 seconds of arc in a year, almost straight north.
  assertClose((later.dec - now.dec) * 180 / Math.PI * 3600 / 100, 10.4, 0.1, 'North');
  assertClose(getSpeed(barnard).away, -110, 1, 'Coming closer');
  assertClose(getSpeed(barnard).sideways, 90, 2, 'Sideways');
});

test('today everything is exactly as in the catalogue, also after a journey', () => {
  const read = star => [star.RA_in_radian, star.DEC_in_radian, star.distance, star.apparentMagnitude, star.parallaxMas];
  const before = stars.map(read);
  show(-50000);
  assert(stars.filter((star, index) => read(star)[2] !== before[index][2]).length > stars.length / 3, 'They moved');
  show(0);
  assertArrayEqual(stars.map(read), before, 'And came back');
  assertEqual(formatTime(0), 'today', 'Now');
  assertArrayEqual([formatTime(20000), formatTime(-5000)], ['in 20,000 years', '5,000 years ago'], 'In words');
});

test('stars of one system stay together', () => {
  const systems = Map.groupBy(stars.filter(star => star.distance < 50), getStarSystemName);
  systems.forEach((members, name) => {
    members.slice(1).forEach(star => assertArrayEqual(star.motion ?? null, members[0].motion ?? null, `${name} moves as one`));
  });
});

test('all that depends on places and brightness follows', () => {
  const sirius = findStar(stars, 'Sirius A');
  const key = getFrameKey();
  const { distance, apparentMagnitude } = sirius;
  show(50000);
  assert(getFrameKey() !== key, 'Everything is drawn again');
  assertClose(sirius.truePosition.length(), sirius.distance, 1e-9, 'The position');
  assert(sirius.distance < distance && sirius.apparentMagnitude < apparentMagnitude, 'Sirius comes closer and gets brighter');
  // Also when it is seen from there, and on another base plane.
  setBase('galaxy');
  setViewpointStar(sirius);
  projectStars(stars);
  assertClose(findStar(stars, 'Sol').viewpointDistance, sirius.distance, 1e-9, 'The Sun, seen from Sirius');
});

test('nothing is made up for stars whose motion is unknown', () => {
  const lost = stars.filter(star => !star.motion && star.distance > 0);
  const near = lost.filter(star => star.distance < 20).length;
  assert(lost.every(hasPlace), 'Today they are there');
  show(10000);
  assert(!lost.some(hasPlace), 'In other years they are not');
  const result = applyFilters(stars, { ...DEFAULT_FILTERS, routeFrom: '', routeTo: '' });
  assert(result.stars.length > 60 && result.stars.every(hasPlace), 'They are not on the maps');
  assertEqual(result.lost, near, 'And it says how many');
  const speed = getMoreRows(stars.find(star => star.motion?.length === 2)).find(({ label }) => label === 'Speed');
  assert(/^at least/.test(speed.text) && /unknown/.test(speed.note), 'A speed that is only half known says so');
});

test('other years are not emptier because some stars got lost', () => {
  const getSystems = years => getSurroundings(stars, { years, viewpoint: null, reach: 20 }).systems;
  const getFilled = years => getSystems(years).filter(({ distance }) => distance < 20).reduce((sum, { space }) => sum + space, 0);
  [-50000, -10000, 30000].forEach(years => assertClose(getFilled(years), getFilled(0), 1e-6 * getFilled(0), `In ${years} years`));
  const names = getSystems(30000).map(({ name }) => name);
  assert(names.includes('Sirius') && names.length < getSystems(0).length, 'Only systems that can be followed count');
});
