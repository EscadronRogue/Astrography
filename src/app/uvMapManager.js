/**
 * @file The flat (equirectangular) sky map. Sideways it goes on without an end:
 * past 24 hours of right ascension follow 0 hours.
 */
import * as THREE from '../vendor/three.js';
import { MapView } from './mapView.js';
import { TwoDControls } from '../render/interactions/cameraControls.js';
import { layoutLegend } from '../render/layers/legend.js';
import { getSkyPosition } from '../render/layers/skyPaths.js';
import { MIN_STAR_RADIUS_PX } from '../render/layers/starLayer.js';
import { SkyText } from '../render/text/mapText.js';
import { createFlatSurface } from '../render/text/skyLayout.js';
import { EQUIRECT_HEIGHT, EQUIRECT_WIDTH } from '../shared/uvUtils.js';

/** Free space above and below the map, as part of its height. */
const MARGIN = 1.04;
/** Copies next to the map that can come into view. */
const COPIES = Object.freeze([0, -1, 1]);
/** The ground lies on its own layer, because it covers all copies and is drawn once, below all of them. */
const GROUND_LAYER = 1;
const MAX_ZOOM = 24;
const TICK_COLOR = '#8d99b5';
/** Pixels of the darker strip below the degrees. */
const SHADE_WIDTH = 46;
/** Pixels between the map or the legend and the next text, with room for the hours. */
const HOUR_ROW = 20;
const SHADE_COLOR = '11, 17, 34';
/** Stars of a system this close together on the map share one name. */
const MERGE_DISTANCE = 0.12;

/** Darkens a box [x, y, width, height] along a line [fromX, fromY, toX, toY] by the given amounts, evenly spread. */
function drawShade(context, line, amounts, box) {
  const shade = context.createLinearGradient(...line);
  amounts.forEach((amount, index) => shade.addColorStop(index / (amounts.length - 1), `rgba(${SHADE_COLOR}, ${amount})`));
  context.fillStyle = shade;
  context.fillRect(...box);
}

/** A plane as wide as all copies, with the picture of the sky repeated on it. */
function createGroundGeometry() {
  const geometry = new THREE.PlaneGeometry(EQUIRECT_WIDTH * COPIES.length, EQUIRECT_HEIGHT);
  const uv = geometry.getAttribute('uv');
  for (let index = 0; index < uv.count; index += 1) uv.setX(index, uv.getX(index) * COPIES.length);
  return geometry;
}

export class UVMapManager extends MapView {
  constructor(options) {
    super(options);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100);
    this.camera.position.set(0, 0, 10);
    this.scene.add(this.camera);

    const background = new THREE.Mesh(
      createGroundGeometry(),
      new THREE.MeshBasicMaterial({ color: 0x0b1122, depthTest: false, depthWrite: false })
    );
    background.renderOrder = -2;
    background.layers.set(GROUND_LAYER);
    this.scene.add(background);

    this.skySurface = new THREE.Mesh(
      background.geometry,
      new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false })
    );
    this.skySurface.renderOrder = -1;
    this.skySurface.layers.set(GROUND_LAYER);
    this.scene.add(this.skySurface);

    this.controls = new TwoDControls(this.camera, this.canvas, {
      requestRender: () => this.requestRender(),
      minZoom: 1,
      maxZoom: MAX_ZOOM,
      bounds: { width: EQUIRECT_WIDTH, height: EQUIRECT_HEIGHT },
      onZoom: () => this.updateStarSize(),
      getCoveredShare: () => this.getCoveredShare()
    });
    this.updateCameraAspect(this.camera, this.size.width, this.size.height);
  }

  createText(uniforms) {
    return new SkyText('flat', createFlatSurface(EQUIRECT_WIDTH, EQUIRECT_HEIGHT), uniforms);
  }

  getStarPosition(star) {
    return star.equirectPosition;
  }

  getMergeDistance() {
    return MERGE_DISTANCE;
  }

  getZoom() {
    return this.camera?.zoom ?? 1;
  }

  getTextView() {
    return {
      zoom: this.getZoom(),
      minZoom: 1,
      unit: (this.camera.top - this.camera.bottom) / this.size.height,
      getRadius: (radius, zoom, unit) => Math.max(radius * this.getStarSizeFactor(zoom), MIN_STAR_RADIUS_PX * unit)
    };
  }

  /** At zoom 1 the whole map just fits the view. */
  updateCameraAspect(camera, width, height) {
    const aspect = width / height;
    const viewHeight = Math.max(EQUIRECT_HEIGHT * MARGIN, EQUIRECT_WIDTH / aspect);
    camera.top = viewHeight / 2;
    camera.bottom = -viewHeight / 2;
    camera.right = viewHeight * aspect / 2;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    this.controls?.keepInBounds();
  }

  /** Stars grow slower than the map, so zooming in pulls crowded stars apart. */
  getStarSizeFactor(zoom) {
    return this.getCrowdingFactor() / Math.sqrt(zoom);
  }

  /** Factors above 1 zoom in. */
  zoomBy(factor) {
    this.controls.zoomByFactor(factor);
  }

  resetView() {
    this.controls.setView(0, 0, 1);
  }

  focusStar(star) {
    const position = this.getStarPosition(star);
    if (position) this.controls.setView(position.x, position.y, Math.max(this.camera.zoom, 4), { byUser: true });
  }

  setLegend(items) {
    super.setLegend(items);
    this.controls.keepInBounds();
  }

  /** The legend and the hours above it cover the lower end of the view. */
  getCoveredShare() {
    const { width, height } = this.size;
    const legend = layoutLegend(this.overlayContext, this.legend, width, height);
    return (legend ? height - legend.y : 0) / height + HOUR_ROW / height;
  }

  /** Baseline of the hours: below the map or, when that is out of view, above the legend. */
  getHourBaseline(camera, height, legend) {
    const viewHeight = (camera.top - camera.bottom) / camera.zoom;
    const mapBottom = (0.5 + (EQUIRECT_HEIGHT / 2 + camera.position.y) / viewHeight) * height;
    return Math.min((legend?.y ?? height) - 6, mapBottom + 14);
  }

  /** Draws the ground and then every copy of the map that is in view. */
  renderScene(renderer, camera) {
    const { x } = camera.position;
    const reach = (camera.right - camera.left) / camera.zoom / 2 + EQUIRECT_WIDTH / 2;
    // Names and stars at the edge of one copy reach into the next.
    const overlap = EQUIRECT_WIDTH / 4;
    COPIES.filter(copy => Math.abs(copy * EQUIRECT_WIDTH - x) < reach + overlap).forEach((copy, index) => {
      camera.position.x = x - copy * EQUIRECT_WIDTH;
      camera.layers.set(0);
      if (index === 0) camera.layers.enable(GROUND_LAYER);
      renderer.autoClear = index === 0;
      renderer.render(this.scene, camera);
    });
    renderer.autoClear = true;
    camera.position.x = x;
  }

  getProjector(camera, width, height, pointer = null) {
    const project = super.getProjector(camera, width, height);
    const viewWidth = (camera.right - camera.left) / camera.zoom;
    const middle = camera.position.x + (pointer ? pointer.x / width - 0.5 : 0) * viewWidth;
    return (x, y, z, out) => project(x + Math.round((middle - x) / EQUIRECT_WIDTH) * EQUIRECT_WIDTH, y, z, out);
  }

  /** RA and Dec values along the edges, kept in view while the map is moved. */
  drawOverlay(context, camera, width, height, ratio, options = {}) {
    const legend = super.drawOverlay(context, camera, width, height, ratio, options);
    const viewWidth = (camera.right - camera.left) / camera.zoom;
    const viewHeight = (camera.top - camera.bottom) / camera.zoom;
    const hourY = this.getHourBaseline(camera, height, legend);
    // From a closer look on, every line of the grid gets its value.
    const isClose = camera.zoom >= 2;
    const hourWidth = EQUIRECT_WIDTH / 24;
    const hourStep = isClose ? 1 : 2;
    const toHour = x => (x + EQUIRECT_WIDTH / 2) / hourWidth;

    context.save();
    // Names pass below the values, which stay where they are.
    const mapTop = Math.max(0, (0.5 - (EQUIRECT_HEIGHT / 2 - camera.position.y) / viewHeight) * height);
    const mapBottom = Math.min(legend?.y ?? height, (0.5 + (EQUIRECT_HEIGHT / 2 + camera.position.y) / viewHeight) * height);
    drawShade(context, [0, 0, SHADE_WIDTH, 0], [0.9, 0.7, 0], [0, mapTop, SHADE_WIDTH, mapBottom - mapTop]);
    if (hourY < mapBottom) {
      const hourTop = hourY - 4 - HOUR_ROW / 2;
      drawShade(context, [0, hourTop, 0, hourTop + HOUR_ROW], [0, 0.85, 0.85, 0], [0, hourTop, width, HOUR_ROW]);
    }
    context.font = '500 10.5px "Inter", system-ui, sans-serif';
    context.fillStyle = TICK_COLOR;
    context.strokeStyle = 'rgba(5, 8, 16, 0.85)';
    context.lineWidth = 3;
    const drawText = (text, x, y) => {
      context.strokeText(text, x, y);
      context.fillText(text, x, y);
    };
    context.textAlign = 'center';
    const firstHour = Math.ceil(toHour(camera.position.x - viewWidth / 2) / hourStep) * hourStep;
    for (let hour = firstHour; hour <= toHour(camera.position.x + viewWidth / 2); hour += hourStep) {
      const x = (((hour * hourWidth - EQUIRECT_WIDTH / 2) - camera.position.x) / viewWidth + 0.5) * width;
      if (x > 34 && x < width - 12) drawText(`${((hour % 24) + 24) % 24}h`, x, hourY);
    }
    context.textAlign = 'left';
    const degreeStep = isClose ? 15 : 30;
    for (let degrees = -90 + degreeStep; degrees < 90; degrees += degreeStep) {
      const position = getSkyPosition(0, degrees * Math.PI / 180, this.mapType);
      const y = (0.5 - (position.y - camera.position.y) / viewHeight) * height;
      if (y > 12 && y < (legend?.y ?? height) - 14) drawText(`${degrees > 0 ? '+' : degrees < 0 ? '−' : ''}${Math.abs(degrees)}°`, 5, y - 3);
    }
    context.restore();
    return legend;
  }
}
