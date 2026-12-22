import { GLOBE_RADIUS } from '../../shared/constants.js';
import { getGreatCirclePoints } from '../../shared/geometryUtils.js';

const STEP = Math.PI / 60;

/** Shortest path on the sky between two stars, with a point in its middle. */
export function getSkyArc({ spherePosition: start }, { spherePosition: end }) {
  const steps = 2 * Math.max(1, Math.ceil(start.angleTo(end) / STEP / 2));
  return getGreatCirclePoints(start, end, GLOBE_RADIUS, steps);
}
