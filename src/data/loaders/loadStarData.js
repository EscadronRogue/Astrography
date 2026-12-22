import { fetchWithTimeout } from '../fetchWithTimeout.js';
import { validateManifestFiles, validateStarBatch } from '../dataValidation.js';
import { dropDuplicateStars, normalizeConstellationName, repairSourceRecord, tidyStarName } from '../starCorrections.js';
import { logError, logWarn } from '../../shared/logger.js';
import { endPerformanceMeasure, startPerformanceMeasure } from '../../shared/performanceMetrics.js';

const RAW_MANIFEST_URL = 'data/manifest.json';
const PREPROCESSED_MANIFEST_URL = 'data/preprocessed/manifest.json';

function normalizeNumber(value) {
  const num = typeof value === 'string' ? Number.parseFloat(value) : value;
  return Number.isFinite(num) ? num : undefined;
}

function normalizeText(value) {
  const text = String(value ?? '').trim();
  return /^(unknown|n\/a|~|\?)?$/i.test(text) ? '' : text;
}

function buildStableStarId(name, ra, dec) {
  return `${name || 'star'}|${(ra * 180 / Math.PI).toFixed(4)}|${(dec * 180 / Math.PI).toFixed(4)}`;
}

function getCoordinateRadians(star) {
  const raRad = normalizeNumber(star.RA_in_radian);
  const decRad = normalizeNumber(star.DEC_in_radian);
  if (Number.isFinite(raRad) && Number.isFinite(decRad)) {
    return { ra: raRad, dec: decRad };
  }
  return {
    ra: normalizeNumber(star.RA_in_degrees) * Math.PI / 180,
    dec: normalizeNumber(star.DEC_in_degrees) * Math.PI / 180
  };
}

/**
 * Mass and size come as text. "85 %" means 85 % of the Sun; a plain size such
 * as "2.9" is an estimate from the spectral type, in tenths of a solar radius
 * (it is ten times smaller than the percentage for every spectral type).
 */
function parseSolarRatio(value) {
  const text = String(value ?? '').trim();
  const percent = text.match(/^([\d.]+)\s*%$/);
  if (percent) return { ratio: Number(percent[1]) / 100, estimated: false };
  if (/^[\d.]+$/.test(text)) return { ratio: Number(text) / 10, estimated: true };
  return { ratio: undefined, estimated: false };
}

function omitEmpty(record) {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) =>
      value !== undefined && value !== '' && value !== false && !(Array.isArray(value) && value.length === 0)
    )
  );
}

function normalizeDesignations(value, names) {
  if (!Array.isArray(value)) return [];
  const known = new Set(names);
  return [...new Set(value.map(item => String(item ?? '').trim()))].filter(item => item && !known.has(item));
}

/**
 * Turns a source record into the only shape the app uses. Records that are
 * already normalised pass through unchanged, so the prebuilt files and the raw
 * files give the same result.
 */
export function normalizeStarRecord(source) {
  const raw = repairSourceRecord(source);
  const sourceName = String(raw.Common_name_of_the_star ?? '').trim();
  const name = tidyStarName(sourceName);
  const system = tidyStarName(String(raw.Common_name_of_the_star_system ?? '').trim()) || name;
  const { ra, dec } = getCoordinateRadians(raw);
  const distance = normalizeNumber(raw.distance ?? raw.Distance_from_the_Sun);
  const stellarClass = normalizeText(raw.stellarClass ?? raw.Stellar_class);
  const mass = parseSolarRatio(raw.Mass);
  const radius = parseSolarRatio(raw.Size);

  return omitEmpty({
    starId: raw.starId || buildStableStarId(name, ra, dec),
    Common_name_of_the_star: name,
    Common_name_of_the_star_system: system,
    constellation: normalizeConstellationName(raw.constellation ?? raw.Constellation, sourceName),
    RA_in_radian: ra,
    DEC_in_radian: dec,
    distance,
    stellarClass,
    // The type the source gives in words. Only kept where there is no spectral class,
    // because for companions it often repeats the type of the primary star.
    sourceType: stellarClass ? undefined : normalizeText(raw.sourceType ?? raw.Color),
    massSolar: normalizeNumber(raw.massSolar) ?? mass.ratio,
    radiusSolar: normalizeNumber(raw.radiusSolar) ?? radius.ratio,
    radiusEstimated: raw.radiusEstimated ?? radius.estimated,
    apparentMagnitude: normalizeNumber(raw.apparentMagnitude ?? raw.Apparent_magnitude),
    absoluteMagnitude: normalizeNumber(raw.absoluteMagnitude ?? raw.Absolute_magnitude),
    parallaxMas: normalizeNumber(raw.parallaxMas ?? raw.Parallax) || undefined,
    Catalog_link: raw.Catalog_link,
    designations: normalizeDesignations([...(raw.designations ?? raw['Other designations'] ?? []), sourceName], [name, system]),
    // See starMotion.js.
    motion: Array.isArray(raw.motion) && raw.motion.length >= 2 && raw.motion.every(Number.isFinite) ? raw.motion : undefined
  });
}

function validatePreprocessedManifestFiles(manifest, source = PREPROCESSED_MANIFEST_URL) {
  const entries = Array.isArray(manifest?.files) ? manifest.files : [];
  return entries
    .map(entry => typeof entry === 'string' ? { file: entry } : entry)
    .filter((entry, index) => {
      const valid = entry &&
        typeof entry.file === 'string' &&
        /^[a-z0-9_.-]+\.json$/i.test(entry.file) &&
        !entry.file.includes('..');
      if (!valid) {
        logWarn(`Invalid ${source} at index ${index}: file must be a local JSON file name.`);
      }
      return valid;
    });
}

async function loadStarFiles({ fileNames, baseUrl, sourceLabel, onProgress }) {
  const total = fileNames.length;
  let settled = 0;

  const batches = await Promise.all(fileNames.map(async entry => {
    const name = typeof entry === 'string' ? entry : entry.file;
    try {
      const resp = await fetchWithTimeout(`${baseUrl}/${name}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return validateStarBatch(await resp.json(), `${baseUrl}/${name}`).map(normalizeStarRecord);
    } catch (fileErr) {
      logWarn(`Error loading ${baseUrl}/${name}:`, fileErr);
      return null;
    } finally {
      settled += 1;
      onProgress?.(settled, total);
    }
  }));

  const stars = dropDuplicateStars(batches.filter(Boolean).flat());
  if (!stars.length && total) {
    throw new Error(`${sourceLabel} did not produce any valid star records.`);
  }

  const failed = fileNames.length - batches.filter(Boolean).length;
  return { stars, failedFiles: failed };
}

async function tryLoadPreprocessedStarData(options) {
  try {
    const manifestResp = await fetchWithTimeout(PREPROCESSED_MANIFEST_URL);
    if (!manifestResp.ok) return null;
    const manifest = await manifestResp.json();
    const fileNames = validatePreprocessedManifestFiles(manifest);
    if (!fileNames.length) return null;
    const result = await loadStarFiles({
      ...options,
      fileNames,
      baseUrl: 'data/preprocessed',
      sourceLabel: PREPROCESSED_MANIFEST_URL
    });
    if (result.failedFiles > 0) {
      logWarn(`${result.failedFiles} preprocessed star file(s) unavailable, falling back to raw data.`);
      return null;
    }
    return result.stars;
  } catch (error) {
    logWarn('Preprocessed star data unavailable, falling back to raw data:', error);
    return null;
  }
}

/**
 * Loads star data from all manifest files, in parallel.
 *
 * @param {Object} [options]
 * @param {function(loaded: number, total: number): void} [options.onProgress]
 *   Called after each file settles.
 * @param {function(count: number, total: number): void} [options.onMissingFiles]
 *   Called when some star files could not be loaded, so the gap can be shown.
 * @returns {Promise<Array>} All loaded and normalized star records.
 */
export async function loadStarData({ onProgress, onMissingFiles } = {}) {
  const timer = startPerformanceMeasure('data.loadStarData');
  try {
    const preprocessedStars = await tryLoadPreprocessedStarData({ onProgress });
    if (preprocessedStars) {
      endPerformanceMeasure(timer, { source: 'preprocessed', stars: preprocessedStars.length });
      return preprocessedStars;
    }

    const manifestResp = await fetchWithTimeout(RAW_MANIFEST_URL);
    if (!manifestResp.ok) {
      logWarn(`Could not load manifest at ${RAW_MANIFEST_URL} (HTTP ${manifestResp.status})`);
      endPerformanceMeasure(timer, { source: 'raw', stars: 0, failed: true });
      return [];
    }

    const fileNames = validateManifestFiles(await manifestResp.json(), RAW_MANIFEST_URL);
    const { stars, failedFiles } = await loadStarFiles({
      fileNames,
      baseUrl: 'data',
      sourceLabel: RAW_MANIFEST_URL,
      onProgress
    });
    if (failedFiles > 0) onMissingFiles?.(failedFiles, fileNames.length);
    endPerformanceMeasure(timer, { source: 'raw', stars: stars.length, failedFiles });
    return stars;
  } catch (error) {
    endPerformanceMeasure(timer, { failed: true });
    logError('Error loading star data:', error);
    return [];
  }
}
