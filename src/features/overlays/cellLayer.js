/**
 * @file Draws grid cells as soft spots, in space or on the sky.
 */
import * as THREE from '../../vendor/three.js';
import { createScreenUniforms, trackScreenUniforms } from '../../render/engine/screenSpace.js';
import { VIEW_SHADER } from '../../render/mapStyle.js';

/** Radius of a spot in cell sizes. Neighbouring spots overlap into one cloud. */
const SPOT_SIZE = 1.1;
/** Cells next to the viewpoint would otherwise cover most of the sky. */
const MAX_ANGULAR_RADIUS = Math.PI / 6;
/** Many cells lie behind each other on the sky, so each one is painted fainter there. */
const SKY_ALPHA = 0.3;

const VERTEX_SHADER = `
  ${VIEW_SHADER}
  attribute vec3 cellPosition;
  attribute vec4 cellColor;
  uniform float radius;
  varying vec2 vOffset;
  varying vec4 vColor;

  void main() {
    vOffset = position.xy;
    vColor = cellColor;
    vec4 center = modelViewMatrix * vec4(cellPosition, 1.0);
    center.xy += position.xy * radius;
    gl_Position = projectionMatrix * center;
    vColor.a *= getStrength(gl_Position.w);
  }
`;

const FRAGMENT_SHADER = `
  uniform float opacity;
  varying vec2 vOffset;
  varying vec4 vColor;

  void main() {
    float falloff = max(0.0, 1.0 - length(vOffset));
    float alpha = vColor.a * opacity * falloff * falloff * (3.0 - 2.0 * falloff);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vColor.rgb, alpha);
  }
`;

/** Cells as { x, y, z, color, alpha }. Returns null when there are none. */
export function createCellLayer(cells, gridSize, opacity = 1) {
  if (!cells.length) return null;
  const positions = new Float32Array(cells.length * 3);
  const colors = new Float32Array(cells.length * 4);
  cells.forEach(({ x, y, z, color, alpha }, index) => {
    positions.set([x, y, z], index * 3);
    colors.set([color.r, color.g, color.b, alpha], index * 4);
  });

  const geometry = new THREE.InstancedBufferGeometry();
  geometry.instanceCount = cells.length;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('cellPosition', new THREE.InstancedBufferAttribute(positions, 3));
  geometry.setAttribute('cellColor', new THREE.InstancedBufferAttribute(colors, 4));

  const mesh = trackScreenUniforms(new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { ...createScreenUniforms(), radius: { value: gridSize * SPOT_SIZE }, opacity: { value: opacity } },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false
  })));
  mesh.renderOrder = 0;
  return mesh;
}

/** Paints cells onto the shared sky picture, each as large as it looks from the viewpoint. */
export function paintCells(skyOverlay, cells, gridSize, opacity = 1) {
  cells.forEach(cell => {
    const distance = Math.hypot(cell.x, cell.y, cell.z);
    if (distance < 1e-6) return;
    const angularRadius = Math.min(MAX_ANGULAR_RADIUS, Math.atan(gridSize * SPOT_SIZE / distance));
    skyOverlay.paintPuff(cell, angularRadius, cell.color, cell.alpha * opacity * SKY_ALPHA);
  });
}
