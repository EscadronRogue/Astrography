/**
 * @file Regions of stars and empires on the sky maps, as one sees them from the viewpoint. Where several of them lie
 * behind each other the farthest one counts, which is also the one that the 3D map shows from outside. The space
 * around the viewpoint itself lies in every direction, so it is left out.
 */
import { SegmentBuffer, createLineLayer } from '../../render/layers/lineLayer.js';
import { cartesianToDirection, directionToCartesian } from '../../shared/celestialFrame.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getCell } from './territoryData.js';
import { getLines, getRegionBody, toViewpoint } from './territoryRegions.js';

const SKY_PIXELS = Object.freeze({ width: 1024, height: 512 });
const LINE_ORDER = 1.4;
const WHITE = Object.freeze({ r: 0.93, g: 0.95, b: 1 });
const BORDER = Object.freeze({ width: 1.1, alpha: 0.5 });
const EMPIRE_BORDER = Object.freeze({ width: 1.5, alpha: 0.8 });
const OUTLINE = Object.freeze({ width: 1.3, alpha: 0.85, color: WHITE });
/** While one cell is lit up, empires keep this share of their strength. */
const BACKGROUND = 0.3;
const SELECTED_ALPHA = 0.45;
/** Longest piece of a line, and how far beside it one looks whether something else begins there, in radians. */
const STEP = 0.03;
const BESIDE = 1.3 * Math.PI / SKY_PIXELS.height;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = a => { const length = Math.sqrt(dot(a, a)) || 1; return [a[0] / length, a[1] / length, a[2] / length]; };
const mixWithWhite = ({ r, g, b }, share) => ({ r: r + (1 - r) * share, g: g + (1 - g) * share, b: b + (1 - b) * share });
/** Whether the viewpoint lies inside of a cell. */
const isAround = faces => faces.every(({ height }) => height > 0);

function getIndex({ longitude, latitude }) {
  const { width, height } = SKY_PIXELS;
  const row = Math.max(0, Math.min(height - 1, Math.floor((0.5 - latitude / Math.PI) * height)));
  return row * width + Math.floor(longitude / 2 / Math.PI * width) % width;
}

/** Which face is the farthest in every direction, as its position in the list counted from 1 in a picture of the sky. */
function lookAtFaces(faces) {
  const { width, height } = SKY_PIXELS;
  const numbers = new Uint16Array(width * height);
  const distances = new Float32Array(width * height);
  faces.forEach(({ points, normal, height: offset }, position) => {
    // From within, one looks at the inner side of faces that point away.
    if (offset <= 0) return;
    const directions = points.map(normalize);
    const center = normalize([0, 1, 2].map(axis => directions.reduce((sum, direction) => sum + direction[axis], 0)));
    const reach = Math.acos(Math.max(-1, Math.min(...directions.map(direction => dot(direction, center)))));
    const { longitude, latitude } = cartesianToDirection(...center);
    const sides = directions.map((direction, index) => cross(direction, directions[(index + 1) % directions.length]));
    const turn = Math.sign(dot(sides[0], center)) || 1;
    const rowOf = angle => (0.5 - angle / Math.PI) * height - 0.5;
    const isAtPole = Math.abs(latitude) + reach >= Math.PI / 2 - 0.01;
    const halfWidth = isAtPole ? Math.PI : Math.asin(Math.min(1, Math.sin(reach) / Math.cos(latitude)));
    const [first, last] = [Math.floor((longitude - halfWidth) / 2 / Math.PI * width), Math.ceil((longitude + halfWidth) / 2 / Math.PI * width)];
    for (let row = Math.max(0, Math.floor(rowOf(latitude + reach))); row <= Math.min(height - 1, Math.ceil(rowOf(latitude - reach))); row += 1) {
      const latitude = (0.5 - (row + 0.5) / height) * Math.PI;
      for (let column = first; column <= Math.min(last, first + width - 1); column += 1) {
        const { x, y, z } = directionToCartesian((column + 0.5) / width * 2 * Math.PI, latitude);
        const direction = [x, y, z];
        const steepness = dot(normal, direction);
        if (steepness <= 0 || sides.some(side => dot(side, direction) * turn < 0)) continue;
        const index = row * width + ((column % width) + width) % width;
        const distance = offset / steepness;
        if (distance <= distances[index]) continue;
        distances[index] = distance;
        numbers[index] = position + 1;
      }
    }
  });
  return numbers;
}

/** The regions on the sky, kept until they change: `faces` with a picture of their `numbers`, and the selected cell. */
export function lookAtRegions(territories) {
  if (!territories.sky) {
    const { regionOf } = territories;
    const around = [...regionOf.keys()].find(system => isAround(toViewpoint(getCell(system).faces)));
    const faces = getRegionBody(territories).faces.filter(({ cell }) => cell.system !== around);
    const { selected } = territories;
    const own = selected ? toViewpoint(getCell(selected.system).faces) : [];
    territories.sky = { faces, numbers: lookAtFaces(faces), selected: selected && !isAround(own) ? { faces: own, numbers: lookAtFaces(own) } : null };
  }
  return territories.sky;
}

/** The face of a region in a direction, or undefined. */
export function getFaceOnSky(territories, direction) {
  const { faces, numbers } = lookAtRegions(territories);
  return faces[numbers[getIndex(direction)] - 1];
}

/** Whether the selected cell lies in a direction. */
export const isSelectedOnSky = (territories, direction) => Boolean(lookAtRegions(territories).selected?.numbers[getIndex(direction)]);

/**
 * Paints the regions onto the shared picture of the sky.
 * @param {Function} getColor - (region, cell) → { r, g, b }
 * @param {Function} getOpacity - (region) → from 0 to 1
 */
export function paintRegions(skyOverlay, territories, { getColor, getOpacity }) {
  const { faces, numbers, selected } = lookAtRegions(territories);
  const toBytes = ({ r, g, b }) => [255 * r, 255 * g, 255 * b];
  const strength = territories.selected ? BACKGROUND : 1;
  const colors = faces.map(({ region, cell }) => [...toBytes(getColor(region, cell)), 255 * getOpacity(region) * strength]);
  const own = territories.selected && [...toBytes(mixWithWhite(hexToUnitRgb(territories.selected.color), 0.1)), 255 * SELECTED_ALPHA];
  skyOverlay.paintImage(SKY_PIXELS, ({ data }) => numbers.forEach((number, index) => {
    if (selected?.numbers[index]) data.set(own, index * 4);
    else if (number) data.set(colors[number - 1], index * 4);
  }));
}

/** Calls `visit(from, to, middle, beside, line)` for short pieces of lines, all of them directions as [x, y, z]. */
function cutLines(lines, visit) {
  lines.forEach(line => {
    const { start, end } = line;
    const steps = Math.max(1, Math.ceil(Math.acos(Math.min(1, dot(normalize(start), normalize(end)))) / STEP));
    const points = Array.from({ length: steps + 1 }, (_, index) => start.map((value, axis) => value + (end[axis] - value) * index / steps));
    points.slice(1).forEach((next, index) => {
      const [from, to] = [normalize(points[index]), normalize(next)];
      const middle = normalize(from.map((value, axis) => value + to[axis]));
      visit(from, to, middle, normalize(cross(from, to)), line);
    });
  });
}

const isFar = height => height > 0;

/** The borders of the regions on a sky map, or the outline of the selected cell. */
export function buildRegionLines(projection, territories) {
  const segments = new SegmentBuffer();
  const toPoint = direction => { const { longitude, latitude } = cartesianToDirection(...direction); return projection.getMapPoint(longitude, latitude); };
  const { faces, selected } = lookAtRegions(territories);
  // Whatever lies behind something else does not count, so one looks which region is seen on both sides of a line.
  const getRegion = (middle, beside, side) => (
    getFaceOnSky(territories, cartesianToDirection(...middle.map((value, axis) => value + beside[axis] * BESIDE * side)))?.region
  );
  // Between two regions, or where one ends in front of another.
  const lines = getLines(faces).filter(({ regions, heights }) => heights.some(isFar) && (regions.length > 1 || heights.length < 2 || !heights.every(isFar)));
  cutLines(lines, (from, to, middle, beside, { regions }) => {
    const [left, right] = [-1, 1].map(side => getRegion(middle, beside, side));
    // Other lines can end or cross here, and would leave a small piece.
    if (left === right || !regions.every(region => region === left || region === right)) return;
    const empires = [left, right].filter(region => region?.empire);
    const color = empires.length === 1 ? mixWithWhite(hexToUnitRgb(empires[0].color), 0.4) : WHITE;
    const style = empires.length ? EMPIRE_BORDER : BORDER;
    projection.addSegment(segments, toPoint(from), toPoint(to), { ...style, color, alpha: style.alpha * (territories.selected ? BACKGROUND : 1) });
  });
  if (selected) addOutline(segments, projection, selected.faces);
  return createLineLayer(segments, { renderOrder: LINE_ORDER });
}

/** The outline of a single cell is where its near and its far side meet. */
function addOutline(segments, projection, faces) {
  const lines = getLines(faces).filter(({ heights }) => heights.some(isFar) && !heights.every(isFar));
  cutLines(lines, (from, to) => {
    const [start, end] = [from, to].map(direction => { const { longitude, latitude } = cartesianToDirection(...direction); return projection.getMapPoint(longitude, latitude); });
    projection.addSegment(segments, start, end, OUTLINE);
  });
}

/** The outline of the cell that the pointer is on, or null around the viewpoint. */
export function buildCellOutlineOnSky(projection, system) {
  const segments = new SegmentBuffer();
  addOutline(segments, projection, toViewpoint(getCell(system).faces));
  return createLineLayer(segments, { renderOrder: LINE_ORDER + 0.05 });
}
