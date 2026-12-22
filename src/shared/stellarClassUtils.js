/**
 * @file Shared utilities for stellar class extraction and classification.
 * Eliminates duplicate stellar class parsing from sizeFilter.js, colorFilter.js,
 * stellarClassFilter.js, and connectionsFilter.js.
 */
import { STELLAR_CLASS_SET } from './constants.js';

const UNKNOWN_CLASS_TOKENS = new Set(['', '~', '?', 'UNKNOWN', 'N/A', 'NA', 'NONE', 'NULL']);
const STANDARD_CLASS_PATTERN = /[OBAFGKMLTY]/i;

/**
 * SIMBAD appends a quality grade A (best) to E (worst) to its spectral types, as
 * in "G5 D". It says nothing about the star, and must not be read as a class:
 * "D" would turn ordinary stars into white dwarfs.
 */
const SIMBAD_QUALITY_GRADE = /\s+[A-E]$/i;

function normalizeStellarClass(value) {
  return typeof value === 'string' ? value.trim().replace(SIMBAD_QUALITY_GRADE, '').trim() : '';
}

/**
 * Metallic-line stars carry separate types for the calcium K line (k), the
 * hydrogen lines (h) and the metal lines (m), as in "kA5hF0mF2". The hydrogen
 * type follows the temperature, so it is the one to use.
 */
function extractMetallicLineClass(rawValue) {
  const match = rawValue.match(/^k.*?h\(?e?([OBAFGKM])/) || rawValue.match(/^k([OBAFGKM])/);
  return match ? match[1] : null;
}

function extractSubdwarfOrDwarfClass(rawValue) {
  const match = rawValue.match(/^(?:d\/sd|sd|esd|usd|d)([OBAFGKMLTY])/);
  return match ? match[1].toUpperCase() : null;
}

function isWhiteDwarfClass(rawValue) {
  return /^D(?!\/SD)/.test(rawValue);
}

/**
 * Extracts the primary spectral class letter from a star's stellarClass field.
 * Returns 'Other' for unrecognized or missing classes.
 * Supports common white dwarf and subdwarf notations found in the dataset.
 * @param {Object} star - Star object with optional stellarClass property.
 * @returns {string} Single uppercase letter (O, B, A, D, F, G, K, M, L, T, Y) or 'Other'.
 */
export function getPrimaryClass(star) {
  const rawValue = normalizeStellarClass(star?.stellarClass);
  if (!rawValue) return 'Other';

  const normalizedUpper = rawValue.toUpperCase();
  if (UNKNOWN_CLASS_TOKENS.has(normalizedUpper)) return 'Other';

  const dwarfOrSubdwarfClass = extractSubdwarfOrDwarfClass(rawValue);
  if (dwarfOrSubdwarfClass) return dwarfOrSubdwarfClass;

  const metallicLineClass = extractMetallicLineClass(rawValue);
  if (metallicLineClass) return metallicLineClass;

  if (isWhiteDwarfClass(rawValue)) return 'D';

  const standardClassMatch = normalizedUpper.match(STANDARD_CLASS_PATTERN);
  if (standardClassMatch) {
    const candidate = standardClassMatch[0].toUpperCase();
    return STELLAR_CLASS_SET.has(candidate) ? candidate : 'Other';
  }

  return 'Other';
}

/** Spectral class matching the type the source gives in words, for stars without a class. */
const CLASS_BY_SOURCE_TYPE = Object.freeze({
  'Blue-white star': 'B',
  'White-Blue star': 'A',
  'White dwarf': 'D',
  'Yellow-White star': 'F',
  'Yellow star': 'G',
  'Orange star': 'K',
  'Red dwarf': 'M',
  'Cool subdwarf': 'M',
  'Brown dwarf': 'L',
  'Sub-brown dwarf': 'Y'
});

/**
 * Class to draw a star with: its spectral class or, without one, the class that
 * matches the source's description ("Red dwarf"). 'Other' if nothing is known.
 */
export function getAppearanceClass(star) {
  const primaryClass = getPrimaryClass(star);
  return primaryClass === 'Other' ? CLASS_BY_SOURCE_TYPE[star?.sourceType] ?? 'Other' : primaryClass;
}

/** Classes from most to least luminous. White dwarfs are faint remnants, so they rank after ordinary stars. */
const LUMINOSITY_ORDER = ['O', 'B', 'A', 'F', 'G', 'K', 'M', 'D', 'L', 'T', 'Y', 'Other'];

/** True if `star` outshines `other` and should represent their shared system. */
export function isMoreProminentStar(star, other) {
  const rank = LUMINOSITY_ORDER.indexOf(getAppearanceClass(star));
  const otherRank = LUMINOSITY_ORDER.indexOf(getAppearanceClass(other));
  if (rank !== otherRank) return rank < otherRank;
  return (star.absoluteMagnitude ?? 99) < (other.absoluteMagnitude ?? 99);
}

/** Median absolute magnitude of each class in this catalogue. */
const TYPICAL_ABSOLUTE_MAGNITUDE = Object.freeze({
  O: -4, B: -0.1, A: 1.7, F: 3.3, G: 4.9, K: 7.1, M: 11.3, D: 13.6, L: 19, T: 20, Y: 26, Other: 12
});

/**
 * Absolute magnitude used to draw a star. When the catalogue has none, a typical
 * value for its class stands in, so a faint dwarf is not drawn as the brightest
 * star on the map. Never show this as a measurement.
 */
export function getDrawingMagnitude(star) {
  return Number.isFinite(star?.absoluteMagnitude)
    ? star.absoluteMagnitude
    : TYPICAL_ABSOLUTE_MAGNITUDE[getAppearanceClass(star)];
}

/**
 * Groups an array of stars by their primary spectral class.
 * @param {Array} stars - Array of star objects.
 * @returns {Object<string, Array>} Map from class letter (or 'Other') to array of stars.
 */
export function groupStarsByClass(stars) {
  const classMap = {};
  stars.forEach(star => {
    const cls = getPrimaryClass(star);
    if (!classMap[cls]) classMap[cls] = [];
    classMap[cls].push(star);
  });
  return classMap;
}
