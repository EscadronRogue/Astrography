/**
 * @file Where stars are in other years. Every star goes on in a straight line at the speed that was measured, which is
 * right for tens of thousands of years. Its record always describes the year that the maps show.
 *
 * `motion` of a star is what was measured: [east, north, away], the first two on the sky in thousandths of an arcsecond
 * per year, and the last one in kilometers per second. Without the last one, the star is only known to move sideways.
 */
import { cartesianToDirection, directionToCartesian } from './celestialFrame.js';

const RADIANS_PER_MAS = Math.PI / 180 / 3600 / 1000;
const LIGHT_SPEED = 299792.458;

let time = 0;

/** Years from now that the maps show. Whatever is kept from one drawing to the next has to forget it when this changes. */
export const getTime = () => time;

/** Returns whether that is a change. All stars have to be moved again then. */
export function setTime(years) {
  if (years === time) return false;
  time = years;
  return true;
}

/** What the catalogue says, which never changes. */
function getToday(star) {
  star.today ??= Object.freeze({
    ra: star.RA_in_radian, dec: star.DEC_in_radian, distance: star.distance, magnitude: star.apparentMagnitude, parallax: star.parallaxMas
  });
  return star.today;
}

/** Whether it is known where a star is in the shown year. */
export const hasPlace = star => time === 0 || Boolean(star.motion) || getToday(star).distance === 0;

/** Speed of a star past the Sun as { sideways, away } in kilometers per second. `away` is null if it was not measured. */
export function getSpeed(star) {
  if (!star.motion) return null;
  const [east, north, away = null] = star.motion;
  return { sideways: Math.hypot(east, north) * RADIANS_PER_MAS * getToday(star).distance * LIGHT_SPEED, away };
}

/** Where a star is after some years, seen from the Sun of that time, as { ra, dec, distance }. */
export function getPlaceAt(star, years) {
  const today = getToday(star);
  const { ra, dec, distance } = today;
  if (!years || !star.motion || !(distance > 0)) return today;
  const [east, north, away = 0] = star.motion;
  const [toEast, toNorth] = [east, north].map(angle => angle * RADIANS_PER_MAS * distance * years);
  const outward = distance + (away ?? 0) / LIGHT_SPEED * years;
  const direction = directionToCartesian(ra, dec);
  const place = cartesianToDirection(
    direction.x * outward + Math.sin(ra) * toEast + Math.sin(dec) * Math.cos(ra) * toNorth,
    direction.y * outward + Math.cos(dec) * toNorth,
    direction.z * outward + Math.cos(ra) * toEast - Math.sin(dec) * Math.sin(ra) * toNorth
  );
  return { ra: place.longitude, dec: place.latitude, distance: place.radius };
}

/** Brings the record of a star to the shown year: its place, and how bright it looks. */
export function moveStar(star) {
  const today = getToday(star);
  const { ra, dec, distance } = getPlaceAt(star, time);
  star.RA_in_radian = ra;
  star.DEC_in_radian = dec;
  star.distance = distance;
  const nearness = distance > 0 ? today.distance / distance : 1;
  if (Number.isFinite(today.magnitude)) star.apparentMagnitude = today.magnitude - 5 * Math.log10(nearness);
  if (Number.isFinite(today.parallax)) star.parallaxMas = today.parallax * nearness;
}

/** "in 20,000 years", "5,000 years ago" or "today" */
export function formatTime(years) {
  if (!years) return 'today';
  const text = `${Math.abs(years).toLocaleString('en')} years`;
  return years > 0 ? `in ${text}` : `${text} ago`;
}
