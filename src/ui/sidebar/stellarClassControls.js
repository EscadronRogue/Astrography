/**
 * @file The list of spectral classes: show or hide stars and names, by class or one by one.
 *
 * The rows are built once. Later runs only update counts and open lists, so
 * nothing the user set is ever lost.
 */
import { hiddenNames, hiddenStars, formatDistance } from '../../features/filters/logic/starVisibility.js';
import { getClassSize } from '../../features/filters/logic/sizeFilter.js';
import { getStellarClassData } from '../../features/filters/logic/stellarClassData.js';
import { STELLAR_CLASS_NAMES, STELLAR_SIZE_SLIDER } from '../../shared/constants.js';
import { getStarId } from '../../shared/starUtils.js';
import { groupStarsByClass } from '../../shared/stellarClassUtils.js';
import { addTerm } from '../tips.js';
import { createAmount, createElement, createSwatch } from './controls.js';

const ROWS_PER_STEP = 200;

function createCheckbox(label, attributes = {}) {
  const wrapper = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('aria-label', label);
  Object.assign(input, attributes);
  input.defaultChecked = true;
  input.checked = true;
  wrapper.append(input);
  return { wrapper, input };
}

class ClassGroup {
  constructor(stellarClass) {
    this.stellarClass = stellarClass;
    this.stars = null;
    this.rowLimit = ROWS_PER_STEP;
    const title = STELLAR_CLASS_NAMES[stellarClass];

    this.element = document.createElement('div');
    const row = document.createElement('div');
    row.className = 'class-row';

    this.toggle = document.createElement('button');
    this.toggle.type = 'button';
    this.toggle.className = 'class-toggle';
    this.toggle.setAttribute('aria-expanded', 'false');
    this.toggle.setAttribute('aria-controls', `class-${stellarClass}-list`);
    this.count = document.createElement('span');
    this.count.className = 'reading';
    const text = document.createElement('span');
    if (stellarClass !== 'Other') text.append(createElement('b', { textContent: stellarClass }), ' ');
    text.append(title);
    this.toggle.append(createSwatch(getStellarClassData()[stellarClass]?.color ?? '#888888'), text, this.count);

    const starBox = createCheckbox(`Show stars: ${title}`, {
      id: `class-${stellarClass}-star`, name: 'stellar-class-show-star', value: stellarClass
    });
    const nameBox = createCheckbox(`Show names: ${title}`, {
      id: `class-${stellarClass}-name`, name: 'stellar-class-show-name', value: stellarClass
    });
    this.starInput = starBox.input;
    this.nameInput = nameBox.input;
    row.append(this.toggle, starBox.wrapper, nameBox.wrapper);

    this.list = document.createElement('div');
    this.list.id = `class-${stellarClass}-list`;
    this.list.className = 'class-list';
    this.list.hidden = true;
    this.element.append(row, this.list);

    this.toggle.addEventListener('click', () => {
      this.list.hidden = !this.list.hidden;
      this.toggle.setAttribute('aria-expanded', String(!this.list.hidden));
      this.rowLimit = ROWS_PER_STEP;
      this.renderList();
    });
    this.starInput.addEventListener('change', () => this.clearExceptions(this.starInput, hiddenStars));
    this.nameInput.addEventListener('change', () => this.clearExceptions(this.nameInput, hiddenNames));
  }

  /** Switching a whole class on brings back every star that was hidden one by one. */
  clearExceptions(input, hidden) {
    if (input.checked) this.stars.forEach(star => hidden.delete(getStarId(star)));
    this.refresh();
  }

  setStars(stars) {
    // Leave an unchanged list alone, so the focus stays where it is.
    if (stars.length === this.stars?.length && stars.every((star, index) => star === this.stars[index])) return;
    this.stars = stars;
    this.count.textContent = stars.length.toLocaleString('en');
    this.toggle.disabled = stars.length === 0;
    this.refresh();
  }

  refresh() {
    const isPartly = (input, hidden) => input.checked && this.stars.some(star => hidden.has(getStarId(star)));
    this.starInput.indeterminate = isPartly(this.starInput, hiddenStars);
    this.nameInput.indeterminate = isPartly(this.nameInput, hiddenNames);
    this.renderList();
  }

  createStarRow(star) {
    const id = getStarId(star);
    const name = star.Common_name_of_the_star || id;
    const row = document.createElement('div');
    row.className = 'star-row';
    const nameElement = document.createElement('span');
    nameElement.className = 'star-name';
    nameElement.dataset.tip = name;
    const distance = document.createElement('small');
    distance.textContent = formatDistance(star.viewpointDistance ?? star.distance);
    nameElement.append(name, distance);
    row.append(nameElement);

    [
      [`Show ${name}`, hiddenStars, this.starInput],
      [`Show the name ${name}`, hiddenNames, this.nameInput]
    ].forEach(([label, hidden, classInput]) => {
      const { wrapper, input } = createCheckbox(label);
      input.checked = classInput.checked && !hidden.has(id);
      input.disabled = !classInput.checked;
      input.addEventListener('change', () => {
        if (input.checked) hidden.delete(id);
        else hidden.add(id);
        classInput.indeterminate = this.stars.some(other => hidden.has(getStarId(other)));
      });
      row.append(wrapper);
    });
    return row;
  }

  renderList() {
    if (this.list.hidden) return;
    const { scrollTop } = this.list;
    this.list.replaceChildren(...this.stars.slice(0, this.rowLimit).map(star => this.createStarRow(star)));
    const remaining = this.stars.length - this.rowLimit;
    if (remaining > 0) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'show-more';
      button.textContent = `Show more (${remaining.toLocaleString('en')} left)`;
      button.addEventListener('click', () => {
        this.rowLimit += ROWS_PER_STEP;
        this.renderList();
      });
      this.list.append(button);
    }
    this.list.scrollTop = scrollTop;
  }
}

function createHead(form, groups) {
  const head = document.createElement('div');
  head.className = 'class-row class-head';
  head.append(createElement('span', {}, addTerm(createElement('span', { textContent: 'Class' }), 'class')));
  const inputs = [['Stars', 'starInput'], ['Names', 'nameInput']].map(([label, key]) => {
    const { wrapper, input } = createCheckbox(`${label} of all classes`, { id: `all-stellar-${label.toLowerCase()}` });
    wrapper.style.flexDirection = 'column';
    wrapper.prepend(label);
    input.addEventListener('change', () => {
      groups.forEach(group => {
        group[key].checked = input.checked;
        group.clearExceptions(group[key], key === 'starInput' ? hiddenStars : hiddenNames);
      });
    });
    head.append(wrapper);
    return { input, key };
  });
  const refresh = () => inputs.forEach(({ input, key }) => {
    const states = groups.map(group => group[key]);
    input.checked = states.some(state => state.checked);
    input.indeterminate = input.checked && states.some(state => !state.checked || state.indeterminate);
  });
  form.addEventListener('change', refresh);
  return { head, refresh };
}

/** A size for each class, for its stars or for their names. */
function buildSizeControls(container, stellarClasses, key) {
  container.append(createElement('h4', { textContent: 'Size of each class' }), ...stellarClasses.map(stellarClass => {
    const name = STELLAR_CLASS_NAMES[stellarClass];
    const item = createAmount({
      ...STELLAR_SIZE_SLIDER,
      id: `class-${stellarClass}-${key}`,
      name: `class-${stellarClass}-${key}`,
      label: stellarClass === 'Other' ? name : `${stellarClass} ${name}`,
      value: getClassSize(stellarClass)
    });
    item.prepend(createSwatch(getStellarClassData()[stellarClass]?.color ?? '#888888'));
    return item;
  }));
}

/** @returns {{ update: Function }} `update(stars)` takes all stars of the distance range. */
export function buildStellarClassControls(form) {
  const stellarClasses = Object.entries(getStellarClassData())
    .sort(([, left], [, right]) => left.hierarchy - right.hierarchy)
    .map(([stellarClass]) => stellarClass);
  const groups = stellarClasses.map(stellarClass => new ClassGroup(stellarClass));
  const { head, refresh } = createHead(form, groups);
  document.getElementById('stellar-class-selection-container')
    .replaceChildren(head, ...groups.map(group => group.element));
  buildSizeControls(document.getElementById('star-sizes'), stellarClasses, 'star-size');
  buildSizeControls(document.getElementById('name-sizes'), stellarClasses, 'label-size');

  return {
    update(stars) {
      const starsByClass = groupStarsByClass(stars);
      const getDistance = star => star.viewpointDistance ?? star.distance;
      groups.forEach(group => {
        group.setStars((starsByClass[group.stellarClass] ?? []).sort((left, right) => getDistance(left) - getDistance(right)));
      });
      refresh();
    }
  };
}
