/**
 * @file Decides which stars are connected.
 */
import { computeKNearestPairs, createPairKey, pickMainStars } from './connectionSpatialIndex.js';

export { computeKNearestPairs };

const NEIGHBOR_OFFSETS = [-1, 0, 1].flatMap(dx => [-1, 0, 1].flatMap(dy => [-1, 0, 1].map(dz => [dx, dy, dz])));

/** Components of one system share a position in the catalogue, so one line per system is enough. */
export function getPositionKey({ truePosition: { x, y, z } }) {
  return `${x.toFixed(6)},${y.toFixed(6)},${z.toFixed(6)}`;
}

/** Connects all systems that are at most `maxDistance` light-years apart. */
export function computeConnectionPairs(stars, maxDistance) {
  if (!Array.isArray(stars) || stars.length < 2 || !(maxDistance > 0)) return [];

  const mainStars = pickMainStars(stars.filter(star => star.truePosition), getPositionKey);
  const buckets = new Map();
  const toCell = value => Math.floor(value / maxDistance);
  const entries = mainStars.map((star, index) => {
    const { x, y, z } = star.truePosition;
    const entry = { star, index, x, y, z, cell: [toCell(x), toCell(y), toCell(z)] };
    const key = entry.cell.join(',');
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(entry);
    return entry;
  });

  const pairs = [];
  entries.forEach(entry => {
    NEIGHBOR_OFFSETS.forEach(([dx, dy, dz]) => {
      buckets.get(`${entry.cell[0] + dx},${entry.cell[1] + dy},${entry.cell[2] + dz}`)?.forEach(other => {
        if (other.index <= entry.index) return;
        const distance = Math.hypot(entry.x - other.x, entry.y - other.y, entry.z - other.z);
        if (distance > maxDistance) return;
        pairs.push({
          starA: entry.star,
          starB: other.star,
          distance,
          pairKey: createPairKey(entry.star, other.star)
        });
      });
    });
  });

  pairs.sort((left, right) => left.pairKey.localeCompare(right.pairKey));
  return pairs;
}
