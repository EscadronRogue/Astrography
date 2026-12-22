/**
 * @file Finds the seas and continents of the space around the Sun: regions with few or many star systems.
 *
 * The number of systems around every point is smoothed and compared with the average. Like water on
 * a landscape, space is then divided into basins around the emptiest points, and into massifs around
 * the most crowded ones. What is empty or crowded enough and large enough is a place.
 */
const CELL = 1;
/** Light-years around the Sun that are mapped, and that count as surroundings. */
export const MAP_RADIUS = 20;
const SURROUNDINGS = 50;
/** Width of the smoothing. Systems are about 7 LY apart. */
const SMOOTHING = 3;
/** Densities, compared with the average, below which space is a sea and above which it is land. */
const SEA_LEVEL = 0.7;
const LAND_LEVEL = 1.35;
/** Neighbouring basins are one place unless the ridge between them is this much higher (natural logarithm of the density). */
const MIN_DEPTH = 0.45;
/** Smaller regions, as shares of the map, change too much when a few systems are left out. */
const MIN_SHARE = 0.015;
const SHARES = Object.freeze({ ocean: 0.1, sea: 0.025, continent: 0.05 });
/** Smaller waters are lakes if no more than this share of them lies at the edge of the map. */
const MAX_OPEN_SHARE = 0.25;
/** Density of a peak, and how far it has to rise above the pass to a higher one. */
const MIN_PEAK = 2;
const MIN_PROMINENCE = 0.2;
/** What lies closer to the edge of the map could be cut off by it. */
const EDGE = 1.5;
/** Stars that can be seen without a telescope. */
const NAKED_EYE = 6.5;
/** 61 Cygni was the first star whose distance was measured, so it takes precedence over brighter ones. */
const NAMESAKES = Object.freeze(['61 Cygni']);

/** Known systems per cubic light-year. Beyond 20 LY many of the faintest ones have not been found yet. */
export function getKnownDensity(distance) {
  return 2.25e-3 + (3.1e-3 - 2.25e-3) / (1 + Math.exp(distance - 20));
}

function createGrid() {
  const size = 2 * MAP_RADIUS / CELL + 1;
  const cells = [];
  const indices = new Int32Array(size ** 3).fill(-1);
  for (let i = 0; i < size; i += 1) {
    for (let j = 0; j < size; j += 1) {
      for (let k = 0; k < size; k += 1) {
        const [x, y, z] = [i, j, k].map(value => value * CELL - MAP_RADIUS);
        if (Math.hypot(x, y, z) > MAP_RADIUS) continue;
        indices[(i * size + j) * size + k] = cells.length;
        cells.push({ x, y, z, i, j, k });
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
  return { size, cells, neighbours };
}

/** Density of systems at every cell, compared with the average. */
function getDensities(cells, systems) {
  const scale = 1 / (2 * Math.PI * SMOOTHING ** 2) ** 1.5;
  const known = systems
    .filter(({ distance }) => distance < SURROUNDINGS)
    .map(({ x, y, z, distance }) => ({ x, y, z, weight: scale / getKnownDensity(distance) }));
  return Float64Array.from(cells, cell => {
    let sum = 0;
    for (const { x, y, z, weight } of known) {
      const squared = (x - cell.x) ** 2 + (y - cell.y) ** 2 + (z - cell.z) ** 2;
      if (squared < 16 * SMOOTHING ** 2) sum += weight * Math.exp(-squared / (2 * SMOOTHING ** 2));
    }
    return sum;
  });
}

/**
 * Fills a landscape with water from its lowest points up. Returns the basin of every cell, as the
 * cell of its lowest point. Basins shallower than `minDepth` belong to the one they spill into.
 */
function getBasins(heights, neighbours, minDepth) {
  const order = [...heights.keys()].sort((left, right) => heights[left] - heights[right]);
  const parents = new Int32Array(heights.length).fill(-1);
  const find = index => {
    let root = index;
    while (parents[root] !== root) root = parents[root];
    return root;
  };
  order.forEach(index => {
    const basins = [...new Set(neighbours[index].filter(other => parents[other] >= 0).map(find))]
      .sort((left, right) => heights[left] - heights[right]);
    parents[index] = basins[0] ?? index;
    basins.slice(1).forEach(basin => {
      if (heights[index] - heights[basin] < minDepth) parents[basin] = basins[0];
    });
  });
  return Int32Array.from(heights, (_, index) => find(index));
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

/** Length, width and thickness of a region, from its moments of inertia (cyclic Jacobi method). */
function getAxes(points) {
  const mean = ['x', 'y', 'z'].map(axis => points.reduce((sum, point) => sum + point[axis], 0) / points.length);
  const m = ['x', 'y', 'z'].map((a, i) => ['x', 'y', 'z'].map((b, j) => (
    points.reduce((sum, point) => sum + (point[a] - mean[i]) * (point[b] - mean[j]), 0) / points.length
  )));
  for (let round = 0; round < 30; round += 1) {
    [[0, 1], [0, 2], [1, 2]].forEach(([p, q]) => {
      if (Math.abs(m[p][q]) < 1e-12) return;
      const angle = 0.5 * Math.atan2(2 * m[p][q], m[q][q] - m[p][p]);
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      for (let k = 0; k < 3; k += 1) [m[k][p], m[k][q]] = [c * m[k][p] - s * m[k][q], s * m[k][p] + c * m[k][q]];
      for (let k = 0; k < 3; k += 1) [m[p][k], m[q][k]] = [c * m[p][k] - s * m[q][k], s * m[p][k] + c * m[q][k]];
    });
  }
  // A solid ellipsoid with these moments has axes of this length.
  return [0, 1, 2].map(i => 2 * Math.sqrt(5 * m[i][i])).sort((left, right) => right - left);
}

const getDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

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
  while (chosen.length < Math.min(count, region.length)) {
    let best = null;
    region.forEach(index => {
      const apart = chosen.length
        ? Math.min(...chosen.map(other => getDistance(cells[index], cells[other])), 9)
        : -getDistance(cells[index], center);
      const score = Math.min(depth.get(index), 3) * 3 + apart;
      if (!best || score > best.score) best = { index, score };
    });
    if (chosen.includes(best.index)) break;
    chosen.push(best.index);
  }
  return chosen
    .sort((left, right) => getDistance(cells[left], center) - getDistance(cells[right], center))
    .map(index => [cells[index].x, cells[index].y, cells[index].z]);
}

const round = (value, digits = 2) => Number(value.toFixed(digits));
const toPoint = ({ x, y, z }) => [x, y, z].map(value => round(value));

/** The point of the map that is farthest from every system. */
function getLoneliestPoint(systems) {
  const near = systems.filter(({ distance }) => distance < 2 * MAP_RADIUS);
  const search = (center, reach, step) => {
    let best = { ...center, isolation: 0 };
    for (let x = center.x - reach; x <= center.x + reach; x += step) {
      for (let y = center.y - reach; y <= center.y + reach; y += step) {
        for (let z = center.z - reach; z <= center.z + reach; z += step) {
          if (Math.hypot(x, y, z) > MAP_RADIUS) continue;
          let isolation = Infinity;
          for (const system of near) {
            isolation = Math.min(isolation, getDistance(system, { x, y, z }));
            if (isolation <= best.isolation) break;
          }
          if (isolation > best.isolation) best = { x, y, z, isolation };
        }
      }
    }
    return best;
  };
  return search(search({ x: 0, y: 0, z: 0 }, MAP_RADIUS, 0.5), 0.5, 0.05);
}

/** Describes every cell by the number of its region, counted from 1, as "count×number" pairs. */
function encodeCells(size, cells, regions) {
  const numbers = new Uint8Array(size ** 3);
  regions.forEach(({ region }, index) => region.forEach(cell => {
    const { i, j, k } = cells[cell];
    numbers[(i * size + j) * size + k] = index + 1;
  }));
  const runs = [];
  numbers.forEach((number, index) => {
    if (index && runs.at(-1)[1] === number) runs.at(-1)[0] += 1;
    else runs.push([1, number]);
  });
  return runs.map(([count, number]) => (number ? `${count}x${number}` : String(count))).join(' ');
}

/**
 * @param {Object[]} systems - { name, x, y, z, distance, magnitude } of the brightest star of every system, seen from the Sun.
 * @param {Function} getConstellation - ({ x, y, z }) → name of the constellation in that direction.
 */
export function findPlaces(systems, getConstellation) {
  const { cells, neighbours, size } = createGrid();
  const densities = getDensities(cells, systems);
  const heights = densities.map(density => Math.log(Math.max(density, 1e-3)));
  const depths = heights.map(height => -height);
  const rank = (point, isWanted = () => true) => systems
    .filter(isWanted)
    .map(system => ({ ...system, gap: getDistance(system, point) }))
    .sort((left, right) => left.gap - right.gap);
  const isInside = point => Math.hypot(point.x, point.y, point.z) <= MAP_RADIUS - EDGE;
  const getCellOf = system => cells.findIndex(cell => (
    Math.abs(cell.x - system.x) <= CELL / 2 && Math.abs(cell.y - system.y) <= CELL / 2 && Math.abs(cell.z - system.z) <= CELL / 2
  ));

  const basins = { water: getBasins(heights, neighbours, MIN_DEPTH), land: getBasins(depths, neighbours, MIN_DEPTH) };
  const regions = [];
  [['water', index => densities[index] < SEA_LEVEL], ['land', index => densities[index] > LAND_LEVEL]].forEach(([kind, isIn]) => {
    [...new Set(basins[kind])].filter(isIn).forEach(bottom => {
      const region = flood(bottom, index => isIn(index) && basins[kind][index] === bottom, neighbours);
      const share = region.length / cells.length;
      if (share >= MIN_SHARE) regions.push({ kind, bottom, region, share, members: new Set(region) });
    });
  });
  regions.sort((left, right) => (left.kind === right.kind ? right.share - left.share : left.kind === 'water' ? -1 : 1));

  regions.forEach(place => {
    const { kind, region, share, members } = place;
    place.systems = systems.filter(system => system.distance < MAP_RADIUS + 1 && members.has(getCellOf(system)));
    if (kind === 'land') {
      const [namesake] = place.systems.slice().sort((left, right) => (
        NAMESAKES.includes(right.name) - NAMESAKES.includes(left.name) || left.magnitude - right.magnitude
      ));
      place.type = share >= SHARES.continent ? 'continent' : 'land';
      place.base = namesake.name;
      return;
    }
    // The constellation in the direction of its middle, as seen from the Sun.
    const middle = { x: 0, y: 0, z: 0 };
    region.forEach(index => ['x', 'y', 'z'].forEach(axis => { middle[axis] += cells[index][axis]; }));
    place.base = getConstellation(middle);
    const openShare = region.filter(index => !isInside(cells[index])).length / region.length;
    place.type = share >= SHARES.ocean ? 'ocean' : share < SHARES.sea && openShare <= MAX_OPEN_SHARE ? 'lake' : 'sea';
  });

  const getName = ({ type, base }) => `${base} ${type[0].toUpperCase()}${type.slice(1)}`;
  const places = regions.map(place => ({
    name: getName(place),
    type: place.type,
    share: round(place.share, 4),
    axes: getAxes(place.region.map(index => cells[index])).map(axis => Math.round(axis)),
    density: round(place.region.reduce((sum, index) => sum + densities[index], 0) / place.region.length),
    fromSun: round(Math.min(...place.region.map(index => Math.hypot(cells[index].x, cells[index].y, cells[index].z))), 1),
    systems: place.systems.length,
    anchors: getAnchors(place.region, place.members, cells, neighbours)
  }));
  const add = (type, name, point, details) => places.push({ name, type, point: toPoint(point), ...details });

  // Peaks of the land.
  const peaks = getBasins(depths, neighbours, MIN_PROMINENCE);
  [...new Set(peaks)]
    .filter(index => densities[index] >= MIN_PEAK && isInside(cells[index]) && regions.some(({ members }) => members.has(index)))
    .sort((left, right) => densities[right] - densities[left])
    .forEach(index => add('mountain', `Mount ${getConstellation(cells[index])}`, cells[index], {
      density: round(densities[index]),
      within: getName(regions.find(({ members }) => members.has(index)))
    }));

  // The lowest ways between two waters or two lands.
  [['water', heights, 'strait'], ['land', depths, 'isthmus']].forEach(([kind, landscape, type]) => {
    const own = regions.filter(place => place.kind === kind);
    own.forEach((first, index) => own.slice(index + 1).forEach(second => {
      let pass = null;
      basins[kind].forEach((basin, cell) => {
        if (basin !== first.bottom) return;
        neighbours[cell].forEach(other => {
          if (basins[kind][other] !== second.bottom) return;
          const height = Math.max(landscape[cell], landscape[other]);
          if (!pass || height < pass.height) pass = { height, cell };
        });
      });
      if (!pass || !isInside(cells[pass.cell])) return;
      if (type === 'isthmus' && densities[pass.cell] <= LAND_LEVEL) return;
      const [nearest] = rank(cells[pass.cell]);
      const [known = nearest] = rank(cells[pass.cell], ({ magnitude }) => magnitude <= NAKED_EYE).filter(({ gap }) => gap < 1.35 * nearest.gap);
      // Without the number: Groombridge and Lalande made the catalogues that these stars are named after.
      add(type, `${known.name.replace(/\s+\d.*$/, '')} ${type === 'strait' ? 'Strait' : 'Isthmus'}`, cells[pass.cell], {
        density: round(densities[pass.cell]),
        between: [getName(first), getName(second)],
        gap: round(nearest.gap, 1)
      });
    }));
  });

  const lonely = getLoneliestPoint(systems);
  add('deep', `${getConstellation(lonely)} Deep`, lonely, { gap: round(lonely.isolation, 1), nearest: rank(lonely).slice(0, 4).map(({ name }) => name) });

  return { radius: MAP_RADIUS, cellSize: CELL, size, places, cells: encodeCells(size, cells, regions) };
}
