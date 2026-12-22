/**
 * @file Reads the settings from the sidebar form.
 */
import { STELLAR_CLASSES } from '../../../shared/constants.js';

/** Reads the form. Fields that are missing or switched off fall back to the given value. */
export function readFilterState(form) {
  const data = form instanceof FormData ? form : new FormData(form);

  const number = (name, fallback) => {
    const value = Number.parseFloat(data.get(name));
    return Number.isFinite(value) ? value : fallback;
  };
  const percent = (name, fallback) => Math.min(100, Math.max(0, number(name, fallback))) / 100;
  const isOn = name => data.has(name);
  // Not `:not(:checked)`: that would also match a partly checked class, see "indeterminate".
  const getUnchecked = name => Array.from(form.querySelectorAll?.(`input[name="${name}"]`) ?? [])
    .filter(input => !input.checked)
    .map(input => input.value);
  const byClass = suffix => Object.fromEntries(
    [...STELLAR_CLASSES, 'Other'].map(stellarClass => [stellarClass, number(`class-${stellarClass}-${suffix}`, undefined)])
  );
  const distances = [number('min-distance', 0), number('max-distance', 20)].sort((left, right) => left - right);

  return {
    minDistance: distances[0],
    maxDistance: distances[1],
    showGrid: isOn('show-grid'),
    showLegend: isOn('show-legend'),
    globeOpaqueSurface: isOn('globe-opaque-surface'),

    starsShown: data.get('stars-shown') ?? 'all',
    hiddenStarClasses: getUnchecked('stellar-class-show-star'),
    hiddenNameClasses: getUnchecked('stellar-class-show-name'),
    size: data.get('size') ?? 'stellar-class',
    color: data.get('color') ?? 'stellar-class',
    opacity: data.get('opacity') ?? 'absolute-magnitude',
    starOpacity: percent('star-opacity', 100),
    starNameOpacity: percent('star-name-opacity', 100),
    showDistanceInLabels: isOn('show-distance-in-labels'),
    stellarClassStarSizes: byClass('star-size'),
    stellarClassLabelSizes: byClass('label-size'),

    enableConnections: isOn('enable-connections'),
    connectionMode: data.get('connection-mode') ?? 'distance',
    connections: number('connections', 7),
    connectionKNearest: Math.round(number('connection-k-nearest', 3)),
    connectionOpacity: percent('connection-opacity', 60),
    connectionWidth: number('connection-width', 2.5),
    connectionSoftness: percent('connection-softness', 20),
    showConnectionDistances: isOn('show-connection-distances'),
    connectionLabelSize: number('connection-label-size', 1),

    enableDensityFilter: isOn('enable-density-filter'),
    density: number('density', 10),
    densityTopPercent: number('density-top-percent', 10),
    densityBottomPercent: number('density-bottom-percent', 10),
    densityTolerance: Math.round(number('density-tolerance', 0)),
    densityCellSize: number('density-cell-size', 3),
    densityOpacity: percent('density-opacity', 100),

    enableIsolationFilter: isOn('enable-isolation-filter'),
    isolation: number('isolation', 5),
    isolationTolerance: Math.round(number('isolation-tolerance', 0)),
    isolationCellSize: number('isolation-cell-size', 3),
    isolationOpacity: percent('isolation-opacity', 100),

    showPlaces: isOn('enable-places'),
    showPlaceNames: isOn('show-place-names'),
    showLand: isOn('show-land'),
    showSeas: isOn('show-seas'),
    showMargins: isOn('show-margins'),
    cutPlaces: isOn('cut-places'),
    placeHeight: number('place-height', 0),
    placeOpacity: percent('place-opacity', 85),

    showTerritories: isOn('show-territories'),
    territoryDistance: number('territory-distance', 15),
    territoryView: data.get('territory-view') ?? 'map',
    territoryColor: data.get('territory-color') ?? 'political',
    territoryHeight: number('territory-height', 0),
    territoryGap: percent('territory-gap', 0),
    territoryOpacity: percent('territory-opacity', 60),

    showEmpires: isOn('show-empires'),
    empireOpacity: percent('empire-opacity', 65),

    selectedDustClouds: data.getAll('dust-clouds'),
    showCloudNames: isOn('show-cloud-names'),
    showSightLines: isOn('show-sight-lines'),
    cloudOpacity: percent('cloud-opacity', 70),

    showConstellationBoundaries: isOn('show-constellation-boundaries'),
    showConstellationNames: isOn('show-constellation-names'),
    showConstellationOverlay: isOn('show-constellation-overlay'),
    constellationLineOpacity: percent('constellation-line-opacity', 40),
    constellationLineWidth: number('constellation-line-width', 1),
    constellationNameOpacity: percent('constellation-name-opacity', 80),

    showGalacticPlane: isOn('show-galactic-plane'),
    showEclipticPlane: isOn('show-ecliptic-plane'),
    showCelestialEquator: isOn('show-celestial-equator'),
    planeOpacity: percent('plane-opacity', 50)
  };
}
