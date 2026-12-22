/**
 * @file Star names for the maps, most important first.
 */
import { interpolateHexColor, normalizeHexColor } from '../../shared/colorParsing.js';
import { getStarId, getStarSystemName, isSolStar } from '../../shared/starUtils.js';
import { getDrawingMagnitude } from '../../shared/stellarClassUtils.js';
import { STAR_SIZE_SCALE } from '../../render/layers/starLayer.js';

/** Names take on some of the color of their star, but stay quieter than it. */
const NAME_COLOR = '#b9c4da';
const COLOR_SHARE = 0.5;
/** "61 Cygni" and "B" */
const COMPONENT = /^(.*\S)\s+([A-F])[a-f]?\d?$/;

/** Font size in pixels for a label size setting (0.1 to 15). */
export function getNameSize(labelSize = 1) {
  return Math.min(22, 10 + Math.max(0, labelSize) * 0.5);
}

/** Catalogue numbers such as "2MASS J05233822" say less than a proper name such as "Vega". */
export function isCatalogueNumber(name) {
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

/** "61 Cygni AB" for 61 Cygni A and B; null when the names do not belong together. */
export function getSharedName(names) {
  const parts = names.map(name => name.match(COMPONENT));
  if (parts.some(part => !part || part[1] !== parts[0][1])) return null;
  return `${parts[0][1]} ${[...new Set(parts.map(part => part[2]))].sort().join('')}`;
}

/** Puts stars of one system together that no zoom can tell apart, so they share one name instead of fighting for a place. */
function groupStars(stars, getPosition, mergeDistance) {
  const groups = [];
  const bySystem = new Map();
  stars.forEach(star => {
    const system = getStarSystemName(star);
    if (!bySystem.has(system)) bySystem.set(system, []);
    const position = getPosition(star);
    const group = bySystem.get(system).find(({ stars: others }) => (
      position.distanceTo(getPosition(others[0])) <= mergeDistance &&
      getSharedName([...others, star].map(({ displayName }) => displayName))
    ));
    if (group) {
      group.stars.push(star);
      return;
    }
    const added = { stars: [star] };
    bySystem.get(system).push(added);
    groups.push(added);
  });
  return groups;
}

/** @param {number} mergeDistance - Scene units up to which the stars of a system share a name. */
export function getStarLabels(stars, getPosition, mergeDistance = 0) {
  const ranked = stars
    .filter(star => star.displayName && getPosition(star))
    .map(star => ({ star, rank: getLabelRank(star) }))
    .sort((left, right) => left.rank - right.rank)
    .map(({ star }) => star);

  return groupStars(ranked, getPosition, mergeDistance).map(({ stars: members }) => {
    const [star] = members;
    const { x, y, z } = getPosition(star);
    const isMinor = isCatalogueNumber(star.displayName);
    return {
      x,
      y,
      z,
      star,
      stars: members,
      key: getStarId(star),
      radius: Math.max(...members.map(member => member.displaySize ?? 1)) * STAR_SIZE_SCALE,
      text: members.length > 1 ? getSharedName(members.map(({ displayName }) => displayName)) : star.displayName,
      note: star.displayNote,
      size: getNameSize(star.displayLabelSize ?? star.displaySize) - (isMinor ? 0.75 : 0),
      color: interpolateHexColor(NAME_COLOR, normalizeHexColor(star.displayColor, '#cccccc'), COLOR_SHARE),
      alpha: isMinor ? 0.62 : 0.9,
      growth: 0.15,
      isMinor
    };
  });
}
