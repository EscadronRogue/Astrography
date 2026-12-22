import { EPSILON } from '../../../shared/constants.js';
import { getGalacticHeight } from '../../../shared/celestialFrame.js';
import { getDrawingMagnitude } from '../../../shared/stellarClassUtils.js';
import { getDisplayDistance } from './displayMetrics.js';

export function needsDisplayStats(filters) {
  return filters?.size === 'distance' ||
    filters?.color === 'galactic-plane' ||
    filters?.opacity === 'absolute-magnitude';
}

/** Height above the galactic plane through the current viewpoint, in light-years. */
export function getStarGalacticHeight(star) {
  return getGalacticHeight(star?.truePosition);
}

export function computeDisplayStats(stars) {
  const stats = {
    distanceMin: Infinity,
    distanceMax: -Infinity,
    maxAbsGalacticHeight: EPSILON,
    absoluteMagnitudeMin: Infinity,
    absoluteMagnitudeMax: -Infinity
  };

  for (let index = 0; index < stars.length; index += 1) {
    const star = stars[index];
    const distance = getDisplayDistance(star);
    if (Number.isFinite(distance)) {
      if (distance < stats.distanceMin) stats.distanceMin = distance;
      if (distance > stats.distanceMax) stats.distanceMax = distance;
    }

    const height = Math.abs(getStarGalacticHeight(star));
    if (height > stats.maxAbsGalacticHeight) stats.maxAbsGalacticHeight = height;

    const magnitude = getDrawingMagnitude(star);
    if (magnitude < stats.absoluteMagnitudeMin) stats.absoluteMagnitudeMin = magnitude;
    if (magnitude > stats.absoluteMagnitudeMax) stats.absoluteMagnitudeMax = magnitude;
  }

  if (stats.distanceMin === Infinity) {
    stats.distanceMin = 0;
    stats.distanceMax = 0;
  }

  return stats;
}
