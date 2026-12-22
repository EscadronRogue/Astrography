/**
 * @file What the maps can be saved as.
 */
import { exportMapPicture } from '../features/export/sceneSnapshotExporter.js';
import { exportTrueCoordinatesSTL } from '../features/export/stlExporter.js';
import { exportPrintableSTLKit } from '../features/export/stlKitExporter.js';
import { notify, notifyError } from '../shared/userNotifications.js';
import { logError } from '../shared/logger.js';
import { createButton } from '../ui/sidebar/controls.js';

/** A button that saves a file with feedback: it is busy meanwhile, and a message says how it ended. */
function createExport(id, label, yieldToUI, run) {
  const button = createButton(label, async () => {
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = 'Saving…';
    try {
      // Lets the button change its look before the work blocks the page.
      await yieldToUI();
      await run();
      notify(`${label} saved`);
    } catch (error) {
      logError(`${label} export failed:`, error);
      notifyError(`${label} not saved`, error);
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.textContent = label;
    }
  }, { id });
  return button;
}

/** The print kit takes long, so its button shows the progress and cancels it when clicked again. */
function createPrintKitExport(state) {
  const label = '3D Print Kit';
  let controller = null;
  const button = createButton(label, async () => {
    if (controller) {
      controller.abort();
      return;
    }
    controller = new AbortController();
    button.setAttribute('aria-busy', 'true');
    const showProgress = ({ progress = 0 } = {}) => {
      button.textContent = `Cancel (${Math.round(Math.min(1, Math.max(0, progress)) * 100)} %)`;
    };
    showProgress();
    try {
      await exportPrintableSTLKit(state.currentFilteredStars, state.currentConnections, {
        allStars: state.cachedStars,
        onProgress: showProgress,
        signal: controller.signal
      });
      notify(`${label} saved`);
    } catch (error) {
      if (error?.name === 'AbortError') {
        notify(`${label} canceled`);
      } else {
        logError('STL kit export failed:', error);
        notifyError(`${label} not saved`, error);
      }
    } finally {
      controller = null;
      button.removeAttribute('aria-busy');
      button.textContent = label;
    }
  }, { id: 'export-stl-kit' });
  return button;
}

/** The maps with the buttons for their files, for setupMapTools(). */
export function createMapFiles({ state, maps, yieldToUI }) {
  const createPictures = (id, map, fileName) => [
    createExport(`${id}-png`, 'Picture (PNG)', yieldToUI, () => exportMapPicture(map, 'png', fileName)),
    createExport(`${id}-pdf`, 'Page (PDF)', yieldToUI, () => exportMapPicture(map, 'pdf', fileName))
  ];
  return [
    {
      map: maps.trueCoordinatesMap,
      files: [
        ...createPictures('export-true', maps.trueCoordinatesMap, 'astrography_3d_map'),
        createExport('export-stl', '3D Model (STL)', yieldToUI, () => exportTrueCoordinatesSTL(state.currentFilteredStars, state.currentConnections)),
        createPrintKitExport(state)
      ]
    },
    { map: maps.uvMap, files: createPictures('export-uv', maps.uvMap, 'astrography_sky_map') },
    { map: maps.globeMap, files: createPictures('export-globe', maps.globeMap, 'astrography_globe') }
  ];
}
