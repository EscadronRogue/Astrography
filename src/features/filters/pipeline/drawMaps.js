/**
 * @file Puts the filtered stars and all overlays on the visible maps.
 *
 * Every layer has a signature of the settings it depends on and is only built
 * again when that signature changes.
 */
import { CUT_DIRECTION } from '../../../render/cameras/turningCamera.js';
import { createLineLayer } from '../../../render/layers/lineLayer.js';
import { SkyOverlay } from '../../../render/layers/skyOverlay.js';
import { PointIndex } from '../../../shared/pointIndex.js';
import { hasPlace } from '../../../shared/starMotion.js';
import { getFrameKey, getViewpointPosition, isDefaultViewpoint } from '../../../shared/viewpoint.js';
import { buildCloudVolumes, buildSightLines, getCloudLabels, paintClouds } from '../../clouds/cloudOverlay.js';
import { buildConnectionLayer, getConnectionSignature } from '../../connections/connectionLayer.js';
import {
  buildConstellationBoundaries,
  getConstellationNames,
  paintConstellationFills
} from '../../constellations/constellationLayer.js';
import { getDensityCells } from '../../density/densityOverlay.js';
import { getEmpires } from '../../empires/empireStore.js';
import { getIsolatedCells } from '../../isolation/isolationOverlay.js';
import { getStarNames } from '../../labels/starLabels.js';
import { createCellGrid } from '../../overlays/cellGrid.js';
import { createCellLayer, paintCells } from '../../overlays/cellLayer.js';
import { getBudgetedOverlayGridSettings, getRuntimeOverlayMaxCells } from '../../overlays/gridBudget.js';
import { getLandscapeKey, getPlaceMap } from '../../places/placeData.js';
import { createPlaceCast, createPlaceFinder, getPlaceAreas } from '../../places/placeLabels.js';
import {
  buildCutFace, buildPlaceBodies, buildPlaceBorders, buildPlaceSkyBorders, buildSelectedPlace, getPlaceLegend,
  getSelectedPlace, getShownZones, paintPlaces
} from '../../places/placeLayer.js';
import {
  PLANES,
  buildDistanceRings,
  buildPlane,
  buildSkyGrid,
  getDistanceRingLabels,
  getGalacticDirectionLabels,
  getShownPlanes,
  getSkyGridLabels
} from '../../planes/planeLayer.js';
import { getStarId } from '../../../shared/starUtils.js';
import { getTerritoryRegions } from '../../territories/territoryRegions.js';
import { drawTerritories, getSliceHeight, getStarStrength, getTerritoryLegend, getTerritorySignature, paintTerritories } from './drawTerritories.js';
import { ROUTE_COLOR, getLegend } from './legend.js';

/** Usual distance between neighbouring stars, which makes a good bucket size for searches. */
const TYPICAL_STAR_SPACING = 5;

let skyOverlay = null;
const results = new Map();

/** Keeps the last result under a name until its signature changes. */
function remember(name, signature, compute) {
  const known = results.get(name);
  if (known?.signature === signature) return known.value;
  const value = compute();
  results.set(name, { signature, value });
  return value;
}

/**
 * Cells of one overlay together with the grid size they were sampled on. `reach` is
 * how far around a place its stars matter.
 */
function sampleOverlay(name, filters, { requestedGridSize, reach = 0, settings }, getCells) {
  const { gridSize } = getBudgetedOverlayGridSettings(
    filters.minDistance,
    filters.maxDistance,
    requestedGridSize,
    { maxCells: getRuntimeOverlayMaxCells() }
  );
  const range = [filters.minDistance, filters.maxDistance, gridSize, getFrameKey()];
  const signature = JSON.stringify([...range, ...settings]);
  const cells = remember(name, signature, () => {
    const sun = getViewpointPosition().multiplyScalar(-1);
    return getCells(createCellGrid({ ...filters, gridSize, reach }, sun));
  });
  return { name, cells, gridSize, requestedGridSize, reach, signature };
}

export function getOverlays({ filters, allStars }) {
  const overlays = [];
  // Every star of the catalogue counts, also those outside the shown range or hidden by a setting:
  // a place next to a star that is not drawn is neither empty nor isolated.
  const getStarIndex = () => remember('star-index', getFrameKey(), () => (
    new PointIndex(allStars.filter(hasPlace).map(star => star.truePosition), TYPICAL_STAR_SPACING)
  ));

  if (filters.enableDensityFilter) {
    const settings = {
      radius: filters.density,
      ignored: filters.densityTolerance,
      topPercent: filters.densityTopPercent,
      bottomPercent: filters.densityBottomPercent
    };
    overlays.push({
      ...sampleOverlay('density', filters,
        { requestedGridSize: filters.densityCellSize, reach: filters.density, settings: Object.values(settings) },
        cells => getDensityCells(cells, getStarIndex(), settings)),
      opacity: filters.densityOpacity
    });
  }
  if (filters.enableIsolationFilter) {
    const settings = { minIsolation: filters.isolation, ignored: filters.isolationTolerance };
    overlays.push({
      ...sampleOverlay('isolation', filters,
        { requestedGridSize: filters.isolationCellSize, reach: filters.isolation, settings: Object.values(settings) },
        cells => getIsolatedCells(cells, getStarIndex(), settings)),
      opacity: filters.isolationOpacity
    });
  }
  return overlays;
}

function drawPlanes(map, filters, atSun) {
  const { projection } = map;
  const radius = filters.maxDistance;
  const shown = getShownPlanes(filters, atSun);
  Object.keys(PLANES).forEach(plane => {
    const isVisible = shown.includes(plane);
    map.setLayer(plane, isVisible && `${filters.planeOpacity}:${projection.isSky ? '' : radius}`, () => (
      isVisible ? buildPlane(plane, projection, { opacity: filters.planeOpacity, radius }) : null
    ));
  });
  map.setLabels('directions', shown.includes('galactic') ? getGalacticDirectionLabels(projection, radius) : []);
}

/** Longitudes and latitudes on the sky, distance rings in space. */
function drawScale(map, { showGrid, maxDistance }) {
  const { projection } = map;
  map.setLayer('grid', showGrid && (projection.isSky || maxDistance), () => {
    if (!showGrid) return null;
    return projection.isSky ? buildSkyGrid(projection) : buildDistanceRings(projection, maxDistance);
  });
  // The flat map writes them along its edges.
  if (!showGrid || projection.drawScale) map.setLabels('scale', []);
  else map.setLabels('scale', projection.isSky ? getSkyGridLabels(projection) : getDistanceRingLabels(projection, maxDistance));
}

function drawConstellations(map, filters, atSun) {
  const { projection } = map;
  const canShow = projection.isSky && atSun;
  const showBoundaries = canShow && filters.showConstellationBoundaries;
  const { constellationLineOpacity: opacity, constellationLineWidth: width } = filters;
  map.setLayer('boundaries', showBoundaries && `${opacity}:${width}`, () => (
    showBoundaries ? buildConstellationBoundaries(projection, { opacity, width }) : null
  ));
  map.setLabelOpacity('constellations', filters.constellationNameOpacity);
  map.setLabels('constellations', canShow && filters.showConstellationNames ? getConstellationNames(projection) : []);
}

function drawConnections(map, connections, filters) {
  const style = { width: filters.connectionWidth, labelSize: filters.connectionLabelSize };
  const signature = `${getConnectionSignature(connections, { ...style, viewpoint: getFrameKey() })}`;
  let labels = null;
  map.setLayer('connections', `${signature}:${filters.connectionSoftness}`, () => {
    const layer = buildConnectionLayer(connections, map.projection, style);
    labels = layer.labels;
    return createLineLayer(layer.segments, { hardness: 1 - filters.connectionSoftness, renderOrder: 3 });
  });
  map.setLayerOpacity('connections', filters.connectionOpacity);
  map.setLabelOpacity('connections', filters.showConnectionDistances ? Math.min(1, filters.connectionOpacity * 1.6) : 0);
  if (labels) map.setLabels('connections', labels);
}

/** The jumps of a route. The sky maps have none that begins or ends at the viewpoint. */
function drawRoute(map, route, stars, filters) {
  const shown = new Set(stars);
  const jumps = route?.stops.slice(1).map((starB, index) => ({
    starA: route.stops[index], starB, distance: route.jumps[index], pairKey: `route ${index}`
  })).filter(({ starA, starB }) => shown.has(starA) && shown.has(starB)) ?? [];
  const signature = jumps.length > 0 && [...jumps.map(({ starA, starB }) => `${getStarId(starA)}|${getStarId(starB)}`), getFrameKey()].join();
  let labels = [];
  const isNew = map.setLayer('route', signature, () => {
    if (!signature) return null;
    const layer = buildConnectionLayer(jumps, map.projection, { width: 2.5, labelSize: 1.25, color: ROUTE_COLOR });
    labels = layer.labels;
    return createLineLayer(layer.segments, { renderOrder: 4 });
  });
  if (isNew) map.setLabels('route', labels);
  map.setLayerOpacity('route', filters.routeOpacity);
  map.setLabelOpacity('route', filters.routeOpacity);
  map.setRoute(jumps.length ? route.stops : []);
}

function drawClouds(map, cloudMap, clouds, filters) {
  const { projection } = map;
  const { minDistance, maxDistance, cloudOpacity } = filters;
  const signature = clouds.length > 0 && !projection.isSky && `${clouds.map(({ name }) => name)}:${getFrameKey()}`;
  map.setLayer('clouds', signature, () => (signature ? buildCloudVolumes(cloudMap.grid, clouds) : null));
  map.setLayerOpacity('clouds', cloudOpacity);
  map.setLayerRange('clouds', minDistance, maxDistance);
  const hasLines = signature && filters.showSightLines;
  map.setLayer('sight-lines', hasLines && `${signature}:${minDistance}:${maxDistance}`, () => (
    hasLines ? buildSightLines(cloudMap.lines, clouds, filters) : null
  ));
  map.setLabels('clouds', filters.showCloudNames ? getCloudLabels(projection, clouds, filters) : []);
}

const arePlacesShown = filters => filters.showPlaces && getPlaceMap() !== null;

function drawPlaces(map, filters) {
  const { projection } = map;
  const isOn = arePlacesShown(filters);
  const { minDistance, maxDistance, cutPlaces, placeHeight, placeOpacity } = filters;
  const zones = Object.values(getShownZones(filters));
  const selected = isOn ? getSelectedPlace(filters) : null;
  const landscape = getLandscapeKey();
  if (projection.isSky) {
    const signature = isOn && !selected && [minDistance, maxDistance, ...zones, landscape].join();
    map.setLayer('place-borders', signature, () => (signature ? buildPlaceSkyBorders(projection, filters) : null));
    map.setLayerOpacity('place-borders', placeOpacity);
  } else {
    const setLayer = (name, isShown, signature, build) => {
      map.setLayer(name, isShown && `${signature}:${landscape}`, () => (isShown ? build() : null));
      map.setLayerOpacity(name, placeOpacity);
      map.setLayerRange(name, minDistance, maxDistance);
    };
    const isCut = isOn && cutPlaces;
    const cut = isCut ? placeHeight : '';
    setLayer('places', isOn, [...zones, cut, selected?.name], () => buildPlaceBodies(filters, selected));
    setLayer('selected-place', selected !== null, [selected?.name, cut], () => buildSelectedPlace(selected, filters));
    setLayer('cut-face', isCut, [...zones, cut, minDistance, maxDistance, selected?.name], () => buildCutFace(filters, selected));
    setLayer('place-borders', isOn, [...zones, cut, minDistance, maxDistance, selected?.name], () => buildPlaceBorders(filters));
    // What lies below the cut would only disturb the picture.
    map.setLayerOpacity('cut-face', Math.min(1, 1.2 * placeOpacity));
    map.view.setHomeDirection(isCut || (!isOn && getSliceHeight(filters) !== null) ? CUT_DIRECTION : undefined);
  }
  map.placeFinder = isOn ? createPlaceFinder(projection, filters) : null;
  map.setAreas(isOn && filters.showPlaceNames ? getPlaceAreas(filters) : [], createPlaceCast(projection, filters));
}

function drawCells(map, overlays) {
  const names = new Set(overlays.map(overlay => `cells-${overlay.name}`));
  overlays.forEach(({ name, cells, gridSize, signature, opacity }) => {
    map.setLayer(`cells-${name}`, signature, () => createCellLayer(cells, gridSize));
    map.setLayerOpacity(`cells-${name}`, opacity);
  });
  map.getLayerNames().forEach(name => {
    if (name.startsWith('cells-') && !names.has(name)) map.setLayer(name, false, () => null);
  });
}

/** Density, isolation, clouds and constellation colors, painted once for all sky maps. */
function updateSkyOverlay({ overlays, showFills, cloudMap, clouds, territories, filters }) {
  skyOverlay ??= new SkyOverlay();
  const showPlaces = arePlacesShown(filters);
  const { minDistance, maxDistance, placeOpacity, cloudOpacity } = filters;
  const range = [minDistance, maxDistance, getFrameKey()];
  const signature = JSON.stringify([
    showFills,
    showPlaces && [...range, ...Object.values(getShownZones(filters)), placeOpacity, getSelectedPlace(filters)?.name],
    territories && !showPlaces && getTerritorySignature(territories, filters),
    clouds.length > 0 && [...range, cloudOpacity, clouds.map(({ name }) => name)],
    overlays.map(({ name, signature: own, opacity }) => [name, own, opacity])
  ]);
  skyOverlay.update(signature, target => {
    if (showFills) paintConstellationFills(target);
    if (showPlaces) paintPlaces(target, filters);
    if (territories && !showPlaces) paintTerritories(target, territories, filters);
    if (clouds.length) paintClouds(target, cloudMap.grid, clouds, filters);
    overlays.forEach(({ cells, gridSize, opacity }) => paintCells(target, cells, gridSize, opacity));
  });
  return skyOverlay;
}

/** @returns {{ overlays: Array }} */
export function drawMaps(ctx, { filters, cloudMap, stars, connections, route, skyStars, skyConnections }) {
  const maps = Object.values(ctx.getMaps());
  const allStars = ctx.state.cachedStars;
  const atSun = isDefaultViewpoint();
  const overlays = getOverlays({ filters, allStars });
  const clouds = cloudMap?.clouds.filter(({ file }) => filters.selectedDustClouds.includes(file)) ?? [];
  const legend = filters.showLegend ? getLegend(filters, {
    stars,
    clouds,
    planes: getShownPlanes(filters, atSun),
    route
  }) : [];
  const names = getStarNames(stars);
  const territories = getTerritoryRegions(filters, getEmpires(), ctx.state.selectedStarData);

  maps.forEach(map => {
    map.view.setContentRadius(filters.maxDistance);
    if (map.projection.name === 'globe') map.setSurfaceOpaque(filters.globeOpaqueSurface);
  });
  maps.filter(map => map.isVisible).forEach(map => {
    const { isSky } = map.projection;
    drawConstellations(map, filters, atSun);
    drawPlanes(map, filters, atSun);
    drawScale(map, filters);
    map.setStarOpacity(filters.starOpacity);
    map.setStarNameOpacity(filters.showStarNames ? filters.starNameOpacity : 0);
    map.setStars(isSky ? skyStars : stars, names, getStarStrength(map.projection, arePlacesShown(filters) ? null : territories, filters));
    drawConnections(map, isSky ? skyConnections : connections, filters);
    drawRoute(map, route, isSky ? skyStars : stars, filters);
    drawClouds(map, cloudMap, clouds, filters);
    drawPlaces(map, filters);
    drawTerritories(map, territories, filters, { arePlacesShown: arePlacesShown(filters) });
    if (isSky) map.setSkyOverlay(updateSkyOverlay({
        overlays, cloudMap, clouds, territories, filters, showFills: atSun && filters.showConstellationOverlay
      }));
    else drawCells(map, overlays);
    map.setLegend(filters.showLegend ? [
      ...legend, ...getPlaceLegend(map.projection, filters),
      ...(territories && !arePlacesShown(filters) ? getTerritoryLegend(filters) : [])
    ] : []);
  });

  return { overlays };
}
