/**
 * @file What every map has in common: a WebGL canvas with stars, text and named
 * layers, a canvas on top of it for rings and the legend, star picking and resizing.
 */
import * as THREE from '../vendor/three.js';
import { StarLayer } from '../render/layers/starLayer.js';
import { createProjector } from '../render/engine/screenSpace.js';
import { disposeObject3D } from '../render/engine/renderUtils.js';
import { configureRendererForCanvas, getClampedDevicePixelRatio } from '../shared/canvasSizing.js';
import { requestRenderIfAvailable } from '../shared/renderScheduler.js';
import { addWebGLContextLossHandlers, assertWebGLAvailable } from '../shared/webglSupport.js';
import { getStarLabels } from '../features/labels/starLabels.js';
import { drawLegend, layoutLegend } from '../render/layers/legend.js';

export const MAP_BACKGROUND = 0x070a12;
const SELECTED_COLOR = '#ffd58a';
const HOVERED_COLOR = '#f2f5fb';
/** So many of the best-known stars get their name placed before all other text. */
const MAIN_STAR_COUNT = 15;
/** Up to this many stars fit on the sky maps at their full size. */
const UNCROWDED_STAR_COUNT = 600;

export class MapView {
  constructor({ canvasId, mapType, state, starSizeFactor = 1 }) {
    assertWebGLAvailable();
    this.canvas = document.getElementById(canvasId);
    this.mapType = mapType;
    this.state = state;
    this.scene = new THREE.Scene();
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setClearColor(MAP_BACKGROUND, 1);

    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.className = 'map-overlay';
    this.overlayCanvas.setAttribute('aria-hidden', 'true');
    this.canvas.insertAdjacentElement('afterend', this.overlayCanvas);
    this.overlayContext = this.overlayCanvas.getContext('2d');

    this.starLayer = new StarLayer({ sizeFactor: starSizeFactor });
    this.scene.add(this.starLayer.group);
    this.text = this.createText(this.starLayer.uniforms);
    this.scene.add(this.text.group);
    this.tools = this.canvas.parentElement.querySelector('.map-tools');
    /** Drawn layers by name: { signature, object }. */
    this.layers = new Map();
    this.starSet = new Set();
    this.legend = [];
    this.hoveredStar = null;
    this.renderDirty = true;
    this.size = configureRendererForCanvas(this.renderer, this.canvas);
    this.resizeOverlay();

    this.observeSize();
    this.webglContextDisposer = addWebGLContextLossHandlers(this.canvas, {
      onLost: () => { this.renderDirty = false; },
      onRestored: () => this.requestRender()
    });
  }

  /* ---- Overridden by the individual maps ---- */

  /** The SkyText or SpaceText of this map. Its text follows the size of the stars in `uniforms`. */
  createText() {
    throw new Error(`The map ${this.mapType} has no text.`);
  }

  /** What the text needs to know about the view, see SkyText.update() and SpaceText.update(). */
  getTextView() {
    return {};
  }

  /** Scene position of a star on this map. */
  getStarPosition(star) {
    return star.truePosition;
  }

  /** 0 (hidden) to 1 for stars and rings at a scene position. */
  getVisibility() {
    return 1;
  }

  /** Sky maps have a fixed area, so many stars have to share it as smaller dots. */
  getCrowdingFactor() {
    return Math.min(1, (UNCROWDED_STAR_COUNT / Math.max(1, this.starSet.size)) ** 0.25);
  }

  /** Factor for the size of stars at a zoom. Overridden by the sky maps. */
  getStarSizeFactor() {
    return 1;
  }

  updateStarSize() {
    this.starLayer.setSizeFactor(this.getStarSizeFactor(this.getZoom()));
  }

  /** 1 when the whole map is in view, more when it is closer. */
  getZoom() {
    return 1;
  }

  /** Scene units up to which the stars of one system share a name. */
  getMergeDistance() {
    return 0;
  }

  updateCameraAspect(camera, width, height) {
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  /* ---- Contents ---- */

  /** False while the map is switched off. */
  get isVisible() {
    return this.canvas.clientWidth > 0;
  }

  requestRender() {
    requestRenderIfAvailable(this);
  }

  setStars(stars) {
    this.starSet = new Set(stars);
    if (!this.starSet.has(this.hoveredStar)) this.hoveredStar = null;
    this.updateStarSize();
    this.starLayer.setStars(stars, star => this.getStarPosition(star));
    const labels = getStarLabels(stars, star => this.getStarPosition(star), this.getMergeDistance());
    this.text.setLabels('main-stars', labels.slice(0, MAIN_STAR_COUNT));
    this.text.setLabels('stars', labels.slice(MAIN_STAR_COUNT));
    this.text.setDiscs(labels);
    this.requestRender();
  }

  setStarOpacity(opacity) {
    this.starLayer.setOpacity(opacity);
  }

  setStarNameOpacity(opacity) {
    this.text.setOpacity('main-stars', opacity);
    this.text.setOpacity('stars', opacity);
  }

  setLabels(source, labels) {
    this.text.setLabels(source, labels);
    this.requestRender();
  }

  setLabelOpacity(source, opacity) {
    this.text.setOpacity(source, opacity);
    this.requestRender();
  }

  /** Entries of the legend, see layoutLegend(). */
  setLegend(items) {
    this.legend = items;
    this.requestRender();
  }

  /**
   * Shows an object under a name, replacing the one shown before. `build` only
   * runs when the signature changed; it may return null for "nothing to show".
   */
  setLayer(name, signature, build) {
    const current = this.layers.get(name);
    if (current?.signature === signature) return false;
    if (current?.object) {
      this.scene.remove(current.object);
      disposeObject3D(current.object);
    }
    const object = build();
    this.layers.set(name, { signature, object });
    if (object) this.scene.add(object);
    this.requestRender();
    return true;
  }

  getLayerNames() {
    return Array.from(this.layers.keys());
  }

  /** For layers whose materials have an `opacity` uniform. */
  setLayerOpacity(name, opacity) {
    this.layers.get(name)?.object?.traverse(child => {
      if (child.material?.uniforms?.opacity) child.material.uniforms.opacity.value = opacity;
    });
    this.requestRender();
  }

  /** Shows the shared picture of the sky overlays on `skySurface`, which each sky map provides. */
  setSkyOverlay({ texture, isEmpty }) {
    if (this.skySurface.material.map !== texture) {
      this.skySurface.material.map = texture;
      this.skySurface.material.needsUpdate = true;
    }
    this.skySurface.visible = !isEmpty;
    this.requestRender();
  }

  /* ---- Picking ---- */

  /** The star under a point of the page, within `tolerance` pixels of its disc or on its name. */
  pickStar(clientX, clientY, tolerance = 6) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const project = this.getProjector(this.camera, rect.width, rect.height, { x, y });
    const point = {};
    let best = null;
    let bestScore = Infinity;

    this.starLayer.stars.forEach(star => {
      const position = this.getStarPosition(star);
      if (!project(position.x, position.y, position.z, point)) return;
      const distance = Math.hypot(point.x - x, point.y - y);
      const radius = this.starLayer.getRadiusOnScreen(star, point.scale);
      if (distance > radius + tolerance) return;
      if (this.getVisibility(position.x, position.y, position.z, point.depth) <= 0.05) return;
      // On a disc the star in front wins, otherwise the closest disc edge.
      const score = distance <= radius ? point.depth * 1e-6 - 1 : distance - radius;
      if (score < bestScore) {
        bestScore = score;
        best = star;
      }
    });

    if (bestScore < 0) return best;
    return this.text.findStarAt(x, y, {
      project,
      isVisible: (position, depth) => this.getVisibility(position.x, position.y, position.z, depth) > 0.05
    }) ?? best;
  }

  /** Position of a star on the canvas in CSS pixels, or null if it is not in view. */
  getScreenPoint(star) {
    const position = this.getStarPosition(star);
    const { width, height } = this.size;
    const point = {};
    if (!this.starSet.has(star) || !this.getProjector(this.camera, width, height)(position.x, position.y, position.z, point)) return null;
    return point.x >= 0 && point.y >= 0 && point.x <= width && point.y <= height ? point : null;
  }

  setHoveredStar(star) {
    if (this.hoveredStar === star) return;
    this.hoveredStar = star;
    this.canvas.style.cursor = star ? 'pointer' : '';
    this.requestRender();
  }

  /* ---- Drawing ---- */

  render() {
    if (!this.isVisible) return;
    this.updateText();
    this.renderScene(this.renderer, this.camera);
    this.drawOverlay(this.overlayContext, this.camera, this.size.width, this.size.height, this.overlayRatio);
  }

  /** Draws the scene with a camera of this map onto the screen or into a picture. */
  renderScene(renderer, camera) {
    renderer.render(this.scene, camera);
  }

  /** Projects scene positions to CSS pixels. The flat map repeats and takes the copy closest to `pointer`. */
  getProjector(camera, width, height) {
    return createProjector(camera, width, height);
  }

  updateText() {
    const selected = this.state.selectedStarData;
    this.text.setFocus([
      this.hoveredStar !== selected && { star: this.hoveredStar, color: HOVERED_COLOR },
      { star: selected, color: SELECTED_COLOR }
    ].filter(focus => focus && focus.star));
    // Names of the 3D map come and go slowly, so it goes on drawing until they are settled.
    if (this.text.update(this.getTextView())) this.requestRender();
  }

  /**
   * Draws rings and the legend. Sizes are in CSS pixels, multiplied by `ratio`.
   * An export draws them onto the picture of the map and leaves out the hover ring.
   */
  drawOverlay(context, camera, width, height, ratio, { isExport = false } = {}) {
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (!isExport) context.clearRect(0, 0, width, height);
    const legend = layoutLegend(context, this.legend, width, height);
    const project = this.getProjector(camera, width, height);
    const getVisibility = (x, y, z, depth) => this.getVisibility(x, y, z, depth, camera);
    context.textAlign = 'left';

    if (!isExport && this.hoveredStar !== this.state.selectedStarData) {
      this.drawRing(context, this.hoveredStar, project, getVisibility, HOVERED_COLOR, 1.25);
    }
    this.drawRing(context, this.state.selectedStarData, project, getVisibility, SELECTED_COLOR, 2);
    if (legend) drawLegend(context, legend);
    return legend;
  }

  drawRing(context, star, project, getVisibility, color, lineWidth) {
    if (!star || !this.starSet.has(star)) return;
    const position = this.getStarPosition(star);
    const point = {};
    if (!project(position.x, position.y, position.z, point)) return;
    context.globalAlpha = getVisibility(position.x, position.y, position.z, point.depth);
    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.beginPath();
    context.arc(point.x, point.y, this.starLayer.getRadiusOnScreen(star, point.scale) + 5, 0, Math.PI * 2);
    context.stroke();
    context.globalAlpha = 1;
  }

  /* ---- Size and lifetime ---- */

  observeSize() {
    this.handleResize = () => this.onResize();
    if (typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(this.handleResize);
      this.resizeObserver.observe(this.canvas);
    }
    window.addEventListener('resize', this.handleResize);
  }

  resizeOverlay() {
    this.overlayRatio = getClampedDevicePixelRatio();
    this.overlayCanvas.width = Math.round(this.size.width * this.overlayRatio);
    this.overlayCanvas.height = Math.round(this.size.height * this.overlayRatio);
  }

  onResize() {
    if (!this.isVisible) return;
    this.size = configureRendererForCanvas(this.renderer, this.canvas);
    this.resizeOverlay();
    this.updateCameraAspect(this.camera, this.size.width, this.size.height);
    // Setting the size clears the canvas, so redraw right away instead of showing an empty frame.
    this.renderDirty = false;
    this.render();
  }

  dispose() {
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.starInteractionDisposer?.();
    this.controls?.dispose();
    this.webglContextDisposer();
    this.starLayer.dispose();
    this.text.dispose();
    this.layers.forEach(({ object }) => disposeObject3D(object));
    this.layers.clear();
    this.overlayCanvas.remove();
    this.renderer.dispose();
  }
}
