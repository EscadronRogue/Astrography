/**
 * @file The one definition of how sky directions map to scene axes.
 *
 * Every map, overlay and export goes through these helpers, so the frame can
 * never drift between modules.
 *
 * The maps lie on a base plane that the user chooses: the equator, the galaxy, or the ecliptic. There are two kinds of
 * directions. Data of the catalogue has right ascension and declination, { ra, dec }. Pictures of the sky, grids and
 * the pointer count along the base plane, { longitude, latitude }. On the equator both are the same.
 *
 *   +y  north pole of the base plane
 *   -x  longitude 0 (the vernal equinox, or the center of the galaxy)
 *   +z  longitude 90°
 *
 * The frame is right-handed, like the real sky: seen from the origin, longitudes
 * increase to the left, and seen from outside a globe they increase
 * to the right. It also matches THREE.SphereGeometry, so an equirectangular
 * picture with u = longitude / 2π wraps straight onto a sphere.
 */
import { eclipticToEquatorial, galacticToEquatorial } from './planeDefinitions.js';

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

/** Converts a direction along the base plane (radians) and a radius to plain scene coordinates. */
export function directionToCartesian(longitude, latitude, radius = 1) {
  const planar = radius * Math.cos(latitude);
  return {
    x: -planar * Math.cos(longitude),
    y: radius * Math.sin(latitude),
    z: planar * Math.sin(longitude)
  };
}

/** Inverse of directionToCartesian. The longitude is wrapped to [0, 2π). */
export function cartesianToDirection(x, y, z) {
  const radius = Math.hypot(x, y, z);
  if (!(radius > 0)) return { longitude: 0, latitude: 0, radius: 0 };
  return {
    longitude: wrapRightAscension(Math.atan2(z, -x)),
    latitude: Math.asin(Math.min(1, Math.max(-1, y / radius))),
    radius
  };
}

/** Axes of a base plane in the frame of the equator, from its pole and its longitude 0. */
function getAxes(pole, start) {
  const [p, o] = [pole, start].map(({ ra, dec }) => directionToCartesian(ra, dec));
  const side = { x: p.y * o.z - p.z * o.y, y: p.z * o.x - p.x * o.z, z: p.x * o.y - p.y * o.x };
  return Object.freeze([{ x: -o.x, y: -o.y, z: -o.z }, p, side]);
}

/** Planes that the maps can lie on: their axes, and what longitudes are counted in. */
const BASES = Object.freeze({
  equator: { axes: null, hasHours: true },
  galaxy: { axes: getAxes(galacticToEquatorial(0, Math.PI / 2), galacticToEquatorial(0, 0)), hasHours: false },
  ecliptic: { axes: getAxes({ ra: 1.5 * Math.PI, dec: Math.PI / 2 - eclipticToEquatorial(Math.PI / 2).dec }, { ra: 0, dec: 0 }), hasHours: false }
});

let base = 'equator';

/** Name of the base plane. Whatever is kept from one drawing to the next has to forget it when this changes. */
export const getBase = () => base;

/** Lays the maps on another plane. Returns whether that is a change. All positions have to be calculated again then. */
export function setBase(name) {
  if (!BASES[name] || name === base) return false;
  base = name;
  return true;
}

/** Turns a vector from the frame of the equator into that of the maps. */
export function fromEquatorFrame(vector) {
  const { axes } = BASES[base];
  if (!axes) return vector;
  const [x, y, z] = axes.map(axis => axis.x * vector.x + axis.y * vector.y + axis.z * vector.z);
  return { x, y, z };
}

/** The inverse of fromEquatorFrame(). */
export function toEquatorFrame({ x, y, z }) {
  const { axes } = BASES[base];
  if (!axes) return { x, y, z };
  const [a, b, c] = axes;
  return { x: a.x * x + b.x * y + c.x * z, y: a.y * x + b.y * y + c.y * z, z: a.z * x + b.z * y + c.z * z };
}

/** Converts RA/Dec (radians) and a radius to plain scene coordinates. */
export const equatorialToCartesian = (ra, dec, radius = 1) => fromEquatorFrame(directionToCartesian(ra, dec, radius));

/** Inverse of equatorialToCartesian. RA is wrapped to [0, 2π). */
export function cartesianToEquatorial(x, y, z) {
  const vector = toEquatorFrame({ x, y, z });
  const { longitude, latitude, radius } = cartesianToDirection(vector.x, vector.y, vector.z);
  return { ra: longitude, dec: latitude, radius };
}

/** Where a direction of the sky lies along the base plane. */
export function equatorialToDirection(ra, dec) {
  // Keeps the right ascension at the poles, where it would get lost otherwise.
  if (!BASES[base].axes) return { longitude: ra, latitude: dec };
  const { x, y, z } = equatorialToCartesian(ra, dec);
  return cartesianToDirection(x, y, z);
}

/** What stands at a longitude of the grid, in degrees: "6h" on the equator, "90°" on other planes. */
export function formatLongitude(degrees) {
  const full = ((degrees % 360) + 360) % 360;
  return BASES[base].hasHours ? `${full / 15}h` : `${full}°`;
}

/**
 * Signed height of a scene position above the galactic plane through the
 * origin, in the units of the position. Positive is galactic north.
 */
export function getGalacticHeight(position) {
  if (!position) return 0;
  const pole = equatorialToCartesian(NGP_RA, NGP_DEC);
  const height = position.x * pole.x + position.y * pole.y + position.z * pole.z;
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
