/**
 * @file Shared constants used across the Astrography project.
 * Centralizes magic numbers and strings to improve maintainability.
 */

/** Radius of the globe projection sphere in scene units. */
export const GLOBE_RADIUS = 100;

/** Default star color when no classification is available. */
export const DEFAULT_STAR_COLOR = '#FFFFFF';

/** Small epsilon to prevent division by zero in floating-point math. */
export const EPSILON = 1e-10;

/** The name used to filter out the Sun from projected maps. */
export const SOL_STAR_NAME = 'Sol';

/** Recognized Morgan-Keenan stellar spectral classes. */
export const STELLAR_CLASSES = Object.freeze(['O', 'B', 'A', 'D', 'F', 'G', 'K', 'M', 'L', 'T', 'Y']);

/** Set version of STELLAR_CLASSES for O(1) lookups. */
export const STELLAR_CLASS_SET = new Set(STELLAR_CLASSES);

/** Human-readable names for each stellar class. */
export const STELLAR_CLASS_NAMES = Object.freeze({
  O: 'Blue',
  B: 'Blue-white',
  A: 'White',
  D: 'White dwarfs',
  F: 'Yellow-white',
  G: 'Yellow, Sun-like',
  K: 'Orange',
  M: 'Red',
  L: 'Warm brown dwarfs',
  T: 'Cool brown dwarfs',
  Y: 'Coldest brown dwarfs',
  Other: 'No spectral class'
});

/** Slider range defaults for stellar class star/label size. */
export const STELLAR_SIZE_SLIDER = Object.freeze({
  min: 0.1,
  max: 15,
  step: 0.1
});

/** Distance scaling multiplier for size-by-distance filter. */
export const DISTANCE_SIZE_SCALE = 5;

/** Naked-eye visibility limit (apparent magnitude). */
export const NAKED_EYE_MAGNITUDE_LIMIT = 6;

/** Minimum opacity floor for magnitude-based opacity: the faintest stars must stay findable. */
export const MIN_MAGNITUDE_OPACITY = 0.25;

/** Star colors farthest north and south of the galactic plane. */
export const GALACTIC_NORTH_COLOR = '#ff5a4f';
export const GALACTIC_SOUTH_COLOR = '#4f7dff';

/**
 * Beyond this distance from the Sun the catalogue is almost empty (71 stars from
 * 95 to 100 LY, where about 1,300 would be expected), so anything measured from star
 * counts there would describe the catalogue, not space.
 */
export const CATALOGUE_COMPLETE_LIMIT_LY = 95;

/** Known gas clouds: name, Latin name for the maps, data file and color on every map. */
export const DUST_CLOUDS = Object.freeze([
  { name: 'Aquila', latin: 'Nubes Aquilae', file: 'data/Aquila_cloud_data.json', color: '#4dd8ff' },
  { name: 'Auriga', latin: 'Nubes Aurigae', file: 'data/Auriga_cloud_data.json', color: '#ff5ca8' },
  { name: 'Blue', latin: 'Nubes Caerulea', file: 'data/Blue_cloud_data.json', color: '#5b8cff' },
  { name: 'Ceti', latin: 'Nubes Ceti', file: 'data/Ceti_cloud_data.json', color: '#ff8fd0' },
  { name: 'Dorado', latin: 'Nubes Doradus', file: 'data/Dorado_cloud_data.json', color: '#3ddc84' },
  { name: 'Eridani', latin: 'Nubes Eridani', file: 'data/Eridani_cloud_data.json', color: '#a97bff' },
  { name: 'Galactic', latin: 'Nubes Galactica', file: 'data/Galactic_cloud_data.json', color: '#ffe14d' },
  { name: 'Gemini', latin: 'Nubes Geminorum', file: 'data/Gemini_cloud_data.json', color: '#ff9d8a' },
  { name: 'Hyades', latin: 'Nubes Hyadum', file: 'data/Hyades_cloud_data.json', color: '#dcb0ff' },
  { name: 'Leo', latin: 'Nubes Leonis', file: 'data/Leo_cloud_data.json', color: '#c98a5a' },
  { name: 'Local Interstellar', latin: 'Nubes Interstellaris Localis', file: 'data/Local_interstellar_cloud.json', color: '#d5dcec' },
  { name: 'Microscopi', latin: 'Nubes Microscopii', file: 'data/Microscopi_cloud_data.json', color: '#ffa033' },
  { name: 'North Galactic Pole', latin: 'Nubes Poli Galactici Borealis', file: 'data/North_Galactic_Pole_cloud_data.json', color: '#8cf0cf' },
  { name: 'Ophiuchus', latin: 'Nubes Ophiuchi', file: 'data/Ophiuchus_cloud_data.json', color: '#8be04e' },
  { name: 'Vela', latin: 'Nubes Velorum', file: 'data/Vela_cloud_data.json', color: '#f06bff' }
]);

/** Width of exported pictures (8K) and the most that either side may have. */
export const EXPORT_TARGET_WIDTH = 7680;
export const EXPORT_MAX_SIDE = 8192;

/** Data loading timeout (ms). */
export const DATA_LOAD_TIMEOUT = 30000;
