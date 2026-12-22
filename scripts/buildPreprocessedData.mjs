import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { validateManifestFiles, validateStarBatch } from '../src/data/dataValidation.js';
import { normalizeStarRecord } from '../src/data/loaders/loadStarData.js';
import { dropDuplicateStars } from '../src/data/starCorrections.js';
import { addMotion } from './addMotion.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PREPROCESSED_DATA_DIR = 'data/preprocessed';
const sourceManifestPath = join(root, 'data', 'manifest.json');
const targetDir = join(root, PREPROCESSED_DATA_DIR);
const targetManifestPath = join(targetDir, 'manifest.json');

function stableStringify(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** One record per line: a third of the size of indented JSON, and still easy to diff. */
function stringifyRecords(records) {
  return `[\n${records.map(record => JSON.stringify(record)).join(',\n')}\n]\n`;
}

function hashText(text) {
  return createHash('sha256').update(text).digest('hex');
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

function getPreprocessedFileName(sourceFile) {
  return sourceFile.replace(/\.json$/i, '.normalized.json');
}

async function main() {
  const sourceManifest = await readJson(sourceManifestPath);
  const sourceFiles = validateManifestFiles(sourceManifest, 'data/manifest.json');
  await mkdir(targetDir, { recursive: true });

  const batches = await Promise.all(sourceFiles.map(async sourceFile => {
    const sourceText = await readFile(join(root, 'data', sourceFile), 'utf8');
    const batch = validateStarBatch(JSON.parse(sourceText), `data/${sourceFile}`);
    return { sourceFile, sourceText, stars: batch.map(normalizeStarRecord) };
  }));
  // The source has no motions, see scripts/findMotions.mjs.
  const motions = await readJson(join(root, 'data', 'motions.json'));
  // A star can be listed twice in different files.
  const uniqueStars = new Map(dropDuplicateStars(batches.flatMap(({ stars }) => stars)).map(star => [star.starId, star]));

  const generatedFiles = [];
  let totalStars = 0;

  for (const { sourceFile, sourceText, stars } of batches) {
    const normalized = [];
    stars.forEach(({ starId }) => {
      const star = uniqueStars.get(starId);
      if (!star) return;
      normalized.push(addMotion(star, motions));
      uniqueStars.delete(starId);
    });
    const targetFile = getPreprocessedFileName(sourceFile);
    const targetPath = join(targetDir, targetFile);
    const text = stringifyRecords(normalized);
    await mkdir(dirname(targetPath), { recursive: true });
    await writeFile(targetPath, text);
    generatedFiles.push({
      file: targetFile,
      source: `../${sourceFile}`,
      sourceSha256: hashText(sourceText),
      sha256: hashText(text),
      records: normalized.length
    });
    totalStars += normalized.length;
  }

  const manifest = {
    version: 2,
    generatedBy: 'scripts/buildPreprocessedData.mjs',
    sourceManifest: '../manifest.json',
    totalStars,
    files: generatedFiles
  };
  await writeFile(targetManifestPath, stableStringify(manifest));
  console.log(`Generated ${generatedFiles.length} preprocessed star files with ${totalStars} stars.`);
}

main().catch(error => {
  console.error(error?.stack || error?.message || String(error));
  process.exit(1);
});
