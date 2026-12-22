/**
 * @file Hovering, clicking and selecting stars on the maps.
 */
import { cancelScheduledAnimationFrame, scheduleAnimationFrame } from '../../shared/renderScheduler.js';
import { getPlaceCard } from '../../features/places/placeLayer.js';
import { getEmpireOf } from '../../features/empires/empireStore.js';
import { getSystemOf } from '../../features/territories/territoryData.js';
import { getStarId, getStarSystemName, isSolStar } from '../../shared/starUtils.js';
import { getViewpointStarId, isDefaultViewpoint } from '../../shared/viewpoint.js';
import { getStarCard } from './starCard.js';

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

/** Whether the maps show the space around stars, which changes with the selected one. */
const hasTerritories = ctx => Object.values(ctx.getMaps()).some(map => map.isVisible && map.territories);

/** Marks a star on all maps, and opens its card on one of them. Null clears the selection. */
export function selectStar(ctx, star, map = null) {
  Object.assign(ctx.state, { selectedStarData: star, cardMap: star ? map : null });
  Object.values(ctx.getMaps()).forEach(other => showCard(ctx, other));
  if (star) map?.card.avoid(map.getScreenPoint(star));
  ctx.requestRender();
  if (hasTerritories(ctx)) ctx.applyFilters();
}

const isViewpoint = star => (isSolStar(star) ? isDefaultViewpoint() : getViewpointStarId() === getStarId(star));

/** The card of the selected star, with everything one can do with it. */
function getOpenCard(ctx, star, pointed) {
  const system = getSystemOf(star);
  const end = ctx.route.getEnd(star);
  const actions = [
    ...(isViewpoint(star) ? [] : [{ label: 'View from Here', isMain: true, run: () => ctx.changeViewpoint(isSolStar(star) ? null : star) }]),
    ...(system ? ctx.getEmpireActions?.(system) ?? [] : [])
  ];
  return {
    ...withEmpire(getStarCard(star, true), star),
    key: ['open', getStarId(star), getViewpointStarId(), end, ...actions.map(({ label }) => label)].join('|'),
    siblings: ctx.getSystemStars(star).filter(other => other !== star).map(other => ({ label: other.Common_name_of_the_star, run: () => ctx.revealStar(other) })),
    // Another click on the end that the star is takes it away again.
    choices: [{ label: 'Route', options: [['from', 'From Here'], ['to', 'To Here']], chosen: end, onChoose: value => ctx.route.setEnds({ [value]: value === end ? null : star }) }],
    actions,
    line: pointed && pointed !== star ? pointed.Common_name_of_the_star : null,
    onClose: () => selectStar(ctx, null)
  };
}

function withEmpire(card, star) {
  const empire = getEmpireOf(getStarSystemName(star));
  return empire ? { ...card, rows: [...card.rows, { label: 'Empire', text: empire.name }] } : card;
}

/** What the card of a map says: about what is selected on it, or else about what the pointer is on. */
function getCard(ctx, map, { star, system, place }) {
  const { selectedStarData: selected, selectedPlace, cardMap } = ctx.state;
  const hint = ctx.getEmpireHint?.(system);
  if (hint) return { key: hint, title: hint, actions: [{ label: 'Done', isMain: true, run: () => ctx.stopEditingEmpire() }] };
  const pointed = star ?? system?.star ?? null;
  if (selected && map === cardMap) return getOpenCard(ctx, selected, pointed);
  if (pointed) return { ...withEmpire(getStarCard(pointed, false), pointed), key: ['star', getStarId(pointed), getEmpireOf(getStarSystemName(pointed))?.name].join('|') };
  if (place) return getPlaceCard(place);
  return selectedPlace ? getPlaceCard(selectedPlace, () => ctx.selectPlace(null)) : null;
}

export function showCard(ctx, map, pointed = {}) {
  map.card.show(getCard(ctx, map, { star: null, system: null, place: null, ...pointed }));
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
    showCard(ctx, map, { star, system, place });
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
    selectStar(ctx, isKnown ? null : star ?? system?.star ?? null, map);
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
    showCard(ctx, map);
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

/** Escape ends the selection, and so does switching the cards off in the settings. */
export function setupSelectionControls(ctx, maps) {
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (ctx.isEditingEmpire?.()) ctx.stopEditingEmpire();
    else if (ctx.state.selectedStarData) selectStar(ctx, null);
    else if (ctx.state.selectedPlace) ctx.selectPlace(null);
  });
  document.getElementById('enable-star-interactions').addEventListener('change', event => {
    if (event.target.checked) return;
    selectStar(ctx, null);
    maps.forEach(map => map.setHoveredStar(null));
  });
}
