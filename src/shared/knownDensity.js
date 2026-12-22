/** Known systems per cubic light-year. Beyond 20 LY many of the faintest ones have not been found yet. */
export function getKnownDensity(distance) {
  return 2.25e-3 + (3.1e-3 - 2.25e-3) / (1 + Math.exp(distance - 20));
}
