/**
 * @file The state of the maps as plain data: settings, hidden stars and empires. Undo, files and links all use it, so
 * whatever is added to the settings is part of them without any code of its own.
 */
import { getEmpires, replaceEmpires } from '../features/empires/empireStore.js';
import { hiddenNames, hiddenStars } from '../features/filters/logic/starVisibility.js';
import { captureFormState, restoreFormState } from '../shared/formUtils.js';

/** How the page works is not part of the maps. */
const LEFT_OUT = 'enable-save-presets';

export function captureMap(form) {
  const settings = captureFormState(form);
  delete settings[LEFT_OUT];
  return { settings, hiddenStars: [...hiddenStars], hiddenNames: [...hiddenNames], empires: getEmpires() };
}

/** Sets everything back. Whoever calls this has to bring the page up to date. */
export function restoreMap(form, map) {
  [[hiddenStars, map.hiddenStars], [hiddenNames, map.hiddenNames]].forEach(([target, ids]) => {
    target.clear();
    ids.forEach(id => target.add(id));
  });
  if (JSON.stringify(map.empires) !== JSON.stringify(getEmpires())) replaceEmpires(map.empires);
  restoreFormState(form, map.settings);
}
