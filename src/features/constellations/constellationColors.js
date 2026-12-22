/**
 * @file One color per constellation, shared by the star color mode and the
 * globe/map overlays. Neighbouring constellations never share a color.
 */
import { getConstellationBoundaries, getConstellationFullNames } from './constellationDataService.js';

const PALETTE = [
  '#e4574f', '#4f9be0', '#62bd5f', '#b26cc4', '#ff9440',
  '#f2e85c', '#c0764a', '#f79ccb', '#66c2a5', '#fc8d62',
  '#8da0cb', '#e78ac3', '#a6d854', '#ffd92f', '#e5c494',
  '#b9c0cc', '#2fb58c', '#e07a2d', '#9088d4', '#ea4f9f'
];

let cache = { source: null, byKey: {}, byName: new Map() };

function buildNeighborMap(boundaries) {
  const neighbors = new Map();
  const link = (from, to) => {
    if (!neighbors.has(from)) neighbors.set(from, new Set());
    if (to && to !== from) neighbors.get(from).add(to);
  };
  boundaries.forEach(({ const1, const2 }) => {
    const a = getColorKey(const1);
    const b = getColorKey(const2);
    if (a) link(a, b);
    if (b) link(b, a);
  });
  return neighbors;
}

/** Both halves of Serpens are one constellation and share a color. */
function getColorKey(abbreviation) {
  const key = String(abbreviation ?? '').toUpperCase();
  return key.startsWith('SER') ? 'SER' : key;
}

function getColors() {
  const boundaries = getConstellationBoundaries();
  if (cache.source === boundaries) return cache;

  const neighbors = buildNeighborMap(boundaries);
  const byKey = {};
  // Busiest constellations first, each taking the first color its neighbours do not use.
  [...neighbors.keys()]
    .sort((a, b) => neighbors.get(b).size - neighbors.get(a).size || a.localeCompare(b))
    .forEach(key => {
      const used = new Set([...neighbors.get(key)].map(neighbor => byKey[neighbor]));
      byKey[key] = PALETTE.find(color => !used.has(color)) ?? PALETTE[0];
    });

  const byName = new Map();
  Object.entries(getConstellationFullNames()).forEach(([abbreviation, name]) => {
    const color = byKey[getColorKey(abbreviation)];
    if (color) byName.set(name.replace(/ (Caput|Cauda)$/, ''), color);
  });

  cache = { source: boundaries, byKey, byName };
  return cache;
}

/** Color for a boundary-file abbreviation such as "ORI". */
export function getConstellationColor(abbreviation) {
  return getColors().byKey[getColorKey(abbreviation)] ?? null;
}

/** Color for a full name such as "Orion". */
export function getConstellationColorByName(name) {
  return getColors().byName.get(String(name ?? '')) ?? null;
}
