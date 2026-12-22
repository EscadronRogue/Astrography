/**
 * @file Shows the gas clouds on the maps, and the lines of sight on which they were found.
 */
import { SegmentBuffer, createLineLayer } from '../../render/layers/lineLayer.js';
import { TEXT_STYLES, getTextColor } from '../../render/mapStyle.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { buildBodies, paintBodies, toMapPoints } from '../overlays/bodyLayer.js';

/** How much of what lies behind it a cloud covers on the sky, per light-year. */
const SKY_ALPHA = 0.1;
/** Gas has a softer skin than seas and continents, but more of a body. */
const LOOK = Object.freeze([0.13, 0.32]);
const LINE = Object.freeze({ width: 1, alpha: 0.4 });
const LINE_STEP = 0.5;

export const buildCloudVolumes = (grid, clouds) => buildBodies(grid, clouds, { softness: 1, look: LOOK });

export const paintClouds = (skyOverlay, grid, clouds, filters) => (
  paintBodies(skyOverlay, grid, clouds, SKY_ALPHA * filters.cloudOpacity, filters)
);

/** Names of the clouds that are in the shown range. */
export function getCloudLabels(projection, clouds, filters) {
  return clouds.flatMap(({ name, color, anchors }) => {
    const places = toMapPoints(projection, anchors, filters);
    if (!places.length) return [];
    return [{
      ...TEXT_STYLES.cloud,
      ...places[0],
      places,
      centered: true,
      key: `cloud ${name}`,
      text: `${name} cloud`,
      color: getTextColor(color)
    }];
  });
}

/** Lines from the Sun to the stars in whose light the clouds were found, as far as they are in the shown range. */
export function buildSightLines(lines, clouds, { minDistance, maxDistance }) {
  const segments = new SegmentBuffer(256);
  const sun = getViewpointPosition().multiplyScalar(-1);
  lines.forEach(({ direction, distance, clouds: found }) => {
    const cloud = clouds.find(({ name }) => found.has(name));
    if (!cloud) return;
    const style = { ...LINE, color: hexToUnitRgb(cloud.color) };
    const at = length => ({ x: sun.x + direction.x * length, y: sun.y + direction.y * length, z: sun.z + direction.z * length });
    const isShown = ({ x, y, z }) => {
      const length = Math.hypot(x, y, z);
      return length >= minDistance && length <= maxDistance;
    };
    let start = null;
    for (let length = 0; length <= distance + LINE_STEP; length += LINE_STEP) {
      const end = at(Math.min(length, distance));
      if (start && isShown(start) && isShown(end)) segments.push(start, end, style);
      start = end;
    }
  });
  return createLineLayer(segments, { renderOrder: 2 });
}
