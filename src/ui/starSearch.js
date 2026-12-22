/**
 * @file Fields that find a star: the one in the header, and those in the settings.
 */
import { formatDistance } from '../features/filters/logic/starVisibility.js';
import { STELLAR_CLASS_NAMES } from '../shared/constants.js';
import { getAppearanceClass } from '../shared/stellarClassUtils.js';

const MAX_RESULTS = 12;
const GREEK_LETTERS = Object.freeze({
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', ι: 'iota', κ: 'kappa',
  λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', ο: 'omicron', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', υ: 'upsilon',
  φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega'
});

/** Lower case, no accents or punctuation, Greek letters spelled out. */
export function normalizeSearchText(text) {
  return String(text)
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[α-ω]/g, letter => ` ${GREEK_LETTERS[letter] ?? letter} `)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function buildSearchIndex(stars) {
  return stars.map(star => ({
    star,
    name: normalizeSearchText(star.Common_name_of_the_star),
    designations: (star.designations ?? []).map(designation => ({
      text: designation,
      normalized: normalizeSearchText(designation)
    }))
  }));
}

/** 0 for an exact match, higher for weaker ones, Infinity for none. */
function rankText(text, query) {
  if (text === query) return 0;
  if (text.startsWith(query)) return text[query.length] === ' ' ? 1 : 2;
  if (` ${text}`.includes(` ${query}`)) return 3;
  return text.includes(query) ? 4 : Infinity;
}

/** Best matches first; `alias` is the other designation that matched, if the name itself did not. */
export function searchStars(index, text, limit = MAX_RESULTS) {
  const query = normalizeSearchText(text);
  if (!query) return [];
  const compactQuery = query.replaceAll(' ', '');
  const matches = [];
  index.forEach(({ star, name, designations }) => {
    let rank = rankText(name, query);
    // "Gliese581" finds "Gliese 581".
    if (rank === Infinity && name.replaceAll(' ', '').startsWith(compactQuery)) rank = 3;
    let alias = null;
    designations.forEach(designation => {
      const own = rankText(designation.normalized, query) + 0.5;
      if (own < rank) {
        rank = own;
        alias = designation.text;
      }
    });
    if (rank < Infinity) matches.push({ star, rank, alias });
  });
  return matches
    .sort((left, right) => left.rank - right.rank || left.star.distance - right.star.distance)
    .slice(0, limit);
}

function describe({ star, alias }) {
  const stellarClass = star.stellarClass ?? STELLAR_CLASS_NAMES[getAppearanceClass(star)];
  return [alias, formatDistance(star.distance), stellarClass].filter(Boolean).join(' · ');
}

/**
 * Lets a field find stars by all their names, with a list of the best ones below it.
 *
 * @param {Object} options
 * @param {Object[]} options.index - From buildSearchIndex().
 * @param {boolean} options.keepsName - Whether the name of the chosen star stays in the field, which can be emptied.
 * @param {Function} options.onChoose - Called with the star, or null for an emptied field.
 */
function bindStarField(input, list, { index, keepsName = false, onChoose }) {
  let results = [];
  let activeIndex = -1;
  let before = input.value;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-autocomplete', 'list');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Stars');

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  const setActive = next => {
    activeIndex = next;
    list.querySelectorAll('[role="option"]').forEach((item, position) => {
      const isActive = position === activeIndex;
      item.setAttribute('aria-selected', String(isActive));
      if (isActive) {
        item.scrollIntoView({ block: 'nearest' });
        input.setAttribute('aria-activedescendant', item.id);
      }
    });
  };
  const leave = value => {
    input.value = value;
    before = value;
    close();
    input.blur();
  };
  const choose = position => {
    const result = results[position];
    if (!result) return;
    leave(keepsName ? result.star.Common_name_of_the_star : '');
    onChoose(result.star);
  };
  const show = () => {
    results = searchStars(index, input.value);
    if (!input.value.trim()) {
      close();
      return;
    }
    list.replaceChildren(...results.map((result, position) => {
      const item = document.createElement('li');
      item.id = `${list.id}-${position}`;
      item.setAttribute('role', 'option');
      const name = document.createElement('span');
      name.className = 'search-name';
      name.textContent = result.star.Common_name_of_the_star;
      const detail = document.createElement('span');
      detail.className = 'search-detail';
      detail.textContent = describe(result);
      item.append(name, detail);
      // Before the field loses the focus, which closes the list.
      item.addEventListener('pointerdown', event => event.preventDefault());
      item.addEventListener('click', () => choose(position));
      return item;
    }));
    if (!results.length) {
      const item = document.createElement('li');
      item.className = 'search-detail';
      item.textContent = 'No star found.';
      list.append(item);
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    setActive(results.length ? 0 : -1);
  };

  close();
  input.addEventListener('input', show);
  input.addEventListener('focus', () => {
    before = input.value;
    if (keepsName) input.select();
    else show();
  });
  input.addEventListener('blur', () => {
    close();
    if (!keepsName || input.value === before) return;
    // What was only typed is no star yet.
    if (input.value.trim()) input.value = before;
    else {
      before = '';
      onChoose(null);
    }
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      // Some browsers empty the field.
      event.preventDefault();
      leave(keepsName ? before : '');
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (keepsName && !input.value.trim()) input.blur();
      else choose(activeIndex);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && results.length) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((activeIndex + step + results.length) % results.length);
    }
  });
  // While a name is typed, no setting has changed yet.
  if (keepsName) ['input', 'change'].forEach(type => input.addEventListener(type, event => event.stopPropagation()));
}

/** A field of the settings for a star. Its value is the name. */
export const setupStarField = (id, index, onChoose) => (
  bindStarField(document.getElementById(id), document.getElementById(`${id}-results`), { index, keepsName: true, onChoose })
);

/** The field in the header. @param {Function} onChoose - Called with the chosen star. */
export function setupStarSearch(index, onChoose) {
  const input = document.getElementById('star-search-input');
  bindStarField(input, document.getElementById('star-search-results'), { index, onChoose });
  document.addEventListener('keydown', event => {
    const isTyping = event.target.closest?.('input, textarea, select');
    if (event.key !== '/' || isTyping || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    input.focus();
  });
}
