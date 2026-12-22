/**
 * @file The names of the seas and continents. In the 3D map they are written on the bodies, on the sky maps
 * they stand where one mostly sees a place. Text of other things steps back behind the bodies.
 */
import { TEXT_STYLES } from '../../render/mapStyle.js';
import { equatorialToCartesian } from '../../shared/celestialFrame.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { getBodyNumber } from '../../shared/volumeGrid.js';
import { toMapPoints } from '../overlays/bodyLayer.js';
import { PLACE_TYPES, getPlaceMap, getPlaceNumbers } from './placeData.js';
import { SMALL_SHARE, getBodySkin, getCut, getSelectedPlace, getView, isShown } from './placeLayer.js';
import { placeNames } from './placeNames.js';
import { getPlaceInDirection } from './placeRelief.js';

const WATER_NAME = '#cfe4fb';
const LAND_NAME = '#f4ecd2';
const BACKGROUND_TEXT = 0.35;
/** Directions in which it is looked up which place is there, for the names. */
const SKY_COLUMNS = 144;
const SKY_ROWS = 72;
/** Light-years of a body in front of names from which they begin to fade, and at which they are gone. */
const STAR_COVER = Object.freeze([1.5, 4]);
/** Light-years of a body in front of a name on a skin at which it counts as hidden. */
const MAX_COVER = 0.8;
/** Heights of letters on the bodies in light-years, best first. */
const LETTER_SIZES = Object.freeze({
  body: Object.freeze([1.5, 1.3, 1.1, 0.95]),
  part: Object.freeze([1.15, 1, 0.85, 0.72]),
  islet: Object.freeze([1, 0.85, 0.72, 0.62]),
  small: Object.freeze([0.85, 0.75])
});
/** Strength of names on the bodies. */
const SKIN_ALPHA = 0.8;
/** Light-years between the face of a cut and the names on it. */
const FACE_GAP = 0.1;

/** Light-years between points on the way to the viewer. */
const RAY_STEP = 0.4;
/** Light-years from the cut up to which stars are named at full strength, and at all. */
const NEAR_CUT = Object.freeze({ full: 2.5, end: 6 });

/** The last result of getSkyNames(). */
let skyNames = null;

/** Names where bodies are cut open, with their points in space. */
function getCutNames({ placeHeight, placeView, minDistance, maxDistance }) {
  const map = getPlaceMap();
  const { cellSize, mapRadius } = map;
  const origin = getViewpointPosition();
  const columns = 2 * mapRadius / cellSize + 1;
  const getPoint = index => [
    index % columns * cellSize - mapRadius, placeHeight, Math.floor(index / columns) * cellSize - mapRadius
  ];
  const seen = Uint8Array.from({ length: columns * columns }, (_, index) => {
    const [x, y, z] = getPoint(index);
    const distance = Math.hypot(x - origin.x, y - origin.y, z - origin.z);
    const number = distance >= minDistance && distance <= maxDistance ? getBodyNumber(map, x, y, z) : 0;
    return isShown(map.places[number - 1], placeView) ? number : 0;
  });
  return placeNames(seen, { columns, rows: columns, wraps: false, apart: 4 })
    .map(({ fields, ...name }) => ({ ...name, points: fields.map(getPoint) }));
}

/** Names on the sky, with their directions. */
function getSkyNames(filters) {
  const view = getView(filters);
  const { origin, from, to } = view;
  // Both sky maps ask for the same, and again for every change that has nothing to do with it.
  const key = [origin.x, origin.y, origin.z, from, to].join();
  if (skyNames?.key === key) return skyNames.names;
  const getDirection = index => ({
    ra: (index % SKY_COLUMNS + 0.5) / SKY_COLUMNS * 2 * Math.PI,
    dec: (0.5 - (Math.floor(index / SKY_COLUMNS) + 0.5) / SKY_ROWS) * Math.PI
  });
  const seen = Uint8Array.from({ length: SKY_COLUMNS * SKY_ROWS }, (_, index) => {
    const { ra, dec } = getDirection(index);
    return getPlaceInDirection(view, equatorialToCartesian(ra, dec));
  });
  // Near the poles the flat map is stretched, which would make places there look large.
  const names = placeNames(seen, { columns: SKY_COLUMNS, rows: SKY_ROWS, wraps: true, apart: 14, margin: 4 })
    .map(({ fields, ...name }) => ({ ...name, directions: fields.map(getDirection) }));
  skyNames = { key, names };
  return names;
}

/**
 * Names of bodies in large capitals, of their large parts smaller, and of narrow and inner ones in plain letters.
 * Those with the least room come first (`rank`).
 */
function getLabelStyle({ type, name, share }) {
  const { isBody, isCore, isWater, isNarrow } = PLACE_TYPES[type];
  const color = isWater ? WATER_NAME : LAND_NAME;
  if (isBody && share > SMALL_SHARE) return { ...TEXT_STYLES.body, rank: 2, color, text: name.toUpperCase() };
  const isSmall = isCore || isNarrow;
  return { ...(isSmall ? TEXT_STYLES.landmark : TEXT_STYLES.place), rank: isSmall ? 0 : 1, color, text: name };
}

/**
 * Light-years of the shown bodies in front of a point of the 3D map, as seen by the viewer, apart from places
 * with a number in `except`.
 */
function getThickness({ x, y, z }, viewer, filters, except = null) {
  const map = getPlaceMap();
  const origin = getViewpointPosition();
  const cut = getCut(filters);
  const [right, up, back] = [viewer.x - x, viewer.y - y, viewer.z - z];
  const reach = Math.sqrt(right * right + up * up + back * back);
  const count = Math.min(reach, 2 * map.radius) / RAY_STEP;
  let thickness = 0;
  for (let index = 1; index < count; index += 1) {
    const share = index * RAY_STEP / reach;
    const height = y + up * share + origin.y;
    if (height > cut) continue;
    const number = getBodyNumber(map, x + right * share + origin.x, height, z + back * share + origin.z);
    if (number && !except?.has(number) && isShown(map.places[number - 1], filters.placeView)) thickness += RAY_STEP;
  }
  return thickness;
}

const toCover = (thickness, [from, to]) => Math.max(0, Math.min(1, (thickness - from) / (to - from)));

/** Text behind or inside of a sea or continent disappears, as the stars there almost do. */
export const hideCovered = (labels, filters) => labels.map(label => ({
  ...label, getCover: (point, viewer) => toCover(getThickness(point, viewer, filters), STAR_COVER)
}));

const getBackgroundAlpha = (place, selected) => (selected && !getPlaceNumbers(selected).has(place.number) ? BACKGROUND_TEXT : 1);

/** @returns {Object[]} The names of all places that can be seen on this map. */
export function getPlaceLabels(projection, filters) {
  const selected = getSelectedPlace(filters);
  return projection.isSky ? getSkyLabels(projection, filters, selected) : getSpaceLabels(projection, filters, selected);
}

function getSkyLabels(projection, filters, selected) {
  return getSkyNames(filters).map(({ place, directions, isRepeated }, index) => {
    const style = isRepeated ? { ...getLabelStyle(place), ...TEXT_STYLES.landmark, rank: 1, text: place.name } : getLabelStyle(place);
    const points = directions.map(({ ra, dec }) => projection.toScene(projection.getSkyPoint(ra, dec))).map(({ x, y, z }) => ({ x, y, z }));
    return {
      ...style,
      ...points[0],
      places: points,
      centered: true,
      place: place.name,
      alpha: style.alpha * getBackgroundAlpha(place, selected),
      key: `place ${place.name}${isRepeated ? ` ${index}` : ''}`
    };
  });
}

/** Ways to break a name into up to three rows that are about equally long. */
function getRows(name) {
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

/** In the 3D map names are written on the skin of the bodies, or on the face where they are cut open. */
function getSpaceLabels(projection, filters, selected) {
  const { minDistance, maxDistance, placeView } = filters;
  const map = getPlaceMap();
  const origin = getViewpointPosition();
  const cut = getCut(filters);
  const getLabel = place => {
    const style = getLabelStyle(place);
    const { isBody, isCore, isNarrow } = PLACE_TYPES[place.type];
    const own = getPlaceNumbers(place);
    const kind = isBody ? (place.share > SMALL_SHARE ? 'body' : 'islet') : isCore || isNarrow ? 'small' : 'part';
    return {
      ...style,
      // Bodies choose first where their name stands.
      rank: { body: 0, islet: 1, part: 2, small: 3 }[kind],
      rows: getRows(style.text),
      sizes: LETTER_SIZES[kind],
      origin,
      isOn: ([x, y, z]) => own.has(getBodyNumber(map, x, y - FACE_GAP, z)),
      isHidden: (point, viewer, isBeside) => getThickness(point, viewer, filters, isBeside ? own : null) > MAX_COVER,
      alpha: SKIN_ALPHA * getBackgroundAlpha(place, selected),
      place: place.name,
      key: `place ${place.name}`
    };
  };
  const cutNames = filters.cutPlaces ? getCutNames(filters) : [];
  const onFace = cutNames.map(({ place, points, isRepeated }, index) => ({
    ...getLabel(place),
    flat: points.map(([x, y, z]) => [x, y + FACE_GAP, z]),
    ...(PLACE_TYPES[place.type].isNarrow ? { flatRows: getRows(place.name)[1] } : {}),
    ...(isRepeated ? { sizes: LETTER_SIZES.small, key: `place ${place.name} ${index}` } : {})
  }));
  const accepts = ([x, y, z]) => {
    const distance = Math.hypot(x - origin.x, y - origin.y, z - origin.z);
    return y < cut - 0.5 && distance >= minDistance && distance <= maxDistance;
  };
  const onSkin = map.places
    .filter(place => isShown(place, placeView) && !PLACE_TYPES[place.type].isCore && !cutNames.some(name => name.place === place))
    .map(place => ({
      ...getLabel(place),
      skin: getBodySkin(map.places[place.body - 1]).skin,
      // An ocean is named where it is open, a continent over its parts.
      own: map.numbers.includes(place.number) ? new Set([place.number]) : getPlaceNumbers(place),
      canOverflow: PLACE_TYPES[place.type].isNarrow ?? false,
      canStandBeside: PLACE_TYPES[place.type].isBody && place.share <= SMALL_SHARE,
      accepts
    }));
  // What lies deep inside of a body has no skin of its own that could be seen.
  const inside = selected && PLACE_TYPES[selected.type].isCore && !cutNames.some(({ place }) => place === selected)
    ? toMapPoints(projection, selected.anchors, filters).slice(0, 1).map(point => ({
      ...getLabelStyle(selected), ...point, centered: true, place: selected.name, key: `place ${selected.name}`
    }))
    : [];
  return [...onFace, ...onSkin, ...inside];
}

/** Only names of stars near the cut, so one can see what lies there. */
export function getNamesNearCut(names, { placeHeight }) {
  return names.flatMap(name => {
    const gap = Math.abs((name.star.helioPosition?.y ?? 0) - placeHeight);
    if (gap >= NEAR_CUT.end) return [];
    const share = Math.max(0, (gap - NEAR_CUT.full) / (NEAR_CUT.end - NEAR_CUT.full));
    return [{ ...name, alpha: name.alpha * (1 - 0.6 * share) }];
  });
}
