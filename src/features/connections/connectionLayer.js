/**
 * @file Draws connections: short ones are thick and bright, long ones thin and faint. The jumps of a route are drawn in
 * the same way, but all alike.
 */
import { SegmentBuffer } from '../../render/layers/lineLayer.js';
import { TEXT_STYLES, getTextColor } from '../../render/mapStyle.js';
import { addPath, getPathLength, getPathMiddle } from '../../render/projections/paths.js';
import { interpolateHexColor, hexToUnitRgb } from '../../shared/colorParsing.js';
import { hashString, mixHash } from '../../shared/hashUtils.js';

const MIN_WIDTH = 0.8;
const LONGEST_ALPHA = 0.35;

function getDistanceBounds(pairs) {
  let shortest = Infinity;
  let longest = -Infinity;
  pairs.forEach(({ distance }) => {
    shortest = Math.min(shortest, distance);
    longest = Math.max(longest, distance);
  });
  return { shortest, range: longest - shortest };
}

export function formatConnectionDistance(distance) {
  return distance < 0.05 ? '<0.1 LY' : `${distance.toFixed(distance < 9.95 ? 1 : 0)} LY`;
}

/** Changes whenever the drawn lines would look different. */
export function getConnectionSignature(pairs, { width, labelSize, viewpoint }) {
  let hash = 2166136261;
  pairs.forEach(pair => {
    hash = mixHash(hash, hashString(pair.pairKey));
    hash = mixHash(hash, hashString(pair.starA.displayColor || ''));
    hash = mixHash(hash, hashString(pair.starB.displayColor || ''));
  });
  return `${pairs.length}:${hash}:${width}:${labelSize}:${viewpoint}`;
}

/** Returns the line segments and the distance labels for one map. With a `color` all lines look the same. */
export function buildConnectionLayer(pairs, projection, { width = 2, labelSize = 1, color = null } = {}) {
  const segments = new SegmentBuffer(pairs.length * 4 + 16);
  const labels = [];
  const { shortest, range } = getDistanceBounds(pairs);

  pairs.forEach(({ starA, starB, distance, pairKey }) => {
    const length = range > 0 && !color ? (distance - shortest) / range : 0;
    const alpha = 1 + (LONGEST_ALPHA - 1) * length;
    const points = projection.getLine(starA, starB);
    addPath(segments, projection, points, {
      color: hexToUnitRgb(color ?? starA.displayColor, '#ffffff'),
      colorEnd: hexToUnitRgb(color ?? starB.displayColor, '#ffffff'),
      width: Math.max(MIN_WIDTH, width + (1 - width) * length),
      alpha
    });
    const size = TEXT_STYLES.connection.size * labelSize;
    labels.push({
      ...TEXT_STYLES.connection,
      ...getPathMiddle(projection, points),
      centered: true,
      raise: size * 0.8,
      span: getPathLength(projection, points),
      key: `connection ${pairKey}`,
      text: formatConnectionDistance(distance),
      size,
      color: getTextColor(color ?? interpolateHexColor(starA.displayColor, starB.displayColor, 0.5)),
      alpha: TEXT_STYLES.connection.alpha * (0.5 + 0.5 * alpha)
    });
  });
  return { segments, labels };
}
