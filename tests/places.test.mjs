/** Seas, continents and gas clouds: where they are and how they are drawn. */
import { test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { PLACE_FILTERS, createRandom, findStar, loadCatalogue, readJson, readText } from './support.mjs';
import { buildPlaces } from '../scripts/buildPlaces.mjs';
import { MAP_RADIUS, findPlaces } from '../src/features/places/findPlaces.js';
import { LOCAL_CLOUD } from '../src/features/clouds/cloudModel.js';
import { buildSightLines, getCloudLabels } from '../src/features/clouds/cloudOverlay.js';
import { createCloudMap } from '../src/features/clouds/cloudStars.js';
import {
  PLACE_TYPES, ZONES, describePlace, getPlaceMap, getPlaceNumbers, getPlaceOfStar, getPlacePath, getPlacePoint, getZone, loadPlaces
} from '../src/features/places/placeData.js';
import { getPieces } from '../src/features/places/placeParts.js';
import { cutDashes, getPictureBorders, joinPieces, smoothLine } from '../src/features/places/placeBorders.js';
import {
  buildPlaceBodies, buildPlaceBorders, buildPlaceSkyBorders, buildSelectedPlace, getBodySkin, getPlaceCard, getPlaceLegend, getView,
  getPlaceOnSky, lookAround, lookAtSelected
} from '../src/features/places/placeLayer.js';
import { CHOSEN_SHARE, getReliefColor, getSkyRelief, getSlice, paintSky, paintSlice } from '../src/features/places/placeRelief.js';
import { buildSurface } from '../src/render/layers/volumeMesh.js';
import { FLAT } from '../src/render/projections/flat.js';
import { GLOBE } from '../src/render/projections/globe.js';
import { SPACE } from '../src/render/projections/space.js';
import { cartesianToDirection } from '../src/shared/celestialFrame.js';
import { DUST_CLOUDS } from '../src/shared/constants.js';
import { getKnownDensity } from '../src/shared/knownDensity.js';
import { getGenitive } from '../src/shared/latin.js';
import { createVolumeGrid, getBody, getBodyNumber, lookThrough } from '../src/shared/volumeGrid.js';
import * as THREE from '../src/vendor/three.js';

const stars = loadCatalogue();
const places = await loadPlaces();
const { BOTH, LAND, SEA, ALL, ALL_LAND, ALL_WATER } = PLACE_FILTERS;
const getZoneName = ({ type }) => PLACE_TYPES[type].zone;
const isWater = place => getZone(place).isWater;
const getPlace = name => places.find(place => place.name === name);

test('the map of the seas and continents belongs to the current catalogue', async () => {
  assert(await buildPlaces() === readText('data/places.json'), 'Run "npm run data:preprocess"');
});

test('what is connected is one place, and parts lie inside of it', () => {
  const { numbers, size } = getPlaceMap();
  const bodies = places.filter(({ parent }) => parent === null);
  assertArrayEqual(bodies.map(({ name }) => name), [
    'Oceanus Boötis', 'Terra Sirii', 'Insula 61 Cygni', 'Insula Gliese 440', 'Insula Groombridge 1618', 'Insula Gliese 752',
    'Vada Boötis', 'Ora Sirii'
  ], 'Bodies');
  const bodyOf = new Map(places.map(place => [place.number, getPlacePath(place).at(-1)]));
  const steps = [1, size, size * size];
  numbers.forEach((number, index) => {
    if (!number) return;
    steps.forEach(step => {
      const other = numbers[index + step];
      if (!other || getZoneName(bodyOf.get(number)) !== getZoneName(bodyOf.get(other))) return;
      assertEqual(bodyOf.get(number).name, bodyOf.get(other).name, 'Two bodies of a zone never touch, so none is cut in two');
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
    assertEqual(getZoneName(part), getZoneName(parent), 'Water in water, land on land');
    const own = getPlaceNumbers(part);
    assert(numbers.filter(number => own.has(number)).length > 20, `${part.name} is a volume, not a point`);
  });
  places.filter(({ between }) => between).forEach(({ name, between, parent }) => {
    between.forEach(end => assert(getPlacePath(getPlace(end)).some(place => place.name === parent), `${name} joins parts of the same body`));
  });
});

test('places have correct Latin names', () => {
  const constellations = [...new Set(stars.map(({ constellation }) => constellation).filter(Boolean))];
  assertEqual(constellations.length, 88, 'All constellations');
  // These two are genitives already, or look the same.
  const unchanged = constellations.filter(name => getGenitive(name) === name);
  assertArrayEqual(unchanged.sort(), ['Camelopardalis', 'Puppis'], 'Every other constellation has a genitive');
  const pairs = {
    Boötes: 'Boötis', 'Canes Venatici': 'Canum Venaticorum', Cetus: 'Ceti', 'Corona Borealis': 'Coronae Borealis', Crux: 'Crucis',
    Dorado: 'Doradus', Gemini: 'Geminorum', Pisces: 'Piscium', 'Ursa Major': 'Ursae Majoris', Vela: 'Velorum', Sirius: 'Sirii'
  };
  Object.entries(pairs).forEach(([name, genitive]) => assertEqual(getGenitive(name), genitive, name));
  assertEqual(getGenitive('Gliese 440'), 'Gliese 440', 'Catalogue names stay');
  DUST_CLOUDS.forEach(({ latin }) => assert(/^Nubes [A-Z]/.test(latin), latin));
  assertEqual(new Set(DUST_CLOUDS.map(({ latin }) => latin)).size, DUST_CLOUDS.length, 'Every cloud has its own name');
});

test('seas are empty and continents are not', () => {
  const near = stars.filter(({ distance }) => distance <= MAP_RADIUS);
  const inWater = near.filter(star => getPlaceOfStar(star) && getZoneName(getPlaceOfStar(star)) === 'sea');
  assertArrayEqual(inWater.map(star => star.Common_name_of_the_star), [], 'Stars in the water');
  [['Sirius A', 'Montes Sirii'], ['Tau Ceti', 'Montes Tau Ceti'], ['61 Cygni A', 'Insula 61 Cygni']].forEach(([star, name]) => {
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
  places.forEach(place => {
    const text = describePlace(place);
    assert(!/undefined|NaN/.test(text) && text.toLowerCase().startsWith(place.type), `${place.name}: ${text}`);
  });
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
    systems.push({ name: `Alpha ${systems.length}`, x, y, z, distance, space: 1 / getKnownDensity(distance), magnitude: 9 });
  }
  for (let index = 0; index < 25; index += 1) {
    const [x, y, z] = ['x', 'y', 'z'].map(axis => cluster[axis] + (random() - 0.5) * 8);
    systems.push({ name: `Member ${index}`, x, y, z, distance: Math.hypot(x, y, z), space: 1 / getKnownDensity(0), magnitude: index ? 5 : 1 });
  }
  const { places: found } = findPlaces({ systems, cellSize: 1, known: { x: 0, y: 0, z: 0, radius: 95 } }, ({ x }) => (x > 0 ? 'Leo' : 'Virgo'));
  const isAt = (place, { x, y, z }) => place.anchors.some(([a, b, c]) => Math.hypot(a - x, b - y, c - z) < 5);
  assert(found.some(place => isWater(place) && place.systems === 0 && isAt(place, hole)), 'The bubble');
  const land = found.find(place => ['continent', 'island'].includes(place.type) && isAt(place, cluster));
  assert(land.name.endsWith(' Member 0'), 'The cluster, named after its brightest star');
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

/** Sight from the Sun as far as the maps show it. */
const VIEW = getView(BOTH);
const toDirection = (hours, degrees) => ({ longitude: hours / 12 * Math.PI, latitude: degrees / 180 * Math.PI });

test('the sky shows one place in every direction, and calls it by its name', () => {
  assertEqual(places[getPlaceOnSky(BOTH, toDirection(3.4, -47)) - 1].name, 'Montes Tau Ceti', 'A patch of the continent');
  // Another island than the highlands next to it, however close they look.
  assertEqual(getPlacePath(places[getPlaceOnSky(BOTH, toDirection(9.7, -65)) - 1]).at(-1).name, 'Insula Gliese 440', 'An island');
  assertEqual(places[getPlaceOnSky(BOTH, toDirection(10.2, 50)) - 1].name, 'Insula Groombridge 1618', 'A small island');

  // What is painted as water is called water, and what is painted as land is called land.
  const [width, height] = [96, 48];
  const relief = getSkyRelief(VIEW);
  const image = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  paintSky(image, relief, false, 1);
  let [same, other] = [0, 0];
  for (let index = 0; index < width * height; index += 1) {
    const number = getPlaceOnSky(BOTH, toDirection((index % width + 0.5) / width * 24, 90 - (Math.floor(index / width) + 0.5) / height * 180));
    const [red, green, blue, alpha] = image.data.slice(index * 4, index * 4 + 4);
    const painted = alpha < 255 ? null : blue > 1.8 * red ? 'water' : green > 1.2 * blue ? 'land' : 'coast';
    if (painted === 'coast') continue;
    const called = number ? (isWater(places[number - 1]) ? 'water' : 'land') : null;
    if (painted === called) same += 1;
    else other += 1;
  }
  assert(same / (same + other) > 0.95, `The picture and the names agree (${(same / (same + other) * 100).toFixed(1)} %)`);
});

test('on the sky, parts of seas and continents do not fall into splinters', () => {
  [BOTH, ALL].forEach(filters => {
    const { seen, grid: { columns, rows } } = lookAround(filters);
    const pieces = getPieces(seen, columns, rows);
    const getPiecesOf = place => pieces.filter(([field]) => seen[field] === place.number);
    places.filter(({ type }) => PLACE_TYPES[type].isCore || PLACE_TYPES[type].isNarrow).forEach(place => {
      const own = getPiecesOf(place);
      assert(own.length === 1 || place.type === 'isthmus', `${place.name} is one area, not ${own.length}`);
      assert(own[0].length > 15, `${place.name} is large enough to be seen (${own[0].length})`);
    });
    const splinters = pieces.filter(piece => {
      const { body, number } = places[seen[piece[0]] - 1];
      const touchesBody = piece.some(field => [field - 1, field + 1, field - columns, field + columns]
        .some(next => seen[next] && seen[next] !== number && places[seen[next] - 1].body === body));
      return touchesBody && piece.length < 8;
    });
    assert(splinters.length < 3, `${splinters.length} splinters: ${splinters.map(([field]) => places[seen[field] - 1].name)}`);
  });
  // The deep is called after the constellation of its loneliest point, so it has to be there.
  const deep = places.find(({ type }) => type === 'deep');
  const direction = cartesianToDirection(...deep.point);
  assertEqual(places[getPlaceOnSky(BOTH, direction) - 1].name, deep.name, 'The loneliest point is a part of what one sees');
});

test('the average is the line between water and land', () => {
  const map = getPlaceMap();
  const { numbers, densities, levels, size, cellSize, radius } = map;
  let [inside, nameless, water, below] = [0, 0, 0, 0];
  numbers.forEach((number, index) => {
    const position = [Math.floor(index / size / size), Math.floor(index / size) % size, index % size].map(value => value * cellSize - radius);
    if (Math.hypot(...position) > MAP_RADIUS) return;
    inside += 1;
    if (densities[index] < 0) below += 1;
    if (!number) { nameless += 1; return; }
    const place = places[number - 1];
    const { from, to } = getZone(place);
    // Densities in the file are rounded to about 1 %.
    const density = Math.exp(densities[index]);
    assert(density > (levels[from] ?? 0) * 0.98 && density < (levels[to] ?? Infinity) * 1.02, `${place.name}: ${density}`);
    assert(isWater(place) ? density < 1.02 : density > 0.98, `${place.name} is ${isWater(place) ? 'water' : 'land'}`);
    if (isWater(place)) water += 1;
  });
  assert(nameless / inside < 0.01, `Hardly anything is left (${(nameless / inside * 100).toFixed(1)} %)`);
  assert(water / inside > 0.5, 'There is more water than land');
  assertEqual(ZONES.shelf.to, ZONES.coast.from, 'Shallow water ends where the coast begins');
  places.filter(({ type }) => type === 'shallows').forEach(({ name }) => (
    assert(['Mare', 'Sinus'].some(kind => getPlace(name.replace('Vadum', kind))), `${name} belongs to a sea`)
  ));
  places.filter(({ type }) => type === 'shore').forEach(({ name }) => (
    assert(['Montes', 'Insula'].some(kind => getPlace(name.replace('Litus', kind))), `${name} belongs to land`)
  ));

  // On the sky nothing stays dark, names and colors agree, and there is about as much water as in space.
  const view = getView(ALL);
  const [width, height] = [96, 48];
  const image = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  paintSky(image, getSkyRelief(view), false, 1);
  const count = { sea: 0, shelf: 0, coast: 0, land: 0 };
  let [same, unnamed, wet, sky] = [0, 0, 0, 0];
  for (let index = 0; index < width * height; index += 1) {
    const direction = toDirection((index % width + 0.5) / width * 24, 90 - (Math.floor(index / width) + 0.5) / height * 180);
    const number = getPlaceOnSky(ALL, direction);
    assertEqual(image.data[index * 4 + 3], 255, 'Every direction has a color');
    // Some tiny seas and islands have no name.
    if (!number) { unnamed += 1; continue; }
    const [red, , blue] = image.data.slice(index * 4, index * 4 + 3);
    const place = places[number - 1];
    count[getZoneName(place)] += 1;
    sky += Math.cos(direction.latitude);
    if (isWater(place)) wet += Math.cos(direction.latitude);
    if (isWater(place) === blue > red) same += 1;
  }
  Object.entries(count).forEach(([zone, number]) => assert(number > 0.05 * width * height, `${zone}: ${number}`));
  assert(unnamed / (width * height) < 0.005, `Nearly all have a name (${unnamed} do not)`);
  assert(same / (width * height) > 0.95, `Water is blue and land is not (${same} of ${width * height})`);
  assertClose(wet / sky, below / inside, 0.06, 'As much water as in space');
  [[ALL_WATER, true], [ALL_LAND, false]].forEach(([filters, wants]) => {
    const { seen } = lookAround(filters);
    assert(seen.some(number => number && getZoneName(places[number - 1]) === (wants ? 'shelf' : 'coast')), 'Each switch shows its half');
    assert(seen.every(number => !number || isWater(places[number - 1]) === wants), wants ? 'Only water' : 'Only land');
  });

  // In space they are one layer in one piece, also if only one half of it is shown.
  [[ALL, 0.6], [ALL_WATER, 0.6], [ALL_LAND, 0.6]].forEach(([filters, share]) => {
    const isLayer = ({ children }) => children[1].geometry.getAttribute('position').count;
    const names = places.filter(place => place.parent === null && !getZone(place).skin && getZone(place).settings.every(setting => filters[setting]));
    const solids = getSolids(buildPlaceBodies(filters, null));
    assertEqual(solids.length, names.length + 1, 'Every body, and one layer');
    const layer = solids.at(-1);
    assert(isLayer(layer) > 1000, 'With a form');
    const { index: { array: indices }, attributes: { position } } = layer.children[1].geometry;
    const roots = Uint32Array.from({ length: position.count }, (_, corner) => corner);
    const find = corner => { let root = corner; while (roots[root] !== root) root = roots[root] = roots[roots[root]]; return root; };
    for (let corner = 0; corner < indices.length; corner += 1) roots[find(indices[corner])] = find(indices[corner - corner % 3]);
    const sizes = new Map();
    roots.forEach((_, corner) => sizes.set(find(corner), (sizes.get(find(corner)) ?? 0) + 1));
    const [largest] = [...sizes.values()].sort((left, right) => right - left);
    assert(largest / position.count > share, `It is not torn (${[...sizes.values()]})`);
  });
  assert(getBodySkin(getPlace('Ora Sirii'), ALL).coasts.length > 0, 'A line where water meets land');
  assertEqual(getBodySkin(getPlace('Ora Sirii'), ALL_LAND).coasts.length, 0, 'None without water');
});

test('a selected place is lit up on the sky in its own color', () => {
  places.forEach(place => {
    const filters = { ...ALL, selectedPlace: place.name };
    const { seen } = lookAtSelected(filters);
    const lit = seen.filter(number => number === place.number).length;
    assert(lit > 10 && lit < seen.length, `${place.name} is seen somewhere (${lit})`);
  });
  const colors = ['Vadum Persei', 'Litus Tau Ceti', 'Fretum Struve'].map(name => {
    const relief = getSkyRelief(getView(ALL), getPlaceNumbers(getPlace(name)));
    const image = { width: relief.columns, height: relief.rows, data: new Uint8ClampedArray(relief.columns * relief.rows * 4) };
    paintSky(image, relief, true, 1);
    const best = relief.chosen.indexOf(Math.max(...relief.chosen));
    assert(relief.chosen[best] > CHOSEN_SHARE, name);
    return image.data.slice(best * 4, best * 4 + 3);
  });
  assert(colors[0][2] > colors[0][0] && colors[0][1] > 1.4 * colors[2][1], `Light blue (${colors[0]})`);
  assert(colors[1][0] > colors[1][2] && colors[1][1] > colors[1][2], `Sand and grass (${colors[1]})`);
  assert(colors[2][2] > 1.5 * colors[2][0], `Blue (${colors[2]})`);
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
    paintSlice(image, map, slice, { height: 0, from: 0, to: 20, ...shown });
    return image.data;
  };
  const [sea, land, both, water, ground, all] = [SEA, LAND, BOTH, ALL_WATER, ALL_LAND, ALL]
    .map(({ showLand, showSeas, showMargins }) => paint({ showLand, showSeas, showMargins }));
  let [seaCount, landCount, marginCount] = [0, 0, 0];
  for (let index = 0; index < width * width; index += 1) {
    const [inSea, onLand] = [sea[index * 4 + 3] === 255, land[index * 4 + 3] === 255];
    assert(!(inSea && onLand), 'Either sea or land');
    assertEqual(both[index * 4 + 3] === 255, inSea || onLand, 'Both together');
    const [isWet, isDry] = [water[index * 4 + 3] === 255, ground[index * 4 + 3] === 255];
    // Exactly at the average, a pixel can belong to both.
    if (inSea) assert(isWet && !isDry, 'The sea is water');
    if (onLand) assert(isDry && !isWet, 'The land is not');
    if (isWet || isDry) assertEqual(all[index * 4 + 3], 255, 'Everything together');
    if ((isWet || isDry) && !inSea && !onLand) marginCount += 1;
    if (inSea) seaCount += 1;
    if (onLand) landCount += 1;
  }
  assert(seaCount > 300 && landCount > 300 && marginCount > 300, `There is some of each (${seaCount}, ${landCount}, ${marginCount})`);
});

/** Solid bodies among the things that buildPlaceBodies() returns. */
const getSolids = group => group.children.filter(({ children }) => children.length === 2);

test('the 3D map shows solid land and seas, together or alone', () => {
  const bodies = places.filter(({ parent }) => parent === null);
  const landCount = bodies.filter(place => getZoneName(place) === 'land').length;
  assertEqual(getSolids(buildPlaceBodies(BOTH, null)).length, landCount + 1, 'Land and seas');
  assertEqual(getSolids(buildPlaceBodies(LAND, null)).length, landCount, 'All land');
  assertEqual(getSolids(buildPlaceBodies(SEA, null)).length, 1, 'One ocean');
  assertEqual(getSolids(buildPlaceBodies(SEA, getPlace('Oceanus Boötis'))).length, 0, 'A selected body is not drawn twice');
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
  ['Montes Tau Ceti', 'Montes Sirii'].forEach(name => assert(colors.has(toKey(getPlace(name).color)), `${name} has its color`));
  bodies.filter(body => !getZone(body).skin).forEach(body => {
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
  const { title, kind, rows } = getPlaceCard('Fretum Struve');
  assertArrayEqual([title, kind.split(',')[0], rows[0].text], ['Fretum Struve', 'Strait', 'Oceanus Boötis'], 'Its name, what it is, and what it belongs to');
  assertEqual(getPlaceCard(null), null, 'No place');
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

  ['Oceanus Boötis', 'Terra Sirii'].forEach(name => {
    const body = getPlace(name);
    const { borders: found, skin } = getBodySkin(body);
    assert(found.length > 0, `${name} has parts`);
    found.flat().forEach(point => {
      const place = skin.project(point, skin.getNormal(point), 2);
      assertClose(Math.hypot(...point.map((value, axis) => value - place.point[axis])), 0.18, 0.12, 'They lie on the skin');
    });
  });
  assertEqual(getBodySkin(getPlace('Insula 61 Cygni')).borders.length, 0, 'An island without parts has none');
  const count = filters => buildPlaceBorders(filters).children.reduce((sum, { geometry }) => sum + geometry.instanceCount, 0);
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
  assertEqual(getCloudLabels(SPACE, clouds, BOTH).length, clouds.length, 'Every cloud has a name on the map');
  assertEqual(getCloudLabels(FLAT, clouds.slice(0, 2), BOTH).length, 2, 'Only those that are selected');
  assert(buildSightLines(lines, clouds, BOTH).geometry.instanceCount > 1000, 'The lines of sight');
  assertEqual(buildSightLines(lines, [], BOTH), null, 'None without clouds');
});
