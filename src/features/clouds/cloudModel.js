/**
 * @file Where the gas clouds around the Sun can be, from the light of the stars behind them.
 *
 * Each cloud was found as a shadow in the light of some stars (Redfield & Linsky 2008). A line of
 * sight tells three things:
 * - The cloud lies in that direction, and between us and the star.
 * - The amount of gas gives its thickness, because this gas has about the same density everywhere.
 * - Stars without the shadow show where the cloud ends on the sky.
 *
 * How far away a cloud is remains unknown, apart from the nearest star behind it. The Sun is inside
 * of the Local Interstellar Cloud, at its edge, and the nearest clouds touch it. So every cloud is
 * drawn as close as it can be: right behind those that have a nearer star behind them.
 */
import { cartesianToEquatorial, equatorialToCartesian, LIGHT_YEARS_PER_PARSEC } from '../../shared/celestialFrame.js';
import { createVolumeGrid } from '../../shared/volumeGrid.js';

/** Hydrogen atoms per cubic centimetre (0.195 ± 0.05 according to Redfield & Linsky). */
const GAS_DENSITY = 0.2;
const CENTIMETRES_PER_LY = 9.4607e17;
/** Light-years. The few stars that seem to have more gas in front of them have it from more than one cloud. */
const MAX_THICKNESS = 10;
/** The cloud around the Sun. */
export const LOCAL_CLOUD = 'Local Interstellar';

/** Directions for which the clouds are calculated, in rows of declination and columns of right ascension. */
const ROWS = 60;
const COLUMNS = 120;
/** Angle in which a line of sight says something about its surroundings, and beyond which nothing is known. */
const SPREAD = 6 * Math.PI / 180;
const REACH = 20 * Math.PI / 180;
const MIN_COSINE = Math.cos(REACH);
/** A cloud ends where stars without it are as close as stars with it, and gets thinner toward there. */
const EDGE = 0.4;
const FULL = 0.6;
/** Gas ends a little before the star that shines through it. */
const GAP = 0.95;
const MAP_RADIUS = 20;
const CELL = 0.5;

const toThickness = logColumn => Math.min(MAX_THICKNESS, 10 ** logColumn / (GAS_DENSITY * CENTIMETRES_PER_LY));

function getMedian(values) {
  const sorted = values.slice().sort((left, right) => left - right);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

/**
 * All stars with clouds in front of them, as { key, direction, distance, clouds }. `clouds` is a map from the
 * name of a cloud to its thickness in light-years, or null where it was not measured.
 *
 * @param {Array<{ name: string, entries: Object[] }>} files
 * @param {Function} getStar - (entry) → { key, star } with the star of the catalogue or null.
 */
export function getSightLines(files, getStar) {
  const lines = new Map();
  files.forEach(({ name, entries }) => entries.forEach(entry => {
    const { key, star } = getStar(entry);
    let line = lines.get(key);
    if (!line) {
      const hasPosition = Number.isFinite(entry.RA) && Number.isFinite(entry.DEC) && entry.RA !== null;
      if (!star && !hasPosition) return;
      const { x, y, z } = star
        ? star.helioPosition
        : equatorialToCartesian(entry.RA * Math.PI / 180, entry.DEC * Math.PI / 180, entry['d (pc)'] * LIGHT_YEARS_PER_PARSEC);
      const distance = Math.hypot(x, y, z);
      line = { key, distance, direction: { x: x / distance, y: y / distance, z: z / distance }, clouds: new Map(), columns: new Map() };
      lines.set(key, line);
    }
    const column = entry['log N(H i) (cm^-2)'];
    // Clouds with the same amount and temperature could not be told apart, so they share it.
    const signature = `${column} ${entry['T (K)']}`;
    const sharing = [...line.columns].filter(([, other]) => column && other === signature && !line.clouds.has(name)).map(([other]) => other);
    if (!line.clouds.has(name) || (column && !line.clouds.get(name))) {
      line.clouds.set(name, column ? toThickness(column) / (sharing.length + 1) : null);
      line.columns.set(name, signature);
    }
    sharing.forEach(other => line.clouds.set(other, toThickness(column) / (sharing.length + 1)));
  }));
  return [...lines.values()];
}

/** { name, nearest, thickness } of every cloud, the one around the Sun first and then by the nearest star behind them. */
export function getCloudOrder(names, lines) {
  const all = lines.flatMap(({ clouds }) => [...clouds.values()].filter(Boolean));
  return names
    .map(name => {
      const own = lines.filter(({ clouds }) => clouds.has(name));
      const measured = own.map(({ clouds }) => clouds.get(name)).filter(Boolean);
      return {
        name,
        lineCount: own.length,
        nearest: Math.min(...own.map(({ distance }) => distance)),
        thickness: getMedian(measured.length ? measured : all)
      };
    })
    .sort((left, right) => (right.name === LOCAL_CLOUD) - (left.name === LOCAL_CLOUD) || left.nearest - right.nearest);
}

/** The lines of sight around a direction, with the angle to each and how much it counts. */
function findNearbyLines(lines, { x, y, z }) {
  const nearby = [];
  lines.forEach(line => {
    const cosine = line.direction.x * x + line.direction.y * y + line.direction.z * z;
    if (cosine < MIN_COSINE) return;
    const angle = Math.acos(Math.min(1, cosine));
    nearby.push({ line, angle, weight: Math.exp(-0.5 * (angle / SPREAD) ** 2) });
  });
  return nearby;
}

/** Thickness of one cloud in a direction, 0 where it is not, and the distance it has to end before. */
function measureCloud({ name, nearest, thickness }, nearby) {
  let present = 0;
  let absent = 0;
  let closest = Infinity;
  let sum = 0;
  let limit = Infinity;
  nearby.forEach(({ line, angle, weight }) => {
    if (!line.clouds.has(name)) {
      // A star in front of the cloud says nothing about it.
      if (line.distance > nearest) absent += weight;
      return;
    }
    present += weight;
    sum += weight * Math.log(line.clouds.get(name) ?? thickness);
    closest = Math.min(closest, angle);
    if (angle < SPREAD) limit = Math.min(limit, line.distance * GAP);
  });
  if (!present) return { thickness: 0, limit };
  const share = present / (present + absent);
  // Also thinner where the last star is far away.
  const cover = Math.min(1, Math.max(0, (share - EDGE) / (FULL - EDGE))) * Math.min(1, 2 * (1 - closest / REACH));
  return { thickness: Math.exp(sum / present) * Math.sqrt(cover), limit };
}

/** For every direction, the clouds one passes through on the way out, as [number, from, to]. */
function traceDirections(order, lines) {
  return Array.from({ length: ROWS * COLUMNS }, (_, index) => {
    const dec = (0.5 - (Math.floor(index / COLUMNS) + 0.5) / ROWS) * Math.PI;
    const ra = (index % COLUMNS + 0.5) / COLUMNS * 2 * Math.PI;
    const nearby = findNearbyLines(lines, equatorialToCartesian(ra, dec));
    let from = 0;
    return order.flatMap((cloud, number) => {
      const { thickness, limit } = measureCloud(cloud, nearby);
      const to = Math.min(from + thickness, limit);
      if (to - from < CELL / 2) return [];
      const layer = [number + 1, from, to];
      from = to;
      return [layer];
    });
  });
}

/** Up to six points inside a cloud for its name, those in its middle first. */
function getAnchors(number, layers) {
  const candidates = layers.flatMap((clouds, index) => {
    const layer = clouds.find(([other]) => other === number);
    if (!layer || layer[1] > MAP_RADIUS) return [];
    const dec = (0.5 - (Math.floor(index / COLUMNS) + 0.5) / ROWS) * Math.PI;
    const ra = (index % COLUMNS + 0.5) / COLUMNS * 2 * Math.PI;
    const middle = Math.min(MAP_RADIUS, (layer[1] + layer[2]) / 2);
    return [{ ...equatorialToCartesian(ra, dec), middle, size: (layer[2] - layer[1]) * Math.cos(dec) ** 0.5 }];
  }).sort((left, right) => right.size - left.size);
  const chosen = [];
  candidates.forEach(point => {
    if (chosen.length < 6 && chosen.every(other => other.x * point.x + other.y * point.y + other.z * point.z < 0.94)) chosen.push(point);
  });
  return chosen.map(({ x, y, z, middle }) => [x * middle, y * middle, z * middle]);
}

/**
 * @returns {{ grid: Object, clouds: Object[] }} A VolumeGrid, and the clouds in the order of its numbers as
 * { name, nearest, lineCount, thickness, anchors }.
 */
export function buildCloudModel(names, lines) {
  const order = getCloudOrder(names, lines);
  const layers = traceDirections(order, lines);
  const grid = createVolumeGrid(MAP_RADIUS, CELL, (x, y, z) => {
    const distance = Math.hypot(x, y, z);
    if (distance > MAP_RADIUS) return 0;
    const { ra, dec } = cartesianToEquatorial(x, y, z);
    const row = Math.min(ROWS - 1, Math.floor((0.5 - dec / Math.PI) * ROWS));
    const column = Math.min(COLUMNS - 1, Math.floor(ra / (2 * Math.PI) * COLUMNS));
    for (const [number, from, to] of layers[row * COLUMNS + column]) {
      if (distance >= from && distance < to) return number;
    }
    return 0;
  });
  return { grid, layers, clouds: order.map((cloud, index) => ({ ...cloud, anchors: getAnchors(index + 1, layers) })) };
}
