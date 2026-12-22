/** Stars closer to the viewpoint than this (light-years) sit on top of it. */
const MIN_DIRECTION_DISTANCE = 1e-6;

/**
 * Stars that have a direction on the sky. The viewpoint star has none, and
 * neither have its companions, which the catalogue lists at the same position.
 */
export function getAngularProjectionStars(stars) {
  return stars.filter(star => (star.viewpointDistance ?? star.distance) > MIN_DIRECTION_DISTANCE);
}
