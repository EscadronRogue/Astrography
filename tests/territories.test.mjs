/** The space around each star: exact cells, and the same outer side of them on all maps. */
import { test } from 'node:test';
import { assert, assertClose, assertEqual } from './assertions.mjs';
import { PLACE_FILTERS, createRandom, findStar, loadCatalogue } from './support.mjs';
import { loadPlaces } from '../src/features/places/placeData.js';
import {
  buildTerritories, buildTerritoryBorders, buildTerritoryLines, createTerritoryFinder, describeTerritory, getTerritory, getTerritoryBody,
  getTerritoryLegend, paintTerritories, setTerritoryStars
} from '../src/features/territories/territoryLayer.js';
import { buildCell, getSystems } from '../src/features/territories/territoryModel.js';
import { createProjector } from '../src/render/engine/screenSpace.js';
import { FLAT } from '../src/render/projections/flat.js';
import { GLOBE } from '../src/render/projections/globe.js';
import { SPACE } from '../src/render/projections/space.js';
import { equatorialToCartesian } from '../src/shared/celestialFrame.js';
import { getViewpointPosition, setViewpointStar } from '../src/shared/viewpoint.js';
import * as THREE from '../src/vendor/three.js';

const stars = loadCatalogue();
const systems = getSystems(stars);
setTerritoryStars(stars);
const RANGE = { minDistance: 0, maxDistance: 20, territoryDistance: 15, territoryBySize: true, territoryOpacity: 0.6 };
const getDistance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** All points below lie within 40 LY of the Sun, so nothing farther away can be the closest. */
const near = systems.filter(({ position }) => Math.hypot(...position) < 50);
function getClosest([x, y, z]) {
  let best = null;
  let closest = Infinity;
  for (const system of near) {
    const [a, b, c] = system.position;
    const squared = (a - x) ** 2 + (b - y) ** 2 + (c - z) ** 2;
    if (squared < closest) [best, closest] = [system, squared];
  }
  return best;
}
const isInCell = ({ system, faces }, point) => faces.every(({ normal, offset }) => (
  normal.reduce((sum, value, axis) => sum + value * (point[axis] - system.position[axis]), 0) <= offset + 1e-9
));

test('every point belongs to the star it is closest to', () => {
  const cells = systems.filter(({ position }) => Math.hypot(...position) < 32).map(system => buildCell(system, systems));
  const random = createRandom(11);
  for (let index = 0; index < 1500; index += 1) {
    const point = [0, 0, 0].map(() => random() * 40 - 20);
    if (Math.hypot(...point) > 20) continue;
    const owners = cells.filter(cell => isInCell(cell, point));
    assertEqual(owners.map(({ system }) => system.name).join(), getClosest(point).name, `Owner of ${point}`);
  }

  // The volumes fit the number of stars, and neighbors agree about the face between them.
  const inside = cells.filter(({ system }) => Math.hypot(...system.position) < 20);
  assertClose(inside.reduce((sum, { volume }) => sum + volume, 0) / inside.length, 1 / 3.1e-3, 60, 'Mean volume');
  inside.forEach(({ system, faces }) => {
    assert(faces.length >= 4 && faces.every(({ other }) => other), `${system.name} is surrounded by others`);
    faces.forEach(({ other, offset }) => {
      assertClose(offset, getDistance(system.position, other.position) / 2, 1e-6, 'Halfway');
      const back = cells.find(cell => cell.system === other)?.faces.some(face => face.other === system);
      assert(back !== false, `${other.name} has the same border with ${system.name}`);
    });
  });
});

test('a cell among regular neighbors is a cube', () => {
  const grid = [-1, 0, 1].flatMap(x => [-1, 0, 1].flatMap(y => [-1, 0, 1].map(z => ({ name: `${x}${y}${z}`, position: [6 * x, 6 * y, 6 * z] }))));
  const { faces, volume } = buildCell(grid.find(({ name }) => name === '000'), grid);
  assertClose(volume, 216, 1e-6, 'Volume');
  assertEqual(faces.filter(({ points }) => points.length === 4).length, 6, 'Six sides');
});

test('stars outside of the shown range count', () => {
  const edge = systems.find(({ name }) => name === 'Delta Pavonis');
  const alone = buildCell(edge, systems.filter(({ position }) => Math.hypot(...position) <= 20));
  assert(alone.volume > 3 * buildCell(edge, systems).volume, 'Without them it would look much lonelier than it is');
  const { faces, shown } = getTerritoryBody(RANGE);
  assert(faces.every(({ cell }) => shown.has(cell.system) && Math.hypot(...cell.system.position) <= 15), 'Only shown stars have cells');
  assert(getTerritoryBody({ ...RANGE, maxDistance: 9 }).shown.size < shown.size, 'Never farther than the maps show');
});

test('the body is closed and its lines tell the cells apart', () => {
  const body = getTerritoryBody(RANGE);
  assert(body.lines.every(({ normals }) => normals.length === 2 || normals.length === 4), 'Two faces meet at every edge');
  body.lines.filter(({ isBorder }) => isBorder).slice(0, 80).forEach(({ start, end }) => {
    const middle = start.map((value, axis) => (value + end[axis]) / 2);
    const distances = systems.map(({ position }) => getDistance(position, middle)).sort((left, right) => left - right);
    assertClose(distances[0], distances[2], 1e-5, 'Three stars are equally close to a line');
  });
  const group = buildTerritories(body, RANGE);
  assertEqual(group.children.length, 3, 'Faces, lines, and the end of the background');
  assert(buildTerritories(getTerritoryBody({ ...RANGE, territoryDistance: 0.5, minDistance: 0.2 }), RANGE).children.length >= 1, 'Nothing to show');
});

const isShown = (body, { name }) => {
  body.names ??= new Set([...body.shown].map(system => system.name));
  return body.names.has(name);
};

/** The last of the shown stars whose space one crosses on the way outward. */
function walkOutward(direction, body) {
  const { x, y, z } = getViewpointPosition();
  let last = null;
  for (let distance = 0; distance < 26; distance += 0.05) {
    const system = getClosest([x + direction.x * distance, y + direction.y * distance, z + direction.z * distance]);
    if (isShown(body, system)) last = system;
  }
  return last;
}

/** How often one leaves the body in a direction. */
const countExits = ({ x, y, z }, { faces }) => faces.filter(({ normal, height, points }) => {
  const steepness = normal[0] * x + normal[1] * y + normal[2] * z;
  if (steepness <= 0 || height <= 0) return false;
  const hit = [x, y, z].map(value => value * height / steepness);
  return points.every((point, index) => {
    const next = points[(index + 1) % points.length];
    const [side, inner] = [next, hit].map(other => other.map((value, axis) => value - point[axis]));
    const across = [side[1] * inner[2] - side[2] * inner[1], side[2] * inner[0] - side[0] * inner[2], side[0] * inner[1] - side[1] * inner[0]];
    return across[0] * normal[0] + across[1] * normal[1] + across[2] * normal[2] > 0;
  });
}).length;

const WIDTH = 900;
const HEIGHT = 600;
const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: WIDTH, height: HEIGHT }) };

test('all maps show the same outer side, and the pointer finds its stars', () => {
  ['Sol', 'Sirius A'].forEach(name => {
    setViewpointStar(name === 'Sol' ? null : findStar(stars, name));
    const body = getTerritoryBody({ ...RANGE, territoryDistance: 13 });
    const camera = new THREE.OrthographicCamera(-100, 100, 100 / 1.5, -100 / 1.5, -100, 100);
    camera.position.set(0, 0, 10);
    camera.updateMatrixWorld();
    const project = createProjector(camera, WIDTH, HEIGHT);
    const find = createTerritoryFinder(FLAT, body);
    const random = createRandom(3);
    const directions = Array.from({ length: 500 }, () => {
      const [ra, dec] = [random() * 2 * Math.PI, Math.asin(random() * 1.96 - 0.98)];
      return { ra, dec, way: equatorialToCartesian(ra, dec) };
    });
    // Exactly at an edge of a face it can be none or two.
    const once = directions.filter(({ way }) => countExits(way, body) === 1).length;
    assert(once > 0.985 * directions.length, `The way outward leaves the body once (${once} of ${directions.length})`);
    const right = directions.slice(0, 150).filter(({ ra, dec, way }) => {
      const { x, y } = FLAT.toScene(FLAT.getSkyPoint(ra, dec));
      const point = {};
      project(x, y, 0, point);
      return find({ canvas, camera }, point.x, point.y) === walkOutward(way, body).star;
    }).length;
    // At a border a pixel of the picture can belong to either side.
    assert(right > 143, `Seen from ${name}, ${right} of 150 directions are right`);
  });
  setViewpointStar(null);

  const body = getTerritoryBody(RANGE);
  const camera = new THREE.PerspectiveCamera(50, WIDTH / HEIGHT, 0.1, 500);
  camera.position.set(12, 17, 48);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const find = createTerritoryFinder(SPACE, body);
  for (let index = 0; index < 25; index += 1) {
    const [left, top] = [300 + 60 * (index % 5), 180 + 50 * Math.floor(index / 5)];
    const way = new THREE.Vector3(left / WIDTH * 2 - 1, 1 - top / HEIGHT * 2, 0.5).unproject(camera).sub(camera.position).normalize();
    let expected = null;
    for (let distance = 15; distance < 90 && !expected; distance += 0.02) {
      const { x, y, z } = camera.position.clone().addScaledVector(way, distance);
      if (Math.hypot(x, y, z) < 30 && isShown(body, getClosest([x, y, z]))) expected = getClosest([x, y, z]).star;
    }
    assertEqual(find({ canvas, camera }, left, top), expected, `Cell at ${left}, ${top}`);
  }
  assertEqual(find({ canvas, camera }, 2, 2), null, 'Nothing beside it');
});

test('a selected star shows all of its space', () => {
  const sirius = findStar(stars, 'Sirius A');
  const body = getTerritoryBody(RANGE, sirius);
  assertEqual(body.selected.cell, getTerritory(sirius), 'Its cell');
  assertEqual(body.selected.faces.length, getTerritory(sirius).faces.length, 'With all sides');
  assertEqual(getTerritory(findStar(stars, 'Sirius B')), getTerritory(sirius), 'Stars of a system share it');
  const image = { data: new Uint8ClampedArray(1024 * 512 * 4) };
  paintTerritories({ paintImage: (size, paint) => paint(image) }, body, RANGE);
  const { ra, dec } = { ra: sirius.RA_in_radian, dec: sirius.DEC_in_radian };
  const getLight = (right, up) => {
    const index = Math.floor((0.5 - up / Math.PI) * 512) * 1024 + Math.floor((right / 2 / Math.PI % 1) * 1024);
    return image.data[index * 4] + image.data[index * 4 + 1] + image.data[index * 4 + 2];
  };
  assert(getLight(ra, dec) > 1.5 * getLight(ra + Math.PI, -dec), 'It is brighter than the others');
  [FLAT, GLOBE].forEach(projection => assert(buildTerritoryLines(projection, body).geometry.instanceCount > 20, 'It has an outline'));
  // The Sun is in the middle of its own space, so there is no outline of it on the sky.
  const own = getTerritoryBody(RANGE, findStar(stars, 'Sol'));
  assert(buildTerritoryLines(FLAT, own).geometry.instanceCount > 200, 'All cells are shown then');

  assert(/^\d+ cubic LY, \d\.\d times the average$/.test(describeTerritory(sirius)), describeTerritory(sirius));
  assert(/^[\d,]+ cubic LY$/.test(describeTerritory(stars.find(({ distance }) => distance > 60))), 'Not compared where stars are missing');
  assertEqual(getTerritoryLegend(RANGE).length, 1, 'The colors are explained');
  assertEqual(getTerritoryLegend({ ...RANGE, territoryBySize: false }).length, 0, 'Those of the stars are already');
});

test('on seas and continents the space of stars has borders', async () => {
  await loadPlaces();
  const body = getTerritoryBody({ ...RANGE, territoryDistance: 20 });
  const count = changes => buildTerritoryBorders(body, { ...PLACE_FILTERS.BOTH, ...changes }).children
    .reduce((sum, { geometry }) => sum + geometry.instanceCount, 0);
  const [all, land] = [count({}), count({ showSeas: false })];
  assert(all > land && land > 200, `On everything that is shown (${all}, ${land})`);
  assert(count({ cutPlaces: true, placeHeight: 0 }) > 200, 'And where bodies are cut open');
});
