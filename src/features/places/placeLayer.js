/**
 * @file Shows the seas and continents on the maps. Every point of a map shows one place only:
 * - the 3D map has solid bodies, either all land or all seas, that can be cut open to look inside,
 * - the sky maps have what one mostly sees in every direction, colored like in an atlas.
 * A selected place keeps its color while all others step back.
 */
import * as THREE from '../../vendor/three.js';
import { buildSurface, createSolidMesh } from '../../render/layers/volumeMesh.js';
import { Skin } from '../../render/text/surfacePaths.js';
import { equatorialToCartesian } from '../../shared/celestialFrame.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { cutBox, getBody, getBodyNumber, smoothBox } from '../../shared/volumeGrid.js';
import { PLACE_TYPES, getPlaceMap, getPlaceNumbers, getPlacePath } from './placeData.js';
import {
  getPlaceInDirection, getReliefGradient, getSkyRelief, getSlice, paintSky, paintSlice
} from './placeRelief.js';

const CUT_PIXELS = 720;
const SKY_PIXELS = Object.freeze({ width: 1024, height: 512 });
/** Drawn after the stars, so those behind or inside shine through while those in front cover them. */
const SELECTED_ORDER = 5.2;
const BODY_ORDER = 5.4;
const CUT_ORDER = 5.6;
const BODY_OPACITY = 1;
const BACKGROUND_OPACITY = 0.2;
/** Slope with which bodies end at the edge of the map, in units of the logarithm of the density per light-year. */
const EDGE_SLOPE = 0.12;
/** Places smaller than this share of the map would vanish if they were smoothed as much as others. */
export const SMALL_SHARE = 0.012;
/** Light-years between points at which a place is looked for behind the pointer. */
const RAY_STEP = 0.4;
const surfaces = new Map();
const skins = new Map();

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

/** The parts of a body at all corners of its skin: their colors with soft borders, and the number of the closest one. */
function describeSkin({ positions }, place) {
  const { size, numbers, places } = getPlaceMap();
  const own = getPlaceNumbers(place);
  const shown = [place, ...places].map((_, number) => (number ? getShownPart(number) : place));
  const colors = shown.map(({ color }) => Object.values(hexToUnitRgb(color)));
  const tints = new Float32Array(positions.length);
  const owners = new Uint8Array(positions.length / 3);
  for (let corner = 0; corner < positions.length; corner += 3) {
    const cell = [0, 1, 2].map(axis => Math.round(positions[corner + axis]));
    const sum = [0, 0, 0];
    let total = 0;
    let closest = Infinity;
    owners[corner / 3] = place.number;
    for (let index = 0; index < 125; index += 1) {
      const [x, y, z] = [Math.floor(index / 25), Math.floor(index / 5) % 5, index % 5].map((step, axis) => cell[axis] + step - 2);
      const number = numbers[(x * size + y) * size + z];
      if (!own.has(number)) continue;
      const gap = Math.hypot(x - positions[corner], y - positions[corner + 1], z - positions[corner + 2]);
      const weight = Math.exp(-2.5 * gap * gap) + 1e-9;
      total += weight;
      colors[number].forEach((channel, position) => { sum[position] += channel * weight; });
      if (gap >= closest) continue;
      closest = gap;
      owners[corner / 3] = shown[number].number;
    }
    tints.set(total ? sum.map(channel => channel / total) : colors[0], corner);
  }
  return { tints, skin: new Skin(getSurface(place), getPlaceMap(), owners) };
}

/** @returns {{ tints: Float32Array, skin: Skin }} */
export function getBodySkin(place) {
  if (!skins.has(place.name)) skins.set(place.name, describeSkin(getSurface(place), place));
  return skins.get(place.name);
}

/** The 3D map shows either seas or land, as one would hide the other. */
export const isShown = (place, placeView) => place !== undefined && Boolean(PLACE_TYPES[place.type].isWater) === (placeView === 'sea');

/** The height above the Sun at which bodies are cut open, or Infinity. */
export const getCut = ({ cutPlaces, placeHeight }) => (cutPlaces ? placeHeight : Infinity);
/** The skin ends just below the face of the cut, so they do not compete for the same pixels. */
const SKIN_GAP = 0.08;

/** All seas or all land as solid bodies, with their parts in different colors. */
export function buildPlaceBodies(filters, selected) {
  const group = new THREE.Group();
  getPlaceMap().places.forEach(place => {
    const { isWater = false, isBody } = PLACE_TYPES[place.type];
    if (!isBody || isWater !== (filters.placeView === 'sea') || place === selected) return;
    group.add(createSolidMesh(getSurface(place), {
      tints: getBodySkin(place).tints,
      grid: getPlaceMap(),
      origin: getViewpointPosition(),
      cut: getCut(filters) - SKIN_GAP,
      strength: selected ? BACKGROUND_OPACITY : BODY_OPACITY,
      renderOrder: BODY_ORDER
    }));
  });
  return group;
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
export function buildCutFace({ placeHeight, placeView, minDistance, maxDistance }, selected) {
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
    isWater: placeView === 'sea',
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
export function getView({ minDistance, maxDistance }) {
  const map = getPlaceMap();
  const origin = getViewpointPosition();
  return { map, origin, from: minDistance, to: Math.min(maxDistance, map.mapRadius + origin.length()) };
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
      if (isShown(place, filters.placeView)) return place.name;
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
