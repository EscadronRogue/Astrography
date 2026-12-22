import { radToSphere } from './geometryUtils.js';
import { SOL_STAR_NAME } from './constants.js';

export function getStarId(star) {
  return (
    star.starId ||
    star.Common_name_of_the_star ||
    star.Common_name_of_the_star_system ||
    `${star.RA_in_radian}_${star.DEC_in_radian}`
  );
}

export function isSolStar(star) {
  if (!star) return false;
  return (
    star.Common_name_of_the_star === SOL_STAR_NAME ||
    star.Common_name_of_the_star_system === SOL_STAR_NAME ||
    getStarId(star) === SOL_STAR_NAME
  );
}

/** Direction of a star on the sky, as seen from the current viewpoint. */
export function getStarCoordinates(star) {
  return star.apparentCoordinates ?? { ra: star.RA_in_radian ?? 0, dec: star.DEC_in_radian ?? 0 };
}

/** Name of the system a star belongs to. Single stars are their own system. */
export function getStarSystemName(star) {
  return star.Common_name_of_the_star_system || star.Common_name_of_the_star || getStarId(star);
}

/** Position of a star in light-years around the Sun, on the base plane of the maps. */
export const getPositionFromSun = ({ RA_in_radian: ra = 0, DEC_in_radian: dec = 0, distance }) => (
  radToSphere(ra, dec, Number.isFinite(distance) ? distance : 0)
);
