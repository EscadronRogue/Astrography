/**
 * @file Finds the seas and continents of another year beside the page, so that it can still be used meanwhile.
 */
import { createConstellationFinder, findPlaces } from './findPlaces.js';

self.addEventListener('message', ({ data: { systems, directions } }) => {
  try {
    self.postMessage({ landscape: findPlaces(systems, createConstellationFinder(directions)) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
});
