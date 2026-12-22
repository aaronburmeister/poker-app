import type { Card, Rank, Suit } from '@poker/shared';

/**
 * A fast hand scorer for simulations: 5–7 cards in, one number out, where a higher number
 * is a better hand and equal numbers tie. Agrees with `compareHands(getBestHand(...))` from
 * shared (checked in tests) but skips building descriptions and trying all 21 five-card
 * subsets, so Monte Carlo runs are many times faster.
 *
 * Score layout: hand category (0 high card … 8 straight flush) × 16^5, plus up to five
 * tiebreak ranks of 4 bits each, highest first.
 */

const RANK_NUM: Record<Rank, number> = {
  '2': 0, '3': 1, '4': 2, '5': 3, '6': 4, '7': 5, '8': 6, '9': 7, 'T': 8, 'J': 9, 'Q': 10, 'K': 11, 'A': 12,
};
const SUIT_NUM: Record<Suit, number> = { spades: 0, hearts: 1, diamonds: 2, clubs: 3 };

const CATEGORY = 16 ** 5;

/** Highest straight in a 13-bit rank mask, as the rank of its top card, or -1 */
function straightTop(mask: number): number {
  for (let top = 12; top >= 4; top--) {
    const run = 0b11111 << (top - 4);
    if ((mask & run) === run) return top;
  }
  // The wheel: A-2-3-4-5
  return (mask & 0b1000000001111) === 0b1000000001111 ? 3 : -1;
}

/** Pack up to five ranks, highest first, into the tiebreak bits */
function kickers(ranks: number[]): number {
  let v = 0;
  for (let i = 0; i < 5; i++) v = v * 16 + (ranks[i] ?? 0);
  return v;
}

/** The `n` highest ranks set in a mask */
function topOfMask(mask: number, n: number): number[] {
  const out: number[] = [];
  for (let r = 12; r >= 0 && out.length < n; r--) if (mask & (1 << r)) out.push(r);
  return out;
}

export function scoreHand(cards: Card[]): number {
  const counts = new Array<number>(13).fill(0);
  const suitMasks = [0, 0, 0, 0];
  const suitCounts = [0, 0, 0, 0];
  let mask = 0;
  for (const c of cards) {
    const r = RANK_NUM[c.rank];
    const s = SUIT_NUM[c.suit];
    counts[r]++;
    suitMasks[s] |= 1 << r;
    suitCounts[s]++;
    mask |= 1 << r;
  }

  // Flushes and straight flushes
  for (let s = 0; s < 4; s++) {
    if (suitCounts[s] >= 5) {
      const sf = straightTop(suitMasks[s]);
      if (sf >= 0) return 8 * CATEGORY + kickers([sf]);
      // A flush beats everything below; only quads or a full house could be better
      const flush = 5 * CATEGORY + kickers(topOfMask(suitMasks[s], 5));
      return Math.max(flush, pairedScore(counts, mask, true));
    }
  }

  const straight = straightTop(mask);
  const paired = pairedScore(counts, mask, false);
  if (straight >= 0) return Math.max(4 * CATEGORY + kickers([straight]), paired);
  return paired;
}

/**
 * Score from rank counts alone: quads, full house, trips, two pair, pair or high card.
 * With `onlyAboveFlush`, returns 0 unless the hand is quads or a full house.
 */
function pairedScore(counts: number[], mask: number, onlyAboveFlush: boolean): number {
  const quads: number[] = [], trips: number[] = [], pairs: number[] = [];
  for (let r = 12; r >= 0; r--) {
    if (counts[r] === 4) quads.push(r);
    else if (counts[r] === 3) trips.push(r);
    else if (counts[r] === 2) pairs.push(r);
  }
  const without = (...ranks: number[]) => ranks.reduce((m, r) => m & ~(1 << r), mask);

  if (quads.length) {
    return 7 * CATEGORY + kickers([quads[0], ...topOfMask(without(quads[0]), 1)]);
  }
  if (trips.length && (trips.length > 1 || pairs.length)) {
    // A second set of trips counts as the pair
    const pairRank = Math.max(trips[1] ?? -1, pairs[0] ?? -1);
    return 6 * CATEGORY + kickers([trips[0], pairRank]);
  }
  if (onlyAboveFlush) return 0;
  if (trips.length) return 3 * CATEGORY + kickers([trips[0], ...topOfMask(without(trips[0]), 2)]);
  if (pairs.length >= 2) {
    return 2 * CATEGORY + kickers([pairs[0], pairs[1], ...topOfMask(without(pairs[0], pairs[1]), 1)]);
  }
  if (pairs.length) return 1 * CATEGORY + kickers([pairs[0], ...topOfMask(without(pairs[0]), 3)]);
  return kickers(topOfMask(mask, 5));
}
