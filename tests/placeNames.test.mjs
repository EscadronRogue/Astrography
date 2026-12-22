/** Names of the seas and continents: how they are written, that they stand on their places, and that they stay. */
import { test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { PLACE_FILTERS } from './support.mjs';
import { PLACE_TYPES, getPlaceMap, getPlaceNumbers, getPlacePath, getZone, loadPlaces } from '../src/features/places/placeData.js';
import { createPlaceCast, createPlaceFinder, getPlaceAreas } from '../src/features/places/placeLabels.js';
import { createProjector } from '../src/render/engine/screenSpace.js';
import { FLAT } from '../src/render/projections/flat.js';
import { GLOBE } from '../src/render/projections/globe.js';
import { SPACE } from '../src/render/projections/space.js';
import { findAreaLine, findPatches } from '../src/render/text/areaLines.js';
import { AreaText, getRowPath } from '../src/render/text/areaText.js';
import { getBodyNumber } from '../src/shared/volumeGrid.js';
import * as THREE from '../src/vendor/three.js';

const places = await loadPlaces();
const { BOTH, LAND, SEA, ALL, ALL_WATER } = PLACE_FILTERS;
const getPlace = name => places.find(place => place.name === name);
/** The place at a position in light-years from the Sun. */
const getPlaceAt = ([x, y, z]) => places[getBodyNumber(getPlaceMap(), x, y, z) - 1] ?? null;

const GRID = Object.freeze({ columns: 110, rows: 74, fieldSize: 10 });
/** The fields of a shape, given by whether a point belongs to it. */
const draw = isIn => Array.from({ length: GRID.columns * GRID.rows }, (_, field) => field)
  .filter(field => isIn(field % GRID.columns, Math.floor(field / GRID.columns)));
const TEXT = Object.freeze({ widths: [9, 5.5], rows: [1, 2], minSize: 9, maxSize: 30, maxSpread: 1.9 });

test('names run across the middle of an area, along its shape', () => {
  const shapes = {
    lying: [(x, y) => ((x - 55) / 40) ** 2 + ((y - 37) / 12) ** 2 < 1, 0],
    tilted: [(x, y) => (((x - 55) * 0.8 - (y - 37) * 0.6) / 40) ** 2 + (((x - 55) * 0.6 + (y - 37) * 0.8) / 10) ** 2 < 1, -36.9],
    round: [(x, y) => Math.hypot(x - 55, y - 37) < 20, 0],
    upright: [(x, y) => ((x - 55) / 6) ** 2 + ((y - 37) / 30) ** 2 < 1, -90]
  };
  Object.entries(shapes).forEach(([name, [isIn, direction]]) => {
    const [patch] = findPatches(draw(isIn), GRID);
    const { points, size, length } = findAreaLine(patch, GRID, TEXT);
    const [first, middle, last] = [points[0], points[points.length >> 1], points.at(-1)];
    assertClose(middle[0], 555, 15, `${name}: in the middle`);
    assertClose(middle[1], 375, 15, `${name}: in the middle`);
    assertClose(Math.atan2(last[1] - first[1], last[0] - first[0]) / Math.PI * 180, direction, 4, `${name}: along the shape`);
    assert(size > 20 && length > 250, `${name}: it fills the shape (${size}, ${length})`);
    points.forEach(([x, y]) => assert(isIn(Math.floor(x / 10), Math.floor(y / 10)), `${name}: it does not leave it`));
  });

  // A bow bends its name.
  const isBow = (x, y) => { const radius = Math.hypot(x - 55, y - 75); return radius > 42 && radius < 56 && y < 60; };
  const { points } = findAreaLine(findPatches(draw(isBow), GRID)[0], GRID, TEXT);
  const [first, middle, last] = [points[0], points[points.length >> 1], points.at(-1)];
  assert((first[1] + last[1]) / 2 - middle[1] > 25, 'It rises to the middle');
  points.forEach(([x, y]) => assert(isBow(Math.floor(x / 10), Math.floor(y / 10)), 'And stays inside'));

  const [small] = findPatches(draw((x, y) => Math.abs(x - 55) < 4 && Math.abs(y - 37) < 6), GRID);
  assertEqual(findAreaLine(small, GRID, TEXT).choice, 1, 'Two rows where there is no room for a long one');
  const [tiny] = findPatches(draw((x, y) => Math.abs(x - 55) < 2 && Math.abs(y - 37) < 2), GRID);
  assertEqual(findAreaLine(tiny, GRID, TEXT), null, 'Nothing where it would not fit');
});

test('connected fields are one patch', () => {
  const grid = { columns: 7, rows: 4 };
  const values = [...'1110011' + '1110011' + '1110000' + '0000001'].map(Number);
  const fields = values.flatMap((value, field) => (value ? [field] : []));
  assertArrayEqual(findPatches(fields, grid).map(({ length }) => length), [9, 4, 1], 'Largest first');
  assertEqual(findPatches(fields, grid, (from, to) => Math.abs(from - to) > 1).length, 6, 'Only those that are joined');
});

/** Cameras that look at a map like those of the app. */
const CAMERAS = {
  space: () => new THREE.PerspectiveCamera(50, 1.5, 0.1, 500),
  globe: () => new THREE.PerspectiveCamera(50, 1.5, 0.1, 1000),
  flat: () => new THREE.OrthographicCamera(-100, 100, 100 / 1.5, -100 / 1.5, -100, 100)
};
const START = { space: [12, 17, 48], globe: [80, 60, 230], flat: [0, 0, 10] };
const [WIDTH, HEIGHT] = [960, 640];

/** The names of places on a map, as they are seen from some position. */
function createAreaView(projection, filters) {
  const text = new AreaText(({ text: name, size }) => ({
    width: name.length * size * 0.6,
    height: size,
    getQuads: () => [...name].map((_, index) => ({ x: index * size * 0.6, y: -size / 2, width: size * 0.6, height: size, cell: [0, 0, 1, 1], alpha: 1 }))
  }));
  const change = shown => text.setAreas(getPlaceAreas(shown), createPlaceCast(projection, shown));
  change(filters);
  const camera = CAMERAS[projection.name]();
  const isFlat = projection.name === 'flat';
  let now = 0;
  const view = {};
  const look = (position = START[projection.name], { zoom = 1, step = 1000 } = {}) => {
    camera.position.set(...position);
    if (isFlat) Object.assign(camera, { zoom });
    else camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    now += step;
    Object.assign(view, {
      now, width: WIDTH, height: HEIGHT, camera, viewer: camera.position, isFlat, round: isFlat ? 200 : 0, reserved: [],
      viewKey: [...position, zoom].join(), project: createProjector(camera, WIDTH, HEIGHT)
    });
    return text.update(view);
  };
  const getNames = () => text.names.filter(({ isWanted }) => isWanted).map(({ area }) => area.key);
  return { text, view, camera, look, change, getNames };
}

/** Which place one sees at a point of the screen. */
function getSeen(projection, filters, camera, x, y) {
  const out = {};
  createPlaceCast(projection, filters)(camera, WIDTH, HEIGHT)(x, y, out, true);
  return places[out.number - 1] ?? null;
}

test('the pointer finds places', () => {
  const { camera, look } = createAreaView(SPACE, BOTH);
  look([0, 0, 60]);
  const canvas = { getBoundingClientRect: () => ({ left: 100, top: 50, width: WIDTH, height: HEIGHT }) };
  const expected = filters => {
    for (let z = 20; z > -20; z -= 0.1) {
      const place = getPlaceAt([0, 0, z]);
      if (place && getZone(place).settings.every(setting => filters[setting])) return place;
    }
    return null;
  };
  [LAND, SEA, BOTH].forEach(filters => {
    const found = createPlaceFinder(SPACE, filters)({ canvas, camera }, 100 + WIDTH / 2, 50 + HEIGHT / 2);
    assertEqual(getPlacePath(getPlace(found)).at(-1), getPlacePath(expected(filters)).at(-1), 'The nearest place');
  });
  assertEqual(createPlaceFinder(SPACE, LAND)({ canvas, camera }, 101, 51), null, 'Nothing beside the bodies');

  const sky = createAreaView(FLAT, BOTH);
  sky.look();
  const { x, y } = FLAT.toScene(FLAT.getSkyPoint(10.2 / 12 * Math.PI, 50 / 180 * Math.PI));
  const point = {};
  sky.view.project(x, y, 0, point);
  assertEqual(createPlaceFinder(FLAT, BOTH)({ canvas, camera: sky.camera }, 100 + point.x, 50 + point.y), 'Insula Groombridge 1618', 'On the sky');
});

test('every name lies on its place, in the middle of what one sees of it', () => {
  [SPACE, GLOBE, FLAT].flatMap(projection => [BOTH, ALL].map(filters => [projection, filters])).forEach(([projection, filters]) => {
    const { text, view, camera, look, getNames } = createAreaView(projection, filters);
    look();
    assert(getNames().length >= 5, `Names on the ${projection.name} map: ${getNames()}`);
    assert(getNames().includes('Terra Sirii'), `The continent on the ${projection.name} map`);
    // From this side of the globe one only sees its seas, which have names of their own.
    if (projection !== GLOBE) assert(getNames().includes('Oceanus Boötis'), `The ocean on the ${projection.name} map`);
    let onPlace = 0;
    text.names.forEach(name => {
      const own = getPlaceNumbers(getPlace(name.area.key));
      const points = text.getScreenPoints(name, view, name.path.length);
      const inside = points.filter(({ x, y }) => own.has(getSeen(projection, filters, camera, x, y)?.number)).length;
      // Narrow ones, like beaches, have little room for letters.
      assert(inside / name.path.length > 0.65, `${name.area.key} stands on itself (${inside} of ${name.path.length}, ${projection.name})`);
      onPlace += inside / name.path.length / text.names.length;
      name.path.forEach(({ right, up, normal }) => {
        [right, up, normal].forEach(direction => assertClose(Math.hypot(...direction), 1, 1e-3, 'Length'));
        assertClose(right[0] * normal[0] + right[1] * normal[1] + right[2] * normal[2], 0, 1e-3, 'It lies on the surface');
      });
      const [first, last] = [points[0], points.at(-1)];
      assert(last.x > first.x - 5 || Math.abs(last.y - first.y) > 3 * Math.abs(last.x - first.x), `${name.area.key} is not upside down`);
    });

    assert(onPlace > 0.93, `Names stand on their places (${onPlace.toFixed(2)})`);

    // As much is free on both sides of the middle of a name, across its direction.
    const large = text.names.filter(({ shownSize }) => shownSize > 18);
    const shifts = large.map(name => {
      const own = getPlaceNumbers(getPlace(name.area.key));
      const points = text.getScreenPoints(name, view, name.path.length);
      const [before, middle, after] = [-1, 0, 1].map(step => points[(points.length >> 1) + step]);
      const length = Math.hypot(after.x - before.x, after.y - before.y);
      const across = [-(after.y - before.y) / length, (after.x - before.x) / length];
      const [left, right] = [-1, 1].map(side => {
        let room = 0;
        while (room < 300 && own.has(getSeen(projection, filters, camera, middle.x + across[0] * room * side, middle.y + across[1] * room * side)?.number)) room += 4;
        return room;
      });
      return Math.abs(left - right) / (left + right);
    });
    const mean = shifts.reduce((sum, shift) => sum + shift, 0) / shifts.length;
    assert(mean < 0.45, `Names are in the middle on the ${projection.name} map (${mean.toFixed(2)})`);
  });
});

test('names stay while the map moves, and come to rest', () => {
  const describe = ({ names }) => names.filter(({ isWanted }) => isWanted).map(({ area, path }) => `${area.key} ${path[0].point.map(value => value.toFixed(3))}`);
  [
    [SPACE, step => [51 * Math.sin(step / 90), 17, 48 * Math.cos(step / 90)], 60],
    [GLOBE, step => [240 * Math.sin(step / 90), 60, 240 * Math.cos(step / 90)], 60],
    // Past the edge, where the map repeats itself.
    [FLAT, step => [((step * 1.5 + 100) % 200) - 100, 0, 10], 134]
  ].forEach(([projection, getPosition, steps]) => {
    const { text, look, getNames } = createAreaView(projection, BOTH);
    look(getPosition(0));
    let before = describe(text);
    let [sum, changes] = [0, 0];
    for (let step = 1; step <= steps; step += 1) {
      look(getPosition(step), { step: 100 });
      const now = describe(text);
      changes += now.filter(name => !before.includes(name)).length;
      sum += now.length;
      before = now;
    }
    assert(changes < 0.12 * sum, `Names keep their places on the ${projection.name} map: ${changes} changes of ${sum}`);
    assert(getNames().length >= 3, 'There are names everywhere');
    for (let frame = 0; frame < 5; frame += 1) look(getPosition(steps));
    const rest = describe(text).join();
    const { isBusy, hasChanged } = look(getPosition(steps));
    assert(!isBusy && !hasChanged && describe(text).join() === rest, 'Nothing changes while nothing moves');
  });
});

test('places in several patches keep all of their names', () => {
  // On the flat map the Montes Tau Ceti are seen in more than one place.
  const { text, look } = createAreaView(FLAT, BOTH);
  look([20, 0, 10]);
  const get = () => text.names.filter(({ area, isWanted }) => isWanted && area.key === 'Montes Tau Ceti').map(({ path }) => path[0].point.join());
  const before = get();
  assert(before.length > 1, `${before.length} names`);
  look([21, 0, 10]);
  look([22, 0, 10]);
  before.forEach(name => assert(get().includes(name), 'None of them is written anew'));
});

test('names stay when the flat map passes its edge', () => {
  const { text, look } = createAreaView(FLAT, BOTH);
  const get = () => text.names.filter(({ isWanted }) => isWanted).map(({ area, path }) => `${area.key} ${path[0].point.join()}`);
  look([99.5, 0, 10]);
  look([99.6, 0, 10]);
  const before = get();
  // The map starts over on its other side, a little farther on.
  look([-99.9, 0, 10]);
  const kept = before.filter(name => get().includes(name)).length;
  assert(before.length > 5 && kept >= before.length - 1, `${kept} of ${before.length} names stay`);
});

test('settings can change while names fade', () => {
  const all = [BOTH, ALL, { ...ALL_WATER, selectedPlace: 'Vada Boötis' }, { ...BOTH, cutPlaces: true, placeHeight: 3 }, { ...BOTH, selectedPlace: 'Fretum Struve' }, SEA, { ...BOTH, showLand: false, showSeas: false }];
  all.forEach(before => all.forEach(after => {
    const { text, view, look, change } = createAreaView(SPACE, before);
    look();
    look(START.space, { step: 100 });
    change(after);
    for (let frame = 0; frame < 4; frame += 1) {
      look(START.space, { step: 60 });
      text.getLetters().forEach(({ point, box }) => assert([...point, ...box].every(Number.isFinite), 'A letter is lost'));
    }
    text.finish(view);
    text.names.forEach(({ area, alpha }) => assert(text.areas.includes(area) && alpha === 1, 'Only names that are shown now are left'));
  }));
});

test('a selected place always has its name', () => {
  places.forEach(({ name }) => {
    [[SPACE, [12, 17, 48]], [SPACE, [-45, 5, -20]], [FLAT, START.flat]].forEach(([projection, position]) => {
      const { look, getNames } = createAreaView(projection, { ...ALL, selectedPlace: name });
      look(position);
      assert(getNames().includes(name), `${name} from ${position} on the ${projection.name} map`);
    });
  });
  const others = getPlaceAreas({ ...BOTH, selectedPlace: 'Mare Persei' });
  assert(others.every(({ key, alpha }) => (key === 'Mare Persei' ? alpha === 1 : alpha < 0.5)), 'All others step back');
});

test('where bodies are cut open, names lie on the face', () => {
  const cutOpen = { ...LAND, cutPlaces: true };
  const { text, look, getNames } = createAreaView(SPACE, cutOpen);
  look([12, 40, 48]);
  assert(getNames().includes('Terra Sirii') && getNames().includes('Mons Orionis'), `Names from above: ${getNames()}`);
  text.getLetters().forEach(({ point }) => assert(point[1] < 0.6, 'Nothing is written on what was cut away'));
  text.names.filter(({ area }) => area.key === 'Mons Orionis').forEach(({ path }) => path.forEach(({ point, normal }) => {
    assertClose(point[1], 0, 0.2, 'On the face');
    assertClose(normal[1], 1, 0.01, 'And level');
  }));
  const whole = createAreaView(SPACE, LAND);
  whole.look([12, 40, 48]);
  assert(!whole.getNames().some(name => PLACE_TYPES[getPlace(name).type].isCore), 'From outside there are no mountains');
});

test('rows of a name keep their letters apart where the surface bends', () => {
  // A line around a corner of a surface that turns by a right angle, with a row on its inner side.
  const bend = radius => Array.from({ length: 41 }, (_, index) => {
    const angle = Math.max(0, Math.min(Math.PI / 2, (index - 10) / 20 * Math.PI / 2));
    const straight = index < 10 ? (index - 10) / 4 : Math.max(0, index - 30) / 4;
    const right = [Math.cos(angle), Math.sin(angle), 0];
    return {
      point: [radius * Math.sin(angle) + right[0] * straight, radius * (1 - Math.cos(angle)) + right[1] * straight, 0],
      right, up: [-Math.sin(angle), Math.cos(angle), 0], normal: [0, 0, 1]
    };
  });
  const getLength = (a, b) => Math.hypot(...a.map((value, axis) => value - b[axis]));
  [[3, 0], [3, 1], [3, -2], [1, 2.5], [0.2, 1.5]].forEach(([radius, drop]) => {
    const { path, lengths, middle, length } = getRowPath(bend(radius), drop);
    assert(path.length > 1 && length > 0 && middle > 0 && middle < length, 'It has a length and a middle');
    path.slice(1).forEach(({ point, right }, index) => {
      const step = getLength(point, path[index].point);
      assert(Math.abs(lengths[index + 1] - lengths[index] - step) < 1e-9, 'Lengths are measured along the row itself');
      assert(right.reduce((sum, value, axis) => sum + value * (point[axis] - path[index].point[axis]), 0) > 0, 'It never turns back');
    });
  });
  const { path, length } = getRowPath(bend(0).slice(10, 31), 4);
  assert(path.length === 2 && length > 0, 'Where nothing is left of it, it goes on straight');
});
