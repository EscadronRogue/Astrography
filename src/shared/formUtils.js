/**
 * @file Reads and restores the values of all inputs of a form, by id.
 */
function isToggle(input) {
  return input.type === 'checkbox' || input.type === 'radio';
}

const getInputs = form => [...form.querySelectorAll('input')];
const hasReach = ({ dataset }) => Boolean(dataset?.reach);

export function captureFormState(form) {
  const state = {};
  getInputs(form).forEach(input => {
    if (input.id) state[input.id] = isToggle(input) ? input.checked : input.value;
  });
  return state;
}

/**
 * Amounts with a `data-reach` go up to this share of the farthest shown distance, above and below. Has to be called when
 * that has changed.
 */
export function fitRanges(form) {
  const farthest = form.querySelector('#max-distance-slider');
  if (!farthest) return;
  getInputs(form).filter(hasReach).forEach(input => {
    const limit = Math.round(Number(input.dataset.reach) * Math.max(20, farthest.value));
    Object.assign(input, { min: -limit, max: limit });
  });
}

/** Ids that no longer exist are ignored, and inputs without a saved value keep theirs. */
export function restoreFormState(form, state) {
  getInputs(form).forEach(input => restoreInput(input, state));
  // An amount that did not fit before may do so now.
  fitRanges(form);
  getInputs(form).filter(hasReach).forEach(input => restoreInput(input, state));
}

function restoreInput(input, state) {
  if (!input.id || !Object.hasOwn(state, input.id)) return;
  if (isToggle(input)) input.checked = Boolean(state[input.id]);
  else input.value = state[input.id];
}
