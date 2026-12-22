/**
 * @file Ready-made maps. Each one is what differs from the defaults, by the ids of the settings. The pictures in
 * `images/presets/` are made from them by scripts/makePresetPictures.mjs.
 */
const PLAIN_SKY = Object.freeze({ 'show-constellation-boundaries': false, 'show-constellation-names': false });
/** For maps on which there is a lot to see without the names of stars. */
const NAMELESS = Object.freeze({ ...PLAIN_SKY, 'show-star-names': false });

/** The whole landscape, with shallow water and coasts between the seas and the land. */
const LANDSCAPE = Object.freeze({ ...NAMELESS, 'enable-places': true, 'show-margins': true });
const CUT_OPEN = Object.freeze({ ...LANDSCAPE, 'cut-places': true });

export const PRESETS = Object.freeze([
  { id: 'stars', title: 'Nearby Stars', settings: {} },
  { id: 'landscape', title: 'Seas and Land', settings: LANDSCAPE },
  { id: 'relief', title: 'Cut Open', settings: CUT_OPEN },
  { id: 'far-seas', title: 'Far Seas', settings: { ...CUT_OPEN, 'max-distance-slider': 60 } },
  { id: 'future', title: 'Future Seas', settings: { ...CUT_OPEN, 'time-slider': 50000 } },
  { id: 'crowds', title: 'Star Crowds', settings: { ...NAMELESS, 'enable-density-filter': true } },
  {
    id: 'milky-way',
    title: 'Milky Way',
    settings: { ...NAMELESS, 'max-distance-slider': 60, 'base-galaxy': true, 'show-galactic-plane': true, 'color-galactic-plane': true, 'opacity-75': true }
  },
  { id: 'network', title: 'Network', settings: { ...PLAIN_SKY, 'enable-connections': true, 'show-connection-distances': false } },
  // Every star is linked to its nearest neighbor.
  {
    id: 'chains',
    title: 'Star Chains',
    settings: {
      ...NAMELESS, 'max-distance-slider': 40, 'enable-connections': true, 'connection-mode-k-nearest': true, 'connection-k-slider': 1,
      'show-connection-distances': false
    }
  },
  { id: 'suns', title: 'Sunlike Stars', settings: { ...PLAIN_SKY, 'max-distance-slider': 50, 'stellar-class-show-star': ['G'], 'opacity-75': true } },
  { id: 'clouds', title: 'Gas Clouds', settings: { ...NAMELESS, 'dust-clouds': true } },
  { id: 'night-sky', title: 'Night Sky', settings: { 'max-distance-slider': 100, 'stars-shown-visible': true, 'show-constellation-overlay': true, 'show-star-names': false } },
  { id: 'empires', title: 'Empires', settings: { ...NAMELESS, 'show-empires': true } }
]);

/** What a preset leaves alone: which maps there are, and how the page works. */
const KEPT = Object.freeze(['map-true', 'map-equirectangular', 'map-globe', 'show-legend', 'enable-star-interactions', 'enable-save-presets']);

/** Brings a form to a preset. Whoever calls this has to say that it has changed. */
export function applyPreset(form, { settings }) {
  const kept = KEPT.map(id => [id, form.querySelector(`#${id}`)]).filter(([, input]) => input).map(([, input]) => [input, input.checked]);
  form.reset();
  kept.forEach(([input, isChecked]) => { input.checked = isChecked; });
  Object.entries(settings).forEach(([id, value]) => {
    // Clouds and classes are lists, so they are called by the name that they share. An array says which of them are on.
    const inputs = form.querySelectorAll(`[id="${id}"], [name="${id}"]`);
    inputs.forEach(input => {
      if (Array.isArray(value)) input.checked = value.includes(input.value);
      else if (typeof value === 'boolean') input.checked = value;
      else input.value = value;
    });
  });
}
