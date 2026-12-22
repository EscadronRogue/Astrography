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
  PLACE_TYPES, describePlace, getPlaceMap, getPlaceOfStar, getPlacePoint, loadPlaces
} from '../src/features/places/placeData.js';
import { getPlaceLabels } from '../src/features/places/placeLayer.js';
import { buildSurface } from '../src/render/layers/volumeMesh.js';
import { FLAT } from '../src/render/projections/flat.js';
import { GLOBE } from '../src/render/projections/globe.js';
import { SPACE } from '../src/render/projections/space.js';
import { DUST_CLOUDS } from '../src/shared/constants.js';
import { createVolumeGrid, getBody, getBodyNumber, lookThrough } from '../src/shared/volumeGrid.js';

const stars = loadCatalogue();
const places = await loadPlaces();
const RANGE = { minDistance: 0, maxDistance: 20, showLandmarks: true };

test('the map of the seas and continents belongs to the current catalogue', async () => {
  assert(await buildPlaces() === readText('data/places.json'), 'Run "npm run data:preprocess"');
});

test('seas are empty and continents are not', () => {
  const near = stars.filter(({ distance }) => distance <= MAP_RADIUS);
  const inWater = near.filter(star => getPlaceOfStar(star) && PLACE_TYPES[getPlaceOfStar(star).type].isWater);
  assertArrayEqual(inWater.map(star => star.Common_name_of_the_star), [], 'Stars in the water');
  [['Sirius A', 'Sirius Continent'], ['Tau Ceti', 'Tau Ceti Continent'], ['61 Cygni A', '61 Cygni Land']].forEach(([star, place]) => {
    assertEqual(getPlaceOfStar(findStar(stars, star))?.name, place, 'A continent holds the star it is named after');
  });
  assertEqual(getPlaceOfStar(findStar(stars, 'Vega')), null, 'Beyond the map');
  assertEqual(new Set(places.map(({ name }) => name)).size, places.length, 'Every name is there once');

  const deep = places.find(({ type }) => type === 'deep');
  const point = getPlacePoint(deep);
  const nearest = Math.min(...stars.map(({ truePosition: { x, y, z } }) => Math.hypot(x - point.x, y - point.y, z - point.z)));
  assertClose(nearest, deep.gap, 0.1, 'The loneliest point is as lonely as it says');
  places.forEach(place => assert(describePlace(place).length > 10 && !describePlace(place).includes('undefined'), place.name));
});

test('an empty bubble is a sea and a cluster is a continent', () => {
  const random = createRandom(4711);
  const hole = { x: 9, y: 4, z: -5 };
  const cluster = { x: -9, y: -5, z: 4 };
  const systems = [];
  while (systems.length < 1300) {
    const [x, y, z] = [0, 0, 0].map(() => random() * 100 - 50);
    const distance = Math.hypot(x, y, z);
    if (distance > 50 || random() > getKnownDensity(distance) / getKnownDensity(0)) continue;
    if (Math.hypot(x - hole.x, y - hole.y, z - hole.z) < 9) continue;
    systems.push({ name: `Star ${systems.length}`, x, y, z, distance, magnitude: 9 });
  }
  for (let index = 0; index < 25; index += 1) {
    const [x, y, z] = ['x', 'y', 'z'].map(axis => cluster[axis] + (random() - 0.5) * 8);
    systems.push({ name: `Member ${index}`, x, y, z, distance: Math.hypot(x, y, z), magnitude: index ? 5 : 1 });
  }
  const { places: found } = findPlaces(systems, ({ x }) => (x > 0 ? 'Leo' : 'Virgo'));
  const isAt = (place, { x, y, z }) => place.anchors.some(([a, b, c]) => Math.hypot(a - x, b - y, c - z) < 5);
  const water = found.filter(({ type }) => ['ocean', 'sea', 'lake'].includes(type));
  assert(water.some(place => isAt(place, hole) && place.systems === 0 && place.name.startsWith('Leo')), 'The bubble');
  const land = found.find(({ type }) => type === 'continent' || type === 'land');
  assert(isAt(land, cluster) && land.name.startsWith('Member 0 '), 'The cluster, named after its brightest star');
  const mountain = found.find(({ type }) => type === 'mountain');
  assert(Math.hypot(mountain.point[0] - cluster.x, mountain.point[1] - cluster.y, mountain.point[2] - cluster.z) < 4, 'With its mountain');
});

test('bodies have a closed, smooth skin that looks outward', () => {
  const grid = createVolumeGrid(10, 0.5, (x, y, z) => (Math.hypot(x - 2, y, z + 1) < 5 ? 1 : 0));
  const { positions, normals, indices } = buildSurface(getBody(grid, 1, 2));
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
  assertEqual(buildSurface(getBody(grid, 2, 2)).indices.length, 0, 'A body that is not there');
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

test('names of places are inside of them on every map', () => {
  [SPACE, GLOBE, FLAT].forEach(projection => {
    const labels = getPlaceLabels(projection, RANGE);
    assertEqual(labels.length, places.length, `All places (${projection.name})`);
    assertEqual(getPlaceLabels(projection, { ...RANGE, showLandmarks: false }).length, 9, 'Without landmarks');
  });
  getPlaceLabels(SPACE, RANGE).filter(({ places: points }) => points).forEach((label, index) => {
    label.places.forEach(({ x, y, z }) => assertEqual(getBodyNumber(getPlaceMap(), x, y, z), index + 1, label.text));
  });
  assert(getPlaceLabels(SPACE, { ...RANGE, maxDistance: 5 }).length < 5, 'Only those in the shown range');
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
