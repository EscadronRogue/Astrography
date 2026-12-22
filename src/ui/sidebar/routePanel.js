/**
 * @file The route in the settings: fields for both ends, how long the way is, and where it stops.
 */
import { formatConnectionDistance } from '../../features/connections/connectionLayer.js';
import { formatDistance } from '../../features/filters/logic/starVisibility.js';
import { describeRoute } from '../../features/routes/routeModel.js';
import { setupStarField } from '../starSearch.js';
import { createButton, createElement, createLine, createSwatch } from './controls.js';

const ENDS = Object.freeze({ from: 'route-from', to: 'route-to' });
const getInput = end => document.getElementById(ENDS[end]);
const getName = star => star?.Common_name_of_the_star ?? '';
const createFact = (label, text) => createLine(label, createElement('span', { className: 'fact', textContent: text }));

/**
 * @param {Object[]} index - From buildSearchIndex().
 * @param {Function} options.onChange - Called with the stars that have to be shown, after the form was changed.
 * @param {Function} options.onPick - Called with a stop that was clicked.
 */
export function setupRoutePanel(index, { onChange, onPick }) {
  /** Sets one or both ends, { from, to } with stars, or null to leave one open. */
  const setEnds = ends => {
    const before = Object.fromEntries(Object.keys(ENDS).map(end => [end, getInput(end).value]));
    Object.entries(ends).forEach(([end, star]) => { getInput(end).value = getName(star); });
    // A star that was the other end changes places with this one.
    Object.keys(ends).forEach(end => {
      const other = end === 'from' ? 'to' : 'from';
      if (!(other in ends) && getInput(other).value === getInput(end).value) getInput(other).value = before[end] === before[other] ? '' : before[end];
    });
    document.getElementById('show-route').checked = true;
    onChange(Object.values(ends).filter(Boolean));
  };
  Object.entries(ENDS).forEach(([end, id]) => setupStarField(id, index, star => setEnds({ [end]: star })));

  return {
    setEnds,
    /** Which end a star is: "from", "to" or null. */
    getEnd: star => (document.getElementById('show-route').checked ? Object.keys(ENDS).find(end => getInput(end).value === getName(star)) ?? null : null),

    /** Shows what came out of the last change. */
    update(route) {
      document.getElementById('panel-route-reading').textContent = route?.jumps.length ? `${route.length.toFixed(1)} LY` : '';
      const container = document.getElementById('route-stops');
      if (!route) {
        container.replaceChildren();
        return;
      }
      const line = describeRoute(route);
      if (!route.jumps.length) {
        const allow = () => {
          document.getElementById('route-jump-slider').value = route.neededJump;
          onChange([]);
        };
        container.replaceChildren(...[
          createElement('p', { className: 'note', textContent: `${line[0].toUpperCase()}${line.slice(1)}.` }),
          route.neededJump ? createButton(`Allow ${route.neededJump} LY`, allow, { className: 'wide' }) : null
        ].filter(Boolean));
        return;
      }
      container.replaceChildren(
        createFact('Straight', formatDistance(route.distance)),
        createFact('Way', line),
        createElement('ol', { className: 'tree' }, ...route.stops.map((star, position) => createElement('li', {}, createButton(getName(star), () => onPick(star), {
          className: 'row is-line',
          content: [
            createSwatch(star.displayColor),
            createElement('span', { className: 'row-name', textContent: getName(star) }),
            position ? createElement('span', { className: 'reading', textContent: `+ ${formatConnectionDistance(route.jumps[position - 1])}` }) : null
          ]
        }))))
      );
    }
  };
}
