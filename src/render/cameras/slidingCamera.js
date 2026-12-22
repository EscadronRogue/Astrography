/**
 * @file The camera of the flat map. It slides over the map, which repeats itself sideways.
 */
import * as THREE from '../../vendor/three.js';
import { createProjector } from '../engine/screenSpace.js';
import { FOCUS_ZOOM, MapCamera } from './mapCamera.js';

/** Free space above and below the map, as part of its height. */
const MARGIN = 1.04;
const MAX_ZOOM = 24;
/** The map and its repetitions that can come into view. */
export const REPETITIONS = Object.freeze([0, -1, 1]);
/** The ground lies on its own layer, because it is as wide as all repetitions and is drawn once, below all of them. */
export const GROUND_LAYER = 1;

export class SlidingCamera extends MapCamera {
  /** @param {number} options.footer - Pixels to keep free below the map. */
  constructor({ width, height, footer = 0, ...options }) {
    super(new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100), options);
    Object.assign(this, { width, height, footer, covered: 0 });
    this.camera.position.z = 10;
    this.resize(this.getViewSize());
    this.reset();
  }

  /** At zoom 1 the whole map just fits the view. */
  resize({ width, height }) {
    const { camera } = this;
    const aspect = width / height;
    const viewHeight = Math.max(this.height * MARGIN, this.width / aspect);
    camera.top = viewHeight / 2;
    camera.bottom = -viewHeight / 2;
    camera.right = viewHeight * aspect / 2;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    this.keepInBounds();
  }

  getZoom() {
    return this.camera.zoom;
  }

  getMinZoom() {
    return 1;
  }

  /** Scene units per pixel at zoom 1. */
  getUnit() {
    return (this.camera.top - this.camera.bottom) / this.getViewSize().height;
  }

  /** Pixels from the top to the bottom of the whole map at zoom 1. */
  getMapSize() {
    return this.height / this.getUnit();
  }

  /** On a flat map everything is equally far away. */
  getDepths() {
    return { reference: 1, near: 1, far: 2 };
  }

  setCovered(pixels) {
    if (pixels === this.covered) return;
    this.covered = pixels;
    this.keepInBounds();
  }

  /** The view stops at the top and bottom of the map. Sideways it starts over, so its position is kept within one round. */
  keepInBounds() {
    const { camera, width, height } = this;
    const viewHeight = (camera.top - camera.bottom) / camera.zoom;
    const highest = (height * MARGIN - viewHeight) / 2;
    // The map can be moved so far up that nothing covers its lower end.
    const lowest = -highest - viewHeight * (this.covered + this.footer) / this.getViewSize().height;
    camera.position.x = THREE.MathUtils.euclideanModulo(camera.position.x + width / 2, width) - width / 2;
    camera.position.y = lowest < highest ? THREE.MathUtils.clamp(camera.position.y, lowest, highest) : Math.min(0, lowest);
  }

  setView(x, y, zoom, { byUser = false } = {}) {
    this.camera.zoom = THREE.MathUtils.clamp(zoom, this.getMinZoom(), MAX_ZOOM);
    this.camera.position.x = x;
    this.camera.position.y = y;
    this.camera.updateProjectionMatrix();
    this.keepInBounds();
    this.hasUserMoved = byUser;
    this.onChange();
  }

  reset() {
    this.setView(0, 0, 1);
  }

  /** Brings something to the middle of the view, at least as close as `zoom`. */
  focus({ x, y }, zoom = FOCUS_ZOOM) {
    this.setView(x, y, Math.max(this.camera.zoom, zoom), { byUser: true });
  }

  /** Moves the map by pixels, so that what is under the pointer stays there. */
  moveBy(deltaX, deltaY) {
    const unitsPerPixel = this.getUnit() / this.camera.zoom;
    const { x, y } = this.camera.position;
    this.setView(x - deltaX * unitsPerPixel, y + deltaY * unitsPerPixel, this.camera.zoom, { byUser: true });
  }

  /** Factors above 1 zoom in. What lies under a point of the page stays there. */
  zoomAt(factor, clientX, clientY) {
    const { camera } = this;
    const zoom = THREE.MathUtils.clamp(camera.zoom * factor, this.getMinZoom(), MAX_ZOOM);
    const point = clientX === undefined ? { x: 0, y: 0 } : this.toViewPoint(clientX, clientY);
    const change = 1 / camera.zoom - 1 / zoom;
    this.setView(camera.position.x + point.x * camera.right * change, camera.position.y + point.y * camera.top * change, zoom, { byUser: true });
  }

  /** What lies under a point of the page. */
  getPointAt(clientX, clientY) {
    const { camera } = this;
    const { x, y } = this.toViewPoint(clientX, clientY);
    return { x: camera.position.x + x * camera.right / camera.zoom, y: camera.position.y + y * camera.top / camera.zoom, z: 0 };
  }

  /** Draws the ground and then every repetition of the map that is in view. */
  render(renderer, scene, camera) {
    const { x } = camera.position;
    // Names and stars at the edge of one repetition reach into the next.
    const reach = camera.right / camera.zoom + this.width * 0.75;
    REPETITIONS.filter(repetition => Math.abs(repetition * this.width - x) < reach).forEach((repetition, index) => {
      camera.position.x = x - repetition * this.width;
      camera.layers.set(0);
      if (index === 0) camera.layers.enable(GROUND_LAYER);
      renderer.autoClear = index === 0;
      renderer.render(scene, camera);
    });
    renderer.autoClear = true;
    camera.position.x = x;
  }

  /** Projects to the repetition of the map closest to the middle of the view or to `pointer`. */
  getProjector(camera, width, height, pointer = null) {
    const project = createProjector(camera, width, height);
    const middle = camera.position.x + (pointer ? pointer.x / width - 0.5 : 0) * 2 * camera.right / camera.zoom;
    return (x, y, z, out) => project(x + Math.round((middle - x) / this.width) * this.width, y, z, out);
  }
}
