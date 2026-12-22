/**
 * @file Reads and restores the values of all inputs of a form, by id.
 */
function isToggle(input) {
  return input.type === 'checkbox' || input.type === 'radio';
}

export function captureFormState(form) {
  const state = {};
  form.querySelectorAll('input').forEach(input => {
    if (input.id) state[input.id] = isToggle(input) ? input.checked : input.value;
  });
  return state;
}

/** Ids that no longer exist are ignored, and inputs without a saved value keep theirs. */
export function restoreFormState(form, state) {
  form.querySelectorAll('input').forEach(input => {
    if (!input.id || !Object.hasOwn(state, input.id)) return;
    if (isToggle(input)) input.checked = Boolean(state[input.id]);
    else input.value = state[input.id];
  });
}
