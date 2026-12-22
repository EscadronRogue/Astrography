/**
 * @file Starts the app: loads the stars, creates the maps and connects them to the settings.
 */
import { state } from './appStateFactory.js';
import { setupExportBindings } from './exportBindings.js';
import { hideProgress, setProgress, showStartError } from './loadingProgress.js';
import { MapView } from './mapView.js';
import { loadPresets, savePresets } from './presets.js';
import { setupMapToggles } from './projectionVisibility.js';
import { createRenderRequester } from './renderFrame.js';
import { revealStar } from './revealStar.js';
import { projectStars } from './starPreprocessor.js';
import { updateViewpointControls } from './viewpointControls.js';
import { loadStarData } from '../data/loaders/loadStarData.js';
import { loadConstellationData } from '../features/constellations/constellationDataService.js';
import { buildAndApplyFilters } from '../features/filters/pipeline/filterPipeline.js';
import { ZONE_SETTINGS, getPlacePoint, getZone, loadPlaces } from '../features/places/placeData.js';
import { loadEmblems } from '../features/empires/emblems.js';
import { assignSystem, createEmpire, getActiveEmpire, getEmpireOf, loadEmpires, onEmpiresChange } from '../features/empires/empireStore.js';
import { getSystemOf, setTerritoryStars } from '../features/territories/territoryData.js';
import { formatDistance } from '../features/filters/logic/starVisibility.js';
import { closeDetails, initStarInteractions, selectStar, setupSelectionControls, showTitle } from '../render/interactions/starInteractions.js';
import { setTooltipActions } from '../render/interactions/tooltips.js';
import { FLAT } from '../render/projections/flat.js';
import { GLOBE } from '../render/projections/globe.js';
import { SPACE } from '../render/projections/space.js';
import { MAP_FONTS } from '../render/text/glyphAtlas.js';
import { logError } from '../shared/logger.js';
import { endPerformanceMeasure, startPerformanceMeasure } from '../shared/performanceMetrics.js';
import { scheduleAfterPaint, setRenderRequester } from '../shared/renderScheduler.js';
import { getStarSystemName } from '../shared/starUtils.js';
import { notify, notifyError } from '../shared/userNotifications.js';
import { getViewpointPosition, setViewpointStar } from '../shared/viewpoint.js';
import { setupMapTools } from '../ui/mapTools.js';
import { buildPlaceList, buildSidebar } from '../ui/sidebar/buildSidebar.js';
import { setupEmpirePanel } from '../ui/sidebar/empirePanel.js';
import { setupStarSearch } from '../ui/starSearch.js';

const FONT_TIMEOUT_MS = 3000;
/** Wait after a change, so a burst of changes causes one update. */
const CHANGE_DELAY_MS = 60;
/** While a slider is dragged the maps follow, as long as an update is quicker than this. */
const LIVE_UPDATE_LIMIT_MS = 140;
const LIVE_DELAY_MS = 15;

const yieldToUI = () => new Promise(resolve => { scheduleAfterPaint(resolve); });

/** Text on the maps is drawn, not styled, so its fonts have to be there first. */
async function loadMapFonts() {
  const fonts = Object.values(MAP_FONTS).map(({ css }) => document.fonts.load(css));
  await Promise.race([
    Promise.allSettled(fonts),
    new Promise(resolve => { setTimeout(resolve, FONT_TIMEOUT_MS); })
  ]);
}

function updateStarCount({ filters, stars }) {
  const range = filters.minDistance > 0
    ? `from ${filters.minDistance} to ${formatDistance(filters.maxDistance)}`
    : `within ${formatDistance(filters.maxDistance)}`;
  document.getElementById('star-count').textContent =
    `${stars.length.toLocaleString('en')} ${stars.length === 1 ? 'star' : 'stars'} ${range}`;
}

function createContext(form, maps, sidebar, requestRender) {
  let timer = 0;
  /** Name of the slider that moved since the last update, and how long updates took for each. */
  let slider = '';
  const durations = new Map();
  const ctx = {
    state,
    getMaps: () => maps,
    requestRender,
    syncControls: sidebar.sync,
    saveSettings: () => savePresets(form),

    async applyFilters() {
      clearTimeout(timer);
      timer = 0;
      const changed = slider;
      slider = '';
      const measure = startPerformanceMeasure('filters.apply');
      try {
        await buildAndApplyFilters(ctx);
      } catch (error) {
        logError('Filter update failed:', error);
        notifyError('The maps could not be updated', error);
      } finally {
        durations.set(changed, endPerformanceMeasure(measure).durationMs);
      }
    },

    scheduleFilters() {
      clearTimeout(timer);
      timer = setTimeout(ctx.applyFilters, CHANGE_DELAY_MS);
    },

    /** Updates the maps while a slider moves, unless that would make it stutter. */
    scheduleLiveUpdate(name) {
      slider = name;
      // An update that is already waiting is not put off, or nothing would change before the slider stops.
      if (!timer && (durations.get(name) ?? 0) < LIVE_UPDATE_LIMIT_MS) timer = setTimeout(ctx.applyFilters, LIVE_DELAY_MS);
    },

    onFiltersApplied(result) {
      sidebar.update(result);
      updateStarCount(result);
      ctx.markPlace?.(state.selectedPlace);
      Object.values(maps).forEach(map => showTitle(ctx, map));
      // Details of a star that is no longer on the maps would point at nothing.
      if (state.selectedStarData && !result.stars.includes(state.selectedStarData)) selectStar(ctx, null);
    },

    /** Moves the origin of all maps to a star, or back to the Sun with null. */
    async changeViewpoint(star) {
      setViewpointStar(star);
      state.viewpointStar = star;
      projectStars(state.cachedStars);
      updateViewpointControls(star);
      selectStar(ctx, null);
      // The old view looked at something that is somewhere else now.
      Object.values(maps).forEach(map => map.view.reset());
      await ctx.applyFilters();
    }
  };
  return ctx;
}

/** Clicks on the maps add stars to an empire while that is switched on in its panel. */
function setupEmpires(ctx) {
  const panel = setupEmpirePanel({
    onEdit: isEditing => {
      // A selected star would hide all others.
      if (isEditing && state.selectedStarData) selectStar(ctx, null);
      ctx.syncControls();
      ctx.applyFilters();
    }
  });
  onEmpiresChange(ctx.applyFilters);

  /** Adds a system to the active empire or takes it out. Returns false if clicks do something else now. */
  ctx.editEmpire = ({ name, star }) => {
    const empire = getActiveEmpire();
    if (!panel.isEditing() || !empire) return false;
    assignSystem(name, empire.systems.includes(name) ? null : empire.id, star.constellation);
    return true;
  };
  ctx.isEditingEmpire = panel.isEditing;
  ctx.stopEditingEmpire = panel.stopEditing;
  /** What a click on a system would do, or null. */
  ctx.getEmpireHint = system => {
    const empire = panel.isEditing() ? getActiveEmpire() : null;
    if (!empire) return null;
    if (!system) return `Click on stars to add them to ${empire.name}`;
    return empire.systems.includes(system.name) ? `Click to take ${system.name} out of ${empire.name}` : `Click to add ${system.name} to ${empire.name}`;
  };
  /** Buttons for a system in the bar on the maps and in the details of its star. */
  ctx.getEmpireActions = ({ name, star }) => {
    const [owner, active] = [getEmpireOf(name), getActiveEmpire()];
    const showAll = () => {
      document.getElementById('show-empires').checked = true;
      ctx.syncControls();
    };
    if (owner) return [{ label: `Leave ${owner.name}`, run: () => assignSystem(name, null) }];
    return [
      ...(active ? [{ label: `Add to ${active.name}`, run: () => { showAll(); assignSystem(name, active.id, star.constellation); } }] : []),
      { label: active ? 'New empire' : 'Found an empire', run: () => { showAll(); assignSystem(name, createEmpire().id, star.constellation); panel.open(); } }
    ];
  };
}

/** Everything that happens on the maps and in the header. */
function setupInteractions(ctx, maps) {
  const systems = new Map();
  state.cachedStars.forEach(star => {
    const system = getStarSystemName(star);
    if (!systems.has(system)) systems.set(system, []);
    systems.get(system).push(star);
  });

  setTooltipActions({
    onViewFrom: star => ctx.changeViewpoint(star),
    onSelect: star => revealStar(ctx, maps, star),
    onClose: () => closeDetails(ctx),
    getEmpireActions: star => ctx.getEmpireActions(getSystemOf(star)),
    getSystemStars: star => systems.get(getStarSystemName(star)) ?? []
  });
  maps.forEach(map => initStarInteractions(ctx, map));
  setupSelectionControls(ctx, maps);
  setupMapTools(maps);
  setupStarSearch(state.cachedStars, star => revealStar(ctx, maps, star));
  document.getElementById('viewpoint-banner-reset').addEventListener('click', () => ctx.changeViewpoint(null));
}

/**
 * Lights up a place on all maps, or shows all places alike again when it is null. The maps turn to it,
 * apart from the one on which it was clicked.
 */
async function selectPlace(ctx, maps, place, clickedMap) {
  state.selectedPlace = place?.name ?? null;
  if (place) {
    document.getElementById('enable-places').checked = true;
    getZone(place).settings.forEach(setting => { document.getElementById(ZONE_SETTINGS[setting]).checked = true; });
    // Where most of it is seen, if the bodies are cut open.
    if (clickedMap?.projection.isSky !== false) document.getElementById('place-height-slider').value = place.height;
    ctx.syncControls();
    ctx.saveSettings();
  }
  await ctx.applyFilters();
  if (!place) return;
  const { x, y, z } = getPlacePoint(place);
  const position = getViewpointPosition().multiplyScalar(-1).add({ x, y, z });
  maps
    .filter(map => map.isVisible && map !== clickedMap)
    .forEach(map => map.view.focus(map.projection.getPlace(position), 1));
}

export async function bootstrapApp() {
  const timer = startPerformanceMeasure('app.bootstrap');
  try {
    setProgress(0, 'Loading the stars…');
    const form = document.getElementById('filters-form');
    const [stars, sidebar, hasConstellations, places] = await Promise.all([
      loadStarData({
        onProgress: (loaded, total) => setProgress(0.7 * loaded / total, 'Loading the stars…'),
        onMissingFiles: (failed, total) => notify(
          'Some stars are missing',
          `${failed} of ${total} parts of the catalogue could not be loaded. Reload the page to try again.`,
          { type: 'error' }
        )
      }),
      buildSidebar(),
      loadConstellationData(),
      loadPlaces().catch(error => {
        logError('The seas and continents could not be loaded:', error);
        return [];
      }),
      loadEmblems().catch(error => logError('The emblems could not be loaded:', error)),
      loadMapFonts()
    ]);
    if (!stars.length) throw new Error('no star data was found.');
    if (!hasConstellations) {
      notify('Constellations are missing', 'Their data could not be loaded. Reload the page to try again.', { type: 'error' });
    }
    if (!places.length) {
      notify('Seas and continents are missing', 'Their data could not be loaded. Reload the page to try again.', { type: 'error' });
    }
    state.cachedStars = stars;
    projectStars(stars);
    setTerritoryStars(stars);
    loadEmpires();

    setProgress(0.8, 'Drawing the maps…');
    await yieldToUI();
    const trueCoordinatesMap = new MapView({ canvasId: 'map3D', projection: SPACE, state });
    const uvMap = new MapView({ canvasId: 'uvMap', projection: FLAT, state });
    const globeMap = new MapView({ canvasId: 'sphereMap', projection: GLOBE, state });
    const maps = { trueCoordinatesMap, globeMap, uvMap };
    const mapList = [trueCoordinatesMap, uvMap, globeMap];
    const requestRender = createRenderRequester(mapList);
    setRenderRequester(requestRender);

    const ctx = createContext(form, maps, sidebar, requestRender);
    loadPresets(form);
    sidebar.sync();
    setupMapToggles(maps, ctx.scheduleFilters);
    form.addEventListener('change', () => {
      ctx.scheduleFilters();
      ctx.saveSettings();
    });
    form.addEventListener('input', event => {
      if (event.target.type === 'range') ctx.scheduleLiveUpdate(event.target.name);
    });
    await ctx.applyFilters();

    ctx.selectPlace = (name, clickedMap) => (
      selectPlace(ctx, mapList, places.find(place => place.name === name) ?? null, clickedMap)
    );
    ctx.markPlace = buildPlaceList(places, ctx.selectPlace);
    setupEmpires(ctx);
    setupInteractions(ctx, mapList);
    setupExportBindings({ state, maps, yieldToUI });
    setProgress(1, 'Ready');
    setTimeout(hideProgress, 500);
    endPerformanceMeasure(timer, { stars: stars.length, failed: false });
  } catch (error) {
    endPerformanceMeasure(timer, { failed: true });
    logError('Astrography could not start:', error);
    showStartError(error);
  }
}
