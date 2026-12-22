/**
 * @file The two maps with a rotating camera: the 3D star map and the globe.
 */
import * as THREE from '../vendor/three.js';
import { MapView } from './mapView.js';
import { createProjector } from '../render/engine/screenSpace.js';
import { ThreeDControls } from '../render/interactions/cameraControls.js';
import { layoutLegend } from '../render/layers/legend.js';
import { MIN_STAR_RADIUS_PX } from '../render/layers/starLayer.js';
import { SkyText, SpaceText } from '../render/text/mapText.js';
import { createGlobeSurface } from '../render/text/skyLayout.js';
import { GLOBE_RADIUS } from '../shared/constants.js';

const FIELD_OF_VIEW = 60;
const HALF_VIEW = Math.tan(FIELD_OF_VIEW * Math.PI / 360);
const GLOBE_CAMERA_DISTANCE = 245;
/** Just inside the globe's lines and stars, so the opaque ball never cuts them. */
const GLOBE_SURFACE_RADIUS = 99;
/** Between the surface and the lines. */
const SKY_OVERLAY_RADIUS = 99.6;
const FAR_SIDE_VISIBILITY = 0.35;
const GLOBE_DISTANCES = Object.freeze({ min: 115, max: 700 });
/** Stars of a system this close together (light-years, or units on the globe) share one name. */
const MERGE_DISTANCE = Object.freeze({ space: 0.15, globe: 0.35 });
/** Just above the lines on the ground. */
const TEXT_SURFACE_RADIUS = GLOBE_RADIUS;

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
      minDistance: this.isGlobe ? GLOBE_DISTANCES.min : 1,
      maxDistance: this.isGlobe ? GLOBE_DISTANCES.max : 1000
    });
    if (this.isGlobe) this.addSkySurface();
    this.resetView();
  }

  /** Runs before the constructor of this class, so it cannot use `isGlobe` yet. */
  createText(uniforms) {
    return this.mapType === 'Globe'
      ? new SkyText('globe', createGlobeSurface(TEXT_SURFACE_RADIUS), uniforms)
      : new SpaceText(uniforms);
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
    return 1;
  }

  getStarSizeFactor() {
    return this.isGlobe ? this.getCrowdingFactor() : 1;
  }

  getMergeDistance() {
    return this.isGlobe ? MERGE_DISTANCE.globe : MERGE_DISTANCE.space;
  }

  /** Camera distance from the middle at which the whole map fits the view. */
  getHomeDistance() {
    const { aspect } = this.camera;
    return this.isGlobe
      ? Math.max(GLOBE_CAMERA_DISTANCE, getFittingDistance(GLOBE_RADIUS * 1.04, aspect))
      : getFittingDistance(Math.max(1, this.contentRadius) * 1.02, aspect);
  }

  /** How many times closer than from home the map looks, on the globe at its nearest point. */
  getZoom() {
    if (!this.camera) return 1;
    const surface = this.isGlobe ? GLOBE_RADIUS : 0;
    return (this.getHomeDistance() - surface) / (this.camera.position.length() - surface);
  }

  getTextView() {
    const { width, height } = this.size;
    if (this.isGlobe) {
      const altitude = this.getHomeDistance() - GLOBE_RADIUS;
      const sizeFactor = this.getStarSizeFactor();
      return {
        zoom: this.getZoom(),
        minZoom: altitude / (GLOBE_DISTANCES.max - GLOBE_RADIUS),
        unit: altitude * HALF_VIEW * 2 / height,
        getRadius: (radius, zoom, unit) => Math.max(radius * sizeFactor, MIN_STAR_RADIUS_PX * unit)
      };
    }

    const project = createProjector(this.camera, width, height);
    const camera = [...this.camera.matrixWorld.elements, width, height].join();
    const hasMoved = camera !== this.lastCamera;
    this.lastCamera = camera;
    const point = {};
    const discs = [];
    this.starLayer.stars.forEach(star => {
      const { x, y, z } = star.truePosition;
      if (project(x, y, z, point)) {
        discs.push({ x: point.x, y: point.y, depth: point.depth, radius: this.starLayer.getRadiusOnScreen(star, point.scale) });
      }
    });
    return {
      width,
      height,
      project,
      hasMoved,
      discs,
      now: performance.now(),
      zoom: this.getZoom(),
      focus: this.camera.position.length(),
      depthRange: this.contentRadius || 1,
      firstStar: this.state.selectedStarData,
      reserved: this.getReservedBoxes(),
      getRadius: (radius, pixelsPerUnit) => Math.max(radius * pixelsPerUnit, MIN_STAR_RADIUS_PX)
    };
  }

  /** Where names would be hidden under the legend or the buttons. */
  getReservedBoxes() {
    const legend = layoutLegend(this.overlayContext, this.legend, this.size.width, this.size.height);
    const boxes = legend ? [legend] : [];
    if (this.tools) {
      const { offsetLeft: x, offsetTop: y, offsetWidth: width, offsetHeight: height } = this.tools;
      boxes.push({ x, y, width, height });
    }
    return boxes;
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
    this.controls.setView(new THREE.Vector3(0.25, 0.35, 1).setLength(this.getHomeDistance()));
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
