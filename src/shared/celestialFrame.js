/**
 * @file The one definition of how sky directions map to scene axes.
 *
 * Every map, overlay and export goes through these helpers, so the frame can
 * never drift between modules.
 *
 *   +y  north celestial pole
 *   -x  RA 0h  (vernal equinox)
 *   +z  RA 6h
 *
 * The frame is right-handed, like the real sky: seen from the origin, right
 * ascension increases to the left, and seen from outside a globe it increases
 * to the right. It also matches THREE.SphereGeometry, so an equirectangular
 * picture with u = RA / 2π wraps straight onto a sphere.
 */

export const TAU = Math.PI * 2;

/** One parsec in light-years. */
export const LIGHT_YEARS_PER_PARSEC = 3.261563777;

/** J2000 direction of the north galactic pole and position angle of the north celestial pole (radians). */
const NGP_RA = 192.85948 * Math.PI / 180;
const NGP_DEC = 27.12825 * Math.PI / 180;
const NCP_GALACTIC_LONGITUDE = 122.93192 * Math.PI / 180;

export function wrapRightAscension(ra) {
  return ((ra % TAU) + TAU) % TAU;
}

/** Converts RA/Dec (radians) and a radius to plain scene coordinates. */
export function equatorialToCartesian(ra, dec, radius = 1) {
  const planar = radius * Math.cos(dec);
  return {
    x: -planar * Math.cos(ra),
    y: radius * Math.sin(dec),
    z: planar * Math.sin(ra)
  };
}

/** Inverse of equatorialToCartesian. RA is wrapped to [0, 2π). */
export function cartesianToEquatorial(x, y, z) {
  const radius = Math.hypot(x, y, z);
  if (!(radius > 0)) return { ra: 0, dec: 0, radius: 0 };
  return {
    ra: wrapRightAscension(Math.atan2(z, -x)),
    dec: Math.asin(Math.min(1, Math.max(-1, y / radius))),
    radius
  };
}

const NORTH_GALACTIC_POLE = Object.freeze(equatorialToCartesian(NGP_RA, NGP_DEC, 1));

/**
 * Signed height of a scene position above the galactic plane through the
 * origin, in the units of the position. Positive is galactic north.
 */
export function getGalacticHeight(position) {
  if (!position) return 0;
  const height =
    position.x * NORTH_GALACTIC_POLE.x +
    position.y * NORTH_GALACTIC_POLE.y +
    position.z * NORTH_GALACTIC_POLE.z;
  return Number.isFinite(height) ? height : 0;
}

/** Converts equatorial J2000 coordinates to galactic longitude and latitude (radians). */
export function equatorialToGalactic(ra, dec) {
  const deltaRa = ra - NGP_RA;
  const sinB = Math.sin(dec) * Math.sin(NGP_DEC) + Math.cos(dec) * Math.cos(NGP_DEC) * Math.cos(deltaRa);
  const y = Math.cos(dec) * Math.sin(deltaRa);
  const x = Math.sin(dec) * Math.cos(NGP_DEC) - Math.cos(dec) * Math.sin(NGP_DEC) * Math.cos(deltaRa);
  return {
    l: wrapRightAscension(NCP_GALACTIC_LONGITUDE - Math.atan2(y, x)),
    b: Math.asin(Math.min(1, Math.max(-1, sinB)))
  };
}
