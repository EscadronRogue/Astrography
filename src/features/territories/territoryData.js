/**
 * @file The star systems, the space around each of them, and the colors that tell neighbors apart.
 */
import { getKnownDensity } from '../../shared/knownDensity.js';
import { getStarSystemName } from '../../shared/starUtils.js';
import { getViewpointPosition, getViewpointStarId } from '../../shared/viewpoint.js';
import { buildCell, getSystems } from './territoryModel.js';

/** Light-years from the Sun within which it is known how many stars there are, so that space can be compared. */
const KNOWN_DISTANCE = 30;
/** Colors of a political map: far apart in hue, and muted enough to lie behind stars and names. */
export const POLITICAL_COLORS = Object.freeze([
  '#4d6f97', '#99634d', '#5a805a', '#8f7f47', '#77638f', '#45807f', '#935d77', '#6f7a88', '#7e9152', '#7a6352'
]);

let systems = null;
let coloring = { key: null, colors: new Map() };
const cells = new Map();

/** Tells which stars there are. All of them count. */
export function setTerritoryStars(stars) {
  const list = getSystems(stars);
  systems = { list, byName: new Map(list.map(system => [system.name, system])) };
  coloring = { key: null, colors: new Map() };
  cells.clear();
}

export const getAllSystems = () => systems?.list ?? [];
export const getSystemByName = name => systems?.byName.get(name) ?? null;
/** The system that a star belongs to, or null. */
export const getSystemOf = star => (star ? getSystemByName(getStarSystemName(star)) : null);

export function getCell(system) {
  if (!cells.has(system)) {
    const cell = buildCell(system, systems.list);
    const distance = Math.hypot(...system.position);
    /** How many times as much space as the average it has, as far as enough stars are known. */
    cell.size = distance <= KNOWN_DISTANCE ? cell.volume * getKnownDensity(distance) : null;
    cells.set(system, cell);
  }
  return cells.get(system);
}

/** Systems whose space touches that of another one. */
export const getNeighbors = system => getCell(system).faces.map(({ other }) => other).filter(Boolean);

/** The cell of the system that a star belongs to, or null if there is none. */
export function getTerritory(star) {
  const system = getSystemOf(star);
  return system ? getCell(system) : null;
}

export const formatVolume = volume => `${Math.round(volume).toLocaleString('en-US')} cubic LY`;

/** "412 cubic LY, 1.3 times the average", or null. */
export function describeTerritory(star) {
  const cell = getTerritory(star);
  return cell && `${formatVolume(cell.volume)}${cell.size ? `, ${cell.size.toFixed(1)} times the average` : ''}`;
}

export function getDistanceFromViewpoint({ position }) {
  const { x, y, z } = getViewpointPosition();
  return Math.hypot(position[0] - x, position[1] - y, position[2] - z);
}

/** All systems between two distances from the viewpoint, the nearest first. */
export const getSystemsWithin = (from, to) => getAllSystems()
  .map(system => ({ system, distance: getDistanceFromViewpoint(system) }))
  .filter(({ distance }) => distance >= from && distance <= to)
  .sort((left, right) => left.distance - right.distance)
  .map(({ system }) => system);

/**
 * One of the POLITICAL_COLORS for every given system, never the same for two that touch. The nearest ones choose
 * first, so nothing changes its color when more of them are shown.
 */
export function getPoliticalColors(shown) {
  const key = getViewpointStarId();
  if (coloring.key !== key) coloring = { key, colors: new Map() };
  const { colors } = coloring;
  const uses = POLITICAL_COLORS.map(color => [...colors.values()].filter(other => other === color).length);
  const isNearer = distance => other => getDistanceFromViewpoint(other) < distance;
  // Those between the viewpoint and the farthest one count, also if they are not shown themselves.
  const farthest = Math.max(0, ...shown.map(getDistanceFromViewpoint));
  if (shown.some(system => !colors.has(system))) {
    getSystemsWithin(0, farthest).filter(system => !colors.has(system)).forEach(system => {
      const distance = getDistanceFromViewpoint(system);
      const taken = new Set(getNeighbors(system).filter(isNearer(distance)).map(other => colors.get(other)));
      const [best] = POLITICAL_COLORS.map((_, index) => index)
        .sort((left, right) => taken.has(POLITICAL_COLORS[left]) - taken.has(POLITICAL_COLORS[right]) || uses[left] - uses[right]);
      uses[best] += 1;
      colors.set(system, POLITICAL_COLORS[best]);
    });
  }
  return colors;
}
