/**
 * @file The space around each star system: every point that is closer to it than to any other one (Voronoi cells).
 *
 * All systems of the catalogue count, also those that are not shown. Otherwise the space of stars at the edge of
 * what is shown would look much larger than it is.
 */
import { getStarSystemName } from '../../shared/starUtils.js';

/** Half the width of the cube that a cell is cut from, in light-years. Farther out there would be nothing to cut it. */
const LIMIT = 60;
/** Light-years within which neighbors are looked for at first. */
const FIRST_REACH = 14;
/** Corners closer together than this are one, in light-years. */
const TOLERANCE = 1e-7;

const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const getLength = a => Math.sqrt(dot(a, a));

/** All systems as { name, star, position } with their brightest star and its place seen from the Sun. */
export function getSystems(stars) {
  const systems = new Map();
  stars.forEach(star => {
    if (!star.helioPosition) return;
    const name = getStarSystemName(star);
    const magnitude = star.absoluteMagnitude ?? Infinity;
    if (systems.has(name) && systems.get(name).magnitude <= magnitude) return;
    const { x, y, z } = star.helioPosition;
    systems.set(name, { name, star, magnitude, position: [x, y, z] });
  });
  return [...systems.values()];
}

/** The six sides of a cube around the origin, with corners in order when seen from outside. */
function createCube(half) {
  return [0, 1, 2].flatMap(axis => [-1, 1].map(side => {
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
      const corner = [0, 0, 0];
      corner[axis] = side * half;
      corner[(axis + 1) % 3] = u * half;
      corner[(axis + 2) % 3] = v * half;
      return corner;
    });
    const normal = [0, 0, 0];
    normal[axis] = side;
    return { other: null, normal, offset: half, points: side > 0 ? corners : corners.reverse() };
  }));
}

/** Cuts off what lies beyond a plane, given by its normal and its distance from the origin. */
function cutFaces(faces, normal, offset, other) {
  const rim = [];
  const rest = [];
  faces.forEach(face => {
    const heights = face.points.map(point => dot(point, normal) - offset);
    if (heights.every(height => height <= TOLERANCE)) {
      rest.push(face);
      return;
    }
    const points = [];
    face.points.forEach((point, index) => {
      const next = (index + 1) % face.points.length;
      if (heights[index] <= 0) points.push(point);
      if ((heights[index] <= 0) === (heights[next] <= 0)) return;
      const share = heights[index] / (heights[index] - heights[next]);
      const crossing = point.map((value, axis) => value + (face.points[next][axis] - value) * share);
      points.push(crossing);
      rim.push(crossing);
    });
    if (points.length > 2) rest.push({ ...face, points });
  });
  if (rim.length < 3) return rest;
  // The new side, with its corners in order around its middle.
  const middle = [0, 1, 2].map(axis => rim.reduce((sum, point) => sum + point[axis], 0) / rim.length);
  const right = subtract(rim.find(point => getLength(subtract(point, middle)) > TOLERANCE) ?? rim[0], middle);
  const up = cross(normal, right);
  const corners = rim
    .map(point => {
      const way = subtract(point, middle);
      return { point, angle: Math.atan2(dot(way, up) / getLength(up), dot(way, right) / getLength(right)) };
    })
    .sort((left, next) => left.angle - next.angle)
    .map(({ point }) => point)
    .filter((point, index, all) => getLength(subtract(point, all[(index + 1) % all.length])) > TOLERANCE);
  if (corners.length > 2) rest.push({ other, normal, offset, points: corners });
  return rest;
}

const getArea = ({ points, normal }) => (
  points.slice(2).reduce((sum, point, index) => sum + dot(cross(subtract(points[index + 1], points[0]), subtract(point, points[0])), normal), 0) / 2
);

/**
 * @param {Object} system - One of `systems`.
 * @returns {{ system: Object, volume: number, faces: Object[] }} Each face lies halfway to the system `other` and has
 * corners in `points`, seen from the Sun and in order when seen from outside, and a `normal` that points outward.
 */
export function buildCell(system, systems) {
  const { position } = system;
  let faces = createCube(LIMIT);
  const getReach = () => 2 * Math.max(...faces.flatMap(({ points }) => points.map(getLength)));
  let done = 0;
  for (let reach = FIRST_REACH; done < Math.min(getReach(), 2 * LIMIT); reach *= 2) {
    const from = done;
    const near = [];
    systems.forEach(other => {
      const [x, y, z] = [other.position[0] - position[0], other.position[1] - position[1], other.position[2] - position[2]];
      const distance = Math.sqrt(x * x + y * y + z * z);
      if (other !== system && distance >= from && distance < reach && distance > TOLERANCE) near.push({ other, distance, way: [x, y, z] });
    });
    near.sort((left, right) => left.distance - right.distance);
    // What is more than twice as far away as the farthest corner cannot cut anything off.
    for (const { other, distance, way } of near) {
      if (distance > getReach()) break;
      faces = cutFaces(faces, way.map(value => value / distance), distance / 2, other);
    }
    done = reach;
  }
  const volume = faces.reduce((sum, face) => sum + face.offset * getArea(face) / 3, 0);
  return {
    system,
    volume,
    faces: faces.map(face => ({ ...face, points: face.points.map(point => point.map((value, axis) => value + position[axis])) }))
  };
}

/**
 * The faces of a cell that is a little smaller: those toward other regions move in by a share `gap` of their
 * distance from the star, and those toward cells of the same region stay.
 */
export function shrinkCell({ system: { position }, faces }, isSameRegion, gap) {
  // Without neighbors of its own region it only gets smaller.
  if (!faces.some(({ other }) => isSameRegion(other))) {
    return faces.map(face => ({
      ...face,
      offset: face.offset * (1 - gap),
      points: face.points.map(point => point.map((value, axis) => position[axis] + (value - position[axis]) * (1 - gap)))
    }));
  }
  return faces
    .map(face => ({ ...face, offset: face.offset * (isSameRegion(face.other) ? 1 : 1 - gap) }))
    .sort((left, right) => left.offset - right.offset)
    .reduce((rest, { normal, offset, other }) => cutFaces(rest, normal, offset, other), createCube(LIMIT))
    .map(face => ({ ...face, points: face.points.map(point => point.map((value, axis) => value + position[axis])) }));
}
