/**
 * @file Fills the settings sidebar and keeps its controls consistent with each other.
 */
import { loadStellarClassData } from '../../features/filters/logic/stellarClassData.js';
import { hiddenNames, hiddenStars } from '../../features/filters/logic/starVisibility.js';
import { LOCAL_CLOUD } from '../../features/clouds/cloudModel.js';
import { PLACE_TYPES, describePlace } from '../../features/places/placeData.js';
import { CATALOGUE_COMPLETE_LIMIT_LY, DUST_CLOUDS } from '../../shared/constants.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { bindRangeItems, syncRangeItems } from './rangeControl.js';
import { setupSettingsSearch } from './settingsSearch.js';
import { buildStellarClassControls } from './stellarClassControls.js';

const WIDE_SCREEN = '(min-width: 1100px)';

function setupMenu() {
  const button = document.getElementById('menu-toggle');
  const sidebar = document.getElementById('filters-sidebar');
  const setOpen = isOpen => {
    sidebar.classList.toggle('open', isOpen);
    button.setAttribute('aria-expanded', String(isOpen));
  };
  const isWide = () => window.matchMedia(WIDE_SCREEN).matches;

  // Next to the maps there is room for the settings; on small screens they would cover the maps.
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

/** Groups of controls that only matter while another control is on. */
function syncDependentControls(form) {
  form.querySelectorAll('.dependent').forEach(group => {
    group.disabled = !document.getElementById(group.dataset.needs).checked;
  });
}

function syncActivePanels(form) {
  const data = new FormData(form);
  form.querySelectorAll('[data-active-when]').forEach(panel => {
    panel.classList.toggle('is-active', data.has(panel.dataset.activeWhen));
  });
}

/** Moving one end of the distance range past the other one takes it along. */
function bindDistanceRange() {
  const nearest = document.getElementById('min-distance-slider');
  const farthest = document.getElementById('max-distance-slider');
  const setValue = (slider, value) => {
    slider.value = value;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const keepOrder = event => {
    if (!event.target.id.startsWith('min-distance') && !event.target.id.startsWith('max-distance')) return;
    const isNearest = event.target.id.startsWith('min-distance');
    if (Number(nearest.value) < Number(farthest.value)) return;
    if (isNearest) setValue(farthest, Math.min(100, Number(nearest.value) + 1));
    if (Number(nearest.value) >= Number(farthest.value)) setValue(nearest, Number(farthest.value) - 1);
  };
  document.getElementById('panel-distance').addEventListener('change', keepOrder);
}

function buildDustCloudList() {
  const container = document.getElementById('dust-cloud-selection-container');
  const counts = new Map();
  DUST_CLOUDS.forEach(({ name, file, color }) => {
    const row = document.createElement('label');
    row.className = 'filter-item';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = `dust-cloud-${name.replace(/\s+/g, '-').toLowerCase()}`;
    input.name = 'dust-clouds';
    input.value = file;
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = color;
    const text = document.createElement('span');
    text.textContent = name;
    const count = document.createElement('span');
    count.className = 'item-count';
    counts.set(file, count);
    row.append(input, swatch, text, count);
    container.append(row);
  });

  const inputs = Array.from(container.querySelectorAll('input'));
  const button = document.getElementById('toggle-all-dust-clouds');
  const sync = () => {
    button.textContent = inputs.every(input => input.checked) ? 'Clear all' : 'Select all';
  };
  button.addEventListener('click', () => {
    const select = !inputs.every(input => input.checked);
    inputs.forEach(input => { input.checked = select; });
    button.form.dispatchEvent(new Event('change', { bubbles: true }));
  });
  button.form.addEventListener('change', sync);

  /** Says how close the clouds are, once that is known. */
  return cloudMap => {
    sync();
    counts.forEach((element, file) => {
      const cloud = cloudMap?.clouds.find(other => other.file === file);
      if (!cloud) return;
      element.textContent = cloud.name === LOCAL_CLOUD ? 'around the Sun' : `closer than ${Math.ceil(cloud.nearest)} LY`;
    });
  };
}

/**
 * The seas and continents with their parts, as a tree. A click on one lights it up on the maps, another
 * click or a reset shows all alike again.
 *
 * @param {Function} onSelect - (name or null)
 * @returns {Function} (name or null) => marks the place that is lit up.
 */
export function buildPlaceList(places, onSelect) {
  const container = document.getElementById('place-list');
  const buttons = new Map();
  const isPressed = button => button.getAttribute('aria-pressed') === 'true';
  const createButton = place => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'place-button';
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = PLACE_TYPES[place.type].color;
    const name = document.createElement('span');
    name.className = 'place-name';
    name.textContent = place.name;
    const text = document.createElement('span');
    text.className = 'place-text';
    text.textContent = describePlace(place);
    button.append(swatch, name, text);
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => onSelect(isPressed(button) ? null : place.name));
    buttons.set(place.name, button);
    return button;
  };
  const createLevel = parent => {
    const list = document.createElement('ul');
    list.className = 'place-level';
    places.filter(place => place.parent === parent).forEach(place => {
      const item = document.createElement('li');
      item.append(createButton(place));
      if (places.some(other => other.parent === place.name)) item.append(createLevel(place.name));
      list.append(item);
    });
    return list;
  };
  container.replaceChildren(createLevel(null));
  document.getElementById('reset-filters').addEventListener('click', () => {
    if ([...buttons.values()].some(isPressed)) onSelect(null);
  });

  /** Shows which place is lit up on the maps. */
  return selected => buttons.forEach((button, name) => {
    const isNew = name === selected && !isPressed(button);
    button.setAttribute('aria-pressed', String(name === selected));
    if (isNew) button.scrollIntoView({ block: 'nearest' });
  });
}

function setNote(element, text) {
  element.textContent = text;
  element.hidden = !text;
}

/** Says when a setting cannot do what its number suggests. */
function updateNotes({ filters, overlays }) {
  const farthest = getViewpointPosition().length() + filters.maxDistance;
  const isBeyondCatalogue = farthest > CATALOGUE_COMPLETE_LIMIT_LY;
  setNote(document.getElementById('distance-note'), isBeyondCatalogue
    ? `The catalogue has only a few stars beyond ${CATALOGUE_COMPLETE_LIMIT_LY} LY from the Sun, so space looks emptier there than it is.`
    : '');
  document.querySelectorAll('[data-overlay-note]').forEach(element => {
    const overlay = overlays.find(({ name }) => name === element.dataset.overlayNote);
    const notes = [];
    if (overlay && overlay.gridSize > overlay.requestedGridSize + 0.05) {
      notes.push(`Cells are ${overlay.gridSize.toFixed(1)} LY wide, because this distance range is too large for smaller ones.`);
    }
    if (overlay && farthest + overlay.reach > CATALOGUE_COMPLETE_LIMIT_LY) {
      notes.push(`Places less than ${overlay.reach} LY from the end of the catalogue are left out, because the stars around them are not all known.`);
    }
    if (overlay && !overlay.cells.length) notes.push('No place matches these settings.');
    setNote(element, notes.join(' '));
  });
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

  const classControls = buildStellarClassControls(form);
  const updateClouds = buildDustCloudList();
  bindRangeItems(form);
  bindDistanceRange();
  setupMenu();
  setupReset(form);
  setupSettingsSearch(form);

  /** Brings everything that follows from other controls up to date. */
  const sync = () => {
    syncRangeItems(form);
    syncDependentControls(form);
    syncActivePanels(form);
  };
  form.addEventListener('change', sync);
  sync();

  return {
    sync,
    /** After a filter run: star counts, distances of the clouds and notes. */
    update({ filters, candidates, cloudMap, overlays }) {
      classControls.update(candidates);
      updateClouds(cloudMap);
      updateNotes({ filters, overlays });
    }
  };
}
