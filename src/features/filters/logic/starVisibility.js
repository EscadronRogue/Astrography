/**
 * @file Hides stars and names by class or one by one, and builds the names to show.
 */
import { getPrimaryClass } from '../../../shared/stellarClassUtils.js';
import { getStarId } from '../../../shared/starUtils.js';

/** Stars and names switched off one by one, by star id. Kept apart from the form so nothing is lost when lists change. */
export const hiddenStars = new Set();
export const hiddenNames = new Set();

export function formatDistance(distance) {
  if (!Number.isFinite(distance)) return '';
  return `${Number(distance.toFixed(distance >= 100 ? 0 : 1))} LY`;
}

/** The distance behind a star's name. "0 LY" after the star the maps are seen from would say nothing. */
export function getDistanceNote(star) {
  const distance = star.viewpointDistance ?? star.distance;
  return distance > 0 ? formatDistance(distance) : '';
}

/** Returns the visible stars and sets `displayName` ('' for hidden names) and `displayNote` on every one of them. */
export function applyStarVisibility(stars, { hiddenStarClasses = [], hiddenNameClasses = [], showDistanceInLabels = true }) {
  const starClasses = new Set(hiddenStarClasses);
  const nameClasses = new Set(hiddenNameClasses);
  return stars.filter(star => {
    const stellarClass = getPrimaryClass(star);
    const id = getStarId(star);
    if (starClasses.has(stellarClass) || hiddenStars.has(id)) return false;
    const isNamed = !nameClasses.has(stellarClass) && !hiddenNames.has(id);
    star.displayName = isNamed ? star.Common_name_of_the_star || star.Common_name_of_the_star_system || '' : '';
    star.displayNote = showDistanceInLabels ? getDistanceNote(star) : '';
    return true;
  });
}
