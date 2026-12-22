/**
 * @file Writes data/places.json, the seas and continents around the Sun. Run it after a change of the catalogue.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { findPlaces } from './findPlaces.mjs';
import { getStarSystemName, getStarTruePosition } from '../src/shared/starUtils.js';

const root = new URL('../', import.meta.url);
const TARGET = new URL('data/places.json', root);

/** One entry for every star system, with the brightest of its stars. */
function getSystems(stars) {
  const systems = new Map();
  stars.forEach(star => {
    const name = getStarSystemName(star);
    const magnitude = star.apparentMagnitude ?? Infinity;
    if (systems.has(name) && systems.get(name).magnitude <= magnitude) return;
    const { x, y, z } = getStarTruePosition(star);
    systems.set(name, { name, x, y, z, distance: star.distance, magnitude });
  });
  return [...systems.values()];
}

/** Finds the constellation in a direction: that of the star of the catalogue next to it on the sky. */
function createConstellationFinder(stars) {
  const directions = stars.filter(star => star.constellation && star.distance > 0).map(star => {
    const { x, y, z } = getStarTruePosition(star);
    return { x: x / star.distance, y: y / star.distance, z: z / star.distance, name: star.constellation };
  });
  return ({ x, y, z }) => {
    let best = null;
    let closest = -Infinity;
    directions.forEach(direction => {
      const cosine = direction.x * x + direction.y * y + direction.z * z;
      if (cosine > closest) [closest, best] = [cosine, direction];
    });
    return best.name;
  };
}

export async function buildPlaces() {
  const readJson = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
  const { files } = await readJson('data/preprocessed/manifest.json');
  const stars = (await Promise.all(files.map(({ file }) => readJson(`data/preprocessed/${file}`)))).flat();
  const { places, ...map } = findPlaces(getSystems(stars), createConstellationFinder(stars));
  // One place per line, so changes can be read.
  return `${JSON.stringify(map).slice(0, -1)},"places":[\n${places.map(place => JSON.stringify(place)).join(',\n')}\n]}\n`;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const text = await buildPlaces();
  await writeFile(TARGET, text);
  console.log(`Wrote ${JSON.parse(text).places.length} places.`);
}
