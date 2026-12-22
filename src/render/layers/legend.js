/**
 * @file The legend in the lower left corner of each map.
 */
import { LABEL_FONT } from '../text/glyphAtlas.js';

const FONT = `500 11px ${LABEL_FONT}`;
const MARGIN = 10;
const PADDING_X = 10;
const PADDING_Y = 7;
const ROW_HEIGHT = 17;
const SWATCH = 8;
const GRADIENT_WIDTH = 56;
const GAP = 5;
const ITEM_GAP = 14;

function getMarkWidth({ color, gradient }) {
  if (gradient) return GRADIENT_WIDTH + GAP;
  return color ? SWATCH + GAP : 0;
}

/**
 * Arranges the entries in rows. An entry is { label } with a `color` (a dot), or
 * with `gradient` (colors of a bar) and `labelBefore`. Returns null for an empty legend.
 */
export function layoutLegend(context, items, viewWidth, viewHeight) {
  if (!items.length) return null;
  context.font = FONT;
  const maxWidth = Math.min(760, viewWidth - 2 * (MARGIN + PADDING_X));
  const entries = [];
  let x = 0;
  let row = 0;
  let width = 0;
  items.forEach(item => {
    const beforeWidth = item.labelBefore ? context.measureText(item.labelBefore).width + GAP : 0;
    const itemWidth = beforeWidth + getMarkWidth(item) + context.measureText(item.label).width;
    if (x > 0 && x + itemWidth > maxWidth) {
      x = 0;
      row += 1;
    }
    entries.push({ ...item, x, row, beforeWidth });
    width = Math.max(width, x + itemWidth);
    x += itemWidth + ITEM_GAP;
  });
  const height = (row + 1) * ROW_HEIGHT + 2 * PADDING_Y;
  return { x: MARGIN, y: viewHeight - MARGIN - height, width: width + 2 * PADDING_X, height, entries };
}

export function drawLegend(context, { x, y, width, height, entries }) {
  context.save();
  context.fillStyle = 'rgba(7, 10, 18, 0.86)';
  context.beginPath();
  context.rect(x, y, width, height);
  context.fill();

  context.font = FONT;
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  entries.forEach(entry => {
    let left = x + PADDING_X + entry.x;
    const middle = y + PADDING_Y + (entry.row + 0.5) * ROW_HEIGHT;
    context.fillStyle = '#c9d1e2';
    if (entry.labelBefore) context.fillText(entry.labelBefore, left, middle);
    left += entry.beforeWidth;
    if (entry.gradient) {
      const fill = context.createLinearGradient(left, 0, left + GRADIENT_WIDTH, 0);
      entry.gradient.forEach((color, index) => fill.addColorStop(index / (entry.gradient.length - 1), color));
      context.fillStyle = fill;
      context.fillRect(left, middle - SWATCH / 2, GRADIENT_WIDTH, SWATCH);
    } else if (entry.color) {
      context.fillStyle = entry.color;
      context.beginPath();
      context.arc(left + SWATCH / 2, middle, SWATCH / 2, 0, Math.PI * 2);
      context.fill();
    }
    left += getMarkWidth(entry);
    context.fillStyle = '#c9d1e2';
    context.fillText(entry.label, left, middle);
  });
  context.restore();
}
