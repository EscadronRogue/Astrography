/**
 * @file All text of one map: names, distances, constellations, planes and scales.
 */
import * as THREE from '../../vendor/three.js';
import { getGlyphAtlas } from './glyphAtlas.js';
import { SIDES } from './labelGeometry.js';
import { SkyLayout, ZOOM_STEP } from './skyLayout.js';
import { SpaceLayout, TICK } from './spaceLayout.js';
import { TextMesh, createTextUniforms } from './textMesh.js';

/** Kinds of text. Those listed first get their place first. */
const SOURCES = Object.freeze(['main-stars', 'directions', 'constellations', 'scale', 'stars', 'connections']);

/** Milliseconds per frame for giving text its place: after a change, and while the map is looked at. */
const CHANGE_BUDGET = 40;
const FRAME_BUDGET = 6;

/**
 * Labels are { x, y, z, text, size, color } with optional
 * - `note`: more text behind it, smaller and fainter
 * - `key`: what tells it apart from the others, if the text does not
 * - `star`, `stars` and `radius`: the star it names, all stars it stands for, and their size in scene units
 * - `centered`: sits on its point instead of beside it, `raise` pixels higher
 * - `span`: length of the line it describes; left out while the line is shorter than the text
 * - `isMinor`: waits for a closer look where stars are crowded
 * - `alpha`, `font` (see MAP_FONTS)
 * and on the sky maps
 * - `turn`: angle from east of the line it runs along; without it, it follows the parallel
 * - `places`: positions { x, y, z } to choose from, best first
 * - `growth`: how fast it grows with the zoom, from 0 (never) to 1 (like the map)
 * - `maxScale`: most scene units per pixel, for names that have to fit into an area
 */
class MapText {
  constructor(placement, { sizeFactor, minRadius }) {
    this.atlas = getGlyphAtlas();
    this.uniforms = createTextUniforms({ sizeFactor, minRadius });
    const isSpace = placement === 'space';
    this.mesh = new TextMesh(this.atlas, placement, { uniforms: this.uniforms, renderOrder: 6, haloStrength: isSpace ? 0.75 : 0.88 });
    this.focusMesh = new TextMesh(this.atlas, placement, { uniforms: this.uniforms, renderOrder: 7, haloStrength: 0.95 });
    this.group = new THREE.Group();
    this.group.add(this.mesh.group, this.focusMesh.group);
    this.sources = new Map(SOURCES.map(name => [name, { labels: [], opacity: 1 }]));
    this.labelsByStar = new Map();
    this.focus = [];
    this.isStale = true;
  }

  setLabels(name, labels) {
    const source = this.sources.get(name);
    if (!labels.length && !source.labels.length) return;
    source.labels = labels;
    this.isStale = true;
  }

  setOpacity(name, opacity) {
    const source = this.sources.get(name);
    if (source.opacity === opacity) return;
    // Text that cannot be seen needs no place.
    if (source.opacity > 0.01 !== opacity > 0.01) this.isStale = true;
    source.opacity = opacity;
    this.isDrawn = false;
  }

  /** Stars whose names stand out, as { star, color }. */
  setFocus(focus) {
    const isSame = focus.length === this.focus.length &&
      focus.every(({ star, color }, index) => star === this.focus[index].star && color === this.focus[index].color);
    if (isSame) return;
    this.focus = focus;
    this.isFocusStale = true;
  }

  /** Labels that can be seen, by source. */
  collectGroups() {
    this.labelsByStar.clear();
    return [...this.sources.values()].map(source => {
      const { labels, opacity } = source;
      labels.forEach(label => {
        label.source = source;
        label.stars?.forEach(star => this.labelsByStar.set(star, label));
      });
      return opacity > 0.01 ? labels : [];
    });
  }

  draw(items) {
    this.isDrawn = true;
    this.mesh.setItems(items.map(item => ({ ...item, alpha: (item.alpha ?? 1) * item.label.source.opacity * (item.label.alpha ?? 1) })));
  }

  drawFocus() {
    this.isFocusStale = false;
    this.focusMesh.setItems(this.focus
      .map(({ star, color }) => ({ label: this.labelsByStar.get(star), color }))
      .filter(({ label }) => label)
      .map(({ label, color }) => ({ ...this.getFocusPlace(label), label, color })));
  }

  dispose() {
    this.mesh.dispose();
    this.focusMesh.dispose();
  }
}

/** Text of the globe and the flat map. */
export class SkyText extends MapText {
  constructor(placement, surface, options) {
    super(placement, options);
    this.layout = new SkyLayout(surface, label => this.atlas.layoutText(label));
    this.view = null;
  }

  setDiscs(discs) {
    this.discs = discs;
    this.isStale = true;
  }

  /**
   * @param {Object} view
   * @param {number} view.unit - Scene units per pixel at zoom 1.
   * @param {number} view.zoom
   * @param {number} view.minZoom
   * @param {Function} view.getRadius - (radius, zoom, unit) → drawn radius of a star in scene units.
   * @returns {boolean} Whether it has to be called again soon.
   */
  update(view) {
    const isNew = this.isStale || view.unit !== this.view?.unit || view.minZoom !== this.view?.minZoom;
    this.view = view;
    this.uniforms.unit.value = view.unit / view.zoom;
    this.uniforms.zoom.value = view.zoom;
    if (isNew) {
      this.isStale = false;
      this.isFocusStale = true;
      this.isDrawn = false;
      this.layout.reset({ ...view, groups: this.collectGroups(), discs: this.discs ?? [] });
    }
    // The next step is prepared ahead, so its text is there when the viewer zooms in.
    const ahead = view.zoom * ZOOM_STEP;
    this.place(ahead, performance.now() + (isNew ? CHANGE_BUDGET : FRAME_BUDGET));
    return !this.layout.isReady(ahead);
  }

  getFocusPlace(label) {
    const place = this.layout.items.find(item => item.label === label);
    return { side: place?.side ?? this.layout.getSideInside(label, this.view.zoom) };
  }

  place(zoom, deadline) {
    if (this.layout.extendTo(zoom, deadline)) this.isDrawn = false;
    // Until the most important text is back in place after a change, the old one stays.
    if (!this.isDrawn && this.layout.isReady(this.view.zoom)) {
      this.draw(this.layout.items);
      this.isFocusStale = true;
    }
    if (this.isFocusStale) this.drawFocus();
  }

  /** Places all text at once, for a picture of the map. */
  finish() {
    this.place(this.view.zoom, Infinity);
  }

  findStarAt(x, y, view) {
    return this.layout.findLabelAt(x, y, { ...view, zoom: this.view.zoom })?.star ?? null;
  }
}

/** Text of the 3D map. */
export class SpaceText extends MapText {
  constructor(options) {
    super('space', options);
    this.layout = new SpaceLayout(label => this.atlas.layoutText(label));
  }

  setDiscs() {}

  /** Takes the view of SpaceLayout.update() with `depthRange`. Returns whether it has to be called again soon. */
  update(view) {
    this.uniforms.zoom.value = view.zoom;
    this.uniforms.focus.value = view.focus;
    this.uniforms.depthRange.value = view.depthRange;
    if (this.isStale) {
      this.isStale = false;
      this.isFocusStale = true;
      this.layout.setGroups(this.collectGroups());
    }
    const { hasChanged, isBusy } = this.layout.update({ ...view, firstLabel: this.labelsByStar.get(view.firstStar) });
    if (hasChanged || !this.isDrawn) {
      this.draw(this.layout.items);
      this.isFocusStale = true;
    }
    if (this.isFocusStale) this.drawFocus();
    return isBusy;
  }

  getFocusPlace(label) {
    return { side: this.layout.getState(label)?.side ?? SIDES.right, tick: TICK };
  }

  /** Ends all fades, for a picture of the map. */
  finish() {
    this.layout.finish();
    this.draw(this.layout.items);
  }

  findStarAt(x, y) {
    return this.layout.findLabelAt(x, y)?.star ?? null;
  }
}
