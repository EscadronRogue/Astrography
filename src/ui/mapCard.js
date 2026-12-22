/**
 * @file The card in the corner of a map: what the pointer is on, or what is selected. It is the same for stars, seas and
 * empires, and always in the same corner, so it never hides what it is about.
 */
import { createButton, createElement, createLine, createSegments } from './sidebar/controls.js';
import { addTerm } from './tips.js';

/** Whether "More" is open. It stays so from star to star. */
let isMoreOpen = false;

const createRow = ({ label, term, text, note }) => [
  createElement('dt', {}, addTerm(createElement('span', { textContent: label }), term)),
  createElement('dd', { className: text ? '' : 'is-unknown' }, text ?? 'unknown', note ? createElement('small', { textContent: note }) : null)
];

function createMore(rows, link) {
  const more = createElement('details', { className: 'more', open: isMoreOpen },
    createElement('summary', { textContent: 'More' }),
    createElement('dl', {}, ...rows.flatMap(createRow)),
    link ? createElement('a', { href: link, target: '_blank', rel: 'noopener noreferrer', textContent: 'Catalogue Entry' }) : null
  );
  more.addEventListener('toggle', () => { isMoreOpen = more.open; });
  return more;
}

export class MapCard {
  constructor(viewport) {
    this.element = createElement('div', { className: 'map-card', hidden: true });
    this.key = null;
    viewport.append(this.element);
  }

  /**
   * @param {Object|null} card - { key, title, color, kind, rows, more, link, warning, siblings, choices, actions, line, onClose }.
   * It is only built again when its `key` changes. `siblings` and `actions` are { label, run, isMain }, `choices`
   * are { label, options, chosen, onChoose } as in createSegments(), and `line` is
   * what the pointer is on while something else is selected.
   */
  show(card) {
    this.element.hidden = !card;
    if (!card) { this.key = null; return; }
    if (card.key !== this.key) this.build(card);
    this.line.textContent = card.line ?? '';
    this.line.hidden = !card.line;
  }

  build({ key, title, color, kind, rows = [], more = [], link, warning, siblings = [], choices = [], actions = [], onClose }) {
    this.key = key;
    const dot = color ? createElement('span', { className: 'swatch' }) : null;
    if (dot) dot.style.background = color;
    this.line = createElement('p', { className: 'card-line' });
    const toButtons = (list, className) => (list.length ? createElement('div', { className }, ...list.map(({ label, run, isMain = false }) => (
      createButton(label, run, { className: isMain ? 'button is-main' : className === 'chips' ? 'chip' : 'button' })
    ))) : null);
    this.element.classList.toggle('is-open', Boolean(onClose || actions.length));
    this.element.replaceChildren(...[
      createElement('h3', { textContent: title }),
      kind ? createElement('p', { className: 'card-kind' }, dot, kind) : null,
      rows.length ? createElement('dl', {}, ...rows.flatMap(createRow)) : null,
      warning ? createElement('p', { className: 'note', textContent: warning }) : null,
      toButtons(siblings, 'chips'),
      more.length ? createMore(more, link) : null,
      ...choices.map(({ label, options, chosen, onChoose }) => createLine(label, createSegments(label, options, chosen, onChoose))),
      toButtons(actions, 'card-actions'),
      this.line,
      onClose ? createButton('Close', onClose, { className: 'close', content: ['×'] }) : null
    ].filter(Boolean));
  }

  /** Moves out of the way of a point of the map, to the other side. */
  avoid(point) {
    this.element.classList.remove('is-aside');
    if (!point || this.element.hidden) return;
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = this.element;
    const isHidden = point.x > offsetLeft - 12 && point.x < offsetLeft + offsetWidth + 12 && point.y > offsetTop - 12 && point.y < offsetTop + offsetHeight + 12;
    this.element.classList.toggle('is-aside', isHidden);
  }

  remove() {
    this.element.remove();
  }
}
