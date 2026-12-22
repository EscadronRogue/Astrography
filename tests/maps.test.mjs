/**
 * @file Tests of what the settings do to the maps: filters, connections, overlays, names and the legend.
 */
import { test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { DEFAULT_FILTERS, findStar, loadCatalogue, readJson } from './support.mjs';
import { applyFilters } from '../src/features/filters/pipeline/index.js';
import { getLegend } from '../src/features/filters/pipeline/legend.js';
import { hiddenNames, hiddenStars } from '../src/features/filters/logic/starVisibility.js';
import { loadStellarClassData } from '../src/features/filters/logic/stellarClassData.js';
import { readFilterState } from '../src/features/filters/state/filterStateReader.js';
import { computeConnectionPairs, computeKNearestPairs } from '../src/features/connections/connectionPairs.js';
import { formatConnectionDistance, getConnectionSignature } from '../src/features/connections/connectionLayer.js';
import { getCloudCells, getCloudPairs } from '../src/features/clouds/cloudOverlay.js';
import { getDensity, getDensityCells } from '../src/features/density/densityOverlay.js';
import { getIsolatedCells } from '../src/features/isolation/isolationOverlay.js';
import { createCellGrid } from '../src/features/overlays/cellGrid.js';
import {
  CONSTRAINED_OVERLAY_MAX_CELLS,
  DEFAULT_OVERLAY_MAX_CELLS,
  estimateOverlayGridCells,
  getBudgetedOverlayGridSettings,
  getRuntimeOverlayMaxCells
} from '../src/features/overlays/gridBudget.js';
import { getShownPlanes } from '../src/features/planes/planeLayer.js';
import { LabelLayer } from '../src/render/layers/labelLayer.js';
import { layoutLegend } from '../src/render/layers/legend.js';
import { PointIndex } from '../src/shared/pointIndex.js';

const stars = loadCatalogue();
await loadStellarClassData();
const getName = star => star.Common_name_of_the_star;
const filter = changes => applyFilters(stars, { ...DEFAULT_FILTERS, ...changes });

/** A form as far as readFilterState() needs it. */
class FakeForm extends FormData {
  constructor(values = {}, checkboxes = []) {
    super();
    Object.entries(values).forEach(([name, value]) => [value].flat().forEach(item => this.append(name, item)));
    this.checkboxes = checkboxes;
  }

  querySelectorAll(selector) {
    const name = selector.match(/^input\[name="([^"]+)"\]$/)?.[1];
    if (!name) throw new Error(`Unexpected selector: ${selector}`);
    return this.checkboxes.filter(checkbox => checkbox.name === name);
  }
}

test('settings are read from the form', () => {
  const settings = readFilterState(new FakeForm({
    'min-distance': '30', 'max-distance': '2', 'connection-mode': 'k-nearest', 'connection-k-nearest': '4',
    'star-opacity': '60', 'connection-opacity': 'x', 'dust-clouds': ['a.json', 'b.json'], 'enable-density-filter': 'on',
    'class-G-star-size': '7'
  }));
  assertArrayEqual([settings.minDistance, settings.maxDistance], [2, 30], 'Swapped distances are put in order');
  assertArrayEqual([settings.connectionMode, settings.connectionKNearest], ['k-nearest', 4], 'Connections');
  assertArrayEqual([settings.starOpacity, settings.connectionOpacity], [0.6, 0.6], 'Percentages, with defaults for nonsense');
  assertArrayEqual(settings.selectedDustClouds, ['a.json', 'b.json'], 'Clouds');
  assert(settings.enableDensityFilter && !settings.enableIsolationFilter, 'Switches');
  assertEqual(settings.stellarClassStarSizes.G, 7, 'Size of a class');
});

test('hiding one star does not hide its whole class', () => {
  const name = 'stellar-class-show-star';
  const settings = readFilterState(new FakeForm({}, [
    // The box of a class with a hidden star is checked and "indeterminate".
    { name, value: 'G', checked: true, indeterminate: true },
    { name, value: 'M', checked: false },
    { name, value: 'K', checked: true }
  ]));
  assertArrayEqual(settings.hiddenStarClasses, ['M'], 'Only the class that is switched off is hidden');

  const all = filter().stars.length;
  hiddenStars.add(findStar(stars, 'Tau Ceti').starId);
  hiddenNames.add(findStar(stars, 'Sirius A').starId);
  try {
    const { stars: shown } = filter();
    assertEqual(shown.length, all - 1, 'One star less');
    assertEqual(findStar(shown, 'Sirius A').displayName, '', 'A name can be hidden alone');
  } finally {
    hiddenStars.clear();
    hiddenNames.clear();
  }
  const { stars: withoutM, candidates } = filter({ hiddenStarClasses: ['M'] });
  assert(withoutM.length < all && candidates.length === all, 'Hidden classes stay in the list of classes');
});

test('the distance range includes its ends', () => {
  const near = filter({ maxDistance: 5 }).stars.map(getName).sort();
  assertArrayEqual(near, ['Alpha Centauri A', 'Alpha Centauri B', 'Proxima Centauri', 'Sol'], 'Stars within 5 LY');
  const edge = findStar(stars, 'Sirius A').viewpointDistance;
  assert(filter({ minDistance: edge, maxDistance: edge }).stars.map(getName).includes('Sirius A'), 'Exactly at the limit');
});

test('"visible to the naked eye" keeps bright stars only', () => {
  const { stars: visible } = filter({ starsShown: 'visible' });
  const names = visible.map(getName);
  assert(names.includes('Sirius A') && !names.includes('Proxima Centauri'), 'By apparent magnitude');
});

test('names carry the distance, except at the viewpoint', () => {
  const { stars: shown } = filter();
  assertEqual(findStar(shown, 'Sol').displayName, 'Sol', 'No "(0 LY)"');
  assertEqual(findStar(shown, 'Sirius A').displayName, 'Sirius A (8.7 LY)', 'Unit included');
  assertEqual(findStar(filter({ showDistanceInLabels: false }).stars, 'Sirius A').displayName, 'Sirius A', 'Can be switched off');
});

test('looks follow the chosen rule', () => {
  const byClass = filter().stars;
  assertEqual(findStar(byClass, 'Sol').displayColor, readJson('stellar_class.json').G.color, 'Color of the class');
  const larger = filter({ stellarClassStarSizes: { G: 9 } }).stars;
  assertEqual(findStar(larger, 'Sol').displaySize, 9, 'Size of a class');
  const byDistance = filter({ size: 'distance' }).stars;
  assert(findStar(byDistance, 'Alpha Centauri A').displaySize > findStar(byDistance, 'Altair').displaySize, 'Near stars are larger');
  const byHeight = filter({ color: 'galactic-plane' }).stars;
  assert(new Set(byHeight.map(star => star.displayColor)).size > 50, 'Colors differ by height above the galactic plane');
  const opacities = byClass.map(star => star.displayOpacity);
  assert(Math.min(...opacities) >= 0.25 && Math.max(...opacities) === 1, 'Faint stars can still be seen');
});

test('connections link systems within the chosen distance', () => {
  const near = filter({ maxDistance: 15 }).stars;
  const pairs = computeConnectionPairs(near, 6);
  assert(pairs.length > 10 && pairs.every(pair => pair.distance <= 6 && pair.distance > 0), 'Never longer, never zero');

  // Compared with checking all pairs, one star for each position.
  const places = [...new Set(near.map(star => star.truePosition.toArray().map(value => value.toFixed(6)).join()))]
    .map(key => key.split(',').map(Number));
  let expected = 0;
  places.forEach((a, index) => places.slice(index + 1).forEach(b => {
    if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= 6) expected += 1;
  }));
  assertEqual(pairs.length, expected, 'None is missing or doubled');
  assertEqual(new Set(pairs.map(pair => pair.pairKey)).size, pairs.length, 'Every pair once');
});

test('the nearest neighbours are found', () => {
  const near = filter({ maxDistance: 15 }).stars;
  const pairs = computeKNearestPairs(near, 1);
  const sun = pairs.filter(({ starA, starB }) => [starA, starB].some(star => getName(star) === 'Sol'));
  assert(sun.some(({ starA, starB }) => /Centauri/.test(getName(starA) + getName(starB))), 'The Sun is linked to the Centauri system');
  const line = [0, 1, 4, 9].map((x, index) => ({
    starId: `k${index}`, Common_name_of_the_star_system: `k${index}`, x_coordinate: x, y_coordinate: 0, z_coordinate: 0,
    truePosition: { x, y: 0, z: 0 }
  }));
  assertArrayEqual(computeKNearestPairs(line, 1).map(pair => pair.pairKey), ['k0|k1', 'k1|k2', 'k2|k3'], 'Each star with its nearest one');
});

test('connection lines are redrawn when their look changes', () => {
  const pairs = computeConnectionPairs(filter({ maxDistance: 10 }).stars, 7);
  const base = { width: 2, labelSize: 1, viewpoint: 'Sol' };
  const signature = getConnectionSignature(pairs, base);
  assertEqual(getConnectionSignature(pairs, base), signature, 'Stable');
  [{ width: 3 }, { labelSize: 2 }, { viewpoint: 'Sirius' }].forEach(change => {
    assert(getConnectionSignature(pairs, { ...base, ...change }) !== signature, `Changes with ${Object.keys(change)}`);
  });
  const recolored = pairs.map((pair, index) => (index ? pair : { ...pair, starA: { ...pair.starA, displayColor: '#123456' } }));
  assert(getConnectionSignature(recolored, base) !== signature, 'Changes with the colors');
  assertArrayEqual([0.01, 4.25, 12.4].map(formatConnectionDistance), ['<0.1 LY', '4.3 LY', '12 LY'], 'Distances');
});

test('the point index finds what a full search finds', () => {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 40 - 20; };
  const points = Array.from({ length: 300 }, () => ({ x: random(), y: random(), z: random() }));
  const index = new PointIndex(points, 4);
  for (let round = 0; round < 40; round += 1) {
    const [x, y, z] = [random() * 1.5, random() * 1.5, random() * 1.5];
    const all = points.map(point => Math.hypot(point.x - x, point.y - y, point.z - z)).sort((a, b) => a - b);
    assertEqual(index.getDistancesWithin(x, y, z, 9).length, all.filter(distance => distance <= 9).length, 'Within a radius');
    assertClose(index.getNearestDistance(x, y, z, 2), all[2], 1e-9, 'Third nearest');
  }
  assertEqual(new PointIndex([], 1).getNearestDistance(0, 0, 0), Infinity, 'No points');
});

test('crowded and empty places are marked as such', () => {
  const points = [[0, 0, 0], [1, 0, 0], [0, 1, 0]].map(([x, y, z]) => ({ x, y, z }));
  const index = new PointIndex(points, 5);
  assertClose(getDensity({ x: 0, y: 0, z: 0 }, index, 5), 1 + 0.8 + 0.8, 1e-9, 'Near stars count more');
  assertClose(getDensity({ x: 0, y: 0, z: 0 }, index, 5, 1), 1.6, 1e-9, 'The nearest ones can be ignored');
  const cells = createCellGrid({ minDistance: 0, maxDistance: 10, gridSize: 2 });
  const marked = getDensityCells(cells, index, { radius: 5, ignored: 0, topPercent: 5, bottomPercent: 5 });
  const crowded = marked.filter(cell => cell.color.r === 1);
  assert(crowded.length > 0 && crowded.every(cell => Math.hypot(cell.x, cell.y, cell.z) < 5), 'Crowded cells are near the stars');

  const isolated = getIsolatedCells(cells, index, { minIsolation: 6, ignored: 0 });
  assert(isolated.length > 0, 'Isolated cells');
  isolated.forEach(cell => assert(index.getNearestDistance(cell.x, cell.y, cell.z) >= 6, 'No star is closer than the limit'));
});

test('nothing is measured where the catalogue has no stars', () => {
  const cells = createCellGrid({ minDistance: 0, maxDistance: 100, gridSize: 10 });
  assert(cells.length > 0 && cells.every(cell => Math.hypot(cell.x, cell.y, cell.z) <= 95), 'Up to 95 LY from the Sun');
  const sunPosition = { x: 60, y: 0, z: 0 };
  const shifted = createCellGrid({ minDistance: 0, maxDistance: 60, gridSize: 10 }, sunPosition);
  assert(shifted.every(cell => Math.hypot(cell.x - 60, cell.y, cell.z) <= 95), 'Also seen from another star');
  assert(shifted.some(cell => cell.x > 0) && !shifted.some(cell => cell.x < -40), 'Only on the side of the Sun');
});

test('the number of cells stays within bounds', () => {
  const unsafeGridEstimate = estimateOverlayGridCells(100, 0.1);
  assert(unsafeGridEstimate > DEFAULT_OVERLAY_MAX_CELLS, 'Tiny overlay grid estimate should exceed the default cell budget');
  const budgetedGrid = getBudgetedOverlayGridSettings(0, 100, 0.1);
  assert(budgetedGrid.wasClamped, 'Overlay grid budget should clamp unsafe tiny grid sizes');
  assert(
    budgetedGrid.estimatedCellCount <= DEFAULT_OVERLAY_MAX_CELLS,
    'Overlay grid budget should keep estimated cells within the default budget'
  );
  assertEqual(
    getRuntimeOverlayMaxCells({
      navigatorRef: { deviceMemory: 4, hardwareConcurrency: 4, maxTouchPoints: 5 },
      windowRef: { innerWidth: 390 }
    }),
    CONSTRAINED_OVERLAY_MAX_CELLS,
    'Runtime overlay budget should lower the cell cap on constrained touch devices'
  );
  assertEqual(
    getRuntimeOverlayMaxCells({
      navigatorRef: { deviceMemory: 16, hardwareConcurrency: 12, maxTouchPoints: 0 },
      windowRef: { innerWidth: 1440 }
    }),
    DEFAULT_OVERLAY_MAX_CELLS,
    'Runtime overlay budget should preserve the desktop cell cap'
  );
});

test('clouds link neighbouring stars', () => {
  const at = (x, y, z) => ({ truePosition: { x, y, z, distanceTo(other) { return Math.hypot(x - other.x, y - other.y, z - other.z); } } });
  const cloudStars = [at(0, 0, 0), at(1, 0, 0), at(2, 0, 0)];
  assertEqual(getCloudPairs(cloudStars).length, 3, 'Every pair once');
  const cloud = { rgb: { r: 1, g: 0, b: 0 }, stars: cloudStars };
  const cells = getCloudCells([{ x: 0, y: 1, z: 0 }, { x: 0, y: 9, z: 0 }], cloud, 5);
  assertEqual(cells.length, 1, 'Only cells near its stars');
  assertClose(cells[0].alpha, 0.6 * 0.8, 1e-9, 'Fainter farther away');
});

/** Draws nothing; every letter is half as wide as it is high. */
function createFakeContext() {
  const drawn = [];
  return {
    drawn,
    font: '',
    measureText(text) { return { width: text.length * parseFloat(this.font.split(' ')[1]) / 2 }; },
    strokeText() {},
    fillText(text) { drawn.push(text); }
  };
}

const VIEW = Object.freeze({
  width: 400,
  height: 200,
  project(x, y, z, out) { return Object.assign(out, { x, y, depth: 1, scale: 10 }); },
  getVisibility: () => 1,
  getRadius: () => 5
});
const isOverlapping = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('names never cover each other and never leave the map', () => {
  const layer = new LabelLayer(['stars']);
  let seed = 3;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  layer.setLabels('stars', Array.from({ length: 200 }, (_, index) => ({
    x: random() * 400, y: random() * 200, z: 0, text: `Star number ${index}`, size: 12, color: '#fff', star: { index }
  })));
  layer.draw(createFakeContext(), { ...VIEW, reserved: [{ x: 0, y: 160, width: 150, height: 40 }] });
  assert(layer.placed.length > 10 && layer.placed.length < 200, `Some names are left out (${layer.placed.length} placed)`);
  layer.placed.forEach((box, index) => {
    assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= 400 && box.y + box.height <= 200, `${box.text} is cut off`);
    assert(!isOverlapping(box, { x: 0, y: 160, width: 150, height: 40 }), `${box.text} covers the legend`);
    layer.placed.slice(index + 1).forEach(other => assert(!isOverlapping(box, other), `${box.text} covers ${other.text}`));
  });
});

test('important names are placed first', () => {
  const at = (text, star = {}) => ({ x: 200, y: 100, z: 0, text: text.padEnd(60, '.'), size: 12, color: '#fff', star });
  const layer = new LabelLayer(['main', 'others']);
  layer.setLabels('others', Array.from({ length: 30 }, (_, index) => at(`other ${index}`)));
  layer.setLabels('main', [at('main')]);
  const selected = {};
  layer.setLabels('others', [...layer.sources.get('others').labels, at('selected', selected)]);
  layer.draw(createFakeContext(), VIEW);
  assert(layer.placed[0].text.startsWith('main'), 'Sources in their order');
  assert(!layer.placed.some(box => box.star === selected), 'The last one finds no place');
  layer.draw(createFakeContext(), { ...VIEW, firstStar: selected });
  assertEqual(layer.placed[0].star, selected, 'The selected star always gets its name');
  assertEqual(layer.findStarAt(layer.placed[0].x + 5, layer.placed[0].y + 5), selected, 'Names can be clicked');
  layer.setOpacity('others', 0);
  layer.draw(createFakeContext(), VIEW);
  assertEqual(layer.placed.length, 1, 'Invisible names take no space');
});

test('the length of a short line is left out', () => {
  const layer = new LabelLayer(['connections']);
  const label = { x: 200, y: 100, z: 0, text: '4.2 LY', size: 10, color: '#fff', centered: true };
  layer.setLabels('connections', [{ ...label, span: 1 }, { ...label, y: 50, span: 8 }]);
  layer.draw(createFakeContext(), VIEW);
  assertEqual(layer.placed.length, 1, 'Only the line that is longer than its text');
});

test('the legend explains what is on the map', () => {
  const { stars: shown } = filter();
  const labels = (changes, others) => (
    getLegend({ ...DEFAULT_FILTERS, ...changes }, { stars: shown, ...others }).map(item => item.label)
  );
  assert(labels().some(label => label.startsWith('G ')) && !labels().some(label => label.startsWith('O ')), 'Only classes that are shown');
  assert(labels({ enableDensityFilter: true }).includes('Crowded space'), 'Overlays');
  assert(labels({}, { clouds: [{ name: 'Leo', color: '#fff' }] }).includes('Leo cloud'), 'Clouds');
  const allPlanes = { showGalacticPlane: true, showEclipticPlane: true, showCelestialEquator: true };
  assertArrayEqual(getShownPlanes(allPlanes, false), ['galactic'], 'The ecliptic and the equator belong to the Earth');
  assert(labels({}, { planes: getShownPlanes(allPlanes, true) }).includes('Ecliptic'), 'Planes');
  assertEqual(labels({ color: 'galactic-plane' }).length, 1, 'One scale for the galactic plane');

  const context = createFakeContext();
  context.font = '';
  const layout = layoutLegend(context, getLegend(DEFAULT_FILTERS, { stars: shown }), 360, 500);
  assert(layout.x + layout.width <= 360 && layout.y + layout.height <= 500, 'Fits on a phone');
  assertEqual(layoutLegend(context, [], 360, 500), null, 'Nothing to explain');
});
