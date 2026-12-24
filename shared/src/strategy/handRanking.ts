import type { Position } from '../positions';
import { comboCount, openingRangeFor, rangeFraction, RANKS_HIGH_TO_LOW, REFERENCE_RANGES, type RangeId } from '../ranges';
import type { Rank } from '../types';

/**
 * Every starting hand ranked from best to worst, so a bot can say "play the top 20%".
 *
 * The order comes from the same reference charts the Position Guide teaches: hands in the
 * early-position chart rank highest, then the hands each wider chart adds, then whatever no
 * chart opens. Within each band, hands are sorted by the Chen formula. Using the charts
 * means "top 16%" is the early-position range, so bots and the guide agree.
 */

/** Charts from tightest to widest. Each one contains every hand in the one before it. */
const BANDS: RangeId[] = ['UTG', 'HJ', 'CO', 'SB', 'BTN', 'BB_DEFEND', 'HU_BTN'];

const CHEN_HIGH_CARD: Record<string, number> = {
  A: 10, K: 8, Q: 7, J: 6, T: 5, '9': 4.5, '8': 4, '7': 3.5, '6': 3, '5': 2.5, '4': 2, '3': 1.5, '2': 1,
};

const rankIndex = (r: string) => RANKS_HIGH_TO_LOW.indexOf(r as Rank);

/** Bill Chen's quick hand score (higher is better), for ordering hands within a band */
export function chenScore(key: string): number {
  const [r1, r2] = key;
  const hi = CHEN_HIGH_CARD[r1];
  if (r1 === r2) return Math.max(5, hi * 2);
  let score = hi;
  if (key.endsWith('s')) score += 2;
  const gap = rankIndex(r2) - rankIndex(r1) - 1;
  score -= [0, 1, 2, 4][gap] ?? 5;
  // Connected or one-gapped cards below a queen can make more straights
  if (gap <= 1 && rankIndex(r1) > rankIndex('Q')) score += 1;
  return score;
}

function allHandKeys(): string[] {
  const keys: string[] = [];
  RANKS_HIGH_TO_LOW.forEach((hi, i) => {
    RANKS_HIGH_TO_LOW.forEach((lo, j) => {
      if (i === j) keys.push(hi + lo);
      else if (i < j) keys.push(`${hi}${lo}s`, `${hi}${lo}o`);
    });
  });
  return keys;
}

function band(key: string): number {
  const i = BANDS.findIndex(id => REFERENCE_RANGES[id].hands.has(key));
  return i === -1 ? BANDS.length : i;
}

/** All 169 hand keys, best first */
export const HANDS_BY_STRENGTH: string[] = allHandKeys().sort(
  (a, b) => band(a) - band(b) || chenScore(b) - chenScore(a),
);

/**
 * Where a hand sits in the ranking, as the share of all combos at least as good as it,
 * 0–1. AA is 0.0045 (6 of 1,326 combos); 72o is 1.
 */
const PERCENTILE = new Map<string, number>();
{
  let combos = 0;
  for (const key of HANDS_BY_STRENGTH) {
    combos += comboCount(key);
    PERCENTILE.set(key, combos / 1326);
  }
}

export function handPercentile(key: string): number {
  const p = PERCENTILE.get(key);
  if (p === undefined) throw new Error(`Unknown hand "${key}"`);
  return p;
}

/** True when the hand is in the best `fraction` (0–1) of starting hands */
export function inTop(key: string, fraction: number): boolean {
  return handPercentile(key) <= fraction + 1e-9;
}

const topCache = new Map<number, Set<string>>();

/** The best `fraction` of starting hands as a set of hand keys (always at least AA) */
export function topRange(fraction: number): Set<string> {
  const f = Math.min(1, Math.max(0, Math.round(fraction * 200) / 200));
  let range = topCache.get(f);
  if (!range) {
    range = new Set(HANDS_BY_STRENGTH.filter((k, i) => i === 0 || PERCENTILE.get(k)! <= f + 1e-9));
    topCache.set(f, range);
  }
  return range;
}

const widthCache = new Map<string, number>();

/** Share of hands the Position Guide opens from a seat (the big blind gets a stand-in) */
export function seatWidth(position: Position | undefined, headsUp: boolean): number {
  const cacheKey = `${position}:${headsUp}`;
  let w = widthCache.get(cacheKey);
  if (w === undefined) {
    const chart = position ? openingRangeFor(position, headsUp) : null;
    w = rangeFraction((chart ?? (headsUp ? REFERENCE_RANGES.BB_DEFEND : REFERENCE_RANGES.CO)).hands);
    widthCache.set(cacheKey, w);
  }
  return w;
}
