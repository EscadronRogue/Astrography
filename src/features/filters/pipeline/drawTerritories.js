/**
 * @file Draws the space around stars and the empires of the user, the same regions on all maps.
 */
import { hexToUnitRgb } from '../../../shared/colorParsing.js';
import { getReliefColor, getReliefGradient } from '../../places/placeRelief.js';
import { getSystemOf } from '../../territories/territoryData.js';
import { getRegionBody, getRegionSlice } from '../../territories/territoryRegions.js';
import { createTerritoryCast, createTerritoryFinder, getEmpireLabels, getEmpireMarks, getTerritoryAreas } from '../../territories/territoryNames.js';
import { buildCellOutlineOnSky, buildRegionLines, paintRegions } from '../../territories/territorySky.js';
import { buildCellOutline, buildGlassCell, buildGroundBorders, buildRegions } from '../../territories/territorySpace.js';
import { getShownZones } from '../../places/placeLayer.js';

/** Strength of stars that have no space on the maps, while others do. */
const FADED_STAR = 0.25;
/** The names of stars are written across their space, so those beside them step back a little. */
const FADED_NAME = 0.5;
/** Colors of stars are bright. For large areas they are darker and paler. */
const DARKNESS = 0.7;
const PALENESS = 0.2;
const RELIEF_LIGHT = 1.25;
/** The colors of empires are as bright as the user wants, so their land is a little darker than their borders. */
const EMPIRE_LIGHT = 0.8;

const scale = ({ r, g, b }, factor) => ({ r: r * factor, g: g * factor, b: b * factor });

/** Colors of a political map, of the stars, or those of seas and land: blue with much space, green to brown with little. */
function getCellColor({ color }, { system, size }, { territoryColor }) {
  if (territoryColor === 'space' && size) {
    const [r, g, b] = getReliefColor(-Math.log(size), true).map(value => value / 255 * RELIEF_LIGHT);
    return { r, g, b };
  }
  if (territoryColor !== 'star') return hexToUnitRgb(color);
  const { r, g, b } = hexToUnitRgb(system.star.displayColor ?? '#ffffff');
  const mean = (r + g + b) / 3;
  return { r: (r + (mean - r) * PALENESS) * DARKNESS, g: (g + (mean - g) * PALENESS) * DARKNESS, b: (b + (mean - b) * PALENESS) * DARKNESS };
}

const getColor = filters => (region, cell) => (region.empire ? scale(hexToUnitRgb(region.color), EMPIRE_LIGHT) : getCellColor(region, cell, filters));
const getOpacity = ({ territoryOpacity, empireOpacity }) => ({ empire }) => (empire ? empireOpacity : territoryOpacity);

/** What the colors depend on. */
export const getTerritorySignature = (territories, { color, territoryColor, territoryOpacity, empireOpacity }) => territories && [
  territories.key, color, territoryColor, territoryOpacity, empireOpacity
].join('|');

export const paintTerritories = (skyOverlay, territories, filters) => (
  paintRegions(skyOverlay, territories, { getColor: getColor(filters), getOpacity: getOpacity(filters) })
);

/** The height of the slice that the 3D map shows instead of whole regions, or null. */
export const getSliceHeight = ({ showTerritories, territoryView, territoryHeight }) => (showTerritories && territoryView === 'slice' ? territoryHeight : null);

const getBody = (territories, filters) => {
  const height = getSliceHeight(filters);
  return height === null ? getRegionBody(territories, filters.territoryGap) : getRegionSlice(territories, height);
};

/** How strong a star and its name are on a map: those without any space on it step back. */
export function getStarStrength({ isSky }, territories, filters) {
  if (!territories) return () => ({ star: 1, name: 1 });
  const cut = isSky || territories.selected ? null : getBody(territories, filters).systems;
  return star => {
    const system = getSystemOf(star);
    if (!territories.isShown(system) || (cut && !cut.has(system))) return { star: FADED_STAR, name: FADED_STAR };
    return { star: 1, name: !territories.selected && territories.regionOf.has(system) ? FADED_NAME : 1 };
  };
}

/** Where seas and continents are shown, regions have only borders, which lie on them. */
export function drawTerritories(map, territories, filters, { arePlacesShown }) {
  const { projection } = map;
  const { isSky } = projection;
  const height = getSliceHeight(filters);
  const body = territories && getBody(territories, filters);
  const isGround = arePlacesShown && !isSky;
  const signature = territories && [
    getTerritorySignature(territories, filters), !isSky && [filters.territoryGap, height],
    isGround && [...Object.values(getShownZones(filters)), filters.selectedPlace, filters.cutPlaces && filters.placeHeight, filters.maxDistance]
  ].join('|');
  map.setLayer('territories', signature, () => {
    if (!territories) return null;
    if (isSky) return buildRegionLines(projection, territories);
    if (isGround) return buildGroundBorders(territories, filters);
    const opacity = getOpacity(filters);
    // Nothing shines through a solid body, so instead of getting thinner it gets darker.
    return buildRegions(body, {
      hasGap: height === null && filters.territoryGap > 0,
      isFaint: Boolean(territories.selected),
      getColor: (region, cell) => scale(getColor(filters)(region, cell), opacity(region))
    });
  });
  const hasGlass = Boolean(territories?.selected) && !isSky && !isGround;
  map.setLayer('selected-territory', hasGlass && territories.key, () => (hasGlass ? buildGlassCell(territories) : null));
  map.setTerritories(territories && {
    find: isGround ? () => null : createTerritoryFinder(projection, territories, body),
    buildOutline: system => (isSky ? buildCellOutlineOnSky(projection, system) : buildCellOutline(system))
  });
  // Where seas and continents have written their names, empires have small signs.
  const marks = territories && arePlacesShown ? getEmpireMarks(territories, projection) : [];
  map.setEmblems(marks);
  map.setLabels('empires', getEmpireLabels(marks));
  if (!arePlacesShown) {
    map.setAreas(territories ? getTerritoryAreas(territories) : [], territories && createTerritoryCast(projection, territories, body));
  }
}

/** The colors of the cells, for the legend. Those of a political map have no meaning, and those of stars are explained already. */
export const getTerritoryLegend = ({ showTerritories, territoryView, territoryColor }) => (
  showTerritories && territoryView !== 'single' && territoryColor === 'space'
    ? [{ labelBefore: 'Much space around a star', gradient: getReliefGradient(true).slice(1), label: 'little' }]
    : []
);
