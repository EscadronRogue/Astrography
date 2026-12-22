/** Routes: the shortest way from star to star in jumps of a limited length. */
import { test } from 'node:test';
import { assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { createRandom, findStar, loadCatalogue } from './support.mjs';
import { computeConnectionPairs } from '../src/features/connections/connectionPairs.js';
import { describeRoute, getRoute } from '../src/features/routes/routeModel.js';

const stars = loadCatalogue();
const near = stars.filter(({ distance }) => distance <= 20);
const find = (routeFrom, routeTo, routeJump, shown = near) => getRoute(shown, stars, { showRoute: true, routeFrom, routeTo, routeJump });
const getNames = ({ stops }) => stops.map(star => star.Common_name_of_the_star);

/** All ways that jumps allow, by looking at every star again and again. */
function measureWay(shown, from, to, longestJump) {
  const position = star => star.truePosition;
  const pairs = computeConnectionPairs(shown, longestJump);
  const lengths = new Map(shown.map(star => [star, position(star).distanceTo(position(findStar(stars, from))) < 1e-9 ? 0 : Infinity]));
  for (let hasChanged = true; hasChanged;) {
    hasChanged = false;
    pairs.forEach(({ starA, starB, distance }) => [[starA, starB], [starB, starA]].forEach(([start, end]) => {
      if (lengths.get(start) + distance >= lengths.get(end) - 1e-12) return;
      lengths.set(end, lengths.get(start) + distance);
      hasChanged = true;
    }));
  }
  return Math.min(...shown.filter(star => position(star).distanceTo(position(findStar(stars, to))) < 1e-9).map(star => lengths.get(star)));
}

test('a route is the shortest way, and no jump is too long', () => {
  const random = createRandom(11);
  const names = near.map(star => star.Common_name_of_the_star);
  let ways = 0;
  for (let round = 0; round < 25; round += 1) {
    const [from, to] = [0, 0].map(() => names[Math.floor(random() * names.length)]);
    const jump = 5 + Math.floor(random() * 12) / 2;
    const route = find(from, to, jump);
    if (!route.jumps.length) continue;
    ways += 1;
    assertClose(route.length, measureWay(near, from, to, jump), 1e-9, `${from} to ${to}`);
    assert(route.jumps.every(length => length <= jump + 1e-9), 'All jumps are allowed');
    assert(route.length >= route.distance - 1e-9, 'No way is shorter than the straight one');
    assertClose(route.jumps.reduce((sum, length) => sum + length, 0), route.length, 1e-9, 'It is the sum of its jumps');
    const back = find(to, from, jump);
    assertClose(back.length, route.length, 1e-9, 'The way back is as long');
  }
  assert(ways > 10, `${ways} ways were compared`);
});

test('with long jumps the way is straight', () => {
  const route = find('Sol', 'Sirius A', 9);
  assertArrayEqual(getNames(route), ['Sol', 'Sirius A'], 'One jump');
  assertClose(route.length, 8.71, 0.01, 'As far as the star');
  assertEqual(describeRoute(route), '8.7 LY in 1 jump', 'In words');
});

test('without a way it says how long jumps have to be', () => {
  const route = find('Sol', 'Groombridge 34 A', 7);
  assertArrayEqual([route.stops.length, route.neededJump], [0, 8], 'Seven light-years are too few');
  assertEqual(find('Sol', 'Groombridge 34 A', route.neededJump - 0.5).stops.length, 0, 'A little less is not enough');
  const way = find('Sol', 'Groombridge 34 A', route.neededJump);
  assert(way.stops.length > 1 && !way.neededJump, 'With that there is one');
  assertEqual(describeRoute(route), 'needs jumps of 8 LY', 'In words');
});

test('a route only stops at stars that are shown', () => {
  const far = find('Sol', 'Vega', 10);
  assertArrayEqual(far.hidden.map(star => star.Common_name_of_the_star), ['Vega'], 'Vega is too far away');
  assertEqual(describeRoute(far), 'Vega is not shown', 'And it says so');
  const [, stop] = getNames(find('Sol', '61 Cygni A', 8));
  const without = near.filter(star => star.Common_name_of_the_star_system !== findStar(stars, stop).Common_name_of_the_star_system);
  const other = find('Sol', '61 Cygni A', 8, without);
  assert(!getNames(other).includes(stop), `Without ${stop} it leads elsewhere`);
});

test('there is no route without two stars', () => {
  assertEqual(find('Sol', '', 8), null, 'No end');
  assertEqual(find('Sol', 'No such star', 8), null, 'A name from a damaged link');
  assertEqual(getRoute(near, stars, { showRoute: false, routeFrom: 'Sol', routeTo: 'Sirius A', routeJump: 9 }), null, 'Switched off');
  assertEqual(describeRoute(find('Sirius A', 'Sirius B', 8)), 'Sirius A and Sirius B are one system', 'Nowhere to go');
});

test('a route through the whole catalogue is found quickly', () => {
  const start = performance.now();
  const { Common_name_of_the_star: farthest } = stars.reduce((left, right) => (left.distance > right.distance ? left : right));
  const route = find('Sol', farthest, 12, stars);
  assert(route.length > 90, 'A long way');
  assert(find('Sol', farthest, 1, stars).neededJump > 1, 'Also if there is none');
  assert(performance.now() - start < 1500, `${Math.round(performance.now() - start)} ms`);
});
