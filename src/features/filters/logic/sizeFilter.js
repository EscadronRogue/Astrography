/**
 * @file Sets the size of stars and of their names.
 */
import { getStellarClassData } from './stellarClassData.js';
import { getAppearanceClass, getPrimaryClass } from '../../../shared/stellarClassUtils.js';
import { DISTANCE_SIZE_SCALE } from '../../../shared/constants.js';
import { getDisplayDistance } from './displayMetrics.js';
import { computeDisplayStats } from './starDisplayStats.js';

export function getClassSize(stellarClass) {
  const data = getStellarClassData();
  return data[stellarClass]?.size ?? data.Other?.size ?? 1;
}

/** From 1 for the farthest star up to 1 + DISTANCE_SIZE_SCALE for the nearest. */
function getDistanceSize(distance, { distanceMin, distanceMax }) {
  if (!Number.isFinite(distance)) return 1;
  if (distanceMax <= distanceMin) return DISTANCE_SIZE_SCALE + 1;
  return DISTANCE_SIZE_SCALE * (distanceMax - distance) / (distanceMax - distanceMin) + 1;
}

/** The slider value of a class, or undefined while it stands at its default. */
function getOverride(value, stellarClass) {
  return Number.isFinite(value) && Math.abs(value - getClassSize(stellarClass)) > 1e-6 ? value : undefined;
}

export function applySizeFilter(stars, filters, displayStats = null) {
  const byDistance = filters.size === 'distance';
  const stats = byDistance ? displayStats ?? computeDisplayStats(stars) : null;
  stars.forEach(star => {
    const stellarClass = getPrimaryClass(star);
    // Stars without a class get the size of the class that matches their description.
    star.displaySize = byDistance
      ? getDistanceSize(getDisplayDistance(star), stats)
      : getOverride(filters.stellarClassStarSizes?.[stellarClass], stellarClass) ?? getClassSize(getAppearanceClass(star));
    star.displayLabelSize = getOverride(filters.stellarClassLabelSizes?.[stellarClass], stellarClass) ?? star.displaySize;
  });
  return stars;
}
