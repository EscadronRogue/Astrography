/**
 * @file Finds the seas and continents of the space around the Sun: regions with few or many star systems.
 *
 * The number of systems around every point is smoothed and compared with the average. Everything below
 * sea level is water, everything above land level is land. What is connected is one body: an ocean, a
 * continent, an island. The average is the line between water and land: next to the seas, a shelf
 * of shallow water reaches up to it, and beyond it coasts lead to the land. Bodies have parts, which are volumes inside of them: seas and gulfs around the
 * emptiest points of an ocean, highlands around the most crowded points of a continent, straits and
 * isthmuses where a body is narrow, and at the extremes deeps and mountains.
 *
 * A landscape has the same number of cells however far it reaches, like the pages of an atlas: where a page shows more,
 * small things merge into larger ones. So all lengths in this file are cells. They are one light-year wide if the
 * landscape reaches 20 light-years, and wider if it reaches farther.
 */
import { directionToCartesian } from '../../shared/celestialFrame.js';
import { getKnownDensity } from '../../shared/knownDensity.js';
import { getGenitive } from '../../shared/latin.js';
import { getPlaceAt } from '../../shared/starMotion.js';
import { getStarSystemName } from '../../shared/starUtils.js';

const CELL = 1;
/** Around the viewpoint. */
export const MAP_RADIUS = 20;
/** Densities are given a little farther out, so that shapes can be drawn smoothly up to the edge. */
const GRID_RADIUS = MAP_RADIUS + 2;
/** Width of the smoothing. Systems are about 7 light-years apart. */
const SMOOTHING = 3;
/** Where a system hardly counts any more. */
const REACH = 4 * SMOOTHING;
/** Densities, compared with the average, below which space is water and above which it is land. */
const SEA_LEVEL = 0.7;
const LAND_LEVEL = 1.35;
/** Between them, shallow water lies below the average and coasts above it. */
const AVERAGE = 1;
/** Parts are only separate when the way between them rises this much above them (natural logarithm of the density). */
const MIN_DEPTH = 0.45;
/** Smaller bodies and seas, as shares of the map, change too much when a few systems are left out. */
const MIN_SHARE = 0.015;
/** The same for bodies on their own. Smaller ones are hardly visible on a map. */
const MIN_BODY_SHARE = 0.001;
/** Shallows and shores around smaller places have no name of their own. */
const MIN_MARGIN_SHARE = 0.005;
const SHARES = Object.freeze({ ocean: 0.1, sea: 0.025, continent: 0.05 });
/** A passage is narrow up to this distance between its middle and the shore. */
const NARROW = 3;
/** Narrower ones are no wider than a cell or two, and may as well not be there. */
const MIN_PASSAGE = 1.25;
/** Density of a peak, and how far it has to rise above the pass to a higher one. */
const MIN_PEAK = 2;
const MIN_PROMINENCE = 0.2;
/** Where a mountain begins between the pass (0) and the peak (1), and the smallest share of the map that counts. */
const FOOT = 0.25;
const MIN_MOUNTAIN_SHARE = 0.002;
/** Density below which an ocean is deep, and the smallest share of the map that counts. */
const DEEP_LEVEL = 0.2;
const MIN_DEEP_SHARE = 0.005;
/** What lies closer to the edge of the map could be cut off by it. */
const EDGE = 1.5;
/** Stars that can be seen without a telescope. */
const NAKED_EYE = 6.5;
/** Real names and those of astronomers, not numbers of a survey or coordinates. "Gliese" would fit half of all stars. */
const MEMORABLE = /^(?!Gaia|Gliese)(\d+ )?[A-Z][a-z]+(?!.*J\d{4})/;
/** 61 Cygni was the first star whose distance was measured, so it takes precedence over brighter ones. */
const NAMESAKES = Object.freeze(['61 Cygni']);

/** The width of a cell in light-years, for a landscape that reaches so far. Smaller ones would only show single stars. */
export const getCellSize = reach => Math.max(1, reach / MAP_RADIUS);

/** Light-years from the Sun within which stars are counted as well as anywhere else. In other years, some have come from beyond. */
const getLimit = years => 92 - 1.5e-4 * Math.abs(years);

/** The space that systems within the map stand for together. */
const getMappedSpace = systems => systems.filter(({ distance }) => distance < MAP_RADIUS).reduce((sum, { space }) => sum + space, 0);

/**
 * One entry for every star system, with the brightest of its stars, as { name, x, y, z, distance, space, magnitude }
 * around the viewpoint. `space` is how many cells there are for each known system where it is today: the faintest systems
 * far away have not been found yet, so those that are known stand for them, wherever they go.
 */
function listSystems(stars, { years, viewpoint, reach }) {
  const cellSize = getCellSize(reach);
  const center = getCenter({ years, viewpoint });
  const systems = new Map();
  stars.forEach(star => {
    const name = getStarSystemName(star);
    const today = getPlaceAt(star, 0);
    const magnitude = today.magnitude ?? Infinity;
    if (today.distance > getLimit(0) || (years && !star.motion && today.distance > 0)) return;
    if (systems.has(name) && systems.get(name).magnitude <= magnitude) return;
    const { ra, dec, distance } = getPlaceAt(star, years);
    const { x, y, z } = directionToCartesian(ra, dec, distance);
    const [right, up, back] = [(x - center.x) / cellSize, (y - center.y) / cellSize, (z - center.z) / cellSize];
    systems.set(name, {
      name, x: right, y: up, z: back,
      distance: viewpoint ? Math.hypot(right, up, back) : distance / cellSize,
      space: 1 / getKnownDensity(today.distance) / cellSize ** 3,
      magnitude
    });
  });
  return [...systems.values()];
}

/** Where the viewpoint is, seen from the Sun. */
function getCenter({ years, viewpoint }) {
  if (!viewpoint) return { x: 0, y: 0, z: 0 };
  const { ra, dec, distance } = getPlaceAt(viewpoint, years);
  return directionToCartesian(ra, dec, distance);
}

/**
 * What findPlaces() needs for a landscape.
 *
 * Of some systems nobody knows how they move, and others that come near are not in the catalogue. So that this does not
 * look like water in other years, the rest stands for them too: on average, space is as full as today.
 *
 * @param {number} request.years - From now.
 * @param {Object|null} request.viewpoint - The star in the middle, or null for the Sun.
 * @param {number} request.reach - In light-years.
 */
export function getSurroundings(stars, request) {
  const { years, reach } = request;
  const systems = listSystems(stars, request);
  const share = years ? getMappedSpace(listSystems(stars, { ...request, years: 0 })) / getMappedSpace(systems) : 1;
  const cellSize = getCellSize(reach);
  const center = getCenter(request);
  return {
    systems: years ? systems.map(system => ({ ...system, space: system.space * share })) : systems,
    cellSize,
    // The Sun and what is known around it, seen from the viewpoint.
    known: { x: -center.x / cellSize, y: -center.y / cellSize, z: -center.z / cellSize, radius: getLimit(years) / cellSize }
  };
}

/** The directions of all stars today, with their constellations. */
export const getConstellationDirections = stars => stars.map(star => ({ star, today: getPlaceAt(star, 0) }))
  .filter(({ star, today }) => star.constellation && today.distance > 0)
  .map(({ star, today: { ra, dec } }) => ({ ...directionToCartesian(ra, dec), name: star.constellation }));

/** Finds the constellation in a direction ({ x, y, z }): that of the star next to it on the sky. */
export const createConstellationFinder = directions => ({ x, y, z }) => {
  let best = null;
  let closest = -Infinity;
  directions.forEach(direction => {
    const cosine = direction.x * x + direction.y * y + direction.z * z;
    if (cosine > closest) [closest, best] = [cosine, direction];
  });
  return best.name;
};

/** Not Math.hypot(), which takes many times as long. */
const getDistance = (a, b) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2);

function createGrid(known) {
  const size = 2 * GRID_RADIUS / CELL + 1;
  const cells = [];
  const indices = new Int32Array(size ** 3).fill(-1);
  for (let i = 0; i < size; i += 1) {
    for (let j = 0; j < size; j += 1) {
      for (let k = 0; k < size; k += 1) {
        const [x, y, z] = [i, j, k].map(value => value * CELL - GRID_RADIUS);
        const distance = Math.hypot(x, y, z);
        if (distance > GRID_RADIUS) continue;
        indices[(i * size + j) * size + k] = cells.length;
        cells.push({ x, y, z, i, j, k, isMapped: distance <= MAP_RADIUS && getDistance({ x, y, z }, known) <= known.radius });
      }
    }
  }
  const neighbours = cells.map(({ i, j, k }) => {
    const result = [];
    for (let a = -1; a <= 1; a += 1) {
      for (let b = -1; b <= 1; b += 1) {
        for (let c = -1; c <= 1; c += 1) {
          if ((!a && !b && !c) || i + a < 0 || j + b < 0 || k + c < 0 || i + a >= size || j + b >= size || k + c >= size) continue;
          const index = indices[((i + a) * size + j + b) * size + k + c];
          if (index >= 0) result.push(index);
        }
      }
    }
    return result;
  });
  /** Only those that share a face. Cells that touch at an edge or a corner are not connected. */
  const touching = neighbours.map((list, index) => list.filter(other => getDistance(cells[index], cells[other]) < 1.01 * CELL));
  /** The cell in which something lies, or -1. */
  const getCellOf = place => {
    const [i, j, k] = [place.x, place.y, place.z].map(value => Math.round(value / CELL + GRID_RADIUS / CELL));
    return i < 0 || j < 0 || k < 0 || i >= size || j >= size || k >= size ? -1 : indices[(i * size + j) * size + k];
  };
  return { size, cells, neighbours, touching, getCellOf };
}

/** Integral of the bell curve from the middle (Abramowitz and Stegun 7.1.26). */
function getBellShare(value) {
  const x = Math.abs(value) / Math.SQRT2;
  const step = 1 / (1 + 0.3275911 * x);
  const sum = step * (0.254829592 + step * (-0.284496736 + step * (1.421413741 + step * (-1.453152027 + step * 1.061405429))));
  return Math.sign(value) * (1 - sum * Math.exp(-x * x)) / 2;
}

/** How much of the surroundings of a point is known, if it lies so far from the middle of what is known. */
export function getKnownShare(distance, radius) {
  if (distance + REACH < radius) return 1;
  const [near, far] = [(radius - distance) / SMOOTHING, (radius + distance) / SMOOTHING];
  const rim = distance > 1e-6 ? SMOOTHING / distance / Math.sqrt(2 * Math.PI) * (Math.exp(-near * near / 2) - Math.exp(-far * far / 2)) : 0;
  return getBellShare(near) + getBellShare(far) - rim;
}

/** Density of systems at every cell, compared with the average. */
function getDensities(cells, systems, known) {
  const scale = 1 / (2 * Math.PI * SMOOTHING ** 2) ** 1.5;
  const getStrength = gap => Math.exp(-(gap ** 2) / (2 * SMOOTHING ** 2));
  const near = systems
    .filter(({ distance }) => distance < GRID_RADIUS + REACH)
    .map(({ x, y, z, space }) => ({
      x, y, z, weight: scale * space,
      /** Its strength at every place along a row. */
      along: Float64Array.from({ length: 2 * GRID_RADIUS + 1 }, (_, index) => getStrength(z - index + GRID_RADIUS))
    }));
  // Cells come row by row, so a system has the same strength across it for a whole layer and a whole row.
  let [layer, row] = [{}, {}];
  return Float64Array.from(cells, cell => {
    if (cell.x !== layer.x) {
      layer = {
        x: cell.x,
        systems: near.filter(({ x }) => Math.abs(x - cell.x) < REACH)
          .map(({ x, y, z, weight, along }) => ({ y, z, along, rest: REACH ** 2 - (x - cell.x) ** 2, weight: weight * getStrength(x - cell.x) }))
      };
      row = {};
    }
    if (cell.y !== row.y) {
      row = {
        y: cell.y,
        systems: layer.systems.filter(({ y, rest }) => (y - cell.y) ** 2 < rest)
          .map(({ y, z, rest, weight, along }) => ({ z, along, rest: rest - (y - cell.y) ** 2, weight: weight * getStrength(y - cell.y) }))
      };
    }
    const place = cell.z + GRID_RADIUS;
    let sum = 0;
    for (const { z, rest, weight, along } of row.systems) {
      const back = z - cell.z;
      if (back * back < rest) sum += weight * along[place];
    }
    return sum / Math.max(0.05, getKnownShare(getDistance(cell, known), known.radius));
  });
}

/**
 * The more space a cell stands for, the smaller the differences between crowded and empty places are. This is how strong
 * they are, compared with a landscape that reaches 20 light-years.
 */
export const getContrast = cellSize => cellSize ** -1.5;

/**
 * Fills a part of a landscape with water from its lowest points up. Returns the basin of every member as
 * a map from cell to the cell of its lowest point. Basins shallower than `minDepth`, and in the end those
 * smaller than `minSize`, belong to the one they spill into.
 */
function getBasins(members, heights, neighbours, minDepth, minSize = 0) {
  const order = [...members].sort((left, right) => heights[left] - heights[right]);
  const parents = new Map();
  const find = index => {
    let root = index;
    while (parents.get(root) !== root) root = parents.get(root);
    return root;
  };
  const passes = [];
  order.forEach(index => {
    const basins = [...new Set(neighbours[index].filter(other => parents.has(other)).map(find))]
      .sort((left, right) => heights[left] - heights[right]);
    parents.set(index, basins[0] ?? index);
    basins.slice(1).forEach(basin => {
      if (heights[index] - heights[basin] < minDepth) parents.set(basin, basins[0]);
      else passes.push([basins[0], basin]);
    });
  });

  // Passes come in order of their height, so a small basin joins the one it is most open to.
  for (let isChanging = true; isChanging;) {
    isChanging = false;
    const sizes = new Map();
    order.forEach(index => sizes.set(find(index), (sizes.get(find(index)) ?? 0) + 1));
    const smallest = passes
      .filter(([first, second]) => find(first) !== find(second))
      .find(([first, second]) => Math.min(sizes.get(find(first)), sizes.get(find(second))) < minSize);
    if (smallest) {
      const [large, small] = smallest.map(find).sort((left, right) => sizes.get(right) - sizes.get(left));
      parents.set(small, large);
      isChanging = true;
    }
  }
  return new Map(order.map(index => [index, find(index)]));
}

/** The cells connected to `start` for which `isIn` holds. */
function flood(start, isIn, neighbours) {
  const found = new Set([start]);
  const queue = [start];
  while (queue.length) {
    neighbours[queue.pop()].forEach(index => {
      if (found.has(index) || !isIn(index)) return;
      found.add(index);
      queue.push(index);
    });
  }
  return [...found].sort((left, right) => left - right);
}

/** Points inside a region, far from its border and from each other, for its name. The first ones are closest to the middle. */
function getAnchors(region, members, cells, neighbours, count = 20) {
  let depth = new Map(region.map(index => [index, neighbours[index].every(other => members.has(other)) && neighbours[index].length === 26 ? 1 : 0]));
  for (let isGrowing = true; isGrowing;) {
    isGrowing = false;
    const next = new Map(depth);
    depth.forEach((value, index) => {
      if (value > 0 && neighbours[index].every(other => depth.get(other) >= value)) {
        next.set(index, value + 1);
        isGrowing = true;
      }
    });
    depth = next;
  }
  const middle = ['x', 'y', 'z'].map(axis => region.reduce((sum, index) => sum + cells[index][axis], 0) / region.length);
  const center = { x: middle[0], y: middle[1], z: middle[2] };
  const chosen = [];
  const inside = region.map(index => Math.min(depth.get(index), 3) * 3);
  /** How far every cell is from those that were chosen. */
  const apart = new Float64Array(region.length).fill(9);
  while (chosen.length < Math.min(count, region.length)) {
    let [best, highest] = [null, -Infinity];
    region.forEach((index, position) => {
      const score = inside[position] + (chosen.length ? apart[position] : -getDistance(cells[index], center));
      if (score > highest) [best, highest] = [index, score];
    });
    if (chosen.includes(best)) break;
    chosen.push(best);
    region.forEach((index, position) => { apart[position] = Math.min(apart[position], getDistance(cells[index], cells[best])); });
  }
  return chosen
    .sort((left, right) => getDistance(cells[left], center) - getDistance(cells[right], center))
    .map(index => [cells[index].x, cells[index].y, cells[index].z]);
}

const round = (value, digits = 2) => Number(value.toFixed(digits));

/** The point of the map that is farthest from every system. */
function getLoneliestPoint(systems, known) {
  const width = 2;
  const boxes = new Map();
  const getBox = (x, y, z) => [x, y, z].map(value => Math.floor(value / width));
  const getKey = (i, j, k) => (i * 1000 + j) * 1000 + k;
  systems.filter(({ distance }) => distance < 2 * MAP_RADIUS).forEach(system => {
    const key = getKey(...getBox(system.x, system.y, system.z));
    if (!boxes.has(key)) boxes.set(key, []);
    boxes.get(key).push(system);
  });
  /** Distance to the nearest system, or to where others could be unknown, unless that is not more than `least`. */
  const measure = (point, least) => {
    let isolation = known.radius - getDistance(point, known);
    if (isolation <= least) return 0;
    const [i, j, k] = getBox(point.x, point.y, point.z);
    // Boxes are searched in shells around the point, until no closer system can come.
    for (let shell = 0; (shell - 1) * width < isolation && shell < 2 * MAP_RADIUS; shell += 1) {
      for (let a = -shell; a <= shell; a += 1) {
        for (let b = -shell; b <= shell; b += 1) {
          const isRim = Math.abs(a) === shell || Math.abs(b) === shell;
          for (let c = -shell; c <= shell; c += isRim ? 1 : 2 * shell) {
            for (const system of boxes.get(getKey(i + a, j + b, k + c)) ?? []) isolation = Math.min(isolation, getDistance(system, point));
            if (isolation <= least) return 0;
          }
        }
      }
    }
    return isolation;
  };
  const search = (center, reach, step) => {
    let best = { ...center, isolation: 0 };
    for (let x = center.x - reach; x <= center.x + reach; x += step) {
      for (let y = center.y - reach; y <= center.y + reach; y += step) {
        for (let z = center.z - reach; z <= center.z + reach; z += step) {
          if (Math.hypot(x, y, z) > MAP_RADIUS) continue;
          const isolation = measure({ x, y, z }, best.isolation);
          if (isolation > best.isolation) best = { x, y, z, isolation };
        }
      }
    }
    return best;
  };
  return search(search({ x: 0, y: 0, z: 0 }, MAP_RADIUS, 0.5), 0.5, 0.05);
}

/** Describes every cell by the number of the smallest place it belongs to, counted from 1, as "count×number" pairs. */
function encodeCells(size, cells, owners) {
  const numbers = new Uint8Array(size ** 3);
  owners.forEach((index, cell) => {
    const { i, j, k } = cells[cell];
    numbers[(i * size + j) * size + k] = index + 1;
  });
  const runs = [];
  numbers.forEach((number, index) => {
    if (index && runs.at(-1)[1] === number) runs.at(-1)[0] += 1;
    else runs.push([1, number]);
  });
  return runs.map(([count, number]) => (number ? `${count}x${number}` : String(count))).join(' ');
}

/** Densities as one byte per cell on a logarithmic scale, see decodeDensity() in placeData.js. */
function encodeDensities(densities) {
  const bytes = Uint8Array.from(densities, density => Math.max(0, Math.min(255, Math.round((Math.log(Math.max(density, 1e-3)) + 4) * 45))));
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
}

/** What the places are called in Latin, before the name of a constellation or star: "Mare Persei". */
/** Of places with the same name, as for craters around a named one. */
const ORDINALS = Object.freeze(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']);
const KINDS = Object.freeze({
  ocean: 'Oceanus',
  sea: 'Mare',
  gulf: 'Sinus',
  strait: 'Fretum',
  deep: 'Abyssus',
  lake: 'Lacus',
  shelf: 'Vada',
  shallows: 'Vadum',
  coast: 'Ora',
  shore: 'Litus',
  continent: 'Terra',
  highlands: 'Montes',
  isthmus: 'Isthmus',
  mountain: 'Mons',
  island: 'Insula'
});

/**
 * @param {Object} surroundings - From getSurroundings().
 * @param {Function} getConstellation - From createConstellationFinder().
 */
export function findPlaces({ systems, cellSize, known }, getConstellation) {
  const { cells, neighbours, touching, size, getCellOf } = createGrid(known);
  const contrast = getContrast(cellSize);
  // As if the differences were as strong as in a small landscape, so that the same rules make seas and land of them.
  const densities = getDensities(cells, systems, known).map(density => density ** (1 / contrast));
  const heights = densities.map(density => Math.log(Math.max(density, 1e-3)));
  const depths = heights.map(height => -height);
  const mappedCount = cells.filter(({ isMapped }) => isMapped).length;
  const isInside = index => (
    Math.hypot(cells[index].x, cells[index].y, cells[index].z) <= MAP_RADIUS - EDGE && getDistance(cells[index], known) <= known.radius - EDGE
  );
  const located = systems.filter(({ distance }) => distance < MAP_RADIUS + 1).map(system => ({ ...system, cell: getCellOf(system) }));
  /** The constellation in the direction of a point, as seen from the Sun. */
  const getConstellationOf = ({ x, y, z }) => getConstellation({ x: x - known.x, y: y - known.y, z: z - known.z });
  /** The same for the middle of a region. */
  const getDirectionName = region => {
    const middle = { x: 0, y: 0, z: 0 };
    region.forEach(index => ['x', 'y', 'z'].forEach(axis => { middle[axis] += cells[index][axis] / region.length; }));
    return getConstellationOf(middle);
  };
  /** A star close to a point that people can remember, once each. */
  const used = new Set();
  const getLandmarkName = point => {
    const { name } = systems
      .filter(system => MEMORABLE.test(system.name))
      // Groombridge, Lalande and Kapteyn found the stars that are called after them.
      .map(system => ({ ...system, name: getShortName(system.name).replace(/('s Star|(?<=^[A-Z][a-z]+)\s+\d.*)$/, '') }))
      .filter(system => !used.has(system.name))
      .map(system => ({ ...system, gap: getDistance(system, point) * (system.magnitude <= NAKED_EYE ? 0.75 : 1) }))
      .sort((left, right) => left.gap - right.gap)[0];
    used.add(name);
    return name;
  };
  /** "Capella" for the system of Capella Aa. */
  const getShortName = name => name.replace(/(?<=[a-z]) [A-H][a-z]?\d?$/, '');
  const getNamesake = members => located
    .filter(({ cell }) => members.has(cell))
    .sort((left, right) => NAMESAKES.includes(right.name) - NAMESAKES.includes(left.name) || left.magnitude - right.magnitude)
    .map(({ name }) => getShortName(name))[0];

  const toPoint = ({ x, y, z }) => [x, y, z].map(value => round(value * cellSize));
  const places = [];
  /** Where places overlap, the cells belong to the one that comes later: straits, deeps and mountains to themselves. */
  const add = (type, namesake, region, parent, details = {}) => {
    const first = `${KINDS[type]} ${getGenitive(namesake)}`;
    const count = places.filter(place => place.name === first || place.name.startsWith(`${first} `) && /^[IVX]+$/.test(place.name.slice(first.length + 1))).length;
    // Two seas can lie in the direction of one constellation, a near one and a far one.
    const name = count ? `${first} ${ORDINALS[count] ?? count + 1}` : first;
    places.push({ type, name, namesake, region, parent, details });
    return name;
  };

  [
    { isWater: true, landscape: heights, isIn: index => cells[index].isMapped && densities[index] < SEA_LEVEL },
    { isWater: false, landscape: depths, isIn: index => cells[index].isMapped && densities[index] > LAND_LEVEL }
  ].forEach(({ isWater, landscape, isIn }) => {
    const seen = new Set();
    const bodies = [];
    cells.forEach((_, index) => {
      if (seen.has(index) || !isIn(index)) return;
      const region = flood(index, isIn, touching);
      region.forEach(cell => seen.add(cell));
      if (region.length / mappedCount >= MIN_BODY_SHARE) bodies.push(region);
    });
    bodies.sort((left, right) => right.length - left.length);

    bodies.forEach(region => {
      const members = new Set(region);
      const share = region.length / mappedCount;
      const basins = getBasins(region, landscape, touching, MIN_DEPTH, MIN_SHARE * mappedCount);
      const parts = Map.groupBy(region, index => basins.get(index));
      const bottoms = [...parts.keys()].sort((left, right) => parts.get(right).length - parts.get(left).length);
      const [main] = bottoms;

      const namesake = isWater ? getDirectionName(parts.get(main)) : getNamesake(members);
      const isTouchingEdge = region.some(index => !isInside(index));
      const type = isWater
        ? (share >= SHARES.ocean ? 'ocean' : share >= SHARES.sea || isTouchingEdge ? 'sea' : 'lake')
        : (share >= SHARES.continent ? 'continent' : 'island');
      const body = add(type, namesake, region, null);

      // The lowest ways between two parts, and how wide they are.
      const passes = [];
      bottoms.forEach((first, position) => bottoms.slice(position + 1).forEach(second => {
        let pass = null;
        parts.get(first).forEach(cell => touching[cell].forEach(other => {
          if (basins.get(other) !== second) return;
          const height = Math.max(landscape[cell], landscape[other]);
          if (!pass || height < pass.height) pass = { height, cell, first, second };
        }));
        // What lies at the edge of the map could be wider than it seems.
        if (!pass || !isInside(pass.cell)) return;
        const shore = cells.reduce((closest, cell, index) => (
          members.has(index) || !cells[index].isMapped ? closest : Math.min(closest, getDistance(cell, cells[pass.cell]))
        ), Infinity);
        passes.push({ ...pass, width: shore });
      }));

      // An ocean is its largest basin and the seas around it. A continent with one massif has no other parts.
      const names = new Map([[main, body]]);
      bottoms.forEach(bottom => {
        if (isWater ? bottom === main : bottoms.length === 1) return;
        const own = parts.get(bottom);
        const isOpen = passes.some(({ first, second, width }) => width > NARROW && first === main && second === bottom);
        const kind = isWater ? (isOpen ? 'gulf' : 'sea') : 'highlands';
        names.set(bottom, add(kind, isWater ? getDirectionName(own) : getNamesake(new Set(own)), own, body));
      });

      // Every part has one main way to the others: the widest that leads to a part not reached yet.
      const reached = new Map(bottoms.map(bottom => [bottom, bottom]));
      const ways = passes.sort((left, right) => right.width - left.width || left.height - right.height).filter(({ first, second }) => {
        const [from, to] = [reached.get(first), reached.get(second)];
        if (from === to) return false;
        reached.forEach((group, bottom) => { if (group === to) reached.set(bottom, from); });
        return true;
      });
      ways.filter(({ width }) => width <= NARROW && width >= MIN_PASSAGE).forEach(({ cell, first, second, width }) => {
        const reach = width + 1.5;
        const passage = flood(cell, index => members.has(index) && getDistance(cells[index], cells[cell]) <= reach, touching);
        const kind = isWater ? 'strait' : 'isthmus';
        add(kind, getLandmarkName(cells[cell]), passage, body, {
          between: [names.get(first), names.get(second)], width: round(2 * width * cellSize, 1)
        });
      });

      if (isWater) {
        const deepest = region.reduce((best, index) => (heights[index] < heights[best] ? index : best));
        const deep = flood(deepest, index => members.has(index) && densities[index] < DEEP_LEVEL, touching);
        if (deep.length / mappedCount < MIN_DEEP_SHARE) return;
        const lonely = getLoneliestPoint(systems, known);
        add('deep', getConstellationOf(lonely), deep, names.get(basins.get(deepest)), { gap: round(lonely.isolation * cellSize, 1), point: toPoint(lonely) });
        return;
      }
      const peaks = getBasins(region, depths, touching, MIN_PROMINENCE);
      [...new Set(peaks.values())]
        .filter(peak => densities[peak] >= MIN_PEAK && isInside(peak))
        .sort((left, right) => densities[right] - densities[left])
        .forEach(peak => {
          let foot = LAND_LEVEL;
          region.forEach(index => {
            if (peaks.get(index) !== peak) return;
            if (touching[index].some(other => peaks.has(other) && peaks.get(other) !== peak)) foot = Math.max(foot, densities[index]);
          });
          const level = foot ** (1 - FOOT) * densities[peak] ** FOOT;
          const mountain = flood(peak, index => peaks.get(index) === peak && densities[index] >= level, touching);
          if (mountain.length / mappedCount < MIN_MOUNTAIN_SHARE) return;
          add('mountain', getConstellationOf(cells[peak]), mountain, names.get(basins.get(peak)), {
            peak: round(densities[peak] ** contrast), point: toPoint(cells[peak])
          });
        });
    });
  });

  // Between sea and land. Shallows belong to the sea, and shores to the land, that is reached first from them.
  [
    { types: ['shelf', 'shallows'], neighbors: ['ocean', 'lake', 'sea', 'gulf'], isIn: index => densities[index] >= SEA_LEVEL && densities[index] < AVERAGE },
    { types: ['coast', 'shore'], neighbors: ['continent', 'island', 'highlands'], isIn: index => densities[index] >= AVERAGE && densities[index] <= LAND_LEVEL }
  ].forEach(({ types: [bodyType, partType], neighbors, isIn }) => {
    const rest = new Set(cells.keys().filter(index => cells[index].isMapped && isIn(index)));
    let region = [];
    while (rest.size > region.length) {
      const [start] = rest;
      const piece = flood(start, index => rest.has(index), touching);
      piece.forEach(index => rest.delete(index));
      if (piece.length > region.length) region = piece;
    }
    const isOpen = new Set(region);
    const namesakes = new Map();
    const bodies = places.filter(({ type }) => neighbors.includes(type));
    bodies.forEach(place => place.region.forEach(index => namesakes.set(index, place.namesake)));
    const queue = [...namesakes.keys()].sort((left, right) => left - right);
    for (let position = 0; position < queue.length; position += 1) {
      touching[queue[position]].forEach(index => {
        if (!isOpen.delete(index)) return;
        namesakes.set(index, namesakes.get(queue[position]));
        queue.push(index);
      });
    }
    const members = region.filter(index => namesakes.has(index));
    if (!members.length) return;
    // Named like the largest body, around which most of it lies.
    const main = bodies[0].namesake;
    const body = add(bodyType, main, members, null);
    [...Map.groupBy(members, index => namesakes.get(index))]
      .filter(([name, own]) => name !== main && own.length / mappedCount >= MIN_MARGIN_SHARE)
      .sort(([, left], [, right]) => right.length - left.length)
      .forEach(([name, own]) => add(partType, name, own, body));
  });

  const owners = new Map();
  places.forEach((place, index) => place.region.forEach(cell => owners.set(cell, index)));
  const isPartOf = (index, name) => index !== -1 && (
    places[index].name === name || isPartOf(places.findIndex(place => place.name === places[index].parent), name)
  );
  return {
    mapRadius: MAP_RADIUS * cellSize,
    radius: GRID_RADIUS * cellSize,
    cellSize: CELL * cellSize,
    // Only if the landscape reaches beyond it.
    ...(Math.hypot(known.x, known.y, known.z) + MAP_RADIUS > known.radius && {
      known: { center: toPoint(known), radius: round(known.radius * cellSize) }
    }),
    size,
    levels: { sea: SEA_LEVEL, average: AVERAGE, land: LAND_LEVEL },
    places: places.map(({ type, name, parent, details }) => {
      const own = new Set(places.keys().filter(index => isPartOf(index, name)));
      const region = [...owners.keys()].filter(cell => own.has(owners.get(cell))).sort((left, right) => left - right);
      const members = new Set(region);
      return {
        name,
        type,
        parent,
        share: round(region.length / mappedCount, 4),
        systems: located.filter(({ cell }) => members.has(cell)).length,
        density: round(region.reduce((sum, index) => sum + densities[index] ** contrast, 0) / region.length),
        anchors: getAnchors(region, members, cells, neighbours).map(([x, y, z]) => toPoint({ x, y, z })),
        ...details
      };
    }),
    cells: encodeCells(size, cells, owners),
    densities: encodeDensities(densities)
  };
}
