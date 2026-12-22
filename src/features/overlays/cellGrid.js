/**
 * @file The regular grid on which density, isolation and dust clouds are sampled.
 */
import { CATALOGUE_COMPLETE_LIMIT_LY } from '../../shared/constants.js';

/**
 * Centers of all grid cells between two distances from the viewpoint. Places
 * closer than `reach` to the end of the catalogue are left out: they would look
 * empty only because stars around them are missing from the data.
 *
 * @param {Object} range
 * @param {number} [range.reach] - How far around a place stars matter to it.
 * @param {{x: number, y: number, z: number}} sunPosition - Relative to the viewpoint.
 */
export function createCellGrid({ minDistance, maxDistance, gridSize, reach = 0 }, sunPosition = { x: 0, y: 0, z: 0 }) {
  const steps = Math.ceil(maxDistance / gridSize);
  const cells = [];
  const toCenter = index => (index + 0.5) * gridSize;
  for (let ix = -steps; ix < steps; ix += 1) {
    for (let iy = -steps; iy < steps; iy += 1) {
      for (let iz = -steps; iz < steps; iz += 1) {
        const cell = { x: toCenter(ix), y: toCenter(iy), z: toCenter(iz) };
        const distance = Math.hypot(cell.x, cell.y, cell.z);
        if (distance < minDistance || distance > maxDistance) continue;
        const sunDistance = Math.hypot(cell.x - sunPosition.x, cell.y - sunPosition.y, cell.z - sunPosition.z);
        if (sunDistance + reach <= CATALOGUE_COMPLETE_LIMIT_LY) cells.push(cell);
      }
    }
  }
  return cells;
}
