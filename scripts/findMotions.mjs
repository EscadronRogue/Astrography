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
 * - Gaia DR3 of the European Space Agency, in the public copy of the Space Telescope Science Institute. It has 1.8 billion
 *   stars, so only the parts with stars of this catalogue are read. That takes half an hour and several gigabytes. What
 *   was found is kept in artifacts/, so it can be interrupted.
 * - For brown dwarfs that are too faint for both: their places in two sky surveys, which are in their names.
 */
import { appendFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { getStarSystemName } from '../src/shared/starUtils.js';

const root = new URL('../', import.meta.url);
const TARGET = new URL('data/motions.json', root);
const CACHE = new URL('artifacts/gaia-motions.jsonl', root);
const GAIA = 'https://stpubdata.s3.amazonaws.com/gaia/gaia_dr3/public/hats/gaia/';
const DEGREE = Math.PI / 180;
const MAS_PER_DEGREE = 3.6e6;
/** Light-years times thousandths of an arcsecond of parallax. */
const PARALLAX = 3261.56;
/** Years from the positions of this catalogue to those of Gaia and Stellarium. */
const GAIA_AGE = 16;
/** Mean dates of two sky surveys. */
const SURVEYS = [[/^2MASS[A-Z]* J/, 1999.5], [/^WISE[A-Z]* J/, 2010.5]];
/** Solar masses of stars whose mass is not known, which are mostly small. */
const USUAL_MASS = 0.1;
const PARALLEL = 12;

const getNames = star => [star.Common_name_of_the_star, ...(star.designations ?? [])];
const getGaiaIds = star => getNames(star).map(name => name.match(/^Gaia E?DR[23] (\d+)$/)?.[1]).filter(Boolean);
const getHipNumbers = star => getNames(star).map(name => name.match(/^HIP (\d+)$/)?.[1]).filter(Boolean);
const toDegrees = star => ({ ra: star.RA_in_radian / DEGREE, dec: star.DEC_in_radian / DEGREE });
/** Degrees between a star and a place that is close to it. */
const getGap = (star, { ra, dec }) => {
  const own = toDegrees(star);
  return Math.hypot(((ra - own.ra + 540) % 360 - 180) * Math.cos(star.DEC_in_radian), dec - own.dec);
};
const hasParallax = (star, parallax, tolerance) => Math.abs(parallax * star.distance / PARALLAX - 1) < tolerance;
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

/* ---- Gaia ---- */

/** The number of a direction (radians) in the HEALPix grid that Gaia numbers its stars by. */
function getPixel(ra, dec, order = 12) {
  const size = 2 ** order;
  const z = Math.sin(dec);
  const turn = ((ra / (Math.PI / 2)) % 4 + 4) % 4;
  const wrap = value => ((value % size) + size) % size;
  let [face, x, y] = [0, 0, 0];
  if (Math.abs(z) <= 2 / 3) {
    const [rising, falling] = [size * (0.5 + turn - z * 0.75), size * (0.5 + turn + z * 0.75)].map(Math.floor);
    const [first, second] = [rising, falling].map(value => Math.floor(value / size));
    face = first === second ? first % 4 + 4 : first < second ? first % 4 : second % 4 + 8;
    [x, y] = [wrap(falling), size - wrap(rising) - 1];
  } else {
    const quarter = Math.min(3, Math.floor(turn));
    const reach = size * Math.sqrt(3 * (1 - Math.abs(z)));
    const [across, back] = [(turn - quarter) * reach, (1 - turn + quarter) * reach].map(value => Math.min(size - 1, Math.floor(value)));
    face = z > 0 ? quarter : quarter + 8;
    [x, y] = z > 0 ? [size - back - 1, size - across - 1] : [across, back];
  }
  let pixel = BigInt(face) << BigInt(2 * order);
  for (let bit = 0; bit < order; bit += 1) pixel |= BigInt((x >> bit) & 1) << BigInt(2 * bit) | BigInt((y >> bit) & 1) << BigInt(2 * bit + 1);
  return pixel;
}

/** The pixels in which a star can be: that of its number, or those around its place. */
function getPixels(star, ids) {
  if (ids.length) return ids.map(id => BigInt(id) >> 35n);
  const step = 0.015 * DEGREE;
  return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([right, up]) => (
    getPixel(star.RA_in_radian + right * step / Math.cos(star.DEC_in_radian), star.DEC_in_radian + up * step)
  ));
}

async function searchGaia(stars) {
  await mkdir(new URL('artifacts/', root), { recursive: true });
  const known = await readFile(CACHE, 'utf8').catch(() => '');
  const found = new Map(known.split('\n').filter(Boolean).map(line => JSON.parse(line)));
  const wanted = stars.filter(({ starId }) => !found.has(starId));
  if (!wanted.length) return found;

  const { asyncBufferFromUrl, parquetMetadataAsync, parquetRead } = await import('hyparquet');
  const partitions = (await (await fetch(`${GAIA}partition_info.csv`)).text()).trim().split('\n').slice(1);
  const existing = new Set(partitions);
  const orders = [...new Set(partitions.map(line => Number(line.split(',')[0])))];
  const getFile = pixel => orders.map(order => [order, Number(pixel >> BigInt(2 * (12 - order)))])
    .filter(([order, part]) => existing.has(`${order},${part}`))
    .map(([order, part]) => `${GAIA}dataset/Norder=${order}/Dir=${Math.floor(part / 10000) * 10000}/Npix=${part}.parquet`)[0];
  const files = new Map();
  wanted.forEach(star => {
    const ids = getGaiaIds(star);
    const pixels = [...new Set(getPixels(star, ids))];
    new Set(pixels.map(getFile)).forEach(file => {
      if (!files.has(file)) files.set(file, []);
      files.get(file).push({ star, ids: new Set(ids.map(BigInt)), pixels });
    });
  });

  const add = (star, row) => {
    const motion = {
      id: String(row.source_id), ra: row.ra, dec: row.dec, parallax: row.parallax, east: row.pmra, north: row.pmdec, away: row.radial_velocity ?? null
    };
    const all = [...found.get(star.starId) ?? [], motion];
    found.set(star.starId, all);
  };
  const searchFile = async ([url, targets]) => {
    const file = await asyncBufferFromUrl({ url });
    const metadata = await parquetMetadataAsync(file);
    let end = 0;
    for (const group of metadata.row_groups) {
      const rowStart = end;
      end += Number(group.num_rows);
      const { statistics } = group.columns.find(({ meta_data: { path_in_schema: [name] } }) => name === 'source_id').meta_data;
      const own = targets.filter(({ pixels }) => pixels.some(pixel => (
        BigInt(statistics.min_value) >> 35n <= pixel && BigInt(statistics.max_value) >> 35n >= pixel
      )));
      if (!own.length) continue;
      const columns = {};
      await parquetRead({
        file, metadata, rowStart, rowEnd: end, compressors: { ZSTD: input => new Uint8Array(zstdDecompressSync(input)) },
        columns: ['source_id', 'ra', 'dec', 'parallax', 'pmra', 'pmdec', 'radial_velocity'],
        onChunk({ columnName, columnData, rowStart: from }) {
          columns[columnName] ??= [];
          for (let index = 0; index < columnData.length; index += 1) columns[columnName][from - rowStart + index] = columnData[index];
        }
      });
      columns.source_id.forEach((id, index) => {
        if (columns.pmra[index] === null) return;
        const getRow = () => Object.fromEntries(Object.entries(columns).map(([name, values]) => [name, values[index]]));
        own.forEach(({ star, ids }) => {
          const isStar = ids.size ? ids.has(id) : Math.abs(columns.dec[index] - star.DEC_in_radian / DEGREE) < 0.05
            && getGap(star, { ra: columns.ra[index], dec: columns.dec[index] }) < 0.05 && hasParallax(star, columns.parallax[index], 0.4);
          if (isStar) add(star, getRow());
        });
      });
    }
  };
  const queue = [...files];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (queue.length) {
      await searchFile(queue.shift());
      if (queue.length % 50 === 0) console.log(`${queue.length} parts of Gaia left`);
    }
  }));
  await appendFile(CACHE, wanted.map(({ starId }) => `${JSON.stringify([starId, found.get(starId) ?? []])}\n`).join(''));
  return found;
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

const readJson = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const { files } = await readJson('data/preprocessed/manifest.json');
const stars = (await Promise.all(files.map(({ file }) => readJson(`data/preprocessed/${file}`)))).flat().filter(({ distance }) => distance > 0);
const folder = process.argv[2];
if (!folder) throw new Error('Say where the star catalogues of Stellarium are.');
const [atlas, centers] = await Promise.all([readStellarium(folder), readCenters(folder)]);
const inAtlas = new Set(atlas.filter(({ away }) => away !== null).flatMap(({ gaia, hip }) => [gaia, hip]));
const gaia = await searchGaia(stars.filter(star => ![...getGaiaIds(star), ...getHipNumbers(star)].some(number => inAtlas.has(number))));
const find = createFinder({ atlas, centers, gaia });
const lines = [...Map.groupBy(stars, getStarSystemName).values()].flatMap(members => {
  const motion = getSystemMotion(members, find);
  return motion ? members.map(({ starId }) => `${JSON.stringify(starId)}:${JSON.stringify(motion)}`) : [];
});
await writeFile(TARGET, `{\n${lines.sort().join(',\n')}\n}\n`);
console.log(`Found the motions of ${lines.length} of ${stars.length} stars.`);
