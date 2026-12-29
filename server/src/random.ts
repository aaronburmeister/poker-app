/**
 * Like Math.random, but nobody can work out the next number from earlier ones. For anything
 * players could gain by predicting: the deck, room codes and secret personalities.
 */
export function secureRandom(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}
