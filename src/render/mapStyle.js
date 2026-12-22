/**
 * @file The rules for how things look, the same on all maps.
 *
 * A map only decides where things are (see projections/). How large a star is, how
 * strong a name, and how both change with the zoom, the distance from the viewer
 * and the number of stars is decided here.
 */
import { hexToUnitRgb, interpolateHexColor, normalizeHexColor } from '../shared/colorParsing.js';

export const SPACE_COLOR = 0x070a12;
export const GROUND_COLOR = 0x0b1122;
/** Hours, degrees and distance rings. */
export const SCALE_COLOR = '#7f8fb3';

/* ---- Distance from the viewer ---- */

/** How strong the farthest things are, compared with the nearest. */
export const FAR_STRENGTH = 0.5;
/** Things right in front of the camera do not grow beyond this. */
const MAX_PERSPECTIVE = 3;
/** Text grows and shrinks less with the distance than stars: a power, within limits. */
const TEXT_PERSPECTIVE = Object.freeze({ power: 0.6, min: 0.82, max: 1.35 });

/** How much larger things look at a depth than at the depth of `reference`. */
export function getPerspective(reference, depth) {
  return Math.min(MAX_PERSPECTIVE, reference / depth);
}

export function getTextPerspective(reference, depth) {
  const { power, min, max } = TEXT_PERSPECTIVE;
  return Math.max(min, Math.min(max, (reference / depth) ** power));
}

/** The same rules for the graphics card. Needs the uniforms of createScreenUniforms(). */
export const VIEW_SHADER = `
  uniform vec2 viewport;
  uniform float pixelRatio;
  uniform float reference;
  uniform vec2 fadeRange;

  float getPerspective(float depth) {
    return min(${MAX_PERSPECTIVE.toFixed(3)}, reference / depth);
  }

  float getTextPerspective(float depth) {
    return clamp(pow(reference / depth, ${TEXT_PERSPECTIVE.power.toFixed(3)}), ${TEXT_PERSPECTIVE.min.toFixed(3)}, ${TEXT_PERSPECTIVE.max.toFixed(3)});
  }

  float getStrength(float depth) {
    return mix(1.0, ${FAR_STRENGTH.toFixed(3)}, clamp((depth - fadeRange.x) / (fadeRange.y - fadeRange.x), 0.0, 1.0));
  }
`;

/* ---- Many stars ---- */

const MAX_CROWDING = 2.5;

/**
 * From 1 for a map with room to 2.5 for one full of stars. On crowded maps stars are
 * smaller, names have more space around them, and those marked `isMinor` wait for a closer look.
 */
export function getCrowding(starCount) {
  return Math.max(1, Math.min(MAX_CROWDING, (starCount / 500) ** 0.35));
}

/** The same from 0 to 1. */
export function getCrowdShare(starCount) {
  return (getCrowding(starCount) - 1) / (MAX_CROWDING - 1);
}

/** The zoom from which names marked `isMinor` are shown. */
export function getMinorZoom(crowding) {
  return crowding > 1.25 ? crowding : 0;
}

/* ---- Stars ---- */

/** Pixels per step of the star size setting, with the whole map in view, on a map of the usual size. */
const STAR_PX = 1.35;
const USUAL_MAP_SIZE = 560;
export const MIN_STAR_RADIUS_PX = 1.3;
/** Pixels between a star and its name, with room for the ring that marks it. */
export const NAME_GAP = 4.5;
/** Pixels between a star and the middle of that ring. */
export const RING_GAP = 2.5;

/**
 * Pixels per step of the star size setting. Stars grow slower than the map, so zooming in
 * or a larger window pulls crowded stars apart. `mapSize` is the height of the whole map in pixels.
 */
export function getStarScale({ zoom, starCount, mapSize }) {
  return STAR_PX * Math.sqrt(zoom * mapSize / USUAL_MAP_SIZE) / getCrowding(starCount);
}

/** Radius in pixels of a star with a size from the settings. */
export function getStarRadius(size, scale, perspective = 1) {
  return Math.max(MIN_STAR_RADIUS_PX, size * scale * perspective);
}

/* ---- Text ---- */

/** Stars of a system this close together, in light-years, share one name. */
export const SHARED_NAME_DISTANCE = 0.15;
/** Darker colors than this cannot be read as text. */
const MIN_TEXT_LIGHTNESS = 0.5;

/**
 * Kinds of text, from the foreground to the background. `alpha` is their strength,
 * `halo` that of their dark outline, `growth` how fast they grow with the zoom (0 never,
 * 1 like the map), and `fade` how fast they get fainter while the viewer zooms in.
 */
export const TEXT_STYLES = Object.freeze({
  star: Object.freeze({ alpha: 0.95, growth: 0.15 }),
  minorStar: Object.freeze({ alpha: 0.72, growth: 0.15, isMinor: true }),
  connection: Object.freeze({ size: 8.5, alpha: 0.6, halo: 0.6, growth: 0.15 }),
  plane: Object.freeze({ size: 9.25, alpha: 0.5, halo: 0.4, growth: 0.1 }),
  scale: Object.freeze({ size: 8.75, alpha: 0.55, halo: 0.4, growth: 0.1, color: SCALE_COLOR }),
  /** Names of seas and continents are few and only there on request, so those of stars make room for them. */
  cloud: Object.freeze({ size: 10, alpha: 0.75, halo: 0.6, growth: 0.15, isFirst: true }),
  region: Object.freeze({ size: 12, alpha: 0.65, halo: 0.25, growth: 0.25, fade: 0.35, font: 'regions' })
});

/**
 * Names of areas, which are written across them: smallest and largest letters in pixels, and how far they may be
 * spread along the area, as a multiple of the length of the name.
 */
export const AREA_STYLES = Object.freeze({
  body: Object.freeze({ minSize: 12, maxSize: 32, maxSpread: 1.9, font: 'regions', isUpperCase: true }),
  part: Object.freeze({ minSize: 10, maxSize: 23, maxSpread: 1.55, font: 'regions' }),
  small: Object.freeze({ minSize: 9, maxSize: 14, maxSpread: 1.25, font: 'regions' })
});

/** Font size in pixels of a name for a label size setting (0.1 to 15). */
export function getNameSize(labelSize = 1) {
  return Math.min(20, 8.4 + Math.max(0, labelSize) * 0.4);
}

/** Text has the color of what it names. Only colors too dark to read are lightened, without changing their hue. */
export function getTextColor(color) {
  const { r, g, b } = hexToUnitRgb(color, '#cccccc');
  const lightness = 0.3 * r + 0.59 * g + 0.11 * b;
  const base = normalizeHexColor(color, '#cccccc');
  return lightness >= MIN_TEXT_LIGHTNESS ? base : interpolateHexColor(base, '#ffffff', (MIN_TEXT_LIGHTNESS - lightness) / (1 - lightness));
}
