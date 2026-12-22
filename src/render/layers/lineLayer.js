/**
 * @file Lines with a real width, soft edges and a color gradient.
 *
 * WebGL draws every built-in line one pixel wide whatever `linewidth` says, so
 * each segment is drawn here as a quad that is widened on screen.
 */
import * as THREE from '../../vendor/three.js';
import { createScreenUniforms, trackScreenUniforms } from '../engine/screenSpace.js';
import { VIEW_SHADER } from '../mapStyle.js';

const FLOATS_PER_SEGMENT = 14;

/** Growable list of line segments in scene coordinates. */
export class SegmentBuffer {
  constructor(capacity = 256) {
    this.data = new Float32Array(capacity * FLOATS_PER_SEGMENT);
    this.count = 0;
  }

  /** Colors are {r, g, b} in 0–1, `width` is in CSS pixels. */
  push(a, b, { color, colorEnd = color, width = 1, alpha = 1 }) {
    const offset = this.count * FLOATS_PER_SEGMENT;
    if (offset + FLOATS_PER_SEGMENT > this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    this.data.set([
      a.x, a.y, a.z, b.x, b.y, b.z,
      color.r, color.g, color.b, colorEnd.r, colorEnd.g, colorEnd.b,
      width, alpha
    ], offset);
    this.count += 1;
  }

  pushPolyline(points, style) {
    for (let index = 1; index < points.length; index += 1) this.push(points[index - 1], points[index], style);
  }

  forEach(callback) {
    for (let index = 0; index < this.count; index += 1) {
      const d = this.data.subarray(index * FLOATS_PER_SEGMENT, (index + 1) * FLOATS_PER_SEGMENT);
      callback(
        { x: d[0], y: d[1], z: d[2] },
        { x: d[3], y: d[4], z: d[5] },
        {
          color: { r: d[6], g: d[7], b: d[8] },
          colorEnd: { r: d[9], g: d[10], b: d[11] },
          width: d[12],
          alpha: d[13]
        }
      );
    }
  }
}

const VERTEX_SHADER = `
  ${VIEW_SHADER}
  attribute vec3 lineStart;
  attribute vec3 lineEnd;
  attribute vec3 colorStart;
  attribute vec3 colorEnd;
  attribute vec2 lineStyle;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vAcross;
  varying float vHalfWidth;

  void main() {
    vec4 start = modelViewMatrix * vec4(lineStart, 1.0);
    vec4 end = modelViewMatrix * vec4(lineEnd, 1.0);

    // Cut the part behind a perspective camera, which would otherwise fold over the screen.
    if (projectionMatrix[2][3] == -1.0) {
      float near = -0.1;
      if (start.z > near && end.z > near) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      if (start.z > near) start = mix(end, start, (near - end.z) / (start.z - end.z));
      else if (end.z > near) end = mix(start, end, (near - start.z) / (end.z - start.z));
    }

    vec4 clipStart = projectionMatrix * start;
    vec4 clipEnd = projectionMatrix * end;
    vec2 along = (clipEnd.xy / clipEnd.w - clipStart.xy / clipStart.w) * viewport;
    float onScreenLength = length(along);
    along = onScreenLength > 0.0001 ? along / onScreenLength : vec2(1.0, 0.0);
    vec2 across = vec2(-along.y, along.x);

    float width = lineStyle.x * pixelRatio;
    vHalfWidth = max(width, 1.0) * 0.5;
    // Thinner than a pixel: draw one pixel, fainter.
    vAlpha = lineStyle.y * min(width, 1.0);
    vColor = mix(colorStart, colorEnd, position.x);
    float reach = vHalfWidth + 1.0;
    vAcross = position.y * reach;

    vec4 clip = mix(clipStart, clipEnd, position.x);
    clip.xy += across * vAcross * 2.0 / viewport * clip.w;
    vAlpha *= getStrength(clip.w);
    gl_Position = clip;
  }
`;

const FRAGMENT_SHADER = `
  uniform float opacity;
  uniform float hardness;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vAcross;
  varying float vHalfWidth;

  void main() {
    float solid = max(0.0, vHalfWidth * hardness - 0.5);
    float edge = 1.0 - smoothstep(solid, vHalfWidth + 0.5, abs(vAcross));
    float alpha = vAlpha * opacity * edge;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

/** Turns a SegmentBuffer into a scene object, or null when it holds no lines. */
export function createLineLayer(segments, { opacity = 1, hardness = 1, renderOrder = 1 } = {}) {
  if (!segments?.count) return null;

  const geometry = new THREE.InstancedBufferGeometry();
  geometry.instanceCount = segments.count;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const data = new THREE.InstancedInterleavedBuffer(
    segments.data.slice(0, segments.count * FLOATS_PER_SEGMENT),
    FLOATS_PER_SEGMENT
  );
  [['lineStart', 3, 0], ['lineEnd', 3, 3], ['colorStart', 3, 6], ['colorEnd', 3, 9], ['lineStyle', 2, 12]]
    .forEach(([name, size, offset]) => {
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(data, size, offset));
    });

  const material = new THREE.ShaderMaterial({
    uniforms: { ...createScreenUniforms(), opacity: { value: opacity }, hardness: { value: hardness } },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  const mesh = trackScreenUniforms(new THREE.Mesh(geometry, material));
  mesh.renderOrder = renderOrder;
  return mesh;
}
