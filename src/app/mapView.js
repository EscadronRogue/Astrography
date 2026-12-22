/**
 * @file A map: a WebGL canvas with stars, text and named layers, a canvas on top of it for
 * rings and the legend, star picking and resizing. The 3D map, the globe and the flat sky
 * map are the same thing seen through different projections (see render/projections/), and
 * how things look follows the same rules (see render/mapStyle.js).
 */
import * as THREE from '../vendor/three.js';
import { drawEmblem } from '../features/empires/emblems.js';
import { ROUTE_COLOR } from '../features/filters/pipeline/legend.js';
import { StarLayer } from '../render/layers/starLayer.js';
import { MapControls } from '../render/interactions/mapControls.js';
import { disposeObject3D } from '../render/engine/renderUtils.js';
import { RING_GAP, SPACE_COLOR, getStarRadius, getStarScale } from '../render/mapStyle.js';
import { configureRendererForCanvas, getClampedDevicePixelRatio } from '../shared/canvasSizing.js';
import { directionToCartesian, fromEquatorFrame, toEquatorFrame } from '../shared/celestialFrame.js';
import { getFrameKey } from '../shared/viewpoint.js';
import { requestRenderIfAvailable } from '../shared/renderScheduler.js';
import { addWebGLContextLossHandlers, assertWebGLAvailable } from '../shared/webglSupport.js';
import { drawLegend, layoutLegend } from '../render/layers/legend.js';
import { MapCard } from '../ui/mapCard.js';

const SELECTED_COLOR = '#ffd58a';
const HOVERED_COLOR = '#f2f5fb';
/** So many of the best-known stars get their name placed before all other text. */
const MAIN_STAR_COUNT = 15;
/** Pixels, more than any star at the edge of the globe needs. */
const STAR_LIFT = 30;
/** What is closer to the middle than this share of the view counts as in view, with some space around it. */
const NEAR_VIEW = 0.75;
/** Diameter of emblems that stand alone, in pixels. */
const EMBLEM_SIZE = 32;
/** Radius of the mark at the foot of a star in the 3D map, and the shortest line with its length beside it, in pixels. */
const FOOT_SIZE = 6;
const MIN_HEIGHT_LINE = 34;

export class MapView {
  /**
   * @param {string} options.canvasId
   * @param {Object} options.projection - SPACE, GLOBE or FLAT.
   * @param {Object} options.state - The state of the app.
   */
  constructor({ canvasId, projection, state }) {
    assertWebGLAvailable();
    this.canvas = document.getElementById(canvasId);
    this.projection = projection;
    this.state = state;
    this.scene = new THREE.Scene();
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setClearColor(SPACE_COLOR, 1);

    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.className = 'map-overlay';
    this.overlayCanvas.setAttribute('aria-hidden', 'true');
    this.canvas.insertAdjacentElement('afterend', this.overlayCanvas);
    this.overlayContext = this.overlayCanvas.getContext('2d');
    /** Says what the pointer is on and what is selected. */
    this.card = new MapCard(this.canvas.parentElement);
    /** Finds the sea or continent at a point, see createPlaceFinder(). */
    this.placeFinder = null;
    /** Finds and outlines the space around stars, see drawTerritories(). */
    this.territories = null;
    this.territoryRound = 0;

    this.starLayer = new StarLayer({ lift: projection.isSky ? STAR_LIFT : 0 });
    this.text = projection.createText(this.starLayer.uniforms);
    this.text.onPictureLoad = () => this.requestRender();
    this.scene.add(this.starLayer.group, this.text.group);
    this.addGround();
    this.tools = this.canvas.parentElement.querySelector('.map-tools');
    /** Drawn layers by name: { signature, object }. */
    this.layers = new Map();
    this.starSet = new Set();
    this.legend = [];
    this.emblems = [];
    this.hoveredStar = null;
    /** Stars at which the route stops. */
    this.route = [];
    this.renderDirty = true;
    this.workTimer = 0;
    this.size = configureRendererForCanvas(this.renderer, this.canvas);
    this.resizeOverlay();

    this.view = projection.createCamera({ canvas: this.canvas, onChange: () => this.requestRender() });
    this.controls = new MapControls(this.view, this.canvas);
    this.observeSize();
    this.webglContextDisposer = addWebGLContextLossHandlers(this.canvas, {
      onLost: () => { this.renderDirty = false; },
      onRestored: () => this.requestRender()
    });
  }

  get camera() {
    return this.view.camera;
  }

  getStarPosition(star) {
    return this.projection.getStarPosition(star);
  }

  /* ---- Contents ---- */

  addGround() {
    const { ground = null, picture = null } = this.projection.createGround?.() ?? {};
    Object.assign(this, { ground, picture });
    [ground, picture].filter(Boolean).forEach((object, index) => {
      object.renderOrder = index - 2;
      this.scene.add(object);
    });
  }

  /** A see-through globe also shows its far side. */
  setSurfaceOpaque(isOpaque) {
    this.ground.visible = isOpaque;
    this.view.isSurfaceOpaque = isOpaque;
    this.requestRender();
  }

  /** False while the map is switched off. */
  get isVisible() {
    return this.canvas.clientWidth > 0;
  }

  requestRender() {
    requestRenderIfAvailable(this);
  }

  /**
   * @param {Array} stars
   * @param {Array} names - From getStarNames(). Those of stars that are not shown are left out.
   * @param {Function} [getStrength] - (star) → { star, name } from 0 to 1, for the disc and the name.
   */
  setStars(stars, names, getStrength = () => ({ star: 1, name: 1 })) {
    this.starSet = new Set(stars);
    if (!this.starSet.has(this.hoveredStar)) this.hoveredStar = null;
    this.starLayer.setStars(stars, star => this.getStarPosition(star), star => getStrength(star).star);
    this.text.setDiscs(stars.map(star => {
      const { x, y, z } = this.getStarPosition(star);
      return { x, y, z, star, radius: star.displaySize ?? 1 };
    }));
    const labels = names.filter(({ star }) => this.starSet.has(star)).map((name, index) => {
      const { x, y, z } = this.getStarPosition(name.star);
      return { ...name, x, y, z, alpha: name.alpha * getStrength(name.star).name, mayCoverStars: index < MAIN_STAR_COUNT };
    });
    this.text.setLabels('main-stars', labels.slice(0, MAIN_STAR_COUNT));
    this.text.setLabels('stars', labels.slice(MAIN_STAR_COUNT));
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

  /** Names of areas, see AreaText.setAreas(). */
  setAreas(areas, createCast) {
    this.text.setAreas(areas.map(area => ({ ...area, frame: `${getFrameKey()}|${area.frame ?? ''}` })), createCast);
    this.requestRender();
  }

  /** The space around stars: { find, buildOutline }, or null while it is not shown. */
  setTerritories(territories) {
    this.territories = territories;
    this.territoryRound += 1;
    this.outlineTerritory(null);
  }

  setLabelOpacity(source, opacity) {
    this.text.setOpacity(source, opacity);
    this.requestRender();
  }

  /** The stars at which a route stops. Their names stand out, and both ends have a ring. */
  setRoute(stops) {
    this.route = stops;
    this.requestRender();
  }

  /** Emblems at places of the scene, as { empire, place, alpha }. Those of written names are drawn above them. */
  setEmblems(emblems) {
    this.emblems = emblems;
    this.requestRender();
  }

  /** Entries of the legend, see layoutLegend(). */
  setLegend(items) {
    this.legend = items;
    this.updateCovered();
    this.requestRender();
  }

  updateCovered() {
    const legend = layoutLegend(this.overlayContext, this.legend, this.size.width, this.size.height);
    this.view.setCovered(legend ? this.size.height - legend.y : 0);
  }

  /**
   * Shows an object under a name, replacing the one shown before. `build` only
   * runs when the signature changed; it may return null for "nothing to show".
   */
  setLayer(name, contents, build) {
    const signature = `${getFrameKey()}|${contents}`;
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

  setLayerOpacity(name, opacity) {
    this.layers.get(name)?.object?.traverse(({ material }) => {
      if (material?.uniforms?.opacity) material.uniforms.opacity.value = opacity;
      else if (material) material.opacity = opacity;
    });
    this.requestRender();
  }

  /** Shown distances from the viewpoint, for layers whose materials have a `range` uniform. */
  setLayerRange(name, from, to) {
    this.layers.get(name)?.object?.traverse(child => child.material?.uniforms?.range?.value.set(from, to));
    this.requestRender();
  }

  /** Shows the shared picture of the sky overlays on the ground. */
  setSkyOverlay({ texture, isEmpty }) {
    if (this.picture.material.map !== texture) {
      this.picture.material.map = texture;
      this.picture.material.needsUpdate = true;
    }
    this.picture.visible = !isEmpty;
    this.requestRender();
  }

  /** The part of the sky in the middle of the view, whatever the base plane. Null unless the user has moved the map. */
  getMiddle() {
    if (!this.projection.isSky || !this.view.hasUserMoved) return null;
    const { longitude, latitude } = this.projection.toDirection(this.camera.position);
    return toEquatorFrame(directionToCartesian(longitude, latitude));
  }

  /** Brings a result of getMiddle() back there. */
  setMiddle(middle) {
    if (!middle) return;
    const { x, y, z } = fromEquatorFrame(middle);
    this.view.focus(this.projection.getPlace(new THREE.Vector3(x, y, z)), this.view.getZoom());
  }

  /** Turns the globe if a star is on its far side. */
  turnTo(star) {
    const position = this.getStarPosition(star);
    if (this.isVisible && this.view.getVisibility(position.x, position.y, position.z) < 0.5) this.view.focus(position, this.view.getZoom());
  }

  /* ---- Picking ---- */

  /** The star under a point of the page, within `tolerance` pixels of its disc or on its name. */
  pickStar(clientX, clientY, tolerance = 6) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const project = this.view.getProjector(this.camera, rect.width, rect.height, { x, y });
    const depths = this.view.getDepths();
    const point = {};
    let best = null;
    let bestScore = Infinity;

    this.starLayer.stars.forEach(star => {
      const position = this.getStarPosition(star);
      if (!project(position.x, position.y, position.z, point)) return;
      const distance = Math.hypot(point.x - x, point.y - y);
      const radius = this.starLayer.getRadiusOnScreen(star, point.depth, depths);
      if (distance > radius + tolerance) return;
      if (this.view.getVisibility(position.x, position.y, position.z) <= 0.05) return;
      // On a disc the star in front wins, otherwise the closest disc edge.
      const score = distance <= radius ? point.depth * 1e-6 - 1 : distance - radius;
      if (score < bestScore) {
        bestScore = score;
        best = star;
      }
    });

    return bestScore < 0 ? best : this.pickLabel(clientX, clientY)?.star ?? best;
  }

  /** The star system in whose space a point of the page lies, if that is shown, or null. */
  pickTerritory(clientX, clientY) {
    return this.territories?.find(this.view, clientX, clientY) ?? null;
  }

  /** Shows the edges of the space around the system that the pointer is on, or nothing with null. */
  outlineTerritory(system) {
    const name = this.territories && system ? system.name : null;
    this.setLayer('territory-outline', name && `${name}:${this.territoryRound}`, () => (name ? this.territories.buildOutline(system) : null));
  }

  /** Name of the sea or continent at a point of the page, or null. */
  pickPlace(clientX, clientY) {
    return this.placeFinder?.(this.view, clientX, clientY) ?? null;
  }

  pickLabel(clientX, clientY) {
    const { left, top, width, height } = this.canvas.getBoundingClientRect();
    const [x, y] = [clientX - left, clientY - top];
    return this.text.findLabelAt(x, y, {
      project: this.view.getProjector(this.camera, width, height, { x, y }),
      isVisible: ({ x: right, y: up, z }) => this.view.getVisibility(right, up, z) > 0.05
    });
  }

  /** Position of a star on the canvas in CSS pixels, or null if it is not in view. */
  getScreenPoint(star) {
    const position = this.getStarPosition(star);
    const { width, height } = this.size;
    const point = {};
    if (!this.starSet.has(star) || !this.view.getProjector(this.camera, width, height)(position.x, position.y, position.z, point)) return null;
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
    this.prepare();
    this.renderScene(this.renderer, this.camera);
    this.drawOverlay(this.overlayContext, this.camera, this.size.width, this.size.height, this.overlayRatio);
  }

  /** Adapts everything that depends on the view before it is drawn. */
  prepare() {
    this.starLayer.setScale(getStarScale({
      zoom: this.view.getZoom(), starCount: this.starSet.size, mapSize: this.view.getMapSize()
    }));
    this.camera.userData.depths = this.view.getDepths();
    const selected = this.state.selectedStarData;
    const others = [this.hoveredStar, ...this.route].filter(star => star && star !== selected);
    this.text.setFocus([...new Set(others), ...(selected ? [selected] : [])]);
    // Some text comes and goes slowly, so drawing goes on until it is settled.
    if (this.text.update(this.getTextView())) this.requestRender();
    else this.workAhead();
  }

  /** Prepares text between frames, in small parts that do not hold up the page. */
  workAhead() {
    this.workTimer ||= setTimeout(() => {
      this.workTimer = 0;
      if (this.text.prepareNext()) this.workAhead();
    });
  }

  /** What the text needs to know about the view, see SkyText.update() and SpaceText.update(). */
  getTextView() {
    const { width, height } = this.size;
    const zoom = this.view.getZoom();
    const map = { starCount: this.starSet.size, mapSize: this.view.getMapSize() };
    const starScale = getStarScale({ ...map, zoom });
    const project = this.view.getProjector(this.camera, width, height);
    const point = {};
    return {
      width,
      height,
      zoom,
      minZoom: this.view.getMinZoom(),
      unit: this.view.getUnit(),
      viewer: this.view.camera.position,
      camera: this.camera,
      mapSize: map.mapSize,
      reference: this.view.getDepths().reference,
      project,
      isInView: ({ x, y, z }) => this.view.getVisibility(x, y, z) > 0.5 && project(x, y, z, point) &&
        Math.abs(point.x / width - 0.5) < NEAR_VIEW && Math.abs(point.y / height - 0.5) < NEAR_VIEW,
      viewKey: [...this.camera.matrixWorld.elements, ...this.camera.projectionMatrix.elements, width, height].join(),
      isFlat: this.projection.name === 'flat',
      /** Width after which a map repeats itself, if it does. */
      round: this.projection.size?.width ?? 0,
      now: performance.now(),
      firstStar: this.state.selectedStarData,
      reserved: this.getReservedBoxes(),
      getRadius: (size, atZoom = zoom, perspective = 1) => (
        getStarRadius(size, atZoom === zoom ? starScale : getStarScale({ ...map, zoom: atZoom }), perspective)
      )
    };
  }

  /** Where text would be hidden under the legend or the buttons. */
  getReservedBoxes() {
    const legend = layoutLegend(this.overlayContext, this.legend, this.size.width, this.size.height);
    const boxes = legend ? [legend] : [];
    if (this.tools) {
      const { offsetLeft: x, offsetTop: y, offsetWidth: width, offsetHeight: height } = this.tools;
      boxes.push({ x, y, width, height });
    }
    return boxes;
  }

  /** Draws the scene with a camera of this map onto the screen or into a picture. */
  renderScene(renderer, camera) {
    this.view.render(renderer, this.scene, camera);
  }

  /**
   * Draws rings and the legend. Sizes are in CSS pixels, multiplied by `ratio`.
   * An export draws them onto the picture of the map and leaves out the hover ring.
   */
  drawOverlay(context, camera, width, height, ratio, { isExport = false } = {}) {
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (!isExport) context.clearRect(0, 0, width, height);
    const legend = layoutLegend(context, this.legend, width, height);
    const project = this.view.getProjector(camera, width, height);
    context.textAlign = 'left';

    [this.route[0], this.route.at(-1)].forEach(star => this.drawRing(context, star, project, camera, ROUTE_COLOR, 1.3));
    if (!isExport && this.hoveredStar !== this.state.selectedStarData) {
      this.drawHeight(context, this.hoveredStar, project, HOVERED_COLOR);
      this.drawRing(context, this.hoveredStar, project, camera, HOVERED_COLOR, 1.1);
    }
    this.drawHeight(context, this.state.selectedStarData, project, SELECTED_COLOR);
    this.drawRing(context, this.state.selectedStarData, project, camera, SELECTED_COLOR, 1.5);
    this.drawEmblems(context, project, camera);
    if (legend) drawLegend(context, legend);
    this.projection.drawScale?.(context, camera, width, height, legend);
  }

  /** Emblems of empires where setEmblems() put them, for maps on which other names lie on the ground. */
  drawEmblems(context, project, camera) {
    const point = {};
    const round = this.projection.size?.width;
    this.emblems.forEach(({ empire, place: { x, y, z }, alpha }) => {
      // On a map that repeats itself, the repetition closest to the viewer counts.
      const shift = round ? Math.round((camera.position.x - x) / round) * round : 0;
      if (!project(x + shift, y, z, point)) return;
      context.globalAlpha = 0.85 * alpha * this.view.getVisibility(x, y, z, camera);
      drawEmblem(context, empire, point.x, point.y - EMBLEM_SIZE * 0.8, EMBLEM_SIZE, () => this.requestRender());
      context.globalAlpha = 1;
    });
  }

  /**
   * Shows where a star of the 3D map is in depth: a line down or up to the plane of the rings, with its length, and one
   * from there to the middle.
   */
  drawHeight(context, star, project, color) {
    if (this.projection.isSky || !this.layers.get('grid')?.object || !star || !this.starSet.has(star)) return;
    const { x, y, z } = this.getStarPosition(star);
    const [top, foot, middle] = [{}, {}, {}];
    if (!project(x, y, z, top) || !project(x, 0, z, foot) || !project(0, 0, 0, middle)) return;
    const drawLine = (points, alpha) => {
      context.globalAlpha = alpha;
      context.beginPath();
      points.forEach((point, index) => context[index ? 'lineTo' : 'moveTo'](point.x, point.y));
      context.stroke();
    };
    context.strokeStyle = color;
    context.lineWidth = 1;
    // A small circle that lies in the plane shows how the plane is tilted.
    const radius = FOOT_SIZE / foot.scale;
    drawLine(Array.from({ length: 25 }, (_, index) => {
      const point = {};
      project(x + radius * Math.cos(index * Math.PI / 12), 0, z + radius * Math.sin(index * Math.PI / 12), point);
      return point;
    }), 0.8);
    drawLine([middle, foot], 0.3);
    drawLine([top, foot], 0.8);
    const length = Math.hypot(top.x - foot.x, top.y - foot.y);
    if (length > MIN_HEIGHT_LINE) {
      context.globalAlpha = 0.9;
      context.fillStyle = color;
      context.font = '11px Inter, sans-serif';
      context.textBaseline = 'middle';
      const place = [`${Math.abs(y).toFixed(1)} LY`, (top.x + foot.x) / 2 + 6, (top.y + foot.y) / 2];
      // A dark edge, because names of stars can lie behind it.
      context.strokeStyle = '#070a12';
      context.lineWidth = 3;
      context.strokeText(...place);
      context.fillText(...place);
    }
    context.globalAlpha = 1;
  }

  drawRing(context, star, project, camera, color, lineWidth) {
    if (!star || !this.starSet.has(star)) return;
    const { x, y, z } = this.getStarPosition(star);
    const point = {};
    if (!project(x, y, z, point)) return;
    context.globalAlpha = this.view.getVisibility(x, y, z, camera);
    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.beginPath();
    context.arc(point.x, point.y, this.starLayer.getRadiusOnScreen(star, point.depth, this.view.getDepths()) + RING_GAP, 0, Math.PI * 2);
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
    // The card of a star can lie below the map in the same box.
    this.overlayCanvas.style.height = `${this.size.height}px`;
  }

  onResize() {
    if (!this.isVisible) return;
    this.size = configureRendererForCanvas(this.renderer, this.canvas);
    this.resizeOverlay();
    this.view.resize(this.size);
    this.updateCovered();
    // Setting the size clears the canvas, so redraw right away instead of showing an empty frame.
    this.renderDirty = false;
    this.render();
  }

  dispose() {
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.starInteractionDisposer?.();
    clearTimeout(this.workTimer);
    this.controls.dispose();
    this.webglContextDisposer();
    this.starLayer.dispose();
    this.text.dispose();
    this.layers.forEach(({ object }) => disposeObject3D(object));
    this.layers.clear();
    this.overlayCanvas.remove();
    this.card.remove();
    this.renderer.dispose();
  }
}
