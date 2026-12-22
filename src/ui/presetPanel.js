/**
 * @file Ready-made maps to choose from by their pictures: on top of the settings, or above the maps where the settings
 * are closed at first.
 */
import { PRESETS, applyPreset } from '../features/filters/state/presets.js';
import { getEmpires } from '../features/empires/empireStore.js';
import { WIDE_SCREEN } from './sidebar/buildSidebar.js';
import { createButton, createElement } from './sidebar/controls.js';


export function setupPresets(form) {
  const panel = document.getElementById('presets');
  const buttons = PRESETS.map(preset => createButton(preset.title, () => {
    applyPreset(form, preset);
    form.dispatchEvent(new Event('change', { bubbles: true }));
    mark(preset);
    // Without empires there is nothing to see yet, only where to found one.
    if (preset.id === 'empires' && !getEmpires().length) {
      const empires = document.getElementById('panel-empires');
      empires.open = true;
      empires.scrollIntoView({ block: 'nearest' });
    }
  }, {
    className: 'preset',
    content: [
      createElement('img', { src: `images/presets/${preset.id}.webp`, alt: '', width: 98, height: 66, loading: 'lazy' }),
      createElement('span', { textContent: preset.title })
    ]
  }));
  /** The one that the maps show, until something else is set. */
  const mark = chosen => buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(PRESETS[index] === chosen)));
  mark(null);
  form.addEventListener('change', event => { if (event.isTrusted) mark(null); });

  panel.append(
    createElement('summary', {}, createElement('span', { className: 'panel-title', textContent: 'Presets' })),
    createElement('div', { className: 'presets' }, ...buttons)
  );
  const settings = document.getElementById('settings-list');
  const screen = window.matchMedia(WIDE_SCREEN);
  const move = () => {
    if (screen.matches) settings.prepend(panel);
    else document.getElementById('presets-above-maps').append(panel);
  };
  screen.addEventListener('change', move);
  move();
}
