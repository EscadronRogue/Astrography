/** The list of settings, the words of the page, and what the card of a star says. */
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assert, assertArrayEqual, assertEqual } from './assertions.mjs';
import { findStar, loadCatalogue } from './support.mjs';
import { DEFAULTS, PANELS, SETTINGS } from '../src/features/filters/state/settings.js';
import { setTerritoryStars } from '../src/features/territories/territoryData.js';
import { formatRatio, getMainRows, getMoreRows, getStarCard } from '../src/render/interactions/starCard.js';
import { TERMS } from '../src/shared/terms.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const CONTROLS = PANELS.flatMap(({ controls, more = [] }) => [...controls, ...more]);
const countWords = text => text.split(/\s+/).length;

test('every setting has one id, and the maps read it', () => {
  const ids = [
    ...PANELS.flatMap(({ id, layer }) => [id, layer]),
    ...CONTROLS.flatMap(({ id, options, ends }) => [id, ...(options ?? ends ?? []).map(other => other.id)])
  ].filter(Boolean);
  assertEqual(new Set(ids).size, ids.length, 'No id is there twice');
  CONTROLS.filter(({ when }) => when).forEach(({ when }) => assert(ids.includes(when.replace('!', '')), `${when} exists`));

  const reader = read('src/features/filters/state/filterStateReader.js');
  // What is set up by the page itself.
  const own = ['map-projection', 'enable-star-interactions'];
  const names = [...PANELS.map(({ layer }) => layer), ...CONTROLS.map(({ name }) => name), 'min-distance', 'max-distance'].filter(name => name && !own.includes(name));
  names.forEach(name => assert(reader.includes(`'${name}'`), `${name} does something`));
  [...reader.matchAll(/(?:number|percent|choice|isOn)\('([a-z-]+)'/g)].forEach(([, name]) => assert(names.includes(name), `${name} can be set`));
  assertArrayEqual([DEFAULTS['max-distance'], DEFAULTS['territory-view'], DEFAULTS.connections], [20, 'map', 7], 'With defaults');
});

test('the settings are worded briefly and in the same way everywhere', () => {
  SETTINGS.forEach(({ title, panels }) => {
    assert(panels.length > 1 || !title, 'A single panel has no title above it');
    panels.forEach(panel => {
      assert(panel.title !== title, `${title} does not repeat itself`);
      if (panel.about) assert(countWords(panel.about) <= 9 && panel.about.endsWith('.'), `One short sentence: ${panel.about}`);
      // Every layer can be switched on in its title, and the strength of a layer is always the last or next to last line.
      const isLayer = panel.layer || panel.controls.some(({ isPart }) => isPart) || panel.id === 'panel-clouds';
      if (isLayer) assert(panel.controls.some(({ label }) => /opacity/i.test(label ?? '')), `${panel.title} has an opacity`);
    });
  });
  CONTROLS.forEach(({ type, label = '', options = [], unit }) => {
    if (type === 'amount' || type === 'choice') assert(label.length <= 14, `${label} fits beside its control`);
    assert(label.length <= 24, `${label} fits on a line`);
    options.forEach(option => assert(option.label.length <= 13, `${option.label} fits on a button`));
    if (/opacity/i.test(label)) assertEqual(unit, '%', 'Opacity is a share');
  });
});

test('words that need it are explained once, in few words', () => {
  const page = [
    ...['index.html', 'src/features/filters/state/settings.js', 'src/render/interactions/starCard.js', 'src/ui/sidebar/buildSidebar.js', 'src/ui/sidebar/stellarClassControls.js'].map(read)
  ].join('\n');
  const used = new Set([
    ...CONTROLS.flatMap(({ term, options = [] }) => [term, ...options.map(option => option.term)]),
    ...[...page.matchAll(/(?:data-term="|term: '|addTerm\([^\n]*, ')([\w-]+)/g)].map(([, term]) => term)
  ].filter(Boolean));
  used.forEach(term => assert(TERMS[term], `${term} is explained`));
  Object.entries(TERMS).forEach(([term, text]) => {
    assert(used.has(term), `${term} is somewhere on the page`);
    assert(countWords(text) <= 30, `${term} is explained in ${countWords(text)} words`);
    assert(text.endsWith('.'), `${term}: a whole sentence`);
  });
});

test('ratios are readable for the brightest and the faintest stars', () => {
  assertArrayEqual([2.0561, 23.55, 152000, 0.0144, 0.00042, 1].map(value => formatRatio(value)),
    ['2.06 × Sun', '23.6 × Sun', '152,000 × Sun', '0.0144 × Sun', '1/2,400 × Sun', '1 × Sun'], 'Without rows of zeros');
  assertArrayEqual([formatRatio(NaN), formatRatio(null), formatRatio(0)], [null, null, null], 'What is unknown stays unknown');
});

test('the card of a star says the most important things first', () => {
  const stars = loadCatalogue();
  setTerritoryStars(stars);
  const sirius = findStar(stars, 'Sirius A');
  const get = (rows, label) => rows.find(row => row.label === label);
  const rows = getMainRows(sirius);
  assertArrayEqual(rows.map(({ label }) => label), ['Distance', 'Brightness', 'Mass', 'Radius', 'Cell'], 'In this order');
  assertEqual(get(rows, 'Distance').text, '8.71 LY', 'Distance');
  assertEqual(get(rows, 'Brightness').text, '24 × Sun', 'Compared with the Sun, like mass and radius');
  assert(/^\d+ cubic LY$/.test(get(rows, 'Cell').text) && /× average$/.test(get(rows, 'Cell').note), 'The space around it');
  assert(!get(getMainRows(stars.find(({ distance }) => distance > 60)), 'Cell')?.note, 'Not compared where stars are missing');

  const [preview, open] = [false, true].map(isOpen => getStarCard(sirius, isOpen));
  assertEqual(preview.kind, 'White, A0mA1 Va', 'What it is');
  assert(!preview.more.length && !preview.link, 'Nothing to click while the pointer only passes by');
  assert(open.more.length === getMoreRows(sirius).length && open.link.startsWith('https://'), 'All of it after a click');
  const sun = getMainRows(findStar(stars, 'Sol'));
  assertEqual(get(sun, 'Brightness').text, '1 × Sun', 'The Sun is as bright as the Sun');
  assert(!get(sun, 'Distance'), 'And not away from itself');
});
