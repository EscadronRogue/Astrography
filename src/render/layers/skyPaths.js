/**
 * @file Draws lines given as directions on the sky, either on the globe or on
 * the flat (equirectangular) map.
 */
import { GLOBE_RADIUS } from '../../shared/constants.js';
import { equatorialToCartesian } from '../../shared/celestialFrame.js';
import { EQUIRECT_HEIGHT, EQUIRECT_WIDTH, raDecToUV, spherePositionToUv, splitWrappedUvSegment, unwrapUvAroundReference } from '../../shared/uvUtils.js';
import { getGreatCirclePoints } from '../../shared/geometryUtils.js';
import { getGlobeFrame, getUprightTurn } from '../text/labelGeometry.js';

const GREAT_CIRCLE_STEP = Math.PI / 60;

/** Position on the flat map, in its scene units. */
export function uvToFlatPosition({ u, v }) {
  return { x: (u - 0.5) * EQUIRECT_WIDTH, y: (0.5 - v) * EQUIRECT_HEIGHT, z: 0 };
}

/** Where a direction (RA/Dec in radians) sits on a map. */
export function getSkyPosition(ra, dec, mapType) {
  return mapType === 'Globe'
    ? equatorialToCartesian(ra, dec, GLOBE_RADIUS)
    : uvToFlatPosition(raDecToUV(ra, dec));
}

/** Adds a line through sphere points. On the flat map it is cut where it leaves one edge and re-enters at the other. */
export function pushSkyPath(segments, points, mapType, style) {
  if (mapType === 'Globe') {
    segments.pushPolyline(points, style);
    return;
  }
  const uvs = points.map(spherePositionToUv);
  for (let index = 1; index < uvs.length; index += 1) {
    splitWrappedUvSegment(uvs[index - 1], uvs[index]).forEach(([start, end]) => {
      segments.push(uvToFlatPosition(start), uvToFlatPosition(end), style);
    });
  }
}

/** Angle from east at which text runs along a line from one globe position to another, at the point between them. */
export function getTextTurn(start, end, mapType) {
  if (mapType !== 'Globe') {
    const [from, to] = [start, end].map(spherePositionToUv);
    const { x, y } = uvToFlatPosition(from);
    const target = uvToFlatPosition({ u: unwrapUvAroundReference(from.u, to.u), v: to.v });
    return getUprightTurn(Math.atan2(target.y - y, target.x - x));
  }
  const { east, north } = getGlobeFrame({ x: start.x + end.x, y: start.y + end.y, z: start.z + end.z });
  const along = direction => (
    (end.x - start.x) * direction.x + (end.y - start.y) * direction.y + (end.z - start.z) * direction.z
  );
  return getUprightTurn(Math.atan2(along(north), along(east)));
}

/** Shortest path on the sky between two globe positions. */
export function getSkyArc(start, end) {
  const steps = Math.max(1, Math.ceil(start.angleTo(end) / GREAT_CIRCLE_STEP));
  return getGreatCirclePoints(start, end, GLOBE_RADIUS, steps);
}

/** Closed curve given by a function from an angle (0 to 2π) to { ra, dec }. */
export function sampleSkyCurve(getDirection, steps = 180) {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const { ra, dec } = getDirection((index / steps) * Math.PI * 2);
    return equatorialToCartesian(ra, dec, GLOBE_RADIUS);
  });
}
