/**
 * @file Shows the seas and continents on the maps. Every point of a map shows one place only:
 * - the 3D map has solid bodies that can be cut open to look inside,
 * - the sky maps have what one mostly sees in every direction, colored like in an atlas.
 * A selected place keeps its color while all others step back. All of this is a background: stars, lines and
 * other text are drawn as if it was not there.
 */
import * as THREE from '../../vendor/three.js';
import { buildSurface, createDepthEraser, createSolidMesh } from '../../render/layers/volumeMesh.js';
import { Skin } from '../../render/text/skin.js';
import { directionToCartesian } from '../../shared/celestialFrame.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { cutBox, getBody, getBodyNumber, smoothBox } from '../../shared/volumeGrid.js';
import { LINE_LIFT, buildBorders, buildSkyBorders, getPictureBorders, getSkinBorders, liftLines } from './placeBorders.js';
import { PLACE_TYPES, ZONE_SETTINGS, describePlace, getLandscapeKey, getPlaceMap, getPlaceNumbers, getPlacePath, getZone } from './placeData.js';
import { getSkyParts } from './placeParts.js';
import {
  CHOSEN_SHARE, getReliefGradient, getSkyRelief, getSlice, lookInDirection, paintSky, paintSlice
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
/** By how much the layer between sea and land reaches into both, in the same logarithm: all of it, or only one half. */
const LAYER_OVERLAP = 0.07;
const HALF_LAYER_OVERLAP = 0.15;
/** Places smaller than this share of the map would vanish if they were smoothed as much as others. */
export const SMALL_SHARE = 0.012;
/** Fields of the picture of what one sees around. */
const SKY_COLUMNS = 144;
const SKY_ROWS = 72;

/** By landscape, then by name, and the skins by their surface. They go when the landscape does. */
const surfaces = new WeakMap();
const skins = new WeakMap();
/** What getPartOnSkin() needs for the shown zones, with its results in `found`: 0 where it was not asked for yet. */
let partsOnSkin = null;
/** The last results of lookAround() and of getRelief(). */
let surroundings = null;
let lastRelief = null;

/** Whether a place is one of those that the settings show. */
export const isShown = (place, filters) => place !== undefined && getZone(place).settings.every(setting => filters[setting]);

/** Which zones are shown, as { showSeas, showMargins, showLand }. */
export const getShownZones = filters => Object.fromEntries(Object.keys(ZONE_SETTINGS).map(setting => [setting, Boolean(filters[setting])]));

/** Whether a body has a skin that belongs to no other. */
const hasOwnSkin = place => PLACE_TYPES[place.type].isBody && !getZone(place).skin;
/** All bodies that share the skin of one, as far as they are shown. */
const getSkinBodies = (body, filters) => (hasOwnSkin(body) ? [body] : getPlaceMap().places.filter(place => (
  PLACE_TYPES[place.type].isBody && getZone(place).skin === getZone(body).skin && isShown(place, filters)
)));

/** The skin of whole bodies, exactly where the density crosses the levels of their zones. */
function buildBodySkin(bodies) {
  const { size, numbers, densities, levels, cellSize, radius, mapRadius } = getPlaceMap();
  const own = new Set(bodies.flatMap(place => [...getPlaceNumbers(place)]));
  const zones = bodies.map(getZone);
  const lowest = Math.min(...zones.map(({ from }) => (from ? Math.log(levels[from]) : -Infinity)));
  const highest = Math.max(...zones.map(({ to }) => (to ? Math.log(levels[to]) : Infinity)));
  // A layer reaches a little under the skin of the sea and the land next to it, so there is no gap.
  const overlap = hasOwnSkin(bodies[0]) ? 0 : bodies.length > 1 ? LAYER_OVERLAP : HALF_LAYER_OVERLAP;
  const start = lowest - (lowest < 0 ? overlap : 0);
  const end = highest + (highest > 0 ? overlap : 0);
  const box = cutBox(size, index => own.has(numbers[index]), index => {
    const density = densities[index];
    if (Number.isNaN(density)) return -1;
    const [x, y, z] = [Math.floor(index / size / size), Math.floor(index / size) % size, index % size]
      .map(position => position * cellSize - radius);
    const height = Math.min(
      density - start,
      end - density,
      EDGE_SLOPE * (mapRadius - Math.hypot(x, y, z))
    );
    // Small ones of the same kind that are not connected with it are left out.
    const isOther = !own.has(numbers[index]) && density > lowest && density < highest;
    return isOther && Math.hypot(x, y, z) <= mapRadius ? Math.min(height, -0.01) : height;
  }, { rest: -1 });
  // The densities are rounded, which would show where they hardly change. More than this would tear narrow parts off.
  return buildSurface({ ...box, values: smoothBox(box.values, box.size, 1) }, 0, 10);
}

function keepSurface(key, build) {
  const map = getPlaceMap();
  if (!surfaces.has(map)) surfaces.set(map, new Map());
  const own = surfaces.get(map);
  if (!own.has(key)) own.set(key, build());
  return own.get(key);
}

/** The surface of some bodies with a common skin. */
function getBodySurface(bodies) {
  return keepSurface(bodies.map(({ name }) => name).join(), () => buildBodySkin(bodies));
}

/** The surface of one place alone. */
function getSurface(place) {
  if (hasOwnSkin(place)) return getBodySurface([place]);
  const softness = place.share < SMALL_SHARE ? 1 : 2;
  return keepSurface(`${place.name} alone`, () => (
    buildSurface(getBody(getPlaceMap(), getPlaceNumbers(place), softness), softness > 1 ? 0.5 : 0.4)
  ));
}

export function getSelectedPlace({ selectedPlace }) {
  return getPlaceMap()?.places.find(({ name }) => name === selectedPlace) ?? null;
}

/** The part that is seen on the skin above a cell. What lies deep inside does not show. */
export const getShownPart = number => getPlacePath(getPlaceMap().places[number - 1]).find(({ type }) => !PLACE_TYPES[type].isCore);

/** The cells around a position in steps of the grid, with weights that fall with their distance. */
function visitNeighborhood({ size }, [x, y, z], visit) {
  const cell = [Math.round(x), Math.round(y), Math.round(z)];
  for (let index = 0; index < 125; index += 1) {
    const [i, j, k] = [cell[0] + Math.floor(index / 25) - 2, cell[1] + Math.floor(index / 5) % 5 - 2, cell[2] + index % 5 - 2];
    if (i < 0 || j < 0 || k < 0 || i >= size || j >= size || k >= size) continue;
    visit((i * size + j) * size + k, Math.exp(-((i - x) ** 2 + (j - y) ** 2 + (k - z) ** 2) / 2.4));
  }
}

/**
 * Number of the part whose color the skin of a body has next to a cell. It is the one that fills most of the
 * neighborhood, not always the one of the cell itself.
 */
export function getPartOnSkin(cell, filters) {
  const map = getPlaceMap();
  const { size, numbers, places } = map;
  const shown = [getLandscapeKey(), ...Object.values(getShownZones(filters))].join();
  if (partsOnSkin?.shown !== shown) {
    partsOnSkin = {
      shown,
      found: new Uint8Array(numbers.length),
      /** Numbers with the same key have a common skin. */
      keys: [null, ...places.map(({ body }) => getSkinBodies(places[body - 1], filters)[0]?.name ?? null)],
      parts: [0, ...places.map(({ number }) => getShownPart(number).number)]
    };
  }
  const { found, keys, parts } = partsOnSkin;
  if (!found[cell] && keys[numbers[cell]]) {
    const sums = new Float32Array(parts.length);
    visitNeighborhood(map, [Math.floor(cell / size / size), Math.floor(cell / size) % size, cell % size], (other, weight) => {
      if (keys[numbers[other]] === keys[numbers[cell]]) sums[parts[numbers[other]]] += weight;
    });
    found[cell] = sums.indexOf(Math.max(...sums));
  }
  return found[cell];
}

/** The parts of some bodies at all corners of their common skin: their colors, and the borders between them. */
function describeSkin(surface, bodies) {
  const { positions, indices } = surface;
  const { numbers, places } = getPlaceMap();
  const [place] = bodies;
  const own = new Set(bodies.flatMap(body => [...getPlaceNumbers(body)]));
  const { isBody } = PLACE_TYPES[place.type];
  const shown = [place, ...places].map((_, number) => (number && own.has(number) && isBody ? getShownPart(number) : place));
  const parts = [...new Set(shown)];
  const partOf = shown.map(part => parts.indexOf(part));
  const colors = parts.map(({ color }) => Object.values(hexToUnitRgb(color)));
  const count = positions.length / 3;
  const tints = new Float32Array(positions.length);
  const weights = new Float32Array(count * parts.length);
  for (let corner = 0; corner < count; corner += 1) {
    let total = 0;
    visitNeighborhood(getPlaceMap(), positions.subarray(corner * 3, corner * 3 + 3), (cell, weight) => {
      const number = numbers[cell];
      if (!own.has(number)) return;
      weights[corner * parts.length + partOf[number]] += weight;
      total += weight;
    });
    // The change of color is softer than the border, but not by much, and hardly at all at the coast.
    let sum = 0;
    const mixed = [0, 0, 0];
    colors.forEach((color, part) => {
      const share = total ? (weights[corner * parts.length + part] / total) ** (bodies.length > 1 ? 12 : 4) : Number(parts[part] === place);
      sum += share;
      color.forEach((channel, position) => { mixed[position] += channel * share; });
    });
    tints.set(mixed.map(channel => channel / (sum || 1)), corner * 3);
  }
  const skin = new Skin(surface, getPlaceMap());
  const find = areApart => (
    parts.length > 1 ? liftLines(getSkinBorders({ points: skin.points, indices }, weights, parts.length, areApart), skin) : []
  );
  const isSameBody = (part, other) => parts[part].body === parts[other].body;
  return { tints, skin, indices, borders: find(isSameBody), coasts: find((part, other) => !isSameBody(part, other)) };
}

/**
 * The skin of a place alone, or with `filters` that of a body together with all others that are shown with it.
 * @returns {{ tints: Float32Array, skin: Skin, indices: number[], borders: number[][][], coasts: number[][][] }}
 */
export function getBodySkin(place, filters = null) {
  const bodies = filters ? getSkinBodies(place, filters) : [place];
  const surface = filters ? getBodySurface(bodies) : getSurface(place);
  if (!skins.has(surface)) skins.set(surface, describeSkin(surface, bodies));
  return skins.get(surface);
}

/** One of every group of shown bodies with a common skin. */
const getShownSkins = filters => getPlaceMap().places.filter(place => (
  PLACE_TYPES[place.type].isBody && isShown(place, filters) && getSkinBodies(place, filters)[0] === place
));

/** The height above the Sun at which bodies are cut open, or Infinity. */
export const getCut = ({ cutPlaces, placeHeight }) => (cutPlaces ? placeHeight : Infinity);
/** The skin ends just below the face of the cut, so they do not compete for the same pixels. */
const SKIN_GAP = 0.08;

/** Seas and land as solid bodies, with their parts in different colors. The nearest ones hide what is behind them. */
export function buildPlaceBodies(filters, selected) {
  const group = new THREE.Group();
  getShownSkins(filters).filter(place => !hasOwnSkin(place) || place !== selected).forEach(place => {
    group.add(createSolidMesh(getBodySurface(getSkinBodies(place, filters)), {
      tints: getBodySkin(place, filters).tints,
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

/** The same for lines, which lie a little above the skin, also where that ends at the edge of what is shown. */
export const createLineFilter = filters => createPointFilter({ ...filters, maxDistance: filters.maxDistance + 2 * LINE_LIFT });

/** The skins on which there are lines: those of all shown bodies, or only of the selected one. */
export function getDrawnSkins(filters) {
  const selected = getSelectedPlace(filters);
  return selected
    ? [selected].filter(({ type }) => PLACE_TYPES[type].isBody).map(place => getBodySkin(place))
    : getShownSkins(filters).map(place => getBodySkin(place, filters));
}

/** The borders between parts of the same body, on its skin and where it is cut open. */
export function buildPlaceBorders(filters) {
  const accepts = createLineFilter(filters);
  const shown = getDrawnSkins(filters);
  const group = new THREE.Group();
  const add = (lines, isIn, isDashed = true) => {
    const layer = buildBorders(lines, isIn, { isDashed, renderOrder: BORDER_ORDER });
    if (layer) group.add(layer);
  };
  add(shown.flatMap(({ borders }) => borders), accepts);
  add(shown.flatMap(({ coasts }) => coasts), accepts, false);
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

/** Creates a function that tells whether a shown place lies at a point of the face of the cut. */
export function createFaceFilter(filters) {
  const map = getPlaceMap();
  const accepts = createPointFilter({ ...filters, cutPlaces: false });
  return ([x, , z]) => {
    const point = [x, filters.placeHeight, z];
    return accepts(point) && isShown(map.places[getBodyNumber(map, ...point) - 1], filters);
  };
}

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

/** The places that one mostly sees in every direction, as a picture of the sky unrolled along the base plane. */
export function lookAround(filters) {
  const view = getView(filters);
  const { origin, from, to } = view;
  // Names and borders on both sky maps ask for the same, and again for every change that has nothing to do with it.
  const key = [getLandscapeKey(), origin.x, origin.y, origin.z, from, to, ...Object.values(getShownZones(view))].join();
  if (surroundings?.key !== key) {
    const grid = { columns: SKY_COLUMNS, rows: SKY_ROWS, wraps: true };
    const getDirection = (column, row) => ({ longitude: column / SKY_COLUMNS * 2 * Math.PI, latitude: (0.5 - row / SKY_ROWS) * Math.PI });
    surroundings = { key, seen: getSkyParts(view, SKY_COLUMNS, SKY_ROWS), grid, getDirection };
  }
  return surroundings;
}

/** Number of the place that is seen at a point of the sky, or 0. */
export function getPlaceOnSky(filters, { longitude, latitude }) {
  const { places } = getPlaceMap();
  const { seen } = lookAround(filters);
  const row = Math.max(0, Math.min(SKY_ROWS - 1, Math.floor((0.5 - latitude / Math.PI) * SKY_ROWS)));
  const column = Math.floor(longitude / (2 * Math.PI) * SKY_COLUMNS);
  const get = (right, down) => seen[Math.max(0, Math.min(SKY_ROWS - 1, row + down)) * SKY_COLUMNS + (column + right + SKY_COLUMNS) % SKY_COLUMNS];
  // The picture is coarse, so close to a coast it matters what really lies there.
  const { body } = lookInDirection(getView(filters), directionToCartesian(longitude, latitude));
  const isIn = number => number && (!body || places[number - 1].body === body);
  return [get(0, 0), get(1, 0), get(-1, 0), get(0, 1), get(0, -1)].find(isIn) ?? body;
}

/** The borders between parts of the same body on a sky map. */
export function buildPlaceSkyBorders(projection, filters) {
  const { seen, grid, getDirection } = lookAround(filters);
  return buildSkyBorders(projection, getPictureBorders(seen, grid, belongTogether), ([column, row]) => {
    const { longitude, latitude } = getDirection(column, row);
    return projection.getMapPoint(longitude, latitude);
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
export function buildCutFace(filters, selected) {
  const { placeHeight, minDistance, maxDistance } = filters;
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
    ...getShownZones(filters),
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
export function getView(filters) {
  const { minDistance, maxDistance } = filters;
  const map = getPlaceMap();
  const origin = getViewpointPosition();
  return { map, origin, from: minDistance, to: Math.min(maxDistance, map.mapRadius + origin.length()), ...getShownZones(filters) };
}

/** The relief of the sky with the selected place, for its picture and for the name of that place. */
function getRelief(filters) {
  const view = getView(filters);
  const selected = getSelectedPlace(filters);
  const key = [getLandscapeKey(), ...Object.values(view.origin), view.from, view.to, ...Object.values(getShownZones(filters)), selected?.name].join();
  if (lastRelief?.key !== key) lastRelief = { key, relief: getSkyRelief(view, selected && getPlaceNumbers(selected)) };
  return lastRelief.relief;
}

/** Where the selected place is lit up on the sky maps, like lookAround() with nothing but this place. */
export function lookAtSelected(filters) {
  const { chosen, columns, rows } = getRelief(filters);
  const { number } = getSelectedPlace(filters);
  return { seen: Uint8Array.from(chosen, share => (share > CHOSEN_SHARE ? number : 0)), grid: { columns, rows, wraps: true } };
}

/** Paints what one mostly sees in every direction onto the shared picture of the sky. */
export function paintPlaces(skyOverlay, filters) {
  const selected = getSelectedPlace(filters);
  const relief = getRelief(filters);
  skyOverlay.paintImage(SKY_PIXELS, image => paintSky(image, relief, selected !== null, filters.placeOpacity));
}

/** What the card of a place says, see MapCard.show(). */
export function getPlaceCard(name, onClose = null) {
  const place = getPlaceMap()?.places.find(other => other.name === name);
  if (!place) return null;
  return {
    key: [name, Boolean(onClose)].join('|'), title: name, color: place.color, kind: describePlace(place),
    rows: place.parent ? [{ label: 'Part of', text: place.parent }] : [], onClose
  };
}

/** The colors of the relief, for the legend. Whole bodies in the 3D map have a color for each place instead. */
export function getPlaceLegend(projection, { showPlaces, cutPlaces, showMargins }) {
  return showPlaces && getPlaceMap() && (projection.isSky || cutPlaces)
    ? [{ labelBefore: 'Few stars', gradient: getReliefGradient(showMargins), label: 'Many stars' }]
    : [];
}
