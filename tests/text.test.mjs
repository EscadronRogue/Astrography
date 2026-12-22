/**
 * @file Tests of the text on the maps: where it goes, that it stays there and that it does not overlap.
 */
import { test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { DEFAULT_FILTERS, createRandom, loadCatalogue } from './support.mjs';
import { applyFilters } from '../src/features/filters/pipeline/index.js';
import { loadStellarClassData } from '../src/features/filters/logic/stellarClassData.js';
import { getSharedName, getStarNames } from '../src/features/labels/starLabels.js';
import { getDistanceRingLabels, getGalacticDirectionLabels } from '../src/features/planes/planeLayer.js';
import { TEXT_STYLES, getCrowdShare, getPerspective, getStarRadius, getStarScale, getTextColor, getTextPerspective } from '../src/render/mapStyle.js';
import { FLAT } from '../src/render/projections/flat.js';
import { GLOBE } from '../src/render/projections/globe.js';
import { SPACE } from '../src/render/projections/space.js';
import { SIDES, getGlobeFrame, getGlobePoint, getTextOrigin, getUprightTurn } from '../src/render/text/labelGeometry.js';
import { getDistanceField } from '../src/render/text/glyphAtlas.js';
import { SkyLayout, ZOOM_STEP, createFlatSurface, createGlobeSurface } from '../src/render/text/skyLayout.js';
import { SpaceLayout } from '../src/render/text/spaceLayout.js';

const catalogue = loadCatalogue();
await loadStellarClassData();
const RADIUS = 100;
/** Every letter is half as wide as it is high. */
const layoutText = ({ text, note = '', size }) => ({ width: (text.length + note.length) * size / 2, height: size * 1.05 });

function createSkyLayout(surface, count, seed) {
  const random = createRandom(seed);
  const labels = Array.from({ length: count }, (_, index) => {
    const ra = random() * 2 * Math.PI;
    const dec = Math.asin(2 * random() - 1);
    const at = surface === 'globe'
      ? { x: -RADIUS * Math.cos(dec) * Math.cos(ra), y: RADIUS * Math.sin(dec), z: RADIUS * Math.cos(dec) * Math.sin(ra) }
      : { x: ra / Math.PI * 100 - 100, y: dec / Math.PI * 100, z: 0 };
    return { ...at, text: `Star ${index}`, note: '12.3 LY', size: 12, growth: 0.15, radius: 0.3, star: {}, isMinor: index % 3 === 0, mayCoverStars: index < 10 };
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

test('names of main stars cover other stars rather than be left out, wherever they are in the list', () => {
  const named = { x: 0, y: 0, z: 0, text: 'Main star', size: 12, growth: 0, radius: 0.3, star: {} };
  // Stars all around, so close that no side is free.
  const others = Array.from({ length: 400 }, (_, index) => ({ x: index % 20 - 9.5, y: Math.floor(index / 20) - 9.5, z: 0, radius: 0.3 }));
  const count = (label, groups) => {
    const layout = new SkyLayout(createFlatSurface(200, 100), layoutText);
    layout.reset({ groups: groups(label), discs: [label, ...others], unit: 0.2, minZoom: 1, getRadius: radius => radius });
    layout.extendTo(1);
    return layout.items.filter(({ appearsAt }) => appearsAt <= 1).length;
  };
  [label => [[label]], label => [[], [label]], label => [[], [], [label], []]].forEach(groups => {
    assertEqual(count({ ...named, mayCoverStars: true }, groups), 1, 'A main star has its name');
    assertEqual(count(named, groups), 0, 'Others wait for a closer look');
  });
});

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
});

test('all maps move and zoom alike', () => {
  const canvas = { clientWidth: 1000, clientHeight: 600, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 600 }) };
  [SPACE, GLOBE, FLAT].forEach(({ name, createCamera, isSky }) => {
    const view = createCamera({ canvas, onChange() {} });
    assertClose(view.getZoom(), 1, 1e-9, `${name}: starts with the whole map`);
    assertClose(view.getMapSize(), name === 'flat' ? 500 : 452, 25, `${name}: of about the same size`);
    view.zoomBy(2);
    assertClose(view.getZoom(), 2, 1e-9, `${name}: twice as close`);
    if (!isSky) return;

    // What is under the pointer stays there.
    const getScreen = ({ x, y, z }) => {
      const point = {};
      view.getProjector(view.camera, 1000, 600)(x, y, z, point);
      return point;
    };
    const star = name === 'flat' ? { x: 10, y: 8, z: 0 } : GLOBE.getSkyPoint(1.75, 0.45);
    const before = getScreen(star);
    view.moveBy(60, -25);
    const moved = getScreen(star);
    assertClose(moved.x - before.x, 60, name === 'flat' ? 1e-6 : 9, `${name}: follows the pointer sideways`);
    assertClose(moved.y - before.y, -25, name === 'flat' ? 1e-6 : 5, `${name}: and up`);
    view.zoomAt(1.5, moved.x, moved.y);
    const zoomed = getScreen(star);
    assertClose(Math.hypot(zoomed.x - moved.x, zoomed.y - moved.y), 0, 1.5, `${name}: zooms at the pointer`);
    view.zoomBy(1000);
    assertClose(view.getZoom(), 24, 1e-6, `${name}: same closest look`);
    view.reset();
    assertClose(view.getZoom(), 1, 1e-9, `${name}: and back`);
  });

  const view = FLAT.createCamera({ canvas, onChange() {} });
  view.moveBy(600, 0);
  assertClose(view.camera.position.x, 80, 1e-6, 'Moving 120 units to the left comes back from the right');
  view.setView(0, 90, 4);
  assertClose(view.camera.position.y, 37, 1e-6, 'Up and down the flat map ends');
});

test('a name never seems to belong to another star', () => {
  const star = (x, y, text) => ({ x, y, z: 0, text, size: 12, radius: 1, star: {} });
  // Stars on both sides leave only the places above and below, and one of them is close to a third star.
  const named = star(0, 0, 'A longer name');
  const others = [star(14, 0, ''), star(-14, 0, ''), star(2, -5.2, '')];
  const layout = new SkyLayout(createFlatSurface(200, 100), layoutText);
  layout.reset({ groups: [[], [named]], discs: [named, ...others], unit: 0.2, minZoom: 1, getRadius: radius => radius });
  layout.extendTo(1);
  assertEqual(layout.items.length, 1, 'There is a place for it');
  assert(layout.items[0].side[1] > 0, 'Away from the third star');
});

test('a close look at a large map does not take endless memory', () => {
  [createFlatSurface(200, 100), createGlobeSurface(RADIUS)].forEach(surface => {
    const layout = new SkyLayout(surface, layoutText);
    layout.reset({ groups: [], discs: [], unit: 0.03, minZoom: 1, getRadius: radius => radius });
    assert(layout.createGrid(1).count < layout.createGrid(4).count, 'Finer marks for a closer look');
    assert(layout.createGrid(30).count <= 2 ** 24, 'Up to a limit');
  });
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
  const labels = getStarNames(stars);
  const sirius = labels.find(({ text }) => text === 'Sirius AB');
  assertEqual(sirius.stars.length, 2, 'Sirius A and B');
  assertEqual(sirius.note, '8.7 LY', 'Its distance is told apart from its name');
  assert(labels.some(({ text }) => text === 'Proxima Centauri'), 'Farther ones keep their own');
  assertEqual(labels.flatMap(label => label.stars).length, stars.length, 'No star is left out');
  assertEqual(new Set(labels.map(({ key }) => key)).size, labels.length, 'No key is used twice');
});

/** Star sizes are pixels here, whatever the zoom. */
const getRadius = (size, zoom, perspective = 1) => Math.max(1.5, size * perspective);

/** Looks at the stars of the 3D map from one side after another. */
function createTurningView() {
  const distance = 60;
  return (angle, now, hasMoved, discs = []) => ({
    width: 900, height: 600, now, hasMoved, discs, zoom: 1, reference: distance, getRadius,
    project(x, y, z, out) {
      const depth = distance - (z * Math.cos(angle) + x * Math.sin(angle));
      const scale = 520 / depth;
      return Object.assign(out, { x: 450 + (x * Math.cos(angle) - z * Math.sin(angle)) * scale, y: 300 - y * scale, depth, scale });
    }
  });
}

test('text in the 3D map stays where it is when the map is drawn again', () => {
  const layout = new SpaceLayout(layoutText);
  const getView = createTurningView();
  // At the first of its points there is a name in the way.
  const name = { x: 3, y: 0, z: 0, text: 'A star with a long name', size: 12, radius: 3, star: {}, stars: [] };
  const createScale = () => ({ size: 10, centered: true, text: '5 LY', x: 4, y: 0, z: 0, places: [{ x: 4, y: 0, z: 0 }, { x: 0, y: 9, z: 0 }] });
  let now = 0;
  for (let round = 0; round < 4; round += 1) {
    layout.setGroups([[name], [createScale()]]);
    for (let frame = 0; frame < 12; frame += 1) layout.update(getView(0, now += 50, false));
    const scale = layout.items.find(({ label }) => label.text === '5 LY');
    assert(scale?.isShown && scale.label.y === 9, `Drawn ${round + 1} times`);
  }
});

test('names in the 3D map stay calm while it turns', () => {
  const random = createRandom(21);
  const labels = Array.from({ length: 150 }, (_, index) => ({
    x: random() * 40 - 20, y: random() * 40 - 20, z: random() * 40 - 20,
    text: `Star ${index}`, note: '12.3 LY', size: 12, radius: 3, star: {}, stars: []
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
  // Half a turn brings most of the 150 stars to the front once and behind others once.
  assert(changes < 1.6 * labels.length, `Few names come and go: ${changes} changes in 300 frames`);

  const boxes = layout.items.filter(item => item.isShown).map(({ label }) => layout.getState(label).box);
  boxes.forEach((a, index) => boxes.slice(index + 1).forEach(b => {
    const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    assert(width < 25 || height < 9, 'Names hardly touch');
  }));
});

test('text changes while the 3D map moves, and not when it stops', () => {
  const getView = createTurningView();
  let whileMoving = 0;
  let afterwards = 0;
  for (let seed = 1; seed <= 25; seed += 1) {
    const random = createRandom(seed * 15485863);
    const stars = Array.from({ length: 120 }, (_, index) => ({
      x: random() * 40 - 20, y: random() * 30 - 15, z: random() * 40 - 20,
      text: `Star ${index}`, note: '12.3 LY', size: 12, radius: 3 + random() * 6, star: {}, stars: []
    }));
    const layout = new SpaceLayout(layoutText);
    layout.setGroups([[], stars]);
    let before = null;
    const countChanges = frame => {
      layout.update(getView(Math.min(frame, 60) * 0.02, 1000 + frame * 16, frame > 0 && frame <= 60, stars));
      const shown = new Set(layout.items.filter(item => item.isShown).map(({ label }) => label.text));
      const changes = before ? [...shown].filter(text => !before.has(text)).length + [...before].filter(text => !shown.has(text)).length : 0;
      before = shown;
      return changes;
    };
    for (let frame = 0; frame <= 60; frame += 1) whileMoving += countChanges(frame);
    for (let frame = 61; frame <= 121; frame += 1) afterwards += countChanges(frame);
  }
  assert(whileMoving > 400, `Names follow the movement (${whileMoving} changes)`);
  assert(afterwards < 0.05 * whileMoving, `Nothing is left to change afterwards (${afterwards} changes)`);
});

test('text around the view of a sky map comes first', () => {
  const { layout } = createSkyLayout('flat map', 900, 13);
  layout.isInView = ({ x, y }) => Math.abs(x) < 30 && Math.abs(y) < 20;
  layout.extendTo(3);
  assert(layout.isReady(3) && !layout.isComplete(), 'The rest of the map can wait');
  assert(layout.items.length > 20 && layout.items.every(({ label }) => layout.isInView(label)), 'Only what can be seen');
  const early = layout.items.slice();
  layout.complete();
  assert(layout.isComplete() && layout.items.length > 3 * early.length, 'Then it follows');
  assert(early.every((item, index) => layout.items[index] === item), 'And changes nothing of what is there');
  assert(layout.items.slice(early.length).some(({ appearsAt }) => appearsAt <= 1), 'It is also there when the viewer zooms out');
  const lines = layout.items.map(item => getMiddleLine(layout, item, 3));
  lines.forEach(({ points, half }, index) => lines.slice(index + 1).forEach(other => {
    const reach = 0.85 * (half + other.half);
    assert(!points.some(a => other.points.some(b => Math.abs(a.x - b.x) < reach && Math.hypot(a.x - b.x, a.y - b.y) < reach)), 'Without overlaps');
  }));
});

test('text in the 3D map comes to rest', () => {
  const getView = createTurningView();
  for (let seed = 1; seed <= 150; seed += 1) {
    const random = createRandom(seed * 7919);
    const at = () => ({ x: random() * 26 - 13, y: random() * 20 - 10, z: random() * 26 - 13 });
    const stars = Array.from({ length: 60 }, (_, index) => ({
      ...at(), text: `Star ${index}`, note: '12.3 LY', size: 12, radius: 3 + random() * 8, star: {}, stars: []
    }));
    const scales = Array.from({ length: 12 }, (_, index) => ({
      ...at(), text: `${index} LY`, size: 10, centered: true, raise: 7, places: index % 2 ? [at(), at(), at(), at()] : undefined
    }));
    const layout = new SpaceLayout(layoutText);
    layout.setGroups([stars.slice(0, 15), scales, stars.slice(15)]);
    let now = 1000;
    for (let frame = 0; frame < 10; frame += 1) layout.update(getView(frame * 0.05, now += 16, true, stars));
    let isBusy = true;
    for (let frame = 0; frame < 100 && isBusy; frame += 1) isBusy = layout.update(getView(0.45, now += 60, false, stars)).isBusy;
    assert(!isBusy, `Text keeps switching on a map at rest (scene ${seed})`);
  }
});

test('names of nearer stars take precedence in the 3D map', () => {
  const getView = createTurningView();
  const star = (text, z, changes) => ({ x: 0, y: 0, z, text, size: 12, radius: 3, star: {}, stars: [], ...changes });
  const settle = (layout, angle, now, hasMoved) => {
    for (let frame = 0; frame < 40; frame += 1) layout.update(getView(angle, now + frame * 60, hasMoved && frame === 0));
    return layout.items.filter(item => item.isShown).map(({ label }) => label.text);
  };
  // Two names so long that there is room for only one. Seen from the other side, the other one is nearer.
  const rest = ' with a name that is much too long to be written twice in the same row of this map'.padEnd(72, '.');
  const famous = star(`Famous star${rest}`, -8, { x: -20 });
  const unknown = star(`Unknown one${rest}`, 8, { x: -20, isMinor: true });
  const layout = new SpaceLayout(layoutText);
  layout.setGroups([[famous], [unknown]]);
  assertArrayEqual(settle(layout, 0, 1000, false), [unknown.text], 'The nearer one, however little known it is');
  assertArrayEqual(settle(layout, Math.PI, 9000, true), [famous.text], 'And the other one from behind, although it was hidden before');

  // In any scene, a name is only missing when something nearer is in its way.
  for (let seed = 1; seed <= 20; seed += 1) {
    const random = createRandom(seed * 104729);
    const stars = Array.from({ length: 120 }, (_, index) => star(`Star ${index}`, random() * 30 - 15, {
      x: random() * 40 - 20, y: random() * 24 - 12, note: '12.3 LY'
    }));
    const scene = new SpaceLayout(layoutText);
    scene.setGroups([[], stars]);
    const shown = settle(scene, 0, 1000, false);
    stars.filter(({ text }) => !shown.includes(text)).forEach(hidden => {
      const alone = new SpaceLayout(layoutText);
      alone.setGroups([[], stars.filter(other => other === hidden || (other.z > hidden.z && shown.includes(other.text)))]);
      const { isShown } = (settle(alone, 0, 1000, false), alone.getState(hidden));
      assert(!isShown, `${hidden.text} would have a place next to all nearer names (scene ${seed})`);
    });
  }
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

  const star = (text, changes) => ({ x: 0, y: 0, z: 0, text, size: 12, radius: 3, star: {}, stars: [], ...changes });
  const giant = { x: 0, y: 0, z: 20, radius: 40 };
  assertArrayEqual(show([star('Behind')], {}, [giant]), [], 'Not the name of a star behind another');
  assertArrayEqual(show([star('In front', { z: 30 })], {}, []), ['In front'], 'But of one in front');
  // Right of the star is its name, so text on that point has to go elsewhere.
  const scale = { size: 10, centered: true, text: '5 LY', x: 3, y: 0, z: 0, places: [{ x: 3, y: 0, z: 0 }, { x: 0, y: 9, z: 0 }] };
  assertArrayEqual(show([star('A name'), scale]).sort(), ['5 LY', 'A name'], 'Rings write their distance where there is room');
  assertEqual(scale.y, 9, 'At another point of the ring');
  const selected = star('Selected');
  const crowd = Array.from({ length: 40 }, (_, index) => star(`Other ${index}`, { x: 0.01 * index }));
  assert(show([...crowd, selected], { firstLabel: selected }).includes('Selected'), 'The selected star always has its name');
});

test('one set of rules decides how things look on all maps', () => {
  assertEqual(getPerspective(40, 40), 1, 'Stars have their own size in the middle of the map');
  assert(getPerspective(40, 25) > 1 && getPerspective(40, 60) < 1 && getPerspective(40, 0.1) < 5, 'Larger near the viewer, but never huge');
  assert(getTextPerspective(40, 25) < getPerspective(40, 25) && getTextPerspective(40, 60) > getPerspective(40, 60), 'Text changes less');
  assertArrayEqual([getCrowdShare(100), getCrowdShare(1e6)], [0, 1], 'More contrast where stars are crowded');

  const map = { zoom: 1, starCount: 100, mapSize: 560 };
  const getSize = changes => getStarRadius(6, getStarScale({ ...map, ...changes }));
  assert(getSize({ zoom: 4 }) === 2 * getSize({}), 'Stars grow slower than the map');
  assert(getSize({ starCount: 9000 }) < getSize({}) && getSize({ mapSize: 180 }) < getSize({}), 'Smaller where there is little room');

  assertEqual(getTextColor('#ffc074'), '#ffc074', 'Names have the color of their star');
  const dark = getTextColor('#6a4fc9');
  assert(dark !== '#6a4fc9' && parseInt(dark.slice(5), 16) > parseInt(dark.slice(1, 3), 16), 'Dark ones are lightened, but keep their hue');
  const names = getStarNames(applyFilters(catalogue, DEFAULT_FILTERS).stars);
  names.forEach(({ star, color }) => assertEqual(color, getTextColor(star.displayColor), 'So every name'));

  const { star, minorStar, connection, plane, scale } = TEXT_STYLES;
  assert(star.alpha > minorStar.alpha && [connection, plane, scale].every(({ alpha }) => alpha < minorStar.alpha), 'Everything else stays behind names');
  [SPACE, GLOBE, FLAT].forEach(projection => getGalacticDirectionLabels(projection, 20).forEach(label => {
    assertArrayEqual([label.size, label.alpha], [plane.size, plane.alpha], `Planes are written alike (${projection.name})`);
  }));
  assertEqual(getDistanceRingLabels(SPACE, 20)[0].size, scale.size, 'And so are scales');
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
