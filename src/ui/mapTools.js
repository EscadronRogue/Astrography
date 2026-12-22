/**
 * @file The buttons on each map: zoom, reset and fullscreen.
 */
const ZOOM_STEP = 1.35;
const HINT_DURATION_MS = 1600;

function isFullscreen(viewport) {
  return document.fullscreenElement === viewport || viewport.classList.contains('is-maximized');
}

/** The star details and messages have to be inside the fullscreen element to be seen. */
function moveFloatingElements() {
  const host = document.fullscreenElement ?? document.body;
  ['tooltip', 'app-notification-region'].forEach(id => {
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

export function setupMapTools(maps) {
  const viewports = maps.map(map => map.canvas.closest('.map-viewport'));
  const syncButtons = () => viewports.forEach(viewport => {
    const button = viewport.querySelector('.fullscreen-btn');
    const isOn = isFullscreen(viewport);
    button.setAttribute('aria-pressed', String(isOn));
    button.title = isOn ? 'Leave fullscreen' : 'Fullscreen';
  });

  maps.forEach((map, index) => {
    const viewport = viewports[index];
    const actions = {
      'zoom-in': () => map.view.zoomBy(ZOOM_STEP),
      'zoom-out': () => map.view.zoomBy(1 / ZOOM_STEP),
      reset: () => map.view.reset(),
      fullscreen: () => toggleFullscreen(viewport).then(syncButtons)
    };
    viewport.querySelectorAll('[data-map-action]').forEach(button => {
      button.addEventListener('click', actions[button.dataset.mapAction]);
    });

    let hintTimer = 0;
    const hint = viewport.querySelector('.map-hint');
    map.canvas.addEventListener('map-wheel-ignored', () => {
      hint.classList.add('is-visible');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => hint.classList.remove('is-visible'), HINT_DURATION_MS);
    });
  });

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
