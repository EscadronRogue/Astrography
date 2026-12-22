/**
 * @file The globe: the sky as a ball, seen from outside.
 */
import * as THREE from '../../vendor/three.js';
import { cartesianToDirection, directionToCartesian, equatorialToCartesian } from '../../shared/celestialFrame.js';
import { GLOBE_RADIUS } from '../../shared/constants.js';
import { TurningCamera } from '../cameras/turningCamera.js';
import { GROUND_COLOR } from '../mapStyle.js';
import { getGlobeFrame, getUprightTurn } from '../text/labelGeometry.js';
import { SkyText } from '../text/mapText.js';
import { createGlobeSurface } from '../text/skyLayout.js';
import { getSkyArc } from './skyArc.js';

/** Just inside the globe's lines and stars, so the opaque ball never cuts them. */
const BALL_RADIUS = 99;
/** Between the ball and the lines. */
const PICTURE_RADIUS = 99.6;

function createBall(radius, material) {
  return new THREE.Mesh(new THREE.SphereGeometry(radius, 96, 64), material);
}

export const GLOBE = Object.freeze({
  name: 'globe',
  isSky: true,
  unitsPerPathUnit: 1,
  getStarPosition: star => star.spherePosition,
  getPlace: position => position.clone().setLength(GLOBE_RADIUS),
  getLine: getSkyArc,
  getSkyPoint: (ra, dec) => equatorialToCartesian(ra, dec, GLOBE_RADIUS),
  /** The same for a direction along the base plane. */
  getMapPoint: (longitude, latitude) => directionToCartesian(longitude, latitude, GLOBE_RADIUS),
  toScene: point => point,
  /** Where on the sky a point of the map is, along the base plane. */
  toDirection: ({ x, y, z }) => cartesianToDirection(x, y, z),
  addSegment: (segments, a, b, style) => segments.push(a, b, style),

  /** Angle from east at which text runs along a line. */
  getTurn(start, end) {
    const { east, north } = getGlobeFrame({ x: start.x + end.x, y: start.y + end.y, z: start.z + end.z });
    const along = direction => (
      (end.x - start.x) * direction.x + (end.y - start.y) * direction.y + (end.z - start.z) * direction.z
    );
    return getUprightTurn(Math.atan2(along(north), along(east)));
  },

  createCamera: options => new TurningCamera({ ...options, surfaceRadius: GLOBE_RADIUS, ballRadius: BALL_RADIUS }),
  createText: uniforms => new SkyText('globe', createGlobeSurface(GLOBE_RADIUS), uniforms),

  /** What lies below everything else, and on it the picture of the sky (see SkyOverlay). */
  createGround() {
    const ground = createBall(BALL_RADIUS, new THREE.MeshBasicMaterial({ color: GROUND_COLOR }));
    const picture = createBall(PICTURE_RADIUS, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    return { ground, picture };
  }
});
