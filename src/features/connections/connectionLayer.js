/**
 * @file Draws connections: short ones are thick and bright, long ones thin and faint.
 */
import { SegmentBuffer } from '../../render/layers/lineLayer.js';
import { getSkyArc, getTextTurn, pushSkyPath, uvToFlatPosition } from '../../render/layers/skyPaths.js';
import { interpolateHexColor, hexToUnitRgb } from '../../shared/colorParsing.js';
import { GLOBE_RADIUS } from '../../shared/constants.js';
import { EQUIRECT_HEIGHT, spherePositionToUv } from '../../shared/uvUtils.js';
import { hashString, mixHash } from '../../shared/hashUtils.js';

const MIN_WIDTH = 0.8;
const LONGEST_ALPHA = 0.35;
const LABEL_SIZE = 10;
/** Mixed into the color of a line for the number on it, which should be quieter than the line. */
const LABEL_COLOR = '#9aa7c2';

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

/** Returns the line segments and the distance labels for one map. */
export function buildConnectionLayer(pairs, mapType, { width = 2, labelSize = 1 } = {}) {
  const segments = new SegmentBuffer(pairs.length * 4 + 16);
  const labels = [];
  const { shortest, range } = getDistanceBounds(pairs);

  pairs.forEach(({ starA, starB, distance, pairKey }) => {
    const length = range > 0 ? (distance - shortest) / range : 0;
    const alpha = 1 + (LONGEST_ALPHA - 1) * length;
    const style = {
      color: hexToUnitRgb(starA.displayColor, '#ffffff'),
      colorEnd: hexToUnitRgb(starB.displayColor, '#ffffff'),
      width: Math.max(MIN_WIDTH, width + (1 - width) * length),
      alpha
    };

    let middle;
    let span;
    let turn;
    if (mapType === 'TrueCoordinates') {
      segments.push(starA.truePosition, starB.truePosition, style);
      middle = starA.truePosition.clone().lerp(starB.truePosition, 0.5);
      span = distance;
    } else {
      const arc = getSkyArc(starA.spherePosition, starB.spherePosition);
      const half = Math.floor(arc.length / 2);
      const mid = { r: 0, g: 0, b: 0 };
      ['r', 'g', 'b'].forEach(channel => { mid[channel] = (style.color[channel] + style.colorEnd[channel]) / 2; });
      pushSkyPath(segments, arc.slice(0, half + 1), mapType, { ...style, colorEnd: mid });
      pushSkyPath(segments, arc.slice(half), mapType, { ...style, color: mid });
      middle = mapType === 'Globe' ? arc[half] : uvToFlatPosition(spherePositionToUv(arc[half]));
      turn = getTextTurn(arc[Math.max(0, half - 1)], arc[half + 1] ?? arc[half], mapType);
      span = starA.spherePosition.distanceTo(starB.spherePosition) * (mapType === 'Globe' ? 1 : EQUIRECT_HEIGHT / (Math.PI * GLOBE_RADIUS));
    }

    labels.push({
      x: middle.x,
      y: middle.y,
      z: middle.z,
      centered: true,
      raise: LABEL_SIZE * labelSize * 0.75,
      span,
      turn,
      key: `connection ${pairKey}`,
      text: formatConnectionDistance(distance),
      size: LABEL_SIZE * labelSize,
      color: interpolateHexColor(LABEL_COLOR, interpolateHexColor(starA.displayColor, starB.displayColor, 0.5), 0.4),
      alpha: 0.5 + 0.35 * alpha,
      growth: 0.15,
      distance
    });
  });

  // The closest pairs are the ones people look for first.
  labels.sort((left, right) => left.distance - right.distance);
  return { segments, labels };
}
