/**
 * @file Reads the settings from the sidebar form.
 */
import { STELLAR_CLASSES } from '../../../shared/constants.js';
import { DEFAULTS } from './settings.js';

/** Reads the form. Fields that are missing have their default. */
export function readFilterState(form) {
  const data = form instanceof FormData ? form : new FormData(form);

  const number = (name, fallback = DEFAULTS[name]) => {
    const value = Number.parseFloat(data.get(name));
    return Number.isFinite(value) ? value : fallback;
  };
  const percent = name => Math.min(100, Math.max(0, number(name))) / 100;
  const choice = name => data.get(name) ?? DEFAULTS[name];
  const isOn = name => data.has(name);
  // Not `:not(:checked)`: that would also match a partly checked class, see "indeterminate".
  const getUnchecked = name => Array.from(form.querySelectorAll?.(`input[name="${name}"]`) ?? [])
    .filter(input => !input.checked)
    .map(input => input.value);
  const byClass = suffix => Object.fromEntries(
    [...STELLAR_CLASSES, 'Other'].map(stellarClass => [stellarClass, number(`class-${stellarClass}-${suffix}`, undefined)])
  );
  const distances = [number('min-distance'), number('max-distance')].sort((left, right) => left - right);

  return {
    minDistance: distances[0],
    maxDistance: distances[1],
    /** Years from now. */
    time: number('time'),
    basePlane: choice('base-plane'),
    showGrid: isOn('show-grid'),
    showLegend: isOn('show-legend'),
    globeOpaqueSurface: isOn('globe-opaque-surface'),

    starsShown: choice('stars-shown'),
    hiddenStarClasses: getUnchecked('stellar-class-show-star'),
    hiddenNameClasses: getUnchecked('stellar-class-show-name'),
    size: choice('size'),
    color: choice('color'),
    opacity: choice('opacity'),
    starOpacity: percent('star-opacity'),
    showStarNames: isOn('show-star-names'),
    starNameOpacity: percent('star-name-opacity'),
    showDistanceInLabels: isOn('show-distance-in-labels'),
    stellarClassStarSizes: byClass('star-size'),
    stellarClassLabelSizes: byClass('label-size'),

    enableConnections: isOn('enable-connections'),
    connectionMode: choice('connection-mode'),
    connections: number('connections'),
    connectionKNearest: Math.round(number('connection-k-nearest')),
    connectionOpacity: percent('connection-opacity'),
    connectionWidth: number('connection-width'),
    connectionSoftness: percent('connection-softness'),
    showConnectionDistances: isOn('show-connection-distances'),
    connectionLabelSize: number('connection-label-size'),

    showRoute: isOn('show-route'),
    routeFrom: choice('route-from'),
    routeTo: choice('route-to'),
    routeJump: number('route-jump'),
    routeOpacity: percent('route-opacity'),

    enableDensityFilter: isOn('enable-density-filter'),
    density: number('density'),
    densityTopPercent: number('density-top-percent'),
    densityBottomPercent: number('density-bottom-percent'),
    densityTolerance: Math.round(number('density-tolerance')),
    densityCellSize: number('density-cell-size'),
    densityOpacity: percent('density-opacity'),

    enableIsolationFilter: isOn('enable-isolation-filter'),
    isolation: number('isolation'),
    isolationTolerance: Math.round(number('isolation-tolerance')),
    isolationCellSize: number('isolation-cell-size'),
    isolationOpacity: percent('isolation-opacity'),

    showPlaces: isOn('enable-places'),
    showPlaceNames: isOn('show-place-names'),
    showLand: isOn('show-land'),
    showSeas: isOn('show-seas'),
    showMargins: isOn('show-margins'),
    cutPlaces: isOn('cut-places'),
    placeHeight: number('place-height'),
    placeOpacity: percent('place-opacity'),

    showTerritories: isOn('show-territories'),
    territoryDistance: number('territory-distance'),
    territoryView: choice('territory-view'),
    territoryColor: choice('territory-color'),
    territoryHeight: number('territory-height'),
    territoryGap: percent('territory-gap'),
    territoryOpacity: percent('territory-opacity'),

    showEmpires: isOn('show-empires'),
    empireOpacity: percent('empire-opacity'),

    // Nobody knows how they move.
    selectedDustClouds: number('time') ? [] : data.getAll('dust-clouds'),
    showCloudNames: isOn('show-cloud-names'),
    showSightLines: isOn('show-sight-lines'),
    cloudOpacity: percent('cloud-opacity'),

    showConstellationBoundaries: isOn('show-constellation-boundaries'),
    showConstellationNames: isOn('show-constellation-names'),
    showConstellationOverlay: isOn('show-constellation-overlay'),
    constellationLineOpacity: percent('constellation-line-opacity'),
    constellationLineWidth: number('constellation-line-width'),
    constellationNameOpacity: percent('constellation-name-opacity'),

    showGalacticPlane: isOn('show-galactic-plane'),
    showEclipticPlane: isOn('show-ecliptic-plane'),
    showCelestialEquator: isOn('show-celestial-equator'),
    planeOpacity: percent('plane-opacity')
  };
}
