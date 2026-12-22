/**
 * @file Marks the places that are far away from every star.
 */
export const ISOLATION_COLOR = Object.freeze({ r: 0.68, g: 0.5, b: 1 });

const FAINTEST_ALPHA = 0.12;
const STRONGEST_ALPHA = 0.5;

/**
 * Returns the cells whose nearest star, not counting the `ignored` closest
 * ones, is at least `minIsolation` light-years away.
 */
export function getIsolatedCells(cells, starIndex, { minIsolation, ignored }) {
  const isolated = [];
  let farthest = minIsolation;
  cells.forEach(({ x, y, z }) => {
    const distance = starIndex.getNearestDistance(x, y, z, ignored);
    if (distance < minIsolation || !Number.isFinite(distance)) return;
    farthest = Math.max(farthest, distance);
    isolated.push({ x, y, z, distance });
  });
  return isolated.map(({ x, y, z, distance }) => {
    const strength = farthest > minIsolation ? (distance - minIsolation) / (farthest - minIsolation) : 1;
    return { x, y, z, color: ISOLATION_COLOR, alpha: FAINTEST_ALPHA + (STRONGEST_ALPHA - FAINTEST_ALPHA) * strength };
  });
}
