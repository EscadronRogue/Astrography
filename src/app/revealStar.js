/**
 * @file Shows a star that was searched for, even when the current settings hide it.
 */
import { hiddenStars } from '../features/filters/logic/starVisibility.js';
import { getStarPagePoint, selectStar } from '../render/interactions/starInteractions.js';
import { getStarId } from '../shared/starUtils.js';
import { getPrimaryClass } from '../shared/stellarClassUtils.js';
import { notify } from '../shared/userNotifications.js';

/** Changes only the settings that hide the star. Returns what was changed, in words. */
function unhideStar(star) {
  const changes = [];
  const nearest = document.getElementById('min-distance-slider');
  const farthest = document.getElementById('max-distance-slider');
  if (star.viewpointDistance > Number(farthest.value)) {
    farthest.value = Math.ceil(star.viewpointDistance);
    changes.push(`the farthest distance is now ${farthest.value} LY`);
  }
  if (star.viewpointDistance < Number(nearest.value)) {
    nearest.value = Math.floor(star.viewpointDistance);
    changes.push(`the nearest distance is now ${nearest.value} LY`);
  }
  const allStars = document.getElementById('stars-shown-all');
  if (!allStars.checked) {
    allStars.checked = true;
    changes.push('stars too faint for the naked eye are shown');
  }
  const classInput = document.getElementById(`class-${getPrimaryClass(star)}-star`);
  if (!classInput.checked) {
    classInput.checked = true;
    changes.push('its spectral class is shown');
  }
  if (hiddenStars.delete(getStarId(star))) changes.push('the star is no longer hidden');
  return changes;
}

/** The map that fills most of the window. */
function getMainMap(maps) {
  const getVisibleHeight = map => {
    const { top, bottom } = map.canvas.getBoundingClientRect();
    return Math.min(bottom, window.innerHeight) - Math.max(top, 0);
  };
  return maps
    .filter(map => map.isVisible)
    .sort((left, right) => getVisibleHeight(right) - getVisibleHeight(left))[0];
}

export async function revealStar(ctx, maps, star) {
  const isShown = ctx.state.currentFilteredStars.includes(star);
  if (!isShown) {
    const changes = unhideStar(star);
    ctx.syncControls();
    await ctx.applyFilters();
    ctx.saveSettings();
    if (changes.length) {
      const text = changes.join(', ');
      notify(`Showing ${star.Common_name_of_the_star}`, `${text[0].toUpperCase()}${text.slice(1)}.`, { durationMs: 8000 });
    }
  }
  maps.filter(map => map.isVisible).forEach(map => map.view.focus(map.getStarPosition(star)));
  const map = getMainMap(maps);
  if (!map) return;
  const point = getStarPagePoint(map, star);
  selectStar(ctx, star, point);
}
