/**
 * @file The box with the details of a star. It follows the cursor while
 * hovering and stays open with buttons after a click.
 */
import { getStarId, getStarSystemName, isSolStar } from '../../shared/starUtils.js';
import { getAppearanceClass } from '../../shared/stellarClassUtils.js';
import { STELLAR_CLASS_NAMES } from '../../shared/constants.js';
import { LIGHT_YEARS_PER_PARSEC } from '../../shared/celestialFrame.js';
import { getPlaceOfStar, getPlacePath } from '../../features/places/placeData.js';
import { describeTerritory } from '../../features/territories/territoryData.js';
import { getApparentMagnitudeFromViewpoint, getViewpointStarId, isDefaultViewpoint } from '../../shared/viewpoint.js';

const CURSOR_OFFSET = 16;
const SCREEN_MARGIN = 8;
/** Relative difference above which parallax and listed distance contradict each other. */
const PARALLAX_TOLERANCE = 0.1;

let shown = { star: null, isPinned: false };
let actions = { onViewFrom: () => {}, onSelect: () => {}, onClose: () => {}, getSystemStars: () => [], getEmpireActions: () => [] };

/** @param {Object} handlers - onViewFrom(star or null), onSelect(star), onClose(), getSystemStars(star), getEmpireActions(star). */
export function setTooltipActions(handlers) {
  actions = { ...actions, ...handlers };
}

function getElement() {
  return document.getElementById('tooltip');
}

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function format(value, digits, unit = '') {
  return Number.isFinite(value) ? `${value.toFixed(digits)}${unit}`.replace('-', '−') : null;
}

/** Up to three significant digits, for values that range from hundredths to hundreds. */
function formatRatio(value) {
  return Number.isFinite(value) ? `${Number(value.toPrecision(3))} × Sun` : null;
}

export function formatRightAscension(radians) {
  const totalMinutes = radians * 12 / Math.PI * 60;
  const rounded = Math.round(totalMinutes * 10) / 10 % 1440;
  const hours = Math.floor(rounded / 60);
  return `${hours}h ${(rounded - hours * 60).toFixed(1).padStart(4, '0')}m`;
}

export function formatDeclination(radians) {
  const totalMinutes = Math.round(Math.abs(radians) * 180 / Math.PI * 60);
  const degrees = Math.floor(totalMinutes / 60);
  return `${radians < 0 && totalMinutes > 0 ? '−' : '+'}${degrees}° ${String(totalMinutes % 60).padStart(2, '0')}′`;
}

function describeKind(star) {
  if (isSolStar(star)) return 'Our own star';
  if (star.stellarClass) return `Spectral class ${star.stellarClass} – ${STELLAR_CLASS_NAMES[getAppearanceClass(star)].toLowerCase()}`;
  return star.sourceType ? `No spectral class; listed as “${star.sourceType}”` : 'No spectral class known';
}

function getSafeLink(url) {
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Rows of [label, text or null for unknown]. */
export function getDetailRows(star) {
  const atSun = isDefaultViewpoint();
  const rows = [];
  if (!atSun) rows.push(['Distance from here', format(star.viewpointDistance, 2, ' LY')]);
  if (!isSolStar(star)) rows.push([atSun ? 'Distance' : 'Distance from the Sun', format(star.distance, 2, ' LY')]);
  const magnitude = getApparentMagnitudeFromViewpoint(star);
  rows.push([atSun ? 'Apparent magnitude' : 'Magnitude from here', format(magnitude, 2)]);
  rows.push(['Absolute magnitude', format(star.absoluteMagnitude, 2)]);
  rows.push(['Mass', formatRatio(star.massSolar)]);
  const radius = formatRatio(star.radiusSolar);
  rows.push(['Radius', radius && star.radiusEstimated ? `≈ ${radius}` : radius]);
  const path = getPlacePath(getPlaceOfStar(star));
  if (path.length) rows.push(['Place', path.map(({ name }) => name).join(', ')]);
  const territory = describeTerritory(star);
  if (territory) rows.push(['Space around it', territory]);
  if (!isSolStar(star)) {
    rows.push(['Constellation', star.constellation || null]);
    rows.push(['Right ascension', formatRightAscension(star.RA_in_radian)]);
    rows.push(['Declination', formatDeclination(star.DEC_in_radian)]);
    rows.push(['Parallax', format(star.parallaxMas, 1, ' mas')]);
  }
  return rows;
}

function getParallaxNote(star) {
  if (!(star.parallaxMas > 0) || !(star.distance > 0)) return null;
  const parallaxDistance = 1000 / star.parallaxMas * LIGHT_YEARS_PER_PARSEC;
  if (Math.abs(parallaxDistance / star.distance - 1) <= PARALLAX_TOLERANCE) return null;
  return `The listed parallax would mean ${parallaxDistance.toFixed(1)} LY, so one of the two values is wrong in the catalogue.`;
}

function appendCompanions(tooltip, star) {
  const companions = actions.getSystemStars(star).filter(other => other !== star);
  if (!companions.length) return;
  const row = createElement('div', 'tooltip-companions');
  row.id = 'tooltip-systemName';
  row.append(createElement('span', 'tooltip-note', 'Same system:'));
  companions.forEach(companion => {
    if (!shown.isPinned) {
      row.append(createElement('span', '', companion.Common_name_of_the_star));
      return;
    }
    const button = createElement('button', '', companion.Common_name_of_the_star);
    button.type = 'button';
    button.addEventListener('click', () => actions.onSelect(companion));
    row.append(button);
  });
  tooltip.append(row);
}

function appendActions(tooltip, star) {
  const isSun = isSolStar(star);
  const isHere = isSun ? isDefaultViewpoint() : getViewpointStarId() === getStarId(star);
  const button = createElement('button', 'tooltip-action', isHere ? 'You are seeing the maps from here' : `See the maps from ${isSun ? 'the Sun' : 'this star'}`);
  button.type = 'button';
  button.id = 'tooltip-viewpoint';
  button.disabled = isHere;
  button.addEventListener('click', () => actions.onViewFrom(isSun ? null : star));
  tooltip.append(button);

  const row = createElement('div', 'tooltip-companions');
  actions.getEmpireActions(star).forEach(({ label, run }) => {
    const action = createElement('button', '', label);
    action.type = 'button';
    action.addEventListener('click', () => { run(); fill(tooltip, star); });
    row.append(action);
  });
  tooltip.append(row);

  const close = createElement('button', 'tooltip-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => actions.onClose());
  tooltip.append(close);
}

function fill(tooltip, star) {
  const name = createElement('div', 'tooltip-name', star.Common_name_of_the_star || getStarSystemName(star));
  name.id = 'tooltip-starName';
  const list = createElement('dl');
  getDetailRows(star).forEach(([label, text]) => {
    list.append(createElement('dt', '', label), createElement('dd', text ? '' : 'is-unknown', text ?? 'unknown'));
  });
  tooltip.replaceChildren(name, createElement('div', 'tooltip-kind', describeKind(star)), list);

  const note = getParallaxNote(star);
  if (note) tooltip.append(createElement('p', 'tooltip-note', note));
  appendCompanions(tooltip, star);

  const link = getSafeLink(star.Catalog_link);
  if (shown.isPinned && link) {
    const anchor = createElement('a', 'tooltip-catalog-link', 'Catalogue entry');
    Object.assign(anchor, { href: link, target: '_blank', rel: 'noopener noreferrer' });
    const row = createElement('p', 'tooltip-note');
    row.append(anchor);
    tooltip.append(row);
  }
  if (shown.isPinned) appendActions(tooltip, star);
  else tooltip.append(createElement('p', 'tooltip-note', 'Click for more'));
}

/** Beside the cursor, on the side where there is room. */
function place(tooltip, x, y) {
  const { width, height } = tooltip.getBoundingClientRect();
  const fitsRight = x + CURSOR_OFFSET + width + SCREEN_MARGIN <= window.innerWidth;
  const left = fitsRight ? x + CURSOR_OFFSET : x - CURSOR_OFFSET - width;
  const top = Math.min(y + CURSOR_OFFSET, window.innerHeight - height - SCREEN_MARGIN);
  tooltip.style.left = `${Math.max(SCREEN_MARGIN, left)}px`;
  tooltip.style.top = `${Math.max(SCREEN_MARGIN, top)}px`;
}

export function showTooltip(star, x, y, { isPinned = false } = {}) {
  const tooltip = getElement();
  if (shown.star !== star || shown.isPinned !== isPinned || tooltip.hidden) {
    shown = { star, isPinned };
    fill(tooltip, star);
    tooltip.classList.toggle('is-pinned', isPinned);
    tooltip.hidden = false;
  }
  place(tooltip, x, y);
}

/** Whether the details stay open until they are closed. */
export const isTooltipPinned = () => shown.isPinned && !getElement().hidden;

export function hideTooltip() {
  shown = { star: null, isPinned: false };
  getElement().hidden = true;
}
