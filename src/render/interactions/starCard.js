/**
 * @file What the card of a star says: first what it is, then what is known about it, the rest under "More".
 */
import { getPlaceOfStar } from '../../features/places/placeData.js';
import { formatVolume, getTerritory } from '../../features/territories/territoryData.js';
import { LIGHT_YEARS_PER_PARSEC } from '../../shared/celestialFrame.js';
import { STELLAR_CLASS_NAMES } from '../../shared/constants.js';
import { getPlaceAt, getSpeed, getTime } from '../../shared/starMotion.js';
import { getStarSystemName, isSolStar } from '../../shared/starUtils.js';
import { getAppearanceClass } from '../../shared/stellarClassUtils.js';
import { getApparentMagnitudeFromViewpoint, isDefaultViewpoint } from '../../shared/viewpoint.js';

/** Relative difference above which parallax and listed distance contradict each other. */
const PARALLAX_TOLERANCE = 0.1;
const SUN_ABSOLUTE_MAGNITUDE = 4.85;

const format = (value, digits, unit = '') => (Number.isFinite(value) ? `${value.toFixed(digits)}${unit}`.replace('-', '−') : null);

/** "2.06 × Sun", or "1/2,400 × Sun" for what would be a long row of zeros. */
export function formatRatio(value, of = 'Sun', digits = 3) {
  if (!Number.isFinite(value) || value <= 0) return null;
  const round = (number, count) => number.toLocaleString('en', { maximumSignificantDigits: count });
  return value >= 0.01 ? `${round(value, digits)} × ${of}` : `1/${round(1 / value, 2)} × ${of}`;
}

export function formatRightAscension(radians) {
  const totalMinutes = radians * 12 / Math.PI * 60;
  const rounded = Math.round(totalMinutes * 10) / 10 % 1440;
  const hours = Math.floor(rounded / 60);
  return `${hours}h ${(rounded - hours * 60).toFixed(1).padStart(4, '0')}m`;
}

export function formatDeclination(radians) {
  const totalMinutes = Math.round(Math.abs(radians) * 180 / Math.PI * 60);
  const degrees = Math.floor(totalMinutes / 60);
  return `${radians < 0 && totalMinutes > 0 ? '−' : '+'}${degrees}° ${String(totalMinutes % 60).padStart(2, '0')}′`;
}

/** "White, A0mA1 Va" */
function describeKind(star) {
  if (!star.stellarClass) return star.sourceType || 'Class unknown';
  return `${STELLAR_CLASS_NAMES[getAppearanceClass(star)].replace(/dwarfs$/, 'dwarf')}, ${star.stellarClass}`;
}

export function getSafeLink(url) {
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Rows of { label, term, text, note }. Those without a `text` are unknown. */
export function getMainRows(star) {
  const atSun = isDefaultViewpoint();
  const isSun = isSolStar(star);
  const cell = getTerritory(star);
  const radius = formatRatio(star.radiusSolar);
  return [
    ...(atSun ? [] : [{ label: 'From here', text: format(star.viewpointDistance, 2, ' LY') }]),
    ...(isSun ? [] : [{
      label: atSun ? 'Distance' : 'From the Sun', text: format(star.distance, 2, ' LY'),
      note: getTime() ? `${format(getPlaceAt(star, 0).distance, 2, ' LY')} today` : null
    }]),
    { label: 'Brightness', term: 'brightness', text: formatRatio(10 ** (0.4 * (SUN_ABSOLUTE_MAGNITUDE - star.absoluteMagnitude))) },
    { label: 'Mass', text: formatRatio(star.massSolar) },
    { label: 'Radius', text: radius && star.radiusEstimated ? `≈ ${radius}` : radius },
    ...(cell ? [{ label: 'Cell', term: 'cell', text: formatVolume(cell.volume), note: cell.size ? formatRatio(cell.size, 'average', 2) : null }] : [])
  ];
}

/** In space where that is known, or else only across the sky. */
function describeSpeed(star) {
  const speed = getSpeed(star);
  const row = { label: 'Speed', term: 'speed', text: null };
  if (!speed) return row;
  const { sideways, away } = speed;
  if (away === null) return { ...row, text: `at least ${format(sideways, 0, ' km/s')}`, note: 'Toward or away is unknown' };
  return { ...row, text: format(Math.hypot(sideways, away), 0, ' km/s'), note: away < 0 ? 'Coming closer' : 'Moving away' };
}

export function getMoreRows(star) {
  const isSun = isSolStar(star);
  const place = getPlaceOfStar(star);
  return [
    ...(place ? [{ label: 'Place', term: 'place', text: place.name }] : []),
    ...(isSun ? [] : [{ label: 'Constellation', text: star.constellation || null, note: getTime() ? 'today' : null }, describeSpeed(star)]),
    { label: 'Magnitude', term: 'magnitude', text: format(getApparentMagnitudeFromViewpoint(star), 2) },
    { label: 'Absolute magnitude', term: 'absolute-magnitude', text: format(star.absoluteMagnitude, 2) },
    ...(isSun ? [] : [
      { label: 'Right ascension', term: 'right-ascension', text: formatRightAscension(star.RA_in_radian) },
      { label: 'Declination', term: 'declination', text: formatDeclination(star.DEC_in_radian) },
      { label: 'Parallax', term: 'parallax', text: format(star.parallaxMas, 1, ' mas') }
    ])
  ];
}

/** Says when the catalogue contradicts itself. */
export function getWarning(star) {
  if (!(star.parallaxMas > 0) || !(star.distance > 0)) return null;
  const parallaxDistance = 1000 / star.parallaxMas * LIGHT_YEARS_PER_PARSEC;
  if (Math.abs(parallaxDistance / star.distance - 1) <= PARALLAX_TOLERANCE) return null;
  return `The parallax means ${parallaxDistance.toFixed(1)} LY. One of the two is wrong in the catalogue.`;
}

/** The card of a star, see MapCard.show(). While it is only pointed at, there is nothing to click. */
export function getStarCard(star, isOpen) {
  return {
    title: star.Common_name_of_the_star || getStarSystemName(star),
    color: star.displayColor,
    kind: describeKind(star),
    rows: getMainRows(star),
    more: isOpen ? getMoreRows(star) : [],
    warning: isOpen ? getWarning(star) : null,
    link: isOpen ? getSafeLink(star.Catalog_link) : null
  };
}
