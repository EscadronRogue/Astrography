/**
 * @file The camera of the 3D map and the globe. It turns around the middle and looks at it.
 */
import * as THREE from '../../vendor/three.js';
import { createProjector } from '../engine/screenSpace.js';
import { FOCUS_ZOOM, MapCamera } from './mapCamera.js';

const FIELD_OF_VIEW = 60;
const HALF_VIEW = Math.tan(FIELD_OF_VIEW * Math.PI / 360);
/** Free space around the whole map. */
const MARGIN = 1.15;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 24;
/** In space the camera can go in between the stars. */
const MIN_DISTANCE = 1;
const HOME_DIRECTION = Object.freeze([0.25, 0.35, 1]);
/** From higher up, to look into bodies that are cut open. */
export const CUT_DIRECTION = Object.freeze([0.25, 0.85, 1]);
const FAR_SIDE_VISIBILITY = 0.35;

export class TurningCamera extends MapCamera {
  /**
   * @param {number} options.surfaceRadius - Radius of the ground, or 0 for a map without one.
   * @param {number} options.ballRadius - Radius of the ball that hides the far side.
   * @param {number} options.contentRadius
   */
  constructor({ surfaceRadius = 0, ballRadius = 0, contentRadius = surfaceRadius, ...options }) {
    super(new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 10000), options);
    Object.assign(this, { surfaceRadius, ballRadius, contentRadius, isSurfaceOpaque: surfaceRadius > 0, homeDirection: HOME_DIRECTION });
    this.resize(this.getViewSize());
    this.reset();
  }

  resize({ width, height }) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Distance between the camera and the ground below it, or the middle of a map without ground. */
  getAltitude() {
    return this.camera.position.length() - this.surfaceRadius;
  }

  getHomeAltitude() {
    const halfHeight = THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2);
    const halfWidth = Math.atan(Math.tan(halfHeight) * this.camera.aspect);
    return Math.max(1, this.contentRadius) * MARGIN / Math.sin(Math.min(halfHeight, halfWidth)) - this.surfaceRadius;
  }

  getZoom() {
    return this.getHomeAltitude() / this.getAltitude();
  }

  getMinZoom() {
    return MIN_ZOOM;
  }

  /** Scene units per pixel at the point closest to the viewer (in space, in the middle) at zoom 1. */
  getUnit() {
    return this.getHomeAltitude() * HALF_VIEW * 2 / this.getViewSize().height;
  }

  /** Pixels from the top to the bottom of the whole map at zoom 1. */
  getMapSize() {
    const unitsPerPixel = (this.getHomeAltitude() + this.surfaceRadius) * HALF_VIEW * 2 / this.getViewSize().height;
    return 2 * this.contentRadius / unitsPerPixel;
  }

  /** Things look their normal size at the depth `reference`, and get fainter from `near` to `far`. */
  getDepths() {
    const distance = this.camera.position.length();
    if (this.surfaceRadius) {
      return { reference: this.getAltitude(), near: this.getAltitude(), far: Math.sqrt(distance ** 2 - this.surfaceRadius ** 2) };
    }
    const reach = Math.min(this.contentRadius, distance * 0.9);
    return { reference: distance, near: distance - reach, far: distance + reach };
  }

  /** Moves the camera to the side of the map that lies in a direction. */
  setView(direction, altitude, { byUser = false } = {}) {
    const home = this.getHomeAltitude();
    const nearest = this.surfaceRadius ? home / MAX_ZOOM : MIN_DISTANCE;
    const distance = this.surfaceRadius + THREE.MathUtils.clamp(altitude, nearest, home / MIN_ZOOM);
    this.camera.position.copy(direction).setLength(distance);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.hasUserMoved = byUser;
    this.onChange();
  }

  reset() {
    this.setView(new THREE.Vector3(...this.homeDirection), this.getHomeAltitude());
  }

  /** The side from which the map is seen at first. Moves the camera only if the user has not done so. */
  setHomeDirection(direction = HOME_DIRECTION) {
    if (direction === this.homeDirection) return;
    this.homeDirection = direction;
    if (!this.hasUserMoved) this.reset();
  }

  /** Turns the map so that something faces the viewer, and comes at least as close as `zoom`. */
  focus(position, zoom = FOCUS_ZOOM) {
    const distance = position.length();
    if (distance < 1e-6) {
      this.reset();
      return;
    }
    const closest = this.surfaceRadius ? 0 : distance * 1.6;
    const altitude = Math.max(closest, Math.min(this.getAltitude(), this.getHomeAltitude() / zoom));
    this.setView(position, altitude, { byUser: true });
  }

  /** Adapts the view to a new distance range, unless the user has moved the camera. */
  setContentRadius(radius) {
    if (this.surfaceRadius || radius === this.contentRadius) return;
    this.contentRadius = radius;
    if (!this.hasUserMoved) this.reset();
  }

  turnBy(theta, phi, altitude = this.getAltitude()) {
    const spherical = new THREE.Spherical().setFromVector3(this.camera.position);
    spherical.theta += theta;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi + phi, 0.01, Math.PI - 0.01);
    this.setView(new THREE.Vector3().setFromSpherical(spherical), altitude, { byUser: true });
  }

  /** Moves the map by pixels, so that what is under the pointer stays there. */
  moveBy(deltaX, deltaY) {
    const altitude = this.getAltitude();
    const unitsPerPixel = altitude * HALF_VIEW * 2 / this.getViewSize().height;
    const radius = this.surfaceRadius || Math.min(this.contentRadius, altitude * HALF_VIEW);
    const angle = unitsPerPixel / radius;
    // Parallels near the poles are small circles.
    const { x, y, z } = this.camera.position;
    const width = this.surfaceRadius ? Math.max(0.2, Math.hypot(x, z) / Math.hypot(x, y, z)) : 1;
    this.turnBy(-deltaX * angle / width, -deltaY * angle);
  }

  /** Factors above 1 zoom in. On the globe, what lies under a point of the page stays there. */
  zoomAt(factor, clientX, clientY) {
    const before = this.getGroundDirection(clientX, clientY);
    this.setView(this.camera.position.clone(), this.getAltitude() / factor, { byUser: true });
    const after = before && this.getGroundDirection(clientX, clientY);
    if (after) this.turnBy(before.theta - after.theta, before.phi - after.phi);
  }

  /** Everything that lies under a point of the page. */
  getRay(clientX, clientY) {
    const { x, y } = this.toViewPoint(clientX, clientY);
    const { position } = this.camera;
    return new THREE.Ray(position.clone(), new THREE.Vector3(x, y, 0.5).unproject(this.camera).sub(position).normalize());
  }

  /** The point of the ground of the globe under a point of the page, or null. */
  getPointAt(clientX, clientY) {
    return this.getRay(clientX, clientY)
      .intersectSphere(new THREE.Sphere(new THREE.Vector3(), this.surfaceRadius), new THREE.Vector3());
  }

  /** Direction from the middle of the globe to what lies under a point of the page, or null. */
  getGroundDirection(clientX, clientY) {
    const point = this.surfaceRadius && clientX !== undefined ? this.getPointAt(clientX, clientY) : null;
    return point && new THREE.Spherical().setFromVector3(point);
  }

  getVisibility(x, y, z, camera = this.camera) {
    if (!this.surfaceRadius) return 1;
    // Points beyond the horizon seen from the camera are on the far side.
    const facing = x * camera.position.x + y * camera.position.y + z * camera.position.z;
    if (facing >= this.ballRadius ** 2) return 1;
    return this.isSurfaceOpaque ? 0 : FAR_SIDE_VISIBILITY;
  }

  getProjector(camera, width, height) {
    return createProjector(camera, width, height);
  }
}
