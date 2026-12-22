/**
 * @file The names of the seas and continents. They run across what one sees of each place, see areaText.js. This
 * file says how they look, and which place lies under a point of the screen.
 */
import { createRays, createSkyRays } from '../../render/engine/rays.js';
import { AREA_STYLES } from '../../render/mapStyle.js';
import { getCellIndex } from '../../shared/volumeGrid.js';
import { PLACE_TYPES, getLandscapeKey, getPlaceMap, getPlaceNumbers, isBody } from './placeData.js';
import { SMALL_SHARE, getBodySkin, getCut, getPartOnSkin, getPlaceOnSky, getSelectedPlace, getView, isShown, lookAround, lookAtSelected } from './placeLayer.js';

const NAME_COLORS = Object.freeze({ sea: '#d3e6fb', shelf: '#e2f3fd', coast: '#fbf1da', land: '#f6efd8' });
/** Strength of names while another place is selected. */
const BACKGROUND_TEXT = 0.35;
/** Cells between two points at which a place is looked for: roughly, and where it matters. */
const STEP = 0.7;
const EXACT_STEP = 0.2;
/** Distance of names from the skin below them, in cells. */
const LIFT = 0.18;
/** Skins seen from the side are less steep than this to the line of sight (as a cosine). */
const MIN_STEEPNESS = 0.25;
/** Names keep away from the edge of the globe, where they would be seen at a very flat angle. */
const MIN_FACING = 0.3;

/** Ways to break a name into up to three rows that are about equally long. */
export function getRows(name) {
  const words = name.split(' ');
  const join = (from, to) => words.slice(from, to).join(' ');
  const pairs = words.slice(1).map((_, index) => [join(0, index + 1), join(index + 1)]);
  const getLength = rows => Math.max(...rows.map(row => row.length));
  return [
    [name],
    ...pairs.sort((left, right) => getLength(left) - getLength(right)).slice(0, 1),
    ...(words.length === 3 ? [words] : [])
  ];
}

function getStyle(place) {
  const { type, share } = place;
  const { isCore, isNarrow } = PLACE_TYPES[type];
  if (isBody(place)) return share > SMALL_SHARE ? AREA_STYLES.body : AREA_STYLES.part;
  return isCore || isNarrow ? AREA_STYLES.small : AREA_STYLES.part;
}

/** The part of a body that has no other name, with what lies deep inside of it. */
const getOpenNumbers = body => new Set(getPlaceMap().places
  .filter(place => place === body || (place.parent === body.name && PLACE_TYPES[place.type].isCore))
  .map(({ number }) => number));

/** @returns {Object[]} The names of all shown places for AreaText.setAreas(). */
export function getPlaceAreas(filters) {
  const map = getPlaceMap();
  const selected = getSelectedPlace(filters);
  const chosen = selected && getPlaceNumbers(selected);
  // Small places have only one spot for their name. Larger ones have room to bend around it.
  const getOrder = place => {
    const { number, type, share } = place;
    const { isCore, isNarrow } = PLACE_TYPES[type];
    if (number === selected?.number) return 0;
    if (isBody(place)) return share > SMALL_SHARE ? 3 : 1;
    return isCore || isNarrow ? 2 : 4;
  };
  return map.places.filter(place => isShown(place, filters)).sort((left, right) => getOrder(left) - getOrder(right) || right.share - left.share).map(place => {
    const { zone } = PLACE_TYPES[place.type];
    const hasParts = isBody(place) && map.places.some(({ parent }) => parent === place.name);
    const style = getStyle(place);
    const text = style.isUpperCase ? place.name.toUpperCase() : place.name;
    return {
      ...style,
      key: place.name,
      frame: getLandscapeKey(),
      numbers: getPlaceNumbers(place),
      // An ocean is named where it is open, a continent across its parts.
      openNumbers: hasParts && map.numbers.includes(place.number) ? getOpenNumbers(place) : null,
      rows: getRows(text),
      isRepeated: !hasParts,
      isInside: place === selected,
      color: NAME_COLORS[zone],
      alpha: chosen && !chosen.has(place.number) ? BACKGROUND_TEXT : 1
    };
  });
}

/** Looks at the 3D map. With an area only that place is seen, through everything in front of it. */
function createSpaceCast(filters, camera, width, height, area) {
  const map = getPlaceMap();
  const { cellSize } = map;
  const { from, to } = getView(filters);
  const cut = getCut(filters);
  const ray = {};
  const setRay = createRays(camera, width, height, ray);
  const isSeen = map.places.map(place => (area ? area.numbers.has(place.number) : isShown(place, filters)));
  let cell = -1;
  /** Number of the place at a distance along the ray, or 0. Its cell is kept in `cell`. */
  const getNumber = distance => {
    if (distance < from || distance > 1e6) return 0;
    const [x, y, z] = [ray.x + ray.right * distance, ray.y + ray.up * distance, ray.z + ray.back * distance];
    const gap = Math.sqrt(x * x + y * y + z * z);
    if (gap < from || gap > to || y > cut) return 0;
    cell = getCellIndex(map, x, y, z);
    const number = cell < 0 ? 0 : map.numbers[cell];
    return number && isSeen[number - 1] ? number : 0;
  };
  const cast = (left, top, out, isExact) => {
    setRay(left, top);
    Object.assign(out, { number: 0, layer: 0, distance: 0, isBack: false });
    // The part of the ray inside of the map.
    const { x, y, z } = ray;
    const along = -(x * ray.right + y * ray.up + z * ray.back);
    const reach = map.mapRadius ** 2 - (x * x + y * y + z * z - along * along);
    if (reach <= 0) return;
    let start = Math.max(0, along - Math.sqrt(reach));
    const end = along + Math.sqrt(reach);
    // From above, one looks onto the face of the cut first.
    const toCut = ray.up < 0 && y > cut ? (y - cut) / -ray.up + 1e-3 : 0;
    if (toCut > start) {
      if (toCut > end) return;
      const number = getNumber(toCut);
      if (number) {
        out.number = number;
        out.layer = 1;
        if (isExact) {
          out.point = [ray.x + ray.right * toCut, ray.y + ray.up * toCut + LIFT / 2 * cellSize, ray.z + ray.back * toCut];
          out.normal = [0, 1, 0];
        }
        return;
      }
      start = toCut;
    }
    const step = (isExact ? EXACT_STEP : STEP) * cellSize;
    let distance = start + step / 2;
    let number = 0;
    while (distance < end && !(number = getNumber(distance))) distance += step;
    if (!number) return;
    out.number = area ? number : getPartOnSkin(cell, filters);
    out.distance = distance;
    if (!isExact) return;
    const hit = [ray.x + ray.right * distance, ray.y + ray.up * distance, ray.z + ray.back * distance];
    const place = area ? map.places.find(({ name }) => name === area.key) : map.places[map.places[number - 1].body - 1];
    const { skin } = area ? getBodySkin(place, null) : getBodySkin(place, filters);
    const getSteepness = normal => -(normal[0] * ray.right + normal[1] * ray.up + normal[2] * ray.back);
    let ground = skin.project(hit, skin.getNormal(hit), 2) ?? { point: hit, normal: [-ray.right, -ray.up, -ray.back] };
    // The skin lies a little deeper than the cells. Going there straight would lead away from this point of the screen.
    for (let round = 0; round < 2; round += 1) {
      const { point, normal } = ground;
      const steepness = getSteepness(normal);
      if (steepness < MIN_STEEPNESS) break;
      const way = ((hit[0] - point[0]) * normal[0] + (hit[1] - point[1]) * normal[1] + (hit[2] - point[2]) * normal[2]) / steepness;
      [ray.right, ray.up, ray.back].forEach((value, axis) => { hit[axis] += value * way; });
      ground = skin.project(hit, normal, 2) ?? ground;
    }
    out.point = ground.point.map((value, axis) => value + ground.normal[axis] * LIFT * cellSize);
    out.normal = ground.normal;
    // Thin parts have another side close by. A volume that is lit up shines through, so there it does not matter.
    out.isBack = !area && getSteepness(ground.normal) < 0;
  };
  // Surfaces are as rough as its cells are wide.
  return Object.assign(cast, { unit: cellSize });
}

/** Looks at a sky map. With an area only that place is seen, wherever it is lit up. */
function createSkyCast(projection, filters, camera, width, height, area) {
  const { seen, grid } = area ? lookAtSelected(filters) : lookAround(filters);
  const look = createSkyRays(projection, camera, width, height);
  return (left, top, out, isExact) => {
    Object.assign(out, { number: 0, layer: 0, distance: 0 });
    const hit = look(left, top);
    if (!hit || hit.steepness < MIN_FACING) return;
    const { longitude, latitude, point, normal } = hit;
    const column = Math.floor(longitude / (2 * Math.PI) * grid.columns) % grid.columns;
    const row = Math.max(0, Math.min(grid.rows - 1, Math.floor((0.5 - latitude / Math.PI) * grid.rows)));
    out.number = seen[row * grid.columns + column];
    if (!isExact) return;
    if (!area) out.number = getPlaceOnSky(filters, { longitude, latitude });
    out.point = [point.x, point.y, point.z];
    out.normal = normal;
  };
}

/** Creates the function that AreaText.setAreas() needs to see which place is where. */
export const createPlaceCast = (projection, filters) => (camera, width, height, area) => (
  projection.isSky
    ? createSkyCast(projection, filters, camera, width, height, area)
    : createSpaceCast(filters, camera, width, height, area)
);

/** Creates a function that finds the name of the place at a point of the page, or null for ordinary space. */
export function createPlaceFinder(projection, filters) {
  const createCast = createPlaceCast(projection, filters);
  const out = {};
  return (view, clientX, clientY) => {
    const { left, top, width, height } = view.canvas.getBoundingClientRect();
    createCast(view.camera, width, height)(clientX - left, clientY - top, out, true);
    return getPlaceMap().places[out.number - 1]?.name ?? null;
  };
}
