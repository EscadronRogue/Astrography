/**
 * @file Matches the star names of the dust cloud files with the star catalogue.
 */
import { tidyStarName } from '../../data/starCorrections.js';

export function normalizeCloudStarName(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Cloud file name → catalogue name, for stars listed under another name (same position and distance). */
const CATALOGUE_NAMES = Object.freeze({
  'ev lac': 'ev lacertae',
  'hd 22468': 'hr 1099',
  'hd 82443': 'hd 82443 a',
  'hd 97334': 'hd 97334 a',
  'hd 220140': 'hd 220140 a',
  procyon: 'procyon a'
});

/** Name of a cloud file entry as the catalogue spells it, normalized. */
export function getCloudEntryName(entry) {
  const name = normalizeCloudStarName(tidyStarName(String(entry['Star Name'] || entry.starName || entry.name || '')));
  return CATALOGUE_NAMES[name] ?? name;
}
