/** The base plane that the maps lie on: the equator, the galaxy, or the ecliptic. */
import { afterEach, test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { createRandom, findStar, loadCatalogue } from './support.mjs';
import { projectStars } from '../src/app/starPreprocessor.js';
import { getPlaceMap, getPlaceNumbers, getPlaceOfStar, loadPlaces } from '../src/features/places/placeData.js';
import { getSkyGridLabels } from '../src/features/planes/planeLayer.js';
import { getCell, getSystemByName, setTerritoryStars } from '../src/features/territories/territoryData.js';
import { FLAT } from '../src/render/projections/flat.js';
import { GLOBE } from '../src/render/projections/globe.js';
import { SPACE } from '../src/render/projections/space.js';
import {
  cartesianToDirection, cartesianToEquatorial, directionToCartesian, equatorialToCartesian, equatorialToDirection, equatorialToGalactic, getBase,
  getGalacticHeight, setBase
} from '../src/shared/celestialFrame.js';
import { eclipticToEquatorial, galacticToEquatorial } from '../src/shared/planeDefinitions.js';
import { setViewpointStar } from '../src/shared/viewpoint.js';
import { getBodyNumber } from '../src/shared/volumeGrid.js';

const BASES = ['equator', 'galaxy', 'ecliptic'];
const DEGREE = Math.PI / 180;
const stars = loadCatalogue();
const lay = name => {
  setBase(name);
  projectStars(stars);
  setTerritoryStars(stars);
};
afterEach(() => {
  setViewpointStar(null);
  lay('equator');
});

test('directions can be converted on every base plane, and none is mirrored', () => {
  BASES.forEach(name => {
    setBase(name);
    const random = createRandom(4);
    for (let round = 0; round < 60; round += 1) {
      const [ra, dec] = [random() * 2 * Math.PI, Math.asin(random() * 1.98 - 0.99)];
      const { x, y, z } = equatorialToCartesian(ra, dec, 7);
      const back = cartesianToEquatorial(x, y, z);
      assertClose(back.ra, ra, 1e-9, `Right ascension on the ${name}`);
      assertClose(back.dec, dec, 1e-9, `Declination on the ${name}`);
      const { longitude, latitude } = cartesianToDirection(x, y, z);
      const again = directionToCartesian(longitude, latitude, 7);
      assertClose(Math.hypot(again.x - x, again.y - y, again.z - z), 0, 1e-9, 'Along the plane');
    }
    const [a, b, c] = [[0, 0], [Math.PI / 2, 0], [0, Math.PI / 2]].map(([ra, dec]) => equatorialToCartesian(ra, dec));
    const volume = a.x * (b.y * c.z - b.z * c.y) + a.y * (b.z * c.x - b.x * c.z) + a.z * (b.x * c.y - b.y * c.x);
    assertClose(volume, 1, 1e-9, `The ${name} is not mirrored`);
  });
  assertEqual(setBase('nothing'), false, 'Other names are ignored');
  assertEqual(getBase(), 'ecliptic', 'And change nothing');
});

test('the galaxy and the ecliptic lie flat, with their poles on top', () => {
  setBase('galaxy');
  const center = galacticToEquatorial(0, 0);
  assertClose(Math.cos(equatorialToDirection(center.ra, center.dec).longitude), 1, 1e-6, '0° points to the center of the galaxy');
  const [ra, dec] = [279.234 * DEGREE, 38.784 * DEGREE];
  const [vega, known] = [equatorialToDirection(ra, dec), equatorialToGalactic(ra, dec)];
  assertClose(vega.longitude, known.l, 1e-3, 'Longitude of Vega');
  assertClose(vega.latitude, known.b, 1e-3, 'Latitude of Vega');
  setBase('ecliptic');
  for (let angle = 0; angle < 6; angle += 0.5) {
    const point = eclipticToEquatorial(angle);
    const { longitude, latitude } = equatorialToDirection(point.ra, point.dec);
    assertClose(longitude, angle, 1e-6, 'Longitudes on the ecliptic');
    assertClose(latitude, 0, 1e-6, 'It is flat');
  }
});

test('stars turn with the plane on all maps, and keep their distances', () => {
  const pairs = [['Sirius A', 'Procyon A'], ['Vega', 'Altair'], ['Eta Cassiopeiae A', '82 G. Eridani']].map(names => names.map(name => findStar(stars, name)));
  const measure = () => pairs.map(([a, b]) => a.truePosition.distanceTo(b.truePosition));
  lay('equator');
  const before = measure();
  const heights = pairs.flat().map(star => getGalacticHeight(star.truePosition));
  lay('galaxy');
  measure().forEach((distance, index) => assertClose(distance, before[index], 1e-9, 'Nothing is distorted'));
  // The vertical axis of the 3D map now is the height above the disk of the Milky Way.
  pairs.flat().forEach((star, index) => {
    assertClose(star.truePosition.y, heights[index], 1e-3, `${star.Common_name_of_the_star} in the 3D map`);
    const latitude = equatorialToGalactic(star.RA_in_radian, star.DEC_in_radian).b;
    assertClose(star.equirectPosition.y / FLAT.size.height * 180, latitude / DEGREE, 0.02, 'On the flat map');
    assertClose(star.spherePosition.y / 100, Math.sin(latitude), 1e-3, 'On the globe');
  });
  assert(Math.abs(findStar(stars, 'Eta Cassiopeiae A').truePosition.y) < 2, 'Eta Cassiopeiae is close to the plane of the galaxy');
  // From another star, too.
  const sirius = findStar(stars, 'Sirius A');
  setViewpointStar(sirius);
  lay('ecliptic');
  assertClose(sirius.truePosition.length(), 0, 1e-9, 'The viewpoint stays in the middle');
  assertClose(findStar(stars, 'Sol').truePosition.length(), sirius.distance, 1e-9, 'At its distance');
});

test('grids and scales follow the plane', () => {
  setBase('equator');
  assert(getSkyGridLabels(GLOBE).some(({ text }) => text === '6h'), 'Hours on the equator');
  setBase('galaxy');
  assert(getSkyGridLabels(GLOBE).some(({ text }) => text === '90°'), 'Degrees along the galaxy');
  assertClose(SPACE.getMapPoint(1, 0, 20).y, 0, 1e-9, 'Rings lie flat');
  assertClose(FLAT.toScene(FLAT.getMapPoint(1, 0)).y, 0, 1e-9, 'And so does the middle line of the flat map');
});

test('seas, continents and cells are the same on every plane, only turned', async () => {
  lay('equator');
  await loadPlaces();
  const near = stars.filter(({ distance }) => distance > 0 && distance < 19);
  const known = near.map(star => getPlaceOfStar(star)?.name ?? null);
  const [sizes, volume] = [getPlaceMap().places.map(place => countCells(place)), getCell(getSystemByName('Procyon')).volume];
  ['galaxy', 'ecliptic'].forEach(name => {
    lay(name);
    const map = getPlaceMap();
    assertArrayEqual(near.map(star => getPlaceOfStar(star)?.name ?? null), known, `Every star lies in the same place on the ${name}`);
    // Only close to a border the turned cells can belong to the place next to it.
    const same = near.filter(({ helioPosition: { x, y, z } }, index) => (map.places[getBodyNumber(map, x, y, z) - 1]?.name ?? null) === known[index]).length;
    assert(same > 0.88 * near.length, `${same} of ${near.length} stars lie there on the maps`);
    map.places.forEach((place, index) => {
      assertClose(countCells(place), sizes[index], Math.max(60, 0.08 * sizes[index]), `Size of ${place.name}`);
      if (!place.point) return;
      const original = Math.hypot(...place.point);
      assert(original < map.mapRadius, `${place.name} is on the map`);
    });
    assertClose(getCell(getSystemByName('Procyon')).volume, volume, 1e-6 * volume, 'The cell of Procyon');
  });
  lay('equator');
  assertArrayEqual(near.map(star => getPlaceOfStar(star)?.name ?? null), known, 'And back again');

  function countCells(place) {
    const [{ numbers }, own] = [getPlaceMap(), getPlaceNumbers(place)];
    return numbers.reduce((sum, number) => sum + (own.has(number) ? 1 : 0), 0);
  }
});
