/**
 * @file Draws text as part of a map's scene.
 *
 * On the globe text lies on the ground and bends with it, on the flat map it lies
 * in its plane, and in the 3D map it faces the viewer but shrinks and fades with
 * distance. Names of areas lie on what they name, see areaText.js.
 */
import * as THREE from '../../vendor/three.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { createScreenUniforms, trackScreenUniforms } from '../engine/screenSpace.js';
import { DISTANCE_PER_ATLAS } from './glyphAtlas.js';
import { MIN_STAR_RADIUS_PX, VIEW_SHADER } from '../mapStyle.js';
import { CENTERED, MAX_BEND, getTextOrigin } from './labelGeometry.js';

const FLOATS_PER_GLYPH = 26;
/** Seconds in which text that comes late fades in. */
export const FADE_IN = 0.3;
/** For text that has always been there. */
const LONG_AGO = -1000;
const HALO_COLOR = new THREE.Color(0x090d19);
const NO_LIMIT = 1e6;
/** A zoom that no map gets below. */
const ALWAYS = 0.01;

const DEFINES = Object.freeze({
  space: { IN_SPACE: 1 },
  surface: { ON_SURFACE: 1 },
  flatSurface: { ON_SURFACE: 1, IS_LEVEL: 1 },
  globe: { ON_GLOBE: 1, MAX_BEND: MAX_BEND.toFixed(4) },
  flat: {}
});

const VERTEX_SHADER = `
  ${VIEW_SHADER}
  attribute vec3 anchor;
  attribute vec4 box;
  attribute vec4 cell;
  attribute vec4 ink;
  attribute vec4 place;
  attribute vec3 growth;
  // Strength of the halo, how fast the text fades while the viewer zooms in, 1 for text that never fades, and when it came.
  attribute vec4 tone;
  uniform float unit;
  uniform float zoom;
  uniform float time;
  uniform float crowd;
  uniform float starScale;
  varying vec2 vCell;
  varying vec4 vInk;
  varying float vHalo;

  void main() {
    // Among many stars faint text would get lost.
    vHalo = mix(tone.x, 1.0, crowd);
    vCell = mix(cell.xy, cell.zw, position.xy);
    vInk = ink;
    vInk.a *= clamp((time - tone.w) / ${FADE_IN.toFixed(3)}, 0.0, 1.0);
    vec2 text = box.xy + position.xy * box.zw;
    float turn = place.w > 9.0 ? 0.0 : place.w;

    // Text that needs a closer look appears faintly and grows stronger from there on. The names of large areas do the opposite.
    float presence = mix(mix(0.8, 1.0, crowd), 1.0, smoothstep(1.0, 2.2, zoom / max(growth.y, 1.0))) * pow(max(zoom, 1.0), -tone.y);
    vInk.a *= smoothstep(growth.y * 0.97, growth.y, zoom) * max(tone.z, presence);

    #ifdef ON_SURFACE
      // Here place and growth are the directions of the letter to the right and up. It is as large as the box says.
      vInk = ink;
      vec3 ground = anchor + place.xyz * text.x + growth * text.y;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(ground, 1.0);
      #ifndef IS_LEVEL
        // Something only hides them where it lies clearly in front of them.
        vec3 toViewer = normalize(cameraPosition - ground);
        vec4 nearer = projectionMatrix * modelViewMatrix * vec4(ground + toViewer * min(tone.z, 0.9 * distance(cameraPosition, ground)), 1.0);
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        vInk.a *= smoothstep(0.08, 0.36, dot(normalize(cross(place.xyz, growth)), toViewer));
        vInk.a *= mix(1.0, getStrength(gl_Position.w), 0.6);
      #endif
    #elif defined(IN_SPACE)
      vec4 clip = projectionMatrix * modelViewMatrix * vec4(anchor, 1.0);
      float radius = max(place.z * starScale * getPerspective(clip.w), MIN_STAR_RADIUS) * pixelRatio;
      float scale = pixelRatio * pow(zoom, growth.x) * getTextPerspective(clip.w);
      vec2 offset = text * scale + place.xy * radius;
      vInk.a *= max(tone.z, getStrength(clip.w));
      clip.xy += offset * 2.0 / viewport * clip.w;
      gl_Position = clip;
    #else
      float scale = min(unit * pow(zoom, growth.x), growth.z);
      float radius = max(place.z * starScale, MIN_STAR_RADIUS) * unit;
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
        vInk.a *= max(tone.z, getStrength(gl_Position.w));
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
  uniform float crowd;
  varying vec2 vCell;
  varying vec4 vInk;
  varying float vHalo;

  void main() {
    float value = texture2D(atlas, vCell).r;
    float alpha = vInk.a * mix(haloStrength, 0.95, crowd) * vHalo * smoothstep(mix(0.16, 0.02, crowd), mix(0.46, 0.36, crowd), value);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(haloColor, alpha);
  }
`;

const INK_SHADER = `
  uniform sampler2D atlas;
  varying vec2 vCell;
  varying vec4 vInk;

  void main() {
    // Letters can be smaller than in the atlas and seen at an angle, so each pixel is looked at in four places.
    // Its size in the atlas gives the softness of the edge. Neighbouring values would not: they are equal on both sides of a thin stroke.
    vec2 right = dFdx(vCell);
    vec2 up = dFdy(vCell);
    float blur = clamp((length(right) + length(up)) * DISTANCE_PER_ATLAS * 0.25, 0.004, 0.3);
    vec4 values = vec4(
      texture2D(atlas, vCell + right * 0.125 + up * 0.375).r,
      texture2D(atlas, vCell - right * 0.125 - up * 0.375).r,
      texture2D(atlas, vCell + right * 0.375 - up * 0.125).r,
      texture2D(atlas, vCell - right * 0.375 + up * 0.125).r
    );
    float alpha = vInk.a * dot(smoothstep(vec4(0.49 - blur), vec4(0.49 + blur), values), vec4(0.25));
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vInk.rgb, alpha);
  }
`;

/** Values every text mesh of one map shares. */
export function createTextUniforms({ starScale }) {
  return {
    /** Scene units per CSS pixel, where the ground is closest to the viewer. */
    unit: { value: 1 },
    zoom: { value: 1 },
    /** Seconds since the first text. */
    time: { value: 0 },
    /** From 0 for a map with room to 1 for one full of stars. */
    crowd: { value: 0 },
    starScale
  };
}

export class TextMesh {
  /**
   * @param {'space'|'globe'|'flat'|'surface'|'flatSurface'} placement - The last two are for setLetters().
   * @param {Object} options.uniforms - From createTextUniforms().
   */
  constructor(atlas, placement, { uniforms, renderOrder = 3, haloStrength = 0.75 }) {
    this.atlas = atlas;
    this.group = new THREE.Group();
    this.count = 0;
    this.capacity = 0;
    this.materials = [HALO_SHADER, INK_SHADER].map(fragmentShader => new THREE.ShaderMaterial({
      defines: { ...DEFINES[placement], DISTANCE_PER_ATLAS: DISTANCE_PER_ATLAS.toFixed(4), MIN_STAR_RADIUS: MIN_STAR_RADIUS_PX.toFixed(4) },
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
      depthTest: placement === 'surface',
      side: THREE.DoubleSide,
      extensions: { derivatives: true }
    }));
    this.renderOrder = renderOrder;
  }

  /** Makes room for so many letters and keeps those that are there. */
  reserve(count) {
    if (count <= this.capacity) return;
    const old = this.buffer?.array;
    this.capacity = Math.max(256, Math.ceil(count * 1.5));
    this.group.clear();
    this.geometry?.dispose();
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(this.capacity * FLOATS_PER_GLYPH), FLOATS_PER_GLYPH);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    if (old) this.buffer.array.set(old);
    [['anchor', 3, 0], ['box', 4, 3], ['cell', 4, 7], ['ink', 4, 11], ['place', 4, 15], ['growth', 3, 19], ['tone', 4, 22]]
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
   * Replaces the text. Each item is { label, side, alpha, appearsAt, bornAt, isFirm }: `side` is
   * one of SIDES, `appearsAt` the zoom from which it is shown, `bornAt` the time at which it
   * begins to fade in, and firm text does not fade with the zoom or the distance.
   */
  setItems(items) {
    this.count = 0;
    this.addItems(items);
    this.group.visible = this.count > 0;
  }

  addItems(items) {
    const layouts = items.map(({ label }) => (label.layout ??= this.atlas.layoutText(label)));
    const first = this.count;
    this.count += layouts.reduce((sum, layout) => sum + layout.getQuads().length, 0);
    if (this.count === first) return;
    this.reserve(this.count);
    this.group.visible = true;

    const { array, updateRange } = this.buffer;
    let offset = first * FLOATS_PER_GLYPH;
    items.forEach(({ label, side = CENTERED, alpha = 1, appearsAt = ALWAYS, bornAt = LONG_AGO, isFirm = false }, index) => {
      const layout = layouts[index];
      const origin = getTextOrigin(label, layout, side);
      const { r, g, b } = hexToUnitRgb(label.color, '#ffffff');
      layout.getQuads().forEach(quad => {
        array.set([
          label.x, label.y, label.z,
          origin.x + quad.x, origin.y + quad.y, quad.width, quad.height,
          quad.cell[0], quad.cell[1], quad.cell[2], quad.cell[3],
          r, g, b, alpha * quad.alpha,
          side[0], side[1], label.radius ?? 0, label.turn ?? 10,
          label.growth ?? 0, appearsAt, label.maxScale ?? NO_LIMIT,
          label.halo ?? 1, label.fade ?? 0, isFirm ? 1 : 0, bornAt
        ], offset);
        offset += FLOATS_PER_GLYPH;
      });
    });
    this.geometry.instanceCount = this.count;
    // Only what changed goes to the graphics card, together with changes it has not received yet (a count of -1 means it has).
    const start = first * FLOATS_PER_GLYPH;
    const from = updateRange.count < 0 ? start : Math.min(start, updateRange.offset);
    const to = updateRange.count < 0 ? offset : Math.max(offset, updateRange.offset + updateRange.count);
    Object.assign(updateRange, { offset: from, count: to - from });
    this.buffer.needsUpdate = true;
  }

  /** Replaces the text by single letters that lie anywhere, from AreaText.getLetters(). */
  setLetters(letters) {
    this.count = letters.length;
    this.group.visible = this.count > 0;
    if (!this.count) return;
    this.reserve(this.count);
    letters.forEach(({ point, right, up, box, cell, color, alpha, halo, reach }, index) => {
      const { r, g, b } = hexToUnitRgb(color, '#ffffff');
      this.buffer.array.set([...point, ...box, ...cell, r, g, b, alpha, ...right, 0, ...up, halo, 0, reach, LONG_AGO], index * FLOATS_PER_GLYPH);
    });
    this.geometry.instanceCount = this.count;
    Object.assign(this.buffer.updateRange, { offset: 0, count: this.count * FLOATS_PER_GLYPH });
    this.buffer.needsUpdate = true;
  }

  dispose() {
    this.group.clear();
    this.geometry?.dispose();
    this.materials.forEach(material => material.dispose());
  }
}
