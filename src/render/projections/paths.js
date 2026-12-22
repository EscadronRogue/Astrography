/**
 * @file Draws lines and measures them, the same way for every projection.
 *
 * A path is a list of points as getLine() and getSkyPoint() of a projection return them.
 */
import { lerp } from '../../shared/colorParsing.js';

const mixColor = (from, to, share) => ({
  r: lerp(from.r, to.r, share),
  g: lerp(from.g, to.g, share),
  b: lerp(from.b, to.b, share)
});

/** Adds a path to a SegmentBuffer. Its color runs from `color` to `colorEnd`. */
export function addPath(segments, projection, points, style) {
  const { color, colorEnd = color } = style;
  const last = points.length - 1;
  for (let index = 1; index <= last; index += 1) {
    projection.addSegment(segments, points[index - 1], points[index], {
      ...style,
      color: mixColor(color, colorEnd, (index - 1) / last),
      colorEnd: mixColor(color, colorEnd, index / last)
    });
  }
}

/** Length of a path in scene units. */
export function getPathLength(projection, points) {
  return points.slice(1).reduce((sum, { x, y, z }, index) => (
    sum + Math.hypot(x - points[index].x, y - points[index].y, z - points[index].z)
  ), 0) * projection.unitsPerPathUnit;
}

/** Where text about a path goes: the scene position of its middle and, where text lies on the ground, the angle it runs along. */
export function getPathMiddle(projection, points) {
  const middle = Math.floor(points.length / 2);
  const { x, y, z } = projection.toScene(points[middle]);
  return { x, y, z, turn: projection.getTurn?.(points[middle - 1], points[middle + 1]) };
}

/** Closed path given by a function from an angle (0 to 2π) to { ra, dec }. `radius` is its distance in space. */
export function getSkyCurve(projection, getDirection, radius, steps = 180) {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const { ra, dec } = getDirection((index / steps) * Math.PI * 2);
    return projection.getSkyPoint(ra, dec, radius);
  });
}
