/**
 * @file What the app currently shows. Shared by the filters, maps, tooltip and exports.
 */
export const state = {
  /** All stars of the catalogue. */
  cachedStars: null,
  /** Star the maps are seen from; null is the Sun. */
  viewpointStar: null,
  /** Star with the ring around it and its tooltip pinned. */
  selectedStarData: null,
  /** Settings of the latest filter run. */
  filters: null,
  /** Stars and connections on the 3D map. */
  currentFilteredStars: [],
  currentConnections: [],
  currentRoute: null,
  /** The same without the viewpoint star, which has no direction on the sky. */
  currentGlobeFilteredStars: [],
  currentGlobeConnections: []
};
