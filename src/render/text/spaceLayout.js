/**
 * @file Decides which text the 3D map shows while it turns.
 *
 * Names of nearer stars take precedence. They are placed one after another from the
 * nearest to the farthest, and a name is left out only when a nearer name or star is
 * in its way. Everything else that is written on the map comes after the names.
 *
 * To keep that calm, a name stays on the side where it appeared, may be touched a
 * little before it gives way, and comes and goes in short fades.
 */
import { getCrowding, getPerspective, getTextPerspective } from '../mapStyle.js';
import { APART, CENTERED, PADDING, SIDES, UNCROWDED_STAR_COUNT, getTextOrigin } from './labelGeometry.js';

const MARK_SIZE = 4;
const FADE_MS = 240;
/** How long a place has to be free before a name takes it: while the map moves, and at rest. */
const MOVING_DELAY_MS = 350;
const RESTING_DELAY_MS = 160;
/** While the map moves, hidden text looks for a place only in one of so many frames. */
const SEARCH_FRAMES = 3;
/** The map counts as moving until this long after its last movement. */
const REST_AFTER_MS = 140;
/** A name that is there counts as this much nearer, so two stars at the same distance do not take turns. */
const STAY_BONUS = 0.03;
/** How much of its box may be covered before a name goes, in pixels and as a share of its height. */
const TOLERANCE_X = 8;
const TOLERANCE_Y = 0.3;
/** Pixels. Only stars larger than this can hide others. */
const MIN_COVER_RADIUS = 16;
/** Pixels. Text does not have to keep off stars smaller than this. */
const MIN_DISC_RADIUS = 1.8;
/** Light-years a star has to be nearer to hide another. Those of one system are drawn on top of each other. */
const MIN_DEPTH_DIFFERENCE = 0.3;
/** Points of a star that are all behind another when it is hidden, in radii. */
const STAR_POINTS = Object.freeze([[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]);
/** The same for text, as shares of its width. */
const TEXT_POINTS = Object.freeze([0.2, 0.45, 0.65]);
const STAR_SIDES = Object.freeze(Object.values(SIDES));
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

/** Remembers how near the stars are that cover each part of the screen. */
class ScreenDepths {
  /** @param {Object[]} discs - Stars on screen as { x, y, depth, radius }, `share` of which counts. */
  constructor(width, height, discs, share = 1) {
    this.columns = Math.ceil(width / MARK_SIZE) + 1;
    this.rows = Math.ceil(height / MARK_SIZE) + 1;
    this.depths = new Float32Array(this.columns * this.rows).fill(Infinity);
    discs.forEach(({ x, y, depth, radius }) => this.add(x, y, depth, radius * share));
  }

  add(x, y, depth, radius) {
    const last = Math.min(this.rows - 1, Math.floor((y + radius) / MARK_SIZE));
    const first = Math.min(last, Math.ceil((y - radius) / MARK_SIZE));
    for (let row = Math.max(0, first); row <= last; row += 1) {
      const half = Math.sqrt(Math.max(0, radius ** 2 - (row * MARK_SIZE - y) ** 2));
      const to = Math.min(this.columns - 1, Math.floor((x + half) / MARK_SIZE));
      for (let column = Math.max(0, Math.min(to, Math.ceil((x - half) / MARK_SIZE))); column <= to; column += 1) {
        const mark = row * this.columns + column;
        if (depth < this.depths[mark]) this.depths[mark] = depth;
      }
    }
  }

  /** Whether a star lies in front of a point. */
  isHidden(x, y, depth) {
    const column = Math.round(x / MARK_SIZE);
    const row = Math.round(y / MARK_SIZE);
    if (column < 0 || row < 0 || column >= this.columns || row >= this.rows) return false;
    return this.depths[row * this.columns + column] < depth - MIN_DEPTH_DIFFERENCE;
  }

  /** Depth of the nearest star under a box, or Infinity when there is none. */
  getNearest({ left, top, right, bottom }) {
    const to = Math.min(this.columns - 1, Math.floor(right / MARK_SIZE));
    const last = Math.min(this.rows - 1, Math.floor(bottom / MARK_SIZE));
    let nearest = Infinity;
    for (let row = Math.max(0, Math.ceil(top / MARK_SIZE)); row <= last; row += 1) {
      for (let column = Math.max(0, Math.ceil(left / MARK_SIZE)); column <= to; column += 1) {
        nearest = Math.min(nearest, this.depths[row * this.columns + column]);
      }
    }
    return nearest;
  }
}

/** Names and distances do. */
const keepsOffStars = label => Boolean(label.star || label.span !== undefined);
const getKey = label => label.key ?? label.text;

function grow({ left, top, right, bottom }, x, y) {
  return { left: left - x, top: top - y, right: right + x, bottom: bottom + y };
}

export class SpaceLayout {
  constructor(layoutText) {
    this.layoutText = layoutText;
    /** What is known about each label by its key. */
    this.states = new Map();
    this.isFresh = true;
    this.lastMove = -Infinity;
    this.frame = 0;
    this.lastUpdate = 0;
    /** Text on the map, also while it fades: { label, side, alpha }. */
    this.items = [];
  }

  /**
   * New labels. Names of stars are placed by their distance from the viewer. Other text comes
   * after them, in the order of the groups. Text that was there before keeps its place.
   */
  setGroups(groups) {
    const states = new Map();
    groups.forEach((labels, group) => labels.forEach(label => {
      const key = getKey(label);
      const known = this.states.get(key);
      states.set(key, {
        side: null, isShown: false, alpha: 0, freeSince: null, box: null, order: 0, point: {}, ...known, label, group
      });
    }));
    this.states = states;
    this.isFresh = true;
  }

  getState(label) {
    return this.states.get(getKey(label));
  }

  getStarRadius({ label, point }, { zoom, reference, getRadius }) {
    return label.star ? getRadius(label.radius, zoom, getPerspective(reference, point.depth)) : 0;
  }

  getBox(state, side, view) {
    const { label, point } = state;
    const { zoom, reference } = view;
    const layout = (label.layout ??= this.layoutText(label));
    const scale = zoom ** (label.growth ?? 0) * getTextPerspective(reference, point.depth);
    const radius = this.getStarRadius(state, view);
    const origin = getTextOrigin(label, layout, side);
    const left = point.x + side[0] * radius + origin.x * scale;
    const middle = point.y - side[1] * radius - origin.y * scale;
    const halfHeight = layout.height * scale / 2;
    return { left, right: left + layout.width * scale, top: middle - halfHeight, bottom: middle + halfHeight };
  }

  /**
   * @param {Object} view
   * @param {Function} view.project - From createProjector().
   * @param {number} view.reference - The depth at which things have their normal size.
   * @param {Function} view.getRadius - (size, zoom, perspective) → radius of a star in pixels.
   * @param {boolean} view.hasMoved - Whether the camera moved since the last call.
   * @param {Object[]} view.discs - Stars as { x, y, z, radius }, with their size from the settings as radius.
   * @param {Object[]} view.reserved - Boxes { x, y, width, height } to keep free.
   * @param {Object} [view.firstLabel] - Always shown, such as the name of the selected star.
   * @returns {{ hasChanged: boolean, isBusy: boolean }} Whether to draw the text again, and whether to call again soon.
   */
  update(view) {
    const { width, height, now, hasMoved, reserved = [], firstLabel = null } = view;
    const discs = this.projectDiscs(view);
    if (hasMoved) this.lastMove = now;
    this.frame += 1;
    const isMoving = now - this.lastMove < REST_AFTER_MS;
    const taken = new ScreenMarks(width, height);
    reserved.forEach(box => taken.fill({ left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height }));
    const isCrowded = discs.length > UNCROWDED_STAR_COUNT;
    const context = {
      ...view,
      isMoving,
      firstLabel,
      crowding: getCrowding(discs.length),
      delay: this.isFresh ? 0 : isMoving ? MOVING_DELAY_MS : RESTING_DELAY_MS,
      /** Text with a place, and places that nearer text is about to take. */
      taken,
      claimed: new ScreenMarks(width, height),
      /** All text of the last frame, also what comes later in this one. */
      occupied: new ScreenMarks(width, height),
      /** Stars that hide what is behind them, and all stars that text should keep off. */
      covers: new ScreenDepths(width, height, discs.filter(({ radius }) => radius > MIN_COVER_RADIUS)),
      stars: new ScreenDepths(width, height, isCrowded ? [] : discs.filter(({ radius }) => radius > MIN_DISC_RADIUS), 0.85)
    };

    const active = [];
    let index = 0;
    this.states.forEach(state => {
      index += 1;
      const isIdle = !state.isShown && state.freeSince === null && isMoving && !this.isFresh && state.label !== firstLabel;
      if (isIdle && index % SEARCH_FRAMES !== this.frame % SEARCH_FRAMES) return;
      const canMove = state.label.places && !state.isShown;
      if (!canMove && !this.isInView(state, context)) {
        state.isShown = false;
        state.freeSince = null;
        return;
      }
      state.order = this.getOrder(state, firstLabel);
      if (state.isShown) context.occupied.fill(this.getBox(state, state.side, context));
      active.push(state);
    });
    active.sort((left, right) => left.order - right.order);

    let isWaiting = isMoving;
    active.forEach(state => { if (this.updateState(state, context)) isWaiting = true; });
    const isFading = this.fade(now);
    this.isFresh = false;
    return { hasChanged: this.hasChanged, isBusy: isFading || isWaiting };
  }

  /** Lower comes first: the selected star, then stars from near to far, then other text. */
  getOrder({ label, group, point, isShown }, firstLabel) {
    if (label === firstLabel) return -Infinity;
    // Text that can move has no depth of its own. It keeps the order of its group.
    const depth = label.places ? 0 : point.depth * (isShown ? 1 - STAY_BONUS : 1);
    return label.star ? depth : (group + 1) * 1e6 + depth;
  }

  /** Where stars are on screen, as { x, y, depth, radius } in pixels. */
  projectDiscs({ discs = [], project, reference, zoom, getRadius }) {
    const point = {};
    const result = [];
    discs.forEach(({ x, y, z, radius }) => {
      if (!project(x, y, z, point)) return;
      const { x: left, y: top, depth } = point;
      result.push({ x: left, y: top, depth, radius: getRadius(radius, zoom, getPerspective(reference, depth)) });
    });
    return result;
  }

  isInView(state, view) {
    const { label, point } = state;
    const { project, width, height } = view;
    if (!project(label.x, label.y, label.z, point)) return false;
    if (point.x <= 0 || point.y <= 0 || point.x >= width || point.y >= height) return false;
    if (label === view.firstLabel) return true;
    if (label.span !== undefined) {
      // The length of a line is only written on lines that are longer than the text.
      const { width: textWidth } = (label.layout ??= this.layoutText(label));
      return label.span * point.scale > textWidth * (state.isShown ? 1 : 1.3);
    }
    return !this.isBehindStar(state, view);
  }

  /** Whether a star is completely behind a nearer one. */
  isBehindStar(state, view) {
    if (!state.label.star) return false;
    const { x, y, depth } = state.point;
    const radius = this.getStarRadius(state, view);
    return STAR_POINTS.every(([right, up]) => view.covers.isHidden(x + right * radius, y + up * radius, depth));
  }

  /**
   * The best side for a text, as { side, box }, or null when nearer text or a nearer star is
   * in the way on all of them. A side is better when no star at all lies under the text, and
   * when it drives away no text of stars farther away.
   */
  findPlace(state, view) {
    const { taken, claimed, occupied, stars, width, crowding } = view;
    const { label, point } = state;
    let best = null;
    for (const side of label.centered ? CENTER_ONLY : STAR_SIDES) {
      const box = this.getBox(state, side, view);
      const space = crowding * (side[1] ? APART : 1);
      const area = grow(box, PADDING.x * space, PADDING.y * space);
      if (box.left < 4 || box.right > width - 4 || !taken.isFree(area) || !claimed.isFree(area)) continue;
      // Names above or below their star also keep off its neighbours.
      const nearest = stars.getNearest(side[1] ? area : box);
      const isInTheWay = label.span === undefined ? nearest < point.depth - MIN_DEPTH_DIFFERENCE : nearest < Infinity;
      if (keepsOffStars(label) && isInTheWay) continue;
      const cost = (nearest < Infinity ? 2 : 0) + (occupied.isFree(box) ? 0 : 1);
      if (!best || cost < best.cost) best = { side, box, cost };
      if (cost === 0) break;
    }
    return best;
  }

  /** Moves text that may stand at several points to the best of them, first of all to where it is. */
  findPoint(state, view) {
    const { label } = state;
    const start = { x: label.x, y: label.y, z: label.z };
    let best = null;
    for (const position of [start, ...label.places]) {
      Object.assign(label, position);
      const place = this.isInView(state, view) ? this.findPlace(state, view) : null;
      if (place && (!best || place.cost < best.place.cost)) best = { position, place };
      if (place?.cost === 0) break;
    }
    Object.assign(label, best?.position ?? start);
    this.isInView(state, view);
    return best?.place ?? null;
  }

  /** Whether shown text can stay where it is. */
  canStay(state, box, { taken, covers, stars, isMoving, firstLabel, ...view }) {
    const { label, point } = state;
    if (label === firstLabel) return true;
    const tolerance = (box.bottom - box.top) * TOLERANCE_Y;
    if (!taken.isFree(grow(box, -TOLERANCE_X, -tolerance))) return false;
    if (!keepsOffStars(label)) return true;
    const middle = (box.top + box.bottom) / 2;
    if (TEXT_POINTS.every(share => covers.isHidden(box.left + (box.right - box.left) * share, middle, point.depth))) return false;
    // Once the map rests, a name that ended up on a star moves to a better place, if there is one. It
    // only tries once, or it could take turns forever with other text that wants the same place.
    if (isMoving || state.triedAt === this.lastMove || stars.getNearest(box) === Infinity) return true;
    state.triedAt = this.lastMove;
    return this.findPlace(state, { ...view, taken, covers, stars })?.cost !== 0;
  }

  /** Shows or hides one label. Returns whether it waits for its place to stay free. */
  updateState(state, view) {
    const { taken, claimed, now, delay, firstLabel } = view;
    if (state.isShown) {
      const box = this.getBox(state, state.side, view);
      if (this.canStay(state, box, view)) {
        taken.fill(box);
        state.box = box;
        return false;
      }
      state.isShown = false;
      state.freeSince = null;
      return false;
    }

    // While the old text still fades out it cannot reappear elsewhere.
    if (state.label.places && state.alpha > 0) return true;
    const place = (state.label.places ? this.findPoint(state, view) : this.findPlace(state, view)) ??
      (state.label === firstLabel ? { side: SIDES.right, box: this.getBox(state, SIDES.right, view) } : null);
    if (!place) {
      state.freeSince = null;
      return false;
    }
    const { side, box } = place;
    if (state.side !== side || state.freeSince === null) state.freeSince = now;
    if (state.alpha === 0 || !state.side) state.side = side;
    if (now - state.freeSince < delay || state.side !== side) {
      claimed.fill(box);
      return true;
    }
    state.isShown = true;
    state.freeSince = null;
    state.box = box;
    taken.fill(box);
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
        this.items.push({ label: state.label, side: state.side, alpha: state.alpha, isShown: state.isShown });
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
