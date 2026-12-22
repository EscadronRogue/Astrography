/**
 * @file Calculates where every star is on each map, as seen from the current viewpoint.
 */
import { moveStar } from '../shared/starMotion.js';
import { getPositionFromSun } from '../shared/starUtils.js';
import { radToSphere } from '../shared/geometryUtils.js';
import { getStarEquirectangularPosition } from '../shared/uvUtils.js';
import { GLOBE_RADIUS } from '../shared/constants.js';
import {
  getApparentRaDec,
  getDistanceFromViewpoint,
  getViewpointRelativePosition,
  isDefaultViewpoint,
  refreshViewpoint
} from '../shared/viewpoint.js';
import { endPerformanceMeasure, startPerformanceMeasure } from '../shared/performanceMetrics.js';

/** Call once after loading and again after every change of the viewpoint, the base plane or the shown year. */
export function projectStars(stars) {
  const timer = startPerformanceMeasure('data.projectStars', { stars: stars.length });
  const atSun = isDefaultViewpoint();
  // Seen from the Sun. Everything else follows from it.
  stars.forEach(star => {
    moveStar(star);
    star.helioPosition = getPositionFromSun(star);
  });
  refreshViewpoint();
  stars.forEach(star => {
    star.truePosition = getViewpointRelativePosition(star);
    star.viewpointDistance = getDistanceFromViewpoint(star);
    star.apparentCoordinates = atSun ? undefined : getApparentRaDec(star);
    const { ra, dec } = star.apparentCoordinates ?? { ra: star.RA_in_radian, dec: star.DEC_in_radian };
    star.spherePosition = radToSphere(ra, dec, GLOBE_RADIUS);
    star.equirectPosition = getStarEquirectangularPosition(star);
  });
  endPerformanceMeasure(timer);
}
