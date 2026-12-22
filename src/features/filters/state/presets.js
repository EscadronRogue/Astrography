/**
 * @file Ready-made maps. Each one is what differs from the defaults, by the ids of the settings. The pictures in
 * `images/presets/` are made from them by scripts/makePresetPictures.mjs.
 */
const PLAIN_SKY = Object.freeze({ 'show-constellation-boundaries': false, 'show-constellation-names': false });
/** For maps on which there is a lot to see without the names of stars. */
const NAMELESS = Object.freeze({ ...PLAIN_SKY, 'show-star-names': false });

export const PRESETS = Object.freeze([
  { id: 'stars', title: 'Nearby Stars', settings: {} },
  { id: 'landscape', title: 'Seas and Land', settings: { ...NAMELESS, 'enable-places': true } },
  { id: 'relief', title: 'Cut Open', settings: { ...NAMELESS, 'enable-places': true, 'show-margins': true, 'cut-places': true } },
  { id: 'network', title: 'Network', settings: { ...PLAIN_SKY, 'enable-connections': true, 'show-connection-distances': false } },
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
    // Clouds are a list, so they are called by the name that they share.
    const inputs = form.querySelectorAll(`[id="${id}"], [name="${id}"]`);
    inputs.forEach(input => {
      if (typeof value === 'boolean') input.checked = value;
      else input.value = value;
    });
  });
}
