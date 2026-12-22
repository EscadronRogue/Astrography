/**
 * @file The symbols on buttons, drawn on a field of 16 by 16, and the buttons that are only a symbol.
 */
import { createButton } from './sidebar/controls.js';

const PATHS = Object.freeze({
  reset: 'M3 8a5 5 0 1 0 1.6-3.7M3 2.5v2.8h2.8',
  fullscreen: 'M6 2.5H2.5V6M10 2.5h3.5V6M6 13.5H2.5V10M10 13.5h3.5V10',
  save: 'M8 2.5v7M5 7l3 3 3-3M3 11.5v2h10v-2',
  undo: 'M5.5 3 2.5 6l3 3M2.5 6h6.7a3.8 3.8 0 0 1 0 7.5H6',
  redo: 'M10.5 3l3 3-3 3M13.5 6H6.8a3.8 3.8 0 0 0 0 7.5H10'
});

function createIcon(name) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name]);
  icon.append(path);
  return icon;
}

/** A button that is only a symbol, one of PATHS or a sign. Its name shows as a tip. */
export function createTool(label, symbol, run) {
  const button = createButton(label, run, { content: [PATHS[symbol] ? createIcon(symbol) : symbol] });
  button.dataset.tip = '';
  return button;
}
