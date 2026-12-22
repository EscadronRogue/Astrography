import { hexToRgbaString, hexToUnitRgb } from '../../shared/colorParsing.js';
import { CONSTELLATION_FONT } from '../../render/layers/labelLayer.js';

export const CONSTELLATION_LINE_COLOR = '#5e98ff';
export const CONSTELLATION_LABEL_COLOR = '#a9c4ee';
export const CONSTELLATION_FONT_WEIGHT = 600;
const CONSTELLATION_LABEL_HALO = '#0b1122';

/** Globe units per font unit: a name with font size 300 is about 3 units tall. */
const WORLD_UNITS_PER_FONT_UNIT = 0.01;
/** Pixels per font unit in the painted name. Sharp up to the closest zoom without wasting memory. */
const TEXTURE_SCALE = 0.4;

const measurementCache = new Map();

export function getConstellationLineRgb() {
  return hexToUnitRgb(CONSTELLATION_LINE_COLOR);
}

function getFont(fontSize) {
  return `${CONSTELLATION_FONT_WEIGHT} ${fontSize}px ${CONSTELLATION_FONT}`;
}

/** Size of a painted name in font units, including its padding. */
function measureName(text, fontSize) {
  const key = `${fontSize}|${text}`;
  if (!measurementCache.has(key)) {
    const context = document.createElement('canvas').getContext('2d');
    context.font = getFont(fontSize);
    measurementCache.set(key, {
      width: context.measureText(text).width + fontSize * 0.3,
      height: fontSize * 1.35
    });
  }
  return measurementCache.get(key);
}

export function measureConstellationLabelWorldSize(text, fontSize = 300) {
  const { width, height } = measureName(text, fontSize);
  return { width: width * WORLD_UNITS_PER_FONT_UNIT, height: height * WORLD_UNITS_PER_FONT_UNIT };
}

export function createConstellationLabelCanvas(text, fontSize = 300) {
  const { width, height } = measureName(text, fontSize);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * TEXTURE_SCALE);
  canvas.height = Math.ceil(height * TEXTURE_SCALE);
  const context = canvas.getContext('2d');
  context.font = getFont(fontSize * TEXTURE_SCALE);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  context.lineWidth = fontSize * TEXTURE_SCALE * 0.06;
  context.strokeStyle = hexToRgbaString(CONSTELLATION_LABEL_HALO, 0.9);
  context.fillStyle = CONSTELLATION_LABEL_COLOR;
  context.strokeText(text, canvas.width / 2, canvas.height / 2);
  context.fillText(text, canvas.width / 2, canvas.height / 2);
  return canvas;
}
