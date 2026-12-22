/**
 * @file What the colors on the maps mean with the current settings.
 */
import { GALACTIC_NORTH_COLOR, GALACTIC_SOUTH_COLOR, STELLAR_CLASS_NAMES } from '../../../shared/constants.js';
import { getAppearanceClass } from '../../../shared/stellarClassUtils.js';
import { CROWDED_COLOR, EMPTY_COLOR } from '../../density/densityOverlay.js';
import { ISOLATION_COLOR } from '../../isolation/isolationOverlay.js';
import { PLACE_TYPES } from '../../places/placeData.js';
import { PLANES } from '../../planes/planeLayer.js';
import { getStellarClassData } from '../logic/stellarClassData.js';

function toCss({ r, g, b }) {
  return `rgb(${[r, g, b].map(channel => Math.round(channel * 255)).join(', ')})`;
}

function getStarColorEntries(filters, stars) {
  if (filters.color === 'galactic-plane') {
    return [{
      labelBefore: 'Below the galactic plane',
      gradient: [GALACTIC_SOUTH_COLOR, '#ffffff', GALACTIC_NORTH_COLOR],
      label: 'above'
    }];
  }
  if (filters.color === 'constellation') return [{ label: 'Star color: constellation' }];
  const shownClasses = new Set(stars.map(getAppearanceClass));
  return Object.entries(getStellarClassData())
    .filter(([stellarClass]) => shownClasses.has(stellarClass))
    .sort(([, left], [, right]) => left.hierarchy - right.hierarchy)
    .map(([stellarClass, { color }]) => ({
      color,
      label: stellarClass === 'Other' ? STELLAR_CLASS_NAMES.Other : `${stellarClass} ${STELLAR_CLASS_NAMES[stellarClass]}`
    }));
}

/** @param {{ stars: Array, clouds?: Array, planes?: string[] }} shown - What is on the maps. */
export function getLegend(filters, { stars, clouds = [], planes = [] }) {
  return [
    ...(stars.length ? getStarColorEntries(filters, stars) : []),
    ...(filters.enableDensityFilter ? [
      { color: toCss(CROWDED_COLOR), label: 'Crowded space' },
      { color: toCss(EMPTY_COLOR), label: 'Empty space' }
    ] : []),
    ...(filters.enableIsolationFilter ? [{ color: toCss(ISOLATION_COLOR), label: 'Isolated space' }] : []),
    ...(filters.showPlaces ? [
      { color: PLACE_TYPES.ocean.color, label: 'Ocean, seas and lakes' },
      { color: PLACE_TYPES.continent.color, label: 'Continents' }
    ] : []),
    ...clouds.map(({ name, color }) => ({ color, label: `${name} cloud` })),
    ...planes.map(plane => ({ color: PLANES[plane].color, label: PLANES[plane].label }))
  ];
}
