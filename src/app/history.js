/**
 * @file Undo for everything that can be set: the settings, presets, a reset, single hidden stars, and empires.
 */
import { getEmpires, replaceEmpires } from '../features/empires/empireStore.js';
import { hiddenNames, hiddenStars } from '../features/filters/logic/starVisibility.js';
import { captureFormState, restoreFormState } from '../shared/formUtils.js';

const MAX_STEPS = 100;
/** Changes of the same kind that follow each other this quickly are one step, such as the letters of a name. */
const SAME_STEP_MS = 700;
/** How the page works is no step of its own. */
const LEFT_OUT = 'enable-save-presets';

/**
 * @param {Object} options
 * @param {Function} options.onRestore - Runs after the form was set, to bring everything else up to date.
 * @param {Function} [options.getTime]
 */
export function createHistory(form, { onRestore, getTime = () => performance.now() }) {
  const capture = () => {
    const settings = captureFormState(form);
    delete settings[LEFT_OUT];
    return JSON.stringify({ settings, hiddenStars: [...hiddenStars], hiddenNames: [...hiddenNames], empires: getEmpires() });
  };
  let steps = [capture()];
  let position = 0;
  let last = { kind: null, time: -Infinity };
  let isRestoring = false;
  const listeners = [];
  const tell = () => listeners.forEach(listener => listener());

  const restore = next => {
    if (next < 0 || next >= steps.length) return;
    position = next;
    last = { kind: null, time: -Infinity };
    const { settings, empires, ...hidden } = JSON.parse(steps[position]);
    // Everything that this changes is the step itself, not a new one.
    isRestoring = true;
    try {
      [[hiddenStars, hidden.hiddenStars], [hiddenNames, hidden.hiddenNames]].forEach(([target, ids]) => {
        target.clear();
        ids.forEach(id => target.add(id));
      });
      if (JSON.stringify(empires) !== JSON.stringify(getEmpires())) replaceEmpires(empires);
      restoreFormState(form, settings);
      onRestore();
    } finally {
      isRestoring = false;
    }
    tell();
  };

  return {
    /** Notes how everything is now, after a change of a `kind`. */
    record(kind) {
      if (isRestoring) return;
      const now = capture();
      if (now === steps[position]) return;
      const time = getTime();
      const isSame = kind === last.kind && time - last.time < SAME_STEP_MS && position > 0;
      steps = [...steps.slice(0, isSame ? position : position + 1), now].slice(-MAX_STEPS);
      position = steps.length - 1;
      last = { kind, time };
      tell();
    },
    undo: () => restore(position - 1),
    redo: () => restore(position + 1),
    canUndo: () => position > 0,
    canRedo: () => position < steps.length - 1,
    /** Calls `listener()` after every step. */
    onChange(listener) {
      listeners.push(listener);
      listener();
    }
  };
}
