/**
 * @file Finds the seas and continents of another year, distance or viewpoint beside the page, so that it can still be used meanwhile.
 */
import { createConstellationFinder, findPlaces } from './findPlaces.js';

self.addEventListener('message', ({ data: { surroundings, directions } }) => {
  try {
    self.postMessage({ landscape: findPlaces(surroundings, createConstellationFinder(directions)) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
});
