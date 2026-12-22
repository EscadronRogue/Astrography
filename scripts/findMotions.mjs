/**
 * @file Writes data/motions.json: how every star system moves, as [east, north, away], see src/shared/starMotion.js.
 *
 *   npm install --no-save hyparquet
 *   node scripts/findMotions.mjs <folder "stars/hip_gaia3" of Stellarium 26.3>
 *   npm run data:preprocess
 *
 * Its sources, the best ones first:
 * - Stellarium's catalogue of bright stars, made from Gaia and Hipparcos, which also has the motion of the center of
 *   double stars whose orbits are known.
 * - Gaia, see gaia.mjs.
 * - For brown dwarfs that are too faint for both: their places in two sky surveys, which are in their names.
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getStarSystemName } from '../src/shared/starUtils.js';
import { DEGREE, getGaiaIds, getGap, getNames, hasParallax, readStars, searchGaia } from './gaia.mjs';

const TARGET = new URL('../data/motions.json', import.meta.url);
const MAS_PER_DEGREE = 3.6e6;
/** Years from the positions of this catalogue to those of Gaia and Stellarium. */
const GAIA_AGE = 16;
/** Mean dates of two sky surveys. */
const SURVEYS = [[/^2MASS[A-Z]* J/, 1999.5], [/^WISE[A-Z]* J/, 2010.5]];
/** Solar masses of stars whose mass is not known, which are mostly small. */
const USUAL_MASS = 0.1;

const getHipNumbers = star => getNames(star).map(name => name.match(/^HIP (\d+)$/)?.[1]).filter(Boolean);
/** Where a star of Gaia or Stellarium was when the positions of this catalogue were measured. */
const goBack = ({ ra, dec, east, north }) => ({
  ra: ra - east * GAIA_AGE / MAS_PER_DEGREE / Math.cos(dec * DEGREE), dec: dec - north * GAIA_AGE / MAS_PER_DEGREE
});

/* ---- Stellarium ---- */

/** Reads the stars within reach as { gaia, hip, ra, dec, parallax, east, north, away }. */
async function readStellarium(folder) {
  const stars = [];
  for (const file of (await readdir(folder)).filter(name => /^stars_[0-3]_.*\.cat$/.test(name))) {
    const data = await readFile(join(folder, file));
    const zones = 20 * 4 ** data.readUInt32LE(16) + 1;
    for (let at = 28 + 4 * zones; at < data.length; at += 48) {
      const parallax = data.readUInt16LE(at + 36) * 0.02;
      if (parallax < 28) continue;
      const [x, y, z, moveX, moveY, moveZ] = [8, 12, 16, 20, 24, 28].map(offset => data.readInt32LE(at + offset));
      const [ra, dec] = [Math.atan2(y, x), Math.asin(z / Math.hypot(x, y, z))];
      stars.push({
        gaia: String(data.readBigInt64LE(at)),
        hip: String(data.readUIntLE(at + 45, 3) >> 5),
        ra: (ra / DEGREE + 360) % 360,
        dec: dec / DEGREE,
        parallax,
        east: (moveY * Math.cos(ra) - moveX * Math.sin(ra)) / 1000,
        north: (moveZ * Math.cos(dec) - (moveX * Math.cos(ra) + moveY * Math.sin(ra)) * Math.sin(dec)) / 1000,
        // Zero means that it is not known.
        away: data.readInt16LE(at + 40) / 10 || null
      });
    }
  }
  return stars;
}

/** The motion of the center of double stars, by the numbers of both stars. */
async function readCenters(folder) {
  const lines = (await readFile(join(folder, 'binary_orbitparam.dat'), 'utf8')).split('\n').filter(line => /^\d/.test(line));
  return new Map(lines.map(line => line.split('\t')).flatMap(cells => {
    const [away, east, north] = [13, 14, 15].map(index => Number.parseFloat(cells[index]));
    if (!Number.isFinite(east) || !Number.isFinite(north)) return [];
    return cells.slice(0, 2).map(number => [number, { east, north, away: Number.isFinite(away) ? away : null }]);
  }));
}

/* ---- Names ---- */

/** The place in names such as "2MASS J10491891-5319100", in degrees, or null if it is not exact. */
function readPlace(name) {
  const match = name.replaceAll('−', '-').match(/J(\d\d)(\d\d)(\d\d)\.?(\d*)([+-])(\d\d)(\d\d)(\d\d)\.?(\d*)$/);
  if (!match || match[4].length + match[9].length < 2) return null;
  const toAngle = (whole, minutes, seconds, rest) => Number(whole) + minutes / 60 + Number(`${seconds}.${rest || 0}`) / 3600;
  return {
    ra: 15 * toAngle(match[1], match[2], match[3], match[4]),
    dec: (match[5] === '-' ? -1 : 1) * toAngle(match[6], match[7], match[8], match[9])
  };
}

function compareSurveys(star) {
  const [first, second] = SURVEYS.map(([pattern, year]) => ({
    year, place: getNames(star).filter(name => pattern.test(name)).map(readPlace).find(Boolean)
  }));
  if (!first.place || !second.place) return null;
  const years = second.year - first.year;
  return {
    east: (second.place.ra - first.place.ra) * Math.cos(first.place.dec * DEGREE) * MAS_PER_DEGREE / years,
    north: (second.place.dec - first.place.dec) * MAS_PER_DEGREE / years,
    away: null
  };
}

/* ---- One motion for every system ---- */

function createFinder({ atlas, centers, gaia }) {
  const byNumber = Map.groupBy(atlas.flatMap(star => [[star.gaia, star], [star.hip, star]]).filter(([number]) => number !== '0'), ([number]) => number);
  const isClosest = star => (left, right) => getGap(star, left.place) - getGap(star, right.place);
  const findInAtlas = star => {
    const named = [...getGaiaIds(star), ...getHipNumbers(star)].flatMap(number => byNumber.get(number) ?? []).map(([, entry]) => entry)
      .filter(({ parallax }) => hasParallax(star, parallax, 0.4));
    const list = named.length ? named : atlas.filter(entry => (
      Math.abs(entry.dec - star.DEC_in_radian / DEGREE) < 0.1 && hasParallax(star, entry.parallax, 0.15) && getGap(star, goBack(entry)) < 0.015
    ));
    const [closest] = list.map(entry => ({ ...entry, place: goBack(entry) })).sort(isClosest(star));
    // The other star of a pair comes closer or goes away with it.
    return closest && { ...closest, away: closest.away ?? list.find(({ away }) => away !== null)?.away ?? null };
  };
  const findInGaia = star => {
    const list = (gaia.get(star.starId) ?? []).filter(({ east, north }) => Number.isFinite(east) && Number.isFinite(north));
    if (getGaiaIds(star).length) return list.find(({ away }) => away !== null) ?? list[0];
    return list.map(entry => ({ ...entry, place: goBack(entry) })).filter(({ place }) => getGap(star, place) < 25 / 3600).sort(isClosest(star))[0];
  };
  return star => {
    // White dwarfs have hardly any lines to measure it by. Gaia says -374 km/s for UPM J0812-3529, which would be an
    // encounter with the Sun, but nothing of that is true (Landstreet et al. 2023).
    const isUnsure = /^D/.test(star.stellarClass ?? '');
    const center = [...getGaiaIds(star), ...getHipNumbers(star)].map(number => centers.get(number)).find(Boolean);
    if (center) return { ...center, isCenter: true };
    const [bright, any] = [findInAtlas(star), findInGaia(star)];
    const motion = any ? { ...any, away: bright?.away ?? any.away } : bright ?? compareSurveys(star);
    return motion && { ...motion, away: isUnsure ? null : motion.away };
  };
}

/** Stars of a system circle each other, but travel together: with the motion of their center of mass. */
function getSystemMotion(members, find) {
  const all = members.map(star => ({ mass: star.massSolar || USUAL_MASS, motion: find(star) })).filter(({ motion }) => motion);
  if (!all.length) return null;
  const centers = all.filter(({ motion }) => motion.isCenter);
  const known = centers.length ? centers : all;
  const getMean = part => {
    const list = known.filter(({ motion }) => motion[part] !== null);
    return list.reduce((sum, { mass, motion }) => sum + mass * motion[part], 0) / list.reduce((sum, { mass }) => sum + mass, 0);
  };
  return ['east', 'north', 'away'].map(getMean).filter(Number.isFinite).map(value => Number(value.toFixed(1)));
}

const stars = await readStars();
const folder = process.argv[2];
if (!folder) throw new Error('Say where the star catalogues of Stellarium are.');
const [atlas, centers] = await Promise.all([readStellarium(folder), readCenters(folder)]);
const inAtlas = new Set(atlas.filter(({ away }) => away !== null).flatMap(({ gaia, hip }) => [gaia, hip]));
const isInAtlas = star => [...getGaiaIds(star), ...getHipNumbers(star)].some(number => inAtlas.has(number));
const gaia = await searchGaia(
  stars.filter(star => !isInAtlas(star)), { east: 'pmra', north: 'pmdec', away: 'radial_velocity' }, 'gaia-motions.jsonl'
);
const find = createFinder({ atlas, centers, gaia });
const lines = [...Map.groupBy(stars, getStarSystemName).values()].flatMap(members => {
  const motion = getSystemMotion(members, find);
  return motion ? members.map(({ starId }) => `${JSON.stringify(starId)}:${JSON.stringify(motion)}`) : [];
});
await writeFile(TARGET, `{\n${lines.sort().join(',\n')}\n}\n`);
console.log(`Found the motions of ${lines.length} of ${stars.length} stars.`);
