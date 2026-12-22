/**
 * @file Decides which text the 3D map shows while it turns.
 *
 * There names move past each other all the time, so some have to give way. To keep
 * that calm, a name stays on the side where it appeared, may be touched a little
 * before it gives way, and only comes back when it has had enough room for a
 * while. Coming and going are slow fades.
 */
import { CENTERED, SIDES, getCrowding, getMinorZoom, getTextOrigin } from './labelGeometry.js';

export const TICK = 7;
const MARK_SIZE = 4;
const FADE_MS = 260;
/** How long a place has to be free before a name takes it: while the map moves, and at rest. */
const MOVING_DELAY_MS = 450;
const RESTING_DELAY_MS = 180;
/** The map counts as moving until this long after its last movement. */
const REST_AFTER_MS = 140;
/** Pixels of free space a name needs to appear, and how much of its box may be covered before it goes. */
const PADDING_X = 10;
const PADDING_Y = 4;
const TOLERANCE_X = 8;
const TOLERANCE_Y = 0.3;
const UNCROWDED_STAR_COUNT = 1500;
/** Pixels. Only stars larger than this can hide others. */
const MIN_COVER_RADIUS = 16;
/** Light-years a star has to be nearer to hide another. Those of one system are drawn on top of each other. */
const MIN_DEPTH_DIFFERENCE = 0.3;
/** Points of a star that are all behind another when it is hidden, in radii. */
const STAR_POINTS = Object.freeze([[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]);
/** The same for text, as shares of its width. */
const TEXT_POINTS = Object.freeze([0.2, 0.45, 0.65]);
const STAR_SIDES = Object.freeze([SIDES.right, SIDES.left]);
const CENTER_ONLY = Object.freeze([CENTERED]);

/** Remembers which parts of the screen are taken. */
class ScreenMarks {
  constructor(width, height) {
    this.columns = Math.ceil(width / MARK_SIZE) + 1;
    this.rows = Math.ceil(height / MARK_SIZE) + 1;
    this.marks = new Uint8Array(this.columns * this.rows);
  }

  /** Calls back with the first and last mark of each row under a box until that returns false. */
  everyRow({ left, top, right, bottom }, callback) {
    const from = Math.max(0, Math.floor(left / MARK_SIZE));
    const to = Math.min(this.columns - 1, Math.floor(right / MARK_SIZE));
    const last = Math.min(this.rows - 1, Math.floor(bottom / MARK_SIZE));
    if (from > to) return true;
    for (let row = Math.max(0, Math.floor(top / MARK_SIZE)); row <= last; row += 1) {
      if (!callback(row * this.columns + from, row * this.columns + to)) return false;
    }
    return true;
  }

  isFree(box) {
    return this.everyRow(box, (from, to) => {
      for (let mark = from; mark <= to; mark += 1) if (this.marks[mark]) return false;
      return true;
    });
  }

  fill(box) {
    this.everyRow(box, (from, to) => {
      this.marks.fill(1, from, to + 1);
      return true;
    });
  }
}

/** Remembers how near the large stars are that cover each part of the screen. */
class ScreenDepths {
  constructor(width, height, discs) {
    this.columns = Math.ceil(width / MARK_SIZE) + 1;
    this.rows = Math.ceil(height / MARK_SIZE) + 1;
    this.depths = new Float32Array(this.columns * this.rows).fill(Infinity);
    discs.forEach(disc => { if (disc.radius > MIN_COVER_RADIUS) this.add(disc); });
  }

  add({ x, y, radius, depth }) {
    const last = Math.min(this.rows - 1, Math.floor((y + radius) / MARK_SIZE));
    for (let row = Math.max(0, Math.ceil((y - radius) / MARK_SIZE)); row <= last; row += 1) {
      const half = Math.sqrt(Math.max(0, radius ** 2 - (row * MARK_SIZE - y) ** 2));
      const to = Math.min(this.columns - 1, Math.floor((x + half) / MARK_SIZE));
      for (let column = Math.max(0, Math.ceil((x - half) / MARK_SIZE)); column <= to; column += 1) {
        const mark = row * this.columns + column;
        if (depth < this.depths[mark]) this.depths[mark] = depth;
      }
    }
  }

  /** Whether a large star lies in front of a point. */
  isHidden(x, y, depth) {
    const column = Math.round(x / MARK_SIZE);
    const row = Math.round(y / MARK_SIZE);
    if (column < 0 || row < 0 || column >= this.columns || row >= this.rows) return false;
    return this.depths[row * this.columns + column] < depth - MIN_DEPTH_DIFFERENCE;
  }
}

const getKey = label => label.key ?? label.text;

function grow({ left, top, right, bottom }, x, y) {
  return { left: left - x, top: top - y, right: right + x, bottom: bottom + y };
}

export class SpaceLayout {
  constructor(layoutText) {
    this.layoutText = layoutText;
    /** What is known about each label by its key. */
    this.states = new Map();
    this.groups = [];
    this.isFresh = true;
    this.lastMove = -Infinity;
    this.lastUpdate = 0;
    /** Text on the map, also while it fades: { label, side, alpha, tick }. */
    this.items = [];
  }

  /** New labels, most important group first. Text that was there before keeps its place. */
  setGroups(groups) {
    const states = new Map();
    this.groups = groups.map(labels => labels.map(label => {
      const key = getKey(label);
      const known = this.states.get(key);
      const state = { side: null, isShown: false, alpha: 0, freeSince: null, box: null, ...known, label, isMain: false };
      states.set(key, state);
      return state;
    }));
    this.states = states;
    this.isFresh = true;
  }

  getState(label) {
    return this.states.get(getKey(label));
  }

  getBox({ label }, side, view) {
    const { point, zoom, focus, getRadius } = view;
    const layout = (label.layout ??= this.layoutText(label));
    const scale = zoom ** (label.growth ?? 0) * Math.max(0.85, Math.min(1.15, Math.sqrt(focus / point.depth)));
    const radius = label.star ? getRadius(label.radius, point.scale) : 0;
    const origin = getTextOrigin(label, layout, side, label.star ? TICK + 3 : undefined);
    const left = point.x + side[0] * radius + origin.x * scale;
    const middle = point.y - side[1] * radius - origin.y * scale;
    const halfHeight = layout.height * scale / 2;
    return { left, right: left + layout.width * scale, top: middle - halfHeight, bottom: middle + halfHeight };
  }

  /**
   * @param {Object} view
   * @param {Function} view.project - From createProjector().
   * @param {boolean} view.hasMoved - Whether the camera moved since the last call.
   * @param {Object[]} view.discs - Stars on screen as { x, y, depth, radius }.
   * @param {Object[]} view.reserved - Boxes { x, y, width, height } to keep free.
   * @param {Object} [view.firstLabel] - Always shown, such as the name of the selected star.
   * @returns {{ hasChanged: boolean, isBusy: boolean }} Whether to draw the text again, and whether to call again soon.
   */
  update(view) {
    const { width, height, now, hasMoved, reserved = [], discs = [], firstLabel = null } = view;
    if (hasMoved) this.lastMove = now;
    const isMoving = now - this.lastMove < REST_AFTER_MS;
    const delay = this.isFresh ? 0 : isMoving ? MOVING_DELAY_MS : RESTING_DELAY_MS;
    const taken = new ScreenMarks(width, height);
    const covered = new ScreenMarks(width, height);
    reserved.forEach(box => taken.fill({ left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height }));
    if (discs.length <= UNCROWDED_STAR_COUNT) {
      discs.forEach(({ x, y, radius }) => {
        if (radius > 2) covered.fill({ left: x - radius * 0.7, right: x + radius * 0.7, top: y - radius * 0.7, bottom: y + radius * 0.7 });
      });
    }
    const depths = new ScreenDepths(width, height, discs);
    const context = { ...view, taken, covered, depths, delay, crowding: getCrowding(discs.length), point: {} };

    let isWaiting = isMoving;
    const visit = (states, wasShown) => states.forEach(state => {
      if (state.visited === now || state.isShown !== wasShown) return;
      state.visited = now;
      if (this.updateState(state, context)) isWaiting = true;
    });
    this.states.forEach(state => { state.visited = -1; });
    const first = [...this.states.values()].filter(({ label }) => label === firstLabel);
    first.forEach(state => {
      state.isShown ||= this.isInView(state, context);
      state.side ??= SIDES.right;
    });
    visit(first, true);
    // The best-known stars come first. After that, what is there goes before what could come.
    const [main = [], ...others] = this.groups;
    main.forEach(state => { state.isMain = true; });
    visit(main, true);
    visit(main, false);
    others.forEach(states => visit(states, true));
    others.forEach(states => visit(states, false));

    const isFading = this.fade(now);
    this.isFresh = false;
    return { hasChanged: this.hasChanged, isBusy: isFading || isWaiting };
  }

  isInView({ label }, { project, point, width, height }) {
    return project(label.x, label.y, label.z, point) &&
      point.x > 0 && point.y > 0 && point.x < width && point.y < height;
  }

  /** Whether a star is completely behind a nearer one. */
  isBehindStar({ label }, { point: { x, y, depth, scale }, depths, getRadius }) {
    if (!label.star) return false;
    const radius = getRadius(label.radius, scale);
    return STAR_POINTS.every(([right, up]) => depths.isHidden(x + right * radius, y + up * radius, depth));
  }

  /** Shows or hides one label. Returns whether it waits for its place to stay free. */
  updateState(state, view) {
    const { taken, covered, depths, point, width, zoom, now, delay, crowding, firstLabel } = view;
    const { label } = state;
    const isInView = this.isInView(state, view) &&
      (!label.isMinor || label === firstLabel || zoom >= getMinorZoom(crowding) * (state.isShown ? 0.9 : 1)) &&
      // The length of a line is only written on lines that are longer than the text.
      (label.span === undefined || label.span * point.scale > (label.layout ??= this.layoutText(label)).width * (state.isShown ? 1 : 1.3)) &&
      (label === firstLabel || !this.isBehindStar(state, view));
    if (!isInView) {
      state.isShown = false;
      state.freeSince = null;
      return false;
    }

    // Names and distances keep off stars. Only the best-known names cover them rather than be left out.
    const keepsOff = label.star || label.span !== undefined;
    if (state.isShown) {
      const box = this.getBox(state, state.side, view);
      const tolerance = (box.bottom - box.top) * TOLERANCE_Y;
      const isHidden = keepsOff && !state.isMain && TEXT_POINTS.every(share => (
        depths.isHidden(box.left + (box.right - box.left) * share, (box.top + box.bottom) / 2, point.depth)
      ));
      if (label === firstLabel || (!isHidden && taken.isFree(grow(box, -TOLERANCE_X, -tolerance)))) {
        taken.fill(box);
        state.box = box;
        return false;
      }
      state.isShown = false;
      state.freeSince = null;
      return false;
    }

    const places = (label.centered ? CENTER_ONLY : STAR_SIDES)
      .map(side => ({ side, box: this.getBox(state, side, view) }))
      .filter(({ box }) => box.left >= 4 && box.right <= width - 4 && taken.isFree(grow(box, PADDING_X * crowding, PADDING_Y * crowding)));
    const place = places.find(({ box }) => !keepsOff || covered.isFree(box)) ?? (state.isMain ? places[0] : null);
    if (place) {
      const { side, box } = place;
      if (state.side !== side || state.freeSince === null) state.freeSince = now;
      // While the old text still fades out it cannot reappear elsewhere.
      if (state.alpha === 0 || !state.side) state.side = side;
      taken.fill(box);
      if (now - state.freeSince < delay || state.side !== side) return true;
      state.isShown = true;
      state.box = box;
      return false;
    }
    state.freeSince = null;
    return false;
  }

  /** Moves every label a little toward shown or hidden and lists the text to draw. */
  fade(now) {
    const change = this.isFresh ? 1 : Math.min(1, Math.max(0, now - this.lastUpdate) / FADE_MS);
    this.lastUpdate = now;
    this.hasChanged = this.isFresh;
    let isFading = false;
    this.items = [];
    this.states.forEach(state => {
      const target = state.isShown ? 1 : 0;
      if (state.alpha !== target) {
        state.alpha = target > state.alpha ? Math.min(1, state.alpha + change) : Math.max(0, state.alpha - change);
        this.hasChanged = true;
        isFading ||= state.alpha !== target;
      }
      if (state.alpha > 0) {
        this.items.push({ label: state.label, side: state.side, alpha: state.alpha, tick: state.label.star ? TICK : 0, isShown: state.isShown });
      }
    });
    return isFading;
  }

  /** Ends all fades, for a picture of the map. */
  finish() {
    this.states.forEach(state => { state.alpha = state.isShown ? 1 : 0; });
    this.isFresh = true;
    this.fade(this.lastUpdate);
    this.isFresh = false;
  }

  findLabelAt(x, y) {
    for (const { isShown, box, label } of this.states.values()) {
      if (isShown && label.star && box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return label;
    }
    return null;
  }
}
