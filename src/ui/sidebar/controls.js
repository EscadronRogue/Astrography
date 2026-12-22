/**
 * @file The kinds of controls in the sidebar. Each kind is built here and nowhere else, so all of its members look and
 * work the same: a checkbox for a part, joined buttons for one of a few, and a line with a slider for an amount.
 */
import { addTerm } from '../tips.js';

export function createElement(tag, options = {}, ...children) {
  const element = Object.assign(document.createElement(tag), options);
  element.append(...children.filter(child => child !== null && child !== undefined));
  return element;
}

/** A button that says what it does. One without visible text gets it as a tip, see `tips.js`. */
export function createButton(label, run, { content = null, ...options } = {}) {
  const button = createElement('button', { type: 'button', ...options }, ...(content ?? [label]));
  if (content) button.setAttribute('aria-label', label);
  button.addEventListener('click', run);
  return button;
}

export const createSwatch = color => {
  const swatch = createElement('span', { className: 'swatch' });
  swatch.style.background = color;
  return swatch;
};

/** An input whose value is also what a reset returns to. */
function createInput(type, attributes) {
  const input = createElement('input', { type });
  Object.entries(attributes).forEach(([name, value]) => {
    if (value !== undefined && value !== false) input.setAttribute(name, value === true ? '' : value);
  });
  return input;
}

const createLabel = (text, term) => addTerm(createElement('span', { className: 'control-label', textContent: text }), term);

export function createCheck({ id, name, value, label, isOn = false, term, only }) {
  const input = createInput('checkbox', { id, name, value, checked: isOn, 'data-only': only });
  return createElement('label', { className: 'control check' }, input, createLabel(label, term));
}

/** One of a few, as joined buttons. */
export function createChoice({ name, label, options }) {
  const group = createElement('div', { className: 'control choice' });
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', label);
  const buttons = options.map(({ id, value, label: text, term }, index) => addTerm(createElement('label', {},
    createInput('radio', { id, name, value, checked: index === 0 }), createElement('span', { textContent: text })
  ), term, { isMarked: false }));
  group.append(createElement('span', { className: 'control-label', textContent: label }), createElement('div', { className: 'segments' }, ...buttons));
  return group;
}

/** The same for a choice that is no setting: `options` are [value, label, isDisabled]. */
export function createSegments(label, options, chosen, onChoose) {
  const group = createElement('div', { className: 'segments' }, ...options.map(([value, text, disabled = false]) => {
    const button = createButton(text, () => onChoose(value), { disabled });
    button.setAttribute('aria-pressed', String(value === chosen));
    return button;
  }));
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  return group;
}

/** A line with a name on the left, like that of an amount, and something else on the right. */
export const createLine = (label, ...content) => createElement('div', { className: 'control line' }, createLabel(label), ...content);

const createNumberField = ({ id, label, min, max, step, value, unit }) => {
  const field = createInput('number', { id: `${id}-number`, min, max, step, value, 'aria-label': label });
  return createElement('span', { className: 'number' }, field, unit ? createElement('span', { className: 'unit', textContent: unit }) : null);
};

/** The part of the track that is filled: up to the value, or between both ends. */
function fill(track) {
  const sliders = [...track.querySelectorAll('input')];
  const shares = sliders.map(({ value, min, max }) => (value - min) / (max - min));
  track.style.setProperty('--from', sliders.length > 1 ? shares[0] : 0);
  track.style.setProperty('--to', shares.at(-1));
}

/** Links a slider with its number. Typing is left alone until it is done, then brought into range. */
export function bindAmount(slider, field) {
  const track = slider.parentElement;
  const update = () => { if (track) fill(track); };
  slider.addEventListener('input', () => { field.value = slider.value; update(); });
  field.addEventListener('input', () => {
    if (field.value !== '' && field.validity.valid) slider.value = field.value;
    update();
  });
  field.addEventListener('change', () => {
    // A range input rounds and limits whatever it is given.
    if (field.value !== '') slider.value = field.value;
    field.value = slider.value;
    update();
  });
}

export function createAmount({ id, name, label, term, unit, reach, ...range }) {
  const { min, max, step, value } = range;
  const slider = createInput('range', { id: `${id}-slider`, name, min, max, step, value, 'aria-label': label, 'data-reach': reach });
  const number = createNumberField({ id, label, unit, ...range });
  const item = createElement('div', { className: 'control amount' }, createLabel(label, term), createElement('span', { className: 'track' }, slider), number);
  if (reach) number.querySelector('input').dataset.reach = reach;
  bindAmount(slider, number.querySelector('input'));
  fill(slider.parentElement);
  return item;
}

/** A range from one amount to another, with both ends on one track. They push each other along and never swap. */
export function createSpan({ unit, min, max, step, ends }) {
  const sliders = ends.map(({ id, label, value }) => createInput('range', { id: `${id}-slider`, name: id, min, max, step, value, 'aria-label': label }));
  const fields = ends.map(({ id, label, value }) => createNumberField({ id, label, unit, min, max, step, value }));
  const track = createElement('span', { className: 'track is-double' }, ...sliders);
  const inputs = fields.map(field => field.querySelector('input'));
  sliders.forEach((slider, index) => {
    bindAmount(slider, inputs[index]);
    const other = 1 - index;
    const push = () => {
      const gap = index ? -step : step;
      const isCrossed = index ? Number(slider.value) - step < sliders[0].value : Number(slider.value) + step > sliders[1].value;
      if (!isCrossed) return;
      sliders[other].value = Number(slider.value) + gap;
      // At the end of the track there is no room left for the other one.
      if (Number(sliders[other].value) === Number(slider.value)) slider.value = Number(slider.value) - gap;
      [0, 1].forEach(end => { inputs[end].value = sliders[end].value; });
      fill(track);
    };
    slider.addEventListener('input', push);
    inputs[index].addEventListener('change', push);
  });
  fill(track);
  return createElement('div', { className: 'control span' }, fields[0], track, fields[1]);
}

/** A field for the name of a star. setupStarField() in starSearch.js makes it find them. */
export function createStarField({ id, name, label, value }) {
  const input = createInput('search', { id, name, value, placeholder: 'Find a star', 'aria-label': label, autocomplete: 'off', spellcheck: 'false' });
  return createLine(label, createElement('div', { className: 'star-field' }, input, createElement('ul', { id: `${id}-results`, className: 'star-results', hidden: true })));
}

/** Brings the numbers and tracks up to date after the sliders were set by a reset or by saved settings. */
export function syncAmounts(root) {
  root.querySelectorAll('.track').forEach(track => {
    track.querySelectorAll('input').forEach(slider => {
      document.getElementById(slider.id.replace(/-slider$/, '-number')).value = slider.value;
    });
    fill(track);
  });
}
