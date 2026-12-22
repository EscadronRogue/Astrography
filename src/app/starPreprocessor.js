/**
 * @file Calculates where every star is on each map, as seen from the current viewpoint.
 */
import { getStarTruePosition } from '../shared/starUtils.js';
import { radToSphere } from '../shared/geometryUtils.js';
import { getStarEquirectangularPosition } from '../shared/uvUtils.js';
import { GLOBE_RADIUS } from '../shared/constants.js';
import {
  getApparentRaDec,
  getDistanceFromViewpoint,
  getViewpointRelativePosition,
  isDefaultViewpoint
} from '../shared/viewpoint.js';
import { endPerformanceMeasure, startPerformanceMeasure } from '../shared/performanceMetrics.js';

/** Call once after loading and again after every change of the viewpoint. */
export function projectStars(stars) {
  const timer = startPerformanceMeasure('data.projectStars', { stars: stars.length });
  const atSun = isDefaultViewpoint();
  stars.forEach(star => {
    // Seen from the Sun; everything else follows from it and never changes it.
    star.helioPosition ??= getStarTruePosition(star);
    star.truePosition = getViewpointRelativePosition(star);
    star.viewpointDistance = getDistanceFromViewpoint(star);
    star.apparentCoordinates = atSun ? undefined : getApparentRaDec(star);
    const { ra, dec } = star.apparentCoordinates ?? { ra: star.RA_in_radian, dec: star.DEC_in_radian };
    star.spherePosition = radToSphere(ra, dec, GLOBE_RADIUS);
    star.equirectPosition = getStarEquirectangularPosition(star);
  });
  endPerformanceMeasure(timer);
}
