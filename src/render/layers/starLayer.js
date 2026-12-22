/**
 * @file Draws stars as round discs with a soft glow.
 *
 * Their size on screen follows mapStyle.js. The core writes depth, so a near star
 * covers what lies behind it.
 */
import * as THREE from '../../vendor/three.js';
import { clamp01, writeUnitRgb } from '../../shared/colorParsing.js';
import { createScreenUniforms, trackScreenUniforms } from '../engine/screenSpace.js';
import { MIN_STAR_RADIUS_PX, VIEW_SHADER, getPerspective, getStarRadius } from '../mapStyle.js';

const GLOW_REACH = 3.2;

const VERTEX_SHADER = `
  ${VIEW_SHADER}
  attribute vec3 starPosition;
  attribute vec3 starColor;
  // Size, opacity (0 is dark), and strength (0 is see-through).
  attribute vec3 starStyle;
  uniform float reach;
  uniform float starScale;
  uniform float lift;
  varying vec2 vOffset;
  varying vec3 vColor;
  varying float vOpacity;
  varying float vStrength;
  varying float vPixel;

  void main() {
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(starPosition, 1.0);
    float radius = max(starStyle.x * starScale * getPerspective(clip.w), ${MIN_STAR_RADIUS_PX.toFixed(3)}) * pixelRatio;
    vPixel = 1.0 / radius;
    // One extra pixel leaves room for the smoothed edge.
    float drawn = reach + vPixel;
    vOffset = position.xy * drawn;
    vColor = starColor;
    vOpacity = starStyle.y * getStrength(clip.w);
    vStrength = starStyle.z;
    clip.xy += position.xy * drawn * radius * 2.0 / viewport * clip.w;
    // The ground of the globe curves toward the viewer and would cut into large discs.
    float unitsPerPixel = clip.w / (projectionMatrix[1][1] * viewport.y * 0.5);
    vec4 lifted = projectionMatrix * (modelViewMatrix * vec4(starPosition, 1.0) + vec4(0.0, 0.0, lift * pixelRatio * unitsPerPixel, 0.0));
    clip.z = lifted.z / lifted.w * clip.w;
    gl_Position = clip;
  }
`;

const CORE_SHADER = `
  const vec3 DARK = vec3(0.027, 0.039, 0.071);
  uniform float opacity;
  varying vec2 vOffset;
  varying vec3 vColor;
  varying float vOpacity;
  varying float vStrength;
  varying float vPixel;

  void main() {
    float distance = length(vOffset);
    float alpha = opacity * vStrength * (1.0 - smoothstep(1.0 - vPixel, 1.0 + vPixel, distance));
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
  varying float vStrength;

  void main() {
    float falloff = max(0.0, 1.0 - length(vOffset) / reach);
    float alpha = 0.42 * opacity * vOpacity * vStrength * falloff * falloff * falloff;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

export class StarLayer {
  /** @param {number} options.lift - By how many pixels stars are raised above the ground. */
  constructor({ lift = 0 } = {}) {
    this.group = new THREE.Group();
    this.stars = [];
    this.uniforms = { opacity: { value: 1 }, starScale: { value: 1 }, lift: { value: lift } };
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

  setStars(stars, getPosition, getStrength = () => 1) {
    this.stars = stars;
    this.clear();
    if (!stars.length) return;

    const positions = new Float32Array(stars.length * 3);
    const colors = new Float32Array(stars.length * 3);
    const styles = new Float32Array(stars.length * 3);
    stars.forEach((star, index) => {
      const { x, y, z } = getPosition(star);
      positions.set([x, y, z], index * 3);
      writeUnitRgb(colors, index * 3, star.displayColor, '#ffffff');
      styles.set([star.displaySize ?? 1, clamp01(star.displayOpacity ?? 1), clamp01(getStrength(star))], index * 3);
    });

    const geometry = new THREE.InstancedBufferGeometry();
    geometry.instanceCount = stars.length;
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('starPosition', new THREE.InstancedBufferAttribute(positions, 3));
    geometry.setAttribute('starColor', new THREE.InstancedBufferAttribute(colors, 3));
    geometry.setAttribute('starStyle', new THREE.InstancedBufferAttribute(styles, 3));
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

  /** @param {number} scale - From getStarScale(). */
  setScale(scale) {
    this.uniforms.starScale.value = scale;
  }

  /** Radius in CSS pixels at a depth. */
  getRadiusOnScreen(star, depth, { reference }) {
    return getStarRadius(star.displaySize ?? 1, this.uniforms.starScale.value, getPerspective(reference, depth));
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
