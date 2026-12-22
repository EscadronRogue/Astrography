/**
 * @file Limits the maps to the stars visible to the naked eye.
 */
import { NAKED_EYE_MAGNITUDE_LIMIT } from '../../../shared/constants.js';
import { getApparentMagnitudeFromViewpoint } from '../../../shared/viewpoint.js';

/** Keeps what a person at the current viewpoint could see without a telescope. */
export function applyStarsShownFilter(stars, filters) {
  if (filters.starsShown !== 'visible') return stars;
  return stars.filter(star => {
    const magnitude = getApparentMagnitudeFromViewpoint(star);
    return Number.isFinite(magnitude) && magnitude <= NAKED_EYE_MAGNITUDE_LIMIT;
  });
}
