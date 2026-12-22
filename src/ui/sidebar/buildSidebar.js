/**
 * @file Fills the settings sidebar and keeps its controls consistent with each other.
 */
import { loadStellarClassData } from '../../features/filters/logic/stellarClassData.js';
import { hiddenNames, hiddenStars } from '../../features/filters/logic/starVisibility.js';
import { LOCAL_CLOUD } from '../../features/clouds/cloudModel.js';
import { describePlace } from '../../features/places/placeData.js';
import { CATALOGUE_COMPLETE_LIMIT_LY, DUST_CLOUDS } from '../../shared/constants.js';
import { formatTime } from '../../shared/starMotion.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { addTerm } from '../tips.js';
import { createButton, createCheck, createElement, createSwatch } from './controls.js';
import { buildPanels } from './panels.js';
import { setupSettingsSearch } from './settingsSearch.js';
import { buildStellarClassControls } from './stellarClassControls.js';

/** Where there is room for the settings next to the maps, so they are open at first. */
export const WIDE_SCREEN = '(min-width: 1100px)';

function setupMenu() {
  const button = document.getElementById('menu-toggle');
  const sidebar = document.getElementById('filters-sidebar');
  const setOpen = isOpen => {
    sidebar.classList.toggle('open', isOpen);
    button.setAttribute('aria-expanded', String(isOpen));
  };
  const isWide = () => window.matchMedia(WIDE_SCREEN).matches;

  setOpen(isWide());
  button.addEventListener('click', () => setOpen(!sidebar.classList.contains('open')));
  document.querySelector('.maps-section').addEventListener('pointerdown', () => {
    if (!isWide()) setOpen(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || isWide() || !sidebar.classList.contains('open')) return;
    setOpen(false);
    button.focus();
  });
}

function buildDustCloudList() {
  const container = document.getElementById('dust-cloud-selection-container');
  const readings = new Map();
  // Called as on the maps.
  DUST_CLOUDS.forEach(({ name, latin, file, color }) => {
    const row = createCheck({ id: `dust-cloud-${name.replace(/\s+/g, '-').toLowerCase()}`, name: 'dust-clouds', value: file, label: latin, only: 'today' });
    row.querySelector('input').after(createSwatch(color));
    const reading = createElement('span', { className: 'reading' });
    readings.set(file, reading);
    row.append(reading);
    container.append(row);
  });

  /** Says how close the clouds are, once that is known. */
  return cloudMap => readings.forEach((element, file) => {
    const cloud = cloudMap?.clouds.find(other => other.file === file);
    if (!cloud) return;
    const isAround = cloud.name === LOCAL_CLOUD;
    element.textContent = isAround ? 'at the Sun' : `< ${Math.ceil(cloud.nearest)} LY`;
    if (!isAround) addTerm(element, 'cloud-distance');
  });
}

/**
 * The seas and continents with their parts, as a tree. A click on one lights it up on the maps, another
 * click or a reset shows all alike again.
 *
 * @param {Function} onSelect - (name or null)
 */
export function createPlaceList(onSelect) {
  const container = document.getElementById('place-list');
  const buttons = new Map();
  let places = [];
  const isPressed = button => button.getAttribute('aria-pressed') === 'true';
  const createRow = place => {
    const button = createButton(place.name, () => onSelect(isPressed(button) ? null : place.name), {
      className: 'row',
      content: [createSwatch(place.color), createElement('span', { className: 'row-name', textContent: place.name }), createElement('span', { className: 'reading', textContent: describePlace(place) })]
    });
    button.setAttribute('aria-pressed', 'false');
    buttons.set(place.name, button);
    return button;
  };
  const createLevel = parent => {
    const list = createElement('ul', { className: 'tree' });
    places.filter(place => place.parent === parent).forEach(place => {
      const item = createElement('li', {}, createRow(place));
      if (places.some(other => other.parent === place.name)) item.append(createLevel(place.name));
      list.append(item);
    });
    return list;
  };
  document.getElementById('reset-filters').addEventListener('click', () => {
    if ([...buttons.values()].some(isPressed)) onSelect(null);
  });

  return {
    /** Shows the places of the landscape that is on the maps, if there is one, and which of them is lit up. */
    update(shown, selected) {
      if (shown && shown !== places) {
        places = shown;
        buttons.clear();
        container.replaceChildren(createLevel(null));
      }
      buttons.forEach((button, name) => {
        const isNew = name === selected && !isPressed(button);
        button.setAttribute('aria-pressed', String(name === selected));
        if (isNew) button.scrollIntoView({ block: 'nearest' });
      });
    }
  };
}

function setNote(element, text) {
  element.textContent = text;
  element.hidden = !text;
}

/** Says when a setting cannot do what its number suggests. */
function updateNotes({ filters, overlays, lost }) {
  setNote(document.getElementById('time-note'), lost ? `At least ${lost} ${lost === 1 ? 'star is' : 'stars are'} missing, because nobody knows how they move.` : '');
  const farthest = getViewpointPosition().length() + filters.maxDistance;
  setNote(document.getElementById('distance-note'), farthest > CATALOGUE_COMPLETE_LIMIT_LY
    ? `Most stars beyond ${CATALOGUE_COMPLETE_LIMIT_LY} LY from the Sun are missing.`
    : '');
  ['density', 'isolation'].forEach(name => {
    const overlay = overlays.find(other => other.name === name);
    const notes = [];
    if (overlay && !overlay.cells.length) notes.push('No place is like this.');
    else if (overlay && overlay.gridSize > overlay.requestedGridSize + 0.05) notes.push(`Blocks are ${overlay.gridSize.toFixed(1)} LY wide at this distance.`);
    if (overlay && farthest + overlay.reach > CATALOGUE_COMPLETE_LIMIT_LY) {
      notes.push(`Nothing is marked beyond ${CATALOGUE_COMPLETE_LIMIT_LY - overlay.reach} LY, because stars are missing there.`);
    }
    setNote(document.getElementById(`${name}-note`), notes.join(' '));
  });
}

/** What the most important settings are, to be read while their panels are closed. */
function updateReadings({ filters, stars }) {
  document.getElementById('panel-time-reading').textContent = formatTime(filters.time);
  document.getElementById('panel-distance-reading').textContent = `${filters.minDistance}–${filters.maxDistance} LY`;
  document.getElementById('panel-classes-reading').textContent = stars.length.toLocaleString('en');
}

/** Reset button. `onReset` runs after all controls are back at their defaults. */
function setupReset(form) {
  document.getElementById('reset-filters').addEventListener('click', () => {
    const remember = document.getElementById('enable-save-presets').checked;
    form.reset();
    document.getElementById('enable-save-presets').checked = remember;
    hiddenStars.clear();
    hiddenNames.clear();
    form.querySelectorAll('input[name="map-projection"]').forEach(input => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    form.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** @returns {{ update: Function, sync: Function }} */
export async function buildSidebar() {
  const form = document.getElementById('filters-form');
  form.addEventListener('submit', event => event.preventDefault());
  await loadStellarClassData();
  const syncPanels = buildPanels(form, document.getElementById('settings-list'));

  const classControls = buildStellarClassControls(form);
  const updateClouds = buildDustCloudList();
  setupMenu();
  setupReset(form);
  setupSettingsSearch(form);

  form.addEventListener('change', syncPanels);
  syncPanels();

  return {
    sync: syncPanels,
    /** Says that the maps take a moment to change. */
    showWaiting: isWaiting => {
      if (isWaiting) setNote(document.getElementById('time-note'), 'Finding the seas and continents…');
      document.getElementById('panel-time').setAttribute('aria-busy', String(isWaiting));
    },
    /** After a filter run: star counts, distances of the clouds and notes. */
    update({ filters, candidates, stars, cloudMap, overlays, lost }) {
      classControls.update(candidates);
      updateClouds(cloudMap);
      updateNotes({ filters, overlays, lost });
      updateReadings({ filters, stars });
    }
  };
}
