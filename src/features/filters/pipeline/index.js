/**
 * @file Turns the sidebar settings into the stars and connections to show.
 */
import { applySizeFilter } from '../logic/sizeFilter.js';
import { applyColorFilter } from '../logic/colorFilter.js';
import { applyOpacityFilter } from '../logic/opacityFilter.js';
import { applyStarsShownFilter } from '../logic/starsShownFilter.js';
import { applyStarVisibility } from '../logic/starVisibility.js';
import { applyDistanceFilter } from '../logic/distanceFilter.js';
import { computeDisplayStats, needsDisplayStats } from '../logic/starDisplayStats.js';
import { hasPlace } from '../../../shared/starMotion.js';
import { getAngularProjectionStars } from '../state/filterProjectionStars.js';
import { getRoute } from '../../routes/routeModel.js';
import { computeConnectionPairs, computeKNearestPairs } from '../../connections/connectionPairs.js';

function getConnections(stars, filters) {
  if (!filters.enableConnections) return [];
  return filters.connectionMode === 'k-nearest'
    ? computeKNearestPairs(stars, filters.connectionKNearest)
    : computeConnectionPairs(stars, filters.connections);
}

/**
 * @param {Array} allStars
 * @param {Object} filters - From readFilterState().
 */
export function applyFilters(allStars, filters) {
  // Every star of the range, including those of hidden classes, so the class list can offer them.
  const candidates = applyStarsShownFilter(applyDistanceFilter(allStars.filter(hasPlace), filters), filters);
  const stars = applyStarVisibility(candidates, filters);
  const displayStats = needsDisplayStats(filters) ? computeDisplayStats(stars) : null;
  applySizeFilter(stars, filters, displayStats);
  applyColorFilter(stars, filters, displayStats);
  applyOpacityFilter(stars, filters, displayStats);

  const skyStars = getAngularProjectionStars(stars);
  const connections = getConnections(stars, filters);
  return {
    // Stars that would be here today, but nobody knows where they are in the shown year.
    lost: applyDistanceFilter(allStars.filter(star => !hasPlace(star)), filters).length,
    candidates,
    stars,
    connections,
    route: getRoute(stars, allStars, filters),
    skyStars,
    // The nearest systems of a star may include the viewpoint, so they are looked up again without it.
    skyConnections: skyStars.length === stars.length ? connections : getConnections(skyStars, filters)
  };
}
