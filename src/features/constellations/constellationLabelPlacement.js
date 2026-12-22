import * as THREE from '../../vendor/three.js';

import { getBase } from '../../shared/celestialFrame.js';
import {
  radToSphere,
  vectorToRaDecRad
} from '../../shared/geometryUtils.js';
import { getConstellationCenters, getConstellationFullNames } from './constellationDataService.js';
import { getConstellationOutlines } from './constellationOutlines.js';
import { measureConstellationLabelWorldSize } from './constellationStyle.js';

const R = 100;
const BASE_CONSTELLATION_FONT_SIZE = 300;
const MIN_CONSTELLATION_FONT_SCALE = 0.6;
const FONT_SCALE_STEP = 0.05;
const MIN_LABEL_SEARCH_STEP = 0.18;
const LABEL_PADDING_FLOOR = 0.12;
const LABEL_SEARCH_EPSILON = 1e-6;

/**
 * Flat coordinates around the middle of a constellation, seen from outside the
 * globe: x points east (right), y points north (up), like the painted name.
 */
function computeLocalBasis(vertices) {
  const normal = new THREE.Vector3();
  vertices.forEach(v => normal.add(v));
  if (normal.lengthSq() < 1e-8) return null;
  normal.normalize();

  const north = new THREE.Vector3(0, 1, 0).addScaledVector(normal, -normal.y);
  if (north.lengthSq() < 1e-6) north.set(1, 0, 0);
  north.normalize();
  const east = new THREE.Vector3().crossVectors(north, normal);
  return { normal, east, north };
}

function projectToLocal2D(point, basis) {
  return new THREE.Vector2(point.dot(basis.east), point.dot(basis.north));
}

function pointToSphere(x, y, basis) {
  const z = Math.sqrt(Math.max(0, R * R - x * x - y * y));
  return new THREE.Vector3()
    .addScaledVector(basis.east, x)
    .addScaledVector(basis.north, y)
    .addScaledVector(basis.normal, z)
    .setLength(R);
}

function pointInPolygon(point, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersects = ((yi > point.y) !== (yj > point.y)) &&
      (point.x < ((xj - xi) * (point.y - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

function distToSegmentSquared(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const denom = abx * abx + aby * aby;
  const t = denom <= 1e-12 ? 0 : Math.max(0, Math.min(1, (apx * abx + apy * aby) / denom));
  const dx = a.x + abx * t - p.x;
  const dy = a.y + aby * t - p.y;
  return dx * dx + dy * dy;
}

function signedDistance(point, polygon) {
  if (polygon.length === 0) return -Infinity;
  let minDistSq = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    minDistSq = Math.min(minDistSq, distToSegmentSquared(point, a, b));
  }
  const dist = Math.sqrt(minDistSq);
  return pointInPolygon(point, polygon) ? dist : -dist;
}

function polylabel(polygon, precision = 0.25) {
  if (!Array.isArray(polygon) || polygon.length < 3) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  polygon.forEach(p => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  });

  const width = maxX - minX;
  const height = maxY - minY;
  if (width <= 1e-6 && height <= 1e-6) return polygon[0].clone();

  const makeCell = (x, y, h) => {
    const d = signedDistance(new THREE.Vector2(x, y), polygon);
    return { x, y, h, d, max: d + h * Math.SQRT2 };
  };

  const cellSize = Math.max(width, height);
  let h = cellSize / 2;
  const cells = [];
  for (let x = minX; x < maxX; x += cellSize) {
    for (let y = minY; y < maxY; y += cellSize) {
      cells.push(makeCell(x + h, y + h, h));
    }
  }

  const bboxCenter = makeCell(minX + width / 2, minY + height / 2, 0);
  let bestCell = bboxCenter;

  for (const p of polygon) {
    const candidate = makeCell(p.x, p.y, 0);
    if (candidate.d > bestCell.d) bestCell = candidate;
  }

  while (cells.length > 0) {
    cells.sort((a, b) => b.max - a.max);
    const cell = cells.shift();
    if (cell.d > bestCell.d) bestCell = cell;
    if (cell.max - bestCell.d <= precision) continue;
    h = cell.h / 2;
    cells.push(makeCell(cell.x - h, cell.y - h, h));
    cells.push(makeCell(cell.x + h, cell.y - h, h));
    cells.push(makeCell(cell.x - h, cell.y + h, h));
    cells.push(makeCell(cell.x + h, cell.y + h, h));
  }

  return new THREE.Vector2(bestCell.x, bestCell.y);
}

function getListedCenter(abbrev) {
  return getConstellationCenters().find(center => center.abbrev?.toUpperCase() === abbrev);
}

function computeLabelPadding(width, height) {
  return Math.max(LABEL_PADDING_FLOOR, Math.min(width, height) * 0.05);
}

function buildPolygonEdges(polygon) {
  return polygon.map((point, index) => {
    const next = polygon[(index + 1) % polygon.length];
    return {
      a: point,
      b: next,
      minX: Math.min(point.x, next.x),
      maxX: Math.max(point.x, next.x),
      minY: Math.min(point.y, next.y),
      maxY: Math.max(point.y, next.y)
    };
  });
}

function makeLabelRectangle(center, width, height, padding) {
  const halfWidth = width / 2 + padding;
  const halfHeight = height / 2 + padding;
  const corners = [
    new THREE.Vector2(center.x - halfWidth, center.y - halfHeight),
    new THREE.Vector2(center.x + halfWidth, center.y - halfHeight),
    new THREE.Vector2(center.x + halfWidth, center.y + halfHeight),
    new THREE.Vector2(center.x - halfWidth, center.y + halfHeight)
  ];

  return {
    minX: center.x - halfWidth,
    maxX: center.x + halfWidth,
    minY: center.y - halfHeight,
    maxY: center.y + halfHeight,
    corners,
    edges: [
      { a: corners[0], b: corners[1] },
      { a: corners[1], b: corners[2] },
      { a: corners[2], b: corners[3] },
      { a: corners[3], b: corners[0] }
    ]
  };
}

function pointInRectangle(point, rect) {
  return (
    point.x >= rect.minX - LABEL_SEARCH_EPSILON &&
    point.x <= rect.maxX + LABEL_SEARCH_EPSILON &&
    point.y >= rect.minY - LABEL_SEARCH_EPSILON &&
    point.y <= rect.maxY + LABEL_SEARCH_EPSILON
  );
}

function orientation(a, b, c) {
  const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (Math.abs(cross) <= LABEL_SEARCH_EPSILON) return 0;
  return cross > 0 ? 1 : -1;
}

function pointOnSegment(a, b, point) {
  return (
    point.x >= Math.min(a.x, b.x) - LABEL_SEARCH_EPSILON &&
    point.x <= Math.max(a.x, b.x) + LABEL_SEARCH_EPSILON &&
    point.y >= Math.min(a.y, b.y) - LABEL_SEARCH_EPSILON &&
    point.y <= Math.max(a.y, b.y) + LABEL_SEARCH_EPSILON
  );
}

function segmentsIntersectInclusive(a, b, c, d) {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && pointOnSegment(a, b, c)) return true;
  if (o2 === 0 && pointOnSegment(a, b, d)) return true;
  if (o3 === 0 && pointOnSegment(c, d, a)) return true;
  if (o4 === 0 && pointOnSegment(c, d, b)) return true;
  return false;
}

function doesLabelBoxFit(point, polygon, polygonEdges, width, height) {
  const padding = computeLabelPadding(width, height);
  const rect = makeLabelRectangle(point, width, height, padding);

  if (!rect.corners.every(corner => signedDistance(corner, polygon) > LABEL_SEARCH_EPSILON)) {
    return false;
  }

  for (const edge of polygonEdges) {
    if (
      edge.maxX < rect.minX - LABEL_SEARCH_EPSILON ||
      edge.minX > rect.maxX + LABEL_SEARCH_EPSILON ||
      edge.maxY < rect.minY - LABEL_SEARCH_EPSILON ||
      edge.minY > rect.maxY + LABEL_SEARCH_EPSILON
    ) {
      continue;
    }

    if (pointInRectangle(edge.a, rect) || pointInRectangle(edge.b, rect)) {
      return false;
    }

    for (const rectEdge of rect.edges) {
      if (segmentsIntersectInclusive(edge.a, edge.b, rectEdge.a, rectEdge.b)) {
        return false;
      }
    }
  }

  return true;
}

function buildSearchBounds(polygon, width, height) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  polygon.forEach(point => {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  });

  const padding = computeLabelPadding(width, height);
  const insetX = width / 2 + padding;
  const insetY = height / 2 + padding;
  const bounds = {
    minX: minX + insetX,
    maxX: maxX - insetX,
    minY: minY + insetY,
    maxY: maxY - insetY
  };

  if (bounds.minX > bounds.maxX || bounds.minY > bounds.maxY) {
    return null;
  }

  return bounds;
}

function clampPointToBounds(point, bounds) {
  return new THREE.Vector2(
    THREE.MathUtils.clamp(point.x, bounds.minX, bounds.maxX),
    THREE.MathUtils.clamp(point.y, bounds.minY, bounds.maxY)
  );
}

function tryLabelCandidate(best, point, preferred, polygon, polygonEdges, width, height, bounds) {
  if (
    point.x < bounds.minX - LABEL_SEARCH_EPSILON ||
    point.x > bounds.maxX + LABEL_SEARCH_EPSILON ||
    point.y < bounds.minY - LABEL_SEARCH_EPSILON ||
    point.y > bounds.maxY + LABEL_SEARCH_EPSILON
  ) {
    return best;
  }

  if (!doesLabelBoxFit(point, polygon, polygonEdges, width, height)) {
    return best;
  }

  const dist2 = preferred.distanceToSquared(point);
  const clearance = signedDistance(point, polygon);
  const candidate = { point: point.clone(), dist2, clearance };

  if (!best) return candidate;
  if (candidate.dist2 < best.dist2 - LABEL_SEARCH_EPSILON) return candidate;
  if (Math.abs(candidate.dist2 - best.dist2) <= LABEL_SEARCH_EPSILON && candidate.clearance > best.clearance + LABEL_SEARCH_EPSILON) {
    return candidate;
  }
  return best;
}

function searchSpiralForLabelCenter(preferred, polygon, polygonEdges, width, height, bounds, maxRadius = Infinity) {
  const step = Math.max(MIN_LABEL_SEARCH_STEP, Math.min(width, height) / 8);
  const diagonal = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  const radiusLimit = Math.min(maxRadius, diagonal);
  let best = null;

  const centerPoint = clampPointToBounds(preferred, bounds);
  best = tryLabelCandidate(best, centerPoint, preferred, polygon, polygonEdges, width, height, bounds);
  if (best && best.dist2 <= LABEL_SEARCH_EPSILON) {
    return { best, step };
  }

  for (let radius = step; radius <= radiusLimit + LABEL_SEARCH_EPSILON; radius += step) {
    const samples = Math.max(16, Math.ceil((2 * Math.PI * radius) / step));
    let ringBest = null;

    for (let i = 0; i < samples; i++) {
      const angle = (i / samples) * Math.PI * 2;
      const point = new THREE.Vector2(
        preferred.x + Math.cos(angle) * radius,
        preferred.y + Math.sin(angle) * radius
      );
      ringBest = tryLabelCandidate(ringBest, point, preferred, polygon, polygonEdges, width, height, bounds);
    }

    if (ringBest) {
      return { best: ringBest, step };
    }
  }

  return { best: null, step };
}

function searchGridForLabelCenter(preferred, polygon, polygonEdges, width, height, bounds) {
  const step = Math.max(MIN_LABEL_SEARCH_STEP, Math.min(width, height) / 8);
  let best = null;

  for (let y = bounds.minY; y <= bounds.maxY + LABEL_SEARCH_EPSILON; y += step) {
    for (let x = bounds.minX; x <= bounds.maxX + LABEL_SEARCH_EPSILON; x += step) {
      best = tryLabelCandidate(
        best,
        new THREE.Vector2(x, y),
        preferred,
        polygon,
        polygonEdges,
        width,
        height,
        bounds
      );
    }
  }

  return { best, step };
}

function refineLabelCenterCandidate(best, preferred, polygon, polygonEdges, width, height, bounds, initialStep) {
  let refined = best;
  let step = initialStep;

  for (let pass = 0; pass < 4; pass++) {
    step /= 2;
    let localBest = refined;

    for (let iy = -2; iy <= 2; iy++) {
      for (let ix = -2; ix <= 2; ix++) {
        if (ix === 0 && iy === 0) continue;
        const point = new THREE.Vector2(
          refined.point.x + ix * step,
          refined.point.y + iy * step
        );
        localBest = tryLabelCandidate(
          localBest,
          point,
          preferred,
          polygon,
          polygonEdges,
          width,
          height,
          bounds
        );
      }
    }

    refined = localBest;
  }

  return refined;
}

function findBestLabelPlacement(polygon, preferred, width, height) {
  const bounds = buildSearchBounds(polygon, width, height);
  if (!bounds) return null;

  const polygonEdges = buildPolygonEdges(polygon);
  const preferredPoint = clampPointToBounds(preferred, bounds);
  const seedPoints = [
    preferredPoint,
    new THREE.Vector2((bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2)
  ];

  let best = null;
  seedPoints.forEach(point => {
    best = tryLabelCandidate(best, point, preferredPoint, polygon, polygonEdges, width, height, bounds);
  });

  if (best && best.dist2 <= LABEL_SEARCH_EPSILON) {
    return best.point;
  }

  const maxSeedRadius = best ? Math.sqrt(best.dist2) + Math.max(MIN_LABEL_SEARCH_STEP, Math.min(width, height) / 8) : Infinity;
  const spiralResult = searchSpiralForLabelCenter(
    preferredPoint,
    polygon,
    polygonEdges,
    width,
    height,
    bounds,
    maxSeedRadius
  );

  if (spiralResult.best) {
    return refineLabelCenterCandidate(
      spiralResult.best,
      preferredPoint,
      polygon,
      polygonEdges,
      width,
      height,
      bounds,
      spiralResult.step
    ).point;
  }

  const gridResult = searchGridForLabelCenter(
    preferredPoint,
    polygon,
    polygonEdges,
    width,
    height,
    bounds
  );

  if (!gridResult.best) {
    return null;
  }

  return refineLabelCenterCandidate(
    gridResult.best,
    preferredPoint,
    polygon,
    polygonEdges,
    width,
    height,
    bounds,
    gridResult.step
  ).point;
}

/** Where to look first for a place inside the outline: the listed centre, else the roomiest spot. */
function getPreferredPoint(abbrev, polygon, basis) {
  const center = getListedCenter(abbrev);
  if (center) {
    const point = projectToLocal2D(radToSphere(center.ra, center.dec, R), basis);
    if (signedDistance(point, polygon) > LABEL_SEARCH_EPSILON) return point;
  }
  return polylabel(polygon, 0.15);
}

function placeName(abbrev, name, outline) {
  const vertices = outline.map(({ ra, dec }) => radToSphere(ra, dec, R));
  const basis = computeLocalBasis(vertices);
  if (!basis) return null;
  const polygon = vertices.map(vertex => projectToLocal2D(vertex, basis));
  const preferred = getPreferredPoint(abbrev, polygon, basis);

  // Small constellations get smaller names. If even the smallest does not fit, it may cross the boundary.
  let fontSize = BASE_CONSTELLATION_FONT_SIZE;
  let place = null;
  for (let scale = 1; scale >= MIN_CONSTELLATION_FONT_SCALE - LABEL_SEARCH_EPSILON; scale -= FONT_SCALE_STEP) {
    fontSize = Math.round(BASE_CONSTELLATION_FONT_SIZE * scale);
    const { width, height } = measureConstellationLabelWorldSize(name, fontSize);
    place = findBestLabelPlacement(polygon, preferred, width, height);
    if (place) break;
  }

  const { x, y } = place ?? preferred;
  const { ra, dec } = vectorToRaDecRad(pointToSphere(x, y, basis));
  return { ra, dec, up: basis.north, name, fontSize, abbrev, fitsInside: Boolean(place) };
}

/** By base plane, because the names lie along it. */
const cachedAnchors = new Map();

/** Position, direction and font size of every constellation name. */
export function getConstellationLabelAnchors() {
  const base = getBase();
  if (cachedAnchors.has(base)) return cachedAnchors.get(base);
  const names = getConstellationFullNames();
  const anchors = [...getConstellationOutlines()]
    .map(([abbrev, outline]) => placeName(abbrev, names[abbrev] || abbrev, outline))
    .filter(Boolean);
  cachedAnchors.set(base, anchors);
  return anchors;
}
