/**
 * @file Shows a star that was searched for, even when the current settings hide it.
 */
import { hiddenStars } from '../features/filters/logic/starVisibility.js';
import { selectStar } from '../render/interactions/starInteractions.js';
import { hasPlace } from '../shared/starMotion.js';
import { getStarId } from '../shared/starUtils.js';
import { getPrimaryClass } from '../shared/stellarClassUtils.js';
import { notify } from '../shared/userNotifications.js';

/** Changes only the settings that hide a star, and says so. Whoever calls this has to bring the maps up to date. */
export function unhideStar(star) {
  const changes = [];
  if (!hasPlace(star)) {
    document.getElementById('time-slider').value = 0;
    changes.push('today');
  }
  const nearest = document.getElementById('min-distance-slider');
  const farthest = document.getElementById('max-distance-slider');
  if (star.viewpointDistance > Number(farthest.value)) {
    farthest.value = Math.ceil(star.viewpointDistance);
    changes.push(`stars up to ${farthest.value} LY`);
  }
  if (star.viewpointDistance < Number(nearest.value)) {
    nearest.value = Math.floor(star.viewpointDistance);
    changes.push(`stars from ${nearest.value} LY`);
  }
  const allStars = document.getElementById('stars-shown-all');
  if (!allStars.checked) {
    allStars.checked = true;
    changes.push('faint stars');
  }
  const classInput = document.getElementById(`class-${getPrimaryClass(star)}-star`);
  if (!classInput.checked) {
    classInput.checked = true;
    changes.push(`class ${getPrimaryClass(star)}`);
  }
  if (hiddenStars.delete(getStarId(star))) changes.push('the star itself');
  if (changes.length) notify(`Now shown for ${star.Common_name_of_the_star}: ${changes.join(', ')}`);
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
    unhideStar(star);
    ctx.syncControls();
    await ctx.applyFilters();
    ctx.saveSettings();
  }
  maps.filter(map => map.isVisible).forEach(map => map.view.focus(map.getStarPosition(star)));
  const map = getMainMap(maps);
  if (map) selectStar(ctx, star, map);
}
