/**
 * @file Draws stars as round discs with a soft glow.
 *
 * Discs keep their size in space, but never shrink below a readable size on
 * screen. The core writes depth, so a near star covers what lies behind it.
 */
import * as THREE from '../../vendor/three.js';
import { clamp01, writeUnitRgb } from '../../shared/colorParsing.js';
import { createScreenUniforms, trackScreenUniforms } from '../engine/screenSpace.js';

/** Scene units per step of the star size setting. */
export const STAR_SIZE_SCALE = 0.2;
export const MIN_STAR_RADIUS_PX = 1.3;
const GLOW_REACH = 3.2;

const VERTEX_SHADER = `
  attribute vec3 starPosition;
  attribute vec3 starColor;
  attribute vec2 starStyle;
  uniform vec2 viewport;
  uniform float pixelRatio;
  uniform float reach;
  uniform float sizeFactor;
  uniform float minRadius;
  varying vec2 vOffset;
  varying vec3 vColor;
  varying float vOpacity;
  varying float vPixel;

  void main() {
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(starPosition, 1.0);
    float radius = starStyle.x * sizeFactor * projectionMatrix[1][1] * viewport.y * 0.5 / clip.w;
    radius = max(radius, minRadius * pixelRatio);
    vPixel = 1.0 / radius;
    // One extra pixel leaves room for the smoothed edge.
    float drawn = reach + vPixel;
    vOffset = position.xy * drawn;
    vColor = starColor;
    vOpacity = starStyle.y;
    clip.xy += position.xy * drawn * radius * 2.0 / viewport * clip.w;
    gl_Position = clip;
  }
`;

const CORE_SHADER = `
  const vec3 DARK = vec3(0.027, 0.039, 0.071);
  uniform float opacity;
  varying vec2 vOffset;
  varying vec3 vColor;
  varying float vOpacity;
  varying float vPixel;

  void main() {
    float distance = length(vOffset);
    float alpha = opacity * (1.0 - smoothstep(1.0 - vPixel, 1.0 + vPixel, distance));
    if (alpha < 0.02) discard;
    // A slightly lighter centre keeps the class color readable and still looks like a light source.
    vec3 color = mix(vColor, vec3(1.0), 0.45 * (1.0 - smoothstep(0.0, 0.8, distance)));
    // Faint stars are dark, not see-through: whatever lies behind them would blur their shape.
    gl_FragColor = vec4(mix(DARK, color, vOpacity), alpha);
  }
`;

const GLOW_SHADER = `
  uniform float opacity;
  uniform float reach;
  varying vec2 vOffset;
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    float falloff = max(0.0, 1.0 - length(vOffset) / reach);
    float alpha = 0.42 * opacity * vOpacity * falloff * falloff * falloff;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

export class StarLayer {
  constructor({ sizeFactor = 1 } = {}) {
    this.group = new THREE.Group();
    this.stars = [];
    this.uniforms = { opacity: { value: 1 }, sizeFactor: { value: sizeFactor }, minRadius: { value: MIN_STAR_RADIUS_PX } };
    this.materials = [
      this.createMaterial(GLOW_SHADER, GLOW_REACH, { blending: THREE.AdditiveBlending, depthWrite: false }),
      this.createMaterial(CORE_SHADER, 1, { depthWrite: true })
    ];
  }

  createMaterial(fragmentShader, reach, options) {
    return new THREE.ShaderMaterial({
      uniforms: { ...createScreenUniforms(), ...this.uniforms, reach: { value: reach } },
      vertexShader: VERTEX_SHADER,
      fragmentShader,
      transparent: true,
      ...options
    });
  }

  setStars(stars, getPosition) {
    this.stars = stars;
    this.clear();
    if (!stars.length) return;

    const positions = new Float32Array(stars.length * 3);
    const colors = new Float32Array(stars.length * 3);
    const styles = new Float32Array(stars.length * 2);
    stars.forEach((star, index) => {
      const { x, y, z } = getPosition(star);
      positions.set([x, y, z], index * 3);
      writeUnitRgb(colors, index * 3, star.displayColor, '#ffffff');
      styles[index * 2] = (star.displaySize ?? 1) * STAR_SIZE_SCALE;
      styles[index * 2 + 1] = clamp01(star.displayOpacity ?? 1);
    });

    const geometry = new THREE.InstancedBufferGeometry();
    geometry.instanceCount = stars.length;
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('starPosition', new THREE.InstancedBufferAttribute(positions, 3));
    geometry.setAttribute('starColor', new THREE.InstancedBufferAttribute(colors, 3));
    geometry.setAttribute('starStyle', new THREE.InstancedBufferAttribute(styles, 2));
    this.geometry = geometry;

    this.materials.forEach((material, index) => {
      const mesh = trackScreenUniforms(new THREE.Mesh(geometry, material));
      mesh.renderOrder = 4 + index;
      this.group.add(mesh);
    });
  }

  setOpacity(opacity) {
    this.uniforms.opacity.value = clamp01(opacity);
  }

  setSizeFactor(sizeFactor) {
    this.uniforms.sizeFactor.value = sizeFactor;
  }

  /** On-screen radius in CSS pixels at a given number of pixels per scene unit. */
  getRadiusOnScreen(star, pixelsPerUnit) {
    const radius = (star.displaySize ?? 1) * STAR_SIZE_SCALE * this.uniforms.sizeFactor.value * pixelsPerUnit;
    return Math.max(radius, MIN_STAR_RADIUS_PX);
  }

  clear() {
    this.group.clear();
    this.geometry?.dispose();
    this.geometry = null;
  }

  dispose() {
    this.clear();
    this.materials.forEach(material => material.dispose());
  }
}
