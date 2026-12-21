import type { Card, Rank } from './types';
import type { Position } from './positions';

/**
 * Starting-hand ranges in standard shorthand, e.g. "22+, A2s+, KTs+, AJo+, T9s".
 *
 * A hand key is a pair ("TT"), suited ("AKs") or offsuit ("AKo") combination,
 * always with the higher rank first. There are 169 hand keys and 1,326 card combos.
 */

/** Highest first — the order rows and columns appear in a 13×13 chart */
export const RANKS_HIGH_TO_LOW: Rank[] = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];

const RANK_INDEX = Object.fromEntries(RANKS_HIGH_TO_LOW.map((r, i) => [r, i])) as Record<Rank, number>;

function isRank(c: string): c is Rank {
  return c in RANK_INDEX;
}

/** "AKs", "QJo", "77" for two hole cards */
export function handKey(cards: Card[]): string {
  const [a, b] = cards;
  const [hi, lo] = RANK_INDEX[a.rank] <= RANK_INDEX[b.rank] ? [a, b] : [b, a];
  if (hi.rank === lo.rank) return `${hi.rank}${lo.rank}`;
  return `${hi.rank}${lo.rank}${a.suit === b.suit ? 's' : 'o'}`;
}

/** How many card combinations a hand key stands for */
export function comboCount(key: string): number {
  if (key.length === 2) return 6;
  return key.endsWith('s') ? 4 : 12;
}

/** Expand shorthand like "22+, A2s+, KTs+, AJo+, T9s" into a set of hand keys */
export function expandRange(notation: string): Set<string> {
  const hands = new Set<string>();
  for (const raw of notation.split(',')) {
    const token = raw.trim();
    if (!token) continue;
    const plus = token.endsWith('+');
    const body = plus ? token.slice(0, -1) : token;
    const [r1, r2, kind] = body;

    if (!isRank(r1) || !isRank(r2)) throw new Error(`Bad range token "${token}"`);
    const i1 = RANK_INDEX[r1], i2 = RANK_INDEX[r2];

    if (r1 === r2) {
      if (body.length !== 2) throw new Error(`Bad range token "${token}"`);
      // "77+" = 77 up to AA
      const lowest = plus ? 0 : i1;
      for (let i = lowest; i <= i1; i++) hands.add(`${RANKS_HIGH_TO_LOW[i]}${RANKS_HIGH_TO_LOW[i]}`);
      continue;
    }

    if (body.length !== 3 || (kind !== 's' && kind !== 'o') || i1 > i2) {
      throw new Error(`Bad range token "${token}"`);
    }
    // "KTs+" = KTs, KJs, KQs: the kicker climbs up to one below the top card
    const highestKicker = plus ? i1 + 1 : i2;
    for (let k = highestKicker; k <= i2; k++) hands.add(`${r1}${RANKS_HIGH_TO_LOW[k]}${kind}`);
  }
  return hands;
}

/** Share of all 1,326 starting combos covered by a range, 0–1 */
export function rangeFraction(range: Set<string>): number {
  let combos = 0;
  for (const key of range) combos += comboCount(key);
  return combos / 1326;
}

// ── Reference ranges ─────────────────────────────────────────────────────────
// Simplified charts for ~100 big blind stacks, 6-handed. Real solver ranges mix
// some hands; these round each hand to in or out, which is the right level of
// detail for learning. Tighten early ranges further at a full (9-handed) table.

export type RangeId = 'UTG' | 'HJ' | 'CO' | 'BTN' | 'SB' | 'BB_DEFEND' | 'HU_BTN';

export interface ReferenceRange {
  id: RangeId;
  title: string;
  /** When this range applies */
  situation: string;
  notation: string;
  hands: Set<string>;
}

function ref(id: RangeId, title: string, situation: string, notation: string): ReferenceRange {
  return { id, title, situation, notation, hands: expandRange(notation) };
}

export const REFERENCE_RANGES: Record<RangeId, ReferenceRange> = {
  UTG: ref('UTG', 'Early position opening range',
    'Raise first in from early position (everyone before you folded)',
    '55+, A2s+, KTs+, QTs+, JTs, T9s, 98s, ATo+, KJo+'),
  HJ: ref('HJ', 'Middle position opening range',
    'Raise first in from middle position',
    '33+, A2s+, K9s+, Q9s+, J9s+, T9s, 98s, 87s, ATo+, KTo+, QJo'),
  CO: ref('CO', 'Cutoff opening range',
    'Raise first in from the cutoff',
    '22+, A2s+, K6s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 76s, 65s, A8o+, KTo+, QTo+, JTo'),
  BTN: ref('BTN', 'Button opening range',
    'Raise first in from the button',
    '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 74s+, 64s+, 53s+, A2o+, K8o+, Q9o+, J9o+, T9o, 98o'),
  SB: ref('SB', 'Small blind raising range',
    'Folded to you in the small blind: raise these, fold the rest',
    '22+, A2s+, K2s+, Q5s+, J7s+, T7s+, 97s+, 86s+, 75s+, 65s, 54s, A2o+, K9o+, QTo+, JTo'),
  BB_DEFEND: ref('BB_DEFEND', 'Big blind defending range',
    'Facing a single small raise (up to 3 BB) from late position: continue with these',
    '22+, A2s+, K2s+, Q2s+, J4s+, T5s+, 95s+, 84s+, 74s+, 63s+, 53s+, 43s, A2o+, K5o+, Q7o+, J7o+, T7o+, 97o+, 86o+, 76o, 65o'),
  HU_BTN: ref('HU_BTN', 'Heads-up button range',
    'Heads-up on the button (you also post the small blind): raise these',
    '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J4o+, T6o+, 96o+, 86o+, 75o+, 65o, 54o'),
};

/** The range to open with when everyone before you has folded, or null in the big blind */
export function openingRangeFor(position: Position, headsUp: boolean): ReferenceRange | null {
  if (headsUp) return position === 'BTN' ? REFERENCE_RANGES.HU_BTN : null;
  switch (position) {
    case 'UTG': case 'UTG+1': case 'UTG+2': return REFERENCE_RANGES.UTG;
    case 'LJ': case 'HJ': return REFERENCE_RANGES.HJ;
    case 'CO': return REFERENCE_RANGES.CO;
    case 'BTN': return REFERENCE_RANGES.BTN;
    case 'SB': return REFERENCE_RANGES.SB;
    case 'BB': return null;
  }
}
