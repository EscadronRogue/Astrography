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
const { createSharedMap, describeMap, fromLink, joinEmpires, readMap, toLink } = await import('../src/app/sharedMap.js');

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
  // Classes of stars are a list, and each one says which it is.
  ['G', 'M'].forEach(value => inputs.push({ id: `class-${value}-star`, name: 'stellar-class-show-star', type: 'checkbox', default: true, value }));
  const form = {
    reset: () => inputs.forEach(input => { input[input.type === 'range' ? 'value' : 'checked'] = input.default; }),
    dispatchEvent: () => {},
    querySelector: selector => inputs.find(({ id }) => `#${id}` === selector) ?? null,
    querySelectorAll: selector => {
      const wanted = selector.match(/\[id="([^"]+)"\]/)?.[1];
      return inputs.filter(({ id, name }) => !wanted || id === wanted || name === wanted);
    },
    get: id => inputs.find(input => input.id === id)
  };
  inputs.forEach(input => {
    if (input.type === 'range') input.defaultValue = input.default;
    else input.defaultChecked = input.default;
  });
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
  applyPreset(form, PRESETS.find(({ id }) => id === 'night-sky'));
  assert(form.get('show-constellation-overlay').checked && form.get('stars-shown-visible').checked, 'What it says');
  assertEqual(Number(form.get('max-distance-slider').value), 100, 'Amounts too');
  assert(!form.get('enable-density-filter').checked, 'Nothing is left of what was there before');
  assert(!form.get('show-star-names').checked, 'What is switched off as well');
  assert(!form.get('map-globe').checked && form.get('enable-save-presets').checked, 'Hidden maps stay hidden');
  applyPreset(form, PRESETS.find(({ id }) => id === 'clouds'));
  assert(form.get('dust-cloud-leo').checked, 'All clouds have one name');
  assertEqual(form.get('max-distance-slider').value, '20', 'Back to the usual distance');
  applyPreset(form, PRESETS.find(({ id }) => id === 'suns'));
  assert(form.get('class-G-star').checked && !form.get('class-M-star').checked, 'Only some of a list');
  applyPreset(form, PRESETS.find(({ id }) => id === 'stars'));
  assert(form.get('class-M-star').checked, 'All of it again');
  assertEqual(new Set(PRESETS.map(({ settings }) => JSON.stringify(settings))).size, PRESETS.length, 'No two are the same');
  const withEmpires = PRESETS.filter(preset => { applyPreset(form, preset); return form.get('show-empires').checked; });
  assertArrayEqual(withEmpires.map(({ id }) => id), ['empires'], 'Empires are only on their own map');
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

const EMPIRE = { id: 'a', name: 'Lyra & Söhne', color: '#4576a6', emblem: { constellation: 'Lyr', style: 'both' }, systems: ['Vega'] };

test('a map fits into a short link and comes out as it was', async () => {
  const form = createForm();
  form.get('show-territories').checked = true;
  form.get('max-distance-slider').value = '35';
  hiddenStars.add('Vega');
  const map = { ...describeMap(form, 'Sirius A|1|2'), empires: [EMPIRE, { ...EMPIRE, id: 'b', systems: [], emblem: { picture: `data:image/png;base64,${'A'.repeat(50000)}` } }] };
  hiddenStars.clear();
  assertArrayEqual(Object.keys(map.settings).sort(), ['max-distance-slider', 'show-territories'], 'Only what differs from the defaults');
  const link = await toLink(map);
  assert(link.length < 700 && /^#map=[\w-]+$/.test(link), `${link.length} characters`);
  const back = await fromLink(link);
  assertArrayEqual([back.settings['max-distance-slider'], back.viewpoint, back.hiddenStars.join(), back.empires[0].name], ['35', 'Sirius A|1|2', 'Vega', 'Lyra & Söhne'], 'Everything is there');
  assert(back.empires[1].emblem.constellation && !back.empires[1].emblem.picture, 'Pictures are too long for a link');
  assert(readMap(JSON.stringify(map)).empires[1].emblem.picture, 'But not for a file');
});

test('foreign or damaged maps do no harm', async () => {
  for (const text of ['', '{', '[]', 'null', '{"kind":"other"}', '{"kind":"astrography-map","version":99,"settings":{}}']) assertEqual(readMap(text), null, text);
  for (const hash of ['', '#other', '#map=', '#map=%%%', '#map=AAAA', '#map=eJwr']) assertEqual(await fromLink(hash), null, hash);
  const map = readMap(JSON.stringify({
    kind: 'astrography-map', version: 1, settings: { a: { evil: 1 }, 'max-distance-slider': '9' }, hiddenStars: 'x', viewpoint: 5,
    empires: [{ id: 'a', name: '<b>x</b>', color: 'url(x)', emblem: { picture: 'https://example.com/a.png' }, systems: ['Sol', 7] }]
  }));
  assertArrayEqual([Object.keys(map.settings).join(), map.hiddenStars.length, map.viewpoint, map.empires[0].systems.join()], ['max-distance-slider', 0, null, 'Sol'], 'Only what makes sense');
  assert(/^#/.test(map.empires[0].color) && !map.empires[0].emblem.picture, 'No addresses of other sites');
  // A small link that would unpack to far more than any map.
  const stream = new Blob([`{"kind":"astrography-map","x":"${' '.repeat(9_000_000)}"}`]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = Buffer.from(await new Response(stream).arrayBuffer());
  assertEqual(await fromLink(`#map=${bytes.toString('base64url')}`), null, 'Too long');
});

test('a map from elsewhere is not saved over the own one', async () => {
  const form = createForm();
  getEmpires().forEach(({ id }) => removeEmpire(id));
  createEmpire({ id: 'mine', name: 'Mine', systems: ['Sirius', 'Sol'] });
  const readSaved = () => JSON.parse(stored.get('astrography-empires')).empires.map(({ name, systems }) => `${name}:${systems.join('+')}`).join();
  const shown = [];
  const shared = createSharedMap(form, { onShow: async ({ viewpoint }) => { shown.push(viewpoint); }, onOpen: () => {} });
  form.get('enable-save-presets').checked = true;
  form.get('max-distance-slider').value = '12';
  const other = { settings: { 'max-distance-slider': '30' }, hiddenStars: [], hiddenNames: [], viewpoint: 'Vega', empires: [{ ...EMPIRE, id: 'mine', systems: ['Sol', 'Vega'] }] };

  await shared.open(other, null);
  assertArrayEqual([form.get('max-distance-slider').value, getEmpires()[0].name, readSaved()], ['30', EMPIRE.name, 'Mine:Sirius+Sol'], 'It is shown, and nothing is lost');
  updateEmpire('mine', { name: 'Changed' });
  assertEqual(readSaved(), 'Mine:Sirius+Sol', 'Also after a change');
  assert(form.get('enable-save-presets').checked, 'Settings are still remembered');
  await shared.close();
  assertArrayEqual([form.get('max-distance-slider').value, getEmpires().length, getEmpires()[0].name, readSaved()], ['12', 1, 'Mine', 'Mine:Sirius+Sol'], 'Back to the own one');

  await shared.open(other, null);
  await shared.keep('Vega');
  assertEqual(readSaved(), `Mine:Sirius+Sol,${EMPIRE.name}:Vega`, 'Both together, and no star is there twice');
  assertArrayEqual(shown, ['Vega', null, 'Vega', 'Vega'], 'With the star it is seen from');
  assertEqual(joinEmpires([], other.empires).length, 1, 'Also without own empires');
  getEmpires().forEach(({ id }) => removeEmpire(id));
});
