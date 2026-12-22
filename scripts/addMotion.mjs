/** Adds the measured motion of its system to a star, if there is one in data/motions.json. */
export const addMotion = (star, motions) => (motions[star.starId] ? { ...star, motion: motions[star.starId] } : star);
