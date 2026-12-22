/**
 * @file Shows which star the maps are seen from, and what does not work from there.
 */

/** @param {Object|null} star - Null is the Sun. */
export function updateViewpointControls(star) {
  document.getElementById('viewpoint-banner').hidden = !star;
  document.getElementById('viewpoint-banner-text').textContent = star ? `Seen from ${star.Common_name_of_the_star}` : '';
  document.querySelectorAll('.sun-note').forEach(note => { note.hidden = !star; });
  document.querySelectorAll('[data-sun-only]').forEach(input => { input.disabled = Boolean(star); });
}
