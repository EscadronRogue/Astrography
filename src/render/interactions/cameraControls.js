import * as THREE from '../../vendor/three.js';
import { requestRenderIfAvailable } from '../../shared/renderScheduler.js';

const KEYBOARD_ROTATION_STEP = 0.08;
const KEYBOARD_PAN_STEP = 32;
const KEYBOARD_ZOOM_FACTOR = 0.88;
/** Zoom per wheel pixel. One notch of a common mouse wheel is about 100 pixels. */
const WHEEL_ZOOM_RATE = 0.0012;
const WHEEL_LINE_HEIGHT = 16;

/** Wheel movement in pixels, limited so that fast wheels do not jump. */
function getWheelDelta(event) {
  const pixels = event.deltaMode === 1 ? event.deltaY * WHEEL_LINE_HEIGHT : event.deltaY;
  return THREE.MathUtils.clamp(pixels, -240, 240);
}

class BaseCameraControls {
  constructor(camera, domElement, options = {}) {
    this.camera = camera;
    this.domElement = domElement;
    /** Set once the user has moved the camera, so automatic framing leaves it alone. */
    this.hasUserMoved = false;
    this.activePointers = new Map();
    this.pinchDistance = null;
    this.previousPointerPosition = { x: 0, y: 0 };
    this.wheelListenerOptions = { passive: false };
    this.requestRender = options.requestRender || requestRenderIfAvailable;

    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onWheel = this.onWheel.bind(this);
    this.onKeyDown = this.onKeyDown.bind(this);

    if (!this.domElement.hasAttribute?.('tabindex')) {
      this.domElement.setAttribute?.('tabindex', '0');
    }

    this.domElement.addEventListener('pointerdown', this.onPointerDown, false);
    this.domElement.addEventListener('pointermove', this.onPointerMove, false);
    this.domElement.addEventListener('pointerup', this.onPointerUp, false);
    this.domElement.addEventListener('pointercancel', this.onPointerUp, false);
    this.domElement.addEventListener('wheel', this.onWheel, this.wheelListenerOptions);
    this.domElement.addEventListener('keydown', this.onKeyDown, false);
  }

  onPointerDown(event) {
    this.domElement.focus?.({ preventScroll: true });
    this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY, pointerType: event.pointerType });
    this._setDragFlag(this.activePointers.size === 1);
    this.previousPointerPosition.x = event.clientX;
    this.previousPointerPosition.y = event.clientY;
    if (this.activePointers.size >= 2) this.pinchDistance = this.getPinchDistance();
    this.domElement.setPointerCapture?.(event.pointerId);
  }

  onPointerUp(event) {
    this.activePointers.delete(event.pointerId);
    this._setDragFlag(this.activePointers.size === 1);
    if (this.activePointers.size === 1) {
      const remaining = Array.from(this.activePointers.values())[0];
      this.previousPointerPosition.x = remaining.x;
      this.previousPointerPosition.y = remaining.y;
    } else {
      this.pinchDistance = null;
    }
    this.domElement.releasePointerCapture?.(event.pointerId);
  }

  /** Midpoint of all pressed pointers, in page pixels. */
  getPointerCenter() {
    const pointers = Array.from(this.activePointers.values());
    return {
      x: pointers.reduce((sum, pointer) => sum + pointer.x, 0) / pointers.length,
      y: pointers.reduce((sum, pointer) => sum + pointer.y, 0) / pointers.length
    };
  }

  /**
   * The page scrolls over a map until the map is in use (clicked or focused);
   * holding Ctrl always zooms, which is also what a trackpad pinch sends.
   */
  shouldZoomOnWheel(event) {
    return event.ctrlKey || event.metaKey || document.activeElement === this.domElement ||
      Boolean(this.domElement.closest(':fullscreen, .is-maximized'));
  }

  onWheel(event) {
    if (!this.shouldZoomOnWheel(event)) {
      this.domElement.dispatchEvent(new CustomEvent('map-wheel-ignored', { bubbles: true }));
      return;
    }
    event.preventDefault();
    this.zoomAt(Math.exp(getWheelDelta(event) * WHEEL_ZOOM_RATE), event.clientX, event.clientY);
  }

  getPinchDistance() {
    const pointers = Array.from(this.activePointers.values());
    if (pointers.length < 2) return null;
    const [a, b] = pointers;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  onKeyDown(event) {
    if (this.handleKeyboardInput?.(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  dispose() {
    this.domElement.removeEventListener('pointerdown', this.onPointerDown, false);
    this.domElement.removeEventListener('pointermove', this.onPointerMove, false);
    this.domElement.removeEventListener('pointerup', this.onPointerUp, false);
    this.domElement.removeEventListener('pointercancel', this.onPointerUp, false);
    this.domElement.removeEventListener('wheel', this.onWheel, this.wheelListenerOptions);
    this.domElement.removeEventListener('keydown', this.onKeyDown, false);
  }
}

export class ThreeDControls extends BaseCameraControls {
  constructor(camera, domElement, options = {}) {
    super(camera, domElement, options);
    this.target = options.target || new THREE.Vector3(0, 0, 0);
    this.rotationSpeed = options.rotationSpeed ?? 0.005;
    this.touchRotationSpeed = options.touchRotationSpeed ?? this.rotationSpeed * 0.65;
    this.minDistance = options.minDistance ?? 5;
    this.maxDistance = options.maxDistance ?? 2000;
    this.isRotating = false;
  }

  /** Places the camera at an offset from its target. */
  setView(offset, { byUser = false } = {}) {
    offset.setLength(THREE.MathUtils.clamp(offset.length(), this.minDistance, this.maxDistance));
    this.camera.position.copy(this.target).add(offset);
    this.camera.lookAt(this.target);
    this.hasUserMoved = byUser;
    this.requestRender();
  }

  /** Factors above 1 move the camera away. */
  zoomAt(factor) {
    this.zoomByFactor(factor);
  }

  rotateBy(deltaTheta, deltaPhi) {
    this.hasUserMoved = true;
    const offset = this.camera.position.clone().sub(this.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta += deltaTheta;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi + deltaPhi, 0.01, Math.PI - 0.01);
    offset.setFromSpherical(spherical);
    this.camera.position.copy(this.target.clone().add(offset));
    this.camera.lookAt(this.target);
    this.requestRender();
  }

  zoomByFactor(factor) {
    this.hasUserMoved = true;
    const offset = this.camera.position.clone().sub(this.target);
    const distance = offset.length();
    const next = THREE.MathUtils.clamp(distance * factor, this.minDistance, this.maxDistance);
    offset.setLength(next);
    this.camera.position.copy(this.target.clone().add(offset));
    this.camera.lookAt(this.target);
    this.requestRender();
  }

  _setDragFlag(value) {
    this.isRotating = value;
  }

  handleKeyboardInput(event) {
    const zoomIn = event.key === '+' || event.key === '=' || event.key === 'PageUp';
    const zoomOut = event.key === '-' || event.key === '_' || event.key === 'PageDown';
    if (zoomIn || zoomOut) {
      this.zoomByFactor(zoomIn ? KEYBOARD_ZOOM_FACTOR : 1 / KEYBOARD_ZOOM_FACTOR);
      return true;
    }

    const rotationMap = {
      ArrowLeft: [-KEYBOARD_ROTATION_STEP, 0],
      ArrowRight: [KEYBOARD_ROTATION_STEP, 0],
      ArrowUp: [0, -KEYBOARD_ROTATION_STEP],
      ArrowDown: [0, KEYBOARD_ROTATION_STEP]
    };
    const delta = rotationMap[event.key];
    if (!delta) return false;
    this.rotateBy(delta[0], delta[1]);
    return true;
  }

  onPointerMove(event) {
    if (!this.activePointers.has(event.pointerId)) return;
    this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY, pointerType: event.pointerType });

    if (this.activePointers.size >= 2) {
      const nextPinchDistance = this.getPinchDistance();
      if (this.pinchDistance != null && nextPinchDistance != null) {
        this.zoomByFactor(this.pinchDistance / Math.max(1, nextPinchDistance));
      }
      this.pinchDistance = nextPinchDistance;
      return;
    }

    if (!this.isRotating) return;
    const deltaX = event.clientX - this.previousPointerPosition.x;
    const deltaY = event.clientY - this.previousPointerPosition.y;
    this.previousPointerPosition.x = event.clientX;
    this.previousPointerPosition.y = event.clientY;

    const speed = (event.pointerType === 'touch' ? this.touchRotationSpeed : this.rotationSpeed) * this.getZoomedSpeed();
    this.rotateBy(-deltaX * speed, -deltaY * speed);
  }

  /** Close to the globe's surface the same drag has to turn the camera less. */
  getZoomedSpeed() {
    if (this.minDistance <= 100) return 1;
    const altitude = this.camera.position.distanceTo(this.target) - 100;
    return THREE.MathUtils.clamp(altitude / 120, 0.12, 1);
  }
}

export class TwoDControls extends BaseCameraControls {
  constructor(camera, domElement, options = {}) {
    super(camera, domElement, options);
    this.minZoom = options.minZoom ?? 0.25;
    this.maxZoom = options.maxZoom ?? 20;
    /**
     * Size of the map around the origin, in scene units. The view stops at its top and
     * bottom. Sideways it starts over, so its position is kept within one round.
     */
    this.bounds = options.bounds ?? null;
    this.onZoom = options.onZoom ?? (() => {});
    /** Share of the view, from the bottom, that is covered, such as by a legend. */
    this.getCoveredShare = options.getCoveredShare ?? (() => 0);
    this.isPanning = false;
  }

  /** Scene units covered by one screen pixel. */
  getUnitsPerPixel() {
    const height = this.domElement.clientHeight || 1;
    return (this.camera.top - this.camera.bottom) / this.camera.zoom / height;
  }

  /** Scene position under a point of the page. */
  getPositionAt(clientX, clientY) {
    const rect = this.domElement.getBoundingClientRect();
    const unitsPerPixel = this.getUnitsPerPixel();
    return {
      x: this.camera.position.x + (clientX - rect.left - rect.width / 2) * unitsPerPixel,
      y: this.camera.position.y - (clientY - rect.top - rect.height / 2) * unitsPerPixel
    };
  }

  keepInBounds() {
    if (!this.bounds) return;
    const { width, height } = this.bounds;
    const viewHeight = (this.camera.top - this.camera.bottom) / this.camera.zoom;
    const highest = height * 0.52 - viewHeight / 2;
    // The map can be moved so far up that nothing covers its lower end.
    const lowest = -highest - viewHeight * this.getCoveredShare();
    this.camera.position.x = THREE.MathUtils.euclideanModulo(this.camera.position.x + width / 2, width) - width / 2;
    this.camera.position.y = lowest < highest
      ? THREE.MathUtils.clamp(this.camera.position.y, lowest, highest)
      : Math.min(0, lowest);
  }

  setView(x, y, zoom, { byUser = false } = {}) {
    this.camera.zoom = THREE.MathUtils.clamp(zoom, this.minZoom, this.maxZoom);
    this.camera.position.x = x;
    this.camera.position.y = y;
    this.camera.updateProjectionMatrix();
    this.keepInBounds();
    this.hasUserMoved = byUser;
    this.onZoom();
    this.requestRender();
  }

  /** Moves the view by screen pixels. */
  panBy(deltaX, deltaY) {
    const unitsPerPixel = this.getUnitsPerPixel();
    this.camera.position.x += deltaX * unitsPerPixel;
    this.camera.position.y += deltaY * unitsPerPixel;
    this.hasUserMoved = true;
    this.keepInBounds();
    this.requestRender();
  }

  /** Factors above 1 zoom in, keeping the middle of the view in place. */
  zoomByFactor(factor) {
    this.setView(this.camera.position.x, this.camera.position.y, this.camera.zoom * factor, { byUser: true });
  }

  /** Factors above 1 zoom out, keeping the point under the cursor in place. */
  zoomAt(factor, clientX, clientY) {
    const before = this.getPositionAt(clientX, clientY);
    this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom / factor, this.minZoom, this.maxZoom);
    const after = this.getPositionAt(clientX, clientY);
    this.setView(
      this.camera.position.x + before.x - after.x,
      this.camera.position.y + before.y - after.y,
      this.camera.zoom,
      { byUser: true }
    );
  }

  _setDragFlag(value) {
    this.isPanning = value;
  }

  handleKeyboardInput(event) {
    const zoomIn = event.key === '+' || event.key === '=' || event.key === 'PageUp';
    const zoomOut = event.key === '-' || event.key === '_' || event.key === 'PageDown';
    if (zoomIn || zoomOut) {
      this.zoomByFactor(zoomIn ? 1 / KEYBOARD_ZOOM_FACTOR : KEYBOARD_ZOOM_FACTOR);
      return true;
    }

    const panMap = {
      ArrowLeft: [-KEYBOARD_PAN_STEP, 0],
      ArrowRight: [KEYBOARD_PAN_STEP, 0],
      ArrowUp: [0, KEYBOARD_PAN_STEP],
      ArrowDown: [0, -KEYBOARD_PAN_STEP]
    };
    const delta = panMap[event.key];
    if (!delta) return false;
    this.panBy(delta[0], delta[1]);
    return true;
  }

  onPointerMove(event) {
    if (!this.activePointers.has(event.pointerId)) return;
    const previousCenter = this.getPointerCenter();
    this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY, pointerType: event.pointerType });
    const center = this.getPointerCenter();

    if (this.activePointers.size >= 2) {
      const nextPinchDistance = this.getPinchDistance();
      if (this.pinchDistance != null && nextPinchDistance != null) {
        this.zoomAt(this.pinchDistance / Math.max(1, nextPinchDistance), center.x, center.y);
      }
      this.pinchDistance = nextPinchDistance;
    } else if (!this.isPanning) {
      return;
    }

    this.panBy(previousCenter.x - center.x, center.y - previousCenter.y);
  }
}
