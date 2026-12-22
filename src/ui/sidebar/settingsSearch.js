/**
 * @file Filters the settings in the sidebar by the typed words.
 */
const HIDDEN = 'is-search-hidden';

export function setupSettingsSearch(form, input = document.getElementById('settings-search')) {
  const emptyNote = document.getElementById('settings-search-empty');
  const panels = Array.from(form.querySelectorAll('.panel'));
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
    let anyMatch = false;
    panels.forEach(panel => {
      const isTitleMatch = panel.querySelector('summary').textContent.toLowerCase().includes(query);
      let hasMatch = isTitleMatch;
      if (!isTitleMatch) {
        panel.querySelectorAll('.filter-item, .class-row:not(.class-head), .class-sizes').forEach(item => {
          const matches = item.textContent.toLowerCase().includes(query);
          item.classList.toggle(HIDDEN, !matches);
          hasMatch ||= matches;
        });
        panel.querySelectorAll('.filter-subhead, .hint').forEach(item => item.classList.add(HIDDEN));
      }
      panel.classList.toggle(HIDDEN, !hasMatch);
      panel.open = hasMatch;
      anyMatch ||= hasMatch;
    });
    form.querySelectorAll('.ag-section').forEach(title => title.classList.add(HIDDEN));
    emptyNote.hidden = anyMatch;
  }

  input.addEventListener('input', search);
  input.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    input.value = '';
    search();
  });
}
