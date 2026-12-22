/**
 * @file The one tip of the page: it explains a word, or names a button that is only a symbol. It opens for what the
 * pointer rests on, for what the keyboard is on, and for what a finger taps.
 */
import { TERMS } from '../shared/terms.js';

const DELAY_MS = 350;
const MARGIN = 8;

/** Lets a word explain itself. Marked words have a dotted line below them. Without a term, nothing changes. */
export function addTerm(element, term, { isMarked = true } = {}) {
  if (!term) return element;
  if (!TERMS[term]) throw new Error(`The word ${term} is not explained.`);
  element.dataset.term = term;
  if (isMarked) element.classList.add('term');
  return element;
}

/** The text for an element: the explanation of a word, or the name of a button without visible text. */
function getText(element) {
  const { term, tip } = element.dataset;
  return TERMS[term] ?? (tip || element.getAttribute('aria-label'));
}

const find = target => target?.closest?.('[data-term], [data-tip]') ?? null;

/** Beside the card or the settings that the word is in, so that it covers none of their other lines, or else below it. */
function place(tip, element) {
  const box = element.getBoundingClientRect();
  const { width, height } = tip.getBoundingClientRect();
  const beside = element.closest('.map-card, .sidebar')?.getBoundingClientRect().right + MARGIN;
  if (beside + width + MARGIN < window.innerWidth) {
    tip.style.left = `${beside}px`;
    tip.style.top = `${Math.max(MARGIN, Math.min(box.top - 6, window.innerHeight - height - MARGIN))}px`;
    return;
  }
  const left = Math.max(MARGIN, Math.min(box.left, window.innerWidth - width - MARGIN));
  const isBelow = box.bottom + MARGIN + height < window.innerHeight;
  tip.style.left = `${left}px`;
  tip.style.top = `${isBelow ? box.bottom + 6 : Math.max(MARGIN, box.top - height - 6)}px`;
}

export function setupTips() {
  const tip = document.getElementById('tip');
  let timer = 0;
  let shown = null;

  const hide = () => {
    clearTimeout(timer);
    shown?.removeAttribute('aria-describedby');
    shown = null;
    tip.hidden = true;
  };
  const show = element => {
    if (!element.isConnected) return;
    shown = element;
    tip.textContent = getText(element);
    tip.hidden = false;
    if (element.dataset.term) element.setAttribute('aria-describedby', tip.id);
    place(tip, element);
  };
  const plan = (element, delay) => {
    if (element === shown) return;
    hide();
    if (element) timer = setTimeout(() => show(element), delay);
  };

  document.addEventListener('pointerover', event => { if (event.pointerType === 'mouse') plan(find(event.target), DELAY_MS); });
  document.addEventListener('pointerdown', hide);
  document.addEventListener('focusin', event => { if (event.target.matches(':focus-visible')) plan(find(event.target), DELAY_MS); });
  document.addEventListener('focusout', hide);
  // A finger cannot rest on a word, so there a tap explains it.
  document.addEventListener('pointerup', event => {
    const element = event.pointerType === 'mouse' ? null : find(event.target);
    if (element?.dataset.term) plan(element, 0);
  });
  document.addEventListener('scroll', hide, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
}
