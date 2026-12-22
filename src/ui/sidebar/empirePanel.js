/**
 * @file The panel in which the user founds empires and changes their name, color, emblem and stars.
 */
import { DEFAULT_STYLE, EMBLEM_STYLES, createEmblemElement, getFigures, readPicture } from '../../features/empires/emblems.js';
import {
  EMPIRE_COLORS, MAX_NAME_LENGTH, assignSystem, createEmpire, getActiveEmpire, getEmpires, onEmpiresChange, removeEmpire, setActiveEmpire, updateEmpire
} from '../../features/empires/empireStore.js';
import { formatVolume, getCell, getSystemByName } from '../../features/territories/territoryData.js';
import { logWarn } from '../../shared/logger.js';
import { notify } from '../../shared/userNotifications.js';
import { createButton, createElement, createLine, createSegments } from './controls.js';

const LIST_EMBLEM = 26;
const CHOICE_EMBLEM = 52;

/** How far the list of emblems was scrolled, for the empire that is shown. */
let emblemScroll = null;

/** "5 star systems, 1,820 cubic LY" */
export function describeEmpire({ systems }) {
  const known = systems.map(getSystemByName).filter(Boolean);
  if (!known.length) return 'No stars yet';
  const volume = known.reduce((sum, system) => sum + getCell(system).volume, 0);
  return `${known.length} star ${known.length === 1 ? 'system' : 'systems'}, ${formatVolume(volume)}`;
}

function buildList(container, onFound) {
  const active = getActiveEmpire();
  container.replaceChildren(...getEmpires().map(empire => {
    const button = createButton(empire.name, () => setActiveEmpire(empire.id), {
      className: 'row',
      content: [
        createEmblemElement(empire, LIST_EMBLEM),
        createElement('span', { className: 'row-name', textContent: empire.name }),
        createElement('span', { className: 'reading', textContent: describeEmpire(empire) })
      ]
    });
    button.setAttribute('aria-pressed', String(empire.id === active?.id));
    return button;
  }), createButton('New Empire', onFound, { id: 'new-empire', className: 'wide' }));
}

function buildColors(empire) {
  const custom = createElement('input', { type: 'color', value: empire.color, className: 'color-input' });
  custom.setAttribute('aria-label', 'Own color');
  custom.dataset.tip = '';
  custom.addEventListener('change', () => updateEmpire(empire.id, { color: custom.value }));
  return createLine('Color', createElement('div', { className: 'colors' }, ...EMPIRE_COLORS.map(color => {
    const button = createButton(`Color ${color}`, () => updateEmpire(empire.id, { color }), { className: 'color', content: [] });
    button.style.background = color;
    button.setAttribute('aria-pressed', String(color === empire.color));
    return button;
  }), custom));
}

function buildEmblems(empire) {
  const { constellation = null } = empire.emblem;
  const style = empire.emblem.style ?? DEFAULT_STYLE;
  const styles = createSegments('Emblem', Object.entries(EMBLEM_STYLES).map(([key, { name }]) => [key, name, !constellation]), constellation && style, key => (
    updateEmpire(empire.id, { emblem: { ...empire.emblem, style: key } })
  ));
  const grid = createElement('div', { className: 'emblems' }, ...getFigures().map(({ id, name }) => {
    const button = createButton(name, () => updateEmpire(empire.id, { emblem: { constellation: id, style } }), {
      className: 'emblem-choice', content: [createEmblemElement({ ...empire, emblem: { constellation: id, style } }, CHOICE_EMBLEM)]
    });
    button.dataset.tip = name;
    button.setAttribute('aria-pressed', String(constellation === id));
    return button;
  }));
  grid.addEventListener('scroll', () => { emblemScroll = grid.scrollTop; });

  const file = createElement('input', { type: 'file', accept: 'image/*', className: 'visually-hidden' });
  file.addEventListener('change', async () => {
    if (!file.files.length) return;
    try {
      updateEmpire(empire.id, { emblem: await readPicture(file.files[0]) });
    } catch (error) {
      logWarn('The picture could not be read:', error);
      notify('This picture cannot be used', 'Choose a PNG, JPEG, WebP or SVG file.', { type: 'error' });
    }
  });
  return [createLine('Emblem', styles), grid, createElement('label', { className: 'button wide' }, 'Own Picture', file)];
}

const buildMembers = empire => createElement('div', { className: 'chips' }, ...[...empire.systems].sort((left, right) => left.localeCompare(right)).map(name => (
  createButton(`Take ${name} out`, () => assignSystem(name, null), { className: 'chip', content: [name, createElement('span', { textContent: '×' })] })
)));

/** Shows the list of emblems where the user has left it, or at the chosen one. */
function scrollToEmblem(editor) {
  const grid = editor.querySelector('.emblems');
  const chosen = grid?.querySelector('[aria-pressed="true"]');
  // In a closed panel nothing has a place yet.
  if (!grid?.clientHeight || (emblemScroll === null && !chosen)) return;
  grid.scrollTop = emblemScroll ?? chosen.offsetTop - grid.offsetTop - 60;
}

/** Builds a part of the page again without taking the focus away from what the user is working with. */
function keepFocus(container, build) {
  const focused = container.contains(document.activeElement) ? document.activeElement : null;
  const getLabel = element => element.getAttribute('aria-label') ?? element.textContent;
  build();
  if (!focused) return;
  const alike = [...container.querySelectorAll('button, input')].filter(({ className }) => className === focused.className);
  const next = alike.find(element => getLabel(element) === getLabel(focused)) ?? (alike.length === 1 ? alike[0] : null);
  next?.focus({ preventScroll: true });
  if (next?.type === 'text') next.setSelectionRange(focused.selectionStart, focused.selectionEnd);
}

/**
 * @param {Object} options
 * @param {Function} options.onEdit - (isEditing) when clicks on the maps begin or stop to change the active empire.
 * @returns {{ isEditing: Function, stopEditing: Function, open: Function }}
 */
export function setupEmpirePanel({ onEdit }) {
  const panel = document.getElementById('panel-empires');
  const [list, editor] = ['empire-list', 'empire-editor'].map(id => document.getElementById(id));
  let isEditing = false;
  let isNaming = false;
  let shownId = null;

  const setEditing = next => {
    if (isEditing === next) return;
    isEditing = next;
    if (isEditing) document.getElementById('show-empires').checked = true;
    render();
    onEdit(isEditing);
  };

  function buildEditor(empire) {
    const name = createElement('input', { type: 'text', maxLength: MAX_NAME_LENGTH, value: empire.name, className: 'text-input' });
    name.defaultValue = empire.name;
    name.setAttribute('aria-label', 'Name');
    name.addEventListener('input', () => {
      if (!name.value.trim()) return;
      isNaming = true;
      updateEmpire(empire.id, { name: name.value.trim() });
      isNaming = false;
    });
    name.addEventListener('change', () => { if (!name.value.trim()) name.value = getActiveEmpire()?.name ?? ''; });
    const edit = createButton(isEditing ? 'Done' : 'Add Stars', () => setEditing(!isEditing), { className: 'edit-stars' });
    edit.setAttribute('aria-pressed', String(isEditing));
    const remove = createButton('Delete Empire', () => {
      if (remove.dataset.isSure) { setEditing(false); removeEmpire(empire.id); return; }
      remove.dataset.isSure = 'true';
      remove.textContent = `Delete ${empire.name}?`;
    }, { className: 'wide delete' });
    editor.replaceChildren(createLine('Name', name), buildColors(empire), ...buildEmblems(empire), createLine('Stars', edit), buildMembers(empire), remove);
  }

  function render() {
    keepFocus(list, () => buildList(list, () => {
      createEmpire();
      setEditing(true);
    }));
    const empire = getActiveEmpire();
    editor.hidden = !empire;
    if (!empire) { isEditing = false; editor.replaceChildren(); shownId = null; return; }
    // While the name is typed, its field has to stay.
    if (isNaming && shownId === empire.id) return;
    const settings = document.getElementById('settings-list');
    const { scrollTop } = settings;
    if (shownId !== empire.id) emblemScroll = null;
    keepFocus(editor, () => buildEditor(empire));
    scrollToEmblem(editor);
    settings.scrollTop = scrollTop;
    shownId = empire.id;
  }

  // These are no settings, so they are not saved or reset with them.
  ['change', 'input'].forEach(type => [list, editor].forEach(part => part.addEventListener(type, event => event.stopPropagation())));
  panel.addEventListener('toggle', () => { if (panel.open) scrollToEmblem(editor); });
  document.getElementById('show-empires').addEventListener('change', event => {
    if (!event.target.checked) setEditing(false);
    render();
  });
  onEmpiresChange(({ isSaved }) => {
    render();
    if (!isSaved) notify('The empires could not be saved', 'They are lost when this page closes.', { type: 'error' });
  });
  render();

  return {
    isEditing: () => isEditing,
    stopEditing: () => setEditing(false),
    open() {
      panel.open = true;
      panel.scrollIntoView({ block: 'nearest' });
    }
  };
}
