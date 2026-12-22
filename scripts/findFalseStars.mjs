/**
 * @file Writes data/falseStars.json: numbers of Gaia for stars that are much farther away than it says.
 *
 *   npm install --no-save hyparquet
 *   node scripts/findFalseStars.mjs
 *   npm run data:preprocess
 *
 * In crowded parts of the sky, above all toward the center of the galaxy, Gaia sometimes mixes up stars, and gets a large
 * parallax for a star that is far away. Three things together give them away: nothing but Gaia knows them, their distance is
 * at least twenty times less certain than that of real neighbors, and they hardly move across the sky. Real neighbors
 * pass the Sun at about 35 km/s, and only one in twenty is so slow.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { getSpeed } from '../src/shared/starMotion.js';
import { getGaiaIds, getNames, readStars, searchGaia } from './gaia.mjs';

const TARGET = new URL('../data/falseStars.json', import.meta.url);
/** Thousandths of an arcsecond. For real neighbors it is about 0.025. */
const MAX_ERROR = 0.5;
/** Kilometers per second. */
const MIN_SPEED = 10;

const known = JSON.parse(await readFile(TARGET, 'utf8').catch(() => '[]'));
const stars = (await readStars()).filter(star => !star.stellarClass && getNames(star).every(name => /^Gaia /.test(name)));
const gaia = await searchGaia(stars, { error: 'parallax_error' }, 'gaia-errors.jsonl');
const found = stars.filter(star => (
  getSpeed(star)?.sideways < MIN_SPEED && (gaia.get(star.starId) ?? []).some(({ error }) => error > MAX_ERROR)
)).flatMap(getGaiaIds);
const all = [...new Set([...known, ...found])].sort();
await writeFile(TARGET, `[\n${all.map(number => `"${number}"`).join(',\n')}\n]\n`);
console.log(`${found.length} of ${stars.length} nameless stars are not where Gaia says.`);
