/**
 * @file Regions: the space of a single star, or the joined space of all stars of an empire. This file says which ones
 * are shown, and finds their faces and borders.
 */
import { getViewpointPosition, getViewpointStarId } from '../../shared/viewpoint.js';
import { getCell, getNeighbors, getPoliticalColors, getSystemByName, getSystemOf, getSystemsWithin } from './territoryData.js';
import { shrinkCell } from './territoryModel.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

let last = null;

/** Whether anything is shown that belongs to stars, so that clicks select it. */
export const areTerritoriesShown = ({ showTerritories, showEmpires }, empires) => Boolean(showTerritories || (showEmpires && empires.length));

/**
 * @param {Object} filters
 * @param {Object[]} empires - { id, name, color, emblem, systems } with the names of systems.
 * @param {Object|null} selectedStar - While a star is selected, only its cell, its neighbors and empires are shown.
 * @returns {{ key: string, regions: Object[], selected: Object|null, neighbors: Object[], isShown: Function }|null}
 * Regions are { number, key, name, color, empire, systems }, `number` counts from 1. `isShown(system)` tells whether a
 * system has any space on the maps.
 */
export function getTerritoryRegions(filters, empires, selectedStar) {
  if (!areTerritoriesShown(filters, empires)) return null;
  const { minDistance, maxDistance, showTerritories, territoryView, territoryDistance, showEmpires } = filters;
  const selected = getSystemOf(selectedStar);
  const shownEmpires = showEmpires ? empires : [];
  const key = JSON.stringify([
    getViewpointStarId(), minDistance, maxDistance, showTerritories && [territoryView === 'single', territoryDistance], selected?.name,
    shownEmpires.map(({ id, name, color, systems }) => [id, name, color, systems])
  ]);
  if (last?.key === key) {
    // Emblems change nothing about the regions, so these are kept. They only have to know the empires as they are now.
    last.regions.forEach(region => { if (region.empire) region.empire = shownEmpires.find(({ id }) => id === region.empire.id); });
    return last;
  }

  const inRange = getSystemsWithin(minDistance, maxDistance);
  const owners = new Map(shownEmpires.flatMap(empire => empire.systems.map(name => [getSystemByName(name), empire])));
  const isOverview = showTerritories && territoryView !== 'single' && !selected;
  const ball = new Set(isOverview ? getSystemsWithin(minDistance, Math.min(maxDistance, territoryDistance)) : []);
  const byEmpire = new Map(shownEmpires.map(empire => [empire, []]));
  inRange.forEach(system => byEmpire.get(owners.get(system))?.push(system));
  const single = inRange.filter(system => ball.has(system) && !owners.has(system));
  const colors = getPoliticalColors([...single, ...(selected ? [selected, ...getNeighbors(selected)] : [])]);
  const regions = [
    ...[...byEmpire].filter(([, systems]) => systems.length).map(([empire, systems]) => (
      { key: `empire ${empire.id}`, name: empire.name, color: empire.color, empire, systems }
    )),
    ...single.map(system => ({ key: system.name, name: system.name, color: colors.get(system), empire: null, systems: [system] }))
  ].map((region, index) => ({ ...region, number: index + 1 }));
  const shown = new Map(regions.flatMap(region => region.systems.map(system => [system, region])));
  const neighbors = selected ? getNeighbors(selected) : [];
  last = {
    key,
    regions,
    regionOf: shown,
    selected: selected && { system: selected, color: owners.get(selected)?.color ?? colors.get(selected) },
    neighbors: neighbors.map(system => ({ system, color: owners.get(system)?.color ?? colors.get(system) })),
    /** Stars that own nothing step back. If there are only empires, all others are as important as before. */
    isShown: system => (
      selected ? system === selected || neighbors.includes(system) || shown.has(system) : !isOverview || shown.has(system)
    ),
    bodies: new Map()
  };
  return last;
}

/** Faces with points and normals as seen from the viewpoint. `height` is how far their plane is away from it. */
export function toViewpoint(faces) {
  const { x, y, z } = getViewpointPosition();
  return faces.map(face => {
    const points = face.points.map(point => [point[0] - x, point[1] - y, point[2] - z]);
    return { ...face, points, height: dot(face.normal, points[0]) };
  });
}

/** The part of a plane at a height above the Sun that lies in a cell, as a polygon seen from above, or null. */
function cutCell({ faces }, height) {
  const points = faces.flatMap(({ points: corners }) => corners.flatMap((point, index) => {
    const next = corners[(index + 1) % corners.length];
    if (point[1] > height || next[1] <= height) return [];
    const share = (height - point[1]) / (next[1] - point[1]);
    return [point.map((value, axis) => value + (next[axis] - value) * share)];
  }));
  if (points.length < 3) return null;
  const [x, z] = [0, 2].map(axis => points.reduce((sum, point) => sum + point[axis], 0) / points.length);
  return points.sort((left, right) => Math.atan2(right[2] - z, right[0] - x) - Math.atan2(left[2] - z, left[0] - x));
}

/**
 * A slice through all regions at a height above the Sun: the same as getRegionBody(), but flat. It is seen from both
 * sides. `systems` are those that it cuts.
 */
export function getRegionSlice({ regions, bodies }, height) {
  const key = `slice ${height}`;
  if (!bodies.has(key)) {
    const cuts = regions.flatMap(region => region.systems.map(system => ({ region, cell: getCell(system), points: cutCell(getCell(system), height) })))
      .filter(({ points }) => points);
    const upper = toViewpoint(cuts.map(cut => ({ ...cut, normal: [0, 1, 0] })));
    const lower = toViewpoint(cuts.map(cut => ({ ...cut, normal: [0, -1, 0], points: [...cut.points].reverse() })));
    bodies.set(key, { faces: upper, solid: upper, seen: [...upper, ...lower], lines: getLines(upper), systems: new Set(cuts.map(({ cell }) => cell.system)) });
  }
  return bodies.get(key);
}

/**
 * The faces and lines of all regions, with a `gap` between them (as a share of the distance from a star to its border).
 * @returns {{ faces: Object[], lines: Object[] }} All of them have the `region` and `cell` they belong to. Without a gap,
 * faces between two regions are left out, since nobody can see them.
 */
export function getRegionBody(territories, gap = 0) {
  const { regions, regionOf, bodies } = territories;
  if (!bodies.has(gap)) {
    const faces = regions.flatMap(region => region.systems.flatMap(system => {
      const cell = getCell(system);
      const isOwn = other => regionOf.get(other) === region;
      const isHidden = other => (gap ? isOwn(other) : regionOf.has(other));
      const shape = gap ? shrinkCell(cell, isOwn, gap) : cell.faces;
      return toViewpoint(shape).map(face => ({ ...face, region, cell, isHidden: isHidden(face.other) }));
    }));
    const seen = faces.filter(({ isHidden }) => !isHidden);
    const solid = gap ? faces : seen;
    // `seen` are those that the pointer and names can be on.
    bodies.set(gap, { faces: seen, solid, seen: solid, lines: getLines(seen, gap > 0) });
  }
  return bodies.get(gap);
}

/**
 * The edges of faces, each of them once, with the `normals` and `heights` of the faces that meet there and the
 * `regions` they belong to. `isSeam` marks those between two cells of the same region.
 */
export function getLines(faces, areApart = false) {
  const lines = new Map();
  const toKey = point => point.map(value => Math.round(value * 1e3)).join();
  faces.forEach(({ region, cell, normal, height, points }) => points.forEach((start, index) => {
    const end = points[(index + 1) % points.length];
    const key = `${[toKey(start), toKey(end)].sort().join('|')}${areApart ? region?.key : ''}`;
    const known = lines.get(key);
    if (known) {
      known.isSeam ||= known.cell !== cell && known.regions[0] === region;
      known.normals.push(normal);
      known.heights.push(height);
      if (!known.regions.includes(region)) known.regions.push(region);
    } else lines.set(key, { cell, start, end, normals: [normal], heights: [height], regions: [region], isSeam: false });
  }));
  return [...lines.values()];
}
