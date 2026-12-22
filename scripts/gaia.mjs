/**
 * @file Reads the third list of the space telescope Gaia (DR3, 2022) of the European Space Agency, in the public copy of the
 * Space Telescope Science Institute. It has 1.8 billion stars, so only the parts with stars of this catalogue are read.
 * For all of them that takes half an hour and several gigabytes. What was found is kept in artifacts/, so it can be
 * interrupted. It needs `npm install --no-save hyparquet`.
 */
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { zstdDecompressSync } from 'node:zlib';

const root = new URL('../', import.meta.url);
const GAIA = 'https://stpubdata.s3.amazonaws.com/gaia/gaia_dr3/public/hats/gaia/';
export const DEGREE = Math.PI / 180;
/** Light-years times thousandths of an arcsecond of parallax. */
const PARALLAX = 3261.56;
const PARALLEL = 12;

export const getNames = star => [star.Common_name_of_the_star, ...(star.designations ?? [])];
export const getGaiaIds = star => getNames(star).map(name => name.match(/^Gaia E?DR[23] (\d+)$/)?.[1]).filter(Boolean);
/** Degrees between a star and a place that is close to it. */
export const getGap = (star, { ra, dec }) => Math.hypot(
  ((ra - star.RA_in_radian / DEGREE + 540) % 360 - 180) * Math.cos(star.DEC_in_radian), dec - star.DEC_in_radian / DEGREE
);
export const hasParallax = (star, parallax, tolerance) => Math.abs(parallax * star.distance / PARALLAX - 1) < tolerance;

export async function readStars() {
  const readJson = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
  const { files } = await readJson('data/preprocessed/manifest.json');
  return (await Promise.all(files.map(({ file }) => readJson(`data/preprocessed/${file}`)))).flat().filter(({ distance }) => distance > 0);
}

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

/**
 * @param {Object[]} stars
 * @param {Object} columns - What to read of each star, apart from its number, place and parallax: name → column of Gaia.
 * @param {string} cache - Name of the file in artifacts/ for what was found.
 * @returns {Promise<Map<string, Object[]>>} Everything that Gaia has under the numbers or at the places of the stars, by starId.
 */
export async function searchGaia(stars, columns, cache) {
  await mkdir(new URL('artifacts/', root), { recursive: true });
  const file = new URL(`artifacts/${cache}`, root);
  const known = await readFile(file, 'utf8').catch(() => '');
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

  const wantedColumns = { ra: 'ra', dec: 'dec', parallax: 'parallax', ...columns };
  const searchFile = async ([url, targets]) => {
    const buffer = await asyncBufferFromUrl({ url });
    const metadata = await parquetMetadataAsync(buffer);
    let end = 0;
    for (const group of metadata.row_groups) {
      const rowStart = end;
      end += Number(group.num_rows);
      const { statistics } = group.columns.find(({ meta_data: { path_in_schema: [name] } }) => name === 'source_id').meta_data;
      const own = targets.filter(({ pixels }) => pixels.some(pixel => (
        BigInt(statistics.min_value) >> 35n <= pixel && BigInt(statistics.max_value) >> 35n >= pixel
      )));
      if (!own.length) continue;
      const values = {};
      await parquetRead({
        file: buffer, metadata, rowStart, rowEnd: end, compressors: { ZSTD: input => new Uint8Array(zstdDecompressSync(input)) },
        columns: ['source_id', ...Object.values(wantedColumns)],
        onChunk({ columnName, columnData, rowStart: from }) {
          values[columnName] ??= [];
          for (let index = 0; index < columnData.length; index += 1) values[columnName][from - rowStart + index] = columnData[index];
        }
      });
      values.source_id.forEach((id, index) => {
        own.forEach(({ star, ids }) => {
          const isStar = ids.size ? ids.has(id) : Math.abs(values.dec[index] - star.DEC_in_radian / DEGREE) < 0.05
            && getGap(star, { ra: values.ra[index], dec: values.dec[index] }) < 0.05 && hasParallax(star, values.parallax[index], 0.4);
          if (!isStar) return;
          const row = Object.fromEntries(Object.entries(wantedColumns).map(([name, column]) => [name, values[column][index] ?? null]));
          found.set(star.starId, [...found.get(star.starId) ?? [], { id: String(id), ...row }]);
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
  await appendFile(file, wanted.map(({ starId }) => `${JSON.stringify([starId, found.get(starId) ?? []])}\n`).join(''));
  return found;
}
