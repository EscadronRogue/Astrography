/**
 * @file The two maps with a rotating camera: the 3D star map and the globe.
 */
import * as THREE from '../vendor/three.js';
import { MapView } from './mapView.js';
import { ThreeDControls } from '../render/interactions/cameraControls.js';
import { GLOBE_RADIUS } from '../shared/constants.js';

const FIELD_OF_VIEW = 60;
const GLOBE_CAMERA_DISTANCE = 245;
/** Just inside the globe's lines and stars, so the opaque ball never cuts them. */
const GLOBE_SURFACE_RADIUS = 99;
/** Between the surface and the lines. */
const SKY_OVERLAY_RADIUS = 99.6;
const FAR_SIDE_VISIBILITY = 0.35;

/** Camera distance at which a sphere around the origin fills the shorter side of the view. */
function getFittingDistance(radius, aspect) {
  const halfHeight = THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2);
  const halfWidth = Math.atan(Math.tan(halfHeight) * aspect);
  return radius / Math.sin(Math.min(halfHeight, halfWidth));
}

export class MapManager extends MapView {
  constructor(options) {
    super(options);
    this.isGlobe = this.mapType === 'Globe';
    this.isSurfaceOpaque = this.isGlobe;
    this.contentRadius = this.isGlobe ? GLOBE_RADIUS : 20;
    this.camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, this.size.width / this.size.height, 0.1, 10000);
    this.scene.add(this.camera);
    this.controls = new ThreeDControls(this.camera, this.canvas, {
      requestRender: () => this.requestRender(),
      minDistance: this.isGlobe ? 115 : 1,
      maxDistance: this.isGlobe ? 700 : 1000
    });
    if (this.isGlobe) this.addSkySurface();
    this.resetView();
  }

  addSkySurface() {
    this.skySurface = new THREE.Mesh(
      new THREE.SphereGeometry(SKY_OVERLAY_RADIUS, 96, 64),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide })
    );
    this.skySurface.renderOrder = 0;
    this.scene.add(this.skySurface);
  }

  getStarPosition(star) {
    return this.isGlobe ? star.spherePosition : star.truePosition;
  }

  getVisibility(x, y, z, depth, camera = this.camera) {
    if (this.isGlobe) {
      // Points beyond the horizon seen from the camera are on the far side.
      const facing = x * camera.position.x + y * camera.position.y + z * camera.position.z;
      if (facing >= GLOBE_SURFACE_RADIUS * GLOBE_SURFACE_RADIUS) return 1;
      return this.isSurfaceOpaque ? 0 : FAR_SIDE_VISIBILITY;
    }
    // Names farther from the camera are fainter, which gives the cloud of names some depth.
    const middle = camera.position.length();
    return THREE.MathUtils.clamp(1 - 0.45 * (depth - middle) / (this.contentRadius || 1), 0.45, 1);
  }

  updateStarSize() {
    if (this.isGlobe) this.starLayer.setSizeFactor(this.getCrowdingFactor());
  }

  setSurfaceOpaque(isOpaque) {
    this.isSurfaceOpaque = isOpaque;
    this.setLayer('surface', String(isOpaque), () => {
      if (!isOpaque) return null;
      const surface = new THREE.Mesh(
        new THREE.SphereGeometry(GLOBE_SURFACE_RADIUS, 96, 64),
        new THREE.MeshBasicMaterial({ color: 0x0b1122 })
      );
      surface.renderOrder = 0;
      return surface;
    });
  }

  /** Adapts the 3D view to a new distance range, unless the user has moved the camera. */
  setContentRadius(radius) {
    if (this.isGlobe || radius === this.contentRadius) return;
    this.contentRadius = radius;
    if (!this.controls.hasUserMoved) this.resetView();
  }

  resetView() {
    const distance = this.isGlobe
      ? Math.max(GLOBE_CAMERA_DISTANCE, getFittingDistance(GLOBE_RADIUS * 1.04, this.camera.aspect))
      : getFittingDistance(Math.max(1, this.contentRadius) * 1.02, this.camera.aspect);
    this.controls.setView(new THREE.Vector3(0.25, 0.35, 1).setLength(distance));
  }

  /** Factors above 1 zoom in. */
  zoomBy(factor) {
    this.controls.zoomByFactor(1 / factor);
  }

  /** Turns the camera so that a star faces the viewer. */
  focusStar(star) {
    const position = this.getStarPosition(star);
    if (!position || position.lengthSq() < 1e-12) {
      this.resetView();
      return;
    }
    const distance = this.isGlobe
      ? Math.min(this.camera.position.length(), GLOBE_CAMERA_DISTANCE)
      : Math.max(this.camera.position.length(), position.length() * 1.6);
    this.controls.setView(position.clone().setLength(distance), { byUser: true });
  }
}
