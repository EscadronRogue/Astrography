/**
 * @file Runs after every change in the sidebar: reads the settings, filters the stars and redraws the maps.
 */
import { applyFilters } from './index.js';
import { drawMaps } from './drawMaps.js';
import { readFilterState } from '../state/filterStateReader.js';
import { getFilterForm } from '../filterControls.js';
import { getDustCloudName, loadClouds } from '../../clouds/cloudStars.js';
import { notifyError } from '../../../shared/userNotifications.js';
import { logError } from '../../../shared/logger.js';

let latestRun = 0;

function reportCloudError(file, error) {
  logError(`Failed to load ${file}:`, error);
  notifyError(`The ${getDustCloudName(file)} cloud could not be loaded`, error);
}

/** Returns false when a newer change made this run obsolete. */
export async function buildAndApplyFilters(ctx) {
  const { state } = ctx;
  if (!state.cachedStars) return false;
  latestRun += 1;
  const run = latestRun;

  const filters = readFilterState(getFilterForm(ctx));
  const clouds = await loadClouds(filters.selectedDustClouds, state.cachedStars, reportCloudError);
  if (run !== latestRun) return false;

  const result = applyFilters(state.cachedStars, filters);
  state.filters = filters;
  state.currentFilteredStars = result.stars;
  state.currentConnections = result.connections;
  state.currentGlobeFilteredStars = result.skyStars;
  state.currentGlobeConnections = result.skyConnections;

  const drawn = drawMaps(ctx, { filters, clouds, ...result });
  ctx.onFiltersApplied?.({ filters, clouds, ...drawn, ...result });
  return true;
}
