/**
 * @file Undo and redo, as buttons and as keys.
 */
import { createTool } from './icons.js';

export function setupHistoryButtons(history) {
  const undo = createTool('Undo', 'undo', history.undo);
  const redo = createTool('Redo', 'redo', history.redo);
  redo.classList.add('redo');
  document.getElementById('history').append(undo, redo);
  history.onChange(() => {
    undo.disabled = !history.canUndo();
    redo.disabled = !history.canRedo();
  });
  document.addEventListener('keydown', event => {
    // In a field for text, the browser has an undo of its own.
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.target.closest?.('input[type="text"], input[type="search"], input[type="number"]')) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) history.redo();
    else history.undo();
  });
}
