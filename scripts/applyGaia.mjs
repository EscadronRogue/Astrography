/**
 * What was found out about the stars of the catalogue with the help of Gaia: how they move (data/motions.json), and which of
 * them are not near the Sun at all (data/falseStars.json).
 */
export function applyGaia(stars, { motions, falseStars }) {
  const numbers = new Set(falseStars.map(number => `Gaia ${number}`));
  const getNumber = ({ Common_name_of_the_star: name }) => name.replace(/^Gaia E?DR[23] /, 'Gaia ');
  return stars.filter(star => !numbers.has(getNumber(star))).map(star => (motions[star.starId] ? { ...star, motion: motions[star.starId] } : star));
}
