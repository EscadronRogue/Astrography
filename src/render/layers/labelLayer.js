/**
 * @file Text drawn on top of a map at a constant, readable size.
 *
 * Labels are placed most important first. A label that would cover another one
 * tries the other sides of its star, first those that cover no other star, and
 * is left out when none is free. Zooming in reveals more names instead of
 * stacking them.
 */

const OCCUPANCY_CELL = 4;
const LABEL_GAP = 4;
const HALO_COLOR = 'rgba(5, 8, 16, 0.85)';

export const LABEL_FONT = '"Inter", system-ui, sans-serif';
export const CONSTELLATION_FONT = '"Cormorant Garamond", "Times New Roman", serif';

/** Font size in pixels for a label size setting (0.1 to 15). */
export function getLabelFontSize(labelSize = 1) {
  return Math.min(26, 9.5 + Math.max(0, labelSize) * 0.75);
}

/** Marks which parts of the screen already hold text. */
export class OccupancyGrid {
  constructor(width, height) {
    this.columns = Math.ceil(width / OCCUPANCY_CELL) + 1;
    this.rows = Math.ceil(height / OCCUPANCY_CELL) + 1;
    this.cells = new Uint8Array(this.columns * this.rows);
  }

  getRange(x, y, width, height) {
    return {
      left: Math.max(0, Math.floor(x / OCCUPANCY_CELL)),
      right: Math.min(this.columns - 1, Math.floor((x + width) / OCCUPANCY_CELL)),
      top: Math.max(0, Math.floor(y / OCCUPANCY_CELL)),
      bottom: Math.min(this.rows - 1, Math.floor((y + height) / OCCUPANCY_CELL))
    };
  }

  isFree(x, y, width, height) {
    const { left, right, top, bottom } = this.getRange(x, y, width, height);
    for (let row = top; row <= bottom; row += 1) {
      const start = row * this.columns;
      for (let column = left; column <= right; column += 1) {
        if (this.cells[start + column]) return false;
      }
    }
    return true;
  }

  fill(x, y, width, height) {
    if (x + width < 0 || y + height < 0) return;
    const { left, right, top, bottom } = this.getRange(x, y, width, height);
    for (let row = top; row <= bottom; row += 1) {
      this.cells.fill(1, row * this.columns + left, row * this.columns + right + 1);
    }
  }
}

/** Positions tried around a star, best first. Returns the box's top-left corner. */
const SIDES = [
  (x, y, r, w, h) => [x + r, y - h / 2],
  (x, y, r, w, h) => [x - r - w, y - h / 2],
  (x, y, r, w) => [x - w / 2, y + r],
  (x, y, r, w, h) => [x - w / 2, y - r - h],
  (x, y, r) => [x + r * 0.7, y + r * 0.7],
  (x, y, r, w, h) => [x + r * 0.7, y - r * 0.7 - h],
  (x, y, r, w) => [x - r * 0.7 - w, y + r * 0.7],
  (x, y, r, w, h) => [x - r * 0.7 - w, y - r * 0.7 - h],
  (x, y, r, w, h) => [x + r, y + h * 1.1],
  (x, y, r, w, h) => [x + r, y - h * 2.1]
];

/** Moves tried for a label that sits on its point, in widths and heights of its box. */
const CENTERED_SHIFTS = [[0, 0], [0, -1], [0, 1], [-0.5, 0], [0.5, 0], [0, -2], [0, 2], [-0.4, -1.2], [0.4, -1.2], [-0.4, 1.2], [0.4, 1.2]];

export class LabelLayer {
  /** @param {string[]} order - Names of the label sources; those listed first are placed first. */
  constructor(order = []) {
    /** Label lists by source name. */
    this.sources = new Map(order.map(source => [source, { labels: [], opacity: 1 }]));
    this.lastSide = new WeakMap();
    this.widths = new Map();
    this.placed = [];
  }

  /**
   * Each label is { x, y, z, text, size, color } with optional
   * `centered` (sits on its point instead of beside it), `span` (length of the
   * line it describes in scene units; left out while the line is shorter than
   * the text), `alpha`, `font`, `weight` and `star`.
   * List the most important labels first.
   */
  setLabels(source, labels) {
    this.sources.set(source, { opacity: 1, ...this.sources.get(source), labels });
  }

  setOpacity(source, opacity) {
    this.sources.set(source, { labels: [], ...this.sources.get(source), opacity });
  }

  measure(ctx, font, text) {
    const key = `${font}|${text}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      if (this.widths.size > 40000) this.widths.clear();
      ctx.font = font;
      width = ctx.measureText(text).width;
      this.widths.set(key, width);
    }
    return width;
  }

  clearMeasurements() {
    this.widths.clear();
  }

  /**
   * @param {Object} view
   * @param {Function} view.project - From createProjector().
   * @param {Function} view.getVisibility - (x, y, z, depth) → 0 (hidden) to 1.
   * @param {Object[]} [view.reserved] - Boxes { x, y, width, height } to keep free.
   * @param {Object} [view.firstStar] - The star whose name is placed before all others.
   * @param {Function} [view.forEachDisc] - Calls its argument with (x, y, radius) for each star on screen.
   * @param {Function} view.getRadius - (label, pixelsPerUnit) → pixels to keep clear of the star.
   */
  draw(ctx, { width, height, project, getVisibility, getRadius, firstStar = null, reserved = [], forEachDisc = () => {} }) {
    const occupancy = new OccupancyGrid(width, height);
    const discs = new OccupancyGrid(width, height);
    forEachDisc((x, y, radius) => {
      const half = radius * 0.7;
      if (half >= 2) discs.fill(x - half, y - half, half * 2, half * 2);
    });
    reserved.forEach(box => occupancy.fill(box.x, box.y, box.width, box.height));
    const point = { x: 0, y: 0, depth: 0, scale: 0 };
    this.placed = [];
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';

    const sources = [...this.sources.values()].filter(({ opacity }) => opacity > 0.01);
    const isFirst = label => Boolean(firstStar) && label.star === firstStar;
    const first = sources.map(({ labels, opacity }) => ({ labels: labels.filter(isFirst), opacity }));
    [...first, ...sources].forEach(({ labels, opacity }, index) => {
      labels.forEach(label => {
        if (index >= first.length && isFirst(label)) return;
        if (!project(label.x, label.y, label.z, point)) return;
        if (point.x < -80 || point.y < -20 || point.x > width + 80 || point.y > height + 20) return;
        const visibility = getVisibility(label.x, label.y, label.z, point.depth);
        if (visibility <= 0.05) return;

        const font = `${label.weight ?? 500} ${label.size}px ${label.font ?? LABEL_FONT}`;
        const textWidth = this.measure(ctx, font, label.text);
        const boxWidth = textWidth + 4;
        const boxHeight = label.size * 1.15;
        if (label.span !== undefined && label.span * point.scale < boxWidth) return;
        const corner = this.findPlace(label, occupancy, discs, point, boxWidth, boxHeight, getRadius, width, height);
        if (!corner) return;

        const [x, y] = corner;
        occupancy.fill(x, y, boxWidth, boxHeight);
        this.placed.push({ x, y, width: boxWidth, height: boxHeight, star: label.star ?? null, text: label.text });

        ctx.globalAlpha = opacity * visibility * (label.alpha ?? 1);
        ctx.font = font;
        ctx.lineWidth = 3;
        ctx.strokeStyle = HALO_COLOR;
        ctx.fillStyle = label.color;
        const baseline = y + label.size * 0.92;
        ctx.strokeText(label.text, x + 2, baseline);
        ctx.fillText(label.text, x + 2, baseline);
      });
    });
    ctx.globalAlpha = 1;
  }

  findPlace(label, occupancy, discs, point, boxWidth, boxHeight, getRadius, width, height) {
    const fits = ([x, y]) => (
      x >= 1 && y >= 1 && x + boxWidth <= width - 1 && y + boxHeight <= height - 1 &&
      occupancy.isFree(x, y, boxWidth, boxHeight)
    );

    if (label.centered) {
      const shift = CENTERED_SHIFTS.find(([shiftX, shiftY]) => fits([
        point.x + (shiftX - 0.5) * boxWidth, point.y + (shiftY - 0.5) * boxHeight
      ]));
      return shift ? [point.x + (shift[0] - 0.5) * boxWidth, point.y + (shift[1] - 0.5) * boxHeight] : null;
    }

    const radius = getRadius(label, point.scale) + LABEL_GAP;
    // Keep the side used last time while it is free, so names do not jump while the map moves.
    const preferred = this.lastSide.get(label.star ?? label) ?? 0;
    let fallback = null;
    for (let attempt = 0; attempt < SIDES.length; attempt += 1) {
      const side = attempt === 0 ? preferred : (attempt <= preferred ? attempt - 1 : attempt);
      const corner = SIDES[side](point.x, point.y, radius, boxWidth, boxHeight);
      if (!fits(corner)) continue;
      if (discs.isFree(corner[0], corner[1], boxWidth, boxHeight)) {
        this.lastSide.set(label.star ?? label, side);
        return corner;
      }
      fallback ??= corner;
    }
    return fallback;
  }

  /** The star whose name is under a point of the map, if any. */
  findStarAt(x, y) {
    const hit = this.placed.find(box => (
      box.star && x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
    ));
    return hit?.star ?? null;
  }
}
