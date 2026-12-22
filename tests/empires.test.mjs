/** Empires: what is kept about them, and their emblems. */
import { test } from 'node:test';
import { assert, assertArrayEqual, assertEqual } from './assertions.mjs';
import { loadCatalogue, readJson } from './support.mjs';
import { EMBLEM_STYLES, FIGURE_SIZE, findFigureByName, getFigure, getFigures, getStyle, isEmblem, loadEmblems } from '../src/features/empires/emblems.js';
import {
  EMPIRES_KEY, EMPIRE_COLORS, assignSystem, cleanEmpires, createEmpire, getActiveEmpire, getEmpireOf, getEmpires, loadEmpires, onEmpiresChange,
  removeEmpire, setActiveEmpire, updateEmpire
} from '../src/features/empires/empireStore.js';
import { EmblemLayer } from '../src/render/layers/emblemLayer.js';

const stored = new Map();
globalThis.localStorage = {
  getItem: key => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, String(value)),
  removeItem: key => stored.delete(key)
};
await loadEmblems();

test('there are emblems for all 88 constellations, in both kinds', () => {
  const figures = getFigures();
  const names = new Set(loadCatalogue().map(({ constellation }) => constellation).filter(Boolean));
  assertEqual(figures.length, 88, 'All of them');
  assertArrayEqual(figures.map(({ name }) => name).filter(name => !names.has(name)), [], 'Called like the constellations on the maps');
  figures.forEach(({ id, stars, lines, symbol }) => {
    assert(stars.length >= 3 && lines.length >= 1, `${id} has a figure of stars`);
    assert(lines.every(pair => pair.every(index => stars[index])), `${id}: lines go from star to star`);
    assert(symbol.length >= 1 && symbol.flat().length > 8, `${id} has a drawing`);
    [...stars, ...symbol.flat()].forEach(([x, y]) => assert(Math.hypot(x, y) < 1.02, `${id} stays in its ring`));
    assert(Math.max(...stars.map(([x, y]) => Math.hypot(x, y))) > 0.97 && Math.max(...symbol.flat().map(([x, y]) => Math.hypot(x, y))) > 0.95, `${id} fills it`);
  });
  assert(FIGURE_SIZE < 0.8, 'With space around it');
  assertEqual(findFigureByName('Canis Major').id, 'CMa', 'Found by its name');
  assertEqual(readJson('data/emblems.json').figures.length, 88, 'In the file');
});

test('an emblem bends with the ground', () => {
  const layer = new EmblemLayer(() => {}, 1);
  const size = 9;
  // A piece of a ball with a radius of 10.
  const points = Array.from({ length: size * size }, (_, index) => {
    const [x, y] = [index % size, Math.floor(index / size)].map(value => (value / (size - 1) * 2 - 1) * 4);
    return [x, y, Math.sqrt(100 - x * x - y * y)];
  });
  const empire = style => ({ color: '#4576a6', emblem: { constellation: 'Leo', style } });
  const counts = Object.keys(EMBLEM_STYLES).map(style => {
    layer.setEmblems([{ empire: empire(style), alpha: 1, net: { points, size } }]);
    let segments = 0;
    layer.group.children.forEach(({ geometry }) => {
      const { lineStart, position } = geometry.attributes;
      segments += geometry.instanceCount < Infinity ? geometry.instanceCount ?? 0 : 0;
      const attribute = lineStart ?? position;
      for (let index = 0; index < attribute.count; index += 1) {
        const radius = Math.hypot(attribute.getX(index), attribute.getY(index), attribute.getZ(index));
        assert(Math.abs(radius - 10) < 0.06, `Every point lies on the ground (${radius})`);
      }
    });
    return segments;
  });
  const [symbol, stars, both] = counts;
  assert(stars > 64 && symbol > stars && both > symbol, `Stars, symbol, or both (${counts})`);
  layer.setEmblems([]);
  assertEqual(layer.group.children.length, 0, 'And goes away');
});

test('empires are founded, changed, and kept in the browser', () => {
  assertArrayEqual(loadEmpires(), [], 'None at first');
  let changes = 0;
  const stop = onEmpiresChange(() => { changes += 1; });
  const first = createEmpire();
  assertEqual(getActiveEmpire(), first, 'A new empire is the active one');
  assignSystem('Sirius', first.id, 'Canis Major');
  assertEqual(getEmpires()[0].emblem.constellation, 'CMa', 'The first star brings the emblem of its constellation');
  assignSystem('Procyon', first.id, 'Canis Minor');
  assertEqual(getEmpires()[0].emblem.constellation, 'CMa', 'The others do not');
  updateEmpire(first.id, { name: 'Sirian League', color: '#4576a6', emblem: { constellation: 'Leo', style: 'both' } });

  const second = createEmpire();
  assert(second.color !== getEmpires()[0].color && EMPIRE_COLORS.includes(second.color), 'With a color of its own');
  assignSystem('Procyon', second.id);
  assertArrayEqual(getEmpires().map(({ systems }) => systems.join()), ['Sirius', 'Procyon'], 'A star belongs to one empire');
  assertEqual(getEmpireOf('Procyon').id, second.id, 'To the last one it was given to');
  assignSystem('Procyon', null);
  assertEqual(getEmpireOf('Procyon'), null, 'Or to none');
  setActiveEmpire(first.id);

  const saved = JSON.parse(stored.get(EMPIRES_KEY));
  assertEqual(saved.empires.length, 2, 'Both are saved');
  assertEqual(loadEmpires()[0].name, 'Sirian League', 'And come back');
  removeEmpire(first.id);
  removeEmpire(second.id);
  assertEqual(getActiveEmpire(), null, 'All gone');
  assert(changes >= 9, 'Everyone is told');
  stop();
});

test('damaged or foreign data does no harm', () => {
  ['', '{', '[]', '{"empires":5}', '{"empires":[null,{},{"id":1},{"id":"a"}]}'].forEach(text => {
    stored.set(EMPIRES_KEY, text);
    assertArrayEqual(loadEmpires(), [], text);
  });
  const [empire, other] = cleanEmpires([
    { id: 'a', name: 7, color: 'url(evil)', emblem: { picture: 'https://example.com/x.png' }, systems: ['Sirius', 3, 'Sirius', null] },
    { id: 'b', name: 'x'.repeat(200), color: '#123456', emblem: { constellation: 'Ori', style: 'nothing' }, systems: ['Sirius', 'Sol'] }
  ]);
  assertArrayEqual([empire.name, empire.color, empire.systems.join()], ['Empire', EMPIRE_COLORS[0], 'Sirius'], 'Only what makes sense is kept');
  assert(isEmblem(empire.emblem) && getFigure(empire.emblem.constellation), 'With an emblem that exists');
  assertArrayEqual([other.name.length, other.systems.join()], [40, 'Sol'], 'No star is there twice');
  assert(getStyle(other.emblem).symbol > 0, 'An unknown style is the usual one');
  assert(isEmblem({ picture: 'data:image/png;base64,AAAA' }) && !isEmblem({ picture: 'data:image/svg+xml,<svg/>' }) && !isEmblem(null), 'Only small pictures of known kinds');
});
