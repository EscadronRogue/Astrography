/**
 * @file The 3D map: stars where they really are, in light-years around the viewpoint.
 */
import { directionToCartesian, equatorialToCartesian } from '../../shared/celestialFrame.js';
import { TurningCamera } from '../cameras/turningCamera.js';
import { SpaceText } from '../text/mapText.js';

export const SPACE = Object.freeze({
  name: 'space',
  isSky: false,
  unitsPerPathUnit: 1,
  getStarPosition: star => star.truePosition,
  /** Position of something in space on this map. */
  getPlace: position => position,
  getLine: ({ truePosition: a }, { truePosition: b }) => [a, a.clone().lerp(b, 0.5), b],
  getSkyPoint: equatorialToCartesian,
  getMapPoint: directionToCartesian,
  toScene: point => point,
  addSegment: (segments, a, b, style) => segments.push(a, b, style),
  createCamera: options => new TurningCamera({ ...options, contentRadius: 20 }),
  createText: uniforms => new SpaceText(uniforms)
});
