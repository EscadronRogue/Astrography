/**
 * @file Tests of the text on the maps: where it goes, that it stays there and that it does not overlap.
 */
import { test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { DEFAULT_FILTERS, loadCatalogue } from './support.mjs';
import { applyFilters } from '../src/features/filters/pipeline/index.js';
import { loadStellarClassData } from '../src/features/filters/logic/stellarClassData.js';
import { getSharedName, getStarLabels } from '../src/features/labels/starLabels.js';
import { TwoDControls } from '../src/render/interactions/cameraControls.js';
import { SIDES, getGlobeFrame, getGlobePoint, getTextOrigin, getUprightTurn } from '../src/render/text/labelGeometry.js';
import { getDistanceField } from '../src/render/text/glyphAtlas.js';
import { SkyLayout, ZOOM_STEP, createFlatSurface, createGlobeSurface } from '../src/render/text/skyLayout.js';
import { SpaceLayout } from '../src/render/text/spaceLayout.js';

const catalogue = loadCatalogue();
await loadStellarClassData();
const RADIUS = 100;
/** Every letter is half as wide as it is high. */
const layoutText = ({ text, note = '', size }) => ({ width: (text.length + note.length) * size / 2, height: size * 1.05 });

function createRandom(seed) {
  let state = seed;
  return () => { state = (state * 16807) % 2147483647; return state / 2147483647; };
}

function createSkyLayout(surface, count, seed) {
  const random = createRandom(seed);
  const labels = Array.from({ length: count }, (_, index) => {
    const ra = random() * 2 * Math.PI;
    const dec = Math.asin(2 * random() - 1);
    const at = surface === 'globe'
      ? { x: -RADIUS * Math.cos(dec) * Math.cos(ra), y: RADIUS * Math.sin(dec), z: RADIUS * Math.cos(dec) * Math.sin(ra) }
      : { x: ra / Math.PI * 100 - 100, y: dec / Math.PI * 100, z: 0 };
    return { ...at, text: `Star ${index}`, note: '12.3 LY', size: 12, growth: 0.15, radius: 0.3, star: {}, isMinor: index % 3 === 0 };
  });
  const layout = new SkyLayout(surface === 'globe' ? createGlobeSurface(RADIUS) : createFlatSurface(200, 100), layoutText);
  layout.reset({ groups: [labels.slice(0, 10), labels.slice(10)], discs: labels, unit: 0.2, minZoom: 1, getRadius: radius => radius });
  return { layout, labels };
}

/** Points along the middle of a text, up to half its height from both ends, and that half. */
function getMiddleLine(layout, { label, side }, zoom) {
  const scale = layout.getScale(label, zoom);
  const { width, height } = layout.layoutText(label);
  const origin = getTextOrigin(label, { width, height }, side);
  const length = width - height;
  const steps = Math.ceil(2 * length / height);
  return {
    half: height * scale / 2,
    points: Array.from({ length: steps + 1 }, (_, step) => ({ ...layout.surface.getPoint(
      layout.surface.getFrame(label),
      (origin.x + height / 2 + length * step / steps) * scale + side[0] * label.radius,
      origin.y * scale + side[1] * label.radius
    ) }))
  };
}

for (const surface of ['globe', 'flat map']) {
  test(`names on the ${surface} do not overlap at any zoom, and zooming in only adds some`, () => {
    const { layout } = createSkyLayout(surface, 700, 5);
    let before = [];
    for (let zoom = 1; zoom < 5; zoom *= 1.13) {
      layout.extendTo(zoom);
      const shown = layout.items.filter(({ appearsAt }) => appearsAt <= zoom);
      before.forEach(item => assert(shown.includes(item), `${item.label.text} disappears`));
      before = shown;
      const lines = shown.map(item => getMiddleLine(layout, item, zoom));
      lines.forEach(({ points, half }, index) => lines.slice(index + 1).forEach((other, offset) => {
        const reach = 0.85 * (half + other.half);
        const isTouching = points.some(a => other.points.some(b => (
          Math.abs(a.x - b.x) < reach && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < reach
        )));
        assert(!isTouching, `${shown[index].label.text} covers ${shown[index + 1 + offset].label.text} at zoom ${zoom.toFixed(2)}`);
      }));
    }
    assert(before.length > 200 && before.length < 700, `Crowded names wait (${before.length} shown)`);
  });

  test(`names on the ${surface} have the same places when they are placed bit by bit`, () => {
    const list = layout => layout.items.map(({ label, side, appearsAt }) => `${label.text} ${side} ${appearsAt}`);
    const { layout: atOnce } = createSkyLayout(surface, 500, 9);
    const { layout: slowly } = createSkyLayout(surface, 500, 9);
    atOnce.extendTo(3);
    let parts = 0;
    while (!slowly.isReady(3)) {
      slowly.extendTo(3, performance.now() + 0.1);
      parts += 1;
    }
    assert(parts > 3, 'In several parts');
    assertArrayEqual(list(slowly), list(atOnce), 'Same result');
  });
}

test('the flat map goes on past its left and right edges', () => {
  const { getMark } = createFlatSurface(200, 100).createGrid(1);
  assertEqual(getMark(100.5, 3), getMark(-99.5, 3), 'Past 24 hours follows 0 hours');
  assertEqual(getMark(0, 51), -1, 'Nothing is above the pole');
  const label = (x, text) => ({ x, y: 0, z: 0, text, size: 12, radius: 0.3, star: {} });
  const layout = new SkyLayout(createFlatSurface(200, 100), layoutText);
  const place = labels => {
    layout.reset({ groups: [[], labels], discs: [], unit: 0.2, minZoom: 1, getRadius: radius => radius });
    layout.extendTo(1);
    return layout.items.map(({ side }) => side);
  };
  assertArrayEqual(place([label(99, 'Across the edge')]), [SIDES.right], 'A name may run over the edge');
  assert(place([label(99, 'Across the edge'), label(-97, 'Right behind')])[1] !== SIDES.left, 'And others keep clear of it there');

  const camera = { position: { x: 0, y: 0, set() {} }, zoom: 1, left: -100, right: 100, top: 60, bottom: -60, updateProjectionMatrix() {} };
  const canvas = { clientHeight: 600, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, hasAttribute: () => true };
  const controls = new TwoDControls(camera, canvas, { bounds: { width: 200, height: 100 }, minZoom: 1, requestRender() {} });
  controls.panBy(-600, 0);
  assertClose(camera.position.x, 80, 1e-9, 'Moving 120 units to the left comes back from the right');
  controls.setView(0, 90, 4);
  assertClose(camera.position.y, 37, 1e-9, 'Up and down it ends');
});

test('text on the globe lies on its surface and follows the parallel', () => {
  [0, 25, 50, -40].forEach(degrees => {
    const dec = degrees * Math.PI / 180;
    const frame = getGlobeFrame({ x: -RADIUS * Math.cos(dec), y: RADIUS * Math.sin(dec), z: 0 });
    for (let right = -30; right <= 30; right += 5) {
      const point = getGlobePoint(frame, right, 0);
      assertClose(Math.hypot(point.x, point.y, point.z), RADIUS, 1e-9, 'On the surface');
      assertClose(point.y, RADIUS * Math.sin(dec), 0.8, `Along the parallel of ${degrees}°`);
      // x = -R cos(dec) cos(ra), z = R cos(dec) sin(ra): east is toward larger z here.
      assert(Math.sign(point.z) === Math.sign(right), 'Read from west to east');
      assert(getGlobePoint(frame, right, 2).y > point.y, 'Upper side to the north');
    }
  });
  assertClose(getUprightTurn(Math.PI * 0.75), -Math.PI / 4, 1e-9, 'Text along a line is never upside down');
});

test('stars of a system that look like one share their name', () => {
  assertEqual(getSharedName(['61 Cygni A', '61 Cygni B']), '61 Cygni AB', 'Two stars');
  assertEqual(getSharedName(['Alpha Centauri A', 'Proxima Centauri']), null, 'Different names');
  assertEqual(getSharedName(['Vega', 'Vega']), null, 'No letters');
  const { stars } = applyFilters(catalogue, DEFAULT_FILTERS);
  const labels = getStarLabels(stars, star => star.truePosition, 0.15);
  const sirius = labels.find(({ text }) => text === 'Sirius AB');
  assertEqual(sirius.stars.length, 2, 'Sirius A and B');
  assertEqual(sirius.note, '8.7 LY', 'Its distance is told apart from its name');
  assert(labels.some(({ text }) => text === 'Proxima Centauri'), 'Farther ones keep their own');
  assertEqual(labels.flatMap(label => label.stars).length, stars.length, 'No star is left out');
  assertEqual(new Set(labels.map(({ key }) => key)).size, labels.length, 'No key is used twice');
});

/** Looks at the stars of the 3D map from one side after another. */
function createTurningView() {
  const distance = 60;
  return (angle, now, hasMoved, discs = []) => ({
    width: 900, height: 600, now, hasMoved, discs, zoom: 1, focus: distance,
    project(x, y, z, out) {
      const depth = distance - (z * Math.cos(angle) + x * Math.sin(angle));
      const scale = 520 / depth;
      return Object.assign(out, { x: 450 + (x * Math.cos(angle) - z * Math.sin(angle)) * scale, y: 300 - y * scale, depth, scale });
    },
    getRadius: (radius, scale) => Math.max(radius * scale, 1.5)
  });
}

test('names in the 3D map stay calm while it turns', () => {
  const random = createRandom(21);
  const labels = Array.from({ length: 150 }, (_, index) => ({
    x: random() * 40 - 20, y: random() * 40 - 20, z: random() * 40 - 20,
    text: `Star ${index}`, note: '12.3 LY', size: 12, radius: 0.3, star: {}, stars: []
  }));
  const layout = new SpaceLayout(layoutText);
  layout.setGroups([labels.slice(0, 10), labels.slice(10)]);
  const getView = createTurningView();
  let now = 1000;
  let changes = 0;
  let sum = 0;
  let before = new Map();
  for (let frame = 0; frame < 300; frame += 1) {
    layout.update(getView(frame * 0.01, now += 16, frame > 0));
    const shown = new Map(layout.items.filter(item => item.isShown).map(({ label, side }) => [label, side]));
    if (frame > 0) {
      shown.forEach((side, label) => {
        if (!before.has(label)) changes += 1;
        else assertEqual(side, before.get(label), `${label.text} jumps to the other side`);
      });
      before.forEach((_, label) => { if (!shown.has(label)) changes += 1; });
    }
    before = shown;
    sum += shown.size;
  }
  assert(sum / 300 > 20, `Enough names are shown (${(sum / 300).toFixed(0)})`);
  assert(changes < 150, `Few names come and go: ${changes} in 300 frames`);

  const boxes = layout.items.filter(item => item.isShown).map(({ label }) => layout.getState(label).box);
  boxes.forEach((a, index) => boxes.slice(index + 1).forEach(b => {
    const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    assert(width < 25 || height < 9, 'Names hardly touch');
  }));
});

test('the 3D map shows only text that helps', () => {
  const getView = createTurningView();
  const show = (labels, view = {}, discs = []) => {
    const layout = new SpaceLayout(layoutText);
    layout.setGroups([[], labels]);
    layout.update({ ...getView(0, 1000, false, discs), ...view });
    return layout.items.filter(item => item.isShown).map(({ label }) => label.text);
  };
  const line = { x: 0, y: 0, z: 0, size: 10, centered: true };
  assertArrayEqual(show([{ ...line, text: '4.2 LY', span: 1 }, { ...line, y: 5, text: '9.1 LY', span: 8 }]), ['9.1 LY'], 'Not the length of short lines');

  const star = (text, changes) => ({ x: 0, y: 0, z: 0, text, size: 12, radius: 0.3, star: {}, stars: [], ...changes });
  const giant = { x: 450, y: 300, depth: 40, radius: 60 };
  assertArrayEqual(show([star('Behind')], {}, [giant]), [], 'Not the name of a star behind another');
  assertArrayEqual(show([star('In front', { z: 30 })], {}, []), ['In front'], 'But of one in front');
  const selected = star('Selected');
  const crowd = Array.from({ length: 40 }, (_, index) => star(`Other ${index}`, { x: 0.01 * index }));
  assert(show([...crowd, selected], { firstLabel: selected }).includes('Selected'), 'The selected star always has its name');
  const crowded = Array.from({ length: 4000 }, () => ({ x: -50, y: -50, depth: 60, radius: 1 }));
  assertArrayEqual(show([star('2MASS J1', { isMinor: true })], {}, crowded), [], 'Catalogue numbers wait for a closer look where stars are crowded');
});

test('letters are stored as distances from their edge', () => {
  const size = 24;
  const square = Uint8Array.from({ length: size * size }, (_, index) => {
    const [x, y] = [index % size, Math.floor(index / size)];
    return x >= 8 && x < 16 && y >= 8 && y < 16 ? 255 : 0;
  });
  const field = getDistanceField(square, size, size, 8);
  const at = (x, y) => field[y * size + x];
  assert(at(12, 12) > at(9, 12) && at(9, 12) > 128, 'Higher toward the middle');
  assert(at(7, 12) < 128 && at(2, 12) < at(6, 12), 'Lower outside');
  assertClose(at(8, 12) + at(7, 12), 255, 3, 'The edge lies in the middle');
});

test('steps of the zoom are small enough to go unnoticed', () => {
  assert(ZOOM_STEP > 1.05 && ZOOM_STEP < 1.4, 'Between two steps');
});
