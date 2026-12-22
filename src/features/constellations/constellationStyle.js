import { getGlyphAtlas } from '../../render/text/glyphAtlas.js';

export const CONSTELLATION_LINE_COLOR = '#5e98ff';
export const CONSTELLATION_LABEL_COLOR = '#7f93b8';

/** Globe units per font unit: a name with font size 300 is about 3 units tall. */
const WORLD_UNITS_PER_FONT_UNIT = 0.01;

/** Size of a name on the globe, including some free space around it. */
export function measureConstellationLabelWorldSize(text, fontSize = 300) {
  const { width } = getGlyphAtlas().layoutText({ text, size: fontSize, font: 'regions' });
  return {
    width: (width + fontSize * 0.3) * WORLD_UNITS_PER_FONT_UNIT,
    height: fontSize * 1.35 * WORLD_UNITS_PER_FONT_UNIT
  };
}
