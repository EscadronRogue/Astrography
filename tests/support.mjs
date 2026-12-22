/**
 * @file Gives the tests the project's real data, and `fetch` for files of the project.
 */
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { projectStars } from '../src/app/starPreprocessor.js';
import { setViewpointStar } from '../src/shared/viewpoint.js';

const root = new URL('../', import.meta.url);

globalThis.fetch = async path => {
  try {
    return new Response(await readFile(new URL(path, root)));
  } catch {
    return new Response('', { status: 404 });
  }
};

const PLACES = { minDistance: 0, maxDistance: 20, showPlaces: true, cutPlaces: false, placeHeight: 0, selectedPlace: null };
/** Settings that show seas, land, or also the shallow water and coasts in between. */
export const PLACE_FILTERS = {
  BOTH: { ...PLACES, showLand: true, showSeas: true },
  LAND: { ...PLACES, showLand: true },
  SEA: { ...PLACES, showSeas: true },
  ALL_LAND: { ...PLACES, showLand: true, showMargins: true },
  ALL_WATER: { ...PLACES, showSeas: true, showMargins: true },
  ALL: { ...PLACES, showLand: true, showSeas: true, showMargins: true }
};

export function getProjectPath(path) {
  return fileURLToPath(new URL(path, root));
}

export function readText(path) {
  return readFileSync(new URL(path, root), 'utf8');
}

export function readJson(path) {
  return JSON.parse(readText(path));
}

/** All stars of the catalogue as the app holds them, seen from the Sun. */
export function loadCatalogue() {
  const stars = readJson('data/preprocessed/manifest.json').files.flatMap(({ file }) => readJson(`data/preprocessed/${file}`));
  setViewpointStar(null);
  projectStars(stars);
  return stars;
}

export function findStar(stars, name) {
  const star = stars.find(candidate => candidate.Common_name_of_the_star === name);
  if (!star) throw new Error(`${name} is not in the catalogue.`);
  return star;
}

/** The settings of a fresh start, with changes. */
export const DEFAULT_FILTERS = Object.freeze({
  minDistance: 0,
  maxDistance: 20,
  starsShown: 'all',
  size: 'stellar-class',
  color: 'stellar-class',
  opacity: 'absolute-magnitude',
  showDistanceInLabels: true
});

/** Random numbers that are the same in every run. */
export function createRandom(seed) {
  let state = seed;
  return () => { state = (state * 16807) % 2147483647; return state / 2147483647; };
}
