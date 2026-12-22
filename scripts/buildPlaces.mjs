/**
 * @file Writes data/places.json, the seas and continents around the Sun. Run it after a change of the catalogue.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { createConstellationFinder, findPlaces, getConstellationDirections, getSurroundings } from '../src/features/places/findPlaces.js';

const root = new URL('../', import.meta.url);
const TARGET = new URL('data/places.json', root);

export async function buildPlaces() {
  const readJson = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
  const { files } = await readJson('data/preprocessed/manifest.json');
  const stars = (await Promise.all(files.map(({ file }) => readJson(`data/preprocessed/${file}`)))).flat();
  const { places, ...map } = findPlaces(getSurroundings(stars, { years: 0, viewpoint: null, reach: 20 }), createConstellationFinder(getConstellationDirections(stars)));
  // One place per line, so changes can be read.
  return `${JSON.stringify(map).slice(0, -1)},"places":[\n${places.map(place => JSON.stringify(place)).join(',\n')}\n]}\n`;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const text = await buildPlaces();
  await writeFile(TARGET, text);
  console.log(`Wrote ${JSON.parse(text).places.length} places.`);
}
