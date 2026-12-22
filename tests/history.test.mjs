/** Presets, and undo for everything that can be set. */
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { assert, assertArrayEqual, assertEqual } from './assertions.mjs';

const stored = new Map();
globalThis.localStorage = {
  getItem: key => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, String(value)),
  removeItem: key => stored.delete(key)
};
const { createHistory } = await import('../src/app/history.js');
const { createEmpire, getEmpires, removeEmpire, updateEmpire } = await import('../src/features/empires/empireStore.js');
const { hiddenStars } = await import('../src/features/filters/logic/starVisibility.js');
const { PRESETS, applyPreset } = await import('../src/features/filters/state/presets.js');
const { PANELS } = await import('../src/features/filters/state/settings.js');

/** All inputs of the sidebar that come from the list of settings, as far as the code needs them. */
function createForm() {
  const inputs = [{ id: 'enable-save-presets', name: 'enable-save-presets', type: 'checkbox', default: false }];
  const add = (id, name, type, value) => inputs.push({ id, name, type, default: value });
  PANELS.forEach(({ layer, isOn = false, controls, more = [] }) => {
    if (layer) add(layer, layer, 'checkbox', isOn);
    [...controls, ...more].forEach(({ type, id, name, value, isOn: isChecked, options = [], ends = [] }) => {
      if (type === 'check') add(id, name, 'checkbox', isChecked);
      if (type === 'amount') add(`${id}-slider`, name, 'range', String(value));
      options.forEach((option, index) => add(option.id, name, 'radio', index === 0));
      ends.forEach(end => add(`${end.id}-slider`, end.id, 'range', String(end.value)));
    });
  });
  add('dust-cloud-leo', 'dust-clouds', 'checkbox', false);
  const form = {
    reset: () => inputs.forEach(input => { input[input.type === 'range' ? 'value' : 'checked'] = input.default; }),
    querySelector: selector => inputs.find(({ id }) => `#${id}` === selector) ?? null,
    querySelectorAll: selector => {
      const wanted = selector.match(/\[id="([^"]+)"\]/)?.[1];
      return inputs.filter(({ id, name }) => !wanted || id === wanted || name === wanted);
    },
    get: id => inputs.find(input => input.id === id)
  };
  form.reset();
  return form;
}

test('presets only use settings that exist, and have a picture', () => {
  const form = createForm();
  PRESETS.forEach(({ id, title, settings }) => {
    Object.keys(settings).forEach(setting => assert(form.querySelectorAll(`[id="${setting}"], [name="${setting}"]`).length > 0, `${title}: ${setting} exists`));
    assert(existsSync(new URL(`../images/presets/${id}.webp`, import.meta.url)), `${title} has a picture`);
    assert(title.length <= 13, `${title} fits below it`);
  });
});

test('a preset starts from the defaults and leaves the page as it is', () => {
  const form = createForm();
  form.get('map-globe').checked = false;
  form.get('enable-save-presets').checked = true;
  form.get('enable-density-filter').checked = true;
  form.get('max-distance-slider').value = '70';
  applyPreset(form, PRESETS.find(({ id }) => id === 'crystal'));
  assert(form.get('show-territories').checked && form.get('territory-color-star').checked, 'What it says');
  assertEqual(Number(form.get('territory-gap-slider').value), 30, 'Amounts too');
  assert(!form.get('enable-density-filter').checked, 'Nothing is left of what was there before');
  assertEqual(form.get('max-distance-slider').value, '20', 'Everything else is as usual');
  assert(!form.get('map-globe').checked && form.get('enable-save-presets').checked, 'Hidden maps stay hidden');
  applyPreset(form, PRESETS.find(({ id }) => id === 'clouds'));
  assert(form.get('dust-cloud-leo').checked, 'All clouds have one name');
});

test('every change can be undone and done again', () => {
  const form = createForm();
  let time = 0;
  let restored = 0;
  const history = createHistory(form, { onRestore: () => { restored += 1; }, getTime: () => time });
  const wait = () => { time += 5000; };
  let calls = 0;
  history.onChange(() => { calls += 1; });
  assert(!history.canUndo() && !history.canRedo() && calls === 1, 'Nothing has happened yet');

  form.get('show-territories').checked = true;
  history.record('settings');
  wait();
  hiddenStars.add('Vega');
  history.record('settings');
  wait();
  const { id } = createEmpire({ name: 'First', systems: ['Sirius'] });
  history.record('empires');
  wait();
  // A name is typed letter by letter, which is one step.
  ['S', 'Si', 'Sir'].forEach(name => { updateEmpire(id, { name }); history.record('empires'); time += 100; });
  wait();
  removeEmpire(id);
  history.record('empires');
  assertEqual(getEmpires().length, 0, 'The empire is gone');

  history.undo();
  assertArrayEqual([getEmpires()[0]?.name, getEmpires()[0]?.systems.join()], ['Sir', 'Sirius'], 'And back with all that belongs to it');
  history.undo();
  assertEqual(getEmpires()[0].name, 'First', 'With its old name');
  history.undo();
  assertEqual(getEmpires().length, 0, 'Before it was founded');
  assert(hiddenStars.has('Vega'), 'The star is still hidden');
  history.undo();
  assert(!hiddenStars.has('Vega'), 'Now it is not');
  history.undo();
  assert(!form.get('show-territories').checked && !history.canUndo(), 'Back at the beginning');
  assertEqual(restored, 5, 'The page follows every step');

  history.redo();
  history.redo();
  assert(form.get('show-territories').checked && hiddenStars.has('Vega') && history.canRedo(), 'And forward again');
  wait();
  form.get('show-legend').checked = false;
  history.record('settings');
  assert(!history.canRedo(), 'After something new there is no other future');
  form.get('enable-save-presets').checked = true;
  history.record('settings');
  history.undo();
  assert(form.get('show-legend').checked && form.get('enable-save-presets').checked, 'Whether settings are remembered is no step');
  hiddenStars.clear();
});
