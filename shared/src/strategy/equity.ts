import { RANKS_HIGH_TO_LOW } from '../ranges';
import type { Card, Rank, Suit } from '../types';
import { scoreHand } from './fastEval';

/**
 * Monte Carlo equity: deal each opponent a hand from their assumed range, run out the
 * board, and count how often we win (a split counts as our share). Uses Math.random unless
 * given another source, so seeded runs stay deterministic.
 */

const SUITS: Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
export const FULL_DECK: Card[] = RANKS_HIGH_TO_LOW.flatMap(rank => SUITS.map(suit => ({ rank, suit })));

export const cardId = (c: Card) => `${c.rank}${c.suit[0]}`;

/** Two hole cards */
export type Combo = [Card, Card];

/** Every two-card combo a hand key stands for: "AKs" → 4, "AKo" → 12, "QQ" → 6 */
function combosOf(key: string): Combo[] {
  const r1 = key[0] as Rank, r2 = key[1] as Rank;
  const out: Combo[] = [];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      if (r1 === r2 ? j <= i : (key[2] === 's') !== (i === j)) continue;
      out.push([{ rank: r1, suit: SUITS[i] }, { rank: r2, suit: SUITS[j] }]);
    }
  }
  return out;
}

const comboCache = new WeakMap<Set<string>, Combo[]>();

/** Every combo in a range of hand keys */
export function combosOfRange(range: Set<string>): Combo[] {
  let combos = comboCache.get(range);
  if (!combos) {
    combos = [...range].flatMap(combosOf);
    comboCache.set(range, combos);
  }
  return combos;
}

function pick<T>(items: T[], random: () => number): T {
  return items[Math.floor(random() * items.length)];
}

/**
 * Our share of the pot (0–1) against one opponent per range, on the given board.
 * Pass an empty board preflop. Opponents whose whole range is blocked by known cards
 * are dealt random cards instead.
 */
export function estimateEquity(
  myCards: Card[],
  board: Card[],
  opponentRanges: Set<string>[],
  iterations = 400,
): number {
  return estimateEquityVsCombos(myCards, board, opponentRanges.map(combosOfRange), iterations);
}

/** One layer of the pot, and which opponents (by index) can win it */
export interface PotLayer {
  amount: number;
  rivals: number[];
}

/** As estimateEquity, with each opponent's range given as exact combos */
export function estimateEquityVsCombos(
  myCards: Card[],
  board: Card[],
  opponentCombos: Combo[][],
  iterations = 400,
  random: () => number = Math.random,
): number {
  return simulateShare(myCards, board, opponentCombos, iterations, random).share;
}

export interface SimulatedShare {
  /** Our average share of the pot, 0–1. With layers, each counts by its size */
  share: number;
  /** How often we split at least part of it, 0–1 */
  split: number;
}

/**
 * The simulation behind estimateEquityVsCombos. Give `layers` when there are side pots:
 * someone all-in for less can beat us for the main pot while we still win the side pot.
 */
export function simulateShare(
  myCards: Card[],
  board: Card[],
  opponentCombos: Combo[][],
  iterations: number,
  random: () => number,
  layers: PotLayer[] = [{ amount: 1, rivals: opponentCombos.map((_, i) => i) }],
): SimulatedShare {
  const total = layers.reduce((s, l) => s + l.amount, 0);
  const known = new Set([...myCards, ...board].map(cardId));
  const live = FULL_DECK.filter(c => !known.has(cardId(c)));
  const rangeCombos = opponentCombos.map(combos =>
    combos.filter(([a, b]) => !known.has(cardId(a)) && !known.has(cardId(b))),
  );

  let share = 0;
  let splits = 0;
  let runs = 0;
  for (let it = 0; it < iterations; it++) {
    const used = new Set<string>();
    const opponents: Card[][] = [];
    let ok = true;
    for (const combos of rangeCombos) {
      let hand: Card[] | undefined;
      // A few tries to find a combo that doesn't clash with cards already dealt this run
      for (let t = 0; t < 8 && !hand && combos.length > 0; t++) {
        const c = pick(combos, random);
        if (!used.has(cardId(c[0])) && !used.has(cardId(c[1]))) hand = c;
      }
      if (!hand) {
        const free = live.filter(c => !used.has(cardId(c)));
        if (free.length < 2) { ok = false; break; }
        const a = pick(free, random);
        const b = pick(free.filter(c => c !== a), random);
        hand = [a, b];
      }
      hand.forEach(c => used.add(cardId(c)));
      opponents.push(hand);
    }
    if (!ok) continue;

    const runout = [...board];
    while (runout.length < 5) {
      const c = pick(live, random);
      if (used.has(cardId(c))) continue;
      used.add(cardId(c));
      runout.push(c);
    }

    const mine = scoreHand([...myCards, ...runout]);
    const theirs = opponents.map(opp => scoreHand([...opp, ...runout]));
    let split = false;
    for (const layer of layers) {
      let best = 1; // how many hands tie for best, counting ours
      let lost = false;
      for (const i of layer.rivals) {
        if (theirs[i] > mine) { lost = true; break; }
        if (theirs[i] === mine) best++;
      }
      if (lost) continue;
      share += layer.amount / total / best;
      if (best > 1) split = true;
    }
    if (split) splits++;
    runs++;
  }
  return runs > 0 ? { share: share / runs, split: splits / runs } : { share: 0, split: 0 };
}

/** One opponent on the river: few enough hands to check them all, so the answer is exact */
export function riverShare(myCards: Card[], board: Card[], combos: Combo[]): SimulatedShare {
  const known = new Set([...myCards, ...board].map(cardId));
  const mine = scoreHand([...myCards, ...board]);
  let n = 0, won = 0, tied = 0;
  for (const c of combos) {
    if (known.has(cardId(c[0])) || known.has(cardId(c[1]))) continue;
    const theirs = scoreHand([...c, ...board]);
    n++;
    if (mine > theirs) won++;
    else if (mine === theirs) tied++;
  }
  return n > 0 ? { share: (won + tied / 2) / n, split: tied / n } : { share: 0, split: 0 };
}

const preflopCache = new Map<string, number>();
const PREFLOP_CACHE_LIMIT = 20_000;

/**
 * Preflop equity against opponents holding the top `widths` of hands (see topRange).
 * Before the flop only the hand key matters, not the exact suits, so results are cached:
 * a spot seen once is free the next time, and the same spot always gets the same answer.
 */
export function preflopEquity(myCards: Card[], widths: number[], toRange: (w: number) => Set<string>): number {
  const rounded = widths.map(w => Math.round(w * 200) / 200).sort((a, b) => a - b);
  const key = `${handKeyOf(myCards)}|${rounded.join(',')}`;
  let eq = preflopCache.get(key);
  if (eq === undefined) {
    eq = estimateEquity(canonical(myCards), [], rounded.map(toRange), 600);
    if (preflopCache.size >= PREFLOP_CACHE_LIMIT) preflopCache.clear();
    preflopCache.set(key, eq);
  }
  return eq;
}

/** "AKs", "QQ", "T9o" */
function handKeyOf(cards: Card[]): string {
  const [a, b] = [...cards].sort((x, y) => RANKS_HIGH_TO_LOW.indexOf(x.rank) - RANKS_HIGH_TO_LOW.indexOf(y.rank));
  if (a.rank === b.rank) return a.rank + b.rank;
  return `${a.rank}${b.rank}${a.suit === b.suit ? 's' : 'o'}`;
}

/** The same hand in fixed suits, so a cached result doesn't depend on which suits were dealt */
function canonical(cards: Card[]): Card[] {
  const suited = cards[0].suit === cards[1].suit;
  return [{ rank: cards[0].rank, suit: 'spades' }, { rank: cards[1].rank, suit: suited ? 'spades' : 'hearts' }];
}
