/**
 * @file Finds the catalogue stars that lie behind each dust cloud.
 */
import { DUST_CLOUDS } from '../../shared/constants.js';
import { hexToUnitRgb } from '../../shared/colorParsing.js';
import { getCloudEntryName, normalizeCloudStarName } from './cloudNameUtils.js';
import { loadCachedCloudData } from './cloudDataCache.js';

function findCloud(file) {
  return DUST_CLOUDS.find(cloud => cloud.file === file) ?? { name: file, color: '#ffffff' };
}

export function getDustCloudName(file) {
  return findCloud(file).name;
}

/** Returns { name, color, rgb, stars, listed } for one cloud file; `listed` counts the stars the file names. */
export function matchCloudStars(file, entries, stars) {
  const names = new Set(entries.map(getCloudEntryName));
  const { name, color } = findCloud(file);
  return {
    file,
    name,
    color,
    rgb: hexToUnitRgb(color),
    listed: names.size,
    stars: stars.filter(star => names.has(normalizeCloudStarName(star.Common_name_of_the_star)))
  };
}

/** Loads clouds by file. Clouds that fail to load are reported through `onError` and left out. */
export async function loadClouds(files, stars, onError = () => {}) {
  const clouds = await Promise.all(files.map(async file => {
    try {
      return matchCloudStars(file, await loadCachedCloudData(file), stars);
    } catch (error) {
      onError(file, error);
      return null;
    }
  }));
  return clouds.filter(Boolean);
}
