import type { Card, Position, Rank, RangeId, Suit } from '@poker/shared';
import {
  expandRange, getBestHand, HandRank, openingRangeFor, POSITION_NAMES, RANKS_HIGH_TO_LOW, REFERENCE_RANGES,
} from '@poker/shared';
import { preflopPositionAdvice } from './positionAdvice';

/**
 * Drill mode: single decisions with a clear right answer, and an explanation.
 *
 *  open      — everyone folds to you: raise or fold? (opening charts)
 *  bbDefend  — a late-position player raises to 2.5 BB: defend the big blind or fold? (defending chart)
 *  potOdds   — an opponent goes all-in on the turn and you have a draw: call or fold? (outs vs pot odds)
 *
 * Generators take a random source so tests can be deterministic.
 */

export type DrillType = 'open' | 'bbDefend' | 'potOdds';
export type DrillAnswer = 'RAISE' | 'CALL' | 'FOLD';
export type Rng = () => number;

export interface DrillFact {
  label: string;
  value: string;
}

export interface Drill {
  type: DrillType;
  /** The situation, in one or two sentences, ending with the question */
  prompt: string;
  heroCards: Card[];
  board: Card[];
  position?: Position;
  /** "AKs", "97o" */
  handKey: string;
  facts: DrillFact[];
  options: DrillAnswer[];
  correct: DrillAnswer;
  /** Why the correct answer is right */
  explanation: string;
  /** The chart to show with the answer */
  chart?: RangeId;
}

export const DRILL_TYPES: { type: DrillType; label: string; description: string }[] = [
  { type: 'open', label: 'Open or fold', description: 'Everyone folds to you. Is your hand worth raising from this seat?' },
  { type: 'bbDefend', label: 'Big blind defence', description: 'A late-position player raises. Can you defend your big blind?' },
  { type: 'potOdds', label: 'Pot odds', description: 'You have a draw and face an all-in on the turn. Do the odds justify a call?' },
];

// ── Cards ────────────────────────────────────────────────────────────────────

const SUITS: Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
const ALL_RANKS: Rank[] = [...RANKS_HIGH_TO_LOW];
const FULL_DECK: Card[] = ALL_RANKS.flatMap(rank => SUITS.map(suit => ({ rank, suit })));
const ALL_HANDS = expandRange(
  '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, ' +
  'A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 82o+, 72o+, 62o+, 52o+, 42o+, 32o',
);

const pick = <T,>(items: readonly T[], rng: Rng): T => items[Math.floor(rng() * items.length)];

function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Concrete cards (random suits) for a hand key like "AKs", "QJo" or "77" */
export function cardsForHandKey(key: string, rng: Rng): Card[] {
  const [r1, r2] = [key[0] as Rank, key[1] as Rank];
  const suitOrder = shuffled(SUITS, rng);
  if (key.endsWith('s')) return [{ rank: r1, suit: suitOrder[0] }, { rank: r2, suit: suitOrder[0] }];
  return [{ rank: r1, suit: suitOrder[0] }, { rank: r2, suit: suitOrder[1] }];
}

const handName = (key: string) => (key.length === 2 ? `a pair of ${key[0] === 'T' ? '10' : key[0]}s` : key);

/**
 * Pick a hand that is in `range` half the time, otherwise just outside it. "Just outside"
 * means in `nearby` (a wider range) when given, which keeps drills on the edges of the
 * chart, where the learning is, rather than on obvious folds like 72o.
 */
function pickHand(range: Set<string>, nearby: Set<string> | null, rng: Rng): string {
  const inRange = [...range];
  const outside = [...ALL_HANDS].filter(h => !range.has(h));
  const nearOutside = nearby ? outside.filter(h => nearby.has(h)) : [];
  if (rng() < 0.5) return pick(inRange, rng);
  return nearOutside.length > 0 && rng() < 0.75 ? pick(nearOutside, rng) : pick(outside, rng);
}

// ── Open or fold ─────────────────────────────────────────────────────────────

const OPEN_SEATS: Position[] = ['UTG', 'HJ', 'CO', 'BTN', 'SB'];
/** How the seat reads in a sentence: "You're under the gun", "You're on the button" */
const SEAT_PHRASE: Partial<Record<Position, string>> = {
  UTG: 'under the gun (UTG)',
  HJ: 'in the hijack (HJ)',
  CO: 'in the cutoff (CO)',
  BTN: 'on the button (BTN)',
  SB: 'in the small blind (SB)',
};
/** The next-wider chart for each seat, for near-miss hands */
const WIDER: Partial<Record<Position, RangeId>> = { UTG: 'HJ', HJ: 'CO', CO: 'BTN', BTN: 'HU_BTN', SB: 'BTN' };

export function openDrill(rng: Rng): Drill {
  const position = pick(OPEN_SEATS, rng);
  const range = openingRangeFor(position, false)!;
  const nearby = REFERENCE_RANGES[WIDER[position]!].hands;
  const handKey = pickHand(range.hands, nearby, rng);
  const correct: DrillAnswer = range.hands.has(handKey) ? 'RAISE' : 'FOLD';
  const advice = preflopPositionAdvice({
    position, headsUp: false, handKey, facingBet: true, betLevel: 0, numLimpers: 0,
    facingSingleSmallRaise: false, isPremium: false, potOddsPct: 0,
  })!;
  const seat = `${POSITION_NAMES[position]} (${position})`;
  return {
    type: 'open',
    prompt: `6-handed, 100 big blinds deep. Everyone before you folds. You're ${SEAT_PHRASE[position]} with ${handName(handKey)}. Raise or fold?`,
    heroCards: cardsForHandKey(handKey, rng),
    board: [],
    position,
    handKey,
    facts: [
      { label: 'Seat', value: seat },
      { label: 'Players left to act', value: String(OPEN_SEATS.length - OPEN_SEATS.indexOf(position)) },
    ],
    options: ['RAISE', 'FOLD'],
    correct,
    explanation: advice.reason,
    chart: range.id,
  };
}

// ── Big blind defence ────────────────────────────────────────────────────────

/** Strong enough to re-raise rather than just call: not a call/fold question */
const THREE_BET_HANDS = expandRange('QQ+, AKs, AKo');

export function bbDefendDrill(rng: Rng): Drill {
  const raiser = pick<Position>(['CO', 'BTN'], rng);
  const range = REFERENCE_RANGES.BB_DEFEND.hands;
  // Half defends, half folds, both mostly from the edges: hands that defend even though
  // nobody would open them from the cutoff (the ones people wrongly fold), and hands just
  // outside the chart that a heads-up button would still play
  const defendAny = [...range].filter(h => !THREE_BET_HANDS.has(h));
  const defendEdge = defendAny.filter(h => !REFERENCE_RANGES.CO.hands.has(h));
  const foldAny = [...ALL_HANDS].filter(h => !range.has(h));
  const foldEdge = foldAny.filter(h => REFERENCE_RANGES.HU_BTN.hands.has(h));
  const handKey = rng() < 0.5
    ? pick(rng() < 0.7 ? defendEdge : defendAny, rng)
    : pick(rng() < 0.75 ? foldEdge : foldAny, rng);
  // Pot: 0.5 (SB, folded) + 1 (BB) + 2.5 (raise) = 4 BB; calling costs 1.5 BB
  const potOddsPct = (1.5 / (4 + 1.5)) * 100;
  const correct: DrillAnswer = range.has(handKey) ? 'CALL' : 'FOLD';
  const advice = preflopPositionAdvice({
    position: 'BB', headsUp: false, handKey, facingBet: true, betLevel: 1, numLimpers: 0,
    facingSingleSmallRaise: true, isPremium: false, potOddsPct,
  })!;
  const raiserName = POSITION_NAMES[raiser].toLowerCase();
  return {
    type: 'bbDefend',
    prompt: `6-handed, 100 big blinds deep. The ${raiserName} raises to 2.5 BB and the small blind folds. ` +
      `You're in the big blind with ${handName(handKey)}. Call or fold?`,
    heroCards: cardsForHandKey(handKey, rng),
    board: [],
    position: 'BB',
    handKey,
    facts: [
      { label: 'Raiser', value: `${POSITION_NAMES[raiser]} (${raiser})` },
      { label: 'Pot', value: '4 BB' },
      { label: 'To call', value: '1.5 BB' },
      { label: 'Equity needed', value: `${Math.round(potOddsPct)}%` },
    ],
    options: ['CALL', 'FOLD'],
    correct,
    explanation: advice.reason,
    chart: 'BB_DEFEND',
  };
}

// ── Pot odds ─────────────────────────────────────────────────────────────────

/** Spots closer than this (in equity) are too close to call — skip them */
const MIN_MARGIN = 0.03;
/** Largest all-in, as a multiple of the pot */
const MAX_BET_TO_POT = 2;

/** The bet b for which calling needs exactly `odds` equity: odds = b / (pot + 2b) */
const betForOdds = (odds: number, pot: number) => (odds * pot) / (1 - 2 * odds);

export interface DrawOuts {
  outs: Card[];
  flushOuts: number;
  straightOuts: number;
}

/** Unseen cards that give `hero` a straight or better that the board alone doesn't make */
export function straightAndFlushOuts(hero: Card[], board: Card[]): DrawOuts {
  const known = new Set([...hero, ...board].map(c => `${c.rank}${c.suit}`));
  const outs: Card[] = [];
  let flushOuts = 0, straightOuts = 0;
  for (const c of FULL_DECK) {
    if (known.has(`${c.rank}${c.suit}`)) continue;
    const improved = getBestHand([...hero, ...board, c]);
    if (improved.rank < HandRank.STRAIGHT) continue;
    if (getBestHand([...board, c]).rank >= HandRank.STRAIGHT) continue; // the board plays: no edge
    outs.push(c);
    if (improved.rank === HandRank.FLUSH || improved.rank === HandRank.STRAIGHT_FLUSH) flushOuts++;
    else straightOuts++;
  }
  return { outs, flushOuts, straightOuts };
}

function describeOuts(d: DrawOuts): string {
  const parts: string[] = [];
  if (d.flushOuts) parts.push(`${d.flushOuts} complete${d.flushOuts === 1 ? 's' : ''} a flush`);
  if (d.straightOuts) parts.push(`${d.straightOuts} complete${d.straightOuts === 1 ? 's' : ''} a straight`);
  return parts.join(' and ');
}

const pct1 = (x: number) => `${(x * 100).toFixed(1)}%`;

export function potOddsDrill(rng: Rng): Drill {
  for (let attempt = 0; attempt < 2000; attempt++) {
    const deck = shuffled(FULL_DECK, rng);
    const hero = deck.slice(0, 2);
    const board = deck.slice(2, 6);
    // A pure draw: nothing made yet, on an unpaired board (so a flush can't lose to a full house)
    if (new Set(board.map(c => c.rank)).size < 4) continue;
    if (getBestHand([...hero, ...board]).rank !== HandRank.HIGH_CARD) continue;
    const draw = straightAndFlushOuts(hero, board);
    const outs = draw.outs.length;
    if (outs < 4 || outs > 15) continue;

    const equity = outs / 46;
    const pot = 20 * (5 + Math.floor(rng() * 26)); // 100–600

    // Decide the answer first, then size the all-in to fit, so calls and folds come up
    // equally often. (Left to chance nearly every spot is a fold: on the turn most draws
    // only have the odds against small bets — like a short stack's all-in.)
    const correct: DrillAnswer = rng() < 0.5 ? 'CALL' : 'FOLD';
    const [low, high] = correct === 'CALL'
      ? [10, betForOdds(equity - MIN_MARGIN, pot)]
      : [betForOdds(equity + MIN_MARGIN, pot), pot * MAX_BET_TO_POT];
    if (!(high > low)) continue;
    const bet = Math.max(10, Math.round((low + rng() * (high - low)) / 10) * 10);
    const potOdds = bet / (pot + 2 * bet);
    if (Math.abs(equity - potOdds) < MIN_MARGIN || (equity > potOdds) !== (correct === 'CALL')) continue;

    const verdict = correct === 'CALL'
      ? 'That is more than you need, so calling wins money in the long run.'
      : "That is less than you need, so folding saves money in the long run, even though you'll sometimes fold a winner.";
    return {
      type: 'potOdds',
      prompt: `Turn. The pot is ${pot}. Your opponent goes all-in for ${bet}. ` +
        'Assume only a straight or a flush wins for you. Call or fold?',
      heroCards: hero,
      board,
      handKey: '',
      facts: [
        { label: 'Pot', value: String(pot) },
        { label: 'To call', value: String(bet) },
        { label: 'Cards to come', value: '1 (the river)' },
      ],
      options: ['CALL', 'FOLD'],
      correct,
      explanation:
        `You call ${bet} to win ${pot + bet}, so you need to win ${bet} ÷ ${pot + 2 * bet} = ${pct1(potOdds)} of the time. ` +
        `You have ${outs} outs: ${describeOuts(draw)}. With one card to come, you hit ${outs} ÷ 46 = ${pct1(equity)} of the time ` +
        `(rule of 2: ${outs} × 2 ≈ ${outs * 2}%). ${verdict} Your opponent is all-in, so there's nothing more to win later: no implied odds.`,
    };
  }
  throw new Error('Could not generate a pot odds drill');
}

export function generateDrill(type: DrillType, rng: Rng = Math.random): Drill {
  switch (type) {
    case 'open': return openDrill(rng);
    case 'bbDefend': return bbDefendDrill(rng);
    case 'potOdds': return potOddsDrill(rng);
  }
}

// ── Score (kept between visits) ──────────────────────────────────────────────

export interface DrillScore {
  answered: number;
  correct: number;
  streak: number;
  bestStreak: number;
}

export const EMPTY_SCORE: DrillScore = { answered: 0, correct: 0, streak: 0, bestStreak: 0 };

export function scoreAnswer(score: DrillScore, correct: boolean): DrillScore {
  const streak = correct ? score.streak + 1 : 0;
  return {
    answered: score.answered + 1,
    correct: score.correct + (correct ? 1 : 0),
    streak,
    bestStreak: Math.max(score.bestStreak, streak),
  };
}

const SCORE_KEY = 'poker.drillScores';

export function loadDrillScores(): Record<DrillType, DrillScore> {
  const fresh = { open: { ...EMPTY_SCORE }, bbDefend: { ...EMPTY_SCORE }, potOdds: { ...EMPTY_SCORE } };
  try {
    const stored = JSON.parse(localStorage.getItem(SCORE_KEY) ?? '{}');
    for (const t of Object.keys(fresh) as DrillType[]) {
      if (stored[t] && typeof stored[t].answered === 'number') fresh[t] = { ...EMPTY_SCORE, ...stored[t] };
    }
  } catch {
    // corrupt entry — start fresh
  }
  return fresh;
}

export function saveDrillScores(scores: Record<DrillType, DrillScore>): void {
  localStorage.setItem(SCORE_KEY, JSON.stringify(scores));
}
