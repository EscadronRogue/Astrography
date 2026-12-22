/**
 * @file Applies color mode to stars based on stellar class, constellation, or galactic plane.
 */
import { getStellarClassData } from './stellarClassData.js';
import { getConstellationColorByName } from '../../constellations/constellationColors.js';
import { interpolateHexColor } from '../../../shared/colorParsing.js';
import { DEFAULT_STAR_COLOR, GALACTIC_NORTH_COLOR, GALACTIC_SOUTH_COLOR } from '../../../shared/constants.js';
import { getAppearanceClass } from '../../../shared/stellarClassUtils.js';
import { computeDisplayStats, getStarGalacticHeight } from './starDisplayStats.js';

/**
 * Applies the selected color mode to each star's displayColor property.
 * @param {Array} stars - Array of star objects.
 * @param {Object} filters - Filter state containing the selected color mode.
 * @returns {Array} The same stars array with displayColor set.
 */
export function applyColorFilter(stars, filters, displayStats = null) {
  if (filters.color === 'stellar-class') {
    const stellarClassData = getStellarClassData();
    stars.forEach(star => {
      star.displayColor = stellarClassData[getAppearanceClass(star)]?.color ?? DEFAULT_STAR_COLOR;
    });
  } else if (filters.color === 'constellation') {
    stars.forEach(star => {
      star.displayColor = getConstellationColorByName(star.constellation) ?? DEFAULT_STAR_COLOR;
    });
  } else if (filters.color === 'galactic-plane') {
    const { maxAbsGalacticHeight } = displayStats ?? computeDisplayStats(stars);
    stars.forEach(star => {
      const height = getStarGalacticHeight(star);
      const pole = height < 0 ? GALACTIC_SOUTH_COLOR : GALACTIC_NORTH_COLOR;
      star.displayColor = interpolateHexColor('#ffffff', pole, Math.abs(height) / maxAbsGalacticHeight);
    });
  } else {
    stars.forEach(star => {
      if (!star.displayColor) star.displayColor = DEFAULT_STAR_COLOR;
    });
  }
  return stars;
}
