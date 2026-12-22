/**
 * @file Builds the sidebar from the list in features/filters/state/settings.js: groups of panels, each with a title, a
 * switch if it is a layer, its controls, and rare ones under "More".
 */
import { SETTINGS } from '../../features/filters/state/settings.js';
import { fitRanges } from '../../shared/formUtils.js';
import { createAmount, createCheck, createChoice, createElement, createSpan, createStarField, syncAmounts } from './controls.js';

const BUILDERS = Object.freeze({
  amount: createAmount,
  check: createCheck,
  choice: createChoice,
  span: createSpan,
  star: createStarField,
  slot: ({ id }) => createElement('div', { id, className: 'slot' }),
  note: ({ id }) => createElement('p', { id, className: 'note', hidden: true }),
  'only-note': ({ only, text }) => {
    const note = createElement('p', { className: 'note', hidden: true, textContent: text });
    note.dataset.only = only;
    return note;
  },
  divider: () => createElement('hr')
});

/** Controls that are left out while they have no effect: [element, id of the input it needs, whether that has to be off]. */
const conditions = [];

function buildControl(control) {
  const element = BUILDERS[control.type](control);
  if (control.when) conditions.push([element, control.when.replace(/^!/, ''), control.when.startsWith('!')]);
  return element;
}

function buildPanel({ id, title, layer, isOn = false, about, words = '', controls, more }) {
  const summary = createElement('summary', {},
    createElement('span', { className: 'panel-title', textContent: title }), createElement('span', { className: 'panel-reading', id: `${id}-reading` })
  );
  const content = createElement('div', { className: 'panel-content' },
    about ? createElement('p', { className: 'about', textContent: about }) : null,
    ...controls.map(buildControl),
    more ? createElement('details', { className: 'more' }, createElement('summary', { textContent: 'More' }), ...more.map(buildControl)) : null
  );
  const panel = createElement('details', { id, className: 'panel' }, summary, content);
  // Other words under which the search finds it.
  panel.dataset.words = [words, about].join(' ').toLowerCase();

  const parts = controls.some(({ isPart }) => isPart) || id === 'panel-clouds';
  const element = createElement('div', { className: 'panel-box' }, panel);
  if (layer || parts) {
    const input = createElement('input', { type: 'checkbox' });
    if (layer) {
      Object.assign(input, { id: layer, name: layer });
      if (isOn) input.setAttribute('checked', '');
      switchOnWithControls(content, input);
    } else input.dataset.parts = id;
    input.setAttribute('role', 'switch');
    input.setAttribute('aria-label', title);
    element.append(createElement('label', { className: 'switch' }, input, createElement('span')));
  }
  return element;
}

/** Whoever sets something of a layer wants to see it, so that switches it on. */
function switchOnWithControls(content, input) {
  const switchOn = event => {
    if (event.isTrusted && !input.checked) input.checked = true;
  };
  ['input', 'change'].forEach(type => content.addEventListener(type, switchOn));
}

/** The parts of a panel whose switch stands for all of them. */
const getParts = (form, id) => [...document.getElementById(id).querySelectorAll('.check input')]
  .filter(input => input.closest('.slot') || !form.querySelector(`#${id} .slot`));

/**
 * A layer that only consists of parts: it is on while any of them is. Switched off and on again, it has the same parts
 * as before, or those it starts with, or all.
 */
function bindParts(form) {
  form.querySelectorAll('[data-parts]').forEach(input => {
    let before = [];
    input.addEventListener('change', () => {
      const parts = getParts(form, input.dataset.parts);
      if (!input.checked) before = parts.filter(({ checked }) => checked);
      const defaults = parts.filter(({ defaultChecked }) => defaultChecked);
      const chosen = [before, defaults, parts].find(({ length }) => length);
      parts.forEach(part => { part.checked = input.checked && chosen.includes(part); });
    });
  });
}

/** Fills the form. Returns a function that brings everything that follows from other controls up to date. */
export function buildPanels(form, container) {
  container.append(...SETTINGS.map(({ title, panels }) => createElement('section', {},
    title ? createElement('h3', { textContent: title }) : null, ...panels.map(buildPanel)
  )));
  bindParts(form);

  return () => {
    fitRanges(form);
    syncAmounts(form);
    conditions.forEach(([element, id, isOff]) => { element.hidden = document.getElementById(id).checked === isOff; });
    form.querySelectorAll('[data-parts]').forEach(input => {
      const parts = getParts(form, input.dataset.parts);
      input.checked = parts.some(({ checked, disabled }) => checked && !disabled);
      input.disabled = parts.length > 0 && parts.every(({ disabled }) => disabled);
    });
  };
}
