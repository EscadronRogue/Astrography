/**
 * @file The flat (equirectangular) sky map.
 */
import * as THREE from '../vendor/three.js';
import { MapView } from './mapView.js';
import { TwoDControls } from '../render/interactions/cameraControls.js';
import { getSkyPosition } from '../render/layers/skyPaths.js';
import { EQUIRECT_HEIGHT, EQUIRECT_WIDTH } from '../shared/uvUtils.js';

const MARGIN = 1.04;
const MAX_ZOOM = 24;
const TICK_COLOR = '#8d99b5';
const TICK_HEIGHT = 16;

export class UVMapManager extends MapView {
  constructor(options) {
    super(options);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100);
    this.camera.position.set(0, 0, 10);
    this.scene.add(this.camera);

    const background = new THREE.Mesh(
      new THREE.PlaneGeometry(EQUIRECT_WIDTH, EQUIRECT_HEIGHT),
      new THREE.MeshBasicMaterial({ color: 0x0b1122, depthTest: false, depthWrite: false })
    );
    background.renderOrder = -2;
    this.scene.add(background);

    this.skySurface = new THREE.Mesh(
      background.geometry,
      new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false })
    );
    this.skySurface.renderOrder = -1;
    this.scene.add(this.skySurface);

    this.controls = new TwoDControls(this.camera, this.canvas, {
      requestRender: () => this.requestRender(),
      minZoom: 1,
      maxZoom: MAX_ZOOM,
      bounds: { width: EQUIRECT_WIDTH, height: EQUIRECT_HEIGHT },
      onZoom: () => this.updateStarSize()
    });
    this.updateCameraAspect(this.camera, this.size.width, this.size.height);
  }

  getStarPosition(star) {
    return star.equirectPosition;
  }

  /** At zoom 1 the whole map just fits the view. */
  updateCameraAspect(camera, width, height) {
    const aspect = width / height;
    const viewHeight = Math.max(EQUIRECT_HEIGHT, EQUIRECT_WIDTH / aspect) * MARGIN;
    camera.top = viewHeight / 2;
    camera.bottom = -viewHeight / 2;
    camera.right = viewHeight * aspect / 2;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    this.controls?.keepInBounds();
  }

  /** Stars grow slower than the map, so zooming in pulls crowded stars apart. */
  updateStarSize() {
    this.starLayer.setSizeFactor(this.getCrowdingFactor() / Math.sqrt(this.camera?.zoom ?? 1));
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

  /** Baseline of the hours: below the map or, when that is out of view, above the legend. */
  getHourBaseline(camera, height, legend) {
    const viewHeight = (camera.top - camera.bottom) / camera.zoom;
    const mapBottom = (0.5 + (EQUIRECT_HEIGHT / 2 + camera.position.y) / viewHeight) * height;
    return Math.min((legend?.y ?? height) - 6, mapBottom + 14);
  }

  getReservedBoxes(legend, isExport) {
    const { width, height } = this.size;
    const y = this.getHourBaseline(this.camera, height, legend) - TICK_HEIGHT + 4;
    return [...super.getReservedBoxes(legend, isExport), { x: 0, y, width, height: TICK_HEIGHT }];
  }

  /** RA and Dec values along the edges, kept in view while the map is moved. */
  drawOverlay(context, camera, width, height, ratio, options = {}) {
    const legend = super.drawOverlay(context, camera, width, height, ratio, options);
    const viewWidth = (camera.right - camera.left) / camera.zoom;
    const viewHeight = (camera.top - camera.bottom) / camera.zoom;
    const toScreen = ({ x, y }) => ({
      x: ((x - camera.position.x) / viewWidth + 0.5) * width,
      y: (0.5 - (y - camera.position.y) / viewHeight) * height
    });
    const topLeft = toScreen({ x: -EQUIRECT_WIDTH / 2, y: EQUIRECT_HEIGHT / 2 });
    const bottomRight = toScreen({ x: EQUIRECT_WIDTH / 2, y: -EQUIRECT_HEIGHT / 2 });
    const raY = this.getHourBaseline(camera, height, legend);
    const decX = Math.max(4, topLeft.x + 4);

    context.save();
    context.font = '500 10.5px "Inter", system-ui, sans-serif';
    context.fillStyle = TICK_COLOR;
    context.strokeStyle = 'rgba(5, 8, 16, 0.85)';
    context.lineWidth = 3;
    const drawText = (text, x, y) => {
      context.strokeText(text, x, y);
      context.fillText(text, x, y);
    };
    context.textAlign = 'center';
    for (let hour = 0; hour <= 24; hour += 2) {
      const x = topLeft.x + (hour / 24) * (bottomRight.x - topLeft.x);
      if (x > 34 && x < width - 12) drawText(`${hour % 24}h`, x, raY);
    }
    context.textAlign = 'left';
    for (let degrees = -60; degrees <= 60; degrees += 30) {
      const { y } = toScreen(getSkyPosition(0, degrees * Math.PI / 180, this.mapType));
      if (y > 12 && y < height - 20) drawText(`${degrees > 0 ? '+' : degrees < 0 ? '−' : ''}${Math.abs(degrees)}°`, decX, y - 3);
    }
    context.restore();
    return legend;
  }
}
