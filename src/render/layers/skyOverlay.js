/**
 * @file A soft picture of the whole sky (constellation fills, density,
 * isolation and dust clouds), painted once and shown on both the flat map and
 * the globe, so the two always agree.
 */
import * as THREE from '../../vendor/three.js';
import { raDecToUV, spherePositionToUv, unwrapUvSequence } from '../../shared/uvUtils.js';
import { rgbToHex } from '../../shared/colorParsing.js';

export const SKY_OVERLAY_WIDTH = 2048;
export const SKY_OVERLAY_HEIGHT = 1024;

const PUFF_SIZE = 64;
/** Keeps puffs from being stretched across the whole map right at the poles. */
const MAX_POLE_STRETCH = 12;

/** Closes a polygon given in unwrapped UV coordinates that runs around a celestial pole. */
export function closeUvPolygon(points) {
  const unwrapped = unwrapUvSequence([...points, points[0]]);
  const first = unwrapped[0];
  const last = unwrapped[unwrapped.length - 1];
  if (Math.abs(last.u - first.u) < 0.5) return unwrapped.slice(0, -1);
  const averageV = unwrapped.reduce((sum, point) => sum + point.v, 0) / unwrapped.length;
  const pole = averageV < 0.5 ? 0 : 1;
  return [...unwrapped, { u: last.u, v: pole }, { u: first.u, v: pole }];
}

export class SkyOverlay {
  constructor(documentRef = globalThis.document) {
    this.canvas = documentRef.createElement('canvas');
    this.canvas.width = SKY_OVERLAY_WIDTH;
    this.canvas.height = SKY_OVERLAY_HEIGHT;
    this.context = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.puffs = new Map();
    this.signature = '';
    this.isEmpty = true;
  }

  /** Repaints when the signature changed. `paint` receives this overlay. */
  update(signature, paint) {
    if (signature === this.signature) return false;
    this.signature = signature;
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.isEmpty = true;
    paint(this);
    this.puffs.clear();
    this.texture.needsUpdate = true;
    return true;
  }

  /** Fills a region given as a closed list of { ra, dec }. */
  fillPolygon(directions, color, alpha) {
    const points = closeUvPolygon(directions.map(({ ra, dec }) => raDecToUV(ra, dec)));
    const { context, canvas } = this;
    this.isEmpty = false;
    context.save();
    context.globalAlpha = alpha;
    context.fillStyle = color;
    [-1, 0, 1].forEach(shift => {
      context.beginPath();
      points.forEach(({ u, v }, index) => {
        const x = (u + shift) * canvas.width;
        const y = v * canvas.height;
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.closePath();
      context.fill();
    });
    context.restore();
  }

  getPuff(color) {
    // 16 steps per channel are plenty for a blurred spot and keep the number of sprites small.
    const step = value => Math.round(Math.round(value * 15) / 15 * 255);
    const key = rgbToHex(step(color.r), step(color.g), step(color.b));
    let puff = this.puffs.get(key);
    if (!puff) {
      puff = this.canvas.ownerDocument.createElement('canvas');
      puff.width = PUFF_SIZE;
      puff.height = PUFF_SIZE;
      const context = puff.getContext('2d');
      const center = PUFF_SIZE / 2;
      const gradient = context.createRadialGradient(center, center, 0, center, center, center);
      gradient.addColorStop(0, `${key}ff`);
      gradient.addColorStop(0.5, `${key}80`);
      gradient.addColorStop(1, `${key}00`);
      context.fillStyle = gradient;
      context.fillRect(0, 0, PUFF_SIZE, PUFF_SIZE);
      this.puffs.set(key, puff);
    }
    return puff;
  }

  /** Paints a soft spot at the direction of `position`, `angularRadius` radians wide. */
  paintPuff(position, angularRadius, color, alpha) {
    if (!(alpha > 0.002)) return;
    const { context, canvas } = this;
    const { u, v } = spherePositionToUv(position);
    const stretch = Math.min(MAX_POLE_STRETCH, 1 / Math.max(1e-3, Math.sin(v * Math.PI)));
    const radiusY = angularRadius / Math.PI * canvas.height;
    const radiusX = Math.min(canvas.width / 2, radiusY * stretch);
    const puff = this.getPuff(color);
    this.isEmpty = false;
    context.globalAlpha = Math.min(1, alpha);
    [-1, 0, 1].forEach(shift => {
      const x = (u + shift) * canvas.width;
      if (x + radiusX < 0 || x - radiusX > canvas.width) return;
      context.drawImage(puff, x - radiusX, v * canvas.height - radiusY, radiusX * 2, radiusY * 2);
    });
    context.globalAlpha = 1;
  }

  dispose() {
    this.texture.dispose();
  }
}
