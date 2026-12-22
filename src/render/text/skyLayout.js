/**
 * @file Gives all text on the globe or the flat map a fixed place on the ground.
 *
 * Places do not depend on where the viewer looks, only on the zoom, so turning
 * or moving a map can never make text jump or vanish. Zoom is divided into
 * steps. Text that has a place at one step keeps it at all later ones, where
 * there is more room, so zooming in only ever adds text.
 *
 * Each step first places the text around the current view, so that it is there without
 * delay. The rest of the sky follows later.
 */
import { NAME_GAP, getCrowding, getMinorZoom } from '../mapStyle.js';
import {
  APART, CENTERED, PADDING, SIDES, UNCROWDED_STAR_COUNT, getFlatPoint, getGlobeFrame, getGlobePoint, getTextOrigin
} from './labelGeometry.js';

export const ZOOM_STEP = 1.25;
/** Text of a step is placed as if the map were this much smaller, because it fades in just before the step. */
const FADE_START = 0.97;
/** Pixels. The marks are a little finer than half a line of text. */
const MARK_SIZE = 4;
/** Large maps at a close zoom use coarser marks, to limit the memory they take. */
const MAX_MARKS = 2 ** 24;
/** Smaller than this, text cannot be read. */
const MIN_READABLE_PX = 6.5;
/**
 * Zooming in moves text that is not on one line with its star closer to it. It must not
 * run into anything on the way, so these smaller versions of its place have to be free too.
 */
const SHRINKING = Object.freeze([1, 0.85, 0.7, 0.55, 0.4]);
const FULL_SIZE = Object.freeze([1]);
/** Columns of marks. */
const BLOCK = 8;
/** Corners of the block and ends of the column being looked at, kept to save memory. */
const [START_LOWER, START_UPPER, END_LOWER, END_UPPER, LOWER, UPPER] = Array.from({ length: 6 }, () => ({ x: 0, y: 0, z: 0 }));

function mix(from, to, share, out) {
  out.x = from.x + (to.x - from.x) * share;
  out.y = from.y + (to.y - from.y) * share;
  out.z = from.z + (to.z - from.z) * share;
}

/** Cells of a cube look smaller on the globe toward the edges of its sides. This evens them out. */
const MIDDLE_STRETCH = 1.27;
/** Labels between two looks at the clock. */
const LABELS_PER_CHECK = 16;

/** The flat map, a rectangle around the origin whose left and right edges are the same place. */
export function createFlatSurface(width, height) {
  return {
    getFrame: label => label,
    getPoint: getFlatPoint,
    /** Divides the map into marks of a size: how many, and the number of the one at a point (-1 outside). */
    createGrid(size) {
      const columns = Math.ceil(width / size);
      const rows = Math.ceil(height / size);
      return {
        count: columns * rows,
        getMark(x, y) {
          const column = Math.floor((x + width / 2) / size);
          const row = Math.floor((y + height / 2) / size);
          return row < 0 || row >= rows ? -1 : row * columns + ((column % columns) + columns) % columns;
        }
      };
    }
  };
}

/** The globe. Marks are cells on the six sides of a cube around it. */
export function createGlobeSurface(radius) {
  return {
    getFrame: getGlobeFrame,
    getPoint: getGlobePoint,
    createGrid(size) {
      const cells = Math.max(1, Math.ceil(2 * radius / size / MIDDLE_STRETCH));
      const getCell = value => {
        const stretched = value * (MIDDLE_STRETCH - (MIDDLE_STRETCH - 1) * Math.abs(value));
        return Math.min(cells - 1, Math.floor((stretched + 1) / 2 * cells));
      };
      return {
        count: 6 * cells ** 2,
        getMark(x, y, z) {
          const absX = Math.abs(x);
          const absY = Math.abs(y);
          const absZ = Math.abs(z);
          if (absX >= absY && absX >= absZ) return ((x > 0 ? 0 : 1) * cells + getCell(z / absX)) * cells + getCell(y / absX);
          if (absY >= absZ) return ((y > 0 ? 2 : 3) * cells + getCell(z / absY)) * cells + getCell(x / absY);
          return ((z > 0 ? 4 : 5) * cells + getCell(y / absZ)) * cells + getCell(x / absZ);
        }
      };
    }
  };
}

export class SkyLayout {
  /**
   * @param {Object} surface - From createFlatSurface() or createGlobeSurface().
   * @param {Function} layoutText - (label) → { width, height } in pixels.
   */
  constructor(surface, layoutText) {
    this.surface = surface;
    this.layoutText = layoutText;
    this.reset({ groups: [], discs: [], unit: 1, minZoom: 1, getRadius: () => 0 });
  }

  /**
   * @param {Object[][]} groups - Labels, most important group and label first.
   * @param {Object[]} discs - Stars as { x, y, z, radius }, which names should not cover.
   * @param {number} unit - Scene units per pixel at zoom 1.
   * @param {number} minZoom - The smallest zoom of the map.
   * @param {Function} getRadius - (size, zoom) → drawn radius of a star in pixels.
   */
  reset({ groups, discs, unit, minZoom, getRadius }) {
    Object.assign(this, { discs, unit, getRadius });
    this.waiting = groups.flat();
    /** The last step at which a label was tried. */
    this.triedAt = new Map();
    this.discNumbers = new Map();
    this.crowding = getCrowding(discs.length);
    /** Text that may cover stars rather than be left out. */
    this.main = new Set(groups[0]);
    /** Text with a place: { label, side, appearsAt }. */
    this.items = [];
    /** The step being worked on. */
    this.step = null;
    this.nextStep = Math.floor(Math.log(minZoom) / Math.log(ZOOM_STEP) + 1e-6);
    /** The first step at which only text around the view has been tried. */
    this.openStep = this.nextStep;
    this.isInView = () => true;
  }

  /** Whether all text around the view has been placed up to a zoom. */
  isReady(zoom) {
    return !this.waiting.length || ZOOM_STEP ** this.nextStep * FADE_START > zoom;
  }

  /** Whether that is true for the text of the whole map. */
  isComplete() {
    return !this.waiting.length || this.openStep >= this.nextStep;
  }

  /**
   * Places the text around the view for all steps up to a zoom, or as much of it as it can
   * until `deadline` (on the clock of performance.now()).
   */
  extendTo(zoom, deadline = Infinity) {
    if (this.isReady(zoom)) return;
    // What can be seen is more urgent than the rest of the map.
    if (this.step && this.step.number < this.nextStep) this.step = null;
    while (!this.isReady(zoom)) {
      this.step ??= this.startStep(this.nextStep, this.isInView);
      if (!this.continueStep(this.step, deadline)) return;
      this.step = null;
      this.nextStep += 1;
    }
  }

  /** Does the same for the rest of the map. */
  complete(deadline = Infinity) {
    while (!this.isComplete()) {
      this.step ??= this.startStep(this.openStep, () => true);
      if (this.step.candidates.length && !this.continueStep(this.step, deadline)) return;
      this.step = null;
      this.openStep += 1;
    }
  }

  /** Scene units per pixel of a label's text. */
  getScale(label, zoom) {
    return Math.min(this.unit * zoom ** ((label.growth ?? 0) - 1), label.maxScale ?? Infinity);
  }

  createGrid(zoom) {
    const unit = this.unit / zoom;
    let size = MARK_SIZE * unit;
    let grid = this.surface.createGrid(size);
    if (grid.count > MAX_MARKS) {
      size *= Math.sqrt(grid.count / MAX_MARKS) * 1.01;
      grid = this.surface.createGrid(size);
    }
    return { zoom, unit, size, ...grid };
  }

  startStep(number, isWanted) {
    const candidates = this.waiting.filter(label => (this.triedAt.get(label) ?? -Infinity) < number && isWanted(label.places?.[0] ?? label));
    if (!candidates.length) return { number, candidates, next: 0, known: [] };
    const appearsAt = ZOOM_STEP ** number;
    const grid = this.createGrid(appearsAt * FADE_START);
    return {
      ...grid,
      number,
      candidates,
      appearsAt,
      text: new Uint8Array(grid.count),
      /** Names of stars only. */
      names: new Uint8Array(grid.count),
      /** The same for text of the background, which nothing else keeps off. */
      background: new Uint8Array(grid.count),
      discs: this.markDiscs(grid),
      known: this.items.slice(),
      next: 0
    };
  }

  /** Returns whether the step is finished. */
  continueStep(step, deadline) {
    const { number, known, candidates, appearsAt } = step;
    for (; step.next < known.length + candidates.length; step.next += 1) {
      if (step.next % LABELS_PER_CHECK === 0 && performance.now() > deadline) return false;
      if (step.next < known.length) {
        this.markText(step, known[step.next]);
        continue;
      }
      const label = candidates[step.next - known.length];
      this.triedAt.set(label, number);
      const side = this.findSide(step, label);
      if (!side) continue;
      const item = { label, side, appearsAt };
      this.markText(step, item);
      this.items.push(item);
      this.triedAt.set(label, Infinity);
    }
    this.waiting = this.waiting.filter(label => this.triedAt.get(label) !== Infinity);
    return true;
  }

  markText(step, { label, side }) {
    const marks = label.isBackground ? step.background : step.text;
    this.everyMark(step, label, side, 0, mark => {
      if (mark < 0) return true;
      marks[mark] = 1;
      if (label.star) step.names[mark] = 1;
      return true;
    });
  }

  markDiscs(grid) {
    if (this.discs.length > UNCROWDED_STAR_COUNT) return null;
    // Marks hold the number of the star, because a name may touch its own.
    const marks = new Uint16Array(grid.count);
    const { size } = grid;
    const point = {};
    this.discs.forEach((disc, index) => {
      this.discNumbers.set(disc, index + 1);
      const radius = this.getRadius(disc.radius, grid.zoom) * grid.unit;
      const frame = this.surface.getFrame(disc);
      const steps = Math.ceil(radius / size);
      for (let row = -steps; row <= steps; row += 1) {
        for (let column = -steps; column <= steps; column += 1) {
          if (Math.hypot(row, column) * size > radius) continue;
          this.surface.getPoint(frame, column * size, row * size, point);
          const mark = grid.getMark(point.x, point.y, point.z);
          if (mark >= 0) marks[mark] = index + 1;
        }
      }
    });
    return marks;
  }

  findSide(step, label) {
    if (label.isMinor && step.zoom < getMinorZoom(this.crowding)) return null;
    const layout = (label.layout ??= this.layoutText(label));
    const scale = this.getScale(label, step.zoom);
    if (label.size * scale / step.unit < MIN_READABLE_PX) return null;
    if (label.span !== undefined && layout.width * scale > label.span * 0.9) return null;
    if (label.isBackground) return this.findGround(step, label);
    const own = this.discNumbers.get(label);
    const isFree = (side, discs) => {
      // A name that is not on one line with its star must not seem to belong to another one close by.
      const isApart = Boolean(side[1] && label.star);
      const isMarkFree = (mark, isInside) => (mark < 0
        ? !isInside
        : !step.text[mark] && (!(isInside || isApart) || !discs?.[mark] || discs[mark] === own));
      // Most places are taken, and a few marks along the text are enough to find that out.
      return this.everyMark(step, label, side, 0, isMarkFree, 1, true) &&
        (side[1] || label.raise ? SHRINKING : FULL_SIZE)
          .every(shrink => this.everyMark(step, label, side, isApart ? APART : 1, isMarkFree, shrink));
    };
    if (label.places) return this.findPlace(label, discs => isFree(CENTERED, discs), step.discs);
    if (label.centered) return isFree(CENTERED, null) ? CENTERED : null;
    const sides = Object.values(SIDES);
    return sides.find(side => isFree(side, step.discs)) ??
      (this.main.has(label) ? sides.find(side => isFree(side, null)) : null) ?? null;
  }

  /**
   * Moves text of the background to a place without other text and stars, or at least without names of stars.
   * If there is none, it waits for a closer look, unless it `mayBeCovered`.
   */
  findGround(step, label) {
    for (const avoided of [[step.text, step.discs], [step.text], [step.names], ...(label.mayBeCovered ? [[]] : [])]) {
      for (const place of label.places) {
        Object.assign(label, place, { frame: null });
        const isFree = this.everyMark(step, label, CENTERED, 0.5, (mark, isInside) => (
          mark < 0 ? !isInside : !step.background[mark] && avoided.every(marks => !marks?.[mark])
        ));
        if (isFree) return CENTERED;
      }
    }
    return null;
  }

  /** Moves a label to the first of its places that is free, at best also of stars. */
  findPlace(label, isFree, discs) {
    for (const avoided of [discs, null]) {
      for (const place of label.places) {
        Object.assign(label, place, { frame: null });
        if (isFree(avoided)) return CENTERED;
      }
    }
    return null;
  }

  /** The first side on which a name does not run over the edge of the map. */
  getSideInside(label, zoom) {
    const grid = this.createGrid(zoom);
    return Object.values(SIDES).find(side => this.everyMark(grid, label, side, 0, mark => mark >= 0)) ?? SIDES.right;
  }

  /**
   * Calls back with every mark under a label's text and whether it lies under the
   * text itself, not only in the free space around it, until that returns false.
   * Returns whether it never did. `shrink` moves everything toward the label's point,
   * `isQuick` looks only at a few marks along the middle of the text.
   */
  everyMark({ zoom, unit, size, getMark }, label, side, padding, callback, shrink = 1, isQuick = false) {
    const { getPoint } = this.surface;
    const layout = (label.layout ??= this.layoutText(label));
    const frame = (label.frame ??= this.surface.getFrame(label));
    const scale = this.getScale(label, zoom);
    const radius = label.star ? this.getRadius(label.radius, zoom) * unit : 0;
    const origin = getTextOrigin(label, layout, side);
    const left = origin.x * scale + side[0] * radius;
    const right = left + layout.width * scale;
    const middle = origin.y * scale + side[1] * radius;
    if (isQuick) {
      const steps = Math.ceil(layout.width / layout.height);
      for (let step = 0; step <= steps; step += 1) {
        getPoint(frame, (left + (right - left) * step / steps) * shrink, middle * shrink, LOWER);
        if (!callback(getMark(LOWER.x, LOWER.y, LOWER.z), true)) return false;
      }
      return true;
    }

    const halfHeight = layout.height * scale / 2;
    const paddingX = padding * this.crowding * PADDING.x * unit;
    const paddingY = padding * this.crowding * PADDING.y * unit;
    // Next to its star a name needs no free space.
    const from = left - (side[0] > 0 ? 0 : paddingX);
    const to = right + (side[0] < 0 ? 0 : paddingX);
    const reach = halfHeight + paddingY;
    const columns = Math.max(1, Math.ceil((to - from) / size));
    const rows = Math.max(1, Math.ceil(2 * reach / size));
    // The ground is as good as flat across a few marks, so only the corners of blocks are worked out.
    for (let start = 0; start <= columns; start += BLOCK) {
      const end = Math.min(columns, start + BLOCK - 1);
      const xStart = from + (to - from) * start / columns;
      const xEnd = from + (to - from) * end / columns;
      getPoint(frame, xStart * shrink, (middle - reach) * shrink, START_LOWER);
      getPoint(frame, xStart * shrink, (middle + reach) * shrink, START_UPPER);
      getPoint(frame, xEnd * shrink, (middle - reach) * shrink, END_LOWER);
      getPoint(frame, xEnd * shrink, (middle + reach) * shrink, END_UPPER);
      for (let column = start; column <= end; column += 1) {
        const along = end > start ? (column - start) / (end - start) : 0;
        const x = xStart + (xEnd - xStart) * along;
        const isInText = x >= left && x <= right;
        mix(START_LOWER, END_LOWER, along, LOWER);
        mix(START_UPPER, END_UPPER, along, UPPER);
        for (let row = 0; row <= rows; row += 1) {
          const share = row / rows;
          const mark = getMark(
            LOWER.x + (UPPER.x - LOWER.x) * share,
            LOWER.y + (UPPER.y - LOWER.y) * share,
            LOWER.z + (UPPER.z - LOWER.z) * share
          );
          if (!callback(mark, isInText && Math.abs(2 * share - 1) * reach <= halfHeight)) return false;
        }
      }
    }
    return true;
  }

  /** The label whose text covers a point of the screen. `project` is from createProjector(). */
  findLabelAt(x, y, { zoom, project, isVisible }) {
    const unit = this.unit / zoom;
    const point = {};
    const screen = {};
    const hit = this.items.find(({ label, side, appearsAt }) => {
      if (appearsAt > zoom || (!label.star && !label.place)) return false;
      const layout = label.layout;
      const scale = this.getScale(label, zoom);
      if (!project(label.x, label.y, label.z, screen) || !isVisible(label, screen.depth)) return false;
      const reach = (layout.width + NAME_GAP) * scale / unit * 2 + 40;
      if (Math.abs(screen.x - x) > reach || Math.abs(screen.y - y) > reach) return false;
      const radius = label.star ? this.getRadius(label.radius, zoom) * unit : 0;
      const origin = getTextOrigin(label, layout, side);
      const steps = Math.ceil(layout.width / layout.height * 2);
      for (let step = 0; step <= steps; step += 1) {
        const along = (origin.x + layout.width * step / steps) * scale + side[0] * radius;
        this.surface.getPoint(label.frame, along, origin.y * scale + side[1] * radius, point);
        if (project(point.x, point.y, point.z, screen) &&
          Math.hypot(screen.x - x, screen.y - y) < layout.height * scale * 0.6 * screen.scale) return true;
      }
      return false;
    });
    return hit?.label ?? null;
  }
}
