/**
 * @file Star names for the maps, most important first.
 */
import { interpolateHexColor, normalizeHexColor } from '../../shared/colorParsing.js';
import { isSolStar } from '../../shared/starUtils.js';
import { getDrawingMagnitude } from '../../shared/stellarClassUtils.js';
import { getLabelFontSize } from '../../render/layers/labelLayer.js';

/** Catalogue numbers such as "2MASS J05233822" say less than a proper name such as "Vega". */
function isCatalogueNumber(name) {
  return (name.match(/\d/g) ?? []).length >= 3;
}

/** Lower comes first: proper names, then bright stars, then near ones. */
export function getLabelRank(star) {
  if (isSolStar(star)) return -100;
  const name = star.Common_name_of_the_star || '';
  return getDrawingMagnitude(star) +
    (isCatalogueNumber(name) ? 8 : 0) +
    (star.viewpointDistance ?? star.distance ?? 0) * 0.05;
}

export function getStarLabels(stars, getPosition) {
  return stars
    .filter(star => star.displayName && getPosition(star))
    .map(star => ({ star, rank: getLabelRank(star) }))
    .sort((left, right) => left.rank - right.rank)
    .map(({ star }) => {
      const { x, y, z } = getPosition(star);
      return {
        x,
        y,
        z,
        star,
        text: star.displayName,
        size: getLabelFontSize(star.displayLabelSize ?? star.displaySize),
        color: interpolateHexColor('#ffffff', normalizeHexColor(star.displayColor, '#cccccc'), 0.45)
      };
    });
}
