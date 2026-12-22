/** The space around each star and of empires: exact cells, and the same regions on all maps. */
import { test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { PLACE_FILTERS, createRandom, findStar, loadCatalogue } from './support.mjs';
import { drawTerritories, getStarStrength, getTerritoryLegend } from '../src/features/filters/pipeline/drawTerritories.js';
import { loadPlaces } from '../src/features/places/placeData.js';
import {
  POLITICAL_COLORS, describeTerritory, getCell, getNeighbors, getSystemByName, getSystemOf, getTerritory, setTerritoryStars
} from '../src/features/territories/territoryData.js';
import { buildCell, getSystems, shrinkCell } from '../src/features/territories/territoryModel.js';
import { createTerritoryCast, createTerritoryFinder, getEmpireMarks, getTerritoryAreas } from '../src/features/territories/territoryNames.js';
import { getRegionBody, getRegionSlice, getTerritoryRegions } from '../src/features/territories/territoryRegions.js';
import { buildRegionLines, getFaceOnSky, isSelectedOnSky, paintRegions } from '../src/features/territories/territorySky.js';
import { buildGlassCell, buildGroundBorders, buildRegions } from '../src/features/territories/territorySpace.js';
import { createProjector } from '../src/render/engine/screenSpace.js';
import { FLAT } from '../src/render/projections/flat.js';
import { GLOBE } from '../src/render/projections/globe.js';
import { SPACE } from '../src/render/projections/space.js';
import { AreaText } from '../src/render/text/areaText.js';
import { cartesianToEquatorial, equatorialToCartesian } from '../src/shared/celestialFrame.js';
import { getViewpointPosition, setViewpointStar } from '../src/shared/viewpoint.js';
import * as THREE from '../src/vendor/three.js';

const stars = loadCatalogue();
const systems = getSystems(stars);
setTerritoryStars(stars);
const ALL = {
  minDistance: 0, maxDistance: 20, showTerritories: true, territoryView: 'map', territoryDistance: 15, territoryColor: 'political',
  territoryGap: 0, territoryHeight: 0, territoryOpacity: 0.6, showEmpires: true, empireOpacity: 0.65
};
const EMPIRES = [
  { id: 'a', name: 'Sirian League', color: '#4576a6', emblem: { constellation: 'Leo' }, systems: ['Sirius', 'Procyon', "Luyten's Star", 'Ross 614', 'DX Cancri'] },
  { id: 'b', name: 'Sol', color: '#a8514c', emblem: { constellation: 'Lyr' }, systems: ['Sol', 'Alpha Centauri', "Barnard's Star"] }
];
const getRegions = (changes = {}, { empires = [], star = null } = {}) => getTerritoryRegions({ ...ALL, ...changes }, empires, star);
const GRAY = () => ({ r: 0.5, g: 0.5, b: 0.5 });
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
  const { regions } = getRegions();
  assert(regions.length > 40 && regions.every(region => Math.hypot(...region.systems[0].position) <= 15), 'Only shown stars have regions');
  assert(getRegions({ maxDistance: 9 }).regions.length < regions.length, 'Never farther than the maps show');
  assertEqual(getRegions({ showTerritories: false }), null, 'Nothing without a reason');
});

test('neighbors never have the same color, and keep theirs when more are shown', () => {
  const few = new Map(getRegions({ territoryDistance: 10 }).regions.map(({ name, color }) => [name, color]));
  const { regions, regionOf } = getRegions({ territoryDistance: 20 });
  regions.forEach(({ name, color, systems: [system] }) => {
    assert(POLITICAL_COLORS.includes(color), color);
    getNeighbors(system).filter(other => regionOf.has(other)).forEach(other => assert(regionOf.get(other).color !== color, `${name} and ${other.name}`));
    if (few.has(name)) assertEqual(color, few.get(name), `${name} keeps its color`);
  });
});

test('the space of an empire is that of all its stars, without borders inside', () => {
  const territories = getRegions({ showTerritories: false }, { empires: EMPIRES });
  assertArrayEqual(territories.regions.map(({ name }) => name), ['Sirian League', 'Sol'], 'Nothing else is shown');
  const { faces, lines } = getRegionBody(territories);
  faces.forEach(({ region, other }) => assert(territories.regionOf.get(other) !== region, 'No face between two stars of an empire'));
  // The faces around it hold as much as its cells together.
  territories.regions.forEach(region => {
    const inside = region.systems.reduce((sum, system) => sum + getCell(system).volume, 0);
    const all = getRegionBody({ ...territories, regions: [region], regionOf: new Map(region.systems.map(system => [system, region])), bodies: new Map() }).faces;
    const outside = all.reduce((sum, { points, normal, height }) => {
      const area = points.slice(2).reduce((total, point, index) => {
        const [a, b] = [points[index + 1], point].map(corner => corner.map((value, axis) => value - points[0][axis]));
        return total + ((a[1] * b[2] - a[2] * b[1]) * normal[0] + (a[2] * b[0] - a[0] * b[2]) * normal[1] + (a[0] * b[1] - a[1] * b[0]) * normal[2]) / 2;
      }, 0);
      return sum + area * height / 3;
    }, 0);
    assertClose(outside, inside, 0.01 * inside, `Volume of ${region.name}`);
  });
  assert(lines.some(({ isSeam }) => isSeam) && lines.some(({ isSeam }) => !isSeam), 'Lines inside are told apart');

  const both = getRegions({}, { empires: EMPIRES });
  assertEqual(both.regions.filter(({ name }) => name === 'Sirius').length, 0, 'A star of an empire has no country of its own');
  assertEqual(getRegions({ showEmpires: false }, { empires: EMPIRES }).regions.filter(({ empire }) => empire).length, 0, 'Empires can be hidden');
});

test('another emblem is on the maps at once', () => {
  const change = emblem => EMPIRES.map(empire => (empire.id === 'a' ? { ...empire, emblem } : { ...empire }));
  const text = new AreaText(({ text: name, size }) => ({
    width: name.length * size * 0.6, height: size,
    getQuads: () => [...name].map((_, index) => ({ x: index * size * 0.6, y: -size / 2, width: size * 0.6, height: size, cell: [0, 0, 1, 1], alpha: 1 }))
  }));
  const camera = createCamera(GLOBE);
  const project = createProjector(camera, WIDTH, HEIGHT);
  // The view stays the same, so the name and the place of its emblem stay as well.
  const choices = [{ constellation: 'Leo', style: 'symbol' }, { constellation: 'Cyg', style: 'symbol' }, { constellation: 'Cyg', style: 'both' }, { picture: 'data:image/png;base64,AAAA' }];
  choices.forEach((emblem, index) => {
    const territories = getRegions({ showTerritories: false }, { empires: change(emblem) });
    assertEqual(territories.regions.find(({ name }) => name === 'Sirian League').empire.emblem, emblem, 'The regions know it');
    assertEqual(getEmpireMarks(territories, FLAT).find(({ empire }) => empire.id === 'a').empire.emblem, emblem, 'And the signs on seas and continents');
    text.setAreas(getTerritoryAreas(territories), createTerritoryCast(GLOBE, territories, getRegionBody(territories)));
    text.update({ now: 1000 * (index + 1), width: WIDTH, height: HEIGHT, camera, viewer: camera.position, isFlat: false, round: 0, reserved: [], viewKey: 'a', project });
    const drawn = text.getEmblems().filter(({ empire }) => empire.id === 'a');
    assert(drawn.length > 0 && drawn.every(({ empire }) => empire.emblem === emblem), 'It is the one that is drawn');
  });
});

test('gaps make cells smaller, and a slice is flat', () => {
  const cell = getCell(getSystemByName('Procyon'));
  const isOwn = other => other?.name === 'Sirius';
  [() => false, isOwn].forEach(isSameRegion => shrinkCell(cell, isSameRegion, 0.3).forEach(({ points, other, offset }) => {
    const before = cell.faces.find(face => face.other === other);
    assertClose(offset, before.offset * (isSameRegion(other) ? 1 : 0.7), 1e-9, 'Only borders with others move');
    points.forEach(point => assert(isInCell(cell, point.map(value => value)), 'It stays inside'));
  }));

  const territories = getRegions({ territoryDistance: 20 }, { empires: EMPIRES });
  const { faces, seen, systems: cut } = getRegionSlice(territories, 3);
  assert(faces.length > 20 && cut.size === faces.length && seen.length === 2 * faces.length, 'It can be seen from above and below');
  faces.forEach(({ points, cell: { system } }) => {
    const middle = [0, 1, 2].map(axis => points.reduce((sum, point) => sum + point[axis], 0) / points.length);
    assertClose(middle[1], 3, 1e-6, 'At its height');
    assertEqual(getClosest(middle).name, system.name, 'Cut through the right cell');
  });
});

/** The last of the shown regions whose space one crosses on the way outward, without the cell around the viewpoint. */
function walkOutward(direction, { regionOf }, isWanted = () => true) {
  const { x, y, z } = getViewpointPosition();
  const own = getClosest([x, y, z]).name;
  let last = null;
  for (let distance = 0; distance < 28; distance += 0.1) {
    const { name } = getClosest([x + direction.x * distance, y + direction.y * distance, z + direction.z * distance]);
    const system = getSystemByName(name);
    if (name !== own && regionOf.has(system) && isWanted(system)) last = regionOf.get(system);
  }
  return last;
}

test('the sky maps show what lies farthest out in every direction', () => {
  // Two empires far behind others, with nothing in between.
  const far = [{ ...EMPIRES[0], id: 'c', name: 'Far south', systems: ['2MASS J1540-5101', 'WISE 1639-6847'] }, { ...EMPIRES[1], id: 'd', name: 'Far west', systems: ['Gliese 229'] }];
  const alone = { showTerritories: false };
  [
    ['Sol', {}, EMPIRES], ['Sirius A', {}, EMPIRES], ['Sol', alone, EMPIRES], ['Sol', alone, [...EMPIRES, ...far]], ['Sol', alone, [...far, ...EMPIRES]]
  ].forEach(([name, changes, empires]) => {
    setViewpointStar(name === 'Sol' ? null : findStar(stars, name));
    const territories = getRegions({ ...changes, territoryDistance: 13 }, { empires });
    const random = createRandom(3);
    const isRight = ({ ra, dec }) => (getFaceOnSky(territories, { ra, dec })?.region ?? null) === walkOutward(equatorialToCartesian(ra, dec), territories);
    const right = Array.from({ length: 100 }, () => ({ ra: random() * 2 * Math.PI, dec: Math.asin(random() * 1.96 - 0.98) })).filter(isRight).length;
    // At a border a pixel of the picture can belong to either side.
    assert(right > 94, `Seen from ${name}, ${right} of 100 directions are right`);
    if (empires !== EMPIRES) {
      const { ra, dec } = cartesianToEquatorial(...getSystemByName('Gliese 229').position);
      const around = Array.from({ length: 40 }, () => ({ ra: ra + (random() - 0.5) * 0.3, dec: dec + (random() - 0.5) * 0.3 }));
      const isNear = system => system.name !== 'Gliese 229';
      const hiding = around.filter(at => walkOutward(equatorialToCartesian(at.ra, at.dec), territories, isNear)).filter(at => walkOutward(equatorialToCartesian(at.ra, at.dec), territories)?.name === 'Far west');
      assert(hiding.length > 15, `The far empire lies behind another one in ${hiding.length} directions`);
      assert(hiding.filter(isRight).length > 0.9 * hiding.length, 'And is the one that is shown');
    }
    [FLAT, GLOBE].forEach(projection => assert(buildRegionLines(projection, territories).geometry.instanceCount > 50, 'With borders'));
  });
  setViewpointStar(null);
});

const [WIDTH, HEIGHT] = [900, 600];
const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: WIDTH, height: HEIGHT }) };
function createCamera(projection) {
  const camera = projection === FLAT
    ? new THREE.OrthographicCamera(-100, 100, 100 / 1.5, -100 / 1.5, -100, 100)
    : new THREE.PerspectiveCamera(50, WIDTH / HEIGHT, 0.1, 1000);
  camera.position.set(...(projection === FLAT ? [0, 0, 10] : projection === GLOBE ? [80, 60, 230] : [12, 17, 48]));
  if (projection !== FLAT) camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

test('the pointer finds whose space it is on', () => {
  const territories = getRegions();
  const body = getRegionBody(territories);
  const camera = createCamera(SPACE);
  const find = createTerritoryFinder(SPACE, territories, body);
  for (let index = 0; index < 25; index += 1) {
    const [left, top] = [300 + 60 * (index % 5), 180 + 50 * Math.floor(index / 5)];
    const way = new THREE.Vector3(left / WIDTH * 2 - 1, 1 - top / HEIGHT * 2, 0.5).unproject(camera).sub(camera.position).normalize();
    let expected = null;
    for (let distance = 15; distance < 90 && !expected; distance += 0.02) {
      const { x, y, z } = camera.position.clone().addScaledVector(way, distance);
      const system = Math.hypot(x, y, z) < 30 ? getSystemByName(getClosest([x, y, z]).name) : null;
      if (territories.regionOf.has(system)) expected = system;
    }
    assertEqual(find({ canvas, camera }, left, top)?.name ?? null, expected?.name ?? null, `Cell at ${left}, ${top}`);
  }
  assertEqual(find({ canvas, camera }, 2, 2), null, 'Nothing beside it');
});

test('names and emblems stand on the region they belong to', () => {
  const text = () => new AreaText(({ text: name, size }) => ({
    width: name.length * size * 0.6, height: size,
    getQuads: () => [...name].map((_, index) => ({ x: index * size * 0.6, y: -size / 2, width: size * 0.6, height: size, cell: [0, 0, 1, 1], alpha: 1 }))
  }));
  [SPACE, GLOBE, FLAT].forEach(projection => {
    const territories = getRegions({}, { empires: EMPIRES });
    const createCast = createTerritoryCast(projection, territories, getRegionBody(territories));
    const camera = createCamera(projection);
    const areas = text();
    areas.setAreas(getTerritoryAreas(territories), createCast);
    const isFlat = projection === FLAT;
    const project = createProjector(camera, WIDTH, HEIGHT);
    areas.update({ now: 1000, width: WIDTH, height: HEIGHT, camera, viewer: camera.position, isFlat, round: isFlat ? 200 : 0, reserved: [], viewKey: 'a', project });
    assert(areas.names.length >= 5, `${areas.names.length} names on the ${projection.name} map`);
    const cast = createCast(camera, WIDTH, HEIGHT);
    const out = {};
    const isOn = (point, numbers) => { project(...point, out); cast(out.x, out.y, out, false); return numbers.has(out.number); };
    areas.names.forEach(({ area, path }) => {
      const share = path.filter(({ point }) => isOn(point, area.numbers)).length / path.length;
      assert(share > 0.65, `${area.key} stands on its region (${share.toFixed(2)}, ${projection.name})`);
    });
    const emblems = areas.getEmblems();
    assert(emblems.length >= 1, `An emblem on the ${projection.name} map`);
    emblems.forEach(({ empire, net: { points, size } }) => {
      const { number } = territories.regions.find(region => region.empire === empire);
      assertEqual(points.length, size * size, 'A full net');
      assert(points.every(point => point.every(Number.isFinite)), 'Without holes');
      const middle = points[points.length >> 1];
      assert(isOn(middle, new Set([number])), `The emblem of ${empire.name} is on its territory`);
      // It is bent like the ground below it.
      if (projection === GLOBE) points.forEach(point => assertClose(Math.hypot(...point), 100, 1.5, 'On the globe'));
    });
  });
});

test('emblems are there on small screens too, and names keep a readable size while zooming', () => {
  const [width, height] = [364, 523];
  const territories = getRegions({ showTerritories: false }, { empires: EMPIRES });
  const text = new AreaText(({ text: name, size }) => ({
    width: name.length * size * 0.6, height: size,
    getQuads: () => [...name].map((_, index) => ({ x: index * size * 0.6, y: -size / 2, width: size * 0.6, height: size, cell: [0, 0, 1, 1], alpha: 1 }))
  }));
  const createCast = createTerritoryCast(SPACE, territories, getRegionBody(territories));
  text.setAreas(getTerritoryAreas(territories), createCast);
  const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 1000);
  let round = 0;
  const look = (distance, turn) => {
    round += 1;
    camera.position.set(Math.sin(turn), 0.35, Math.cos(turn)).multiplyScalar(distance);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const project = createProjector(camera, width, height);
    const view = { now: 1000 * round, width, height, camera, viewer: camera.position, isFlat: false, round: 0, reserved: [], viewKey: `${round}`, project };
    text.update(view);
    return { view, names: text.names.filter(({ isWanted }) => isWanted), cast: createCast(camera, width, height) };
  };
  const { names } = look(70, 0.3);
  assert(names.some(({ letters }) => letters.length) && names.some(({ emblem }) => emblem), 'A name and an emblem without zooming in');

  let count = 0;
  // In and out again, while the map turns.
  [70, 55, 42, 32, 25, 32, 42, 55, 70, 90, 120, 90, 70].forEach((distance, index) => {
    const { view, names: shown, cast } = look(distance, 0.3 + 0.25 * index);
    shown.forEach(({ area, letters, emblem }) => {
      if (letters.length) {
        const { point, up, box } = letters[0];
        const [low, high] = [{}, {}];
        view.project(...point, low);
        view.project(...point.map((value, axis) => value + up[axis] * box[3]), high);
        const size = Math.hypot(high.x - low.x, high.y - low.y);
        // Letters on a surface that is seen from the side look lower.
        assert(size > 3 && size < 1.5 * 1.45 * area.maxSize, `Letters of ${size.toFixed(0)} pixels at a distance of ${distance}`);
      }
      letters.forEach(({ point, box }, index) => letters.slice(0, index).forEach(other => (
        assert(Math.hypot(...point.map((value, axis) => value - other.point[axis])) > 0.5 * box[2], 'No letter lies on another one')
      )));
      if (!emblem) return;
      count += 1;
      const middle = {};
      const seen = {};
      view.project(...emblem.points[emblem.points.length >> 1], middle);
      cast(middle.x, middle.y, seen, true);
      assert(area.numbers.has(seen.number), 'An emblem stands on its territory');
      assert(text.isEmblemSeen(emblem, view, cast), 'Nothing hides a part of it');
    });
  });
  assert(count >= 13, `${count} emblems in 13 views`);
});

test('names on the globe are written anew when zooming makes them too large or too small', () => {
  const territories = getRegions({ showTerritories: false }, { empires: EMPIRES });
  const text = new AreaText(({ text: name, size }) => ({
    width: name.length * size * 0.6, height: size,
    getQuads: () => [...name].map((_, index) => ({ x: index * size * 0.6, y: -size / 2, width: size * 0.6, height: size, cell: [0, 0, 1, 1], alpha: 1 }))
  }));
  text.setAreas(getTerritoryAreas(territories), createTerritoryCast(GLOBE, territories, getRegionBody(territories)));
  const sizes = [260, 230, 200, 175, 155, 140, 128, 140, 170, 210, 260, 330, 420, 540].flatMap((distance, index) => {
    const camera = createCamera(GLOBE);
    camera.position.setLength(distance);
    camera.updateMatrixWorld();
    const project = createProjector(camera, WIDTH, HEIGHT);
    text.update({ now: 1000 * (index + 1), width: WIDTH, height: HEIGHT, camera, viewer: camera.position, isFlat: false, round: 0, reserved: [], viewKey: `${distance} ${index}`, project });
    return text.names.filter(({ isWanted, letters }) => isWanted && letters.length).map(({ letters }) => {
      const { point, right, box } = letters[letters.length >> 1];
      const [low, high] = [{}, {}];
      project(...point, low);
      project(...point.map((value, axis) => value + right[axis] * box[3]), high);
      return Math.hypot(high.x - low.x, high.y - low.y);
    });
  });
  assert(sizes.length >= 10, `${sizes.length} names in 14 views`);
  assert(Math.max(...sizes) < 60 && Math.min(...sizes) > 7, `Letters have ${Math.min(...sizes).toFixed(0)} to ${Math.max(...sizes).toFixed(0)} pixels`);
});

test('a selected star shows all of its space and its neighbors', () => {
  const sirius = findStar(stars, 'Sirius A');
  const territories = getRegions({}, { star: sirius });
  assertEqual(territories.selected.system, getSystemOf(sirius), 'Its cell');
  assertEqual(territories.regions.length, 0, 'All others are gone');
  assertEqual(territories.neighbors.length, getTerritory(sirius).faces.length, 'With everyone around it');
  assertEqual(getTerritory(findStar(stars, 'Sirius B')), getTerritory(sirius), 'Stars of a system share it');
  assert(isSelectedOnSky(territories, { ra: sirius.RA_in_radian, dec: sirius.DEC_in_radian }), 'On the sky, it is where the star is');
  assert(!isSelectedOnSky(territories, { ra: sirius.RA_in_radian + Math.PI, dec: -sirius.DEC_in_radian }), 'And not on the other side');
  assertEqual(buildGlassCell(territories).children.length, territories.neighbors.length + 2, 'Glass, its edges, and the outlines around it');
  const strength = getStarStrength(SPACE, territories, ALL);
  assertEqual(strength(sirius).star, 1, 'It is as strong as before');
  assert(strength(findStar(stars, 'Delta Pavonis')).star < 0.5, 'Others step back');
  // The Sun is in the middle of its own space, so on the sky that is everywhere.
  assert(!isSelectedOnSky(getRegions({}, { star: findStar(stars, 'Sol') }), { ra: 1, dec: 0.5 }), 'No outline around the viewpoint');
  assertEqual(getRegions({ territoryView: 'single' }).regions.length, 0, 'Before a star is selected there can be none');

  assert(/^\d+ cubic LY, \d\.\d times the average$/.test(describeTerritory(sirius)), describeTerritory(sirius));
  assert(/^[\d,]+ cubic LY$/.test(describeTerritory(stars.find(({ distance }) => distance > 60))), 'Not compared where stars are missing');
});

test('regions are drawn on every map and with every setting', async () => {
  await loadPlaces();
  const image = { data: new Uint8ClampedArray(1024 * 512 * 4) };
  const territories = getRegions({}, { empires: EMPIRES });
  paintRegions({ paintImage: (size, paint) => paint(image) }, territories, { getColor: GRAY, getOpacity: ({ empire }) => (empire ? 1 : 0.5) });
  const alphas = new Set(Array.from({ length: 2000 }, (_, index) => image.data[index * 1021 * 4 % image.data.length - index * 1021 * 4 % image.data.length % 4 + 3]));
  assert(alphas.has(255) && alphas.has(128), 'Empires are stronger than single stars');
  assertEqual(buildRegions(getRegionBody(territories), { getColor: GRAY }).children.length, 3, 'Faces, lines, and the end of the background');

  const layers = new Map();
  const drawn = {};
  const map = projection => ({
    projection,
    setLayer: (name, signature, build) => layers.set(name, signature ? build() : null),
    setTerritories: value => { drawn.territories = value; },
    setAreas: value => { drawn.areas = value; },
    setEmblems: value => { drawn.emblems = value; },
    setLabels: (name, value) => { drawn[name] = value; }
  });
  const count = object => { let sum = 0; object?.traverse(({ geometry }) => { sum += geometry?.instanceCount ?? geometry?.index?.count ?? 0; }); return sum; };
  const settings = [{}, { territoryView: 'slice' }, { territoryView: 'single' }, { territoryGap: 0.3 }, { territoryColor: 'space' }, { territoryColor: 'star' }];
  [SPACE, GLOBE, FLAT].forEach(projection => settings.forEach(changes => {
    const filters = { ...PLACE_FILTERS.BOTH, ...ALL, ...changes };
    drawTerritories(map(projection), getTerritoryRegions(filters, EMPIRES, null), filters, { arePlacesShown: false });
    assert(count(layers.get('territories')) > 100, `${JSON.stringify(changes)} on the ${projection.name} map`);
    assert(drawn.areas.length >= 2 && !drawn.emblems.length, 'Names are written across the regions');
    assert(drawn.territories.buildOutline(getSystemByName('Procyon')), 'A cell can be outlined');
  }));
  // On seas and continents there are only borders, and small signs for empires.
  const filters = { ...PLACE_FILTERS.BOTH, ...ALL, cutPlaces: true };
  const own = getTerritoryRegions(filters, EMPIRES, null);
  drawTerritories(map(SPACE), own, filters, { arePlacesShown: true });
  assertEqual(drawn.emblems.length, 2, 'Both empires');
  assertArrayEqual(drawn.empires.map(({ text }) => text), ['Sirian League', 'Sol'], 'With their names');
  assert(count(buildGroundBorders(own, filters)) > 400, 'Borders on the ground and on the cut');
  assertEqual(getEmpireMarks(own, FLAT).length, 2, 'Also on the sky');
  drawTerritories(map(SPACE), null, filters, { arePlacesShown: false });
  assert(drawn.territories === null && !drawn.areas.length && !drawn.emblems.length, 'Nothing is left when it is switched off');

  assertEqual(getTerritoryLegend({ ...ALL, territoryColor: 'space' }).length, 1, 'Colors with a meaning are explained');
  assertEqual(getTerritoryLegend(ALL).length, 0, 'Those of a political map have none');
});
