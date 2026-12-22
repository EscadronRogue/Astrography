/**
 * @file Hovering, clicking and selecting stars on the maps.
 */
import { cancelScheduledAnimationFrame, scheduleAnimationFrame } from '../../shared/renderScheduler.js';
import { getPlaceTitle } from '../../features/places/placeLayer.js';
import { describeTerritory } from '../../features/territories/territoryLayer.js';
import { getStarSystemName } from '../../shared/starUtils.js';
import { hideTooltip, showTooltip } from './tooltips.js';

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

/** Marks a star on all maps and pins its details near a point of the page. Null clears the selection. */
export function selectStar(ctx, star, point = null) {
  ctx.state.selectedStarData = star;
  if (star && point) showTooltip(star, point.x, point.y, { isPinned: true });
  else hideTooltip();
  ctx.requestRender();
  ctx.updateTerritories?.();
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

  const hover = event => {
    if (!areInteractionsEnabled()) return;
    const star = map.pickStar(event.clientX, event.clientY, TOLERANCE.mouse);
    map.setHoveredStar(star);
    if (!star) {
      const place = map.pickPlace(event.clientX, event.clientY);
      const owner = place ? null : map.pickTerritory(event.clientX, event.clientY);
      map.canvas.style.cursor = place || owner ? 'pointer' : '';
      map.showPlaceTitle(owner ? `${getStarSystemName(owner)}: ${describeTerritory(owner)}` : getPlaceTitle(place ?? ctx.state.selectedPlace));
    }
    // The details of a selected star stay open; the ring still shows what is under the cursor.
    if (ctx.state.selectedStarData) return;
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
    const place = star ? null : map.pickPlace(event.clientX, event.clientY);
    // The space around a star belongs to it. Another click there ends its selection.
    const owner = star || place ? null : map.pickTerritory(event.clientX, event.clientY);
    const isKnown = owner && ctx.state.selectedStarData && getStarSystemName(owner) === getStarSystemName(ctx.state.selectedStarData);
    selectStar(ctx, star ?? (isKnown ? null : owner), { x: event.clientX, y: event.clientY });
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
    map.showPlaceTitle(getPlaceTitle(ctx.state.selectedPlace));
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
    if (ctx.state.selectedStarData) selectStar(ctx, null);
    else if (ctx.state.selectedPlace) ctx.selectPlace(null);
  });
  document.getElementById('enable-star-interactions').addEventListener('change', event => {
    if (event.target.checked) return;
    selectStar(ctx, null);
    maps.forEach(map => map.setHoveredStar(null));
  });
}
