/**
 * @file Runs after every change in the sidebar: reads the settings, filters the stars and redraws the maps.
 */
import { applyFilters } from './index.js';
import { drawMaps } from './drawMaps.js';
import { readFilterState } from '../state/filterStateReader.js';
import { getFilterForm } from '../filterControls.js';
import { hasLandscape, prepareLandscape, showLandscape } from '../../places/placeData.js';
import { loadCloudMap } from '../../clouds/cloudStars.js';
import { notifyError } from '../../../shared/userNotifications.js';
import { logError } from '../../../shared/logger.js';

let latestRun = 0;

function reportCloudError(name, error) {
  logError(`Failed to load the ${name} cloud:`, error);
  notifyError(`The ${name} cloud could not be loaded`, error);
}

/** Returns false when a newer change made this run obsolete. */
export async function buildAndApplyFilters(ctx) {
  const { state } = ctx;
  if (!state.cachedStars) return false;
  latestRun += 1;
  const run = latestRun;

  const filters = { ...readFilterState(getFilterForm(ctx)), selectedPlace: state.selectedPlace };
  const landscape = { years: filters.time, viewpoint: state.viewpointStar, reach: filters.maxDistance };
  if (filters.showPlaces && !hasLandscape(landscape)) {
    ctx.showWaiting?.(true);
    await prepareLandscape(state.cachedStars, landscape).catch(error => {
      logError('The seas and continents could not be found:', error);
      notifyError('The seas and continents could not be found', error);
    });
    ctx.showWaiting?.(false);
  }
  if (run !== latestRun) return false;
  ctx.changeFrame(filters);
  showLandscape(landscape);
  const cloudMap = filters.selectedDustClouds.length ? await loadCloudMap(state.cachedStars, reportCloudError) : null;
  if (run !== latestRun) return false;

  const result = applyFilters(state.cachedStars, filters);
  state.filters = filters;
  state.currentFilteredStars = result.stars;
  state.currentConnections = result.connections;
  state.currentRoute = result.route;
  state.currentGlobeFilteredStars = result.skyStars;
  state.currentGlobeConnections = result.skyConnections;

  const drawn = drawMaps(ctx, { filters, cloudMap, ...result });
  ctx.onFiltersApplied?.({ filters, cloudMap, ...drawn, ...result });
  return true;
}
