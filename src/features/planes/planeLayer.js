/**
 * @file Reference planes, distance rings and the sky grid.
 */
import * as THREE from '../../vendor/three.js';
import { SegmentBuffer, createLineLayer } from '../../render/layers/lineLayer.js';
import { getSkyPosition, pushSkyPath, sampleSkyCurve } from '../../render/layers/skyPaths.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { equatorialToCartesian } from '../../shared/celestialFrame.js';
import { eclipticToEquatorial, galacticToEquatorial } from './planeDefinitions.js';

const DISC_FILL = 0.22;
const RING_STEPS = 180;
const GRID_COLOR = '#7f8fb3';
const SCALE_LABEL_COLOR = '#8d99b5';

/** The planes, in one color each on every map. */
export const PLANES = Object.freeze({
  galactic: { label: 'Plane of the galaxy', color: '#7effb2', toEquatorial: angle => galacticToEquatorial(angle, 0) },
  ecliptic: { label: 'Ecliptic', color: '#ffcb6b', toEquatorial: angle => eclipticToEquatorial(angle, 0) },
  equator: { label: 'Celestial equator', color: '#ff8f8f', toEquatorial: angle => ({ ra: angle, dec: 0 }) }
});

/** Names of the planes to draw. */
export function getShownPlanes(filters, atSun) {
  return [
    filters.showGalacticPlane && 'galactic',
    // These two are defined by the Earth and its orbit, so they mean nothing elsewhere.
    atSun && filters.showEclipticPlane && 'ecliptic',
    atSun && filters.showCelestialEquator && 'equator'
  ].filter(Boolean);
}

const GALACTIC_DIRECTIONS = [
  { longitude: 0, text: 'Galactic center' },
  { longitude: 90, text: 'Direction of galactic rotation' },
  { longitude: 180, text: 'Galactic anticenter' },
  { longitude: 270, text: 'Against galactic rotation' }
];

function getCircle(plane, radius) {
  return sampleSkyCurve(PLANES[plane].toEquatorial, RING_STEPS).map(({ x, y, z }) => (
    new THREE.Vector3(x, y, z).setLength(radius)
  ));
}

function buildDisc(points, color, opacity) {
  const positions = [];
  for (let index = 1; index < points.length; index += 1) {
    positions.push(0, 0, 0, ...points[index - 1].toArray(), ...points[index].toArray());
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const disc = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color,
    opacity: opacity * DISC_FILL,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false
  }));
  disc.renderOrder = 0;
  return disc;
}

/** A see-through disc with a rim in the 3D map, a line around the sky on the others. */
export function buildPlane(plane, mapType, { opacity, radius }) {
  const { color } = PLANES[plane];
  const segments = new SegmentBuffer(RING_STEPS * 2);
  const style = { color: hexToUnitRgb(color), width: 1.75 };
  if (mapType !== 'TrueCoordinates') {
    pushSkyPath(segments, sampleSkyCurve(PLANES[plane].toEquatorial, RING_STEPS), mapType, style);
    return createLineLayer(segments, { opacity, renderOrder: 2 });
  }
  const rim = getCircle(plane, radius);
  segments.pushPolyline(rim, style);
  const group = new THREE.Group();
  group.add(buildDisc(rim, color, opacity), createLineLayer(segments, { opacity }));
  return group;
}

export function getGalacticDirectionLabels(mapType, radius) {
  return GALACTIC_DIRECTIONS.map(({ longitude, text }) => {
    const { ra, dec } = galacticToEquatorial(longitude * Math.PI / 180, 0);
    const position = mapType === 'TrueCoordinates'
      ? new THREE.Vector3().copy(getSkyPosition(ra, dec, 'Globe')).setLength(radius * 1.05)
      : getSkyPosition(ra, dec, mapType);
    return {
      x: position.x,
      y: position.y,
      z: position.z,
      centered: true,
      text,
      size: 11.5,
      color: PLANES.galactic.color
    };
  });
}

/** Round distances that divide the shown range into two to five rings. */
export function getRingDistances(maxDistance) {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200].find(candidate => maxDistance / candidate <= 5) ?? maxDistance / 4;
  const rings = [];
  for (let distance = step; distance < maxDistance - step * 0.25; distance += step) rings.push(distance);
  rings.push(maxDistance);
  return rings;
}

/** Distance rings around the viewpoint in the plane of the celestial equator. */
export function buildDistanceRings(maxDistance) {
  const segments = new SegmentBuffer(RING_STEPS * 6);
  getRingDistances(maxDistance).forEach(distance => {
    segments.pushPolyline(getCircle('equator', distance), {
      color: hexToUnitRgb(GRID_COLOR),
      width: 1,
      alpha: distance === maxDistance ? 0.4 : 0.22
    });
  });
  return createLineLayer(segments, { renderOrder: 0 });
}

export function getDistanceRingLabels(maxDistance) {
  return getRingDistances(maxDistance).map(distance => ({
    ...equatorialToCartesian(Math.PI / 2, 0, distance),
    centered: true,
    text: `${Number(distance.toFixed(1))} LY`,
    size: 10.5,
    color: SCALE_LABEL_COLOR,
    alpha: 0.9
  }));
}

const GRID_STEP = 15;

/** Lines every 15° of right ascension (one hour) and declination. */
export function buildSkyGrid(mapType) {
  const segments = new SegmentBuffer(4096);
  const toRadians = Math.PI / 180;
  const color = hexToUnitRgb(GRID_COLOR);
  const pushCurve = (getDirection, from, to, alpha) => {
    const points = [];
    for (let angle = from; angle <= to; angle += 3) {
      const { ra, dec } = getDirection(angle);
      points.push(getSkyPosition(ra * toRadians, dec * toRadians, mapType));
    }
    segments.pushPolyline(points, { color, width: 1, alpha });
  };
  // Drawn from just inside both ends, so the flat map's left and right edges stay apart.
  const wrap = angle => Math.min(angle, 360 - 1e-7);
  for (let ra = 0; ra < 360; ra += GRID_STEP) pushCurve(dec => ({ ra, dec }), -90, 90, ra === 0 ? 0.3 : 0.13);
  if (mapType !== 'Globe') pushCurve(dec => ({ ra: wrap(360), dec }), -90, 90, 0.3);
  for (let dec = -90 + GRID_STEP; dec < 90; dec += GRID_STEP) pushCurve(ra => ({ ra: wrap(ra), dec }), 0, 360, dec === 0 ? 0.3 : 0.13);
  return createLineLayer(segments, { renderOrder: 0 });
}

/** Hours along the equator and degrees along the 0h line, for the globe. */
export function getGlobeGridLabels() {
  const labels = [];
  const add = (ra, dec, text) => labels.push({
    ...getSkyPosition(ra * Math.PI / 180, dec * Math.PI / 180, 'Globe'),
    centered: true, text, size: 10.5, color: SCALE_LABEL_COLOR, alpha: 0.85
  });
  for (let hour = 0; hour < 24; hour += 3) add(hour * 15, 0, `${hour}h`);
  [-60, -30, 30, 60].forEach(dec => add(0, dec, `${dec > 0 ? '+' : '−'}${Math.abs(dec)}°`));
  return labels;
}
