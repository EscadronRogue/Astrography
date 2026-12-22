/**
 * @file Decides which text the 3D map shows, and how strongly.
 *
 * Names of nearer stars take precedence. Text fades out as nearer text comes close to it and
 * fades in again as the gap opens. This depends only on the current view, never on how long
 * something has been there or whether the map moves, so nothing is left to change when the
 * map stops. Everything else that is written on the map comes after the names.
 *
 * A name stays on its side as long as it can be seen, and may choose another one after that.
 */
import { getCrowding, getPerspective, getTextPerspective } from '../mapStyle.js';
import { APART, CENTERED, PADDING, SIDES, UNCROWDED_STAR_COUNT, getTextOrigin } from './labelGeometry.js';

const MARK_SIZE = 4;
/** Text that may stand at several points prefers the first ones, unless something is in the way there. */
const LATER_POINT_COST = 0.2;
/** Softens sudden changes, such as when a star passes another one in depth. */
const FADE_MS = 200;
/** While the map moves, hidden text looks for a place only in one of so many frames. */
const SEARCH_FRAMES = 3;
/** Text that can be seen counts as this much nearer, so two stars at the same distance do not take turns. */
const STAY_BONUS = 0.03;
/** The gap to nearer text at which text is gone, and at which it is at full strength, in paddings. */
const FADE_GAP = Object.freeze([-0.5, 0.25]);
/** Text needs a larger gap to appear than to stay, or it would come and go all the time. */
const APPEAR_GAP = 3;
/** Text drives away what is behind it as soon as it has this strength, so two faint texts never overlap. */
const BLOCKING_STRENGTH = 0.35;
/** Weaker than this, text is as good as gone. */
const INVISIBLE = 0.02;
/** Pixels. Only stars larger than this can hide others. */
const MIN_COVER_RADIUS = 16;
/** Pixels. Text does not have to keep off stars smaller than this. */
const MIN_DISC_RADIUS = 1.8;
/** Light-years a star has to be nearer to hide another. Those of one system are drawn on top of each other. */
const MIN_DEPTH_DIFFERENCE = 0.3;
/** Points of a star that are all behind another when it is hidden, in radii. */
const STAR_POINTS = Object.freeze([[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]);
/** The same for text, as shares of its width. */
const TEXT_POINTS = Object.freeze([0.1, 0.25, 0.4, 0.55, 0.7]);
/** Diagonal places are left out here: more choice only makes names move about more. */
const STAR_SIDES = Object.freeze([SIDES.right, SIDES.left, SIDES.below, SIDES.above]);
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

function smoothstep(from, to, value) {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
}

function grow({ left, top, right, bottom }, x, y) {
  return { left: left - x, top: top - y, right: right + x, bottom: bottom + y };
}

export class SpaceLayout {
  constructor(layoutText) {
    this.layoutText = layoutText;
    /** What is known about each label by its key. */
    this.states = new Map();
    this.isFresh = true;
    this.frame = 0;
    this.lastMovedFrame = 0;
    this.lastUpdate = 0;
    /** Text on the map: { label, side, alpha, isShown }. */
    this.items = [];
  }

  /**
   * New labels. Names of stars are placed by their distance from the viewer. Other text comes
   * after them, in the order of the groups. Text that was there before keeps its side.
   */
  setGroups(groups) {
    const states = new Map();
    groups.forEach((labels, group) => labels.forEach(label => {
      const key = getKey(label);
      const known = this.keepPoint(label, this.states.get(key));
      states.set(key, {
        side: null,
        /** How strong the text should be in the current view, and how strong it is drawn. */
        strength: 0,
        alpha: 0,
        box: null,
        order: 0,
        point: {},
        ...known,
        label,
        group
      });
    }));
    this.states = states;
    this.isFresh = true;
  }

  /** Text that may stand at several points stays at the one where it was. If that is gone, it starts anew. */
  keepPoint(label, known) {
    if (!known || !label.places) return known;
    const { x, y, z } = known.label;
    const same = label.places.find(place => Math.hypot(place.x - x, place.y - y, place.z - z) < 1e-6);
    if (!same) return null;
    Object.assign(label, same);
    return known;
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
    this.frame += 1;
    if (hasMoved || this.isFresh) this.lastMovedFrame = this.frame;
    const discs = this.projectDiscs(view);
    const taken = new ScreenMarks(width, height);
    const isCrowded = discs.length > UNCROWDED_STAR_COUNT;
    const crowding = getCrowding(discs.length);
    const context = {
      ...view,
      firstLabel,
      crowding,
      /** Text and other boxes that have their place, as { box, strength }. */
      blockers: reserved.map(({ x, y, width: right, height: down }) => (
        { box: { left: x, top: y, right: x + right, bottom: y + down }, strength: 1 }
      )),
      /** The same on a grid, which is quicker to look up. */
      taken,
      /** All text of the last frame, also what comes later in this one. */
      occupied: new ScreenMarks(width, height),
      /** Stars that hide what is behind them, and all stars that text should keep off. */
      covers: new ScreenDepths(width, height, discs.filter(({ radius }) => radius > MIN_COVER_RADIUS)),
      stars: new ScreenDepths(width, height, isCrowded ? [] : discs.filter(({ radius }) => radius > MIN_DISC_RADIUS), 0.85)
    };
    context.blockers.forEach(({ box }) => taken.fill(box));

    const active = [];
    let index = 0;
    this.states.forEach(state => {
      index += 1;
      const isIdle = !this.isFresh && state.strength === 0 && state.alpha === 0 && state.label !== firstLabel;
      if (isIdle && index % SEARCH_FRAMES !== this.frame % SEARCH_FRAMES) return;
      const canMove = state.label.places && state.alpha === 0;
      if (!canMove && !this.isInView(state, context)) {
        state.strength = 0;
        // Out of the view there is nothing to fade.
        state.alpha = 0;
        return;
      }
      state.order = this.getOrder(state, firstLabel);
      if (state.strength > INVISIBLE) context.occupied.fill(this.getBox(state, state.side, context));
      active.push(state);
    });
    active.sort((left, right) => left.order - right.order);
    active.forEach(state => this.updateState(state, context));

    const isFading = this.fade(now);
    this.isFresh = false;
    return { hasChanged: this.hasChanged, isBusy: isFading || this.frame - this.lastMovedFrame < SEARCH_FRAMES };
  }

  /** Lower comes first: the selected star, text marked `isFirst`, then stars from near to far, then other text. */
  getOrder({ label, group, point, strength }, firstLabel) {
    if (label === firstLabel) return -Infinity;
    if (label.isFirst) return -1e6 + group;
    // Text that can move has no depth of its own. It keeps the order of its group.
    const depth = label.places ? 0 : point.depth * (strength > 0.5 ? 1 - STAY_BONUS : 1);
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

  isInView({ label, point }, { project, width, height }) {
    return project(label.x, label.y, label.z, point) &&
      point.x > 0 && point.y > 0 && point.x < width && point.y < height;
  }

  /** Whether a star is completely behind a nearer one. */
  isBehindStar(state, view) {
    if (!state.label.star) return false;
    const { x, y, depth } = state.point;
    const radius = this.getStarRadius(state, view);
    return STAR_POINTS.every(([right, up]) => view.covers.isHidden(x + right * radius, y + up * radius, depth));
  }

  /** How free a box is from nearer text, from 0 to 1. */
  getOpenness(box, space, { blockers, taken }) {
    if (!taken.isFree(grow(box, -MARK_SIZE, -MARK_SIZE))) return 0;
    let openness = 1;
    for (const { box: other, strength } of blockers) {
      const gap = Math.max(
        Math.max(other.left - box.right, box.left - other.right) / (PADDING.x * space),
        Math.max(other.top - box.bottom, box.top - other.bottom) / (PADDING.y * space)
      );
      if (gap >= FADE_GAP[1]) continue;
      openness = Math.min(openness, 1 - strength * (1 - smoothstep(...FADE_GAP, gap)));
      if (openness < INVISIBLE) return 0;
    }
    return openness;
  }

  /** How strong text on a side can be: less when nearer text or a nearer star gets in its way. */
  getStrength(state, box, view) {
    const { label, point } = state;
    const { covers, stars } = view;
    let strength = this.getOpenness(box, view.crowding, view);
    if (label.span !== undefined) {
      // The length of a line is only written on lines that are longer than the text, and not on stars.
      strength *= smoothstep(1, 1.35, label.span * point.scale / (box.right - box.left));
      if (strength > 0 && stars.getNearest(box) < Infinity) return 0;
    }
    if (strength > 0 && label.star) {
      const middle = (box.top + box.bottom) / 2;
      const hidden = TEXT_POINTS.filter(share => covers.isHidden(box.left + (box.right - box.left) * share, middle, point.depth)).length;
      strength *= 1 - smoothstep(0.3, 0.9, hidden / TEXT_POINTS.length);
    }
    return strength;
  }

  /**
   * The best side with enough room, as { side, box, cost }, or null when nearer text or a nearer
   * star is in the way on all of them. A side is better when no star at all lies under the text,
   * when it is not cut off by the edge, and when it drives away no text of stars farther away.
   */
  findPlace(state, view) {
    const { taken, occupied, stars, width, crowding } = view;
    const { label, point } = state;
    let best = null;
    for (const side of label.centered ? CENTER_ONLY : STAR_SIDES) {
      const box = this.getBox(state, side, view);
      const space = crowding * (side[1] ? APART : 1);
      const area = grow(box, PADDING.x * space, PADDING.y * space);
      if (!taken.isFree(this.isFresh ? area : grow(box, PADDING.x * space * APPEAR_GAP, PADDING.y * space * APPEAR_GAP))) continue;
      // Names above or below their star also keep off its neighbours.
      const nearest = stars.getNearest(side[1] ? area : box);
      if (keepsOffStars(label) && nearest < point.depth - MIN_DEPTH_DIFFERENCE) continue;
      const isCut = box.left < 4 || box.right > width - 4;
      const cost = (isCut ? 4 : 0) + (nearest < Infinity ? 2 : 0) + (occupied.isFree(box) ? 0 : 1);
      if (!best || cost < best.cost) best = { side, box, cost };
      if (cost === 0) break;
    }
    return best;
  }

  /** Moves text that may stand at several points to the best of them. */
  findPoint(state, view) {
    const { label } = state;
    const start = { x: label.x, y: label.y, z: label.z };
    let best = null;
    label.places.forEach((position, index) => {
      Object.assign(label, position);
      const place = this.isInView(state, view) ? this.findPlace(state, view) : null;
      const cost = (place?.cost ?? Infinity) + index * LATER_POINT_COST;
      if (cost < (best?.cost ?? Infinity)) best = { position, place, cost };
    });
    Object.assign(label, best?.position ?? start);
    this.isInView(state, view);
    return best?.place ?? null;
  }

  /** Decides how strong one label is, and on which side of its star. */
  updateState(state, view) {
    const { label } = state;
    const isFirst = label === view.firstLabel;
    const wasVisible = state.alpha > 0 && state.side;
    state.strength = 0;
    if (!isFirst && this.isBehindStar(state, view)) return;

    if (wasVisible) {
      state.box = this.getBox(state, state.side, view);
      state.strength = isFirst ? 1 : this.getStrength(state, state.box, view);
    } else {
      const place = label.places ? this.findPoint(state, view) : this.findPlace(state, view);
      if (!place && !isFirst) return;
      state.side = place?.side ?? SIDES.right;
      state.box = place?.box ?? this.getBox(state, state.side, view);
      state.strength = isFirst ? 1 : this.getStrength(state, state.box, view);
    }
    if (state.strength <= INVISIBLE) {
      state.strength = 0;
      return;
    }
    const strength = Math.min(1, state.strength / BLOCKING_STRENGTH);
    view.blockers.push({ box: state.box, strength });
    if (strength === 1) view.taken.fill(state.box);
  }

  /** Brings what is drawn closer to how strong it should be, and lists the text to draw. */
  fade(now) {
    const change = this.isFresh ? 1 : Math.min(1, Math.max(0, now - this.lastUpdate) / FADE_MS);
    this.lastUpdate = now;
    this.hasChanged = this.isFresh;
    let isFading = false;
    const items = [];
    this.states.forEach(state => {
      const { strength } = state;
      if (state.alpha !== strength) {
        state.alpha = strength > state.alpha ? Math.min(strength, state.alpha + change) : Math.max(strength, state.alpha - change);
        this.hasChanged = true;
        isFading ||= state.alpha !== strength;
      }
      if (state.alpha > 0) items.push({ label: state.label, side: state.side, alpha: state.alpha, isShown: strength > 0.5 });
    });
    if (items.length !== this.items.length) this.hasChanged = true;
    this.items = items;
    return isFading;
  }

  /** Ends all fades, for a picture of the map. */
  finish() {
    this.isFresh = true;
    this.fade(this.lastUpdate);
    this.isFresh = false;
  }

  /** Places on screen that text takes, as { x, y, width, height }. */
  getBoxes() {
    return [...this.states.values()].filter(({ strength, box }) => strength > 0.5 && box).map(({ box: { left, top, right, bottom } }) => (
      { x: left, y: top, width: right - left, height: bottom - top }
    ));
  }

  findLabelAt(x, y) {
    for (const { strength, box, label } of this.states.values()) {
      if (strength > 0.5 && (label.star || label.place) && box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return label;
    }
    return null;
  }
}
