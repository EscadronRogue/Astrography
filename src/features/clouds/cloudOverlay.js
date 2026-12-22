/**
 * @file Shows a dust cloud either as lines between its stars or as a haze around them.
 */
import { lerp } from '../../shared/colorParsing.js';
import { PointIndex } from '../../shared/pointIndex.js';
import { getSkyArc, pushSkyPath } from '../../render/layers/skyPaths.js';

/** Every star is linked to this many of its nearest neighbours in the same cloud. */
const NEIGHBOUR_COUNT = 4;
const LINE_WIDTH = 1.5;
const LINE_ALPHA = 0.8;
const STRONGEST_ALPHA = 0.6;

/** Pairs of neighbouring stars, by distance in space. The pairs are the same on every map. */
export function getCloudPairs(stars) {
  const pairs = new Map();
  stars.forEach((star, index) => {
    stars
      .map((other, otherIndex) => ({ otherIndex, distance: star.truePosition.distanceTo(other.truePosition) }))
      .filter(({ otherIndex }) => otherIndex !== index)
      .sort((left, right) => left.distance - right.distance)
      .slice(0, NEIGHBOUR_COUNT)
      .forEach(({ otherIndex }) => {
        const low = Math.min(index, otherIndex);
        const high = Math.max(index, otherIndex);
        pairs.set(`${low}|${high}`, [stars[low], stars[high]]);
      });
  });
  return Array.from(pairs.values());
}

export function pushCloudLines(segments, cloud, stars, mapType) {
  const style = { color: cloud.rgb, width: LINE_WIDTH, alpha: LINE_ALPHA };
  getCloudPairs(stars).forEach(([starA, starB]) => {
    if (mapType === 'TrueCoordinates') segments.push(starA.truePosition, starB.truePosition, style);
    else pushSkyPath(segments, getSkyArc(starA.spherePosition, starB.spherePosition), mapType, style);
  });
}

/** Grid cells within `radius` light-years of a cloud's stars, paler and fainter farther away. */
export function getCloudCells(cells, cloud, radius) {
  const starIndex = new PointIndex(cloud.stars.map(star => star.truePosition), radius);
  const result = [];
  cells.forEach(({ x, y, z }) => {
    const nearest = Math.min(Infinity, ...starIndex.getDistancesWithin(x, y, z, radius));
    if (!Number.isFinite(nearest)) return;
    const fade = nearest / radius;
    result.push({
      x,
      y,
      z,
      color: {
        r: lerp(cloud.rgb.r, 1, fade * 0.3),
        g: lerp(cloud.rgb.g, 1, fade * 0.3),
        b: lerp(cloud.rgb.b, 1, fade * 0.3)
      },
      alpha: STRONGEST_ALPHA * (1 - fade)
    });
  });
  return result;
}
