/**
 * @file All text of one map: names, distances, constellations, planes and scales.
 */
import * as THREE from '../../vendor/three.js';
import { getCrowdShare } from '../mapStyle.js';
import { getGlyphAtlas } from './glyphAtlas.js';
import { SIDES } from './labelGeometry.js';
import { SkyLayout, ZOOM_STEP } from './skyLayout.js';
import { SpaceLayout } from './spaceLayout.js';
import { SurfaceText } from './surfaceText.js';
import { FADE_IN, TextMesh, createTextUniforms } from './textMesh.js';

/** Kinds of text. Those listed first get their place first. */
const SOURCES = Object.freeze(['main-stars', 'clouds', 'directions', 'constellations', 'scale', 'stars', 'connections', 'places']);

/** Milliseconds per frame for giving text its place: after a change, and while the map is looked at. */
const CHANGE_BUDGET = 40;
const FRAME_BUDGET = 6;

const getKey = ({ label }) => label.key ?? label.text;
/** Whether a label is one of SurfaceText. */
const isOnSurface = label => Boolean(label.skin || label.flat);

/**
 * Labels are { x, y, z, text, size, color } with optional
 * - `note`: more text behind it, smaller and fainter
 * - `key`: what tells it apart from the others, if the text does not
 * - `place`: the sea or continent it names
 * - `isBackground`: lies below all other text and keeps nothing away, with
 *   `mayBeCovered` if it is shown even where there is no free place
 * - `star`, `stars` and `radius`: the star it names, all stars it stands for, and their size from the settings
 * - what TEXT_STYLES in mapStyle.js contains
 * - `centered`: sits on its point instead of beside it, `raise` pixels higher
 * - `span`: length of the line it describes; left out while the line is shorter than the text
 * - `places`: positions { x, y, z } to choose from, best first
 * and on the sky maps
 * - `turn`: angle from east of the line it runs along; without it, it follows the parallel
 * - `maxScale`: most scene units per pixel, for names that have to fit into an area
 */
class MapText {
  constructor(placement, starUniforms) {
    this.atlas = getGlyphAtlas();
    this.uniforms = createTextUniforms(starUniforms);
    this.mesh = new TextMesh(this.atlas, placement, { uniforms: this.uniforms, renderOrder: 6, haloStrength: 0.7 });
    this.focusMesh = new TextMesh(this.atlas, placement, { uniforms: this.uniforms, renderOrder: 7, haloStrength: 0.95 });
    this.group = new THREE.Group();
    this.group.add(this.mesh.group, this.focusMesh.group);
    this.sources = new Map(SOURCES.map(name => [name, { labels: [], opacity: 1 }]));
    this.labelsByStar = new Map();
    this.discs = [];
    this.focus = [];
    this.isStale = true;
  }

  setLabels(name, labels) {
    const source = this.sources.get(name);
    if (!labels.length && !source.labels.length) return;
    source.labels = labels;
    this.isStale = true;
  }

  /** Stars as { x, y, z, star, radius }, with their size from the settings as radius. */
  setDiscs(discs) {
    this.discs = discs;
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

  /** Stars whose names stand out. */
  setFocus(focus) {
    if (focus.length === this.focus.length && focus.every((star, index) => star === this.focus[index])) return;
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

  /** Items of the layout with everything that decides how strong they are. */
  getDrawnItems(items) {
    return items.map(item => ({ ...item, alpha: (item.alpha ?? 1) * item.label.source.opacity * (item.label.alpha ?? 1) }));
  }

  draw(items) {
    this.isDrawn = true;
    this.mesh.setItems(this.getDrawnItems(items));
  }

  drawFocus() {
    this.isFocusStale = false;
    this.focusMesh.setItems(this.focus
      .map(star => this.labelsByStar.get(star))
      .filter(Boolean)
      .map(label => ({ side: this.getFocusSide(label), label, isFirm: true })));
  }

  /** Does some work between two frames. Returns whether there is more. */
  prepareNext() {
    return false;
  }

  dispose() {
    this.mesh.dispose();
    this.focusMesh.dispose();
  }
}

/** Text of the globe and the flat map. */
export class SkyText extends MapText {
  constructor(placement, surface, starUniforms) {
    super(placement, starUniforms);
    this.layout = new SkyLayout(surface, label => this.atlas.layoutText(label));
    this.backgroundMesh = new TextMesh(this.atlas, placement, { uniforms: this.uniforms, renderOrder: 3.5, haloStrength: 0.45 });
    this.group.add(this.backgroundMesh.group);
    this.view = null;
    this.drawnCount = 0;
    this.fadesUntil = 0;
  }

  /**
   * @param {Object} view
   * @param {number} view.unit - Scene units per pixel at zoom 1.
   * @param {number} view.zoom
   * @param {number} view.minZoom
   * @param {Function} view.getRadius - (size, zoom) → drawn radius of a star in pixels.
   * @param {Function} view.isInView - Whether a scene position is in or near the view.
   * @returns {boolean} Whether it has to be called again soon.
   */
  update(view) {
    const { now } = view;
    const isNew = this.isStale || view.unit !== this.view?.unit || view.minZoom !== this.view?.minZoom;
    this.view = view;
    this.uniforms.crowd.value = getCrowdShare(this.discs.length);
    this.uniforms.unit.value = view.unit / view.zoom;
    this.uniforms.zoom.value = view.zoom;
    this.uniforms.time.value = this.getTime(now);
    if (isNew) {
      this.isStale = false;
      this.isFocusStale = true;
      this.isDrawn = false;
      if (!this.isReplacing) this.known = new Set(this.layout.items.filter(({ appearsAt }) => appearsAt <= view.zoom).map(getKey));
      /** While the new text is not there yet, the old one stays. */
      this.isReplacing = true;
      this.layout.reset({ ...view, groups: this.collectGroups(), discs: this.discs });
    }
    this.layout.isInView = view.isInView;
    this.layout.extendTo(view.zoom, performance.now() + (isNew ? CHANGE_BUDGET : FRAME_BUDGET));
    this.drawPlaced(now);
    if (this.isFocusStale) this.drawFocus();
    return !this.layout.isReady(view.zoom) || now < this.fadesUntil;
  }

  /** Text of the background is drawn below stars and all other text. */
  getLayers(items) {
    return [
      [this.backgroundMesh, items.filter(({ label }) => label.isBackground)],
      [this.mesh, items.filter(({ label }) => !label.isBackground)]
    ];
  }

  draw(items) {
    this.isDrawn = true;
    this.getLayers(items).forEach(([mesh, own]) => mesh.setItems(this.getDrawnItems(own)));
  }

  dispose() {
    super.dispose();
    this.backgroundMesh.dispose();
  }

  /** Seconds, small enough for the graphics card. */
  getTime(now) {
    this.startTime ??= now;
    return (now - this.startTime) / 1000;
  }

  /** Draws text that got its place since the last time. What can be seen at once fades in, unless it was there before. */
  drawPlaced(now) {
    const { items } = this.layout;
    if (this.isReplacing && !this.layout.isReady(this.view.zoom)) return;
    const first = this.isReplacing ? 0 : this.drawnCount;
    if (first === items.length && this.isDrawn) return;
    for (let index = first; index < items.length; index += 1) {
      const item = items[index];
      if (item.appearsAt > this.view.zoom || (this.isReplacing && this.known.has(getKey(item)))) continue;
      item.bornAt = this.getTime(now);
      this.fadesUntil = now + FADE_IN * 1000;
    }
    if (this.isDrawn && first > 0) {
      this.getLayers(items.slice(first)).forEach(([mesh, own]) => mesh.addItems(this.getDrawnItems(own)));
    }
    else this.draw(items);
    this.drawnCount = items.length;
    this.isReplacing = false;
    this.isFocusStale = true;
  }

  /**
   * Works on text that cannot be seen yet: that of the rest of the map, and that of the next
   * zoom step, so it is there when the viewer gets to it.
   */
  prepareNext() {
    const next = this.view.zoom * ZOOM_STEP;
    const deadline = performance.now() + FRAME_BUDGET;
    if (this.layout.isComplete()) this.layout.extendTo(next, deadline);
    else this.layout.complete(deadline);
    this.drawPlaced(this.view.now);
    return !this.layout.isReady(next) || !this.layout.isComplete();
  }

  /** Places all text that can be seen at once and ends all fades, for a picture of the map. */
  finish() {
    this.layout.extendTo(this.view.zoom);
    this.drawPlaced(this.view.now);
    this.uniforms.time.value += FADE_IN;
  }

  getFocusSide(label) {
    const place = this.layout.items.find(item => item.label === label);
    return place?.side ?? this.layout.getSideInside(label, this.view.zoom);
  }

  /** The name of a star or a place at a point of the view. */
  findLabelAt(x, y, view) {
    return this.layout.findLabelAt(x, y, { ...view, zoom: this.view.zoom });
  }
}

/** Text of the 3D map. */
export class SpaceText extends MapText {
  constructor(starUniforms) {
    super('space', starUniforms);
    this.layout = new SpaceLayout(label => this.atlas.layoutText(label));
    /** Names on the skin of bodies, below all other text. */
    this.surface = new SurfaceText(label => this.atlas.layoutText(label));
    this.surfaceMesh = new TextMesh(this.atlas, 'surface', { uniforms: this.uniforms, renderOrder: -1.2, haloStrength: 0.28 });
    this.group.add(this.surfaceMesh.group);
  }

  /** Takes the view of SpaceLayout.update(). Returns whether it has to be called again soon. */
  update(view) {
    this.uniforms.zoom.value = view.zoom;
    this.uniforms.crowd.value = getCrowdShare(this.discs.length);
    if (this.isStale) {
      this.isStale = false;
      this.isFocusStale = true;
      const groups = this.collectGroups();
      this.surface.setLabels(groups.flat().filter(isOnSurface));
      this.layout.setGroups(groups.map(labels => labels.filter(label => !isOnSurface(label))));
    }
    const hasMoved = view.viewKey !== this.lastViewKey;
    this.lastViewKey = view.viewKey;
    const { hasChanged, isBusy } = this.layout.update({
      ...view,
      hasMoved,
      discs: this.discs,
      firstLabel: this.labelsByStar.get(view.firstStar)
    });
    const names = this.surface.update({ ...view, discs: this.discs, texts: this.layout.getBoxes() });
    if (names.hasChanged || !this.isDrawn) this.surfaceMesh.setLetters(this.surface.getLetters());
    if (hasChanged || !this.isDrawn) {
      this.draw(this.layout.items);
      this.isFocusStale = true;
    }
    if (this.isFocusStale) this.drawFocus();
    return isBusy || names.isBusy;
  }

  getFocusSide(label) {
    return this.layout.getState(label)?.side ?? SIDES.right;
  }

  /** Ends all fades, for a picture of the map. */
  finish() {
    this.layout.finish();
    this.surface.finish();
    this.draw(this.layout.items);
    this.surfaceMesh.setLetters(this.surface.getLetters());
  }

  findLabelAt(x, y) {
    return this.layout.findLabelAt(x, y);
  }

  dispose() {
    super.dispose();
    this.surfaceMesh.dispose();
  }
}
