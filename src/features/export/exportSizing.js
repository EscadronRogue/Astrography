import { EXPORT_MAX_SIDE, EXPORT_TARGET_WIDTH } from '../../shared/constants.js';

/** Phones refuse canvases above about 16 million pixels. */
const MAX_TOUCH_PIXELS = 16_000_000;

/** Browsers silently shrink large graphics buffers, so the picture is drawn in tiles of this size. */
const TILE_SIZE = 2048;

/**
 * Size of an exported picture. It shows exactly what the map shows, in finer detail.
 *
 * @param {{ width: number, height: number }} view - Size of the map in CSS pixels.
 * @param {{ isTouchDevice?: boolean }} [options]
 * @returns {{ width: number, height: number, scale: number }} `scale` is picture pixels per CSS pixel.
 */
export function getSnapshotSize(view, { isTouchDevice = false } = {}) {
  let scale = Math.min(EXPORT_TARGET_WIDTH / view.width, EXPORT_MAX_SIDE / view.height);
  if (isTouchDevice) scale = Math.min(scale, Math.sqrt(MAX_TOUCH_PIXELS / (view.width * view.height)));
  return {
    width: Math.floor(view.width * scale),
    height: Math.floor(view.height * scale),
    scale
  };
}

/** Boxes { x, y, width, height } that together cover a picture. */
export function getTiles({ width, height }, tileSize = TILE_SIZE) {
  const tiles = [];
  for (let y = 0; y < height; y += tileSize) {
    for (let x = 0; x < width; x += tileSize) {
      tiles.push({ x, y, width: Math.min(tileSize, width - x), height: Math.min(tileSize, height - y) });
    }
  }
  return tiles;
}
