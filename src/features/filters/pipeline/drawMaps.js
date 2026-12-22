/**
 * @file Puts the filtered stars and all overlays on the visible maps.
 *
 * Every layer has a signature of the settings it depends on and is only built
 * again when that signature changes.
 */
import { createLineLayer, SegmentBuffer } from '../../../render/layers/lineLayer.js';
import { SkyOverlay } from '../../../render/layers/skyOverlay.js';
import { PointIndex } from '../../../shared/pointIndex.js';
import { getViewpointPosition, getViewpointStarId, isDefaultViewpoint } from '../../../shared/viewpoint.js';
import { getCloudCells, pushCloudLines } from '../../clouds/cloudOverlay.js';
import { buildConnectionLayer, getConnectionSignature } from '../../connections/connectionLayer.js';
import {
  buildConstellationBoundaries,
  getConstellationNames,
  paintConstellationFills
} from '../../constellations/constellationLayer.js';
import { getDensityCells } from '../../density/densityOverlay.js';
import { getIsolatedCells } from '../../isolation/isolationOverlay.js';
import { createCellGrid } from '../../overlays/cellGrid.js';
import { createCellLayer, paintCells } from '../../overlays/cellLayer.js';
import { getBudgetedOverlayGridSettings, getRuntimeOverlayMaxCells } from '../../overlays/gridBudget.js';
import {
  PLANES,
  buildDistanceRings,
  buildPlane,
  buildSkyGrid,
  getDistanceRingLabels,
  getGalacticDirectionLabels,
  getGlobeGridLabels,
  getShownPlanes
} from '../../planes/planeLayer.js';
import { getDisplayDistance } from '../logic/displayMetrics.js';
import { getLegend } from './legend.js';

const TRUE_MAP = 'TrueCoordinates';
const GLOBE = 'Globe';
const CLOUD_GRID_SIZE = 2;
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
  const range = [filters.minDistance, filters.maxDistance, gridSize, getViewpointStarId()];
  const signature = JSON.stringify([...range, ...settings]);
  const cells = remember(name, signature, () => {
    const sun = getViewpointPosition().multiplyScalar(-1);
    return getCells(createCellGrid({ ...filters, gridSize, reach }, sun));
  });
  return { name, cells, gridSize, requestedGridSize, reach, signature };
}

export function getOverlays({ filters, clouds, allStars }) {
  const overlays = [];
  // Every star of the catalogue counts, also those outside the shown range or hidden by a setting:
  // a place next to a star that is not drawn is neither empty nor isolated.
  const getStarIndex = () => remember('star-index', getViewpointStarId(), () => (
    new PointIndex(allStars.map(star => star.truePosition), TYPICAL_STAR_SPACING)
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
  if (filters.dustCloudMode === 'density') {
    clouds.forEach(cloud => overlays.push({
      ...sampleOverlay(`cloud-${cloud.name}`, filters,
        { requestedGridSize: CLOUD_GRID_SIZE, settings: [filters.cloudDensityRadius] },
        cells => getCloudCells(cells, cloud, filters.cloudDensityRadius)),
      opacity: filters.cloudDensityOpacity
    }));
  }
  return overlays;
}

/** Cloud stars inside the shown distance range; stars of hidden classes still count. */
function getCloudStarsInRange(cloud, filters) {
  return cloud.stars.filter(star => {
    const distance = getDisplayDistance(star);
    return distance >= filters.minDistance && distance <= filters.maxDistance;
  });
}

function drawPlanes(map, filters, atSun) {
  const { mapType } = map;
  const radius = filters.maxDistance;
  const shown = getShownPlanes(filters, atSun);
  Object.keys(PLANES).forEach(plane => {
    const isVisible = shown.includes(plane);
    map.setLayer(plane, isVisible && `${filters.planeOpacity}:${mapType === TRUE_MAP ? radius : ''}`, () => (
      isVisible ? buildPlane(plane, mapType, { opacity: filters.planeOpacity, radius }) : null
    ));
  });
  return shown.includes('galactic') ? getGalacticDirectionLabels(mapType, radius) : [];
}

/** Distance rings in space, hours and degrees on the sky. */
function drawScale(map, { showGrid, maxDistance }) {
  const isTrueMap = map.mapType === TRUE_MAP;
  map.setLayer('grid', showGrid && (isTrueMap ? maxDistance : true), () => {
    if (!showGrid) return null;
    return isTrueMap ? buildDistanceRings(maxDistance) : buildSkyGrid(map.mapType);
  });
  if (!showGrid) return [];
  if (isTrueMap) return getDistanceRingLabels(maxDistance);
  // The flat map writes its hours and degrees along the edges by itself.
  return map.mapType === GLOBE ? getGlobeGridLabels() : [];
}

function drawConstellations(map, filters, atSun) {
  const { mapType } = map;
  if (mapType === TRUE_MAP) return [];
  const showBoundaries = atSun && filters.showConstellationBoundaries;
  const showNames = atSun && filters.showConstellationNames;
  const { constellationLineOpacity: opacity, constellationLineWidth: width, constellationNameOpacity } = filters;
  map.setLayer('boundaries', showBoundaries && `${opacity}:${width}`, () => (
    showBoundaries ? buildConstellationBoundaries(mapType, { opacity, width }) : null
  ));
  map.setLabelOpacity('constellations', constellationNameOpacity);
  return showNames ? getConstellationNames(mapType) : [];
}

function drawConnections(map, connections, filters) {
  const style = { width: filters.connectionWidth, labelSize: filters.connectionLabelSize };
  const signature = `${getConnectionSignature(connections, { ...style, viewpoint: getViewpointStarId() })}`;
  let labels = null;
  map.setLayer('connections', `${signature}:${filters.connectionSoftness}`, () => {
    const layer = buildConnectionLayer(connections, map.mapType, style);
    labels = layer.labels;
    return createLineLayer(layer.segments, { hardness: 1 - filters.connectionSoftness, renderOrder: 3 });
  });
  map.setLayerOpacity('connections', filters.connectionOpacity);
  map.setLabelOpacity('connections', filters.showConnectionDistances ? Math.min(1, filters.connectionOpacity * 1.6) : 0);
  if (labels) map.setLabels('connections', labels);
}

/** Whether there is anything of a cloud on the maps, so the legend has to explain it. */
function isCloudDrawn(cloud, filters, overlays) {
  if (filters.dustCloudMode === 'lines') return getCloudStarsInRange(cloud, filters).length > 1;
  return overlays.some(({ name, cells }) => name === `cloud-${cloud.name}` && cells.length > 0);
}

function drawClouds(map, clouds, filters) {
  const isShown = filters.dustCloudMode === 'lines' && clouds.length > 0;
  const signature = isShown && JSON.stringify([
    clouds.map(cloud => cloud.name), filters.minDistance, filters.maxDistance, getViewpointStarId()
  ]);
  map.setLayer('cloud-lines', signature, () => {
    if (!isShown) return null;
    const segments = new SegmentBuffer();
    clouds.forEach(cloud => {
      const stars = getCloudStarsInRange(cloud, filters).filter(star => map.getStarPosition(star));
      pushCloudLines(segments, cloud, stars, map.mapType);
    });
    return createLineLayer(segments, { renderOrder: 2 });
  });
  map.setLayerOpacity('cloud-lines', filters.cloudOpacity);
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

/** Density, isolation, clouds and constellation colors, painted once for the flat map and the globe. */
function updateSkyOverlay(overlays, showFills) {
  skyOverlay ??= new SkyOverlay();
  const signature = JSON.stringify([showFills, overlays.map(({ name, signature: own, opacity }) => [name, own, opacity])]);
  skyOverlay.update(signature, target => {
    if (showFills) paintConstellationFills(target);
    overlays.forEach(({ cells, gridSize, opacity }) => paintCells(target, cells, gridSize, opacity));
  });
  return skyOverlay;
}

/** @returns {{ overlays: Array, cloudCounts: Object }} The counts say how many stars of each cloud are in range. */
export function drawMaps(ctx, { filters, clouds, stars, connections, skyStars, skyConnections }) {
  const { trueCoordinatesMap, globeMap, uvMap } = ctx.getMaps();
  const allStars = ctx.state.cachedStars;
  const atSun = isDefaultViewpoint();
  const overlays = getOverlays({ filters, clouds, allStars });
  const legend = filters.showLegend ? getLegend(filters, {
    stars,
    clouds: clouds.filter(cloud => isCloudDrawn(cloud, filters, overlays)),
    planes: getShownPlanes(filters, atSun)
  }) : [];

  if (globeMap.isVisible || uvMap.isVisible) {
    const overlay = updateSkyOverlay(overlays, atSun && filters.showConstellationOverlay);
    [globeMap, uvMap].forEach(map => map.setSkyOverlay(overlay));
  }
  globeMap.setSurfaceOpaque(filters.globeOpaqueSurface);
  trueCoordinatesMap.setContentRadius(filters.maxDistance);

  [trueCoordinatesMap, globeMap, uvMap].filter(map => map.isVisible).forEach(map => {
    const isTrueMap = map.mapType === TRUE_MAP;
    map.setLabels('constellations', drawConstellations(map, filters, atSun));
    map.setLabels('directions', drawPlanes(map, filters, atSun));
    map.setLabels('scale', drawScale(map, filters));
    map.setStarOpacity(filters.starOpacity);
    map.setStarNameOpacity(filters.starNameOpacity);
    map.setStars(isTrueMap ? stars : skyStars);
    drawConnections(map, isTrueMap ? connections : skyConnections, filters);
    drawClouds(map, clouds, filters);
    if (isTrueMap) drawCells(map, overlays);
    map.setLegend(legend);
  });

  return {
    overlays,
    cloudCounts: Object.fromEntries(clouds.map(cloud => [
      cloud.file,
      { shown: getCloudStarsInRange(cloud, filters).length, listed: cloud.listed }
    ]))
  };
}
