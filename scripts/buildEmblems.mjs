/**
 * @file Writes data/emblems.json for the emblems of empires: the 88 constellations as figures of stars and lines, and as
 * drawings of what they stand for. The sources are not part of this project: `npm pack d3-celestial` and
 * `npm pack @iconify-json/game-icons`, unpack them somewhere, and run
 * `node scripts/buildEmblems.mjs <d3-celestial>/package/data <game-icons>/package/icons.json`.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { UNITS, buildSymbol, getCircle } from './emblemSymbols.mjs';

const TARGET = new URL('../data/emblems.json', import.meta.url);
/** Figures with fewer lines get their brightest other stars as well, up to this many stars in all. */
const FEW_LINES = 5;
const MIN_STARS = 7;
/** How far such stars may lie from the middle, compared with the figure itself. Otherwise it would become tiny. */
const REACH = 1.25;
const RADIANS = Math.PI / 180;

const toVector = ([ra, dec]) => [Math.cos(dec * RADIANS) * Math.cos(ra * RADIANS), Math.cos(dec * RADIANS) * Math.sin(ra * RADIANS), Math.sin(dec * RADIANS)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = a => a.map(value => value / Math.hypot(...a));
const round = value => Number(value.toFixed(3));

/** Flattens directions around their middle, as one sees them in the sky: north is up and east is left. */
function flatten(directions) {
  const center = normalize(directions.reduce((sum, direction) => sum.map((value, axis) => value + direction[axis]), [0, 0, 0]));
  const east = normalize(cross([0, 0, 1], center));
  const north = cross(center, east);
  return directions.map(direction => {
    const factor = 2 / (1 + dot(direction, center));
    return [-dot(direction, east) * factor, dot(direction, north) * factor];
  });
}

/** Moves and scales points so that they just fit into a circle of radius 1. */
function fitIntoCircle(points) {
  const { center, radius } = getCircle(points);
  return points.map(point => point.map((value, axis) => (value - center[axis]) / radius));
}

export function buildFigures({ lines, stars, starNames, fullNames }) {
  const bright = stars.features.map(({ id, properties: { mag }, geometry: { coordinates } }) => (
    { magnitude: mag, constellation: starNames[id]?.c, direction: toVector(coordinates) }
  ));
  const getMagnitude = direction => {
    const near = bright.filter(star => dot(star.direction, direction) > Math.cos(0.2 * RADIANS));
    return near.length ? Math.min(...near.map(({ magnitude }) => magnitude)) : 5;
  };
  return [...new Set(lines.features.map(({ id }) => id))].map(id => {
    // Only the snake has two parts with names of their own.
    const name = id === 'Ser' ? 'Serpens' : fullNames[id.toUpperCase()];
    if (!name) throw new Error(`${id} has no name.`);
    const corners = [];
    const segments = [];
    const getCorner = coordinates => {
      const direction = toVector(coordinates);
      const known = corners.findIndex(corner => dot(corner.direction, direction) > Math.cos(0.05 * RADIANS));
      return known >= 0 ? known : corners.push({ direction, magnitude: getMagnitude(direction) }) - 1;
    };
    lines.features.filter(line => line.id === id).forEach(({ geometry }) => geometry.coordinates.forEach(path => {
      path.slice(1).forEach((point, index) => {
        const pair = [getCorner(path[index]), getCorner(point)];
        if (pair[0] !== pair[1]) segments.push(pair);
      });
    }));
    if (segments.length < FEW_LINES) {
      const middle = normalize(corners.reduce((sum, { direction }) => sum.map((value, axis) => value + direction[axis]), [0, 0, 0]));
      const reach = REACH * Math.max(...corners.map(({ direction }) => Math.acos(Math.min(1, dot(direction, middle)))));
      bright.filter(({ constellation, direction }) => constellation === id && dot(direction, middle) > Math.cos(reach)).sort((left, right) => left.magnitude - right.magnitude).forEach(star => {
        const isKnown = corners.some(({ direction }) => dot(direction, star.direction) > Math.cos(0.2 * RADIANS));
        if (corners.length < MIN_STARS && !isKnown) corners.push(star);
      });
    }
    const points = fitIntoCircle(flatten(corners.map(({ direction }) => direction)));
    // From 1 for the brightest stars of the sky to 0.3 for the faintest that one can see.
    const getSize = magnitude => round(Math.max(0.3, Math.min(1, 1 - (magnitude - 0.5) / 6.5)));
    return { id, name, stars: points.map(([x, y], index) => [round(x), round(y), getSize(corners[index].magnitude)]), lines: segments };
  });
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const [, , folder, iconFile] = process.argv;
  if (!folder || !iconFile) throw new Error('Give the folder with the data of d3-celestial and the file with the icons.');
  const { icons } = JSON.parse(await readFile(iconFile, 'utf8'));
  const read = async file => JSON.parse(await readFile(join(folder, file), 'utf8'));
  const figures = buildFigures({
    lines: await read('constellations.lines.json'), stars: await read('stars.6.json'), starNames: await read('starnames.json'),
    // The names as they are on the maps.
    fullNames: JSON.parse(await readFile(new URL('../constellation_full_names.json', import.meta.url), 'utf8'))
  });
  const complete = figures.map(figure => ({ ...figure, symbol: buildSymbol(figure.id, icons) }));
  await writeFile(TARGET, `{"source":"d3-celestial and Game Icons, see emblems.LICENSE.txt","units":${UNITS},"figures":[\n${complete.map(figure => JSON.stringify(figure)).join(',\n')}\n]}\n`);
  console.log(`Wrote ${figures.length} figures.`);
}
