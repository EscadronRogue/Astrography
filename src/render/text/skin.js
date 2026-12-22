/**
 * @file The evened skin of a body, on which lines and names lie.
 */

/** Light-years over which the skin is evened out, and up to which its corners count. */
const SOFTNESS = 0.9;
const REACH = 2.2;

export class Skin {
  /**
   * @param {Object} surface - From buildSurface().
   * @param {Object} grid - The VolumeGrid it was made from.
   */
  constructor({ positions, normals }, { cellSize, radius }) {
    this.points = Float32Array.from(positions, value => value * cellSize - radius);
    this.normals = normals;
    this.count = normals.length / 3;
    /** Corners by the box of the size REACH they are in. */
    this.radius = radius + REACH;
    this.columns = Math.ceil(2 * this.radius / REACH) + 1;
    this.boxes = Array.from({ length: this.columns ** 3 }, () => []);
    for (let index = 0; index < this.count; index += 1) this.boxes[this.getBox(...this.getCorner(this.points, index))].push(index);
  }

  getCorner(values, index) {
    return [values[index * 3], values[index * 3 + 1], values[index * 3 + 2]];
  }

  getBox(x, y, z) {
    const { columns, radius } = this;
    return (Math.floor((x + radius) / REACH) * columns + Math.floor((y + radius) / REACH)) * columns + Math.floor((z + radius) / REACH);
  }

  /** Where the skin looks at the corner closest to a point. */
  getNormal([x, y, z]) {
    let [best, closest] = [0, Infinity];
    for (let index = 0; index < this.count; index += 1) {
      const gap = (this.points[index * 3] - x) ** 2 + (this.points[index * 3 + 1] - y) ** 2 + (this.points[index * 3 + 2] - z) ** 2;
      if (gap >= closest) continue;
      closest = gap;
      best = index;
    }
    return this.getCorner(this.normals, best);
  }

  /**
   * The closest point of the evened skin, as { point, normal }, or null where there is none.
   * It takes more rounds from farther away. This runs very often, so it does without arrays.
   */
  project([x, y, z], [right, up, back], rounds = 1) {
    const { boxes, columns, points, normals } = this;
    const limit = this.radius - REACH / 2;
    for (let round = 0; round < rounds; round += 1) {
      if (Math.abs(x) > limit || Math.abs(y) > limit || Math.abs(z) > limit) return null;
      const box = this.getBox(x, y, z);
      let total = 0;
      let [centerX, centerY, centerZ, sumX, sumY, sumZ] = [0, 0, 0, 0, 0, 0];
      for (let step = 0; step < 27; step += 1) {
        const corners = boxes[box + (Math.floor(step / 9) - 1) * columns * columns + (Math.floor(step / 3) % 3 - 1) * columns + step % 3 - 1];
        if (!corners) continue;
        for (let position = 0; position < corners.length; position += 1) {
          const index = corners[position] * 3;
          const [gapX, gapY, gapZ] = [points[index] - x, points[index + 1] - y, points[index + 2] - z];
          const gap = gapX * gapX + gapY * gapY + gapZ * gapZ;
          // The other side of a thin part is not meant.
          if (gap > REACH * REACH || normals[index] * right + normals[index + 1] * up + normals[index + 2] * back < 0.1) continue;
          const weight = Math.exp(-gap / (2 * SOFTNESS * SOFTNESS));
          total += weight;
          centerX += gapX * weight;
          centerY += gapY * weight;
          centerZ += gapZ * weight;
          sumX += normals[index] * weight;
          sumY += normals[index + 1] * weight;
          sumZ += normals[index + 2] * weight;
        }
      }
      if (total < 0.05) return null;
      const length = Math.sqrt(sumX * sumX + sumY * sumY + sumZ * sumZ) || 1;
      right = sumX / length;
      up = sumY / length;
      back = sumZ / length;
      const height = (centerX * right + centerY * up + centerZ * back) / total;
      x += right * height;
      y += up * height;
      z += back * height;
    }
    return { point: [x, y, z], normal: [right, up, back] };
  }
}
