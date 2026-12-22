/**
 * @file Letters as distance fields: a picture that stores for every pixel how far
 * it is from the edge of the letter. Text drawn from it stays sharp at any size,
 * angle and curvature, so names can be part of a map instead of lying on top of it.
 */
import * as THREE from '../../vendor/three.js';

export const LABEL_FONT = '"Inter", system-ui, sans-serif';
export const CONSTELLATION_FONT = '"Cormorant Garamond", "Times New Roman", serif';

/** Fonts for text on the maps. `spacing` is extra room between letters, in font sizes. */
export const MAP_FONTS = Object.freeze({
  names: { css: `500 40px ${LABEL_FONT}`, spacing: 0.012 },
  regions: { css: `600 40px ${CONSTELLATION_FONT}`, spacing: 0.09 }
});

/** Font size in the atlas, and how far around a letter distances are stored, in pixels. */
const FONT_PX = 40;
const REACH = 8;
const ATLAS_SIZE = 1024;
const LINE_HEIGHT = 56;
const BASELINE = 40;
/** The distance after a name is smaller and fainter than the name. */
const NOTE_SCALE = 0.86;
const NOTE_ALPHA = 0.6;
const NOTE_GAP = 0.4;
/** Middle of the capital letters above the baseline, and the height of a line, in font sizes. */
const MIDDLE = 0.36;
const BOX_HEIGHT = 1.05;

const INFINITE = 1e20;
const MAX_REMEMBERED_LAYOUTS = 60000;

/** Squared distance of every cell of a row or column to the nearest one that is 0 (Felzenszwalb and Huttenlocher). */
function transformLine(grid, offset, stride, length, f, v, z) {
  v[0] = 0;
  z[0] = -INFINITE;
  z[1] = INFINITE;
  f[0] = grid[offset];
  for (let q = 1, k = 0; q < length; q += 1) {
    f[q] = grid[offset + q * stride];
    let s;
    do {
      const r = v[k];
      s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2;
    } while (s <= z[k] && --k > -1);
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INFINITE;
  }
  for (let q = 0, k = 0; q < length; q += 1) {
    while (z[k + 1] < q) k += 1;
    const r = v[k];
    grid[offset + q * stride] = f[r] + (q - r) * (q - r);
  }
}

function transform(grid, width, height) {
  const size = Math.max(width, height);
  const f = new Float64Array(size);
  const v = new Uint16Array(size);
  const z = new Float64Array(size + 1);
  for (let x = 0; x < width; x += 1) transformLine(grid, x, width, height, f, v, z);
  for (let y = 0; y < height; y += 1) transformLine(grid, y * width, 1, width, f, v, z);
}

/** Turns how much of each pixel a shape covers (0 to 255) into bytes: 128 at its edge, more inside. */
export function getDistanceField(coverage, width, height, reach = REACH) {
  const outside = new Float64Array(width * height);
  const inside = new Float64Array(width * height);
  coverage.forEach((value, index) => {
    const a = value / 255;
    const d = 0.5 - a;
    outside[index] = a >= 1 ? 0 : a <= 0 ? INFINITE : Math.max(0, d) ** 2;
    inside[index] = a >= 1 ? INFINITE : a <= 0 ? 0 : Math.max(0, -d) ** 2;
  });
  transform(outside, width, height);
  transform(inside, width, height);
  return Uint8Array.from(outside, (value, index) => {
    const distance = Math.sqrt(value) - Math.sqrt(inside[index]);
    return Math.max(0, Math.min(255, Math.round(255 * (0.5 - distance / (2 * reach)))));
  });
}

export class GlyphAtlas {
  constructor(documentRef = globalThis.document) {
    const canvas = documentRef.createElement('canvas');
    canvas.width = 3 * FONT_PX;
    canvas.height = LINE_HEIGHT;
    this.context = canvas.getContext('2d', { willReadFrequently: true });
    this.data = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE);
    this.texture = new THREE.DataTexture(this.data, ATLAS_SIZE, ATLAS_SIZE, THREE.LuminanceFormat);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.glyphs = new Map();
    this.kerning = new Map();
    this.layouts = new Map();
    // The first cell is solid: lines and other plain shapes are cut from it. Letters keep off it.
    this.next = { x: 16, y: 0 };
    for (let y = 0; y < 8; y += 1) this.data.fill(255, y * ATLAS_SIZE, y * ATLAS_SIZE + 8);
    this.solid = [3 / ATLAS_SIZE, 3 / ATLAS_SIZE, 5 / ATLAS_SIZE, 5 / ATLAS_SIZE];
  }

  getGlyph(font, character) {
    const key = font + character;
    if (!this.glyphs.has(key)) this.glyphs.set(key, this.drawGlyph(font, character));
    return this.glyphs.get(key);
  }

  drawGlyph(font, character) {
    const { context, data, next } = this;
    context.font = MAP_FONTS[font].css;
    const advance = context.measureText(character).width / FONT_PX;
    if (!character.trim()) return { advance };

    const width = Math.min(context.canvas.width, Math.ceil(advance * FONT_PX) + 2 * REACH);
    if (next.x + width > ATLAS_SIZE) {
      next.x = 0;
      next.y += LINE_HEIGHT;
    }
    if (next.y + LINE_HEIGHT > ATLAS_SIZE) return { advance };

    context.clearRect(0, 0, context.canvas.width, LINE_HEIGHT);
    context.fillStyle = '#ffffff';
    context.fillText(character, REACH, BASELINE);
    const pixels = context.getImageData(0, 0, width, LINE_HEIGHT).data;
    const field = getDistanceField(Uint8Array.from({ length: width * LINE_HEIGHT }, (_, index) => pixels[index * 4 + 3]), width, LINE_HEIGHT);
    for (let y = 0; y < LINE_HEIGHT; y += 1) {
      data.set(field.subarray(y * width, (y + 1) * width), (next.y + y) * ATLAS_SIZE + next.x);
    }
    const glyph = {
      advance,
      width: width / FONT_PX,
      // Left, bottom, right and top in the atlas, whose rows run downward like the canvas.
      cell: [next.x, next.y + LINE_HEIGHT, next.x + width, next.y].map(value => value / ATLAS_SIZE)
    };
    next.x += width;
    this.texture.needsUpdate = true;
    return glyph;
  }

  /** How much closer than usual two letters stand, such as "AV", in font sizes. */
  getKerning(font, left, right) {
    const key = font + left + right;
    let value = this.kerning.get(key);
    if (value === undefined) {
      this.context.font = MAP_FONTS[font].css;
      value = this.context.measureText(left + right).width / FONT_PX -
        this.getGlyph(font, left).advance - this.getGlyph(font, right).advance;
      this.kerning.set(key, value);
    }
    return value;
  }

  /**
   * Arranges a label's `text` and, smaller, its `note` in one line. Returns its width and
   * height in pixels and `getQuads()` with one quad for each letter: { x, y, width, height,
   * cell, alpha }, with x from the left end of the text and y from its middle, upward.
   */
  layoutText({ text, note = '', size, font = 'names' }) {
    const key = `${font}|${size}|${text}|${note}`;
    let layout = this.layouts.get(key);
    if (!layout) {
      if (this.layouts.size > MAX_REMEMBERED_LAYOUTS) this.layouts.clear();
      let quads = null;
      layout = {
        width: this.arrange({ text, note, size, font }),
        height: size * BOX_HEIGHT,
        getQuads: () => {
          if (!quads) this.arrange({ text, note, size, font }, quads = []);
          return quads;
        }
      };
      this.layouts.set(key, layout);
    }
    return layout;
  }

  /** Returns the width of a line of text and adds its letters to `quads`, if given. */
  arrange({ text, note, size, font }, quads = null) {
    let x = 0;
    const add = (string, scale, alpha) => {
      let previous = '';
      for (const character of string) {
        if (previous) x += (this.getKerning(font, previous, character) + MAP_FONTS[font].spacing) * scale;
        const glyph = this.getGlyph(font, character);
        if (glyph.cell) {
          quads?.push({
            x: x - REACH / FONT_PX * scale,
            y: (BASELINE - LINE_HEIGHT) / FONT_PX * scale - MIDDLE * size,
            width: glyph.width * scale,
            height: LINE_HEIGHT / FONT_PX * scale,
            cell: glyph.cell,
            alpha
          });
        }
        x += glyph.advance * scale;
        previous = character;
      }
    };
    add(text, size, 1);
    if (note) {
      x += NOTE_GAP * size;
      add(note, size * NOTE_SCALE, NOTE_ALPHA);
    }
    return x;
  }
}

let sharedAtlas = null;

/** The atlas all maps draw their text from. The fonts have to be loaded before its first use. */
export function getGlyphAtlas() {
  sharedAtlas ??= new GlyphAtlas();
  return sharedAtlas;
}
