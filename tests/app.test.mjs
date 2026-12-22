/**
 * @file Tests of the search, the saved settings, the exports and the data files.
 */
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { DEFAULT_FILTERS, findStar, getProjectPath, loadCatalogue, readJson } from './support.mjs';
import { migratePresetForm } from '../src/app/presets.js';
import {
  validateCloudData,
  validateConstellationCenters,
  validateConstellationFullNames,
  validateStarBatch,
  validateStellarClassData
} from '../src/data/dataValidation.js';
import { getSnapshotSize, getTiles } from '../src/features/export/exportSizing.js';
import { buildPrintableSystemInfo } from '../src/features/export/stlKitPlanning.js';
import { applyFilters } from '../src/features/filters/pipeline/index.js';
import { loadStellarClassData } from '../src/features/filters/logic/stellarClassData.js';
import { DUST_CLOUDS } from '../src/shared/constants.js';
import { buildSearchIndex, normalizeSearchText, searchStars } from '../src/ui/starSearch.js';

const stars = loadCatalogue();
await loadStellarClassData();

test('stars are found by all their names', () => {
  const index = buildSearchIndex(stars);
  const first = text => searchStars(index, text)[0]?.star.Common_name_of_the_star;
  assertEqual(first('sirius'), 'Sirius A', 'Any case');
  assertEqual(first('gliese581'), 'Gliese 581', 'Without the space');
  assertEqual(first('Barnards star'), "Barnard's Star", 'Without the apostrophe');
  assertEqual(first('HIP 71683'), 'Alpha Centauri A', 'Catalogue numbers');
  assertEqual(searchStars(index, 'TOI 244')[0].alias, 'TOI 244', 'The name that was found is shown');
  assertEqual(normalizeSearchText('τ Boötis'), 'tau bootis', 'Greek letters and accents');
  assertEqual(first('Sol'), 'Sol', 'Exact names come first');
  assertArrayEqual(searchStars(index, '  '), [], 'Nothing typed');
  assertArrayEqual(searchStars(index, 'no such star'), [], 'Nothing found');
  assert(searchStars(index, 'gliese').length <= 12, 'A short list');
});

test('settings saved by earlier versions still work', () => {
  const old = migratePresetForm({
    'dust-cloud-leo': false, 'dust-density-leo': true, 'max-distance-slider': '40', 'connection-width-slider': '0.2'
  }, 3);
  assertEqual(old['dust-cloud-leo'], true, 'A cloud that was shown as haze is still shown');
  assertEqual(old['max-distance-slider'], '40', 'Others are kept');
  assert(!('dust-density-leo' in old) && !('connection-width-slider' in old), 'Settings with another meaning are dropped');
  assertArrayEqual(
    migratePresetForm({ 'dust-cloud-leo': true, 'dust-cloud-mode-lines': true, 'cloud-density-radius-slider': '7', 'cloud-opacity-slider': '100' }, 5),
    { 'dust-cloud-leo': true },
    'Clouds stay selected, without the ways of drawing them that are gone'
  );
  const current = { 'connection-width-slider': '4', 'cloud-opacity-slider': '50' };
  assertArrayEqual(migratePresetForm(current, 6), current, 'Current settings are left alone');
});

test('exported pictures are large and have the shape of the map', () => {
  const view = { width: 1200, height: 900 };
  const { width, height, scale } = getSnapshotSize(view);
  assert(width >= 7000 && Math.abs(width / height - 4 / 3) < 0.01, `${width}×${height}`);
  assertClose(width / scale, view.width, 1, 'Scale');
  const tall = getSnapshotSize({ width: 400, height: 4000 });
  assert(tall.height <= 8192, 'Not larger than browsers can draw');
  const phone = getSnapshotSize({ width: 390, height: 500 }, { isTouchDevice: true });
  assert(phone.width * phone.height <= 16_000_000, 'Not larger than phones allow');
});

test('the tiles of a picture cover it exactly', () => {
  const tiles = getTiles({ width: 5000, height: 2100 });
  assertEqual(tiles.reduce((area, tile) => area + tile.width * tile.height, 0), 5000 * 2100, 'No gap and no overlap');
  assert(tiles.every(tile => tile.width <= 2048 && tile.height <= 2048), 'Small enough');
  assertEqual(Math.max(...tiles.map(tile => tile.x + tile.width)), 5000, 'Up to the edge');
});

test('the printed model is not mirrored', () => {
  const { stars: shown } = applyFilters(stars, { ...DEFAULT_FILTERS, maxDistance: 12 });
  const { systemInfo } = buildPrintableSystemInfo(shown, new Map(), { mmPerLy: 10 });
  const getTurn = ([a, b, c]) => Math.sign(
    a.x * (b.y * c.z - b.z * c.y) + a.y * (b.z * c.x - b.x * c.z) + a.z * (b.x * c.y - b.y * c.x)
  );
  const names = ['Sirius A', 'Procyon A', 'Tau Ceti'];
  const printed = names.map(name => {
    const system = findStar(shown, name).Common_name_of_the_star_system;
    return systemInfo.get(system).posMM;
  });
  // Straight from right ascension and declination, in the usual right-handed frame.
  const real = names.map(name => {
    const { RA_in_radian: ra, DEC_in_radian: dec } = findStar(shown, name);
    return { x: Math.cos(dec) * Math.cos(ra), y: Math.cos(dec) * Math.sin(ra), z: Math.sin(dec) };
  });
  assertEqual(getTurn(printed), getTurn(real), 'Same order of rotation as in space');
});

test('no record of the data files is rejected', () => {
  const count = value => (Array.isArray(value) ? value.length : Object.keys(value).length);
  const check = (path, validate) => {
    const data = readJson(path);
    assertEqual(count(validate(data, path)), count(data), path);
  };
  const files = readdirSync(getProjectPath('data')).filter(file => file.endsWith('.json') && file !== 'manifest.json');
  const starFiles = files.filter(file => file.startsWith('stars_'));
  starFiles.forEach(file => check(`data/${file}`, validateStarBatch));
  assertArrayEqual([...readJson('data/manifest.json').files].sort(), starFiles.sort(), 'Every star file is listed');
  const cloudFiles = files.filter(file => /cloud/i.test(file)).map(file => `data/${file}`);
  cloudFiles.forEach(path => check(path, validateCloudData));
  assertArrayEqual(DUST_CLOUDS.map(({ file }) => file).sort(), cloudFiles.sort(), 'Every cloud can be selected');
  check('constellation_center.json', validateConstellationCenters);
  check('constellation_full_names.json', validateConstellationFullNames);
  check('stellar_class.json', validateStellarClassData);
});
