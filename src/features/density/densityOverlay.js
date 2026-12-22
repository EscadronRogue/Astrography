/**
 * @file Marks the most crowded and the emptiest places between the stars.
 */
export const CROWDED_COLOR = Object.freeze({ r: 1, g: 0.32, b: 0.26 });
export const EMPTY_COLOR = Object.freeze({ r: 0.27, g: 0.5, b: 1 });

const FAINTEST_ALPHA = 0.12;
const STRONGEST_ALPHA = 0.5;

/**
 * Crowdedness of a place: every star within `radius` counts by how close it is.
 * The `ignored` closest stars do not count.
 */
export function getDensity(cell, starIndex, radius, ignored = 0) {
  const distances = starIndex.getDistancesWithin(cell.x, cell.y, cell.z, radius);
  if (ignored > 0) distances.sort((left, right) => left - right).splice(0, ignored);
  return distances.reduce((sum, distance) => sum + 1 - distance / radius, 0);
}

/** Position of a value between a threshold (0) and the extreme value (1). */
function getStrength(value, threshold, extreme) {
  return threshold === extreme ? 1 : (value - threshold) / (extreme - threshold);
}

/** Returns the cells to draw as { x, y, z, color, alpha }. */
export function getDensityCells(cells, starIndex, { radius, ignored, topPercent, bottomPercent }) {
  if (!cells.length) return [];
  const densities = cells.map(cell => getDensity(cell, starIndex, radius, ignored));
  const sorted = Float64Array.from(densities).sort();
  const lastIndex = sorted.length - 1;
  const lowThreshold = sorted[Math.min(lastIndex, Math.floor(sorted.length * bottomPercent / 100))];
  const highThreshold = sorted[Math.max(0, Math.min(lastIndex, Math.floor(sorted.length * (1 - topPercent / 100))))];
  const lowest = sorted[0];
  const highest = sorted[lastIndex];
  if (lowest === highest) return [];

  const result = [];
  cells.forEach((cell, index) => {
    const density = densities[index];
    const isCrowded = density >= highThreshold;
    if (!isCrowded && density > lowThreshold) return;
    const strength = isCrowded
      ? getStrength(density, highThreshold, highest)
      : getStrength(density, lowThreshold, lowest);
    result.push({
      x: cell.x,
      y: cell.y,
      z: cell.z,
      color: isCrowded ? CROWDED_COLOR : EMPTY_COLOR,
      alpha: FAINTEST_ALPHA + (STRONGEST_ALPHA - FAINTEST_ALPHA) * strength
    });
  });
  return result;
}
