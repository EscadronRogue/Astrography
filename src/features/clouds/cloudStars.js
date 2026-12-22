/**
 * @file Loads what is known about the gas clouds and works out where they are.
 */
import { getBase } from '../../shared/celestialFrame.js';
import { DUST_CLOUDS } from '../../shared/constants.js';
import { getCloudEntryName, normalizeCloudStarName } from './cloudNameUtils.js';
import { loadCachedCloudData } from './cloudDataCache.js';
import { buildCloudModel, getSightLines } from './cloudModel.js';

/** By base plane, because the clouds lie elsewhere on each. */
const cloudMaps = new Map();

/** @param {Array<{ name: string, entries: Object[] }>} files */
export function createCloudMap(files, stars) {
  const catalogue = new Map(stars.map(star => [normalizeCloudStarName(star.Common_name_of_the_star), star]));
  const lines = getSightLines(files, entry => {
    const key = getCloudEntryName(entry);
    return { key, star: catalogue.get(key) ?? null };
  });
  const model = buildCloudModel(files.map(({ name }) => name), lines);
  const clouds = model.clouds.map((cloud, index) => {
    const { file, color, latin } = DUST_CLOUDS.find(({ name }) => name === cloud.name);
    return { ...cloud, file, color, latin, number: index + 1 };
  });
  return { ...model, clouds, lines };
}

/**
 * All clouds, also those that are not selected: each one lies behind others, so they are only known together.
 * Clouds that fail to load are reported through `onError` and left out until the next try.
 *
 * @returns {Promise<{ grid: Object, clouds: Object[], lines: Object[] }>}
 */
export async function loadCloudMap(stars, onError = () => {}) {
  if (cloudMaps.has(getBase())) return cloudMaps.get(getBase());
  const files = await Promise.all(DUST_CLOUDS.map(async ({ name, file }) => {
    try {
      return { name, entries: await loadCachedCloudData(file) };
    } catch (error) {
      onError(name, error);
      return null;
    }
  }));
  const loaded = files.filter(Boolean);
  if (!loaded.length) return null;
  const map = createCloudMap(loaded, stars);
  if (loaded.length === files.length) cloudMaps.set(getBase(), map);
  return map;
}
