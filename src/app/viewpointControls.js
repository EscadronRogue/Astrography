/**
 * @file Shows which star the maps are seen from, and what does not work from there.
 */

/** @param {Object|null} star - Null is the Sun. */
export function updateViewpointControls(star) {
  const name = star?.Common_name_of_the_star;
  document.getElementById('viewpoint-banner').hidden = !star;
  document.getElementById('viewpoint-banner-text').textContent = star ? `You are seeing the maps from ${name}` : '';
  document.getElementById('distance-viewpoint-label').textContent = `from ${star ? name : 'the Sun'}`;
  document.querySelectorAll('.viewpoint-note').forEach(note => { note.hidden = !star; });
  document.querySelectorAll('[data-sun-only]').forEach(input => { input.disabled = Boolean(star); });
}
