/**
 * @file A slider with a number field that always show the same value.
 */

/** Links the two inputs. Typing is left alone until it is done, then brought into range. */
export function bindRange(slider, numberInput) {
  slider.addEventListener('input', () => {
    numberInput.value = slider.value;
  });
  numberInput.addEventListener('input', () => {
    if (numberInput.value !== '' && numberInput.validity.valid) slider.value = numberInput.value;
  });
  numberInput.addEventListener('change', () => {
    // A range input rounds and limits whatever it is given.
    if (numberInput.value !== '') slider.value = numberInput.value;
    numberInput.value = slider.value;
  });
}

export function bindRangeItems(root) {
  root.querySelectorAll('.range-item').forEach(item => {
    bindRange(item.querySelector('input[type="range"]'), item.querySelector('input[type="number"]'));
  });
}

/** Sets both inputs of a pair, for example after settings were restored. */
export function syncRangeItems(root) {
  root.querySelectorAll('.range-item').forEach(item => {
    item.querySelector('input[type="number"]').value = item.querySelector('input[type="range"]').value;
  });
}

/** Same markup as the ranges in index.html: ids `<id>-slider` and `<id>-number`. */
export function createRangeItem({ id, name, label, min, max, step, value }) {
  const item = document.createElement('div');
  item.className = 'filter-item range-item';

  const labelElement = document.createElement('label');
  labelElement.htmlFor = `${id}-slider`;
  labelElement.textContent = label;

  const createInput = type => {
    const input = document.createElement('input');
    input.type = type;
    Object.assign(input, { min, max, step });
    // The attribute is the default that a form reset returns to.
    input.setAttribute('value', value);
    return input;
  };
  const numberInput = createInput('number');
  numberInput.id = `${id}-number`;
  numberInput.setAttribute('aria-label', label);
  const valueElement = document.createElement('span');
  valueElement.className = 'range-value';
  valueElement.append(numberInput);

  const slider = createInput('range');
  slider.id = `${id}-slider`;
  slider.name = name;

  item.append(labelElement, valueElement, slider);
  bindRange(slider, numberInput);
  return item;
}
