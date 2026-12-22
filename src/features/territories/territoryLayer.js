/**
 * @file Shows the space around each star. The cells of all stars up to some distance are one body: the 3D map shows
 * it from outside, and the sky maps show the same outer side as one sees it from within. Cells inside of it come to
 * light when that distance gets shorter. It is a background, like the seas and continents.
 */
import * as THREE from '../../vendor/three.js';
import { createRays, createSkyRays } from '../../render/engine/rays.js';
import { SegmentBuffer, createLineLayer } from '../../render/layers/lineLayer.js';
import { createDepthEraser, createSolidMesh } from '../../render/layers/volumeMesh.js';
import { cartesianToEquatorial, equatorialToCartesian } from '../../shared/celestialFrame.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getKnownDensity } from '../../shared/knownDensity.js';
import { getStarSystemName } from '../../shared/starUtils.js';
import { getViewpointPosition, getViewpointStarId } from '../../shared/viewpoint.js';
import { buildBorders, getSkinBorders, liftLines } from '../places/placeBorders.js';
import { getPlaceMap } from '../places/placeData.js';
import { createFaceFilter, createLineFilter, getDrawnSkins } from '../places/placeLayer.js';
import { getReliefColor, getReliefGradient } from '../places/placeRelief.js';
import { buildCell, getSystems } from './territoryModel.js';

const SKY_PIXELS = Object.freeze({ width: 1024, height: 512 });
/** Before everything else, but after the seas and continents. */
const BODY_ORDER = -1.7;
const LINE_ORDER = -1.45;
/** After planes, gas and other things that the body hides, and before stars, lines and text, which always show. */
const END_ORDER = 2.5;
/** Lines between two cells, and at the edges of a single one. */
const BORDER = Object.freeze({ width: 1.5, alpha: 0.75, color: Object.freeze({ r: 0.86, g: 0.9, b: 0.97 }) });
const CREASE = Object.freeze({ ...BORDER, width: 1, alpha: 0.2 });
/** While one cell is lit up, all others keep this share of their strength. */
const BACKGROUND = 0.2;
/** Light-years from the Sun within which it is known how many stars there are, so that space can be compared. */
const KNOWN_DISTANCE = 30;
/** Longest piece of a line on a sky map, in radians. */
const SKY_STEP = 0.03;
/** Lines lie a little outside of the faces, so that they are not hidden by them. */
const LIFT = 0.03;
/** On seas and continents the borders are weaker than their own coasts. */
const BORDER_ALPHA = 0.6;
/** Stars this far beyond the edge of the seas and continents can still be the closest ones there, in light-years. */
const NEIGHBOR_REACH = 7;
/** Length of the pieces of lines on the face of a cut, in light-years. */
const CUT_STEP = 0.4;
/** Colors of stars are bright. For large areas they are darker and paler. */
const DARKNESS = 0.62;
const PALENESS = 0.25;
const RELIEF_LIGHT = 1.25;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const getLength = a => Math.sqrt(dot(a, a));

let systems = null;
let shownBody = null;
const cells = new Map();

/** Tells which stars there are. All of them count. */
export function setTerritoryStars(stars) {
  const list = getSystems(stars);
  systems = { list, byName: new Map(list.map(system => [system.name, system])) };
  shownBody = null;
  cells.clear();
}

function getCell(system) {
  if (!cells.has(system)) {
    const cell = buildCell(system, systems.list);
    const distance = getLength(system.position);
    /** How many times as much space as the average it has, as far as enough stars are known. */
    cell.size = distance <= KNOWN_DISTANCE ? cell.volume * getKnownDensity(distance) : null;
    cells.set(system, cell);
  }
  return cells.get(system);
}

/** The cell of the system that a star belongs to, or null if there is none. */
export function getTerritory(star) {
  const system = star && systems?.byName.get(getStarSystemName(star));
  return system ? getCell(system) : null;
}

/** "412 cubic LY, 1.3 times the average", or null. */
export function describeTerritory(star) {
  const cell = getTerritory(star);
  if (!cell) return null;
  const { volume, size } = cell;
  return `${Math.round(volume).toLocaleString('en-US')} cubic LY${size ? `, ${size.toFixed(1)} times the average` : ''}`;
}

const toViewpoint = (faces, cell) => {
  const { x, y, z } = getViewpointPosition();
  return faces.map(({ normal, points }) => {
    const seen = points.map(point => [point[0] - x, point[1] - y, point[2] - z]);
    return { cell, normal, points: seen, height: dot(normal, seen[0]) };
  });
};

/**
 * The outer side of all cells between two distances from the viewpoint, and the whole cell of a selected star.
 * @returns {{ key: string, shown: Set<Object>, faces: Object[], lines: Object[], selected: Object|null }} `faces` belong to a `cell`.
 * `lines` go from one point to another, and `isBorder` tells whether another cell begins there. All points are seen
 * from the viewpoint.
 */
export function getTerritoryBody({ minDistance, maxDistance, territoryDistance }, selectedStar = null) {
  const { x, y, z } = getViewpointPosition();
  const [from, to] = [minDistance, Math.min(maxDistance, territoryDistance)];
  const chosen = getTerritory(selectedStar);
  const key = [getViewpointStarId(), from, to, chosen?.system.name].join();
  if (shownBody?.key === key) return shownBody;
  const shown = new Set(systems.list.filter(({ position }) => {
    const distance = getLength([position[0] - x, position[1] - y, position[2] - z]);
    return distance >= from && distance <= to;
  }));
  const faces = [...shown].flatMap(system => {
    const cell = getCell(system);
    return toViewpoint(cell.faces.filter(({ other }) => !shown.has(other)), cell);
  });
  const own = chosen && toViewpoint(chosen.faces, chosen);
  shownBody = { key, shown, faces, lines: getLines(faces), selected: own && { cell: chosen, faces: own, lines: getLines(own) } };
  return shownBody;
}

/** The edges of faces, each of them once, with the `normals` and `heights` of the faces that meet there. */
function getLines(faces) {
  const lines = new Map();
  const toKey = point => point.map(value => Math.round(value * 1e3)).join();
  faces.forEach(({ cell, normal, height, points }) => points.forEach((start, index) => {
    const end = points[(index + 1) % points.length];
    const key = [toKey(start), toKey(end)].sort().join('|');
    const known = lines.get(key);
    if (known) Object.assign(known, { isBorder: known.isBorder || known.cell !== cell, normals: [...known.normals, normal], heights: [...known.heights, height] });
    else lines.set(key, { cell, start, end, normals: [normal], heights: [height], isBorder: false });
  }));
  return [...lines.values()];
}

/** In the color of the star, or in those of the seas and continents: blue with much space, green to brown with little. */
function getTint({ system, size }, { territoryBySize }) {
  if (territoryBySize && size) return getReliefColor(-Math.log(size), true).map(value => value / 255 * RELIEF_LIGHT);
  const color = Object.values(hexToUnitRgb(system.star.displayColor ?? '#ffffff'));
  const mean = (color[0] + color[1] + color[2]) / 3;
  return color.map(value => (value + (mean - value) * PALENESS) * DARKNESS);
}

function buildFaces(faces, filters, options) {
  const [positions, normals, tints, indices] = [[], [], [], []];
  faces.forEach(({ cell, normal, points }) => {
    const first = positions.length / 3;
    const tint = getTint(cell, filters);
    points.forEach(point => { positions.push(...point); normals.push(...normal); tints.push(...tint); });
    for (let index = 2; index < points.length; index += 1) indices.push(first, first + index - 1, first + index);
  });
  return createSolidMesh({ positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices }, {
    tints: Float32Array.from(tints),
    grid: { cellSize: 1, radius: 0 },
    origin: { x: 0, y: 0, z: 0 },
    hasLines: false,
    renderOrder: BODY_ORDER,
    ...options
  });
}

function buildLines(lines, getStyle) {
  const segments = new SegmentBuffer();
  const lift = (point, normals) => {
    const [x, y, z] = point.map((value, axis) => value + LIFT * normals.reduce((sum, normal) => sum + normal[axis], 0));
    return { x, y, z };
  };
  lines.forEach(line => {
    const style = getStyle(line);
    if (style) segments.push(lift(line.start, line.normals), lift(line.end, line.normals), style);
  });
  return createLineLayer(segments, { renderOrder: LINE_ORDER });
}

/** The body in space, solid and lit. */
export function buildTerritories({ faces, lines, selected }, filters) {
  const group = new THREE.Group();
  const add = layer => { if (layer) group.add(layer); };
  if (selected) add(buildFaces(selected.faces, filters, { renderOrder: BODY_ORDER - 0.2 }));
  if (faces.length) add(buildFaces(faces, filters, { strength: selected ? BACKGROUND : 1 }));
  add(selected ? buildLines(selected.lines, () => BORDER) : buildLines(lines, ({ isBorder }) => (isBorder ? BORDER : CREASE)));
  add(createDepthEraser(END_ORDER));
  return group;
}

/** The borders where they cross the skins of seas and continents, like those of countries, and the face of a cut. */
export function buildTerritoryBorders({ shown, selected }, filters) {
  const { mapRadius } = getPlaceMap();
  const near = systems.list.filter(({ position }) => getLength(position) < mapRadius + NEIGHBOR_REACH);
  const wanted = new Set(selected ? [selected.cell.system] : shown);
  const areApart = (index, other) => wanted.has(near[index]) || wanted.has(near[other]);
  const lines = getDrawnSkins(filters).flatMap(({ skin, indices }) => {
    const { points } = skin;
    const count = points.length / 3;
    // The difference of two squared distances changes evenly along a line, so the borders are exact.
    const weights = new Float32Array(count * near.length);
    for (let corner = 0; corner < count; corner += 1) {
      const [x, y, z] = [points[corner * 3], points[corner * 3 + 1], points[corner * 3 + 2]];
      near.forEach(({ position }, index) => {
        weights[corner * near.length + index] = -((position[0] - x) ** 2 + (position[1] - y) ** 2 + (position[2] - z) ** 2);
      });
    }
    return liftLines(getSkinBorders({ points, indices }, weights, near.length, areApart), skin);
  });
  const group = new THREE.Group();
  const add = (borders, accepts) => {
    const layer = buildBorders(borders, accepts, { isDashed: false, alpha: BORDER_ALPHA, renderOrder: LINE_ORDER });
    if (layer) group.add(layer);
  };
  add(lines, createLineFilter(filters));
  if (filters.cutPlaces) add(getCutBorders([...wanted], filters.placeHeight), createFaceFilter(filters));
  return group;
}

/** Where the faces of some cells cross a height above the Sun, in short pieces. */
function getCutBorders(wanted, height) {
  return wanted.flatMap(system => getCell(system).faces.flatMap(({ points }) => {
    const crossings = points.flatMap((point, index) => {
      const next = points[(index + 1) % points.length];
      if (point[1] > height === next[1] > height) return [];
      const share = (height - point[1]) / (next[1] - point[1]);
      return [point.map((value, axis) => value + (next[axis] - value) * share)];
    });
    if (crossings.length !== 2) return [];
    const [from, to] = crossings;
    const steps = Math.max(1, Math.ceil(getLength([to[0] - from[0], to[1] - from[1], to[2] - from[2]]) / CUT_STEP));
    return [Array.from({ length: steps + 1 }, (_, index) => (
      from.map((value, axis) => value + (to[axis] - value) * index / steps + (axis === 1 ? 2 * LIFT : 0))
    ))];
  }));
}

/**
 * Which face one looks at in every direction, as its position in the list counted from 1 in a picture of the sky.
 *
 * No face hides another one. On the way outward from the viewpoint, the space of a star is only ever followed by that of
 * a star farther away from it. So the way leaves the space of all stars up to some distance exactly once.
 */
function lookAtFaces(faces, { width, height }) {
  const numbers = new Uint16Array(width * height);
  faces.forEach(({ points, normal, height: offset }, position) => {
    // From within, one looks at the inner side of faces that point away.
    if (offset <= 0) return;
    const directions = points.map(point => point.map(value => value / getLength(point)));
    const middle = [0, 1, 2].map(axis => directions.reduce((sum, direction) => sum + direction[axis], 0));
    const center = middle.map(value => value / getLength(middle));
    const reach = Math.acos(Math.max(-1, Math.min(...directions.map(direction => dot(direction, center)))));
    const { ra, dec } = cartesianToEquatorial(...center);
    const sides = directions.map((direction, index) => cross(direction, directions[(index + 1) % directions.length]));
    const turn = Math.sign(dot(sides[0], center)) || 1;
    const rowOf = angle => (0.5 - angle / Math.PI) * height - 0.5;
    const isAtPole = Math.abs(dec) + reach >= Math.PI / 2 - 0.01;
    const halfWidth = isAtPole ? Math.PI : Math.asin(Math.min(1, Math.sin(reach) / Math.cos(dec)));
    const [first, last] = [Math.floor((ra - halfWidth) / 2 / Math.PI * width), Math.ceil((ra + halfWidth) / 2 / Math.PI * width)];
    for (let row = Math.max(0, Math.floor(rowOf(dec + reach))); row <= Math.min(height - 1, Math.ceil(rowOf(dec - reach))); row += 1) {
      const declination = (0.5 - (row + 0.5) / height) * Math.PI;
      for (let column = first; column <= Math.min(last, first + width - 1); column += 1) {
        const { x, y, z } = equatorialToCartesian((column + 0.5) / width * 2 * Math.PI, declination);
        const direction = [x, y, z];
        if (dot(normal, direction) <= 0 || sides.some(side => dot(side, direction) * turn < 0)) continue;
        numbers[row * width + ((column % width) + width) % width] = position + 1;
      }
    }
  });
  return numbers;
}

/** What one sees of the body from within, kept until it changes. A cell around the viewpoint is seen everywhere. */
function lookAround(body) {
  body.seen ??= {
    numbers: lookAtFaces(body.faces, SKY_PIXELS),
    selected: body.selected?.faces.some(({ height }) => height < 0) ? lookAtFaces(body.selected.faces, SKY_PIXELS) : null
  };
  return body.seen;
}

/** Paints the cells onto the shared picture of the sky. */
export function paintTerritories(skyOverlay, body, filters) {
  const { numbers, selected } = lookAround(body);
  const toBytes = cell => getTint(cell, filters).map(value => 255 * value);
  const colors = body.faces.map(({ cell }) => toBytes(cell));
  const own = selected && toBytes(body.selected.cell);
  skyOverlay.paintImage(SKY_PIXELS, ({ data }) => numbers.forEach((number, index) => {
    const isLit = selected?.[index];
    if (!number && !isLit) return;
    const color = isLit ? own : colors[number - 1];
    const light = selected && !isLit ? BACKGROUND * 2 : 1;
    color.forEach((value, channel) => { data[index * 4 + channel] = value * light; });
    data[index * 4 + 3] = 255 * filters.territoryOpacity;
  }));
}

/** The lines between cells on a sky map, or around the selected one. */
export function buildTerritoryLines(projection, body) {
  const segments = new SegmentBuffer();
  const isFar = height => height > 0;
  // The outline of a single cell is where its near and its far side meet.
  const lines = lookAround(body).selected
    ? body.selected.lines.filter(({ heights }) => heights.some(isFar) && !heights.every(isFar))
    : body.lines.filter(({ isBorder, heights }) => isBorder && heights.some(isFar));
  lines.forEach(({ start, end }) => {
    const [from, to] = [start, end].map(point => point.map(value => value / getLength(point)));
    const steps = Math.max(1, Math.ceil(Math.acos(Math.min(1, dot(from, to))) / SKY_STEP));
    const points = Array.from({ length: steps + 1 }, (_, index) => {
      const { ra, dec } = cartesianToEquatorial(...start.map((value, axis) => value + (end[axis] - value) * index / steps));
      return projection.getSkyPoint(ra, dec);
    });
    points.slice(1).forEach((next, index) => projection.addSegment(segments, points[index], next, BORDER));
  });
  return createLineLayer(segments, { renderOrder: 1.4 });
}

/** Creates a function that finds the star around which a point of the page lies, or null. */
export function createTerritoryFinder(projection, body) {
  return ({ canvas, camera }, clientX, clientY) => {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    const [x, y] = [clientX - left, clientY - top];
    const face = projection.isSky
      ? findOnSky(body, createSkyRays(projection, camera, width, height)(x, y))
      : findInSpace(body, camera, width, height, x, y);
    return face?.cell.system.star ?? null;
  };
}

function findOnSky(body, direction) {
  if (!direction) return null;
  const { numbers } = lookAround(body);
  const { width, height } = SKY_PIXELS;
  const row = Math.max(0, Math.min(height - 1, Math.floor((0.5 - direction.dec / Math.PI) * height)));
  return body.faces[numbers[row * width + Math.floor(direction.ra / 2 / Math.PI * width) % width] - 1];
}

/** The nearest face that looks toward the viewer. */
function findInSpace({ faces }, camera, width, height, left, top) {
  const ray = {};
  createRays(camera, width, height, ray)(left, top);
  const [origin, way] = [[ray.x, ray.y, ray.z], [ray.right, ray.up, ray.back]];
  let nearest = null;
  let closest = Infinity;
  faces.forEach(face => {
    const steepness = dot(face.normal, way);
    if (steepness >= 0) return;
    const distance = (face.height - dot(face.normal, origin)) / steepness;
    if (distance <= 0 || distance >= closest) return;
    const hit = origin.map((value, axis) => value + way[axis] * distance);
    const isInside = face.points.every((point, index) => {
      const next = face.points[(index + 1) % face.points.length];
      const [side, inner] = [next, hit].map(other => other.map((value, axis) => value - point[axis]));
      return dot(cross(side, inner), face.normal) >= 0;
    });
    if (isInside) [nearest, closest] = [face, distance];
  });
  return nearest;
}

/** The colors of the cells, for the legend. Those of the stars are explained already. */
export const getTerritoryLegend = ({ territoryBySize }) => (
  territoryBySize ? [{ labelBefore: 'Much space around a star', gradient: getReliefGradient(true).slice(1), label: 'little' }] : []
);
