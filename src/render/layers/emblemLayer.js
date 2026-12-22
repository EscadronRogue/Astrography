/**
 * @file Emblems that lie on a surface and follow its curvature, like the names of areas: fine lines and small stars,
 * or a picture. Each one is given as a net of points on the surface.
 */
import * as THREE from '../../vendor/three.js';
import { FIGURE_SIZE, STAR_SIZE, getEmblemColor, getFigure, getPicture, getStyle } from '../../features/empires/emblems.js';
import { SegmentBuffer, createLineLayer } from './lineLayer.js';

const LINE = Object.freeze({ width: 1.1, alpha: 0.72 });
const RING = Object.freeze({ width: 1, alpha: 0.6 });
const STAR_ALPHA = 0.9;
const PICTURE_ALPHA = 0.8;
const RING_STEPS = 64;
const STAR_STEPS = 10;
/** Pieces of a line of the length of the radius. */
const LINE_STEPS = 8;

/** The point of a net at a place in the emblem, from -1 to 1 to the right and up. */
function getNetPoint({ points, size }, right, up) {
  const [x, y] = [right, up].map(value => (Math.max(-1, Math.min(1, value)) + 1) / 2 * (size - 1));
  const [column, row] = [x, y].map(value => Math.min(size - 2, Math.floor(value)));
  const [across, along] = [x - column, y - row];
  const at = (i, j) => points[j * size + i];
  return [0, 1, 2].map(axis => (
    (at(column, row)[axis] * (1 - across) + at(column + 1, row)[axis] * across) * (1 - along) +
    (at(column, row + 1)[axis] * (1 - across) + at(column + 1, row + 1)[axis] * across) * along
  ));
}

const toPoint = ([x, y, z]) => ({ x, y, z });

export class EmblemLayer {
  /**
   * @param {Function} onLoad - Runs when a picture is ready.
   * @param {number} renderOrder
   */
  constructor(onLoad, renderOrder) {
    this.renderOrder = renderOrder;
    this.group = new THREE.Group();
    this.onLoad = onLoad;
    this.textures = new Map();
  }

  /** @param {Object[]} emblems - { empire, alpha, net }, with the `points` of a net and its `size` in points along each side. */
  setEmblems(emblems) {
    this.clear();
    if (!emblems.length) return;
    const segments = new SegmentBuffer();
    const [positions, colors, indices] = [[], [], []];
    emblems.forEach(({ empire, alpha, net }) => {
      const color = getEmblemColor(empire.color);
      const addPath = (points, style) => points.slice(1).forEach((point, index) => (
        segments.push(toPoint(getNetPoint(net, ...points[index])), toPoint(getNetPoint(net, ...point)), { ...style, color, alpha: style.alpha * alpha })
      ));
      const getCircle = ([x, y], radius, steps) => Array.from({ length: steps + 1 }, (_, index) => (
        [x + radius * Math.cos(2 * Math.PI * index / steps), y + radius * Math.sin(2 * Math.PI * index / steps)]
      ));
      addPath(getCircle([0, 0], 1, RING_STEPS), RING);
      const picture = getPicture(empire.emblem, this.onLoad);
      if (picture) this.addPicture(picture, net, alpha);
      const figure = getFigure(empire.emblem.constellation);
      if (!figure) return;
      const place = ([x, y]) => [x * FIGURE_SIZE, y * FIGURE_SIZE];
      /** Long lines are cut, so that they bend with the net. */
      const addLine = (start, end, strength) => {
        const steps = Math.max(1, Math.ceil(Math.hypot(end[0] - start[0], end[1] - start[1]) * LINE_STEPS));
        addPath(Array.from({ length: steps + 1 }, (_, index) => start.map((value, axis) => value + (end[axis] - value) * index / steps)), { ...LINE, alpha: LINE.alpha * strength });
      };
      const { stars, symbol } = getStyle(empire.emblem);
      if (symbol) figure.symbol.forEach(line => line.slice(1).forEach((point, index) => addLine(place(line[index]), place(point), symbol)));
      if (!stars) return;
      figure.lines.forEach(([from, to]) => addLine(place(figure.stars[from]), place(figure.stars[to]), stars));
      figure.stars.forEach(star => {
        const first = positions.length / 3;
        getCircle(place(star), STAR_SIZE * star[2], STAR_STEPS).slice(1).forEach(point => {
          positions.push(...getNetPoint(net, ...point));
          colors.push(color.r, color.g, color.b, STAR_ALPHA * alpha);
        });
        for (let index = 2; index < STAR_STEPS; index += 1) indices.push(first, first + index - 1, first + index);
      });
    });
    const lines = createLineLayer(segments, { renderOrder: this.renderOrder });
    if (lines) this.group.add(lines);
    if (indices.length) this.addMesh(positions, indices, { color: [colors, 4] }, { vertexColors: true });
  }

  addMesh(positions, indices, attributes, options) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    Object.entries(attributes).forEach(([name, [values, size]]) => geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size)));
    geometry.setIndex(indices);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, ...options }));
    mesh.renderOrder = this.renderOrder;
    this.group.add(mesh);
  }

  /** A round piece of a picture that bends with the net. */
  addPicture(picture, net, alpha) {
    if (!this.textures.has(picture)) this.textures.set(picture, Object.assign(new THREE.Texture(picture), { needsUpdate: true }));
    const [positions, places, indices] = [[...getNetPoint(net, 0, 0)], [0.5, 0.5], []];
    const [rings, steps] = [6, 48];
    for (let ring = 1; ring <= rings; ring += 1) {
      for (let step = 0; step < steps; step += 1) {
        const angle = 2 * Math.PI * step / steps;
        const [x, y] = [Math.cos(angle) * ring / rings, Math.sin(angle) * ring / rings];
        positions.push(...getNetPoint(net, x, y));
        places.push((x + 1) / 2, (y + 1) / 2);
        const [own, next] = [step, (step + 1) % steps].map(index => 1 + (ring - 1) * steps + index);
        if (ring === 1) indices.push(0, own, next);
        else indices.push(own, next, next - steps, own, next - steps, own - steps);
      }
    }
    this.addMesh(positions, indices, { uv: [places, 2] }, { map: this.textures.get(picture), opacity: PICTURE_ALPHA * alpha });
  }

  clear() {
    this.group.children.forEach(({ geometry, material }) => { geometry.dispose(); material.dispose(); });
    this.group.clear();
  }

  dispose() {
    this.clear();
    this.textures.forEach(texture => texture.dispose());
    this.textures.clear();
  }
}
