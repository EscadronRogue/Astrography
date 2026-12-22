/**
 * @file Filters the settings in the sidebar by the typed words.
 */
const HIDDEN = 'is-search-hidden';

export function setupSettingsSearch(form, input = document.getElementById('settings-search')) {
  const emptyNote = document.getElementById('settings-search-empty');
  const panels = Array.from(form.querySelectorAll('.panel-box > .panel'));
  /** Panels that the user had open before the search started. */
  let openBefore = null;

  function search() {
    const query = input.value.trim().toLowerCase();
    form.querySelectorAll(`.${HIDDEN}`).forEach(element => element.classList.remove(HIDDEN));
    if (!query) {
      if (openBefore) panels.forEach(panel => { panel.open = openBefore.has(panel); });
      openBefore = null;
      emptyNote.hidden = true;
      return;
    }

    openBefore ??= new Set(panels.filter(panel => panel.open));
    const includes = element => element.textContent.toLowerCase().includes(query);
    panels.forEach(panel => {
      const isTitleMatch = includes(panel.querySelector('.panel-title')) || panel.dataset.words.includes(query);
      const items = [...panel.querySelectorAll('.control, .class-row, .tree > li')];
      if (!isTitleMatch) {
        items.forEach(item => item.classList.toggle(HIDDEN, !includes(item)));
        panel.querySelectorAll('.about, .note, hr').forEach(item => item.classList.add(HIDDEN));
        panel.querySelectorAll('.more').forEach(more => {
          more.open = items.some(item => more.contains(item) && includes(item));
          more.classList.toggle(HIDDEN, !more.open);
        });
      }
      const isMatch = isTitleMatch || items.some(includes);
      panel.parentElement.classList.toggle(HIDDEN, !isMatch);
      panel.open = isMatch;
    });
    const presets = form.querySelector('#presets');
    const buttons = [...presets?.querySelectorAll('.preset') ?? []];
    buttons.forEach(button => button.classList.toggle(HIDDEN, !includes(button)));
    const isPreset = buttons.some(includes);
    presets?.classList.toggle(HIDDEN, !isPreset);
    const sections = [...form.querySelectorAll('section')];
    sections.forEach(section => section.classList.toggle(HIDDEN, !section.querySelector(`.panel-box:not(.${HIDDEN})`)));
    emptyNote.hidden = isPreset || sections.some(section => !section.classList.contains(HIDDEN));
  }

  input.addEventListener('input', search);
  input.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    input.value = '';
    search();
  });
}
