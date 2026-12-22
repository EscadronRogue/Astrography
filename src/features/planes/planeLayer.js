/**
 * @file Reference planes, distance rings and the sky grid.
 */
import * as THREE from '../../vendor/three.js';
import { SegmentBuffer, createLineLayer } from '../../render/layers/lineLayer.js';
import { SCALE_COLOR, TEXT_STYLES, getTextColor } from '../../render/mapStyle.js';
import { addPath, getPathMiddle, getSkyCurve } from '../../render/projections/paths.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { eclipticToEquatorial, galacticToEquatorial } from './planeDefinitions.js';

const DISC_FILL = 0.22;
const RING_STEPS = 180;
/** Lifts text off the line it belongs to, in pixels. */
const ABOVE_LINE = 7;
/** Right ascensions at which the label of a distance ring can stand, from the front of the first view. */
const RING_LABEL_HOURS = Object.freeze([6, 5, 7, 4, 8, 3, 9, 2, 10, 1, 11, 0, 12, 23, 13, 22, 14, 21, 15, 20, 16, 19, 17, 18]);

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

/** Names on the maps are Latin: center, along the rotation, anticenter, against the rotation. */
const GALACTIC_DIRECTIONS = [
  { longitude: 0, text: 'Centrum galacticum' },
  // The Sun moves around it toward the first of these.
  { longitude: 90, text: 'Secundum rotationem galacticam' },
  { longitude: 180, text: 'Anticentrum galacticum' },
  { longitude: 270, text: 'Contra rotationem galacticam' }
];

function buildDisc(points, color, opacity) {
  const positions = [];
  for (let index = 1; index < points.length; index += 1) {
    positions.push(0, 0, 0, ...[points[index - 1], points[index]].flatMap(({ x, y, z }) => [x, y, z]));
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

/** A line around the sky. In space it is the rim of a see-through disc. */
export function buildPlane(plane, projection, { opacity, radius }) {
  const { color, toEquatorial } = PLANES[plane];
  const points = getSkyCurve(projection, toEquatorial, radius, RING_STEPS);
  const segments = new SegmentBuffer(RING_STEPS * 2);
  addPath(segments, projection, points, { color: hexToUnitRgb(color), width: 1.75 });
  const group = new THREE.Group();
  group.add(createLineLayer(segments, { opacity, renderOrder: 2 }));
  if (!projection.isSky) group.add(buildDisc(points, color, opacity));
  return group;
}

export function getGalacticDirectionLabels(projection, radius) {
  return GALACTIC_DIRECTIONS.map(({ longitude, text }) => {
    const points = [-1, 0, 1].map(step => {
      const { ra, dec } = galacticToEquatorial((longitude + step) * Math.PI / 180, 0);
      return projection.getSkyPoint(ra, dec, radius * 1.05);
    });
    return {
      ...TEXT_STYLES.plane,
      ...getPathMiddle(projection, points),
      centered: true,
      raise: projection.isSky ? ABOVE_LINE : 0,
      text,
      color: getTextColor(PLANES.galactic.color)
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
export function buildDistanceRings(projection, maxDistance) {
  const segments = new SegmentBuffer(RING_STEPS * 6);
  getRingDistances(maxDistance).forEach(distance => {
    addPath(segments, projection, getSkyCurve(projection, PLANES.equator.toEquatorial, distance, RING_STEPS), {
      color: hexToUnitRgb(SCALE_COLOR),
      width: 1,
      alpha: distance === maxDistance ? 0.4 : 0.22
    });
  });
  return createLineLayer(segments, { renderOrder: 0 });
}

/** Each ring has one label, which can stand anywhere on it. */
export function getDistanceRingLabels(projection, maxDistance) {
  return getRingDistances(maxDistance).map(distance => {
    const places = RING_LABEL_HOURS.map(hour => projection.toScene(projection.getSkyPoint(hour * Math.PI / 12, 0, distance)));
    const { x, y, z } = places[0];
    return {
      ...TEXT_STYLES.scale,
      x,
      y,
      z,
      places: places.map(place => ({ x: place.x, y: place.y, z: place.z })),
      centered: true,
      text: `${Number(distance.toFixed(1))} LY`,
      key: `ring ${distance}`,
      raise: ABOVE_LINE
    };
  });
}

const GRID_STEP = 15;

/** Lines every 15° of right ascension (one hour) and declination. */
export function buildSkyGrid(projection) {
  const segments = new SegmentBuffer(4096);
  const toRadians = Math.PI / 180;
  const color = hexToUnitRgb(SCALE_COLOR);
  const pushCurve = (getDirection, from, to, alpha) => {
    const points = [];
    for (let angle = from; angle <= to; angle += 3) {
      const { ra, dec } = getDirection(angle);
      points.push(projection.getSkyPoint(ra * toRadians, dec * toRadians));
    }
    addPath(segments, projection, points, { color, width: 1, alpha });
  };
  for (let ra = 0; ra < 360; ra += GRID_STEP) pushCurve(dec => ({ ra, dec }), -90, 90, ra === 0 ? 0.3 : 0.13);
  for (let dec = -90 + GRID_STEP; dec < 90; dec += GRID_STEP) pushCurve(ra => ({ ra, dec }), 0, 360, dec === 0 ? 0.3 : 0.13);
  return createLineLayer(segments, { renderOrder: 0 });
}

/** Hours along the equator and degrees along the 0h line, written on the ground. */
export function getSkyGridLabels(projection) {
  const getLabel = (ra, dec, text) => ({
    ...TEXT_STYLES.scale,
    ...projection.toScene(projection.getSkyPoint(ra * Math.PI / 180, dec * Math.PI / 180)),
    centered: true,
    raise: ABOVE_LINE,
    text
  });
  return [
    ...Array.from({ length: 8 }, (_, index) => getLabel(index * 45, 0, `${index * 3}h`)),
    ...[-60, -30, 30, 60].map(dec => getLabel(0, dec, `${dec > 0 ? '+' : '−'}${Math.abs(dec)}°`))
  ];
}
