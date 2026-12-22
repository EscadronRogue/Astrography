/**
 * @file All text of one map: names, distances, constellations, planes and scales.
 */
import * as THREE from '../../vendor/three.js';
import { EmblemLayer } from '../layers/emblemLayer.js';
import { getCrowdShare } from '../mapStyle.js';
import { AreaText } from './areaText.js';
import { getGlyphAtlas } from './glyphAtlas.js';
import { SIDES } from './labelGeometry.js';
import { SkyLayout, ZOOM_STEP } from './skyLayout.js';
import { SpaceLayout } from './spaceLayout.js';
import { FADE_IN, TextMesh, createTextUniforms } from './textMesh.js';

/** Kinds of text. Those listed first get their place first. */
const SOURCES = Object.freeze(['empires', 'main-stars', 'route', 'clouds', 'directions', 'constellations', 'scale', 'stars', 'connections']);

/** Milliseconds per frame for giving text its place: after a change, and while the map is looked at. */
const CHANGE_BUDGET = 40;
const FRAME_BUDGET = 6;

const getKey = ({ label }) => label.key ?? label.text;

/**
 * Labels are { x, y, z, text, size, color } with optional
 * - `note`: more text behind it, smaller and fainter
 * - `key`: what tells it apart from the others, if the text does not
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
  /**
   * @param {string} placement - See TextMesh.
   * @param {number} options.areaOrder - When names of areas are drawn: before stars and all other text.
   */
  constructor(placement, starUniforms, { areaOrder }) {
    this.atlas = getGlyphAtlas();
    this.uniforms = createTextUniforms(starUniforms);
    this.mesh = new TextMesh(this.atlas, placement, { uniforms: this.uniforms, renderOrder: 6, haloStrength: 0.7 });
    this.focusMesh = new TextMesh(this.atlas, placement, { uniforms: this.uniforms, renderOrder: 7, haloStrength: 0.95 });
    this.group = new THREE.Group();
    this.areas = new AreaText(label => this.atlas.layoutText(label));
    this.areaMesh = new TextMesh(this.atlas, placement === 'flat' ? 'flatSurface' : 'surface', {
      // They are a background, so they do not stand out more when there are many stars.
      uniforms: { ...this.uniforms, crowd: { value: 0 } }, renderOrder: areaOrder, haloStrength: 0.3
    });
    /** Runs when a picture on an emblem is ready to be drawn. */
    this.onPictureLoad = () => {};
    this.emblemLayer = new EmblemLayer(() => {
      this.areas.isStale = true;
      this.onPictureLoad();
    }, areaOrder + 0.02);
    this.group.add(this.areaMesh.group, this.emblemLayer.group, this.mesh.group, this.focusMesh.group);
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

  /** Names of areas, see AreaText.setAreas(). They are a background that keeps no other text away. */
  setAreas(areas, createCast) {
    this.areas.setAreas(areas, createCast);
  }

  /** Returns whether it has to be called again soon. */
  updateAreas(view) {
    const { hasChanged, isBusy } = this.areas.update(view);
    if (hasChanged) this.drawAreas();
    this.view = view;
    return isBusy;
  }

  drawAreas() {
    this.areaMesh.setLetters(this.areas.getLetters());
    this.emblemLayer.setEmblems(this.areas.getEmblems());
  }

  finishAreas() {
    if (!this.view) return;
    this.areas.finish(this.view);
    this.drawAreas();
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
    this.areaMesh.dispose();
    this.emblemLayer.dispose();
    this.mesh.dispose();
    this.focusMesh.dispose();
  }
}

/** Text of the globe and the flat map. */
export class SkyText extends MapText {
  constructor(placement, surface, starUniforms) {
    super(placement, starUniforms, { areaOrder: 3.5 });
    this.layout = new SkyLayout(surface, label => this.atlas.layoutText(label));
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
    const areAreasBusy = this.updateAreas(view);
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
    return areAreasBusy || !this.layout.isReady(view.zoom) || now < this.fadesUntil;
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
    if (this.isDrawn && first > 0) this.mesh.addItems(this.getDrawnItems(items.slice(first)));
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
    this.finishAreas();
    this.uniforms.time.value += FADE_IN;
  }

  getFocusSide(label) {
    const place = this.layout.items.find(item => item.label === label);
    return place?.side ?? this.layout.getSideInside(label, this.view.zoom);
  }

  /** The name of a star at a point of the view. */
  findLabelAt(x, y, view) {
    return this.layout.findLabelAt(x, y, { ...view, zoom: this.view.zoom });
  }
}

/** Text of the 3D map. */
export class SpaceText extends MapText {
  constructor(starUniforms) {
    super('space', starUniforms, { areaOrder: -1.2 });
    this.layout = new SpaceLayout(label => this.atlas.layoutText(label));
  }

  /** Takes the view of SpaceLayout.update(). Returns whether it has to be called again soon. */
  update(view) {
    this.uniforms.zoom.value = view.zoom;
    this.uniforms.crowd.value = getCrowdShare(this.discs.length);
    if (this.isStale) {
      this.isStale = false;
      this.isFocusStale = true;
      this.layout.setGroups(this.collectGroups());
    }
    const hasMoved = view.viewKey !== this.lastViewKey;
    this.lastViewKey = view.viewKey;
    const { hasChanged, isBusy } = this.layout.update({
      ...view,
      hasMoved,
      discs: this.discs,
      firstLabel: this.labelsByStar.get(view.firstStar)
    });
    const areAreasBusy = this.updateAreas(view);
    if (hasChanged || !this.isDrawn) {
      this.draw(this.layout.items);
      this.isFocusStale = true;
    }
    if (this.isFocusStale) this.drawFocus();
    return isBusy || areAreasBusy;
  }

  getFocusSide(label) {
    return this.layout.getState(label)?.side ?? SIDES.right;
  }

  /** Ends all fades, for a picture of the map. */
  finish() {
    this.layout.finish();
    this.finishAreas();
    this.draw(this.layout.items);
  }

  findLabelAt(x, y) {
    return this.layout.findLabelAt(x, y);
  }
}
