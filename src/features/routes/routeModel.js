/**
 * @file The shortest way from one star to another in jumps of a limited length. Like connections, it only leads over
 * stars that the maps show.
 */
import { PointIndex } from '../../shared/pointIndex.js';
import { getPositionKey } from '../connections/connectionPairs.js';
import { pickMainStars } from '../connections/connectionSpatialIndex.js';

/** How much longer jumps get in each try while the shortest possible limit is searched. */
const GROWTH = 1.3;
/** Limits are set in steps of half a light-year. */
export const JUMP_STEP = 0.5;

/** Hands out what was put in, the lowest rank first. */
class Queue {
  items = [];

  push(value, rank) {
    const { items } = this;
    let place = items.length;
    items.push(null);
    for (; place > 0; place = (place - 1) >> 1) {
      const parent = items[(place - 1) >> 1];
      if (parent.rank <= rank) break;
      items[place] = parent;
    }
    items[place] = { value, rank };
  }

  pop() {
    const { items } = this;
    const [first] = items;
    const last = items.pop();
    if (!items.length) return first?.value;
    let place = 0;
    for (;;) {
      let child = 2 * place + 1;
      if (child >= items.length) break;
      if (child + 1 < items.length && items[child + 1].rank < items[child].rank) child += 1;
      if (items[child].rank >= last.rank) break;
      items[place] = items[child];
      place = child;
    }
    items[place] = last;
    return first.value;
  }
}

const getDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * The best way between two places, or null. `join` adds a jump to what the way has cost so far, and `estimate` is what
 * the rest costs at least.
 */
function findWay(places, from, to, longestJump, join, estimate = () => 0) {
  const index = new PointIndex(places, longestJump);
  const costs = new Map([[from, 0]]);
  const previous = new Map();
  const done = new Set();
  const queue = new Queue();
  queue.push(from, 0);
  for (let place = queue.pop(); place && place !== to; place = queue.pop()) {
    if (done.has(place)) continue;
    done.add(place);
    index.visitWithin(place.x, place.y, place.z, longestJump, (next, distance) => {
      if (done.has(next)) return;
      const cost = join(costs.get(place), distance);
      if (cost >= (costs.get(next) ?? Infinity)) return;
      costs.set(next, cost);
      previous.set(next, place);
      queue.push(next, cost + estimate(next));
    });
  }
  if (!previous.has(to)) return null;
  const way = [to];
  while (way[0] !== from) way.unshift(previous.get(way[0]));
  return way;
}

const getJumps = way => way.slice(1).map((place, index) => getDistance(way[index], place));

/** The smallest limit with which there is a way at all, on the steps of the setting. */
function getNeededJump(places, from, to, longestJump) {
  for (let limit = longestJump * GROWTH; ; limit *= GROWTH) {
    const way = findWay(places, from, to, limit, Math.max);
    if (way) return Math.ceil(Math.max(...getJumps(way)) / JUMP_STEP - 1e-9) * JUMP_STEP;
  }
}

/**
 * @param {Object[]} stars - All that the maps show, so the only ones to stop at.
 * @returns {{ from, to, distance, hidden, stops, jumps, length, neededJump }|null} `distance` is the straight one,
 * `hidden` are those of both ends that are not shown, and `neededJump` is there instead of the way if there is none.
 */
export function getRoute(stars, allStars, { showRoute, routeFrom, routeTo, routeJump }) {
  if (!showRoute || !routeFrom || !routeTo) return null;
  const [from, to] = [routeFrom, routeTo].map(name => allStars.find(star => star.Common_name_of_the_star === name));
  if (!from || !to) return null;
  const route = { from, to, distance: getDistance(from.truePosition, to.truePosition), hidden: [], stops: [], jumps: [], length: 0, neededJump: null };

  const places = pickMainStars(stars, getPositionKey).map(star => ({ star, key: getPositionKey(star), ...star.truePosition }));
  const [start, end] = [from, to].map(star => places.find(({ key }) => key === getPositionKey(star)));
  if (!start || !end) return { ...route, hidden: [[start, from], [end, to]].filter(([place]) => !place).map(([, star]) => star) };
  if (start === end) return route;
  const way = findWay(places, start, end, routeJump, (cost, jump) => cost + jump, place => getDistance(place, end));
  if (!way) return { ...route, neededJump: getNeededJump(places, start, end, routeJump) };
  const jumps = getJumps(way);
  return { ...route, stops: way.map(({ star }) => star), jumps, length: jumps.reduce((sum, jump) => sum + jump, 0) };
}

const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;

/** One short line about a route, the same everywhere. */
export function describeRoute({ from, to, hidden, jumps, length, neededJump }) {
  if (hidden.length) return `${hidden.map(star => star.Common_name_of_the_star).join(' and ')} ${hidden.length > 1 ? 'are' : 'is'} not shown`;
  if (neededJump) return `needs jumps of ${neededJump} LY`;
  return jumps.length ? `${length.toFixed(1)} LY in ${count(jumps.length, 'jump')}` : `${from.Common_name_of_the_star} and ${to.Common_name_of_the_star} are one system`;
}
