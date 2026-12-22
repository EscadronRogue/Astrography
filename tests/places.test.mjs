/** Seas, continents and gas clouds: where they are and how they are drawn. */
import { test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { createRandom, findStar, loadCatalogue, readJson, readText } from './support.mjs';
import { buildPlaces } from '../scripts/buildPlaces.mjs';
import { MAP_RADIUS, findPlaces, getKnownDensity } from '../scripts/findPlaces.mjs';
import { LOCAL_CLOUD } from '../src/features/clouds/cloudModel.js';
import { buildSightLines, getCloudLabels } from '../src/features/clouds/cloudOverlay.js';
import { createCloudMap } from '../src/features/clouds/cloudStars.js';
import {
  PLACE_TYPES, describePlace, getPlaceMap, getPlaceNumbers, getPlaceOfStar, getPlacePath, getPlacePoint, loadPlaces
} from '../src/features/places/placeData.js';
import { cutDashes, getPictureBorders, joinPieces, smoothLine } from '../src/features/places/placeBorders.js';
import { createPlaceCast, createPlaceFinder, getPlaceAreas } from '../src/features/places/placeLabels.js';
import {
  buildPlaceBodies, buildPlaceBorders, buildPlaceSkyBorders, buildSelectedPlace, getBodySkin, getPlaceLegend, getPlaceTitle, getView
} from '../src/features/places/placeLayer.js';
import { getPlaceInDirection, getReliefColor, getSkyRelief, getSlice, paintSky, paintSlice } from '../src/features/places/placeRelief.js';
import { createProjector } from '../src/render/engine/screenSpace.js';
import { buildSurface } from '../src/render/layers/volumeMesh.js';
import { FLAT } from '../src/render/projections/flat.js';
import { GLOBE } from '../src/render/projections/globe.js';
import { SPACE } from '../src/render/projections/space.js';
import { findAreaLine, findPatches } from '../src/render/text/areaLines.js';
import { AreaText } from '../src/render/text/areaText.js';
import { equatorialToCartesian } from '../src/shared/celestialFrame.js';
import { DUST_CLOUDS } from '../src/shared/constants.js';
import { createVolumeGrid, getBody, getBodyNumber, lookThrough } from '../src/shared/volumeGrid.js';
import * as THREE from '../src/vendor/three.js';

const stars = loadCatalogue();
const places = await loadPlaces();
const RANGE = { minDistance: 0, maxDistance: 20 };
const BOTH = { ...RANGE, showPlaces: true, showLand: true, showSeas: true, cutPlaces: false, placeHeight: 0, selectedPlace: null };
const LAND = { ...BOTH, showSeas: false };
const SEA = { ...BOTH, showLand: false };
const isWater = place => Boolean(PLACE_TYPES[place.type].isWater);
const getPlace = name => places.find(place => place.name === name);

test('the map of the seas and continents belongs to the current catalogue', async () => {
  assert(await buildPlaces() === readText('data/places.json'), 'Run "npm run data:preprocess"');
});

test('what is connected is one place, and parts lie inside of it', () => {
  const { numbers, size } = getPlaceMap();
  const bodies = places.filter(({ parent }) => parent === null);
  assertArrayEqual(bodies.map(({ name }) => name), [
    'Boötes Ocean', 'Sirius Continent', '61 Cygni Island', 'Gliese 440 Island', 'Groombridge 1618 Island', 'Gliese 752 Island'
  ], 'Bodies');
  const bodyOf = new Map(places.map(place => [place.number, getPlacePath(place).at(-1)]));
  const steps = [1, size, size * size];
  numbers.forEach((number, index) => {
    if (!number) return;
    steps.forEach(step => {
      const other = numbers[index + step];
      if (other) assertEqual(bodyOf.get(number).name, bodyOf.get(other).name, 'Two bodies never touch, so none is cut in two');
    });
  });
  bodies.forEach(body => {
    const own = getPlaceNumbers(body);
    const cells = new Set([...numbers.keys()].filter(index => own.has(numbers[index])));
    const [start] = cells;
    const queue = [start];
    cells.delete(start);
    while (queue.length) {
      const index = queue.pop();
      steps.flatMap(step => [index + step, index - step]).forEach(other => { if (cells.delete(other)) queue.push(other); });
    }
    assertEqual(cells.size, 0, `${body.name} is in one piece`);
  });
  places.filter(({ parent }) => parent).forEach(part => {
    const parent = getPlace(part.parent);
    assert(places.indexOf(parent) < places.indexOf(part) && part.share < parent.share, `${part.name} is a part of ${parent.name}`);
    assertEqual(PLACE_TYPES[part.type].isWater, PLACE_TYPES[parent.type].isWater, 'Water in water, land on land');
    const own = getPlaceNumbers(part);
    assert(numbers.filter(number => own.has(number)).length > 20, `${part.name} is a volume, not a point`);
  });
  places.filter(({ between }) => between).forEach(({ name, between, parent }) => {
    between.forEach(end => assert(getPlacePath(getPlace(end)).some(place => place.name === parent), `${name} joins parts of the same body`));
  });
});

test('seas are empty and continents are not', () => {
  const near = stars.filter(({ distance }) => distance <= MAP_RADIUS);
  const inWater = near.filter(star => getPlaceOfStar(star) && PLACE_TYPES[getPlaceOfStar(star).type].isWater);
  assertArrayEqual(inWater.map(star => star.Common_name_of_the_star), [], 'Stars in the water');
  [['Sirius A', 'Sirius Highlands'], ['Tau Ceti', 'Tau Ceti Highlands'], ['61 Cygni A', '61 Cygni Island']].forEach(([star, name]) => {
    const path = getPlacePath(getPlaceOfStar(findStar(stars, star))).map(place => place.name);
    assert(path.includes(name), `${star} lies in ${path}`);
  });
  assertEqual(getPlaceOfStar(findStar(stars, 'Vega')), null, 'Beyond the map');
  assertArrayEqual(getPlacePath(null), [], 'Nowhere');
  assertEqual(new Set(places.map(({ name }) => name)).size, places.length, 'Every name is there once');

  const deep = places.find(({ type }) => type === 'deep');
  const point = getPlacePoint(deep);
  const nearest = Math.min(...stars.map(({ truePosition: { x, y, z } }) => Math.hypot(x - point.x, y - point.y, z - point.z)));
  assertClose(nearest, deep.gap, 0.1, 'The loneliest point is as lonely as it says');
  assertEqual(places[getBodyNumber(getPlaceMap(), point.x, point.y, point.z) - 1].name, deep.name, 'And lies in the deep');
  places.forEach(place => assert(!/undefined|NaN/.test(describePlace(place)), place.name));
});

test('an empty bubble is water and a cluster is land', () => {
  const random = createRandom(4711);
  const hole = { x: 9, y: 4, z: -5 };
  const cluster = { x: -9, y: -5, z: 4 };
  const systems = [];
  while (systems.length < 1300) {
    const [x, y, z] = [0, 0, 0].map(() => random() * 100 - 50);
    const distance = Math.hypot(x, y, z);
    if (distance > 50 || random() > getKnownDensity(distance) / getKnownDensity(0)) continue;
    if (Math.hypot(x - hole.x, y - hole.y, z - hole.z) < 9) continue;
    systems.push({ name: `Alpha ${systems.length}`, x, y, z, distance, magnitude: 9 });
  }
  for (let index = 0; index < 25; index += 1) {
    const [x, y, z] = ['x', 'y', 'z'].map(axis => cluster[axis] + (random() - 0.5) * 8);
    systems.push({ name: `Member ${index}`, x, y, z, distance: Math.hypot(x, y, z), magnitude: index ? 5 : 1 });
  }
  const { places: found } = findPlaces(systems, ({ x }) => (x > 0 ? 'Leo' : 'Virgo'));
  const isAt = (place, { x, y, z }) => place.anchors.some(([a, b, c]) => Math.hypot(a - x, b - y, c - z) < 5);
  assert(found.some(place => PLACE_TYPES[place.type].isWater && place.systems === 0 && isAt(place, hole)), 'The bubble');
  const land = found.find(place => ['continent', 'island'].includes(place.type) && isAt(place, cluster));
  assert(land.name.startsWith('Member 0 '), 'The cluster, named after its brightest star');
  const mountain = found.find(({ type }) => type === 'mountain');
  assert(Math.hypot(mountain.point[0] - cluster.x, mountain.point[1] - cluster.y, mountain.point[2] - cluster.z) < 4, 'With its mountain');
  assert(mountain.share < land.share && found.some(({ name }) => name === mountain.parent), 'Which is a part of it');
});

test('bodies have a closed, smooth skin that looks outward', () => {
  const grid = createVolumeGrid(10, 0.5, (x, y, z) => (Math.hypot(x - 2, y, z + 1) < 5 ? 1 : 0));
  const { positions, normals, indices } = buildSurface(getBody(grid, new Set([1]), 2));
  const edges = new Map();
  let volume = 0;
  const get = (values, index) => [values[index * 3], values[index * 3 + 1], values[index * 3 + 2]];
  for (let index = 0; index < indices.length; index += 3) {
    const triangle = [indices[index], indices[index + 1], indices[index + 2]];
    triangle.forEach((from, corner) => {
      const to = triangle[(corner + 1) % 3];
      edges.set(`${from}-${to}`, (edges.get(`${from}-${to}`) ?? 0) + 1);
    });
    const [a, b, c] = triangle.map(point => get(positions, point).map(value => value * grid.cellSize - grid.radius));
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  edges.forEach((count, edge) => {
    const [from, to] = edge.split('-');
    assert(count === 1 && edges.get(`${to}-${from}`) === 1, 'Every edge belongs to two triangles that agree about the outside');
  });
  assertClose(volume, 4 / 3 * Math.PI * 125, 45, 'It holds what it should');
  for (let index = 0; index < positions.length / 3; index += 1) {
    const outward = get(positions, index).map((value, axis) => value * grid.cellSize - grid.radius - [2, 0, -1][axis]);
    const length = Math.hypot(...outward);
    assertClose(length, 5, 0.6, 'Radius');
    const cosine = get(normals, index).reduce((sum, value, axis) => sum + value * outward[axis] / length, 0);
    assert(cosine > 0.93, `No dents (${cosine})`);
  }
  assertEqual(buildSurface(getBody(grid, new Set([2]), 2)).indices.length, 0, 'A body that is not there');
});

test('on the sky, what is nearer covers what is behind it', () => {
  const grid = createVolumeGrid(10, 0.5, x => (x > 2 && x < 5 ? 1 : x > 6 ? 2 : 0));
  const look = (x, to = 10) => {
    const seen = [0, 0, 0];
    const covered = lookThrough(grid, { x: 0, y: 0, z: 0 }, { x, y: 0, z: 0 }, { from: 0, to, density: 0.2 }, (number, share) => { seen[number] += share; });
    return { covered, seen };
  };
  const { covered, seen } = look(1);
  assertClose(covered, 1 - Math.exp(-0.2 * 6.5), 0.08, 'The longer the way, the more is covered');
  assertClose(seen[1] + seen[2], covered, 1e-9, 'Everything belongs to one of them');
  assert(seen[1] > seen[2], 'The nearer one is stronger, although it is thinner');
  assertEqual(look(1, 5).seen[2], 0, 'Only as far as is shown');
  assertEqual(look(-1).covered, 0, 'Nothing in the other direction');
});

/** The place at a position in light-years from the Sun. */
const getPlaceAt = ([x, y, z]) => places[getBodyNumber(getPlaceMap(), x, y, z) - 1] ?? null;
/** Sight from the Sun as far as the maps show it. */
const VIEW = getView(BOTH);
const toDirection = (hours, degrees) => equatorialToCartesian(hours / 12 * Math.PI, degrees / 180 * Math.PI);

test('the sky shows one place in every direction, and calls it by its name', () => {
  assertEqual(places[getPlaceInDirection(VIEW, toDirection(3.4, -47)) - 1].name, 'Tau Ceti Highlands', 'A patch of the continent');
  // Another island than the highlands next to it, however close they look.
  assertEqual(getPlacePath(places[getPlaceInDirection(VIEW, toDirection(9.7, -65)) - 1]).at(-1).name, 'Gliese 440 Island', 'An island');
  assertEqual(places[getPlaceInDirection(VIEW, toDirection(10.2, 50)) - 1].name, 'Groombridge 1618 Island', 'A small island');

  // What is painted as water is called water, and what is painted as land is called land.
  const [width, height] = [96, 48];
  const relief = getSkyRelief(VIEW);
  const image = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  paintSky(image, relief, false, 1);
  let [same, other] = [0, 0];
  for (let index = 0; index < width * height; index += 1) {
    const number = getPlaceInDirection(VIEW, toDirection((index % width + 0.5) / width * 24, 90 - (Math.floor(index / width) + 0.5) / height * 180));
    const [red, green, blue, alpha] = image.data.slice(index * 4, index * 4 + 4);
    const painted = alpha < 255 ? null : blue > 1.8 * red ? 'water' : green > 1.2 * blue ? 'land' : 'coast';
    if (painted === 'coast') continue;
    const called = number ? (isWater(places[number - 1]) ? 'water' : 'land') : null;
    if (painted === called) same += 1;
    else other += 1;
  }
  assert(same / (same + other) > 0.95, `The picture and the names agree (${(same / (same + other) * 100).toFixed(1)} %)`);
});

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

test('the relief has the colors of an atlas', () => {
  const [deep, shallow, plain, green, peak] = [0.1, 0.6, 1, 1.5, 3].map(density => getReliefColor(Math.log(density)));
  const getLight = color => color[0] + color[1] + color[2];
  assert(deep[2] > 2 * deep[0] && getLight(shallow) > getLight(deep), 'Water is blue, and darker where it is deep');
  assert(green[1] > green[0] && green[1] > green[2], 'Lowlands are green');
  assert(peak[0] > peak[2] && getLight(peak) > getLight(green), 'Peaks are bright');
  assert(Math.max(...plain) - Math.min(...plain) < 15, 'Ordinary space has no color');

  const map = getPlaceMap();
  const slice = getSlice(map, 0);
  assert(Math.abs(slice.samples[Math.floor(slice.size / 2) * (slice.size + 1)] - map.densities[(22 * 45 + 22) * 45 + 22]) < 0.2, 'The middle is at the Sun');
  const width = 80;
  const paint = shown => {
    const image = { width, data: new Uint8ClampedArray(width * width * 4) };
    paintSlice(image, map, slice, { height: 0, origin: { x: 0, y: 0, z: 0 }, from: 0, to: 20, ...shown });
    return image.data;
  };
  const [sea, land, both] = [SEA, LAND, BOTH].map(({ showLand, showSeas }) => paint({ showLand, showSeas }));
  let [seaCount, landCount] = [0, 0];
  for (let index = 0; index < width * width; index += 1) {
    const [inSea, onLand] = [sea[index * 4 + 3] === 255, land[index * 4 + 3] === 255];
    assert(!(inSea && onLand), 'Either sea or land');
    assertEqual(both[index * 4 + 3] === 255, inSea || onLand, 'Both together');
    if (inSea) seaCount += 1;
    if (onLand) landCount += 1;
  }
  assert(seaCount > 300 && landCount > 300, `There is some of both (${seaCount}, ${landCount})`);
});

/** Solid bodies among the things that buildPlaceBodies() returns. */
const getSolids = group => group.children.filter(({ children }) => children.length === 2);

test('the 3D map shows solid land and seas, together or alone', () => {
  const bodies = places.filter(({ parent }) => parent === null);
  const landCount = bodies.filter(place => !isWater(place)).length;
  assertEqual(getSolids(buildPlaceBodies(BOTH, null)).length, bodies.length, 'Everything');
  assertEqual(getSolids(buildPlaceBodies(LAND, null)).length, landCount, 'All land');
  assertEqual(getSolids(buildPlaceBodies(SEA, null)).length, 1, 'One ocean');
  assertEqual(getSolids(buildPlaceBodies(SEA, getPlace('Boötes Ocean'))).length, 0, 'A selected body is not drawn twice');
  const group = buildPlaceBodies(LAND, null);
  const [continent] = getSolids(group);
  const [depth, skin] = continent.children;
  assert(depth.material.colorWrite === false && depth.material.depthWrite && depth.renderOrder < skin.renderOrder, 'Only the nearest side shows');

  // They are a background: drawn first, and then it is forgotten how near they are, so they hide no star.
  const eraser = group.children.at(-1);
  let cleared = 0;
  eraser.onAfterRender({ clearDepth: () => { cleared += 1; } });
  assert(cleared === 1 && eraser.material.depthWrite && !eraser.material.colorWrite, 'The depth is cleared');
  assert(skin.renderOrder < 0 && eraser.renderOrder > skin.renderOrder && eraser.renderOrder < 3, 'Before lines, stars and text');

  const colors = new Set();
  const { array } = skin.geometry.getAttribute('tint');
  for (let index = 0; index < array.length; index += 3) colors.add([...array.slice(index, index + 3)].map(value => value.toFixed(1)).join());
  const toKey = color => { const { r, g, b } = new THREE.Color(color); return [r, g, b].map(value => value.toFixed(1)).join(); };
  ['Tau Ceti Highlands', 'Sirius Highlands'].forEach(name => assert(colors.has(toKey(getPlace(name).color)), `${name} has its color`));
  bodies.forEach(body => {
    const parts = places.filter(({ parent, type }) => parent === body.name && !PLACE_TYPES[type].isNarrow && !PLACE_TYPES[type].isCore);
    assertEqual(new Set([body, ...parts].map(({ color }) => color)).size, parts.length + 1, `Parts of ${body.name} can be told apart`);
    [body, ...parts].forEach(({ name, color }) => {
      const { r, g, b } = new THREE.Color(color);
      assert(isWater(body) ? b > r && b > g : g > b && r > b, `${name} looks like ${isWater(body) ? 'water' : 'land'}`);
    });
  });

  const cut = getSolids(buildPlaceBodies({ ...LAND, cutPlaces: true, placeHeight: 4 }, null))[0].children[1].material.uniforms.cut.value;
  assertClose(cut, 4, 0.2, 'Nothing above the cut');
  const strait = places.find(({ type }) => type === 'strait');
  assert(buildSelectedPlace(strait, SEA).children[1].geometry.index.count > 300, 'A volume of its own');

  assertEqual(getPlaceLegend(FLAT, LAND).length, 1, 'The relief is explained');
  assertEqual(getPlaceLegend(SPACE, { ...LAND, cutPlaces: true }).length, 1, 'Also where bodies are cut open');
  assertEqual(getPlaceLegend(SPACE, LAND).length, 0, 'But not where it is not shown');
  assertEqual(getPlaceTitle('Struve Strait'), 'Boötes Ocean › Struve Strait', 'What a place belongs to');
  assertEqual(getPlaceTitle(null), null, 'No place');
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
      if (place && (isWater(place) ? filters.showSeas : filters.showLand)) return place;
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
  assertEqual(createPlaceFinder(FLAT, BOTH)({ canvas, camera: sky.camera }, 100 + point.x, 50 + point.y), 'Groombridge 1618 Island', 'On the sky');
});

test('every name lies on its place, in the middle of what one sees of it', () => {
  [SPACE, GLOBE, FLAT].forEach(projection => {
    const { text, view, camera, look, getNames } = createAreaView(projection, BOTH);
    look();
    assert(getNames().length >= 5, `Names on the ${projection.name} map: ${getNames()}`);
    assert(getNames().includes('Sirius Continent') && getNames().includes('Boötes Ocean'), `The large ones on the ${projection.name} map`);
    text.names.forEach(name => {
      const own = getPlaceNumbers(getPlace(name.area.key));
      const points = text.getScreenPoints(name, view, name.path.length);
      const inside = points.filter(({ x, y }) => own.has(getSeen(projection, BOTH, camera, x, y)?.number)).length;
      assert(inside / name.path.length > 0.8, `${name.area.key} stands on itself (${inside} of ${name.path.length}, ${projection.name})`);
      name.path.forEach(({ right, up, normal }) => {
        [right, up, normal].forEach(direction => assertClose(Math.hypot(...direction), 1, 1e-3, 'Length'));
        assertClose(right[0] * normal[0] + right[1] * normal[1] + right[2] * normal[2], 0, 1e-3, 'It lies on the surface');
      });
      const [first, last] = [points[0], points.at(-1)];
      assert(last.x > first.x - 5 || Math.abs(last.y - first.y) > 3 * Math.abs(last.x - first.x), `${name.area.key} is not upside down`);
    });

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
        while (room < 300 && own.has(getSeen(projection, BOTH, camera, middle.x + across[0] * room * side, middle.y + across[1] * room * side)?.number)) room += 4;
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
  // On the flat map the Tau Ceti Highlands are seen in more than one place.
  const { text, look } = createAreaView(FLAT, BOTH);
  look([20, 0, 10]);
  const get = () => text.names.filter(({ area, isWanted }) => isWanted && area.key === 'Tau Ceti Highlands').map(({ path }) => path[0].point.join());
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
  const all = [BOTH, { ...BOTH, cutPlaces: true, placeHeight: 3 }, { ...BOTH, selectedPlace: 'Struve Strait' }, SEA, { ...BOTH, showLand: false, showSeas: false }];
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
    [[12, 17, 48], [-45, 5, -20]].forEach(position => {
      const { look, getNames } = createAreaView(SPACE, { ...BOTH, selectedPlace: name });
      look(position);
      assert(getNames().includes(name), `${name} from ${position}`);
    });
  });
  const others = getPlaceAreas({ ...BOTH, selectedPlace: 'Perseus Sea' });
  assert(others.every(({ key, alpha }) => (key === 'Perseus Sea' ? alpha === 1 : alpha < 0.5)), 'All others step back');
});

test('where bodies are cut open, names lie on the face', () => {
  const cutOpen = { ...LAND, cutPlaces: true };
  const { text, look, getNames } = createAreaView(SPACE, cutOpen);
  look([12, 40, 48]);
  assert(getNames().includes('Sirius Continent') && getNames().includes('Mount Orion'), `Names from above: ${getNames()}`);
  text.getLetters().forEach(({ point }) => assert(point[1] < 0.6, 'Nothing is written on what was cut away'));
  text.names.filter(({ area }) => area.key === 'Mount Orion').forEach(({ path }) => path.forEach(({ point, normal }) => {
    assertClose(point[1], 0, 0.2, 'On the face');
    assertClose(normal[1], 1, 0.01, 'And level');
  }));
  const whole = createAreaView(SPACE, LAND);
  whole.look([12, 40, 48]);
  assert(!whole.getNames().some(name => PLACE_TYPES[getPlace(name).type].isCore), 'From outside there are no mountains');
});

test('borders between parts are dashed lines on the skin', () => {
  const line = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]];
  const smooth = smoothLine(line);
  assertArrayEqual([smooth[0], smooth.at(-1)].flat(), [0, 0, 2, 2], 'Lines end where they did');
  assert(Math.abs(smooth[2][0] - 1) < 0.2 && smooth.every(([x, y]) => Math.abs(x - y) < 0.4), 'Without the corners');
  const nodes = Array.from({ length: 7 }, (_, index) => [index]);
  const joined = joinPieces([[nodes[2], nodes[1]], [nodes[0], nodes[1]], [nodes[4], nodes[5]], [nodes[5], nodes[6]], [nodes[6], nodes[4]]]);
  assertArrayEqual(joined.map(({ length }) => length), [3, 4], 'One line and one ring');

  const dashes = cutDashes([[0, 0], [4, 0], [10, 0]], [1, 1]);
  const lengths = dashes.map(dash => dash.at(-1)[0] - dash[0][0]);
  assert(dashes.length >= 5 && dashes[0][0][0] === 0 && Math.abs(dashes.at(-1).at(-1)[0] - 10) < 1e-9, 'From end to end');
  lengths.forEach(length => assertClose(length, lengths[0], 1e-9, 'All dashes are equally long'));

  const seen = [1, 1, 2, 2, 0, 3, 1, 1, 2, 2, 0, 3];
  const borders = getPictureBorders(seen, { columns: 6, rows: 2 }, (number, other) => number + other === 3);
  assert(borders.length === 1 && borders[0].every(([column]) => column === 2), 'Only between parts of the same body');

  ['Boötes Ocean', 'Sirius Continent'].forEach(name => {
    const body = getPlace(name);
    const { borders: found, skin } = getBodySkin(body);
    assert(found.length > 0, `${name} has parts`);
    found.flat().forEach(point => {
      const place = skin.project(point, skin.getNormal(point), 2);
      assertClose(Math.hypot(...point.map((value, axis) => value - place.point[axis])), 0.18, 0.12, 'They lie on the skin');
    });
  });
  assertEqual(getBodySkin(getPlace('61 Cygni Island')).borders.length, 0, 'An island without parts has none');
  const count = filters => buildPlaceBorders(filters, null).children.reduce((sum, { geometry }) => sum + geometry.instanceCount, 0);
  assert(count(BOTH) > count(SEA) && count(SEA) > count(LAND) && count(LAND) > 0, 'Of all that is shown');
  assert(count({ ...LAND, cutPlaces: true }) > 0, 'Also where bodies are cut open');
  [GLOBE, FLAT].forEach(projection => assert(buildPlaceSkyBorders(projection, BOTH).geometry.instanceCount > 100, `On the ${projection.name}`));
});

test('gas clouds lie where the light of the stars says', () => {
  const cloudMap = createCloudMap(DUST_CLOUDS.map(({ name, file }) => ({ name, entries: readJson(file) })), stars);
  const { clouds, lines, grid } = cloudMap;
  assertEqual(clouds.length, DUST_CLOUDS.length, 'All clouds');
  assertEqual(clouds[0].name, LOCAL_CLOUD, 'The one around the Sun comes first');

  // Cells next to the Sun look so large that many lines only graze them.
  const GRAZED = 1;
  const count = { with: [0, 0], without: [0, 0] };
  lines.forEach(line => {
    const seen = new Map();
    for (let length = 0; length < Math.min(20, line.distance); length += 0.1) {
      const number = getBodyNumber(grid, line.direction.x * length, line.direction.y * length, line.direction.z * length);
      if (number) seen.set(number, (seen.get(number) ?? 0) + 0.1);
    }
    clouds.forEach(({ name, number, nearest }) => {
      if (!line.clouds.has(name) && line.distance <= nearest) return;
      const hasGas = line.clouds.has(name);
      const entry = count[hasGas ? 'with' : 'without'];
      entry[1] += 1;
      if ((seen.get(number) ?? 0) > (hasGas ? 0 : GRAZED)) entry[0] += 1;
    });
  });
  const [withGas, without] = [count.with, count.without].map(([seen, all]) => seen / all);
  assert(withGas > 0.88, `Stars with gas in front of them are behind the cloud (${(withGas * 100).toFixed(0)} %)`);
  assert(without < 0.02, `And others are not (${(without * 100).toFixed(1)} %)`);

  // Linsky, Redfield & Tilipman 2019: the cloud around the Sun covers about 45 % of the sky.
  const covered = cloudMap.layers.reduce((sums, layers, index) => {
    const weight = Math.cos((0.5 - (Math.floor(index / 120) + 0.5) / 60) * Math.PI);
    return [sums[0] + (layers.some(([number]) => number === 1) ? weight : 0), sums[1] + weight];
  }, [0, 0]);
  assertClose(covered[0] / covered[1], 0.45, 0.05, 'The local cloud');

  cloudMap.layers.forEach(layers => layers.forEach(([number, from, to]) => {
    assert(to > from && to <= 0.95 * Math.max(...lines.map(({ distance }) => distance)), 'Layers do not overlap');
    assert(number >= 1 && number <= clouds.length, 'A known cloud');
  }));
  assertEqual(getCloudLabels(SPACE, clouds, RANGE).length, clouds.length, 'Every cloud has a name on the map');
  assertEqual(getCloudLabels(FLAT, clouds.slice(0, 2), RANGE).length, 2, 'Only those that are selected');
  assert(buildSightLines(lines, clouds, RANGE).geometry.instanceCount > 1000, 'The lines of sight');
  assertEqual(buildSightLines(lines, [], RANGE), null, 'None without clouds');
});
