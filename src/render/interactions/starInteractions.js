/**
 * @file Hovering, clicking and selecting stars on the maps.
 */
import { cancelScheduledAnimationFrame, scheduleAnimationFrame } from '../../shared/renderScheduler.js';
import { getPlaceTitle } from '../../features/places/placeLayer.js';
import { getEmpireOf } from '../../features/empires/empireStore.js';
import { describeTerritory, getSystemOf } from '../../features/territories/territoryData.js';
import { hideTooltip, isTooltipPinned, showTooltip } from './tooltips.js';

/** How far from a star, in pixels, the pointer still counts as on it. */
const TOLERANCE = Object.freeze({ mouse: 6, touch: 18 });
/** Moving farther than this turns a click into a drag. */
const MAX_CLICK_MOVEMENT = Object.freeze({ mouse: 4, touch: 10 });
const MAX_TAP_MS = 800;

function getForPointer(values, pointerType) {
  return pointerType === 'mouse' ? values.mouse : values.touch;
}

function areInteractionsEnabled() {
  return document.getElementById('enable-star-interactions')?.checked ?? true;
}

/** Whether the maps show the space around stars, so that a click selects that instead of opening the details. */
const hasTerritories = ctx => Object.values(ctx.getMaps()).some(map => map.isVisible && map.territories);

/**
 * Marks a star on all maps and pins its details near a point of the page. Null clears the selection. Where the space
 * around stars is shown, the details would hide it, so there they only open on request.
 */
export function selectStar(ctx, star, point = null) {
  ctx.state.selectedStarData = star;
  if (star && point && !hasTerritories(ctx)) showTooltip(star, point.x, point.y, { isPinned: true });
  else hideTooltip();
  ctx.requestRender();
  if (hasTerritories(ctx)) ctx.applyFilters();
}

/** Closes the details. The space around the star stays lit up. */
export function closeDetails(ctx) {
  if (hasTerritories(ctx)) hideTooltip();
  else selectStar(ctx, null);
}

/** "Procyon: 133 cubic LY, 0.4 times the average, in Empire 1" */
function describeSystem({ name, star }) {
  const empire = getEmpireOf(name);
  return `${name}: ${describeTerritory(star)}${empire ? `, in ${empire.name}` : ''}`;
}

/** Says in the corner of a map what is selected, with buttons, and what the pointer is on. */
export function showTitle(ctx, map, { system = null, place = null } = {}) {
  const { selectedStarData, selectedPlace } = ctx.state;
  const selected = map.territories && getSystemOf(selectedStarData);
  const hovered = system && system !== selected ? describeSystem(system) : getPlaceTitle(place);
  const hint = map.territories && ctx.getEmpireHint?.(system);
  if (hint) {
    map.showPlaceTitle(hint, [{ label: 'Done', run: () => ctx.stopEditingEmpire() }]);
    return;
  }
  if (!selected) {
    map.showPlaceTitle(hovered ?? getPlaceTitle(selectedPlace));
    return;
  }
  const showDetails = () => {
    const { left, bottom } = map.placeTitle.getBoundingClientRect();
    showTooltip(selectedStarData, left - 16, bottom - 8, { isPinned: true });
  };
  map.showPlaceTitle(describeSystem(selected), [
    { label: 'Details', run: showDetails },
    ...(ctx.getEmpireActions?.(selected) ?? []),
    { label: '×', hint: 'Show all again', run: () => selectStar(ctx, null) }
  ], hovered);
}

/** Where a star is on a map, as a point of the page. */
export function getStarPagePoint(map, star) {
  const rect = map.canvas.getBoundingClientRect();
  const point = map.getScreenPoint(star);
  return point
    ? { x: rect.left + point.x, y: rect.top + point.y }
    : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

export function initStarInteractions(ctx, map) {
  let pressed = null;
  let latestMove = null;
  let hoverFrame = 0;

  /** Outlines the space of a system on all maps, so one sees which star it belongs to. */
  const outline = system => Object.values(ctx.getMaps()).forEach(other => other.outlineTerritory(system));

  const hover = event => {
    if (!areInteractionsEnabled()) return;
    const star = map.pickStar(event.clientX, event.clientY, TOLERANCE.mouse);
    const place = star || ctx.isEditingEmpire?.() ? null : map.pickPlace(event.clientX, event.clientY);
    const system = !map.territories || place ? null : getSystemOf(star) ?? map.pickTerritory(event.clientX, event.clientY);
    map.setHoveredStar(star ?? system?.star ?? null);
    map.canvas.style.cursor = star || place || system ? 'pointer' : '';
    outline(system);
    showTitle(ctx, map, { system, place });
    // The details of a selected star stay open; the ring still shows what is under the cursor.
    if (ctx.state.selectedStarData || map.territories) return;
    if (star) showTooltip(star, event.clientX, event.clientY);
    else hideTooltip();
  };

  const onPointerMove = event => {
    // A finger on the map moves it, and so does a pressed mouse button.
    if (event.pointerType !== 'mouse' || event.buttons) return;
    latestMove = event;
    hoverFrame ||= scheduleAnimationFrame(() => {
      hoverFrame = 0;
      if (latestMove) hover(latestMove);
    });
  };

  const onPointerDown = event => {
    pressed = pressed ? { isMulti: true } : { x: event.clientX, y: event.clientY, id: event.pointerId, time: performance.now() };
    if (!ctx.state.selectedStarData) hideTooltip();
  };

  const onPointerUp = event => {
    const start = pressed;
    pressed = null;
    if (!start || start.isMulti || start.id !== event.pointerId || !areInteractionsEnabled()) return;
    const movement = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    if (movement > getForPointer(MAX_CLICK_MOVEMENT, event.pointerType)) return;
    if (event.pointerType !== 'mouse' && performance.now() - start.time > MAX_TAP_MS) return;
    const star = map.pickStar(event.clientX, event.clientY, getForPointer(TOLERANCE, event.pointerType));
    const place = star || ctx.isEditingEmpire?.() ? null : map.pickPlace(event.clientX, event.clientY);
    // The space around a star belongs to it. Another click there ends its selection.
    const system = map.territories && !place ? getSystemOf(star) ?? map.pickTerritory(event.clientX, event.clientY) : null;
    if (system && ctx.editEmpire?.(system)) return;
    const isKnown = system !== null && system === getSystemOf(ctx.state.selectedStarData);
    selectStar(ctx, isKnown ? null : star ?? system?.star ?? null, { x: event.clientX, y: event.clientY });
    // A click on a sea or continent lights it up, another one there or anywhere else ends that.
    const { selectedPlace } = ctx.state;
    if (place !== selectedPlace && !star) ctx.selectPlace(place, map);
    else if (place) ctx.selectPlace(null);
  };

  const onPointerCancel = () => {
    pressed = null;
  };

  const onPointerLeave = () => {
    latestMove = null;
    map.setHoveredStar(null);
    outline(null);
    showTitle(ctx, map);
    if (!ctx.state.selectedStarData) hideTooltip();
  };

  const listeners = {
    pointermove: onPointerMove,
    pointerdown: onPointerDown,
    pointerup: onPointerUp,
    pointercancel: onPointerCancel,
    pointerleave: onPointerLeave
  };
  Object.entries(listeners).forEach(([type, listener]) => map.canvas.addEventListener(type, listener));

  map.starInteractionDisposer = () => {
    cancelScheduledAnimationFrame(hoverFrame);
    Object.entries(listeners).forEach(([type, listener]) => map.canvas.removeEventListener(type, listener));
  };
}

/** Escape closes the details, and so does switching them off in the settings. */
export function setupSelectionControls(ctx, maps) {
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (ctx.isEditingEmpire?.()) ctx.stopEditingEmpire();
    else if (ctx.state.selectedStarData && isTooltipPinned()) closeDetails(ctx);
    else if (ctx.state.selectedStarData) selectStar(ctx, null);
    else if (ctx.state.selectedPlace) ctx.selectPlace(null);
  });
  document.getElementById('enable-star-interactions').addEventListener('change', event => {
    if (event.target.checked) return;
    selectStar(ctx, null);
    maps.forEach(map => map.setHoveredStar(null));
  });
}
