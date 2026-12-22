/**
 * @file Mouse, touch, wheel and keyboard, the same on every map: dragging moves what is
 * under the pointer, the wheel and two fingers zoom at the pointer, and so do the keys.
 */
const KEYBOARD_STEP = 32;
const KEYBOARD_ZOOM = 1.14;
/** Zoom per wheel pixel. One notch of a common mouse wheel is about 100 pixels. */
const WHEEL_ZOOM_RATE = 0.0012;
const WHEEL_LINE_HEIGHT = 16;
/** Fast wheels do not jump. */
const MAX_WHEEL_DELTA = 240;

const KEYS = Object.freeze({
  ArrowLeft: view => view.moveBy(KEYBOARD_STEP, 0),
  ArrowRight: view => view.moveBy(-KEYBOARD_STEP, 0),
  ArrowUp: view => view.moveBy(0, KEYBOARD_STEP),
  ArrowDown: view => view.moveBy(0, -KEYBOARD_STEP),
  '+': view => view.zoomBy(KEYBOARD_ZOOM),
  '=': view => view.zoomBy(KEYBOARD_ZOOM),
  PageUp: view => view.zoomBy(KEYBOARD_ZOOM),
  '-': view => view.zoomBy(1 / KEYBOARD_ZOOM),
  _: view => view.zoomBy(1 / KEYBOARD_ZOOM),
  PageDown: view => view.zoomBy(1 / KEYBOARD_ZOOM),
  Home: view => view.reset()
});

/** Middle of all pressed pointers and the distance between the first two. */
function measurePointers(pointers) {
  const points = [...pointers.values()];
  const getMean = axis => points.reduce((sum, point) => sum + point[axis], 0) / points.length;
  return {
    x: getMean('x'),
    y: getMean('y'),
    spread: points.length > 1 ? Math.max(1, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)) : null
  };
}

export class MapControls {
  /** @param {MapCamera} view */
  constructor(view, canvas) {
    this.view = view;
    this.canvas = canvas;
    this.pointers = new Map();
    if (!canvas.hasAttribute('tabindex')) canvas.setAttribute('tabindex', '0');
    const release = event => {
      this.pointers.delete(event.pointerId);
      canvas.releasePointerCapture?.(event.pointerId);
    };
    this.listeners = {
      pointerdown: event => this.onPointerDown(event),
      pointermove: event => this.onPointerMove(event),
      pointerup: release,
      pointercancel: release,
      wheel: event => this.onWheel(event),
      keydown: event => this.onKeyDown(event)
    };
    Object.entries(this.listeners).forEach(([type, listener]) => canvas.addEventListener(type, listener, { passive: false }));
  }

  onPointerDown(event) {
    this.canvas.focus({ preventScroll: true });
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.canvas.setPointerCapture?.(event.pointerId);
  }

  onPointerMove(event) {
    if (!this.pointers.has(event.pointerId)) return;
    const before = measurePointers(this.pointers);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = measurePointers(this.pointers);
    this.view.moveBy(after.x - before.x, after.y - before.y);
    if (before.spread) this.view.zoomAt(after.spread / before.spread, after.x, after.y);
  }

  /**
   * The page scrolls over a map until the map is in use (clicked or focused);
   * holding Ctrl always zooms, which is also what a trackpad pinch sends.
   */
  shouldZoomOnWheel(event) {
    return event.ctrlKey || event.metaKey || document.activeElement === this.canvas ||
      Boolean(this.canvas.closest(':fullscreen, .is-maximized'));
  }

  onWheel(event) {
    if (!this.shouldZoomOnWheel(event)) {
      this.canvas.dispatchEvent(new CustomEvent('map-wheel-ignored', { bubbles: true }));
      return;
    }
    event.preventDefault();
    const pixels = event.deltaMode === 1 ? event.deltaY * WHEEL_LINE_HEIGHT : event.deltaY;
    const delta = Math.max(-MAX_WHEEL_DELTA, Math.min(MAX_WHEEL_DELTA, pixels));
    this.view.zoomAt(Math.exp(-delta * WHEEL_ZOOM_RATE), event.clientX, event.clientY);
  }

  onKeyDown(event) {
    const action = event.ctrlKey || event.metaKey || event.altKey ? null : KEYS[event.key];
    if (!action) return;
    action(this.view);
    event.preventDefault();
    event.stopPropagation();
  }

  dispose() {
    Object.entries(this.listeners).forEach(([type, listener]) => this.canvas.removeEventListener(type, listener));
  }
}
