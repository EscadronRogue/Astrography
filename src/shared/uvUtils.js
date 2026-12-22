import * as THREE from '../vendor/three.js';
import { TAU, wrapRightAscension } from './celestialFrame.js';
import { getStarCoordinates } from './starUtils.js';
import { vectorToRaDecRad } from './geometryUtils.js';

export const EQUIRECT_WIDTH = 200;
export const EQUIRECT_HEIGHT = 100;

export function raDecToUV(ra, dec) {
  const safeDec = THREE.MathUtils.clamp(dec, -Math.PI / 2, Math.PI / 2);
  return {
    u: wrapRightAscension(ra) / TAU,
    v: 1 - ((safeDec + Math.PI / 2) / Math.PI)
  };
}

/** Position of a star on the flat map, in the units of its plane. */
export function getStarEquirectangularPosition(star) {
  const { ra, dec } = getStarCoordinates(star);
  const { u, v } = raDecToUV(ra, dec);
  return new THREE.Vector3((u - 0.5) * EQUIRECT_WIDTH, (0.5 - v) * EQUIRECT_HEIGHT, 0);
}

export function spherePositionToUv(position) {
  const { ra, dec } = vectorToRaDecRad(position);
  return raDecToUV(ra, dec);
}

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
