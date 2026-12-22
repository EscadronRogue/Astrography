/**
 * @file Where the text of a label goes: beside its star, and on the globe bent
 * along the ground. textMesh.js does the same on the graphics card.
 */

/** Directions in which a name can stand from its star, best first. */
export const SIDES = Object.freeze({
  right: Object.freeze([1, 0]),
  left: Object.freeze([-1, 0]),
  below: Object.freeze([0, -1]),
  above: Object.freeze([0, 1]),
  belowRight: Object.freeze([0.7, -0.7]),
  aboveRight: Object.freeze([0.7, 0.7]),
  belowLeft: Object.freeze([-0.7, -0.7]),
  aboveLeft: Object.freeze([-0.7, 0.7])
});
/** For labels that sit on their point. */
export const CENTERED = Object.freeze([0, 0]);

/** Pixels between a star's edge and its name. */
export const NAME_GAP = 3.5;
/** Parallels near the poles are small circles. Text follows them only up to this bend. */
export const MAX_BEND = 1.4;

/**
 * Lower left corner of a label's text, in pixels of the label, from the edge of
 * its star on the given side (or from its point when centered).
 */
export function getTextOrigin(label, layout, [sideX, sideY], gap = NAME_GAP) {
  const x = sideX ? sideX * gap - (sideX < 0 ? layout.width : 0) : -layout.width / 2;
  return { x, y: (label.raise ?? 0) + sideY * (gap + layout.height / 2) };
}

/** Directions of east and north at a point of the globe, and the bend of its parallel. */
export function getGlobeFrame({ x, y, z, turn }) {
  const radius = Math.hypot(x, y, z);
  const normal = { x: x / radius, y: y / radius, z: z / radius };
  const planar = Math.max(1e-6, Math.hypot(normal.x, normal.z));
  const east = { x: normal.z / planar, y: 0, z: -normal.x / planar };
  const north = {
    x: normal.y * east.z,
    y: normal.z * east.x - normal.x * east.z,
    z: -normal.y * east.x
  };
  const bend = turn === undefined ? Math.max(-MAX_BEND, Math.min(MAX_BEND, normal.y / planar)) : 0;
  return { radius, normal, east, north, bend, cos: Math.cos(turn ?? 0), sin: Math.sin(turn ?? 0) };
}

/** The point of the globe that lies `right` and `up` of a label's point, measured along the ground. */
export function getGlobePoint(frame, right, up, out = {}) {
  const { radius, normal, east, north, bend, cos, sin } = frame;
  let x = (right * cos - up * sin) / radius;
  let y = (right * sin + up * cos) / radius;
  if (Math.abs(bend) > 1e-3) {
    const center = 1 / bend;
    const distance = center - y;
    y = center - distance * Math.cos(x * bend);
    x = distance * Math.sin(x * bend);
  }
  const angle = Math.hypot(x, y);
  const along = angle > 1e-9 ? Math.sin(angle) / angle : 1;
  const outward = Math.cos(angle);
  out.x = radius * (normal.x * outward + (east.x * x + north.x * y) * along);
  out.y = radius * (normal.y * outward + (east.y * x + north.y * y) * along);
  out.z = radius * (normal.z * outward + (east.z * x + north.z * y) * along);
  return out;
}

/** The same on the flat map. */
export function getFlatPoint({ x, y, turn = 0 }, right, up, out = {}) {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  out.x = x + right * cos - up * sin;
  out.y = y + right * sin + up * cos;
  out.z = 0;
  return out;
}

/**
 * From 1 for a map with room to 2.5 for one full of stars. Crowded maps leave more
 * space around names, and those marked `isMinor` wait for a closer look.
 */
export function getCrowding(starCount) {
  return Math.max(1, Math.min(2.5, (starCount / 500) ** 0.35));
}

/** The zoom from which names marked `isMinor` are shown. */
export function getMinorZoom(crowding) {
  return crowding > 1.25 ? crowding : 0;
}

/** An angle at which text along a line is not upside down. */
export function getUprightTurn(angle) {
  const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
  if (turn > Math.PI / 2) return turn - Math.PI;
  return turn <= -Math.PI / 2 ? turn + Math.PI : turn;
}
