import * as THREE from '../vendor/three.js';
import { cartesianToEquatorial, equatorialToCartesian } from './celestialFrame.js';

/**
 * Converts RA and DEC in radians to a point on a sphere of radius R.
 */
export function radToSphere(ra, dec, R) {
  const { x, y, z } = equatorialToCartesian(ra, dec, R);
  return new THREE.Vector3(x, y, z);
}

/**
 * Generates points along a great-circle arc between two sphere points.
 */
export function getGreatCirclePoints(p1, p2, R, segments) {
  const points = [];
  const start = p1.clone().normalize().multiplyScalar(R);
  const end = p2.clone().normalize().multiplyScalar(R);
  const axis = new THREE.Vector3().crossVectors(start, end).normalize();
  const angle = start.angleTo(end);

  for (let i = 0; i <= segments; i += 1) {
    const theta = (i / segments) * angle;
    const quaternion = new THREE.Quaternion().setFromAxisAngle(axis, theta);
    points.push(start.clone().applyQuaternion(quaternion));
  }

  return points;
}

export function degToRad(degrees) {
  return degrees * Math.PI / 180;
}

export function parseRA(raStr) {
  const [hh, mm, ss] = raStr.split(':').map(value => parseFloat(value));
  const hours = hh + mm / 60 + ss / 3600;
  return degToRad(hours * 15);
}

export function parseDec(decStr) {
  const sign = decStr.startsWith('-') ? -1 : 1;
  const stripped = decStr.replace('+', '').replace('-', '');
  const [dd, mm, ss] = stripped.split(':').map(value => parseFloat(value));
  return degToRad((dd + mm / 60 + ss / 3600) * sign);
}

/** RA/Dec in radians of a scene direction. The length of the vector does not matter. */
export function vectorToRaDecRad(vector) {
  const { ra, dec } = cartesianToEquatorial(vector.x, vector.y, vector.z);
  return { ra, dec };
}
