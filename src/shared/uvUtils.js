import * as THREE from '../vendor/three.js';
import { TAU, cartesianToDirection, equatorialToDirection, wrapRightAscension } from './celestialFrame.js';
import { getStarCoordinates } from './starUtils.js';

export const EQUIRECT_WIDTH = 200;
export const EQUIRECT_HEIGHT = 100;

/** Place of a direction along the base plane in a picture of the whole sky, from 0 to 1 to the right and down. */
function directionToUV({ longitude, latitude }) {
  const safeLatitude = THREE.MathUtils.clamp(latitude, -Math.PI / 2, Math.PI / 2);
  return {
    u: wrapRightAscension(longitude) / TAU,
    v: 1 - ((safeLatitude + Math.PI / 2) / Math.PI)
  };
}

export const raDecToUV = (ra, dec) => directionToUV(equatorialToDirection(ra, dec));

/** Position of a star on the flat map, in the units of its plane. */
export function getStarEquirectangularPosition(star) {
  const { ra, dec } = getStarCoordinates(star);
  const { u, v } = raDecToUV(ra, dec);
  return new THREE.Vector3((u - 0.5) * EQUIRECT_WIDTH, (0.5 - v) * EQUIRECT_HEIGHT, 0);
}

export const spherePositionToUv = ({ x, y, z }) => directionToUV(cartesianToDirection(x, y, z));

export function unwrapUvAroundReference(referenceU, candidateU) {
  let u = candidateU;
  while (u - referenceU > 0.5) u -= 1;
  while (u - referenceU < -0.5) u += 1;
  return u;
}

export function unwrapUvSequence(points) {
  if (!Array.isArray(points) || points.length === 0) return [];
  const unwrapped = [{ u: points[0].u, v: points[0].v }];
  for (let i = 1; i < points.length; i++) {
    const prev = unwrapped[i - 1];
    unwrapped.push({
      u: unwrapUvAroundReference(prev.u, points[i].u),
      v: points[i].v
    });
  }
  return unwrapped;
}

/** Cuts a segment at the left and right edge of the map, so every returned piece lies inside it. */
export function splitWrappedUvSegment(a, b) {
  const start = { u: a.u, v: a.v };
  const end = { u: unwrapUvAroundReference(start.u, b.u), v: b.v };
  if (end.u >= 0 && end.u <= 1) return [[start, end]];

  const edge = end.u > 1 ? 1 : 0;
  const oppositeEdge = 1 - edge;
  const t = (edge - start.u) / (end.u - start.u);
  const vEdge = THREE.MathUtils.lerp(start.v, end.v, t);
  return [
    [start, { u: edge, v: vEdge }],
    [{ u: oppositeEdge, v: vEdge }, { u: b.u, v: b.v }]
  ].filter(([from, to]) => from.u !== to.u || from.v !== to.v);
}
