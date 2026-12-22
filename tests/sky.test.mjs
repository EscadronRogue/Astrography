/**
 * @file Tests of the maps' geometry against the real sky.
 */
import { test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { findStar, loadCatalogue } from './support.mjs';
import * as THREE from '../src/vendor/three.js';
import {
  cartesianToEquatorial,
  equatorialToCartesian,
  equatorialToGalactic,
  getGalacticHeight,
  TAU
} from '../src/shared/celestialFrame.js';
import { degToRad, getGreatCirclePoints, radToSphere } from '../src/shared/geometryUtils.js';
import { raDecToUV, splitWrappedUvSegment } from '../src/shared/uvUtils.js';
import { FLAT } from '../src/render/projections/flat.js';
import { GLOBE } from '../src/render/projections/globe.js';
import { addPath, getPathLength, getPathMiddle } from '../src/render/projections/paths.js';
import { SPACE } from '../src/render/projections/space.js';
import { SegmentBuffer } from '../src/render/layers/lineLayer.js';
import { eclipticToEquatorial, galacticToEquatorial } from '../src/features/planes/planeDefinitions.js';
import { getRingDistances } from '../src/features/planes/planeLayer.js';
import { projectStars } from '../src/app/starPreprocessor.js';
import { getApparentMagnitudeFromViewpoint, setViewpointStar } from '../src/shared/viewpoint.js';
import { getAngularProjectionStars } from '../src/features/filters/state/filterProjectionStars.js';
import { formatDeclination, formatRightAscension, getMainRows } from '../src/render/interactions/starCard.js';

const getDirection = (raHours, decDegrees) => radToSphere(raHours * Math.PI / 12, degToRad(decDegrees), 1);

test('the sky is not mirrored', () => {
  // The galactic center, the direction of rotation and the north galactic pole form a right-handed system.
  const [center, rotation, pole] = [[0, 0], [90, 0], [0, 90]].map(([l, b]) => {
    const { ra, dec } = galacticToEquatorial(degToRad(l), degToRad(b));
    return radToSphere(ra, dec, 1);
  });
  assertClose(center.clone().cross(rotation).dot(pole), 1, 1e-4, 'Handedness');

  // Seen from the Sun with north up, Betelgeuse is left of Bellatrix.
  const [betelgeuse, bellatrix] = [getDirection(5.919, 7.4), getDirection(5.419, 6.35)];
  const right = getDirection(5.6, 0).cross(new THREE.Vector3(0, 1, 0)).normalize();
  assert(betelgeuse.dot(right) < bellatrix.dot(right), 'Orion as in the sky');
});

test('coordinates can be converted back and forth', () => {
  for (let ra = 0; ra < TAU; ra += 0.7) {
    for (let dec = -1.5; dec <= 1.5; dec += 0.5) {
      const { x, y, z } = equatorialToCartesian(ra, dec, 7);
      const back = cartesianToEquatorial(x, y, z);
      assertClose(back.ra, ra, 1e-9, 'Right ascension');
      assertClose(back.dec, dec, 1e-9, 'Declination');
      assertClose(back.radius, 7, 1e-9, 'Distance');
    }
  }
});

test('galactic and ecliptic coordinates match known directions', () => {
  // Vega: l = 67.45°, b = +19.24°
  const vega = equatorialToGalactic(degToRad(279.234), degToRad(38.784));
  assertClose(vega.l * 180 / Math.PI, 67.45, 0.05, 'Galactic longitude of Vega');
  assertClose(vega.b * 180 / Math.PI, 19.24, 0.05, 'Galactic latitude of Vega');
  assertClose(getGalacticHeight(getDirection(12 + 51.4 / 60, 27.13)), 1, 1e-4, 'North galactic pole');
  const solstice = eclipticToEquatorial(Math.PI / 2);
  assertClose(solstice.ra * 12 / Math.PI, 6, 1e-6, 'Summer solstice at 6h');
  assertClose(solstice.dec * 180 / Math.PI, 23.44, 0.01, 'Summer solstice at +23.4°');
});

test('lines on the flat map are cut at its edges', () => {
  const pieces = splitWrappedUvSegment({ u: 0.98, v: 0.4 }, { u: 0.02, v: 0.6 });
  assertEqual(pieces.length, 2, 'Two pieces');
  assertClose(pieces[0][1].u, 1, 1e-12, 'The first one ends at the right edge');
  assertClose(pieces[1][0].u, 0, 1e-12, 'The second one starts at the left edge');
  assertClose(pieces[0][1].v, 0.5, 1e-12, 'Both meet at the same height');
  assertEqual(splitWrappedUvSegment({ u: 0.4, v: 0 }, { u: 0.6, v: 1 }).length, 1, 'Others stay whole');

  const segments = new SegmentBuffer(64);
  let longest = 0;
  segments.push = (start, end) => { longest = Math.max(longest, Math.abs(start.x - end.x)); };
  const [starA, starB] = [radToSphere(6.1, 0.2, 100), radToSphere(0.2, -0.3, 100)].map(spherePosition => ({ spherePosition }));
  addPath(segments, FLAT, FLAT.getLine(starA, starB), { color: { r: 1, g: 1, b: 1 } });
  assert(longest < 20, `No line runs across the whole map (longest piece: ${longest})`);
});

test('every projection draws the same lines its own way', () => {
  const stars = loadCatalogue();
  const [starA, starB] = ['Sirius A', 'Procyon A'].map(name => findStar(stars, name));
  const white = { r: 1, g: 1, b: 1 };
  const black = { r: 0, g: 0, b: 0 };
  [SPACE, GLOBE, FLAT].forEach(projection => {
    const points = projection.getLine(starA, starB);
    const segments = new SegmentBuffer(64);
    addPath(segments, projection, points, { color: white, colorEnd: black });
    const drawn = [];
    segments.forEach((start, end, style) => drawn.push({ start, end, style }));
    const isAt = (point, star) => {
      const { x, y, z } = projection.getStarPosition(star);
      assertClose(Math.hypot(point.x - x, point.y - y, point.z - z), 0, 1e-3, `Ends at its stars (${projection.name})`);
    };
    isAt(drawn[0].start, starA);
    isAt(drawn.at(-1).end, starB);
    assertArrayEqual([drawn[0].style.color.r, drawn.at(-1).style.colorEnd.r], [1, 0], 'From one color to the other');

    const middle = getPathMiddle(projection, points);
    const [a, b] = [starA, starB].map(star => projection.getStarPosition(star));
    const [toA, toB] = [a, b].map(({ x, y, z }) => Math.hypot(middle.x - x, middle.y - y, middle.z - z));
    assert(Math.abs(toA - toB) < 0.15 * toA, `The text about it is in its middle (${projection.name})`);
    assertClose(getPathLength(projection, points), toA + toB, 0.1 * (toA + toB), 'And its length is known');
  });
});

test('arcs take the shortest way', () => {
  const [start, end] = [getDirection(1, 10), getDirection(5, 40)];
  const points = getGreatCirclePoints(start, end, 1, 20);
  assertClose(points[0].distanceTo(start), 0, 1e-9, 'Start');
  assertClose(points[20].distanceTo(end), 0, 1e-9, 'End');
  const length = points.slice(1).reduce((sum, point, index) => sum + point.distanceTo(points[index]), 0);
  assertClose(length, start.angleTo(end), 1e-3, 'Length');
});

test('north is up and right ascension grows to the right on the flat map', () => {
  assertArrayEqual(raDecToUV(Math.PI, Math.PI / 2), { u: 0.5, v: 0 }, 'North pole at the top');
  assert(raDecToUV(1, 0).u < raDecToUV(2, 0).u, 'Right ascension');
});

test('seen from another star, everything is recalculated', () => {
  const stars = loadCatalogue();
  const [sun, sirius, companion] = ['Sol', 'Sirius A', 'Sirius B'].map(name => findStar(stars, name));
  assertEqual(getAngularProjectionStars([sun, sirius, companion]).length, 2, 'The Sun has no direction from itself');
  const magnitudeFromSun = getApparentMagnitudeFromViewpoint(sirius);

  setViewpointStar(sirius);
  projectStars(stars);
  try {
    assertClose(sun.viewpointDistance, sirius.distance, 1e-6, 'Distance to the Sun');
    assertClose(sirius.truePosition.length(), 0, 1e-9, 'Sirius is in the center');
    // The Sun appears exactly opposite to where Sirius appears from the Sun.
    assertClose(sun.apparentCoordinates.dec, -sirius.DEC_in_radian, 1e-6, 'Declination of the Sun');
    assertClose(getApparentMagnitudeFromViewpoint(sun), 4.83 + 5 * Math.log10(sirius.distance / 32.6156), 0.02, 'Brightness of the Sun');
    assertArrayEqual(getAngularProjectionStars([sun, sirius, companion]).map(star => star.Common_name_of_the_star), ['Sol'],
      'Neither the viewpoint nor its companion has a direction');
    assertEqual(getMainRows(sun)[0].label, 'From here', 'The card says where the distance counts from');
  } finally {
    setViewpointStar(null);
    projectStars(stars);
  }
  assertClose(getApparentMagnitudeFromViewpoint(sirius), magnitudeFromSun, 0, 'Back at the Sun nothing has changed');
  assertClose(sirius.viewpointDistance, sirius.distance, 1e-9, 'Back at the Sun nothing has changed');
});

test('distance rings have round values and end at the farthest distance', () => {
  assertArrayEqual(getRingDistances(20), [5, 10, 15, 20], '20 LY');
  assertArrayEqual(getRingDistances(100), [20, 40, 60, 80, 100], '100 LY');
  [2, 7, 33, 51, 99].forEach(limit => {
    const rings = getRingDistances(limit);
    assert(rings.length >= 2 && rings.length <= 6 && rings.at(-1) === limit, `${limit} LY: ${rings}`);
  });
});

test('details are written as astronomers write them', () => {
  assertEqual(formatRightAscension(degToRad(101.287)), '6h 45.1m', 'Right ascension');
  assertEqual(formatRightAscension(TAU - 1e-9), '0h 00.0m', 'Never 24h');
  assertEqual(formatDeclination(degToRad(-16.716)), '−16° 43′', 'Declination');
  assertEqual(formatDeclination(degToRad(-0.5)), '−0° 30′', 'South of the equator by less than a degree');
  const rows = getMainRows({ distance: 5, RA_in_radian: 0, DEC_in_radian: 0 });
  assertEqual(rows.find(({ label }) => label === 'Mass').text, null, 'Unknown values stay unknown');
});
