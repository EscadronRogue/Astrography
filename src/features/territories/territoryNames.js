/**
 * @file The names of stars and empires written across their space, see areaText.js, and whose space lies under a point
 * of the screen.
 */
import * as THREE from '../../vendor/three.js';
import { AREA_STYLES, TEXT_STYLES } from '../../render/mapStyle.js';
import { createRays, createSkyRays } from '../../render/engine/rays.js';
import { interpolateHexColor } from '../../shared/colorParsing.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { getRows } from '../places/placeLabels.js';
import { getCell } from './territoryData.js';
import { toViewpoint } from './territoryRegions.js';
import { getFaceOnSky, isSelectedOnSky } from './territorySky.js';

const CELL_NAME = Object.freeze({ ...AREA_STYLES.part, minSize: 9, maxSize: 18, maxSpread: 1.3, color: '#f3f5fb' });
/** Rows of text above the name of an empire that its emblem takes. */
const EMBLEM_ROWS = 2;
/** Strength of the names of empires while one cell is lit up. */
const BACKGROUND_TEXT = 0.3;
/** Width of the fields in which the 3D map is looked at, in pixels. */
const FIELD = 6;
/** Distance of names from the faces below them, in light-years. Names bend smoothly over edges, which would hide them. */
const LIFT = 0.3;
/** Letters that still lie this far below a face are drawn in front of it, in light-years. */
const REACH = 3;
/** Cells have sharp edges. Names go over them in a wide bend. */
const SMOOTHING = 40;
/** Names keep away from the edge of the globe, where they would be seen at a very flat angle. */
const MIN_FACING = 0.3;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The names of all regions for AreaText.setAreas(). While a cell is selected, its star has its usual name. */
export function getTerritoryAreas({ regions, selected }) {
  return regions.map(({ number, key, name, color, empire }) => {
    const style = empire ? AREA_STYLES.body : CELL_NAME;
    return {
      ...style,
      // A new name is written anew.
      key: `${key} ${name}`,
      numbers: new Set([number]),
      openNumbers: null,
      rows: getRows(empire ? name.toUpperCase() : name),
      emblemRows: empire ? EMBLEM_ROWS : 0,
      empire,
      isRepeated: Boolean(empire),
      isInside: false,
      color: empire ? interpolateHexColor(color, '#ffffff', 0.86) : style.color,
      isStrong: Boolean(empire),
      reach: REACH,
      smoothing: SMOOTHING,
      alpha: selected ? BACKGROUND_TEXT : 1
    };
  });
}

/**
 * The empires as { empire, place, alpha } at the star closest to the middle of each, for maps on which their names
 * cannot be written across their territory.
 */
export function getEmpireMarks({ regions, selected }, projection) {
  return regions.filter(({ empire }) => empire).flatMap(({ empire, systems }) => {
    const { x, y, z } = getViewpointPosition();
    // On the sky, the viewpoint has no direction.
    const positions = systems.map(({ position }) => new THREE.Vector3(...position).sub({ x, y, z })).filter(position => !projection.isSky || position.length() > 0.01);
    if (!positions.length) return [];
    const middle = positions.reduce((sum, position) => sum.add(position), new THREE.Vector3()).divideScalar(positions.length);
    const [closest] = positions.sort((left, right) => left.distanceTo(middle) - right.distanceTo(middle));
    return [{ empire, place: projection.getPlace(closest), alpha: selected ? BACKGROUND_TEXT : 1 }];
  });
}

export const getEmpireLabels = marks => marks.map(({ empire, place: { x, y, z }, alpha }) => ({
  ...TEXT_STYLES.cloud, x, y, z, centered: true, key: `empire ${empire.id}`, text: empire.name, color: interpolateHexColor(empire.color, '#ffffff', 0.6), alpha: 0.95 * alpha
}));

/** Which face one sees in every field of the screen. */
function lookAtScreen(faces, camera, width, height) {
  const [columns, rows] = [Math.ceil(width / FIELD), Math.ceil(height / FIELD)];
  const numbers = new Uint16Array(columns * rows);
  const distances = new Float32Array(columns * rows).fill(Infinity);
  const ray = {};
  const setRay = createRays(camera, width, height, ray);
  const rays = new Float32Array(columns * rows * 6);
  for (let index = 0; index < columns * rows; index += 1) {
    setRay((index % columns + 0.5) * FIELD, (Math.floor(index / columns) + 0.5) * FIELD);
    rays.set([ray.x, ray.y, ray.z, ray.right, ray.up, ray.back], index * 6);
  }
  const m = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements;
  const NEAR = 0.01;
  faces.forEach(({ points, normal, height: offset }, position) => {
    const corners = points.map(([x, y, z]) => [
      m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[3] * x + m[7] * y + m[11] * z + m[15]
    ]);
    // Without the part behind the viewer.
    const seen = corners.flatMap((corner, index) => {
      const next = corners[(index + 1) % corners.length];
      const [own, other] = [corner[2] - NEAR, next[2] - NEAR];
      const share = own / (own - other);
      return [...(own > 0 ? [corner] : []), ...(own > 0 !== other > 0 ? [corner.map((value, axis) => value + (next[axis] - value) * share)] : [])];
    }).map(([x, y, w]) => [(x / w + 1) / 2 * width / FIELD, (1 - y / w) / 2 * height / FIELD]);
    if (seen.length < 3) return;
    const tops = seen.map(([, y]) => y);
    for (let row = Math.max(0, Math.floor(Math.min(...tops))); row <= Math.min(rows - 1, Math.floor(Math.max(...tops))); row += 1) {
      let [left, right] = [Infinity, -Infinity];
      seen.forEach(([x, y], index) => {
        const [nextX, nextY] = seen[(index + 1) % seen.length];
        if (y > row + 0.5 === nextY > row + 0.5) return;
        const crossing = x + (nextX - x) * (row + 0.5 - y) / (nextY - y);
        left = Math.min(left, crossing);
        right = Math.max(right, crossing);
      });
      for (let column = Math.max(0, Math.round(left)); column < Math.min(columns, Math.round(right)); column += 1) {
        const index = row * columns + column;
        const steepness = normal[0] * rays[index * 6 + 3] + normal[1] * rays[index * 6 + 4] + normal[2] * rays[index * 6 + 5];
        // Only faces that look toward the viewer are seen from outside.
        if (steepness >= 0) continue;
        const distance = (offset - normal[0] * rays[index * 6] - normal[1] * rays[index * 6 + 1] - normal[2] * rays[index * 6 + 2]) / steepness;
        if (distance <= 0 || distance >= distances[index]) continue;
        distances[index] = distance;
        numbers[index] = position + 1;
      }
    }
  });
  return { numbers, distances, columns, rows };
}

function createSpaceCast(faces, camera, width, height) {
  const { numbers, distances, columns, rows } = lookAtScreen(faces, camera, width, height);
  const ray = {};
  const setRay = createRays(camera, width, height, ray);
  return (left, top, out, isExact) => {
    Object.assign(out, { number: 0, layer: 0, distance: 0, isBack: false });
    const [column, row] = [Math.floor(left / FIELD), Math.floor(top / FIELD)];
    if (column < 0 || row < 0 || column >= columns || row >= rows) return;
    const index = row * columns + column;
    const face = faces[numbers[index] - 1];
    if (!face) return;
    out.number = face.region.number;
    out.distance = distances[index];
    if (!isExact) return;
    setRay(left, top);
    const { normal, height: offset } = face;
    const [origin, way] = [[ray.x, ray.y, ray.z], [ray.right, ray.up, ray.back]];
    const distance = (offset - dot(normal, origin)) / dot(normal, way);
    out.point = origin.map((value, axis) => value + way[axis] * distance + normal[axis] * LIFT);
    out.normal = normal;
  };
}

function createSkyCast(projection, territories, camera, width, height) {
  const look = createSkyRays(projection, camera, width, height);
  return (left, top, out, isExact) => {
    Object.assign(out, { number: 0, layer: 0, distance: 0, isBack: false });
    const hit = look(left, top);
    if (!hit || hit.steepness < MIN_FACING) return;
    out.number = getFaceOnSky(territories, hit)?.region.number ?? 0;
    if (!isExact) return;
    out.point = [hit.point.x, hit.point.y, hit.point.z];
    out.normal = hit.normal;
  };
}

/** Creates the function that AreaText.setAreas() needs to see which region is where. `body` is what the 3D map shows. */
export const createTerritoryCast = (projection, territories, body) => (camera, width, height) => (
  projection.isSky
    ? createSkyCast(projection, territories, camera, width, height)
    : createSpaceCast(body.seen, camera, width, height)
);

/** The nearest face under a point of the screen that looks toward the viewer, or null. */
function findFace(faces, camera, width, height, left, top) {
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
      const [a, b] = [next, hit].map(other => other.map((value, axis) => value - point[axis]));
      return dot([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], face.normal) >= 0;
    });
    if (isInside) [nearest, closest] = [face, distance];
  });
  return nearest;
}

/**
 * Creates a function that finds the system in whose space a point of the page lies, or null. The selected cell is
 * found through its neighbors, and they are found around it.
 */
export function createTerritoryFinder(projection, territories, body) {
  const { selected, neighbors } = territories;
  const getFaces = system => toViewpoint(getCell(system).faces).map(face => ({ ...face, system }));
  const own = selected && !projection.isSky ? getFaces(selected.system) : [];
  const around = projection.isSky ? [] : neighbors.flatMap(({ system }) => getFaces(system));
  return ({ canvas, camera }, clientX, clientY) => {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    const [x, y] = [clientX - left, clientY - top];
    if (projection.isSky) {
      const direction = createSkyRays(projection, camera, width, height)(x, y);
      if (!direction) return null;
      return isSelectedOnSky(territories, direction) ? selected.system : getFaceOnSky(territories, direction)?.cell.system ?? null;
    }
    const find = faces => findFace(faces, camera, width, height, x, y);
    return find(own)?.system ?? find(around)?.system ?? find(body.seen)?.cell.system ?? null;
  };
}
