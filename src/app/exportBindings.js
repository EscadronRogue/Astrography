/**
 * @file The "Save" buttons of the maps.
 */
import { exportMapPicture } from '../features/export/sceneSnapshotExporter.js';
import { exportTrueCoordinatesSTL } from '../features/export/stlExporter.js';
import { exportPrintableSTLKit } from '../features/export/stlKitExporter.js';
import { notify, notifyError } from '../shared/userNotifications.js';
import { logError } from '../shared/logger.js';

/** Runs an export with feedback: the button is busy meanwhile, and a message says how it ended. */
function bindExport(id, name, yieldToUI, run) {
  const button = document.getElementById(id);
  const label = button.textContent;
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = 'Saving…';
    try {
      // Lets the button change its look before the work blocks the page.
      await yieldToUI();
      await run();
      notify(`${name} saved`, 'Look for it in your downloads.');
    } catch (error) {
      logError(`${name} export failed:`, error);
      notifyError(`${name} could not be saved`, error);
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.textContent = label;
    }
  });
}

/** The print kit takes long, so its button shows the progress and cancels it when clicked again. */
function bindPrintKit(state) {
  const button = document.getElementById('export-stl-kit');
  const { textContent: label, title } = button;
  let controller = null;

  button.addEventListener('click', async () => {
    if (controller) {
      controller.abort();
      return;
    }
    controller = new AbortController();
    button.setAttribute('aria-busy', 'true');
    const showProgress = ({ progress = 0, label: step = '' } = {}) => {
      button.textContent = `Cancel (${Math.round(Math.min(1, Math.max(0, progress)) * 100)} %)`;
      button.title = step;
    };
    showProgress();
    try {
      await exportPrintableSTLKit(state.currentFilteredStars, state.currentConnections, {
        allStars: state.cachedStars,
        onProgress: showProgress,
        signal: controller.signal
      });
      notify('3D print kit saved', 'Look for the ZIP file in your downloads.');
    } catch (error) {
      if (error?.name === 'AbortError') {
        notify('3D print kit cancelled');
      } else {
        logError('STL kit export failed:', error);
        notifyError('The 3D print kit could not be saved', error);
      }
    } finally {
      controller = null;
      button.removeAttribute('aria-busy');
      button.textContent = label;
      button.title = title;
    }
  });
}

export function setupExportBindings({ state, maps, yieldToUI }) {
  [
    ['export-true', maps.trueCoordinatesMap, 'astrography_3d_map'],
    ['export-uv', maps.uvMap, 'astrography_sky_map'],
    ['export-globe', maps.globeMap, 'astrography_globe']
  ].forEach(([id, map, fileName]) => {
    bindExport(`${id}-png`, 'PNG image', yieldToUI, () => exportMapPicture(map, 'png', fileName));
    bindExport(`${id}-pdf`, 'PDF', yieldToUI, () => exportMapPicture(map, 'pdf', fileName));
  });
  bindExport('export-stl', 'STL model', yieldToUI, () => (
    exportTrueCoordinatesSTL(state.currentFilteredStars, state.currentConnections)
  ));
  bindPrintKit(state);
}
