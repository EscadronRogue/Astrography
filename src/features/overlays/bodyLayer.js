/**
 * @file Shows bodies that fill a part of space, such as gas clouds, seas and continents. Their shapes
 * come from a VolumeGrid around the Sun (see volumeGrid.js).
 */
import * as THREE from '../../vendor/three.js';
import { buildSurface, createVolumeMesh } from '../../render/layers/volumeMesh.js';
import { cartesianToEquatorial } from '../../shared/celestialFrame.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { getBody } from '../../shared/volumeGrid.js';

/** Surfaces by grid and number. They do not depend on any setting, so each one is only made once. */
const surfaces = new WeakMap();

function getSurface(grid, number, softness) {
  if (!surfaces.has(grid)) surfaces.set(grid, new Map());
  const known = surfaces.get(grid);
  if (!known.has(number)) known.set(number, buildSurface(getBody(grid, new Set([number]), softness), softness > 1 ? 0.5 : 0.4));
  return known.get(number);
}

/**
 * Bodies in space, for the 3D map.
 *
 * @param {Array<{ number: number, color: string }>} bodies
 * @param {number} options.softness - Rounds of smoothing. Thin bodies would vanish after more than one.
 * @param {number[]} options.look - See createVolumeMesh().
 */
export function buildBodies(grid, bodies, { softness = 2, look } = {}) {
  const group = new THREE.Group();
  bodies.forEach(({ number, color }) => {
    const surface = getSurface(grid, number, softness);
    if (surface.indices.length) group.add(createVolumeMesh(surface, { color, grid, origin: getViewpointPosition(), look }));
  });
  return group;
}

/** Shown distances from the viewpoint, as far as the grid reaches. */
export function getReach({ radius }, { minDistance, maxDistance }) {
  return { from: minDistance, to: Math.min(maxDistance, radius + getViewpointPosition().length()) };
}

/** Paints bodies { number, color, strength } onto the shared picture of the sky, stronger where more of them lies in one direction. */
export function paintBodies(skyOverlay, grid, bodies, density, filters) {
  const colors = [];
  bodies.forEach(({ number, color, strength }) => { colors[number - 1] = { ...hexToUnitRgb(color), strength }; });
  skyOverlay.paintVolume(grid, { ...getReach(grid, filters), origin: getViewpointPosition(), colors, density });
}

/** Points [x, y, z] seen from the Sun as scene points of a map, without those outside the shown range. */
export function toMapPoints(projection, points, { minDistance, maxDistance }) {
  const origin = getViewpointPosition();
  return points
    .map(([x, y, z]) => cartesianToEquatorial(x - origin.x, y - origin.y, z - origin.z))
    .filter(({ radius }) => radius >= Math.max(minDistance, 1e-3) && radius <= maxDistance)
    .map(({ ra, dec, radius }) => {
      const { x, y, z } = projection.toScene(projection.getSkyPoint(ra, dec, radius));
      return { x, y, z };
    });
}
