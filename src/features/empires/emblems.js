/**
 * @file Emblems of empires: a constellation in a fine ring, as its figure of stars, as a drawing of what it stands for,
 * or as both, like in an old star atlas. Or a picture of the user.
 */
import { fetchWithTimeout } from '../../data/fetchWithTimeout.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';

const FILE = 'data/emblems.json';
/** Share of the ring that a figure or drawing fills. */
export const FIGURE_SIZE = 0.76;
/** Ways to show a constellation, with the strength of the figure and of the drawing. */
export const EMBLEM_STYLES = Object.freeze({
  symbol: Object.freeze({ name: 'Symbol', stars: 0, symbol: 0.95 }),
  stars: Object.freeze({ name: 'Stars', stars: 1, symbol: 0 }),
  both: Object.freeze({ name: 'Both', stars: 1, symbol: 0.5 })
});
export const DEFAULT_STYLE = 'symbol';
/** Radius of the brightest stars, as a share of the ring. */
export const STAR_SIZE = 0.062;
/** Emblems have the color of their empire, but as light as names. */
const LIGHTNESS = 0.62;
/** Width and height of an own picture after it was made smaller, and the largest text that it may take. */
const PICTURE_SIZE = 192;
const MAX_PICTURE_LENGTH = 160000;
const PICTURE_START = /^data:image\/(png|webp|jpeg);base64,/;

let figures = new Map();

/**
 * Loads the 88 constellations as { id, name, stars: [x, y, size][], lines: [from, to][], symbol: [x, y][][] }, all of it
 * in a circle of radius 1. `symbol` is a drawing in lines.
 */
export async function loadEmblems() {
  const response = await fetchWithTimeout(FILE);
  if (!response.ok) throw new Error(`Failed to load ${FILE}: ${response.status}`);
  const { units, figures: list } = await response.json();
  figures = new Map(list.map(figure => [figure.id, {
    ...figure,
    symbol: figure.symbol.map(line => Array.from({ length: line.length / 2 }, (_, index) => [line[2 * index] / units, line[2 * index + 1] / units]))
  }]));
  return getFigures();
}

/** All figures, in the order of their names. */
export const getFigures = () => [...figures.values()].sort((left, right) => left.name.localeCompare(right.name));
export const getFigure = id => figures.get(id) ?? null;
export const findFigureByName = name => [...figures.values()].find(figure => figure.name === name) ?? null;

/** Strength of the figure of stars and of the drawing. */
export const getStyle = ({ style }) => EMBLEM_STYLES[style] ?? EMBLEM_STYLES[DEFAULT_STYLE];

/** An emblem is { constellation, style } with an abbreviation, or { picture }, a small image as a data address. */
export const isEmblem = emblem => Boolean(emblem) && (
  /^[A-Z][A-Za-z]{2}$/.test(emblem.constellation ?? '') ||
  (typeof emblem.picture === 'string' && PICTURE_START.test(emblem.picture) && emblem.picture.length <= MAX_PICTURE_LENGTH)
);

export function getEmblemColor(color) {
  const { r, g, b } = hexToUnitRgb(color);
  return { r: r + (1 - r) * LIGHTNESS, g: g + (1 - g) * LIGHTNESS, b: b + (1 - b) * LIGHTNESS };
}

const images = new Map();

/** The picture of an emblem, or null as long as it is not ready. `onLoad` runs then. */
export function getPicture({ picture }, onLoad) {
  if (!picture) return null;
  if (!images.has(picture)) {
    const image = new Image();
    image.src = picture;
    images.set(picture, image);
  }
  const image = images.get(picture);
  if (!image.complete) image.addEventListener('load', () => onLoad?.(), { once: true });
  return image.complete && image.naturalWidth ? image : null;
}

/** Draws an emblem around a point of a canvas. `onLoad` runs when a picture was not ready yet. */
export function drawEmblem(context, { emblem, color }, x, y, size, onLoad) {
  const radius = size / 2 - 1;
  const { r, g, b } = getEmblemColor(color);
  const tint = `rgb(${[r, g, b].map(value => Math.round(255 * value)).join(', ')})`;
  context.save();
  context.translate(x, y);
  context.beginPath();
  context.arc(0, 0, radius, 0, 2 * Math.PI);
  const image = getPicture(emblem, onLoad);
  if (image) {
    context.save();
    context.clip();
    context.drawImage(image, -radius, -radius, 2 * radius, 2 * radius);
    context.restore();
  }
  Object.assign(context, { strokeStyle: tint, fillStyle: tint, lineWidth: Math.max(0.8, size / 60), lineJoin: 'round', lineCap: 'round' });
  context.stroke();
  const figure = getFigure(emblem.constellation);
  if (figure) {
    const place = ([right, up]) => [right * radius * FIGURE_SIZE, -up * radius * FIGURE_SIZE];
    const { stars, symbol } = getStyle(emblem);
    const { globalAlpha } = context;
    context.globalAlpha = globalAlpha * symbol;
    context.beginPath();
    if (symbol) figure.symbol.forEach(line => line.forEach((point, index) => context[index ? 'lineTo' : 'moveTo'](...place(point))));
    context.stroke();
    context.globalAlpha = globalAlpha * stars;
    context.beginPath();
    if (stars) {
      figure.lines.forEach(([from, to]) => {
        context.moveTo(...place(figure.stars[from]));
        context.lineTo(...place(figure.stars[to]));
      });
    }
    context.stroke();
    if (stars) {
      figure.stars.forEach(star => {
        context.beginPath();
        context.arc(...place(star), Math.max(0.8, radius * STAR_SIZE * 1.25 * star[2]), 0, 2 * Math.PI);
        context.fill();
      });
    }
    context.globalAlpha = globalAlpha;
  }
  context.restore();
}

/** An element that shows an emblem. */
export function createEmblemElement(empire, size) {
  const canvas = document.createElement('canvas');
  const ratio = Math.max(2, window.devicePixelRatio || 1);
  Object.assign(canvas, { width: size * ratio, height: size * ratio, className: 'emblem' });
  Object.assign(canvas.style, { width: `${size}px`, height: `${size}px` });
  canvas.setAttribute('aria-hidden', 'true');
  const draw = () => {
    const context = canvas.getContext('2d');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, size, size);
    drawEmblem(context, empire, size / 2, size / 2, size, draw);
  };
  draw();
  return canvas;
}

/** Makes an own picture small and square. It never leaves this browser. */
export async function readPicture(file) {
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: PICTURE_SIZE, height: PICTURE_SIZE });
    const [width, height] = [image.naturalWidth || PICTURE_SIZE, image.naturalHeight || PICTURE_SIZE];
    const side = Math.min(width, height);
    canvas.getContext('2d').drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, PICTURE_SIZE, PICTURE_SIZE);
    const emblem = [['image/png'], ['image/webp', 0.85], ['image/jpeg', 0.7]]
      .map(([type, quality]) => ({ picture: canvas.toDataURL(type, quality) }))
      .find(isEmblem);
    if (!emblem) throw new Error('The picture is too large.');
    return emblem;
  } finally {
    URL.revokeObjectURL(address);
  }
}
