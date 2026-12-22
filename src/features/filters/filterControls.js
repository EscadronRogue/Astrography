export function getFilterForm({ document: documentRef = globalThis.document } = {}) {
  return documentRef.getElementById('filters-form');
}
