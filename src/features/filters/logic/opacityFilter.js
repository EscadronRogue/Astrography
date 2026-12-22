/**
 * @file Applies opacity to stars based on fixed value or absolute magnitude.
 */
import { EPSILON, MIN_MAGNITUDE_OPACITY } from '../../../shared/constants.js';
import { getDrawingMagnitude } from '../../../shared/stellarClassUtils.js';
import { normalizeDisplayOpacity } from './displayMetrics.js';
import { computeDisplayStats } from './starDisplayStats.js';

/**
 * Sets displayOpacity on each star based on the selected opacity mode.
 * Supports fixed numeric opacity, absolute-magnitude scaling, or default (1.0).
 * @param {Array} stars - Array of star objects.
 * @param {Object} filters - Filter state with opacity mode/value.
 * @returns {Array} The same stars array with displayOpacity set.
 */
export function applyOpacityFilter(stars, filters, displayStats = null) {
  const fixedOpacity = Number.parseFloat(filters.opacity);

  if (Number.isFinite(fixedOpacity)) {
    const clamped = normalizeDisplayOpacity(fixedOpacity);
    stars.forEach(star => { star.displayOpacity = clamped; });
    return stars;
  }

  if (filters.opacity === 'absolute-magnitude' && stars.length > 0) {
    const { absoluteMagnitudeMin: brightest, absoluteMagnitudeMax: faintest } =
      displayStats ?? computeDisplayStats(stars);
    const range = Math.max(EPSILON, faintest - brightest);
    stars.forEach(star => {
      const faintness = Math.min(1, Math.max(0, (getDrawingMagnitude(star) - brightest) / range));
      star.displayOpacity = 1 - faintness * (1 - MIN_MAGNITUDE_OPACITY);
    });
    return stars;
  }

  // Default: full opacity
  stars.forEach(star => { star.displayOpacity = 1.0; });
  return stars;
}
