/**
 * @file The landscape as a relief like in an atlas: every point has one color, from the dark blue of the deep
 * over the coasts to green lowlands and bright peaks. The height is the density of star systems.
 *
 * `relief` values are natural logarithms of the density compared with the average, as in the place map.
 */
import { equatorialToCartesian } from '../../shared/celestialFrame.js';
import { PLACE_TYPES } from './placeData.js';

/** Density → color, from sea to land. */
const createColors = between => Object.freeze([
  [0.08, [14, 32, 78]],
  [0.3, [24, 56, 120]],
  [0.5, [38, 86, 152]],
  [0.7, [74, 130, 184]],
  ...between,
  [1.35, [62, 98, 60]],
  [1.7, [100, 116, 66]],
  [2, [132, 110, 66]],
  [2.4, [134, 84, 56]],
  [3.1, [176, 152, 132]]
].map(([density, color]) => Object.freeze([Math.log(density), color])));
/** Space with an average number of stars is dark, or has beaches and plains. */
const COLORS = createColors([[0.7, [35, 40, 48]], [1.35, [44, 50, 54]]]);
const COLORS_WITH_PLAINS = createColors([
  [0.7, [186, 168, 124]],
  [0.85, [164, 150, 110]],
  [1, [138, 136, 96]],
  [1.15, [112, 126, 82]],
  [1.35, [90, 116, 72]]
]);
/** Lines of equal density. */
const CONTOURS = Object.freeze([0.2, 0.35, 0.5, 1.7, 2, 2.4].map(Math.log));
const COAST = Object.freeze([222, 232, 240]);
const SELECTED_LINE = Object.freeze([255, 214, 138]);
/** The selected place is lit up this much, but its brightest channel not beyond the limit, or its name would be hard to read. */
const LIGHT = 1.3;
const BRIGHTEST = 205;
/** What does not belong to the selected place keeps this share of its brightness. */
const BACKGROUND = 0.38;
/** Samples along each side of a slice. The picture is interpolated from there. */
const SLICE_SAMPLES = 180;
/** Directions for which the sky is calculated. */
const SKY_COLUMNS = 288;
const SKY_ROWS = 144;
/** Share of what lies in a direction from which it counts as sea or land. */
const SKY_SHARE = 0.36;
/** The same for the selected place, which is lit up there. */
export const CHOSEN_SHARE = 0.24;
/** Softness of the coasts when densities along a line of sight are counted. */
const SKY_SOFTNESS = 0.12;

const mix = (from, to, share) => from + (to - from) * share;
/** Math.hypot() takes many times longer, which shows when it runs for every pixel. */
const getLength = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);

/** How much a color from a table is lit up. */
const getLight = (table, color) => Math.min(LIGHT, BRIGHTEST / Math.max(table[color], table[color + 1], table[color + 2]));

export function getReliefColor(value, showPlains = false) {
  const colors = showPlains ? COLORS_WITH_PLAINS : COLORS;
  if (value <= colors[0][0]) return colors[0][1];
  for (let index = 1; index < colors.length; index += 1) {
    const [end, color] = colors[index];
    if (value > end) continue;
    const [start, before] = colors[index - 1];
    const share = end > start ? (value - start) / (end - start) : 1;
    return color.map((channel, position) => mix(before[position], channel, share));
  }
  return colors.at(-1)[1];
}

/** The same as a table, which is quicker for whole pictures: three channels for every step. */
const TABLE_START = Math.log(0.05);
const TABLE_STEPS = 1500;
const TABLE_SCALE = TABLE_STEPS / (Math.log(3.5) - TABLE_START);
const [TABLE, TABLE_WITH_PLAINS] = [false, true].map(showPlains => Float32Array.from({ length: TABLE_STEPS * 3 }, (_, index) => (
  getReliefColor(TABLE_START + (Math.floor(index / 3) + 0.5) / TABLE_SCALE, showPlains)[index % 3]
)));
const findInTable = value => 3 * Math.max(0, Math.min(TABLE_STEPS - 1, Math.floor((value - TABLE_START) * TABLE_SCALE)));

/** The colors as CSS, for the legend. */
export function getReliefGradient(showPlains = false) {
  return [0.1, 0.4, 0.69, ...(showPlains ? [0.71, 1, 1.34] : [1]), 1.4, 1.9, 2.4, 3.1].map(density => (
    `rgb(${getReliefColor(Math.log(density), showPlains).map(channel => Math.round(channel * 1.15)).join(', ')})`
  ));
}

/** Weights of the four cells around a position for a smooth curve (cubic B-spline). */
function getSplineWeights(share) {
  const rest = 1 - share;
  return [rest ** 3 / 6, (3 * share ** 3 - 6 * share ** 2 + 4) / 6, (3 * rest ** 3 - 6 * rest ** 2 + 4) / 6, share ** 3 / 6];
}

/**
 * A horizontal cut through space at a height above the Sun, as { samples, size } with rows from back to front:
 * the relief, or whatever else `getValue` returns for the index of a cell. Outside of the map it is NaN.
 */
export function getSlice(map, height, getValue = index => map.densities[index]) {
  const { size, cellSize, radius, mapRadius } = map;
  const samples = new Float32Array(SLICE_SAMPLES ** 2).fill(NaN);
  const locate = value => {
    const position = (value + radius) / cellSize;
    const cell = Math.floor(position);
    return { cell, weights: getSplineWeights(position - cell) };
  };
  const vertical = locate(height);
  for (let row = 0; row < SLICE_SAMPLES; row += 1) {
    const z = (row / (SLICE_SAMPLES - 1) * 2 - 1) * mapRadius * 1.02;
    const depth = locate(z);
    for (let column = 0; column < SLICE_SAMPLES; column += 1) {
      const x = (column / (SLICE_SAMPLES - 1) * 2 - 1) * mapRadius * 1.02;
      if (Math.hypot(x, height, z) > mapRadius * 1.03) continue;
      const across = locate(x);
      let sum = 0;
      let total = 0;
      for (let a = 0; a < 4; a += 1) {
        for (let b = 0; b < 4; b += 1) {
          for (let c = 0; c < 4; c += 1) {
            const value = getValue(((across.cell + a - 1) * size + vertical.cell + b - 1) * size + depth.cell + c - 1);
            if (!(value > -Infinity)) continue;
            const weight = across.weights[a] * vertical.weights[b] * depth.weights[c];
            sum += value * weight;
            total += weight;
          }
        }
      }
      if (total > 0.2) samples[row * SLICE_SAMPLES + column] = sum / total;
    }
  }
  return { samples, size: SLICE_SAMPLES };
}

/** Value between four samples of a field with `columns` per row. */
function interpolate(field, columns, x, y, wraps = false) {
  const column = Math.floor(x);
  const row = Math.max(0, Math.floor(y));
  const next = wraps ? (column + 1) % columns : Math.min(columns - 1, column + 1);
  const own = wraps ? (column + columns) % columns : Math.max(0, column);
  const below = Math.min(field.length / columns - 1, row + 1);
  const right = x - column;
  const down = Math.min(1, Math.max(0, y - row));
  return mix(
    mix(field[row * columns + own], field[row * columns + next], right),
    mix(field[below * columns + own], field[below * columns + next], right),
    down
  );
}

/** How much of a line at `level` covers a pixel, from its value and how much the values change per pixel. */
const getLineShare = (value, level, slope, width) => Math.max(0, Math.min(1, width / 2 + 0.5 - Math.abs(value - level) / Math.max(slope, 1e-4)));

/**
 * Paints a slice into `image` (as ImageData).
 *
 * @param {number} options.height - Of the slice above the Sun.
 * @param {Object} options.origin - The viewpoint, from which only distances between `from` and `to` are shown.
 * @param {boolean} options.showSeas
 * @param {boolean} options.showPlains - Also beaches.
 * @param {boolean} options.showLand - Nothing else is painted.
 * @param {Object} [options.chosen] - Another slice at the same height with 1 in the selected place and 0 elsewhere.
 */
export function paintSlice(image, map, slice, { height, origin, from, to, showSeas, showPlains, showLand, chosen = null }) {
  const { width, data } = image;
  const { mapRadius, levels } = map;
  const [sea, land] = [Math.log(levels.sea), Math.log(levels.land)];
  const pixel = 2 * mapRadius / width;
  const table = showPlains ? TABLE_WITH_PLAINS : TABLE;
  const toSample = value => (value / mapRadius / 1.02 + 1) / 2 * (slice.size - 1);
  const enlarge = ({ samples, size }) => {
    const large = new Float32Array(width * width);
    for (let row = 0; row < width; row += 1) {
      const y = toSample((row + 0.5) * pixel - mapRadius);
      for (let column = 0; column < width; column += 1) {
        large[row * width + column] = interpolate(samples, size, toSample((column + 0.5) * pixel - mapRadius), y);
      }
    }
    return large;
  };
  const getSlope = (values, index) => (
    getLength(values[index + 1] - values[index - 1], values[index + width] - values[index - width]) / 2 || 0
  );
  const field = enlarge(slice);
  const share = chosen && enlarge(chosen);
  data.fill(0);
  for (let row = 1; row < width - 1; row += 1) {
    for (let column = 1; column < width - 1; column += 1) {
      const index = row * width + column;
      const value = field[index];
      if (Number.isNaN(value)) continue;
      const x = (column + 0.5) * pixel - mapRadius;
      const z = (row + 0.5) * pixel - mapRadius;
      const distance = getLength(x - origin.x, z - origin.z, height - origin.y);
      let edge = Math.min(mapRadius - getLength(x, z, height), to - distance, from ? distance - from : Infinity) / pixel;
      if (edge < 0) continue;
      const slope = getSlope(field, index);
      const beyondCoast = Math.max(
        showSeas ? sea - value : -Infinity,
        showPlains ? Math.min(value - sea, land - value) : -Infinity,
        showLand ? value - land : -Infinity
      );
      edge = Math.min(edge, beyondCoast / Math.max(slope, 1e-4) + 1);
      if (edge < 0) continue;
      let contour = 0;
      for (const level of CONTOURS) contour = Math.max(contour, getLineShare(value, level, slope, 1));
      const coast = Math.max(getLineShare(value, sea, slope, 1.6), getLineShare(value, land, slope, 1.6)) * (share ? 0.3 : 0.85);
      const border = share ? getLineShare(share[index], 0.5, getSlope(share, index), 2.4) : 0;
      const color = findInTable(value);
      const light = (1 - 0.22 * contour) * (share ? (share[index] > 0.5 ? getLight(table, color) : BACKGROUND) : 1);
      for (let channel = 0; channel < 3; channel += 1) {
        data[index * 4 + channel] = mix(mix(table[color + channel] * light, SELECTED_LINE[channel], border), COAST[channel], coast);
      }
      data[index * 4 + 3] = 255 * Math.min(1, edge);
    }
  }
}

/** From 0 to 1 around a coast, from how far something lies beyond it. */
const getSoftStep = height => Math.max(0, Math.min(1, 0.5 + height / SKY_SOFTNESS));

/** All cells along a line of sight, nearest first: (number of the place, relief, weight). Far ones fill more of the sky. */
function walk({ map, origin, from, to }, direction, visit) {
  const { size, cellSize, radius, mapRadius, numbers, densities } = map;
  for (let distance = from + cellSize / 2; distance < to; distance += cellSize) {
    const [x, y, z] = [origin.x + direction.x * distance, origin.y + direction.y * distance, origin.z + direction.z * distance];
    if (x * x + y * y + z * z > mapRadius * mapRadius) continue;
    const index = (Math.round((x + radius) / cellSize) * size + Math.round((y + radius) / cellSize)) * size + Math.round((z + radius) / cellSize);
    visit(numbers[index], densities[index], distance * distance);
  }
}

/**
 * What one mostly sees in every direction, as fields over the sky: `water` and `land` with their shares,
 * `height` with the mean relief of the stronger one that is shown, `chosen` with the share of the selected place,
 * and `chosenHeight` with its own mean relief.
 *
 * @param {Object} view - { map, origin, from, to, showSeas, showPlains, showLand } with the viewpoint and what is shown.
 */
export function getSkyRelief(view, chosen = null) {
  const { map, origin, from, to, showSeas, showPlains, showLand } = view;
  const { levels, size, cellSize, radius, mapRadius, numbers, densities } = map;
  const [sea, land] = [Math.log(levels.sea), Math.log(levels.land)];
  const count = SKY_COLUMNS * SKY_ROWS;
  const fields = { water: new Float32Array(count), land: new Float32Array(count), height: new Float32Array(count) };
  Object.assign(fields, { chosen: new Float32Array(count), chosenHeight: new Float32Array(count) });
  const isChosen = Uint8Array.from({ length: map.places.length + 1 }, (_, number) => (chosen?.has(number) ? 1 : 0));
  const toCell = value => Math.round((value + radius) / cellSize);
  for (let index = 0; index < count; index += 1) {
    const { x: right, y: up, z: back } = equatorialToCartesian(
      (index % SKY_COLUMNS) / SKY_COLUMNS * 2 * Math.PI,
      (0.5 - (Math.floor(index / SKY_COLUMNS) + 0.5) / SKY_ROWS) * Math.PI
    );
    let [all, water, waterHeight, ground, groundHeight, own, ownHeight] = [0, 0, 0, 0, 0, 0, 0];
    for (let distance = from + cellSize / 2; distance < to; distance += cellSize) {
      const x = origin.x + right * distance;
      const y = origin.y + up * distance;
      const z = origin.z + back * distance;
      if (x * x + y * y + z * z > mapRadius * mapRadius) continue;
      const cell = (toCell(x) * size + toCell(y)) * size + toCell(z);
      // Far cells fill more of the space in this direction.
      const weight = distance * distance;
      const height = densities[cell];
      const inWater = weight * getSoftStep(sea - height);
      const onLand = weight * getSoftStep(height - land);
      all += weight;
      water += inWater;
      waterHeight += inWater * height;
      ground += onLand;
      groundHeight += onLand * height;
      if (!isChosen[numbers[cell]]) continue;
      own += weight;
      ownHeight += weight * height;
    }
    if (!all) {
      // Here the map ends.
      [fields.water[index], fields.land[index]] = [-1, -1];
      continue;
    }
    fields.water[index] = water / all;
    fields.land[index] = ground / all;
    fields.chosen[index] = own / all;
    fields.chosenHeight[index] = ownHeight / all;
    const [seen, ashore] = [showSeas ? water : 0, showLand ? ground : 0];
    fields.height[index] = seen > ashore ? waterHeight / seen : ashore ? groundHeight / ashore : 0;
  }
  Object.keys(fields).forEach(name => { fields[name] = blurSky(fields[name]); });
  // Places that are thin or far away fill no direction. They show where one sees the most of them.
  const most = Math.max(...fields.chosen);
  fields.chosenHeight = fields.chosenHeight.map((sum, index) => (fields.chosen[index] > 1e-3 ? sum / fields.chosen[index] : 0));
  if (most) fields.chosen = fields.chosen.map(share => share * Math.max(1, 2 * CHOSEN_SHARE / most));
  return { ...fields, columns: SKY_COLUMNS, rows: SKY_ROWS, showSeas, showPlains, showLand };
}

/** Takes out the steps of the grid, evenly on the sphere: near the poles over more columns. */
function blurSky(field) {
  let current = field;
  for (let round = 0; round < 4; round += 1) {
    const next = new Float32Array(field.length);
    for (let row = 0; row < SKY_ROWS; row += 1) {
      const step = Math.min(SKY_COLUMNS / 8, Math.max(1, Math.round(1 / Math.cos((0.5 - (row + 0.5) / SKY_ROWS) * Math.PI))));
      for (let column = 0; column < SKY_COLUMNS; column += 1) {
        const at = (r, c) => current[Math.max(0, Math.min(SKY_ROWS - 1, r)) * SKY_COLUMNS + (c + SKY_COLUMNS) % SKY_COLUMNS];
        next[row * SKY_COLUMNS + column] = (
          2 * at(row, column) + at(row - 1, column) + at(row + 1, column) + at(row, column - step) + at(row, column + step)
        ) / 6;
      }
    }
    current = next;
  }
  return current;
}

/**
 * The relief where one mostly sees neither sea nor land: beaches in directions with more sea than land, and
 * plains in the others. `lead` is by how much the share of the sea is larger.
 */
const getMiddleRelief = lead => Math.min(1, Math.abs(lead) / SKY_SHARE) * Math.log(lead > 0 ? 0.71 : 1.34);

/** Paints the relief of the sky into `image`, unrolled by right ascension and declination. */
export function paintSky(image, fields, hasChosen, opacity) {
  const { width, height, data } = image;
  const enlarge = field => {
    const large = new Float32Array(width * height);
    for (let row = 0; row < height; row += 1) {
      const y = Math.max(0, (row + 0.5) / height * SKY_ROWS - 0.5);
      for (let column = 0; column < width; column += 1) {
        large[row * width + column] = interpolate(field, SKY_COLUMNS, (column + 0.5) / width * SKY_COLUMNS, y, true);
      }
    }
    return large;
  };
  const { showSeas, showPlains, showLand } = fields;
  const [water, land, heights] = [fields.water, fields.land, fields.height].map(enlarge);
  const [chosen, chosenHeights] = hasChosen ? [fields.chosen, fields.chosenHeight].map(enlarge) : [null, null];
  const [highestSea, lowestLand, average] = [Math.log(0.69), Math.log(1.36), findInTable(0)];
  /** How much of a coast at SKY_SHARE covers a pixel, for the larger one of two fields if there is a second one. */
  const getCoast = (index, right, below, first, second = first) => {
    const value = Math.max(first[index], second[index]);
    const slope = getLength(Math.max(first[right], second[right]) - value, Math.max(first[below], second[below]) - value);
    return getLineShare(value, SKY_SHARE, slope, 1.2);
  };
  for (let index = 0; index < width * height; index += 1) {
    const right = index + 1 - (index % width === width - 1 ? width : 0);
    const below = Math.min(index + width, width * height - 1);
    const [inWater, onLand] = [showSeas && water[index] > SKY_SHARE, showLand && land[index] > SKY_SHARE];
    const isPlace = inWater || onLand;
    const isBetween = showPlains && water[index] >= 0 && Math.max(water[index], land[index]) <= SKY_SHARE;
    // The coast, also where sea and land meet without ordinary space in between.
    const lead = water[index] - land[index];
    const leadSlope = getLength(water[right] - land[right] - lead, water[below] - land[below] - lead);
    const line = Math.max(
      showPlains || (showSeas && showLand)
        ? getCoast(index, right, below, water, land)
        : getCoast(index, right, below, showSeas ? water : land),
      inWater && onLand ? getLineShare(lead, 0, leadSlope, 1.2) : 0
    );
    let color = average;
    // The mean along a line of sight is flatter than the landscape. This brings back some of its relief.
    if (isPlace) {
      const relief = heights[index] * 1.12;
      color = findInTable(inWater && (!onLand || lead > 0) ? Math.min(relief, highestSea) : Math.max(relief, lowestLand));
    } else if (isBetween) color = findInTable(getMiddleRelief(lead));
    let table = isBetween ? TABLE_WITH_PLAINS : TABLE;
    let light = 1;
    let border = 0;
    if (chosen) {
      const isLit = chosen[index] > CHOSEN_SHARE;
      // Something else may fill more of this direction, but what is lit up has its own color.
      if (isLit) [color, table] = [findInTable(chosenHeights[index]), TABLE_WITH_PLAINS];
      light = isLit ? getLight(table, color) : BACKGROUND;
      const chosenSlope = getLength(chosen[right] - chosen[index], chosen[below] - chosen[index]);
      border = getLineShare(chosen[index], CHOSEN_SHARE, chosenSlope, 2.4);
    }
    for (let channel = 0; channel < 3; channel += 1) {
      data[index * 4 + channel] = mix(
        mix(table[color + channel] * light, SELECTED_LINE[channel], border), COAST[channel], line * (chosen ? 0.2 : 0.8)
      );
    }
    data[index * 4 + 3] = 255 * opacity * (isPlace || isBetween || line > 0 ? 1 : 0.55);
  }
}

/** Number of the place one mostly sees in a direction, or 0. It lies in the zone that paintSky() shows there. */
export function getPlaceInDirection(view, direction) {
  const { places, levels } = view.map;
  const [sea, land] = [Math.log(levels.sea), Math.log(levels.land)];
  const sums = new Float64Array(places.length + 1);
  /** Share of each zone. Of these, `nameless` lie in bodies too small to have a name. */
  const [water, ground] = [{ sum: 0, nameless: 0 }, { sum: 0, nameless: 0 }];
  let all = 0;
  walk(view, direction, (number, height, weight) => {
    sums[number] += weight;
    all += weight;
    const inWater = weight * getSoftStep(sea - height);
    const onLand = weight * getSoftStep(height - land);
    water.sum += inWater;
    ground.sum += onLand;
    if (number) return;
    if (height < sea) water.nameless += inWater;
    if (height > land) ground.nameless += onLand;
  });
  const isLarge = ({ sum }) => sum > SKY_SHARE * all;
  const [inWater, onLand] = [view.showSeas && isLarge(water), view.showLand && isLarge(ground)];
  let zone = null;
  let nameless = 0;
  if (inWater && (!onLand || water.sum > ground.sum)) [zone, nameless] = ['water', water.nameless];
  else if (onLand) [zone, nameless] = ['land', ground.nameless];
  else if (view.showPlains && all && !isLarge(water) && !isLarge(ground)) zone = water.sum > ground.sum ? 'beach' : 'plain';
  if (!zone) return 0;
  const getLargest = (candidates, measure) => candidates.reduce((best, other) => (measure(other) > measure(best) ? other : best));
  const parts = places.filter(({ type }) => PLACE_TYPES[type].zone === zone);
  const getSize = ({ number }) => parts.reduce((sum, place) => sum + (place.body === number ? sums[place.number] : 0), 0);
  const body = getLargest(parts.filter(({ parent }) => parent === null), getSize);
  if (getSize(body) <= nameless) return 0;
  return getLargest(parts.filter(place => place.body === body.number), ({ number }) => sums[number]).number;
}
