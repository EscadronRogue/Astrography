/**
 * @file Shows and hides the maps. A hidden map keeps its place and its camera, and is not redrawn.
 */
const TOGGLES = [
  ['map-true', 'trueCoordinatesMap'],
  ['map-equirectangular', 'uvMap'],
  ['map-globe', 'globeMap']
];

/** @param {Function} onChange - Runs after a map was shown or hidden, to bring it up to date. */
export function setupMapToggles(maps, onChange) {
  const note = document.getElementById('no-maps-note');
  const sync = () => {
    TOGGLES.forEach(([id, key]) => {
      const container = maps[key].canvas.closest('.map-container');
      const isShown = document.getElementById(id).checked;
      if (container.hidden === !isShown) return;
      container.hidden = !isShown;
      if (isShown) maps[key].onResize();
    });
    note.hidden = TOGGLES.some(([id]) => document.getElementById(id).checked);
  };
  TOGGLES.forEach(([id]) => document.getElementById(id).addEventListener('change', () => {
    sync();
    onChange();
  }));
  sync();
}
