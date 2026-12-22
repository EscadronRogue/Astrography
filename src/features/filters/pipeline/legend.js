/**
 * @file What the colors on the maps mean with the current settings.
 */
import { GALACTIC_NORTH_COLOR, GALACTIC_SOUTH_COLOR, STELLAR_CLASS_NAMES } from '../../../shared/constants.js';
import { getAppearanceClass } from '../../../shared/stellarClassUtils.js';
import { CROWDED_COLOR, EMPTY_COLOR } from '../../density/densityOverlay.js';
import { ISOLATION_COLOR } from '../../isolation/isolationOverlay.js';
import { PLANES } from '../../planes/planeLayer.js';
import { describeRoute } from '../../routes/routeModel.js';
import { getStellarClassData } from '../logic/stellarClassData.js';

/** Of the line, its distances, and the rings around both ends. */
export const ROUTE_COLOR = '#ffe9c4';

function toCss({ r, g, b }) {
  return `rgb(${[r, g, b].map(channel => Math.round(channel * 255)).join(', ')})`;
}

function getStarColorEntries(filters, stars) {
  if (filters.color === 'galactic-plane') {
    return [{
      labelBefore: 'Below the Milky Way',
      gradient: [GALACTIC_SOUTH_COLOR, '#ffffff', GALACTIC_NORTH_COLOR],
      label: 'Above it'
    }];
  }
  if (filters.color === 'constellation') return [{ label: 'Colors of the constellations' }];
  const shownClasses = new Set(stars.map(getAppearanceClass));
  return Object.entries(getStellarClassData())
    .filter(([stellarClass]) => shownClasses.has(stellarClass))
    .sort(([, left], [, right]) => left.hierarchy - right.hierarchy)
    .map(([stellarClass, { color }]) => ({
      color,
      label: stellarClass === 'Other' ? STELLAR_CLASS_NAMES.Other : `${stellarClass} ${STELLAR_CLASS_NAMES[stellarClass]}`
    }));
}

/** @param {{ stars: Array, clouds?: Array, planes?: string[], route?: Object }} shown - What is on the maps. */
export function getLegend(filters, { stars, clouds = [], planes = [], route = null }) {
  return [
    ...(stars.length ? getStarColorEntries(filters, stars) : []),
    ...(filters.enableDensityFilter ? [
      { color: toCss(CROWDED_COLOR), label: 'Most crowded' },
      { color: toCss(EMPTY_COLOR), label: 'Emptiest' }
    ] : []),
    ...(filters.enableIsolationFilter ? [{ color: toCss(ISOLATION_COLOR), label: 'Isolated' }] : []),
    // Their names stand on the maps in the same colors.
    ...(filters.showCloudNames ? [] : clouds).map(({ latin, color }) => ({ color, label: latin })),
    ...(route ? [{ color: ROUTE_COLOR, label: `Route: ${describeRoute(route)}` }] : []),
    ...planes.map(plane => ({ color: PLANES[plane].color, label: PLANES[plane].label }))
  ];
}
