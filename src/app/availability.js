/**
 * @file Shows which star the maps are seen from, and switches off what does not work from there or in other years.
 */

/**
 * @param {Object|null} star - The one that the maps are seen from. Null is the Sun.
 * @param {number} time - Years from now.
 */
export function updateAvailability(star, time) {
  document.getElementById('viewpoint-banner').hidden = !star;
  document.getElementById('viewpoint-banner-text').textContent = star ? `Seen from ${star.Common_name_of_the_star}` : '';
  const isMissing = { sun: Boolean(star), today: time !== 0 };
  document.querySelectorAll('[data-only]').forEach(element => {
    if (element.matches('input')) element.disabled = isMissing[element.dataset.only];
    else element.hidden = !isMissing[element.dataset.only];
  });
}
