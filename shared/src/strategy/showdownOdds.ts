import type { Card } from '../types';
import { cardId, FULL_DECK } from './equity';
import { scoreHand } from './fastEval';

/**
 * Each player's chance of ending up with the best hand once all the live hands are face up,
 * as during an all-in runout. A split counts as a share (two players tying get half each),
 * so the chances add up to 1.
 *
 * With one or two cards to come every possible board is tried, so the answer is exact.
 * Before the flop there are over a million, so it samples them instead. The sample depends
 * only on the cards, so everyone at the table sees the same numbers.
 *
 * Folded cards are left out, since the table doesn't know them.
 */

/** Boards sampled before the flop: within about 0.7 points of the exact answer, 19 times in 20 */
const SAMPLES = 20_000;

export function showdownOdds(hands: Record<string, Card[]>, board: Card[]): Record<string, number> {
  const ids = Object.keys(hands);
  const known = [...board, ...ids.flatMap(id => hands[id])].map(cardId);
  const taken = new Set(known);
  const deck = FULL_DECK.filter(c => !taken.has(cardId(c)));

  const shares = ids.map(() => 0);
  let boards = 0;
  const tally = (toCome: Card[]) => {
    const scores = ids.map(id => scoreHand([...hands[id], ...board, ...toCome]));
    const best = Math.max(...scores);
    const winners = scores.filter(s => s === best).length;
    scores.forEach((s, i) => { if (s === best) shares[i] += 1 / winners; });
    boards++;
  };

  const missing = 5 - board.length;
  if (missing === 0) {
    tally([]);
  } else if (missing === 1) {
    for (const card of deck) tally([card]);
  } else if (missing === 2) {
    for (let i = 1; i < deck.length; i++) for (let j = 0; j < i; j++) tally([deck[i], deck[j]]);
  } else {
    const random = seededRandom(known.join());
    for (let n = 0; n < SAMPLES; n++) {
      // Shuffle only as many cards as the board needs
      for (let i = 0; i < missing; i++) {
        const j = i + Math.floor(random() * (deck.length - i));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      tally(deck.slice(0, missing));
    }
  }
  return Object.fromEntries(ids.map((id, i) => [id, shares[i] / boards]));
}

/** Random numbers that are always the same for the same seed (FNV-1a hash into mulberry32) */
function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
