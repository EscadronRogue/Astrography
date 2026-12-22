/**
 * @file Regions of stars and empires in the 3D map: as solid bodies like countries, one cell alone as glass, and as
 * borders on seas and continents. All of it is a background: stars, lines and names are drawn on top.
 */
import * as THREE from '../../vendor/three.js';
import { SegmentBuffer, createLineLayer } from '../../render/layers/lineLayer.js';
import { createDepthEraser, createGasMesh, createSolidMesh } from '../../render/layers/volumeMesh.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { buildBorders, getSkinBorders, liftLines } from '../places/placeBorders.js';
import { createFaceFilter, createLineFilter, getDrawnSkins } from '../places/placeLayer.js';
import { getCell, getNeighbors } from './territoryData.js';
import { getLines, toViewpoint } from './territoryRegions.js';

/** Before everything else, but after the seas and continents. */
const BODY_ORDER = -1.7;
const LINE_ORDER = -1.45;
/** After planes, gas and other things that bodies hide, and before stars, lines and text, which always show. */
const END_ORDER = 2.5;
const WHITE = Object.freeze({ r: 0.93, g: 0.95, b: 1 });
/** Lines between two regions, around empires, and at the edges of a single cell. */
const BORDER = Object.freeze({ width: 1.1, alpha: 0.5 });
const EMPIRE_BORDER = Object.freeze({ width: 1.5, alpha: 0.8 });
const CREASE = Object.freeze({ width: 1, alpha: 0.1 });
const GLASS_EDGE = Object.freeze({ width: 1.3, alpha: 0.8 });
const NEIGHBOR_EDGE = Object.freeze({ width: 1, alpha: 0.25 });
/** While one cell is lit up, empires keep this share of their strength. */
const BACKGROUND = 0.2;
/** Lines lie a little outside of the faces, so that they are not hidden by them. */
const LIFT = 0.03;
/** On seas and continents the borders are weaker than their own coasts. */
const GROUND_BORDER_ALPHA = 0.6;
/** Length of the pieces of lines on the face of a cut, in light-years. */
const CUT_STEP = 0.4;

const mixWithWhite = ({ r, g, b }, share) => ({ r: r + (1 - r) * share, g: g + (1 - g) * share, b: b + (1 - b) * share });
const getLength = ([x, y, z]) => Math.hypot(x, y, z);

function getSurface(faces, getColor) {
  const [positions, normals, tints, indices] = [[], [], [], []];
  faces.forEach(face => {
    const first = positions.length / 3;
    const { r, g, b } = getColor(face);
    face.points.forEach(point => { positions.push(...point); normals.push(...face.normal); tints.push(r, g, b); });
    for (let index = 2; index < face.points.length; index += 1) indices.push(first, first + index - 1, first + index);
  });
  return {
    surface: { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices },
    options: { tints: Float32Array.from(tints), grid: { cellSize: 1, radius: 0 }, origin: { x: 0, y: 0, z: 0 }, hasLines: false }
  };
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

function getLineStyle({ regions, isSeam }, hasGap) {
  if (isSeam) return null;
  const empire = regions.find(region => region.empire);
  // Between two empires the line is white, and belongs to both.
  if (empire && (hasGap || regions.length > 1 || regions[0].empire)) {
    const color = regions.filter(region => region.empire).length > 1 ? WHITE : mixWithWhite(hexToUnitRgb(empire.color), 0.45);
    return regions.length > 1 ? { ...EMPIRE_BORDER, color } : { ...CREASE, color, alpha: hasGap ? 0.4 : 0.16 };
  }
  if (hasGap) return { ...BORDER, width: 1, alpha: 0.4, color: mixWithWhite(hexToUnitRgb(regions[0].color), 0.55) };
  return { ...(regions.length > 1 ? BORDER : CREASE), color: WHITE };
}

/**
 * All regions, solid and lit. With a gap they come apart, so that one sees between them.
 * @param {Object} body - From getRegionBody() or getRegionSlice().
 * @param {Function} options.getColor - (region, cell) → { r, g, b }
 */
export function buildRegions({ solid, lines }, { hasGap, isFaint, getColor }) {
  if (!solid.length) return null;
  const group = new THREE.Group();
  const { surface, options } = getSurface(solid, ({ region, cell }) => getColor(region, cell));
  const strength = isFaint ? BACKGROUND : 1;
  group.add(createSolidMesh(surface, { ...options, renderOrder: BODY_ORDER, strength }));
  if (!isFaint) group.add(buildLines(lines, line => getLineStyle(line, hasGap)));
  group.add(createDepthEraser(END_ORDER));
  return group;
}

/** One cell as glass, with its star inside and the outlines of all cells around it. */
export function buildGlassCell({ selected, neighbors }) {
  const group = new THREE.Group();
  const color = mixWithWhite(hexToUnitRgb(selected.color), 0.2);
  const faces = toViewpoint(getCell(selected.system).faces);
  const { surface, options } = getSurface(faces, () => color);
  group.add(createGasMesh(surface, { ...options, strength: 1.1, renderOrder: BODY_ORDER + 0.1 }));
  neighbors.forEach(neighbor => {
    const tint = hexToUnitRgb(neighbor.color);
    group.add(buildLines(getLines(toViewpoint(getCell(neighbor.system).faces)), () => ({ ...NEIGHBOR_EDGE, color: tint })));
  });
  group.add(buildLines(getLines(faces), () => ({ ...GLASS_EDGE, color: mixWithWhite(color, 0.5) })));
  return group;
}

/** The edges of the cell that the pointer is on. */
export const buildCellOutline = system => buildLines(getLines(toViewpoint(getCell(system).faces)), () => ({ ...GLASS_EDGE, color: WHITE }));

/** The borders where they cross the skins of seas and continents, like those of countries, and the face of a cut. */
export function buildGroundBorders({ regions, regionOf, selected }, filters) {
  // The borders of a cell are where one of its neighbors is as close, so no others are needed.
  const inside = selected ? [selected.system] : [...regionOf.keys()];
  const near = [...new Set(inside.flatMap(system => [system, ...getNeighbors(system)]))];
  const middle = getViewpointPosition().toArray();
  const places = near.map(({ position }) => position.map((value, axis) => value - middle[axis]));
  /** Number of the region each of them belongs to, or 0. */
  const numbers = near.map(system => (selected ? Number(system === selected.system) : regionOf.get(system)?.number ?? 0));
  const isEmpire = number => !selected && Boolean(regions[number - 1]?.empire);
  const skins = getDrawnSkins(filters).map(({ skin, indices }) => {
    const { points } = skin;
    const count = points.length / 3;
    // The difference of two squared distances changes evenly along a line, so the borders are exact.
    const weights = new Float32Array(count * near.length);
    for (let corner = 0; corner < count; corner += 1) {
      const [x, y, z] = [points[corner * 3], points[corner * 3 + 1], points[corner * 3 + 2]];
      places.forEach(([right, up, back], index) => {
        weights[corner * near.length + index] = -((right - x) ** 2 + (up - y) ** 2 + (back - z) ** 2);
      });
    }
    return { skin, find: areApart => liftLines(getSkinBorders({ points, indices }, weights, near.length, areApart), skin) };
  });
  const group = new THREE.Group();
  const add = (lines, accepts, style) => {
    const layer = buildBorders(lines, accepts, { isDashed: false, renderOrder: LINE_ORDER, ...style });
    if (layer) group.add(layer);
  };
  const [onGround, onFace] = [createLineFilter(filters), filters.cutPlaces && createFaceFilter(filters)];
  const addAll = (isBorder, systems, style) => {
    add(skins.flatMap(({ find }) => find((index, other) => numbers[index] !== numbers[other] && isBorder(numbers[index], numbers[other]))), onGround, style);
    if (onFace) add(getCutBorders(systems, filters.placeHeight, isBorder, system => numbers[near.indexOf(system)] ?? 0), onFace, style);
  };
  const members = near.filter((_, index) => numbers[index]);
  addAll((number, other) => !isEmpire(number) && !isEmpire(other), members, { alpha: GROUND_BORDER_ALPHA });
  regions.filter(({ empire }) => empire && !selected).forEach(({ number, color, systems }) => {
    addAll((own, other) => own === number || other === number, systems, { color: mixWithWhite(hexToUnitRgb(color), 0.35), width: EMPIRE_BORDER.width, alpha: 1 });
  });
  return group;
}

/** Where the borders of some cells cross a height above the viewpoint, in short pieces. */
function getCutBorders(systems, height, isBorder, getNumber) {
  return systems.flatMap(system => toViewpoint(getCell(system).faces).filter(({ other }) => (
    getNumber(system) !== getNumber(other) && isBorder(getNumber(system), getNumber(other))
  )).flatMap(({ points }) => {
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
