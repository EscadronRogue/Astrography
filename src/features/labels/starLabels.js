/**
 * @file Star names for the maps, most important first.
 */
import { SHARED_NAME_DISTANCE, TEXT_STYLES, getNameSize, getTextColor } from '../../render/mapStyle.js';
import { getStarId, getStarSystemName, isSolStar } from '../../shared/starUtils.js';
import { getDrawingMagnitude } from '../../shared/stellarClassUtils.js';

/** "61 Cygni" and "B" */
const COMPONENT = /^(.*\S)\s+([A-F])[a-f]?\d?$/;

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

/** Puts stars of one system together that are too close to tell apart, so they share one name instead of fighting for a place. */
function groupStars(stars) {
  const groups = [];
  const bySystem = new Map();
  stars.forEach(star => {
    const system = getStarSystemName(star);
    if (!bySystem.has(system)) bySystem.set(system, []);
    const group = bySystem.get(system).find(members => (
      star.truePosition.distanceTo(members[0].truePosition) <= SHARED_NAME_DISTANCE &&
      getSharedName([...members, star].map(({ displayName }) => displayName))
    ));
    if (group) {
      group.push(star);
      return;
    }
    const added = [star];
    bySystem.get(system).push(added);
    groups.push(added);
  });
  return groups;
}

/** Names of stars, the same for every map. Each map adds where they go. */
export function getStarNames(stars) {
  const ranked = stars
    .filter(star => star.displayName)
    .map(star => ({ star, rank: getLabelRank(star) }))
    .sort((left, right) => left.rank - right.rank)
    .map(({ star }) => star);

  return groupStars(ranked).map(members => {
    const [star] = members;
    return {
      ...(isCatalogueNumber(star.displayName) ? TEXT_STYLES.minorStar : TEXT_STYLES.star),
      star,
      stars: members,
      key: getStarId(star),
      radius: Math.max(...members.map(member => member.displaySize ?? 1)),
      text: members.length > 1 ? getSharedName(members.map(({ displayName }) => displayName)) : star.displayName,
      note: star.displayNote,
      size: getNameSize(star.displayLabelSize ?? star.displaySize),
      color: getTextColor(star.displayColor)
    };
  });
}
