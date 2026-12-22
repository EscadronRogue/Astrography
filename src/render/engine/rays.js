/**
 * @file What lies under a point of the screen: rays into the scene, and directions on the sky maps.
 */
import * as THREE from '../../vendor/three.js';

const _matrix = new THREE.Matrix4();

/**
 * Creates a function that writes the ray through a point of the screen into `ray` as { x, y, z } where it starts
 * and { right, up, back } as its direction. It does so for any kind of camera.
 */
export function createRays(camera, width, height, ray) {
  camera.updateMatrixWorld();
  const e = Float64Array.from(_matrix.multiplyMatrices(camera.matrixWorld, _matrix.copy(camera.projectionMatrix).invert()).elements);
  const unproject = (x, y, z) => {
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    return [(e[0] * x + e[4] * y + e[8] * z + e[12]) / w, (e[1] * x + e[5] * y + e[9] * z + e[13]) / w, (e[2] * x + e[6] * y + e[10] * z + e[14]) / w];
  };
  return (left, top) => {
    const [x, y] = [left / width * 2 - 1, 1 - top / height * 2];
    const [near, far] = [unproject(x, y, -1), unproject(x, y, 1)];
    const [right, up, back] = [far[0] - near[0], far[1] - near[1], far[2] - near[2]];
    const length = Math.sqrt(right * right + up * up + back * back);
    Object.assign(ray, { x: near[0], y: near[1], z: near[2], right: right / length, up: up / length, back: back / length });
  };
}

/**
 * Creates a function that finds what a point of the screen shows on a sky map, as the direction { ra, dec }, its
 * `point` in the scene, the `normal` of the map there and the `steepness` at which it is seen, or null beside the map.
 */
export function createSkyRays(projection, camera, width, height) {
  const ray = {};
  const setRay = createRays(camera, width, height, ray);
  const radius = Math.hypot(...Object.values(projection.toScene(projection.getSkyPoint(0, 0))).slice(0, 3));
  const isFlat = projection.name === 'flat';
  return (left, top) => {
    setRay(left, top);
    let point = { x: ray.x, y: ray.y, z: 0 };
    let normal = [0, 0, 1];
    let steepness = 1;
    if (isFlat) {
      // The map repeats itself sideways. One round is enough, or names would lie on top of each other.
      const { width: total, height: tall } = projection.size;
      if (Math.abs(ray.x - camera.position.x) > total / 2 || Math.abs(ray.y) > tall / 2) return null;
    } else {
      const along = -(ray.x * ray.right + ray.y * ray.up + ray.z * ray.back);
      const reach = radius ** 2 - (ray.x ** 2 + ray.y ** 2 + ray.z ** 2 - along ** 2);
      if (reach <= 0) return null;
      const distance = along - Math.sqrt(reach);
      point = { x: ray.x + ray.right * distance, y: ray.y + ray.up * distance, z: ray.z + ray.back * distance };
      normal = [point.x / radius, point.y / radius, point.z / radius];
      steepness = -(normal[0] * ray.right + normal[1] * ray.up + normal[2] * ray.back);
    }
    return { ...projection.toDirection(point), point, normal, steepness };
  };
}
