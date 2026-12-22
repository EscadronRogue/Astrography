/**
 * @file Shows the seas and continents on the maps: as bodies in space, as areas on the sky, with their names.
 *
 * What is connected has one skin, colored by the parts it consists of, so a sea is never cut off from its
 * ocean by a wall. Straits and isthmuses are bright collars around it, and deeps and mountains are volumes
 * inside. A place that is selected in the list lights up while all others step back.
 */
import * as THREE from '../../vendor/three.js';
import { buildSurface, createVolumeMesh } from '../../render/layers/volumeMesh.js';
import { TEXT_STYLES, getTextColor } from '../../render/mapStyle.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { cutBox, getBody, lookThrough, smoothBox } from '../../shared/volumeGrid.js';
import { getReach, paintBodies, toMapPoints } from '../overlays/bodyLayer.js';
import { PLACE_TYPES, getPlaceMap, getPlaceNumbers, getPlacePath } from './placeData.js';

/** How much of what lies behind it a region covers on the sky, per light-year. */
const SKY_ALPHA = 0.055;
/** Opacity of the middle and the edge of a body, of the volumes inside, and of the selected place. */
const SKIN_LOOK = Object.freeze([0.055, 0.5]);
const CORE_LOOK = Object.freeze([0.1, 0.45]);
const SELECTED_LOOK = Object.freeze([0.13, 0.6]);
/** How strong everything else is while a place is selected. */
export const BACKGROUND = 0.22;
const BACKGROUND_TEXT = 0.4;
/** Slope with which bodies end at the edge of the map, in units of the logarithm of the density per light-year. */
const EDGE_SLOPE = 0.12;
/** Places smaller than this share of the map would vanish if they were smoothed as much as others. */
const SMALL_SHARE = 0.012;

const surfaces = new Map();

/** Water, land and parts can be shown separately. */
function isShown(place, { showWater, showLand, showPlaceParts }) {
  const { isWater, isBody } = PLACE_TYPES[place.type];
  return (isWater ? showWater : showLand) && (isBody || showPlaceParts);
}

/** The type that decides the color of a place: its own, or that of its body while parts are not shown. */
function getShownType(place, { showPlaceParts }) {
  return PLACE_TYPES[showPlaceParts ? place.type : getPlacePath(place).at(-1).type];
}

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
  // The densities are rounded, which would show where they hardly change.
  return buildSurface({ ...box, values: smoothBox(box.values, box.size, 1) }, 0, 6);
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

/** Colors every point of a skin by the places around it, so that one part passes softly into the next. */
function getTints({ positions }, filters) {
  const { numbers, places, size } = getPlaceMap();
  // Volumes inside are drawn on their own. The skin around them belongs to the place they are a part of.
  const colors = places.map(place => {
    const type = getShownType(PLACE_TYPES[place.type].isCore ? getPlacePath(place)[1] : place, filters);
    const { r, g, b } = hexToUnitRgb(type.color);
    return [r, g, b, type.strength ?? 1];
  });
  const tints = new Float32Array(positions.length / 3 * 4);
  for (let point = 0; point < positions.length / 3; point += 1) {
    const [x, y, z] = [positions[point * 3], positions[point * 3 + 1], positions[point * 3 + 2]];
    let sum = 0;
    for (let i = Math.max(0, Math.floor(x) - 1); i <= Math.min(size - 1, Math.floor(x) + 2); i += 1) {
      for (let j = Math.max(0, Math.floor(y) - 1); j <= Math.min(size - 1, Math.floor(y) + 2); j += 1) {
        for (let k = Math.max(0, Math.floor(z) - 1); k <= Math.min(size - 1, Math.floor(z) + 2); k += 1) {
          const color = colors[numbers[(i * size + j) * size + k] - 1];
          if (!color) continue;
          const weight = Math.exp(-((x - i) ** 2 + (y - j) ** 2 + (z - k) ** 2));
          sum += weight;
          for (let channel = 0; channel < 4; channel += 1) tints[point * 4 + channel] += color[channel] * weight;
        }
      }
    }
    for (let channel = 0; channel < 4 && sum; channel += 1) tints[point * 4 + channel] /= sum;
  }
  return tints;
}

/** Bodies with their skins, and the volumes inside of them. */
export function buildPlaceVolumes(filters) {
  const grid = getPlaceMap();
  const origin = getViewpointPosition();
  const group = new THREE.Group();
  grid.places.filter(place => isShown(place, filters)).forEach(place => {
    const { isBody, isCore, color } = PLACE_TYPES[place.type];
    if (!isBody && !isCore) return;
    const surface = getSurface(place);
    group.add(createVolumeMesh(surface, isBody
      ? { tints: getTints(surface, filters), grid, origin, look: SKIN_LOOK }
      : { color, grid, origin, look: CORE_LOOK }));
  });
  return group;
}

export function getSelectedPlace({ selectedPlace }) {
  return getPlaceMap()?.places.find(({ name }) => name === selectedPlace) ?? null;
}

/** The selected place as a volume of its own. */
export function buildSelectedPlace(place) {
  const surface = getSurface(place);
  const { color, isBody } = PLACE_TYPES[place.type];
  return createVolumeMesh(surface, {
    ...(isBody ? { tints: getTints(surface, { showPlaceParts: true }) } : { color }),
    grid: getPlaceMap(),
    origin: getViewpointPosition(),
    look: SELECTED_LOOK
  });
}

export function paintPlaces(skyOverlay, filters) {
  const selected = getSelectedPlace(filters);
  const chosen = selected && getPlaceNumbers(selected);
  const bodies = getPlaceMap().places
    .filter(place => isShown(getPlacePath(place).at(-1), filters))
    .map(place => ({
      number: place.number,
      color: getShownType(place, filters).color,
      strength: chosen && !chosen.has(place.number) ? BACKGROUND : 1
    }));
  paintBodies(skyOverlay, getPlaceMap(), bodies, SKY_ALPHA * filters.placeOpacity * (chosen ? 1.6 : 1), filters);
}

/** How much of what one sees in the direction of a point is one of the places with these numbers, from 0 to 1. */
function getSeenShare(numbers, [x, y, z], filters) {
  const origin = getViewpointPosition();
  const length = Math.hypot(x - origin.x, y - origin.y, z - origin.z) || 1;
  const direction = { x: (x - origin.x) / length, y: (y - origin.y) / length, z: (z - origin.z) / length };
  let seen = 0;
  const covered = lookThrough(getPlaceMap(), origin, direction, { ...getReach(getPlaceMap(), filters), density: SKY_ALPHA }, (number, share) => {
    if (numbers.has(number)) seen += share;
  });
  return covered ? seen / covered : 0;
}

/** Names of bodies in large capitals, of their large parts smaller, and of narrow and inner ones in plain letters. */
function getLabelStyle({ type, name }) {
  const { isBody, isCore, strength } = PLACE_TYPES[type];
  if (isBody) return { ...TEXT_STYLES.body, text: name.toUpperCase() };
  return { ...(isCore || strength ? TEXT_STYLES.landmark : TEXT_STYLES.place), text: name };
}

export function getPlaceLabels(projection, filters) {
  const selected = getSelectedPlace(filters);
  const chosen = selected && getPlaceNumbers(selected);
  return getPlaceMap().places.filter(place => isShown(place, filters)).flatMap(place => {
    const { name, type, anchors, number } = place;
    let points = anchors;
    if (projection.isSky) {
      // On the sky regions lie behind each other. A name goes where its region is what one mostly sees.
      const numbers = getPlaceNumbers(place);
      points = anchors
        .map(anchor => ({ anchor, share: getSeenShare(numbers, anchor, filters) }))
        .sort((left, right) => right.share - left.share)
        .map(({ anchor }) => anchor);
    }
    const places = toMapPoints(projection, points, filters);
    if (!places.length) return [];
    const style = getLabelStyle(place);
    return [{
      ...style,
      ...places[0],
      places,
      centered: true,
      place: name,
      alpha: style.alpha * (chosen && !chosen.has(number) ? BACKGROUND_TEXT : 1),
      key: `place ${name}`,
      color: getTextColor(PLACE_TYPES[type].color)
    }];
  });
}

/** The colors on the maps, for the legend. */
export function getPlaceLegend(filters) {
  const types = new Set((getPlaceMap()?.places ?? []).filter(place => isShown(place, filters)).map(({ type }) => type));
  if (filters.showPlaceParts && types.has('highlands')) types.delete('continent');
  return Object.entries(PLACE_TYPES).filter(([type]) => types.has(type)).map(([, { color, label }]) => ({ color, label }));
}
