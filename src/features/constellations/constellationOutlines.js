/**
 * @file Constellation boundaries as closed outlines.
 */
import { getConstellationBoundaries } from './constellationDataService.js';

let cache = { source: null, outlines: new Map() };

/** Chains the segments of one constellation into a closed outline, or returns null if they do not close. */
export function chainSegments(segments) {
  const byPoint = new Map();
  const addToPoint = (key, segment) => {
    if (!byPoint.has(key)) byPoint.set(key, []);
    byPoint.get(key).push(segment);
  };
  segments.forEach(segment => {
    addToPoint(segment.key1, segment);
    addToPoint(segment.key2, segment);
  });

  const first = segments[0];
  const outline = [{ ra: first.ra1, dec: first.dec1 }];
  const used = new Set([first]);
  let position = { ra: first.ra2, dec: first.dec2 };
  let key = first.key2;
  while (key !== first.key1) {
    outline.push(position);
    const next = byPoint.get(key).find(segment => !used.has(segment));
    if (!next) return null;
    used.add(next);
    const forward = next.key1 === key;
    position = forward ? { ra: next.ra2, dec: next.dec2 } : { ra: next.ra1, dec: next.dec1 };
    key = forward ? next.key2 : next.key1;
  }
  return used.size === segments.length ? outline : null;
}

/** Outlines ({ ra, dec } in radians) by boundary-file abbreviation. */
export function getConstellationOutlines() {
  const boundaries = getConstellationBoundaries();
  if (cache.source === boundaries) return cache.outlines;

  const groups = new Map();
  boundaries.forEach(segment => {
    new Set([segment.const1, segment.const2]).forEach(abbreviation => {
      if (!abbreviation) return;
      const key = abbreviation.toUpperCase();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(segment);
    });
  });

  const outlines = new Map();
  groups.forEach((segments, key) => {
    const outline = chainSegments(segments);
    if (outline) outlines.set(key, outline);
  });
  cache = { source: boundaries, outlines };
  return outlines;
}
