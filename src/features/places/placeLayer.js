/**
 * @file Shows the seas and continents on the maps: as bodies in space, as areas on the sky, with their names.
 */
import { SegmentBuffer, createLineLayer } from '../../render/layers/lineLayer.js';
import { TEXT_STYLES, getTextColor } from '../../render/mapStyle.js';
import { cartesianToEquatorial } from '../../shared/celestialFrame.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { lookThrough } from '../../shared/volumeGrid.js';
import { buildBodies, getReach, paintBodies, toMapPoints } from '../overlays/bodyLayer.js';
import { PLACE_TYPES, getPlaceMap } from './placeData.js';

/** How much of what lies behind it a region covers on the sky, per light-year. */
const SKY_ALPHA = 0.055;
/** Half the length of the cross that marks a landmark, in light-years and in degrees on the sky. */
const CROSS_LY = 0.3;
const CROSS_DEGREES = 0.8;
/** Pixels between a landmark and its name. */
const ABOVE_CROSS = 11;

/** The regions as { number, color }. Landmarks have no body. */
function getRegions() {
  return getPlaceMap().places
    .map(({ type }, index) => ({ number: index + 1, ...PLACE_TYPES[type] }))
    .filter(({ isLandmark }) => !isLandmark);
}

export const buildPlaceVolumes = () => buildBodies(getPlaceMap(), getRegions());

export const paintPlaces = (skyOverlay, filters) => (
  paintBodies(skyOverlay, getPlaceMap(), getRegions(), SKY_ALPHA * filters.placeOpacity, filters)
);

/** How much of what one sees in the direction of a point is the region with a number, from 0 to 1. */
function getSeenShare(number, [x, y, z], filters) {
  const origin = getViewpointPosition();
  const length = Math.hypot(x - origin.x, y - origin.y, z - origin.z) || 1;
  const direction = { x: (x - origin.x) / length, y: (y - origin.y) / length, z: (z - origin.z) / length };
  let seen = 0;
  const covered = lookThrough(getPlaceMap(), origin, direction, { ...getReach(getPlaceMap(), filters), density: SKY_ALPHA }, (found, share) => {
    if (found === number) seen += share;
  });
  return covered ? seen / covered : 0;
}

export function getPlaceLabels(projection, filters) {
  return getPlaceMap().places.flatMap(({ name, type, anchors, point }, index) => {
    const { color, isLandmark } = PLACE_TYPES[type];
    if (isLandmark && !filters.showLandmarks) return [];
    let points = anchors ?? [point];
    if (projection.isSky && anchors) {
      // On the sky regions lie behind each other. A name goes where its region is what one mostly sees.
      points = anchors
        .map(anchor => ({ anchor, share: getSeenShare(index + 1, anchor, filters) }))
        .sort((left, right) => right.share - left.share)
        .map(({ anchor }) => anchor);
    }
    const places = toMapPoints(projection, points, filters);
    if (!places.length) return [];
    return [{
      ...(isLandmark ? TEXT_STYLES.landmark : TEXT_STYLES.place),
      ...places[0],
      ...(isLandmark ? { raise: ABOVE_CROSS } : { places }),
      centered: true,
      key: `place ${name}`,
      text: name,
      color: getTextColor(color)
    }];
  });
}

/** A small cross at every landmark. */
export function buildLandmarks(projection, { minDistance, maxDistance }) {
  const segments = new SegmentBuffer(64);
  const origin = getViewpointPosition();
  getPlaceMap().places.filter(({ point }) => point).forEach(({ type, point: [x, y, z] }) => {
    const { ra, dec, radius } = cartesianToEquatorial(x - origin.x, y - origin.y, z - origin.z);
    if (radius < minDistance || radius > maxDistance) return;
    const style = { color: hexToUnitRgb(PLACE_TYPES[type].color), width: 1.25 };
    if (!projection.isSky) {
      const center = projection.getSkyPoint(ra, dec, radius);
      ['x', 'y', 'z'].forEach(axis => segments.push(
        { ...center, [axis]: center[axis] - CROSS_LY },
        { ...center, [axis]: center[axis] + CROSS_LY },
        style
      ));
      return;
    }
    const step = CROSS_DEGREES * Math.PI / 180;
    [[step / Math.max(0.2, Math.cos(dec)), 0], [0, step]].forEach(([east, north]) => projection.addSegment(
      segments,
      projection.getSkyPoint(ra - east, dec - north),
      projection.getSkyPoint(ra + east, dec + north),
      style
    ));
  });
  return createLineLayer(segments, { renderOrder: 3 });
}
