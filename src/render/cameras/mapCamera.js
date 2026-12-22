/**
 * @file What the cameras of all maps can do. A zoom of 1 shows the whole map, 2 looks
 * twice as close, on every map alike.
 */

/** Looking at one star brings it at least this close. */
export const FOCUS_ZOOM = 2;

export class MapCamera {
  /**
   * @param {THREE.Camera} camera
   * @param {HTMLElement} canvas
   * @param {Function} onChange - Runs after every movement.
   */
  constructor(camera, { canvas, onChange }) {
    this.camera = camera;
    this.canvas = canvas;
    this.onChange = onChange;
    /** Set once the user has moved the camera, so automatic framing leaves it alone. */
    this.hasUserMoved = false;
  }

  /** Factors above 1 zoom in. */
  zoomBy(factor) {
    this.zoomAt(factor);
  }

  /** Pixels of the view, as wide and high as the canvas. */
  getViewSize() {
    return { width: this.canvas.clientWidth || 1, height: this.canvas.clientHeight || 1 };
  }

  /** Position of a point of the page in the view, from -1 to 1, up and to the right. */
  toViewPoint(clientX, clientY) {
    const { left, top, width, height } = this.canvas.getBoundingClientRect();
    return { x: (clientX - left) / width * 2 - 1, y: 1 - (clientY - top) / height * 2 };
  }

  /** 0 (hidden) to 1 for a scene position. */
  getVisibility() {
    return 1;
  }

  /** How far the contents reach. Only matters where that depends on the settings. */
  setContentRadius() {}

  /** Tells which share of the view, from the bottom, is covered by a legend. */
  setCovered() {}

  render(renderer, scene, camera) {
    renderer.render(scene, camera);
  }
}
