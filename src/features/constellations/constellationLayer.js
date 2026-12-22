/**
 * @file Constellation boundaries, names and fills for the sky maps.
 */
import { SegmentBuffer, createLineLayer } from '../../render/layers/lineLayer.js';
import { getSkyPosition, pushSkyPath } from '../../render/layers/skyPaths.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { GLOBE_RADIUS } from '../../shared/constants.js';
import { radToSphere } from '../../shared/geometryUtils.js';
import { getConstellationBoundaries } from './constellationDataService.js';
import { getConstellationColor } from './constellationColors.js';
import { getConstellationLabelAnchors } from './constellationLabelPlacement.js';
import { getConstellationOutlines } from './constellationOutlines.js';
import {
  CONSTELLATION_LABEL_COLOR,
  CONSTELLATION_LINE_COLOR,
  measureConstellationLabelWorldSize
} from './constellationStyle.js';

const FILL_ALPHA = 0.16;
/** Pixels, for the largest constellations. Small ones get smaller names. */
const NAME_SIZE = 14.5;
const LARGEST_FONT = 300;
const DEGREE = Math.PI / 180;
const MAX_DEC = 86 * DEGREE;
/** Degrees by which a name moves east and north when its best place is taken by a star or its name. */
const NAME_MOVES = Object.freeze([[0, 0], [0, 2.5], [0, -2.5], [3, 0], [-3, 0], [3, 3], [-3, 3], [3, -3], [-3, -3], [0, 5], [0, -5], [0, 7.5], [0, -7.5]]);

export function buildConstellationBoundaries(mapType, { opacity, width }) {
  const boundaries = getConstellationBoundaries();
  const segments = new SegmentBuffer(boundaries.length);
  const style = { color: hexToUnitRgb(CONSTELLATION_LINE_COLOR), width };
  boundaries.forEach(({ ra1, dec1, ra2, dec2 }) => {
    pushSkyPath(segments, [radToSphere(ra1, dec1, GLOBE_RADIUS), radToSphere(ra2, dec2, GLOBE_RADIUS)], mapType, style);
  });
  return createLineLayer(segments, { opacity, renderOrder: 1 });
}

/**
 * Names on the ground of a sky map. On the globe they never outgrow the constellation
 * they were measured for; the flat map stretches constellations, so there they all have one size.
 */
export function getConstellationNames(mapType) {
  return getConstellationLabelAnchors().map(({ ra, dec, name, fontSize }) => {
    const size = NAME_SIZE * fontSize / LARGEST_FONT;
    return {
      places: NAME_MOVES.map(([east, north]) => getSkyPosition(
        ra + east * DEGREE / Math.cos(dec),
        Math.max(-MAX_DEC, Math.min(MAX_DEC, dec + north * DEGREE)),
        mapType
      )),
      centered: true,
      text: name,
      size,
      font: 'regions',
      color: CONSTELLATION_LABEL_COLOR,
      growth: 0.45,
      maxScale: mapType === 'Globe' ? measureConstellationLabelWorldSize(name, fontSize).height / 1.35 / size : undefined
    };
  });
}

export function paintConstellationFills(skyOverlay) {
  getConstellationOutlines().forEach((outline, abbreviation) => {
    skyOverlay.fillPolygon(outline, getConstellationColor(abbreviation) ?? '#7aa2ff', FILL_ALPHA);
  });
}
