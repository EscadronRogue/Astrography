/**
 * @file The names of the seas and continents. In the 3D map they are written on the bodies, on the sky maps
 * they stand where one mostly sees a place. They are part of the background and keep no other text away.
 */
import { TEXT_STYLES } from '../../render/mapStyle.js';
import { getViewpointPosition } from '../../shared/viewpoint.js';
import { getBodyNumber } from '../../shared/volumeGrid.js';
import { PLACE_TYPES, getPlaceMap, getPlaceNumbers } from './placeData.js';
import { SMALL_SHARE, createPointFilter, getBodySkin, getCut, getSelectedPlace, isShown, lookAround, lookAtCut } from './placeLayer.js';
import { placeNames } from './placeNames.js';

const WATER_NAME = '#cfe4fb';
const LAND_NAME = '#f4ecd2';
const BACKGROUND_TEXT = 0.35;
/** Light-years of a body in front of a name on a skin at which it counts as hidden. */
const MAX_COVER = 0.8;
/** Heights of letters on the bodies in light-years, best first. */
const LETTER_SIZES = Object.freeze({
  body: Object.freeze([1.5, 1.3, 1.1, 0.95]),
  part: Object.freeze([1.15, 1, 0.85, 0.72]),
  islet: Object.freeze([1, 0.85, 0.72, 0.62]),
  small: Object.freeze([0.85, 0.75])
});
/** Fields of the picture of the sky from the border to the middle, below which a name does not fit into a place. */
const NARROW_DEPTH = 5;
/** Strength of names on the bodies. */
const SKIN_ALPHA = 0.8;
/** Light-years between the face of a cut and the names on it. */
const FACE_GAP = 0.1;

/** Light-years between points on the way to the viewer. */
const RAY_STEP = 0.4;

/** Names where bodies are cut open, with their points in space. */
function getCutNames(filters) {
  const { seen, grid, getPoint } = lookAtCut(filters);
  return placeNames(seen, { ...grid, apart: 4 }).map(({ fields, ...name }) => ({
    ...name, points: fields.map(index => getPoint(index % grid.columns, Math.floor(index / grid.columns)))
  }));
}

/** Names on the sky, with their directions. */
function getSkyNames(filters) {
  const picture = lookAround(filters);
  const { seen, grid, getDirection } = picture;
  // Near the poles the flat map is stretched, which would make places there look large.
  picture.names ??= placeNames(seen, { ...grid, apart: 11, margin: 4 }).map(({ fields, depth, ...name }) => {
    const spots = fields.map(index => [index % grid.columns + 0.5, Math.floor(index / grid.columns) + 0.5]);
    const [[column, row]] = spots;
    // Names of narrow places may also stand below or above them.
    const beside = depth < NARROW_DEPTH ? [1, -1].map(side => [column, row + side * (depth + 1.5)]) : [];
    return { ...name, directions: [...spots, ...beside].map(spot => getDirection(...spot)) };
  });
  return picture.names;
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
    if (number && !except?.has(number) && isShown(map.places[number - 1], filters)) thickness += RAY_STEP;
  }
  return thickness;
}

const getBackgroundAlpha = (place, selected) => (selected && !getPlaceNumbers(selected).has(place.number) ? BACKGROUND_TEXT : 1);

/** @returns {Object[]} The names of all places that can be seen on this map. */
export function getPlaceLabels(projection, filters) {
  const selected = getSelectedPlace(filters);
  return projection.isSky ? getSkyLabels(projection, filters, selected) : getSpaceLabels(filters, selected);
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
      isBackground: true,
      mayBeCovered: !PLACE_TYPES[place.type].isNarrow && !(PLACE_TYPES[place.type].isBody && place.share <= SMALL_SHARE),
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
function getSpaceLabels(filters, selected) {
  const map = getPlaceMap();
  const origin = getViewpointPosition();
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
  const isIn = createPointFilter(filters);
  const accepts = ([x, y, z]) => isIn([x, y + 0.5, z]);
  const onSkin = map.places
    .filter(place => isShown(place, filters) && !cutNames.some(name => name.place === place))
    // What lies deep inside of a body cannot be seen from outside, unless it is selected.
    .filter(place => !PLACE_TYPES[place.type].isCore || place === selected)
    .map(place => ({
      ...getLabel(place),
      skin: getBodySkin(place === selected ? place : map.places[place.body - 1]).skin,
      // An ocean is named where it is open, a continent over its parts.
      own: place !== selected && map.numbers.includes(place.number) ? new Set([place.number]) : getPlaceNumbers(place),
      canOverflow: PLACE_TYPES[place.type].isNarrow ?? false,
      canStandBeside: place === selected || (PLACE_TYPES[place.type].isBody && place.share <= SMALL_SHARE),
      accepts,
      // All others are only a shadow around the selected one. Its name comes first and can be read through them.
      ...(place === selected ? { rank: -1, isInside: true, isHidden: () => false, key: `selected ${place.name}` } : {})
    }));
  return [...onFace, ...onSkin];
}
