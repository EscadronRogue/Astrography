/**
 * @file Constellation boundaries, names and fills for the sky maps.
 */
import * as THREE from '../../vendor/three.js';
import { SegmentBuffer, createLineLayer } from '../../render/layers/lineLayer.js';
import { CONSTELLATION_FONT } from '../../render/layers/labelLayer.js';
import { getSkyPosition, pushSkyPath } from '../../render/layers/skyPaths.js';
import { GLOBE_RADIUS } from '../../shared/constants.js';
import { radToSphere } from '../../shared/geometryUtils.js';
import { getConstellationBoundaries } from './constellationDataService.js';
import { getConstellationColor } from './constellationColors.js';
import { getConstellationLabelAnchors } from './constellationLabelPlacement.js';
import { getConstellationOutlines } from './constellationOutlines.js';
import {
  CONSTELLATION_FONT_WEIGHT,
  CONSTELLATION_LABEL_COLOR,
  createConstellationLabelCanvas,
  getConstellationLineRgb,
  measureConstellationLabelWorldSize
} from './constellationStyle.js';

const FILL_ALPHA = 0.16;
const FLAT_NAME_SIZE = 15;

export function buildConstellationBoundaries(mapType, { opacity, width }) {
  const boundaries = getConstellationBoundaries();
  const segments = new SegmentBuffer(boundaries.length);
  const style = { color: getConstellationLineRgb(), width };
  boundaries.forEach(({ ra1, dec1, ra2, dec2 }) => {
    pushSkyPath(segments, [radToSphere(ra1, dec1, GLOBE_RADIUS), radToSphere(ra2, dec2, GLOBE_RADIUS)], mapType, style);
  });
  return createLineLayer(segments, { opacity, renderOrder: 1 });
}

/** Names painted onto the globe, lying inside their constellation. */
export function buildGlobeConstellationNames(opacity) {
  const group = new THREE.Group();
  getConstellationLabelAnchors().forEach(({ ra, dec, up, name, fontSize }) => {
    const texture = new THREE.CanvasTexture(createConstellationLabelCanvas(name, fontSize));
    texture.anisotropy = 8;
    const { width, height } = measureConstellationLabelWorldSize(name, fontSize);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      // The front side only: from behind the names would be mirrored.
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity, depthWrite: false })
    );
    // Lifted enough that the corners of a wide name stay above the round surface.
    const lift = GLOBE_RADIUS + (width * width + height * height) / (8 * GLOBE_RADIUS);
    mesh.position.copy(radToSphere(ra, dec, lift));
    const normal = mesh.position.clone().normalize();
    const right = new THREE.Vector3().crossVectors(up, normal).normalize();
    const trueUp = new THREE.Vector3().crossVectors(normal, right);
    mesh.setRotationFromMatrix(new THREE.Matrix4().makeBasis(right, trueUp, normal));
    mesh.renderOrder = 2;
    group.add(mesh);
  });
  return group;
}

/** Names for the flat map, at a constant size. */
export function getFlatConstellationNames() {
  return getConstellationLabelAnchors().map(({ ra, dec, name }) => ({
    ...getSkyPosition(ra, dec, 'Equirectangular'),
    centered: true,
    text: name,
    size: FLAT_NAME_SIZE,
    font: CONSTELLATION_FONT,
    weight: CONSTELLATION_FONT_WEIGHT,
    color: CONSTELLATION_LABEL_COLOR
  }));
}

export function paintConstellationFills(skyOverlay) {
  getConstellationOutlines().forEach((outline, abbreviation) => {
    skyOverlay.fillPolygon(outline, getConstellationColor(abbreviation) ?? '#7aa2ff', FILL_ALPHA);
  });
}
