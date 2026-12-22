/**
 * @file The flat (equirectangular) sky map. Sideways it goes on without an end:
 * past its right edge follows the left one.
 */
import * as THREE from '../../vendor/three.js';
import { directionToCartesian, equatorialToCartesian, formatLongitude, wrapRightAscension } from '../../shared/celestialFrame.js';
import { GLOBE_RADIUS } from '../../shared/constants.js';
import {
  EQUIRECT_HEIGHT, EQUIRECT_WIDTH, spherePositionToUv, splitWrappedUvSegment, unwrapUvAroundReference
} from '../../shared/uvUtils.js';
import { GROUND_LAYER, REPETITIONS, SlidingCamera } from '../cameras/slidingCamera.js';
import { GROUND_COLOR, SCALE_COLOR, TEXT_STYLES } from '../mapStyle.js';
import { LABEL_FONT } from '../text/glyphAtlas.js';
import { getUprightTurn } from '../text/labelGeometry.js';
import { SkyText } from '../text/mapText.js';
import { createFlatSurface } from '../text/skyLayout.js';
import { getSkyArc } from './skyArc.js';

/** Pixels of the darker strip below the degrees. */
const SHADE_WIDTH = 46;
const SHADE_COLOR = '11, 17, 34';
/** Pixels between the map or the legend and the next text, with room for the hours. */
const HOUR_ROW = 20;

const uvToScene = ({ u, v }) => ({ x: (u - 0.5) * EQUIRECT_WIDTH, y: (0.5 - v) * EQUIRECT_HEIGHT, z: 0 });

/** Darkens a box [x, y, width, height] along a line [fromX, fromY, toX, toY] by the given amounts, evenly spread. */
function drawShade(context, line, amounts, box) {
  const shade = context.createLinearGradient(...line);
  amounts.forEach((amount, index) => shade.addColorStop(index / (amounts.length - 1), `rgba(${SHADE_COLOR}, ${amount})`));
  context.fillStyle = shade;
  context.fillRect(...box);
}

/** The longitudes and latitudes along the edges, which stay in view while the map is moved. */
function drawScale(context, camera, width, height, legend) {
  const viewWidth = (camera.right - camera.left) / camera.zoom;
  const viewHeight = (camera.top - camera.bottom) / camera.zoom;
  const toScreenY = y => (0.5 - (y - camera.position.y) / viewHeight) * height;
  const lowerEnd = legend?.y ?? height;
  const mapTop = Math.max(0, toScreenY(EQUIRECT_HEIGHT / 2));
  const mapBottom = Math.min(lowerEnd, toScreenY(-EQUIRECT_HEIGHT / 2));
  // Below the map or, when that is out of view, above the legend.
  const hourY = Math.min(lowerEnd - 6, toScreenY(-EQUIRECT_HEIGHT / 2) + 14);

  context.save();
  // Names pass below the values, which stay where they are.
  drawShade(context, [0, 0, SHADE_WIDTH, 0], [0.9, 0.7, 0], [0, mapTop, SHADE_WIDTH, mapBottom - mapTop]);
  if (hourY < mapBottom) {
    const hourTop = hourY - 4 - HOUR_ROW / 2;
    drawShade(context, [0, hourTop, 0, hourTop + HOUR_ROW], [0, 0.85, 0.85, 0], [0, hourTop, width, HOUR_ROW]);
  }

  context.font = `400 ${TEXT_STYLES.scale.size}px ${LABEL_FONT}`;
  context.fillStyle = SCALE_COLOR;
  // From a closer look on, every line of the grid gets its value.
  const isClose = camera.zoom >= 2;
  const hourWidth = EQUIRECT_WIDTH / 24;
  const hourStep = isClose ? 1 : 2;
  const toHour = x => (x + EQUIRECT_WIDTH / 2) / hourWidth;
  context.textAlign = 'center';
  const firstHour = Math.ceil(toHour(camera.position.x - viewWidth / 2) / hourStep) * hourStep;
  for (let hour = firstHour; hour <= toHour(camera.position.x + viewWidth / 2); hour += hourStep) {
    const x = (((hour * hourWidth - EQUIRECT_WIDTH / 2) - camera.position.x) / viewWidth + 0.5) * width;
    if (x > 34 && x < width - 12) context.fillText(formatLongitude(hour * 15), x, hourY);
  }
  context.textAlign = 'left';
  const degreeStep = isClose ? 15 : 30;
  for (let degrees = -90 + degreeStep; degrees < 90; degrees += degreeStep) {
    const y = toScreenY(degrees / 180 * EQUIRECT_HEIGHT);
    if (y > 12 && y < lowerEnd - 14) {
      context.fillText(`${degrees > 0 ? '+' : degrees < 0 ? '−' : ''}${Math.abs(degrees)}°`, 5, y - 3);
    }
  }
  context.restore();
}

export const FLAT = Object.freeze({
  name: 'flat',
  /** Of the whole map in scene units. */
  size: Object.freeze({ width: EQUIRECT_WIDTH, height: EQUIRECT_HEIGHT }),
  isSky: true,
  /** Areas near the poles look much wider than they are. */
  isStretched: true,
  /** Paths are kept on the globe and laid flat when they are drawn. */
  unitsPerPathUnit: EQUIRECT_HEIGHT / (Math.PI * GLOBE_RADIUS),
  getStarPosition: star => star.equirectPosition,
  getPlace: position => uvToScene(spherePositionToUv(position)),
  getLine: getSkyArc,
  getSkyPoint: (ra, dec) => equatorialToCartesian(ra, dec, GLOBE_RADIUS),
  getMapPoint: (longitude, latitude) => directionToCartesian(longitude, latitude, GLOBE_RADIUS),
  toScene: point => uvToScene(spherePositionToUv(point)),
  toDirection: ({ x, y }) => ({
    longitude: wrapRightAscension((x / EQUIRECT_WIDTH + 0.5) * 2 * Math.PI),
    latitude: Math.max(-1, Math.min(1, y / EQUIRECT_HEIGHT * 2)) * Math.PI / 2
  }),

  /** A line that leaves the map at one edge enters it again at the other. */
  addSegment(segments, a, b, style) {
    splitWrappedUvSegment(spherePositionToUv(a), spherePositionToUv(b)).forEach(([start, end]) => {
      segments.push(uvToScene(start), uvToScene(end), style);
    });
  },

  getTurn(start, end) {
    const [from, to] = [start, end].map(spherePositionToUv);
    const { x, y } = uvToScene(from);
    const target = uvToScene({ u: unwrapUvAroundReference(from.u, to.u), v: to.v });
    return getUprightTurn(Math.atan2(target.y - y, target.x - x));
  },

  createCamera: options => new SlidingCamera({ ...options, width: EQUIRECT_WIDTH, height: EQUIRECT_HEIGHT, footer: HOUR_ROW }),
  createText: uniforms => new SkyText('flat', createFlatSurface(EQUIRECT_WIDTH, EQUIRECT_HEIGHT), uniforms),

  /** Planes as wide as all repetitions, with the picture of the sky repeated on them. */
  createGround() {
    const geometry = new THREE.PlaneGeometry(EQUIRECT_WIDTH * REPETITIONS.length, EQUIRECT_HEIGHT);
    const uv = geometry.getAttribute('uv');
    for (let index = 0; index < uv.count; index += 1) uv.setX(index, uv.getX(index) * REPETITIONS.length);
    const [ground, picture] = [{ color: GROUND_COLOR }, { transparent: true }].map(options => {
      const plane = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ ...options, depthTest: false, depthWrite: false }));
      plane.layers.set(GROUND_LAYER);
      return plane;
    });
    return { ground, picture };
  },

  drawScale
});
