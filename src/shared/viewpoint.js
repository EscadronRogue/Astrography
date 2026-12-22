/**
 * @file Viewpoint state and coordinate transforms.
 *
 * Holds the current viewpoint star (null = Sol / default) and exposes
 * pure functions that convert heliocentric star data into
 * viewpoint-relative positions, apparent RA/DEC, and distances.
 *
 * The viewpoint only shifts the origin. How the axes lie is set by setBase() in celestialFrame.js.
 */

import * as THREE from '../vendor/three.js';
import { cartesianToEquatorial, getBase, LIGHT_YEARS_PER_PARSEC } from './celestialFrame.js';
import { getTime } from './starMotion.js';
import { getStarId, isSolStar } from './starUtils.js';

/* ------------------------------------------------------------------ */
/*  State                                                              */
/* ------------------------------------------------------------------ */

let _viewpointStar = null;          // null → Sol (origin)
let _viewpointHelioPosition = null; // THREE.Vector3 — heliocentric pos of viewpoint star

/**
 * Set the current viewpoint star.
 * Pass `null` to reset to Sol (default heliocentric view).
 * @param {Object|null} star - A star record with `helioPosition` already set,
 *                              or null to reset to Sol.
 */
export function setViewpointStar(star) {
  if (star === null || star === undefined || isSolStar(star)) {
    _viewpointStar = null;
    _viewpointHelioPosition = null;
    return;
  }
  _viewpointStar = star;
  _viewpointHelioPosition = star.helioPosition
    ? star.helioPosition.clone()
    : new THREE.Vector3(0, 0, 0);
}

/** Has to be called after the positions of the stars were calculated again. */
export const refreshViewpoint = () => setViewpointStar(_viewpointStar);

/**
 * @returns {boolean} True when the viewpoint is Sol (default).
 */
export function isDefaultViewpoint() {
  return _viewpointStar === null;
}

/**
 * @returns {string|null} The starId of the current viewpoint star, or null for Sol.
 */
export function getViewpointStarId() {
  return _viewpointStar ? getStarId(_viewpointStar) : null;
}

/** Changes with everything that decides where things are on the maps: the viewpoint, the base plane and the shown year. */
export const getFrameKey = () => `${getBase()}|${getViewpointStarId() ?? ''}|${getTime()}`;

/** Position of the viewpoint as seen from the Sun (new vector). */
export function getViewpointPosition() {
  return _viewpointHelioPosition?.clone() ?? new THREE.Vector3();
}

/* ------------------------------------------------------------------ */
/*  Coordinate transforms                                              */
/* ------------------------------------------------------------------ */

const _tmpVec = new THREE.Vector3();

/**
 * Returns the star's 3D position relative to the current viewpoint.
 * When viewpoint is Sol this equals helioPosition.
 *
 * @param {Object} star - Star record with `helioPosition` (THREE.Vector3).
 * @returns {THREE.Vector3} New vector (safe to mutate).
 */
export function getViewpointRelativePosition(star) {
  if (!star.helioPosition) {
    return new THREE.Vector3(0, 0, 0);
  }
  if (_viewpointHelioPosition === null) {
    return star.helioPosition.clone();
  }
  return star.helioPosition.clone().sub(_viewpointHelioPosition);
}

/**
 * Returns the apparent RA and DEC (in radians) of a star as seen from
 * the current viewpoint.  Uses the same coordinate-frame orientation as
 * the heliocentric system — only the origin shifts.
 *
 * A star at the viewpoint itself has no direction and yields (0, 0).
 *
 * @param {Object} star - Star record with `helioPosition`.
 * @returns {{ ra: number, dec: number }} Radians.
 */
export function getApparentRaDec(star) {
  const rel = getViewpointRelativePosition(star);
  if (rel.lengthSq() < 1e-24) return { ra: 0, dec: 0 };
  const { ra, dec } = cartesianToEquatorial(rel.x, rel.y, rel.z);
  return { ra, dec };
}

/**
 * Apparent magnitude of a star as seen from the current viewpoint.
 * From Sol this is the catalogue value. From anywhere else it follows from the
 * absolute magnitude and the new distance; without an absolute magnitude the
 * answer is unknown.
 *
 * @param {Object} star
 * @returns {number|undefined}
 */
export function getApparentMagnitudeFromViewpoint(star) {
  if (_viewpointHelioPosition === null) return star.apparentMagnitude;
  if (!Number.isFinite(star.absoluteMagnitude)) return undefined;
  const parsecs = getDistanceFromViewpoint(star) / LIGHT_YEARS_PER_PARSEC;
  if (!(parsecs > 0)) return undefined;
  return star.absoluteMagnitude + 5 * Math.log10(parsecs / 10);
}

/**
 * Euclidean distance from the current viewpoint to the star.
 * When viewpoint is Sol this equals `star.distance`.
 *
 * @param {Object} star - Star record with `helioPosition`.
 * @returns {number} Distance in the same units as the coordinate system (light-years).
 */
export function getDistanceFromViewpoint(star) {
  if (_viewpointHelioPosition === null) {
    return star.distance ?? 0;
  }
  if (!star.helioPosition) return 0;
  return _tmpVec.copy(star.helioPosition).sub(_viewpointHelioPosition).length();
}
