/**
 * @file Draws text as part of a map's scene.
 *
 * On the globe text lies on the ground and bends with it, on the flat map it lies
 * in its plane, and in the 3D map it faces the viewer but shrinks and fades with
 * distance.
 */
import * as THREE from '../../vendor/three.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { createScreenUniforms, trackScreenUniforms } from '../engine/screenSpace.js';
import { CENTERED, MAX_BEND, getTextOrigin } from './labelGeometry.js';

const FLOATS_PER_GLYPH = 22;
const HALO_COLOR = new THREE.Color(0x090d19);
const NO_LIMIT = 1e6;

const DEFINES = Object.freeze({
  space: { IN_SPACE: 1 },
  globe: { ON_GLOBE: 1, MAX_BEND: MAX_BEND.toFixed(4) },
  flat: {}
});

const VERTEX_SHADER = `
  attribute vec3 anchor;
  attribute vec4 box;
  attribute vec4 cell;
  attribute vec4 ink;
  attribute vec4 place;
  attribute vec3 growth;
  uniform vec2 viewport;
  uniform float pixelRatio;
  uniform float unit;
  uniform float zoom;
  uniform float focus;
  uniform float depthRange;
  uniform float sizeFactor;
  uniform float minRadius;
  varying vec2 vCell;
  varying vec4 vInk;

  void main() {
    vCell = mix(cell.xy, cell.zw, position.xy);
    vInk = ink;
    vec2 text = box.xy + position.xy * box.zw;
    float turn = place.w > 9.0 ? 0.0 : place.w;

    #ifdef IN_SPACE
      vec4 clip = projectionMatrix * modelViewMatrix * vec4(anchor, 1.0);
      float perUnit = projectionMatrix[1][1] * viewport.y * 0.5 / clip.w;
      float radius = max(place.z * sizeFactor * perUnit, minRadius * pixelRatio);
      float scale = pixelRatio * pow(zoom, growth.x) * clamp(sqrt(focus / clip.w), 0.85, 1.15);
      vInk.a *= clamp(1.0 - 0.5 * (clip.w - focus) / depthRange, 0.35, 1.0);
      clip.xy += (text * scale + place.xy * radius) * 2.0 / viewport * clip.w;
      gl_Position = clip;
    #else
      float scale = min(unit * pow(zoom, growth.x), growth.z);
      float radius = max(place.z * sizeFactor, minRadius * unit);
      #ifdef ON_GLOBE
        vec3 normal = normalize(anchor);
        float planar = max(1e-6, length(normal.xz));
        vec3 east = vec3(normal.z, 0.0, -normal.x) / planar;
        vec3 north = cross(normal, east);
        // Seen at an angle the ground looks shorter, but a star stays round. This keeps its name at its edge.
        vec3 toViewer = normalize(cameraPosition - anchor);
        vec3 outward = east * place.x + north * place.y;
        if (dot(outward, outward) > 0.01) {
          outward = normalize(outward);
          radius /= max(0.45, length(outward - toViewer * dot(outward, toViewer)));
        }
      #endif
      vec2 offset = text * scale + place.xy * radius;
      offset = vec2(offset.x * cos(turn) - offset.y * sin(turn), offset.x * sin(turn) + offset.y * cos(turn));
      vInk.a *= smoothstep(growth.y * 0.97, growth.y, zoom);

      #ifdef ON_GLOBE
        float globe = length(anchor);
        offset /= globe;
        float bend = place.w > 9.0 ? clamp(normal.y / planar, -MAX_BEND, MAX_BEND) : 0.0;
        if (abs(bend) > 0.001) {
          float distance = 1.0 / bend - offset.y;
          offset = vec2(distance * sin(offset.x * bend), 1.0 / bend - distance * cos(offset.x * bend));
        }
        float angle = length(offset);
        vec3 direction = normal * cos(angle) + (east * offset.x + north * offset.y) * (angle > 1e-6 ? sin(angle) / angle : 1.0);
        vec3 ground = direction * globe;
        // Seen at a flat angle, text near the edge of the globe would only be a smear.
        vInk.a *= smoothstep(0.26, 0.5, dot(direction, normalize(cameraPosition - ground)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(ground, 1.0);
      #else
        gl_Position = projectionMatrix * modelViewMatrix * vec4(anchor.xy + offset, 0.0, 1.0);
      #endif
    #endif

    if (vInk.a < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const HALO_SHADER = `
  uniform sampler2D atlas;
  uniform vec3 haloColor;
  uniform float haloStrength;
  varying vec2 vCell;
  varying vec4 vInk;

  void main() {
    float value = texture2D(atlas, vCell).r;
    float alpha = vInk.a * haloStrength * smoothstep(0.12, 0.44, value);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(haloColor, alpha);
  }
`;

const INK_SHADER = `
  uniform sampler2D atlas;
  varying vec2 vCell;
  varying vec4 vInk;

  void main() {
    float value = texture2D(atlas, vCell).r;
    float blur = clamp(fwidth(value) * 0.75, 0.004, 0.3);
    float alpha = vInk.a * smoothstep(0.49 - blur, 0.49 + blur, value);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vInk.rgb, alpha);
  }
`;

/** Values every text mesh of one map shares. Sizes on the sky maps are in scene units. */
export function createTextUniforms({ sizeFactor, minRadius }) {
  return {
    /** Scene units per CSS pixel, where the map is closest to the viewer. */
    unit: { value: 1 },
    /** 1 when the whole map is in view. */
    zoom: { value: 1 },
    /** Distance of the camera from the middle of the 3D map, and the radius of its contents. */
    focus: { value: 1 },
    depthRange: { value: 1 },
    sizeFactor,
    minRadius
  };
}

export class TextMesh {
  /**
   * @param {'space'|'globe'|'flat'} placement
   * @param {Object} options.uniforms - From createTextUniforms().
   */
  constructor(atlas, placement, { uniforms, renderOrder = 3, haloStrength = 0.75 }) {
    this.atlas = atlas;
    this.group = new THREE.Group();
    this.count = 0;
    this.capacity = 0;
    this.materials = [HALO_SHADER, INK_SHADER].map(fragmentShader => new THREE.ShaderMaterial({
      defines: DEFINES[placement],
      uniforms: {
        ...createScreenUniforms(),
        ...uniforms,
        atlas: { value: atlas.texture },
        haloColor: { value: HALO_COLOR },
        haloStrength: { value: haloStrength }
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      // The shader hides the far side of the globe. In the 3D map half a word behind a star would help nobody.
      depthTest: false,
      side: THREE.DoubleSide,
      extensions: { derivatives: true }
    }));
    this.renderOrder = renderOrder;
  }

  reserve(count) {
    if (count <= this.capacity) return;
    this.capacity = Math.max(256, Math.ceil(count * 1.5));
    this.group.clear();
    this.geometry?.dispose();
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(this.capacity * FLOATS_PER_GLYPH), FLOATS_PER_GLYPH);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    [['anchor', 3, 0], ['box', 4, 3], ['cell', 4, 7], ['ink', 4, 11], ['place', 4, 15], ['growth', 3, 19]]
      .forEach(([name, size, offset]) => {
        geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, offset));
      });
    this.geometry = geometry;
    this.materials.forEach((material, index) => {
      const mesh = trackScreenUniforms(new THREE.Mesh(geometry, material));
      mesh.renderOrder = this.renderOrder + index * 0.1;
      this.group.add(mesh);
    });
  }

  /**
   * Replaces the text. Each item is { label, side, alpha, appearsAt, tick }: `side`
   * is one of SIDES, `appearsAt` the zoom from which a name on a sky map is shown,
   * and `tick` the length of a line that joins the name to its star.
   */
  setItems(items) {
    const layouts = items.map(({ label }) => (label.layout ??= this.atlas.layoutText(label)));
    this.count = layouts.reduce((sum, layout, index) => sum + layout.getQuads().length + (items[index].tick ? 1 : 0), 0);
    this.group.visible = this.count > 0;
    if (!this.count) return;
    this.reserve(this.count);

    const { array } = this.buffer;
    let offset = 0;
    items.forEach(({ label, side = CENTERED, alpha = 1, appearsAt = 0, tick = 0, color = label.color }, index) => {
      const layout = layouts[index];
      const origin = getTextOrigin(label, layout, side, tick ? tick + 3 : undefined);
      const { r, g, b } = hexToUnitRgb(color, '#ffffff');
      const push = (x, y, width, height, cell, ink) => {
        array.set([
          label.x, label.y, label.z,
          x, y, width, height,
          cell[0], cell[1], cell[2], cell[3],
          r, g, b, ink,
          side[0], side[1], label.radius ?? 0, label.turn ?? 10,
          label.growth ?? 0, appearsAt, label.maxScale ?? NO_LIMIT
        ], offset);
        offset += FLOATS_PER_GLYPH;
      };
      layout.getQuads().forEach(quad => push(origin.x + quad.x, origin.y + quad.y, quad.width, quad.height, quad.cell, alpha * quad.alpha));
      if (tick) push(side[0] > 0 ? 1.5 : -1.5 - tick, -0.45, tick, 0.9, this.atlas.solid, alpha * 0.75);
    });
    this.geometry.instanceCount = this.count;
    this.buffer.needsUpdate = true;
    this.buffer.updateRange.count = offset;
  }

  dispose() {
    this.group.clear();
    this.geometry?.dispose();
    this.materials.forEach(material => material.dispose());
  }
}
