/**
 * @file Everything that can be set, in the order of the sidebar. The panels, the default values and the settings search
 * all come from here, so each kind of control looks and works the same everywhere.
 *
 * Layers have a switch in their title. `about` says in a few words what a layer draws, and `term` names a word of
 * shared/terms.js that explains itself when it is pointed at. `when` leaves a control out while it has no effect.
 */
const amount = (id, label, value, [min, max, step], unit = '', options = {}) => ({ type: 'amount', id, name: id, label, value, min, max, step, unit, ...options });
const opacity = (id, value, options = {}) => amount(id, 'Opacity', value, [0, 100, 1], '%', options);
const check = (id, label, isOn = false, options = {}) => ({ type: 'check', id, name: id, label, isOn, ...options });
/** Something of a layer that exists only in parts. The switch in its title turns all of them on or off. */
const part = (id, label, isOn = false, options = {}) => check(id, label, isOn, { isPart: true, ...options });
/** One of a few. Options are [id, value, label, term], the first one is the default. */
const choice = (name, label, options, extra = {}) => ({
  type: 'choice', name, label, options: options.map(([id, value, text, term]) => ({ id, value, label: text, term })), ...extra
});
/** Room for something that is built elsewhere. */
const slot = id => ({ type: 'slot', id });
/** Says when a setting cannot do what its number suggests. */
/** The name of a star. */
const star = (id, label, value = '') => ({ type: 'star', id, name: id, label, value });
const note = id => ({ type: 'note', id });
/** Shown while controls that `only` work from the Sun or today are switched off. */
const onlyNote = (only, text) => ({ type: 'only-note', only, text });
const divider = { type: 'divider' };

const PERCENT = [1, 50, 1];

export const SETTINGS = Object.freeze([
  {
    // A single panel needs no title above it.
    title: null,
    panels: [{
      id: 'panel-maps',
      title: 'Maps',
      controls: [
        check('map-true', '3D map', true, { name: 'map-projection' }),
        check('map-equirectangular', 'Sky map', true, { name: 'map-projection' }),
        check('map-globe', 'Sky globe', true, { name: 'map-projection' }),
        divider,
        choice('base-plane', 'Base plane', [
          ['base-equator', 'equator', 'Equator', 'base-equator'], ['base-galaxy', 'galaxy', 'Galaxy', 'base-galaxy'], ['base-ecliptic', 'ecliptic', 'Ecliptic', 'base-ecliptic']
        ]),
        check('show-grid', 'Grid and distances', true),
        check('show-legend', 'Legend', true),
        check('enable-star-interactions', 'Star cards', true, { term: 'star-cards' }),
        check('globe-opaque-surface', 'Solid globe', true, { term: 'solid-globe' })
      ]
    }]
  },
  {
    title: 'Stars',
    panels: [
      {
        id: 'panel-distance',
        title: 'Distance',
        controls: [
          { type: 'span', label: 'Distance', unit: 'LY', min: 0, max: 100, step: 1, ends: [{ id: 'min-distance', label: 'Nearest', value: 0 }, { id: 'max-distance', label: 'Farthest', value: 20 }] },
          note('distance-note')
        ]
      },
      {
        id: 'panel-time',
        title: 'Time',
        about: 'The stars drift on, and all else follows.',
        words: 'years future past motion',
        controls: [amount('time', 'Years', 0, [-50000, 50000, 1000], '', { term: 'drift' }), note('time-note')]
      },
      {
        id: 'panel-classes',
        title: 'Shown Stars',
        words: 'spectral types visibility',
        controls: [
          choice('stars-shown', 'Show', [['stars-shown-all', 'all', 'All'], ['stars-shown-visible', 'visible', 'Naked Eye', 'naked-eye']]),
          slot('stellar-class-selection-container')
        ]
      },
      {
        id: 'panel-appearance',
        title: 'Star Look',
        words: 'appearance',
        controls: [
          choice('color', 'Color', [
            ['color-stellar-class', 'stellar-class', 'Class', 'class'],
            ['color-constellation', 'constellation', 'Constellation'],
            ['color-galactic-plane', 'galactic-plane', 'Height', 'height']
          ]),
          choice('size', 'Size', [['size-stellar-class', 'stellar-class', 'Class', 'class'], ['size-distance', 'distance', 'Nearness', 'nearness']]),
          choice('opacity', 'Brightness', [['opacity-absolute-mag', 'absolute-magnitude', 'Real', 'real-brightness'], ['opacity-75', '75', 'Equal']]),
          opacity('star-opacity', 100)
        ],
        more: [slot('star-sizes')]
      },
      {
        id: 'panel-names',
        title: 'Star Names',
        layer: 'show-star-names',
        isOn: true,
        words: 'labels',
        controls: [check('show-distance-in-labels', 'With distance', true), opacity('star-name-opacity', 100)],
        more: [slot('name-sizes')]
      }
    ]
  },
  {
    title: 'Crowded and Empty Space',
    panels: [
      {
        id: 'panel-density',
        title: 'Density',
        layer: 'enable-density-filter',
        about: 'How many stars surround each place.',
        words: 'crowded',
        controls: [
          amount('density', 'Count within', 10, [1, 20, 1], 'LY'),
          amount('density-top', 'Most crowded', 10, PERCENT, '%', { name: 'density-top-percent' }),
          amount('density-bottom', 'Emptiest', 10, PERCENT, '%', { name: 'density-bottom-percent' }),
          opacity('density-opacity', 100),
          note('density-note')
        ],
        more: [
          amount('density-tolerance', 'Skip nearest', 0, [0, 10, 1], '', { term: 'skip-nearest' }),
          amount('density-cell', 'Block size', 3, [1, 12, 0.5], 'LY', { name: 'density-cell-size' })
        ]
      },
      {
        id: 'panel-isolation',
        title: 'Isolation',
        layer: 'enable-isolation-filter',
        about: 'How far each place is from the nearest star.',
        words: 'isolated lonely void',
        controls: [amount('isolation', 'Farther than', 5, [1, 20, 0.5], 'LY'), opacity('isolation-opacity', 100), note('isolation-note')],
        more: [
          amount('isolation-tolerance', 'Skip nearest', 0, [0, 10, 1], '', { term: 'skip-nearest' }),
          amount('isolation-cell', 'Block size', 3, [1, 12, 0.5], 'LY', { name: 'isolation-cell-size' })
        ]
      },
      {
        id: 'panel-places',
        title: 'Seas and Continents',
        layer: 'enable-places',
        about: 'Few stars make a sea, many make land.',
        words: 'geography landscape islands oceans',
        controls: [
          check('show-land', 'Land', true),
          check('show-seas', 'Seas', true),
          check('show-margins', 'Shallows and coasts', false, { term: 'coasts' }),
          check('show-place-names', 'Names', true),
          check('cut-places', 'Cut open in 3D'),
          amount('place-height', 'Cut height', 0, [-18, 18, 1], 'LY', { when: 'cut-places', reach: 0.9 }),
          opacity('place-opacity', 85),
          slot('place-list')
        ]
      }
    ]
  },
  {
    title: 'Neighbors',
    panels: [
      {
        id: 'panel-connections',
        title: 'Connections',
        layer: 'enable-connections',
        about: 'Lines between neighboring stars.',
        controls: [
          choice('connection-mode', 'Connect', [['connection-mode-distance', 'distance', 'By Distance'], ['connection-mode-k-nearest', 'k-nearest', 'By Number', 'by-number']]),
          amount('connection', 'Up to', 7, [1, 50, 0.5], 'LY', { name: 'connections', when: 'connection-mode-distance' }),
          amount('connection-k', 'Nearest', 3, [1, 20, 1], '', { name: 'connection-k-nearest', when: 'connection-mode-k-nearest' }),
          check('show-connection-distances', 'Distances', true),
          opacity('connection-opacity', 60)
        ],
        more: [
          amount('connection-width', 'Thickness', 2.5, [1, 10, 0.5], 'px', { term: 'thickness' }),
          amount('connection-softness', 'Softness', 20, [0, 100, 1], '%'),
          amount('connection-label-size', 'Text size', 1, [0.5, 3, 0.1], '×')
        ]
      },
      {
        id: 'panel-route',
        title: 'Route',
        layer: 'show-route',
        about: 'The shortest way over the stars in between.',
        words: 'path travel jumps',
        controls: [
          star('route-from', 'From', 'Sol'),
          star('route-to', 'To'),
          amount('route-jump', 'Longest jump', 8, [1, 30, 0.5], 'LY'),
          slot('route-stops'),
          opacity('route-opacity', 90)
        ]
      },
      {
        id: 'panel-territories',
        title: 'Star Cells',
        layer: 'show-territories',
        about: 'Every place belongs to its nearest star.',
        words: 'voronoi space around each star territories',
        controls: [
          choice('territory-view', 'Show', [
            ['territory-view-map', 'map', 'All'], ['territory-view-slice', 'slice', 'Slice', 'slice'], ['territory-view-single', 'single', 'One', 'one-cell']
          ]),
          choice('territory-color', 'Color', [
            ['territory-color-political', 'political', 'Country', 'countries'], ['territory-color-space', 'space', 'Size', 'cell-size'], ['territory-color-star', 'star', 'Star']
          ]),
          amount('territory-distance', 'Stars within', 15, [5, 30, 1], 'LY', { when: '!territory-view-single' }),
          amount('territory-height', 'Slice height', 0, [-20, 20, 1], 'LY', { when: 'territory-view-slice' }),
          amount('territory-gap', 'Gaps in 3D', 0, [0, 60, 5], '%', { when: 'territory-view-map' }),
          opacity('territory-opacity', 60)
        ]
      },
      {
        id: 'panel-empires',
        title: 'Empires',
        layer: 'show-empires',
        about: 'The cells of their stars form one territory.',
        words: 'star empires territory emblem flag',
        controls: [slot('empire-list'), slot('empire-editor'), opacity('empire-opacity', 65, { min: 10 })]
      }
    ]
  },
  {
    title: 'Sky',
    panels: [
      {
        id: 'panel-constellations',
        title: 'Constellations',
        controls: [
          onlyNote('sun', 'Only seen from the Sun.'),
          part('show-constellation-boundaries', 'Borders', true, { only: 'sun' }),
          part('show-constellation-names', 'Names', true, { only: 'sun' }),
          part('show-constellation-overlay', 'Colored areas', false, { only: 'sun' }),
          amount('constellation-line-opacity', 'Border opacity', 40, [0, 100, 1], '%'),
          amount('constellation-name-opacity', 'Name opacity', 80, [0, 100, 1], '%')
        ],
        more: [amount('constellation-line-width', 'Border width', 1, [0.5, 5, 0.1], 'px')]
      },
      {
        id: 'panel-clouds',
        title: 'Gas Clouds',
        about: 'Thin gas, found by the starlight it blocks.',
        words: 'dust interstellar',
        controls: [
          onlyNote('today', 'Only known for today.'),
          slot('dust-cloud-selection-container'),
          check('show-cloud-names', 'Names', true),
          check('show-sight-lines', 'Lines to stars behind', false, { term: 'sight-lines' }),
          opacity('cloud-opacity', 70)
        ]
      },
      {
        id: 'panel-planes',
        title: 'Planes',
        words: 'reference galaxy',
        controls: [
          onlyNote('sun', 'The ecliptic and the equator are only seen from the Sun.'),
          part('show-galactic-plane', 'Galactic plane', false, { term: 'galactic-plane' }),
          part('show-ecliptic-plane', 'Ecliptic', false, { term: 'ecliptic', only: 'sun' }),
          part('show-celestial-equator', 'Celestial equator', false, { term: 'celestial-equator', only: 'sun' }),
          opacity('plane-opacity', 50)
        ]
      }
    ]
  }
]);

export const PANELS = SETTINGS.flatMap(({ panels }) => panels);
const CONTROLS = PANELS.flatMap(({ controls, more = [] }) => [...controls, ...more]);

/** The default of every amount and choice by its name, for whatever a form does not say. */
export const DEFAULTS = Object.freeze(Object.fromEntries(CONTROLS.flatMap(control => {
  if (control.type === 'amount' || control.type === 'star') return [[control.name, control.value]];
  if (control.type === 'span') return control.ends.map(({ id, value }) => [id, value]);
  return control.type === 'choice' ? [[control.name, control.options[0].value]] : [];
})));
