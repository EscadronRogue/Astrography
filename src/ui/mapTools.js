/**
 * @file The buttons on each map: zoom, whole map, fullscreen and save.
 */
import { createTool } from './icons.js';
import { createElement } from './sidebar/controls.js';

const ZOOM_STEP = 1.35;
const HINT_DURATION_MS = 1600;

function isFullscreen(viewport) {
  return document.fullscreenElement === viewport || viewport.classList.contains('is-maximized');
}

/** Tips and messages have to be inside the fullscreen element to be seen. */
function moveFloatingElements() {
  const host = document.fullscreenElement ?? document.body;
  ['tip', 'app-notification-region'].forEach(id => {
    const element = document.getElementById(id);
    if (element && element.parentElement !== host) host.append(element);
  });
}

async function toggleFullscreen(viewport) {
  if (document.fullscreenElement === viewport) {
    await document.exitFullscreen();
    return;
  }
  // iPhones cannot show a page element fullscreen, so there it fills the window instead.
  if (!viewport.requestFullscreen || viewport.classList.contains('is-maximized')) {
    viewport.classList.toggle('is-maximized');
    return;
  }
  try {
    await viewport.requestFullscreen();
  } catch {
    viewport.classList.add('is-maximized');
  }
}

/** The menu of the save button, with one line for each kind of file. Returns its button and the menu. */
function createSaveMenu(files) {
  const menu = createElement('div', { className: 'menu', hidden: true }, ...files);
  const setOpen = isOpen => {
    menu.hidden = !isOpen;
    button.setAttribute('aria-expanded', String(isOpen));
  };
  const button = createTool('Save', 'save', () => setOpen(menu.hidden));
  button.setAttribute('aria-expanded', 'false');
  document.addEventListener('pointerdown', event => {
    if (!menu.contains(event.target) && !button.contains(event.target)) setOpen(false);
  });
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    setOpen(false);
    button.focus();
  });
  return [button, menu];
}

/** @param {Object[]} maps - Each one with the `files` that it can be saved as, buttons from exportBindings.js. */
export function setupMapTools(maps) {
  const fullscreenButtons = new Map();
  const syncButtons = () => fullscreenButtons.forEach((button, viewport) => {
    const isOn = isFullscreen(viewport);
    button.setAttribute('aria-pressed', String(isOn));
    button.setAttribute('aria-label', isOn ? 'Leave Fullscreen' : 'Fullscreen');
  });

  maps.forEach(({ map, files }) => {
    const viewport = map.canvas.closest('.map-viewport');
    const fullscreen = createTool('Fullscreen', 'fullscreen', () => toggleFullscreen(viewport).then(syncButtons));
    fullscreenButtons.set(viewport, fullscreen);
    const [save, menu] = createSaveMenu(files);
    map.tools = createElement('div', { className: 'map-tools' },
      createTool('Zoom In', '+', () => map.view.zoomBy(ZOOM_STEP)),
      createTool('Zoom Out', '−', () => map.view.zoomBy(1 / ZOOM_STEP)),
      createTool('Whole Map', 'reset', () => map.view.reset()),
      fullscreen,
      save
    );
    const hint = createElement('p', { className: 'map-hint', textContent: 'Click the map to zoom with the wheel' });
    viewport.append(map.tools, menu, hint);

    let hintTimer = 0;
    map.canvas.addEventListener('map-wheel-ignored', () => {
      hint.classList.add('is-visible');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => hint.classList.remove('is-visible'), HINT_DURATION_MS);
    });
  });
  syncButtons();

  document.addEventListener('fullscreenchange', () => {
    moveFloatingElements();
    syncButtons();
  });
  document.addEventListener('keydown', event => {
    const maximized = document.querySelector('.map-viewport.is-maximized');
    if (event.key !== 'Escape' || !maximized) return;
    maximized.classList.remove('is-maximized');
    syncButtons();
  });
}
