/**
 * @file Shows the seas and continents on the maps. Every point of a map shows one place only:
 * - the 3D map has solid bodies that can be cut open to look inside,
 * - the sky maps have what one mostly sees in every direction, colored like in an atlas.
 * A selected place keeps its color while all others step back. All of this is a background: stars, lines and
 * other text are drawn as if it was not there.
 */
import * as THREE from '../../vendor/three.js';
import { buildSurface, createDepthEraser, createSolidMesh } from '../../render/layers/volumeMesh.js';
import { Skin } from '../../render/text/surfacePaths.js';
import { equatorialToCartesian } from '../../shared/celestialFrame.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { cutBox, getBody, getBodyNumber, smoothBox } from '../../shared/volumeGrid.js';
import { buildBorders, buildSkyBorders, getPictureBorders, getSkinBorders, liftLines } from './placeBorders.js';
import { PLACE_TYPES, getPlaceMap, getPlaceNumbers, getPlacePath } from './placeData.js';
import {
  getPlaceInDirection, getReliefGradient, getSkyRelief, getSlice, paintSky, paintSlice
} from './placeRelief.js';

const CUT_PIXELS = 720;
const SKY_PIXELS = Object.freeze({ width: 1024, height: 512 });
/** Drawn before everything else, as a background for it. */
const SELECTED_ORDER = -2;
const BODY_ORDER = -1.8;
const CUT_ORDER = -1.6;
const BORDER_ORDER = -1.5;
/** After planes, gas and other things that bodies hide, and before stars, lines and text, which always show. */
const END_ORDER = 2.5;
const BODY_OPACITY = 1;
const BACKGROUND_OPACITY = 0.2;
/** Slope with which bodies end at the edge of the map, in units of the logarithm of the density per light-year. */
const EDGE_SLOPE = 0.12;
/** Places smaller than this share of the map would vanish if they were smoothed as much as others. */
export const SMALL_SHARE = 0.012;
/** Light-years between points at which a place is looked for behind the pointer. */
const RAY_STEP = 0.4;
/** Fields of the picture of what one sees around. */
const SKY_COLUMNS = 144;
const SKY_ROWS = 72;

const surfaces = new Map();
const skins = new Map();
/** The last result of lookAround(). */
let surroundings = null;

/** The skin of a whole body, exactly where the density crosses sea or land level. */
function buildBodySkin(place) {
  const { size, numbers, densities, levels, cellSize, radius, mapRadius } = getPlaceMap();
  const own = getPlaceNumbers(place);
  const { isWater } = PLACE_TYPES[place.type];
  const shore = Math.log(isWater ? levels.sea : levels.land);
  const box = cutBox(size, index => own.has(numbers[index]), index => {
    if (Number.isNaN(densities[index])) return -1;
    const [x, y, z] = [Math.floor(index / size / size), Math.floor(index / size) % size, index % size]
      .map(position => position * cellSize - radius);
    const height = Math.min(
      isWater ? shore - densities[index] : densities[index] - shore,
      EDGE_SLOPE * (mapRadius - Math.hypot(x, y, z))
    );
    // Small ones of the same kind that are not connected with it are left out.
    return own.has(numbers[index]) || Math.hypot(x, y, z) > mapRadius ? height : Math.min(height, -0.01);
  }, { rest: -1 });
  // The densities are rounded, which would show where they hardly change. More than this would tear narrow parts off.
  return buildSurface({ ...box, values: smoothBox(box.values, box.size, 1) }, 0, 10);
}

function getSurface(place) {
  if (!surfaces.has(place.name)) {
    const softness = place.share < SMALL_SHARE ? 1 : 2;
    surfaces.set(place.name, place.parent === null
      ? buildBodySkin(place)
      : buildSurface(getBody(getPlaceMap(), getPlaceNumbers(place), softness), softness > 1 ? 0.5 : 0.4));
  }
  return surfaces.get(place.name);
}

export function getSelectedPlace({ selectedPlace }) {
  return getPlaceMap()?.places.find(({ name }) => name === selectedPlace) ?? null;
}

/** The part that is seen on the skin above a cell. What lies deep inside does not show. */
const getShownPart = number => getPlacePath(getPlaceMap().places[number - 1]).find(({ type }) => !PLACE_TYPES[type].isCore);

/** The parts of a body at all corners of its skin: their colors, the strongest one, and the borders between them. */
function describeSkin(surface, place) {
  const { positions, indices } = surface;
  const { size, numbers, places } = getPlaceMap();
  const own = getPlaceNumbers(place);
  const { isBody } = PLACE_TYPES[place.type];
  const shown = [place, ...places].map((_, number) => (number && own.has(number) && isBody ? getShownPart(number) : place));
  const parts = [...new Set(shown)];
  const partOf = shown.map(part => parts.indexOf(part));
  const colors = parts.map(({ color }) => Object.values(hexToUnitRgb(color)));
  const count = positions.length / 3;
  const tints = new Float32Array(positions.length);
  const weights = new Float32Array(count * parts.length);
  for (let corner = 0; corner < count; corner += 1) {
    const [x, y, z] = [positions[corner * 3], positions[corner * 3 + 1], positions[corner * 3 + 2]];
    const cell = [Math.round(x), Math.round(y), Math.round(z)];
    let total = 0;
    for (let index = 0; index < 125; index += 1) {
      const [i, j, k] = [cell[0] + Math.floor(index / 25) - 2, cell[1] + Math.floor(index / 5) % 5 - 2, cell[2] + index % 5 - 2];
      const number = numbers[(i * size + j) * size + k];
      if (!own.has(number)) continue;
      const weight = Math.exp(-((i - x) ** 2 + (j - y) ** 2 + (k - z) ** 2) / 2.4);
      weights[corner * parts.length + partOf[number]] += weight;
      total += weight;
    }
    // The change of color is softer than the border, but not by much.
    let sum = 0;
    const mixed = [0, 0, 0];
    colors.forEach((color, part) => {
      const share = total ? (weights[corner * parts.length + part] / total) ** 4 : Number(parts[part] === place);
      sum += share;
      color.forEach((channel, position) => { mixed[position] += channel * share; });
    });
    tints.set(mixed.map(channel => channel / (sum || 1)), corner * 3);
  }
  const owners = Uint8Array.from({ length: count }, (_, corner) => {
    const strengths = parts.map((_, part) => weights[corner * parts.length + part]);
    return parts[strengths.indexOf(Math.max(...strengths))].number;
  });
  const skin = new Skin(surface, getPlaceMap(), owners);
  const borders = parts.length > 1 ? liftLines(getSkinBorders({ points: skin.points, indices }, weights, parts.length), skin) : [];
  return { tints, skin, borders };
}

/** @returns {{ tints: Float32Array, skin: Skin, borders: number[][][] }} */
export function getBodySkin(place) {
  if (!skins.has(place.name)) skins.set(place.name, describeSkin(getSurface(place), place));
  return skins.get(place.name);
}

/** Whether a place is one of those that the settings show: seas, land or both. */
export const isShown = (place, { showLand, showSeas }) => place !== undefined && Boolean(PLACE_TYPES[place.type].isWater ? showSeas : showLand);

/** The height above the Sun at which bodies are cut open, or Infinity. */
export const getCut = ({ cutPlaces, placeHeight }) => (cutPlaces ? placeHeight : Infinity);
/** The skin ends just below the face of the cut, so they do not compete for the same pixels. */
const SKIN_GAP = 0.08;

/** Seas and land as solid bodies, with their parts in different colors. The nearest ones hide what is behind them. */
export function buildPlaceBodies(filters, selected) {
  const group = new THREE.Group();
  getPlaceMap().places.forEach(place => {
    if (!PLACE_TYPES[place.type].isBody || !isShown(place, filters) || place === selected) return;
    group.add(createSolidMesh(getSurface(place), {
      tints: getBodySkin(place).tints,
      grid: getPlaceMap(),
      origin: getViewpointPosition(),
      cut: getCut(filters) - SKIN_GAP,
      strength: selected ? BACKGROUND_OPACITY : BODY_OPACITY,
      renderOrder: BODY_ORDER
    }));
  });
  group.add(createDepthEraser(END_ORDER));
  return group;
}

/** Creates a function that tells whether something is shown at a point [x, y, z] in light-years from the Sun. */
export function createPointFilter(filters) {
  const origin = getViewpointPosition();
  const cut = getCut(filters);
  return ([x, y, z]) => {
    const distance = Math.hypot(x - origin.x, y - origin.y, z - origin.z);
    return y < cut && distance >= filters.minDistance && distance <= filters.maxDistance;
  };
}

/** The borders between parts of the same body, on its skin and where it is cut open. */
export function buildPlaceBorders(filters, selected) {
  const map = getPlaceMap();
  const accepts = createPointFilter(filters);
  const bodies = map.places.filter(place => PLACE_TYPES[place.type].isBody && isShown(place, filters));
  const lines = bodies
    .filter(place => !selected || place === selected)
    .flatMap(place => getBodySkin(place).borders);
  const group = new THREE.Group();
  const add = (borders, isIn) => {
    const layer = buildBorders(borders, isIn, { renderOrder: BORDER_ORDER });
    if (layer) group.add(layer);
  };
  add(lines, accepts);
  if (filters.cutPlaces) {
    const { seen, grid, getPoint } = lookAtCut(filters);
    const height = filters.placeHeight + 0.06;
    add(getPictureBorders(seen, grid, belongTogether).map(line => line.map(([column, row]) => {
      const [x, , z] = getPoint(column - 0.5, row - 0.5);
      return [x, height, z];
    })), ([x, , z]) => accepts([x, filters.placeHeight - 1e-3, z]));
  }
  return group;
}

const belongTogether = (number, other) => getPlaceMap().places[number - 1].body === getPlaceMap().places[other - 1].body;

/** The places on the face of the cut, as a picture with one field for each light-year. */
export function lookAtCut(filters) {
  const map = getPlaceMap();
  const { cellSize, mapRadius } = map;
  const { placeHeight } = filters;
  const accepts = createPointFilter({ ...filters, cutPlaces: false });
  const columns = 2 * mapRadius / cellSize + 1;
  const getPoint = (column, row) => [column * cellSize - mapRadius, placeHeight, row * cellSize - mapRadius];
  const seen = Uint8Array.from({ length: columns * columns }, (_, index) => {
    const point = getPoint(index % columns, Math.floor(index / columns));
    const number = accepts(point) ? getBodyNumber(map, ...point) : 0;
    return isShown(map.places[number - 1], filters) ? number : 0;
  });
  return { seen, grid: { columns, rows: columns, wraps: false }, getPoint };
}

/** The places that one mostly sees in every direction, as a picture of the sky unrolled by right ascension and declination. */
export function lookAround(filters) {
  const view = getView(filters);
  const { origin, from, to, showLand, showSeas } = view;
  // Names and borders on both sky maps ask for the same, and again for every change that has nothing to do with it.
  const key = [origin.x, origin.y, origin.z, from, to, showLand, showSeas].join();
  if (surroundings?.key !== key) {
    const grid = { columns: SKY_COLUMNS, rows: SKY_ROWS, wraps: true };
    const getDirection = (column, row) => ({ ra: column / SKY_COLUMNS * 2 * Math.PI, dec: (0.5 - row / SKY_ROWS) * Math.PI });
    const seen = Uint8Array.from({ length: SKY_COLUMNS * SKY_ROWS }, (_, index) => {
      const { ra, dec } = getDirection(index % SKY_COLUMNS + 0.5, Math.floor(index / SKY_COLUMNS) + 0.5);
      return getPlaceInDirection(view, equatorialToCartesian(ra, dec));
    });
    surroundings = { key, seen, grid, getDirection };
  }
  return surroundings;
}

/** The borders between parts of the same body on a sky map. */
export function buildPlaceSkyBorders(projection, filters) {
  const { seen, grid, getDirection } = lookAround(filters);
  return buildSkyBorders(projection, getPictureBorders(seen, grid, belongTogether), ([column, row]) => {
    const { ra, dec } = getDirection(column, row);
    return projection.getSkyPoint(ra, dec);
  });
}

/** The volume of one place. */
export const buildSelectedPlace = (place, filters) => createSolidMesh(getSurface(place), {
  ...(PLACE_TYPES[place.type].isBody ? { tints: getBodySkin(place).tints } : { color: place.color }),
  grid: getPlaceMap(),
  origin: getViewpointPosition(),
  cut: getCut(filters) - SKIN_GAP,
  strength: BODY_OPACITY,
  renderOrder: SELECTED_ORDER
});

/** What one sees inside of the bodies where they are cut open. */
export function buildCutFace({ placeHeight, showLand, showSeas, minDistance, maxDistance }, selected) {
  const map = getPlaceMap();
  const origin = getViewpointPosition();
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: CUT_PIXELS, height: CUT_PIXELS });
  const context = canvas.getContext('2d');
  const image = context.createImageData(CUT_PIXELS, CUT_PIXELS);
  const chosen = selected && getPlaceNumbers(selected);
  paintSlice(image, map, getSlice(map, placeHeight), {
    height: placeHeight,
    origin,
    from: minDistance,
    to: maxDistance,
    showLand,
    showSeas,
    chosen: chosen && getSlice(map, placeHeight, index => (chosen.has(map.numbers[index]) ? 1 : 0))
  });
  context.putImageData(image, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(2 * map.mapRadius, 2 * map.mapRadius),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, depthWrite: false })
  );
  face.rotation.x = -Math.PI / 2;
  face.position.set(-origin.x, placeHeight - origin.y, -origin.z);
  face.renderOrder = CUT_ORDER;
  return face;
}

/** Looking from the viewpoint, as far as something is shown. */
export function getView({ minDistance, maxDistance, showLand, showSeas }) {
  const map = getPlaceMap();
  const origin = getViewpointPosition();
  return { map, origin, from: minDistance, to: Math.min(maxDistance, map.mapRadius + origin.length()), showLand, showSeas };
}

/** Paints what one mostly sees in every direction onto the shared picture of the sky. */
export function paintPlaces(skyOverlay, filters) {
  const selected = getSelectedPlace(filters);
  const relief = getSkyRelief(getView(filters), selected && getPlaceNumbers(selected));
  skyOverlay.paintImage(SKY_PIXELS, image => paintSky(image, relief, selected !== null, filters.placeOpacity));
}

/**
 * Creates a function that finds the name of the place at a point of the page, or null for ordinary space.
 * It gets the camera of the map and the point.
 */
export function createPlaceFinder(projection, filters) {
  const map = getPlaceMap();
  const view = getView(filters);
  if (projection.isSky) {
    return (camera, clientX, clientY) => {
      const point = camera.getPointAt(clientX, clientY);
      if (!point) return null;
      const { ra, dec } = projection.toDirection(point);
      return map.places[getPlaceInDirection(view, equatorialToCartesian(ra, dec)) - 1]?.name ?? null;
    };
  }
  const cut = getCut(filters);
  return (camera, clientX, clientY) => {
    const { origin, direction } = camera.getRay(clientX, clientY);
    const point = origin.clone();
    const step = direction.clone().multiplyScalar(RAY_STEP);
    const reach = 2 * (origin.length() + map.radius);
    for (let distance = 0; distance < reach; distance += RAY_STEP, point.add(step)) {
      const [x, y, z] = [point.x + view.origin.x, point.y + view.origin.y, point.z + view.origin.z];
      const gap = point.length();
      if (y > cut || gap < view.from || gap > view.to) continue;
      const place = map.places[getBodyNumber(map, x, y, z) - 1];
      if (isShown(place, filters)) return place.name;
    }
    return null;
  };
}

/** "Boötes Ocean › Struve Strait", or null. */
export function getPlaceTitle(name) {
  const place = getPlaceMap()?.places.find(other => other.name === name);
  return place ? getPlacePath(place).map(other => other.name).reverse().join(' › ') : null;
}

/** The colors of the relief, for the legend. Whole bodies in the 3D map have a color for each place instead. */
export function getPlaceLegend(projection, { showPlaces, cutPlaces }) {
  return showPlaces && getPlaceMap() && (projection.isSky || cutPlaces)
    ? [{ labelBefore: 'Sea: few stars', gradient: getReliefGradient(), label: 'land: many stars' }]
    : [];
}
