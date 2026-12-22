/**
 * @file Tests of the star catalogue: is what the app shows true?
 */
import { applyGaia } from '../scripts/applyGaia.mjs';
import { test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { findStar, loadCatalogue, readJson } from './support.mjs';
import { normalizeStarRecord } from '../src/data/loaders/loadStarData.js';
import { dropWrongStars, tidyStarName } from '../src/data/starCorrections.js';
import {
  validateCloudData,
  validateConstellationCenters,
  validateConstellationFullNames,
  validateManifestFiles,
  validateStarBatch,
  validateStellarClassData
} from '../src/data/dataValidation.js';
import { loadConstellationData, getConstellationFullNames } from '../src/features/constellations/constellationDataService.js';
import { getConstellationOutlines } from '../src/features/constellations/constellationOutlines.js';
import { getConstellationColorByName } from '../src/features/constellations/constellationColors.js';
import { createCloudMap } from '../src/features/clouds/cloudStars.js';
import { getCloudEntryName, normalizeCloudStarName } from '../src/features/clouds/cloudNameUtils.js';
import { getAppearanceClass, getDrawingMagnitude, isMoreProminentStar } from '../src/shared/stellarClassUtils.js';
import { equatorialToCartesian, TAU } from '../src/shared/celestialFrame.js';
import { DUST_CLOUDS, STELLAR_CLASSES } from '../src/shared/constants.js';
import { closeUvPolygon } from '../src/render/layers/skyOverlay.js';
import { raDecToUV, unwrapUvSequence } from '../src/shared/uvUtils.js';

const stars = loadCatalogue();

test('the prebuilt files are what the source files give', () => {
  const source = readJson('data/manifest.json');
  const names = validateManifestFiles(source, 'manifest');
  const fresh = applyGaia(
    dropWrongStars(names.flatMap(name => readJson(`data/${name}`)).map(normalizeStarRecord)),
    { motions: readJson('data/motions.json'), falseStars: readJson('data/falseStars.json') }
  );
  const prebuilt = readJson('data/preprocessed/manifest.json').files.flatMap(({ file }) => readJson(`data/preprocessed/${file}`));
  assertEqual(prebuilt.length, fresh.length, 'Run "npm run data:preprocess" after changing the data or its rules');
  prebuilt.forEach((star, index) => assertArrayEqual(star, fresh[index], `"npm run data:preprocess" was not run (${star.starId})`));
  fresh.slice(0, 300).forEach(star => assertArrayEqual(normalizeStarRecord(star), star, 'Normalizing twice changes nothing'));
});

test('no record of the source files is rejected', () => {
  const check = (path, validate, count = data => data.length) => {
    const raw = readJson(path);
    assertEqual(count(validate(raw, path)), count(raw), `Records rejected in ${path}`);
  };
  readJson('data/manifest.json').forEach?.(name => check(`data/${name}`, validateStarBatch));
  DUST_CLOUDS.forEach(({ file }) => check(file, validateCloudData));
  check('constellation_center.json', validateConstellationCenters);
  check('constellation_full_names.json', validateConstellationFullNames, data => Object.keys(data).length);
  check('stellar_class.json', validateStellarClassData, data => Object.keys(data).length);
});

test('a star without a usable position is rejected', t => {
  t.mock.method(console, 'warn', () => {});
  const star = { Common_name_of_the_star: 'A', distance: 1, RA_in_degrees: 2, DEC_in_degrees: 3 };
  const invalid = [{ ...star, distance: 'far' }, { ...star, RA_in_degrees: undefined }, { ...star, x_coordinate: 1 }, null];
  assertEqual(validateStarBatch([star, ...invalid], 'test stars').length, 1, 'Only the complete star stays');
});

test('every star has an id of its own, a name and a place', () => {
  assertEqual(new Set(stars.map(star => star.starId)).size, stars.length, 'Ids are unique');
  stars.forEach(star => {
    assert(star.Common_name_of_the_star, `Name of ${star.starId}`);
    assert([star.distance, star.RA_in_radian, star.DEC_in_radian].every(Number.isFinite), `Place of ${star.starId}`);
  });
});

test('known stars have their true values', () => {
  const alphaCentauri = findStar(stars, 'Alpha Centauri A');
  assertClose(alphaCentauri.apparentMagnitude, 0.01, 0.05, 'Alpha Centauri A is one of the brightest stars, not magnitude 11');
  assertClose(alphaCentauri.distance, 4.37, 0.05, 'Distance of Alpha Centauri A');
  const sirius = findStar(stars, 'Sirius A');
  assertClose(sirius.apparentMagnitude, -1.46, 0.05, 'Sirius is the brightest star');
  assertClose(sirius.RA_in_radian * 12 / Math.PI, 6.752, 0.01, 'Right ascension of Sirius');
  assertClose(sirius.DEC_in_radian * 180 / Math.PI, -16.72, 0.05, 'Declination of Sirius');
});

/** Direction { ra, dec } in radians that is part of a Gaia number: a HEALPix cell of less than one arc minute. */
function getGaiaDirection(sourceId) {
  const side = 4096;
  const cell = Number(BigInt(sourceId) / 34359738368n);
  const face = Math.floor(cell / (side * side));
  const takeEveryOtherBit = value => {
    let result = 0;
    for (let bit = 0; bit < 12; bit += 1) result |= ((value >> (2 * bit)) & 1) << bit;
    return result;
  };
  const inFace = cell % (side * side);
  const ix = takeEveryOtherBit(inFace);
  const iy = takeEveryOtherBit(inFace >> 1);
  const ring = (Math.floor(face / 4) + 2) * side - ix - iy - 1;
  const isNorthCap = ring < side;
  const isSouthCap = ring > 3 * side;
  const width = isNorthCap ? ring : isSouthCap ? 4 * side - ring : side;
  const height = isNorthCap || isSouthCap
    ? (isNorthCap ? 1 : -1) * (1 - width * width / (3 * side * side))
    : (2 * side - ring) * 2 / (3 * side);
  const shift = isNorthCap || isSouthCap ? 0 : (ring - side) & 1;
  const column = [1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7][face];
  const position = Math.floor((column * width + ix - iy + 1 + shift) / 2);
  return { ra: (position - (shift + 1) / 2) * Math.PI / 2 / width, dec: Math.asin(height) };
}

test('stars are where their Gaia numbers say', () => {
  let checked = 0;
  stars.forEach(star => {
    // All stars of a system are listed at the position of its main star.
    const names = [star.Common_name_of_the_star, star.Common_name_of_the_star_system, ...(star.designations ?? [])];
    const ids = names.join(' ').match(/(?<=Gaia E?DR\d )\d{15,20}/g);
    if (!ids) return;
    checked += 1;
    const place = equatorialToCartesian(star.RA_in_radian, star.DEC_in_radian);
    const offsets = ids.map(id => {
      const { ra, dec } = getGaiaDirection(id);
      const { x, y, z } = equatorialToCartesian(ra, dec);
      return Math.hypot(x - place.x, y - place.y, z - place.z) * 180 / Math.PI;
    });
    assert(Math.min(...offsets) < 0.1, `${star.Common_name_of_the_star} is ${Math.min(...offsets).toFixed(2)}° off`);
  });
  assert(checked > 8000, `Stars with a Gaia number: ${checked}`);
});

test('stars are where the coordinates in their names say', () => {
  let checked = 0;
  // Names of other objects: the source has their data under a name that does not fit.
  const unresolved = /^(UPM J0231-5432|RX J0630\.9-0011)/;
  stars.forEach(({ Common_name_of_the_star: name, RA_in_radian: ra, DEC_in_radian: dec }) => {
    const match = name.match(/^(?:2MASS[A-Z]*|\w*WISE\w*|SDSS|ULAS|CFBDS|SIPS|DENIS|DEN|PM|UPM|LSPM|SCR|1RXS|RX) J?(\d\d)(\d\d)[\d.]*([+\-−–])(\d\d)(\d\d)[\d.]*( [A-D])?$/);
    if (!match || unresolved.test(name)) return;
    checked += 1;
    const namedRa = (Number(match[1]) + (Number(match[2]) + 0.5) / 60) * Math.PI / 12;
    const namedDec = (match[3] === '+' ? 1 : -1) * (Number(match[4]) + (Number(match[5]) + 0.5) / 60) * Math.PI / 180;
    const here = equatorialToCartesian(ra, dec);
    const there = equatorialToCartesian(namedRa, namedDec);
    const offset = Math.hypot(here.x - there.x, here.y - there.y, here.z - there.z) * 180 / Math.PI;
    // Names from 1950 coordinates are up to 0.7° off.
    assert(offset < 0.8, `${name} is ${offset.toFixed(1)}° off`);
  });
  assert(checked > 1500, `Names with coordinates: ${checked}`);
});

test('what the newer Gaia list does not confirm is left out', () => {
  // In 2018 it was 19.6 light-years away. In 2022, the star at its place is 9,000 light-years away.
  assert(!stars.some(star => star.Common_name_of_the_star === 'Gaia DR2 5312099874809857024'), 'No star near the Sun');
  assert(stars.some(star => star.Common_name_of_the_star === 'Gaia DR2 5692638306546374016'), 'This one is confirmed, with a new number');
});

test('objects listed twice are merged', () => {
  const names = new Set(stars.map(star => star.Common_name_of_the_star));
  ['TOI 244', 'WISE 2220-3628', 'Zeta1 Aquarii', 'BD+21 4747'].forEach(name => assert(!names.has(name), `${name} is there twice`));
  const kept = findStar(stars, 'Gliese 1018');
  assert(kept.designations.includes('TOI 244'), 'The second name can still be found');
  assertClose(kept.massSolar, 0.424, 1e-9, 'What only the second entry knows is kept');
  assertEqual(findStar(stars, 'WISE J222055.31-362817.4').constellation, 'Grus', 'The entry with the right position is kept');
});

test('names are spelled in one way', () => {
  Object.entries({
    'Kapteyns star': "Kapteyn's Star",
    'Barnard star': "Barnard's Star",
    'V* HK Aqr': 'HK Aquarii',
    '* zet01 Aqr': 'Zeta1 Aquarii',
    'ksi Capricorni': 'Xi Capricorni',
    'DG Canis Ven A': 'DG Canum Venaticorum A',
    'V401 Hydra': 'V401 Hydrae',
    'HD 1234 B': 'HD 1234 B',
    'BD+08 2131 A': 'BD+08 2131 A',
    'LP 465-43 A': 'LP 465-43 A',
    'EZ Aquarii A': 'EZ Aquarii A'
  }).forEach(([before, after]) => assertEqual(tidyStarName(before), after, before));
  stars.forEach(({ Common_name_of_the_star: name }) => {
    assert(!/^(V?\*|unknown)/i.test(name) && name === name.trim(), `Unclean name: ${name}`);
  });
});

test('every star lies in the constellation it is listed under', async () => {
  assert(await loadConstellationData(), 'The constellation files load');
  const outlines = getConstellationOutlines();
  assertEqual(outlines.size, 89, 'All 88 constellations close; Serpens has two parts');

  // On the flat map a constellation is a polygon that may stick out over the left or right edge.
  const names = Object.fromEntries(Object.entries(getConstellationFullNames()).map(([key, name]) => [key.toUpperCase(), name]));
  const shapes = [...outlines].map(([key, outline]) => ({
    name: names[key],
    points: closeUvPolygon(unwrapUvSequence(outline.map(({ ra, dec }) => raDecToUV(ra, dec))))
  }));
  const isInside = (points, u, v) => {
    let inside = false;
    points.forEach((a, index) => {
      const b = points[(index + 1) % points.length];
      if ((a.v > v) !== (b.v > v) && u < (b.u - a.u) * (v - a.v) / (b.v - a.v) + a.u) inside = !inside;
    });
    return inside;
  };
  const wrong = [];
  stars.forEach(({ Common_name_of_the_star: name, RA_in_radian: ra, DEC_in_radian: dec, constellation }) => {
    if (name === 'Sol') return;
    const { u, v } = raDecToUV(ra, dec);
    const found = shapes.find(({ points }) => [-1, 0, 1].some(shift => isInside(points, u + shift, v)))?.name ?? 'none';
    if (!constellation || !found.startsWith(constellation)) wrong.push(`${name}: listed under ${constellation}, but lies in ${found}`);
  });
  assertArrayEqual(wrong, [], 'Stars in the wrong constellation');
  stars.forEach(({ constellation }) => {
    assert(!constellation || getConstellationColorByName(constellation), `No color for ${constellation}`);
  });
});

test('dust clouds find their stars', () => {
  const { clouds, lines } = createCloudMap(DUST_CLOUDS.map(({ name, file }) => ({ name, entries: readJson(file) })), stars);
  const names = new Set(stars.map(star => normalizeCloudStarName(star.Common_name_of_the_star)));
  clouds.forEach(({ name }) => assert(
    lines.some(line => line.clouds.has(name) && names.has(line.key)), `${name} has no star in the catalogue`
  ));
  assertEqual(lines.length, 141, 'Stars behind clouds, without the six whose position is unknown');
  assertEqual(new Set(DUST_CLOUDS.map(({ color }) => color)).size, DUST_CLOUDS.length, 'Every cloud has its own color');
  assertEqual(normalizeCloudStarName(' Alpha\u00a0Centauri-A '), 'alpha centauri a', 'Spaces and punctuation');
  assertEqual(normalizeCloudStarName('Ｓｉｒｉｕｓ / B'), 'sirius b', 'Full-width letters');
  assertEqual(getCloudEntryName({ 'Star Name': 'Procyon' }), 'procyon a', 'Other names of the same star');
});

test('the main star of a system is its brightest ordinary star', () => {
  const [siriusA, siriusB] = ['Sirius A', 'Sirius B'].map(name => findStar(stars, name));
  const [procyonA, procyonB] = ['Procyon A', 'Procyon B'].map(name => findStar(stars, name));
  assert(isMoreProminentStar(siriusA, siriusB) && !isMoreProminentStar(siriusB, siriusA), 'Sirius A before its white dwarf');
  assert(isMoreProminentStar(procyonA, procyonB), 'Procyon A before its white dwarf');
});

test('missing values are never drawn as extreme ones', () => {
  const magnitudes = stars.filter(star => star.absoluteMagnitude === undefined).map(getDrawingMagnitude);
  assert(magnitudes.length > 0 && magnitudes.every(value => value > -5 && value < 30), 'Typical magnitudes stand in');
  assertEqual(getAppearanceClass({ sourceType: 'Red dwarf' }), 'M', 'A description stands in for a class');
  assertEqual(getAppearanceClass({}), 'Other', 'Nothing known stays unknown');
  const classes = readJson('stellar_class.json');
  STELLAR_CLASSES.forEach(name => assert(classes[name]?.color, `Color of class ${name}`));
});

test('positions follow from right ascension, declination and distance', () => {
  stars.forEach(star => {
    const { x, y, z } = equatorialToCartesian(star.RA_in_radian, star.DEC_in_radian, star.distance);
    assertClose(star.truePosition.distanceTo({ x, y, z }), 0, 1e-6, star.starId);
    assert(star.RA_in_radian >= 0 && star.RA_in_radian < TAU, `Right ascension of ${star.starId}`);
  });
});
