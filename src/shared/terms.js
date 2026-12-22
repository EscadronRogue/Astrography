/**
 * @file Words that explain themselves when they are pointed at. Each one is explained here and nowhere else:
 * what it is, in plain words.
 */
export const TERMS = Object.freeze({
  '3d-map': 'Every star in its true place. The rings show the distance in light-years (LY).',
  'sky-map': 'The whole sky, laid out flat.',
  'sky-globe': 'The whole sky on a ball, seen from outside. Left and right are swapped.',
  'star-cards': 'Pointing at a star shows its card. A click keeps it open.',
  'solid-globe': 'Off: the far side of the sky shines through.',

  'base-equator': 'The plane of the Earth’s equator lies flat, as on star charts.',
  'base-galaxy': 'The disk of the Milky Way lies flat, and 0° points to its center.',
  'base-ecliptic': 'The orbits of the planets lie flat.',

  drift: 'Every star keeps the speed and direction that were measured, for as long as you like.',

  class: 'How hot a star is. From hot to cool: O, B, A, F, G, K, M. Brown dwarfs are L, T and Y, white dwarfs D.',
  'naked-eye': 'Stars that can be seen without a telescope (magnitude 6 or brighter).',
  height: 'How far a star lies above or below the disk of the Milky Way.',
  nearness: 'The nearest stars are the largest.',
  'real-brightness': 'Stars that give more light are stronger. Their distance does not matter.',

  'skip-nearest': 'So many stars closest to a place do not count.',
  coasts: 'Where the number of stars is close to the average: shallow water a little below it, coast a little above.',
  'by-number': 'Connects every star system with its nearest ones.',
  thickness: 'Of the shortest line. Longer ones are thinner.',
  slice: 'A flat cut through the cells in the 3D map.',
  'one-cell': 'Only the cell of the star that is pointed at or clicked.',
  countries: 'Neighbors never share a color.',
  'cell-size': 'From small cells to large ones.',
  'sight-lines': 'A cloud leaves a shadow in the light of these stars. That is how it was found.',
  'cloud-distance': 'Only the farthest possible distance of a cloud is known. It is drawn as close as it can be.',
  'galactic-plane': 'The disk of the Milky Way.',
  ecliptic: 'The plane in which the Earth orbits the Sun.',
  'celestial-equator': 'The plane of the Earth’s equator.',

  brightness: 'How much light the star gives, compared with the Sun.',
  cell: 'The space that is closer to this star system than to any other.',
  place: 'The sea or land that the star lies in.',
  speed: 'How fast the star moves past the Sun.',
  magnitude: 'How bright the star looks from here. Smaller numbers are brighter. The eye sees up to 6.',
  'absolute-magnitude': 'How bright the star would look from 32.6 light-years away. Smaller numbers are brighter.',
  'right-ascension': 'Position in the sky from west to east, in hours.',
  declination: 'Position in the sky from south to north, in degrees.',
  parallax: 'How much the star seems to move as the Earth orbits the Sun, in thousandths of an arcsecond. It gives the distance.'
});
