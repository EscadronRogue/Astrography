/**
 * @file Finds the points near a place without looking at all of them.
 */

function getBucketKey(x, y, z) {
  return `${x},${y},${z}`;
}

export class PointIndex {
  /**
   * @param {Array<{x: number, y: number, z: number}>} points
   * @param {number} bucketSize - Works best close to the usual search distance.
   */
  constructor(points, bucketSize) {
    this.bucketSize = bucketSize > 0 ? bucketSize : 1;
    this.count = points.length;
    this.buckets = new Map();
    this.min = [Infinity, Infinity, Infinity];
    this.max = [-Infinity, -Infinity, -Infinity];
    points.forEach(point => {
      const cell = this.getBucket(point.x, point.y, point.z);
      cell.forEach((value, axis) => {
        this.min[axis] = Math.min(this.min[axis], value);
        this.max[axis] = Math.max(this.max[axis], value);
      });
      const key = getBucketKey(...cell);
      if (!this.buckets.has(key)) this.buckets.set(key, []);
      this.buckets.get(key).push(point);
    });
  }

  getBucket(x, y, z) {
    return [Math.floor(x / this.bucketSize), Math.floor(y / this.bucketSize), Math.floor(z / this.bucketSize)];
  }

  /** Calls `visit` with every point at most `radius` away from a place and its distance, in no particular order. */
  visitWithin(x, y, z, radius, visit) {
    const from = this.getBucket(x - radius, y - radius, z - radius);
    const to = this.getBucket(x + radius, y + radius, z + radius);
    for (let ix = Math.max(from[0], this.min[0]); ix <= Math.min(to[0], this.max[0]); ix += 1) {
      for (let iy = Math.max(from[1], this.min[1]); iy <= Math.min(to[1], this.max[1]); iy += 1) {
        for (let iz = Math.max(from[2], this.min[2]); iz <= Math.min(to[2], this.max[2]); iz += 1) {
          this.buckets.get(getBucketKey(ix, iy, iz))?.forEach(point => {
            const distance = Math.hypot(point.x - x, point.y - y, point.z - z);
            if (distance <= radius) visit(point, distance);
          });
        }
      }
    }
  }

  /** Distances from a place to all points at most `radius` away. */
  getDistancesWithin(x, y, z, radius) {
    const distances = [];
    this.visitWithin(x, y, z, radius, (_, distance) => distances.push(distance));
    return distances;
  }

  /** Distance to the nearest point after skipping the `skip` closest ones, or Infinity. */
  getNearestDistance(x, y, z, skip = 0) {
    if (this.count <= skip) return Infinity;
    // Widen the search until enough points are inside; everything within the radius has then been seen.
    for (let radius = this.bucketSize; ; radius *= 2) {
      const distances = this.getDistancesWithin(x, y, z, radius);
      if (distances.length > skip) return distances.sort((left, right) => left - right)[skip];
    }
  }
}
