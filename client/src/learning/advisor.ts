import type { Card, GameState, PlayerState, Position, Rank, Suit } from '@poker/shared';
import {
  cardId, compareHands, estimateEquityVsCombos, getBestHand, HandRank, handKey, hasDraw, openingRangeFor,
  REFERENCE_RANGES, scoreHand, type Combo, type ReferenceRange,
} from '@poker/shared';
import { explainSpot, type WhyPoint } from './explain';
import { callingRanges, readOpponents, type OpponentRange } from './opponentRanges';
import { limpToAct } from './limping';
import { preflopPositionAdvice } from './positionAdvice';
import { raiseName, readPreflopAction, reraiseAdvice, strengthLevel } from './preflopAction';
import {
  boardTexture, drawNames, impliedOdds, noPairName, postflopPosition, secondBestRisk, sprBand, stackToPot, type BoardTexture, type ImpliedOdds,
  type PostflopPosition,
} from './spotContext';

/**
 * The Odds Assistant's analysis: hand strength, simulated equity against the hands
 * opponents are likely to hold, pot odds and a recommended action for the player whose
 * turn it is. Pure functions only (the simulation is seeded from the spot, so the same
 * spot always gets the same numbers), so the live panel and the post-hand review agree.
 */

// ── Deck ─────────────────────────────────────────────────────────────────────

const ALL_RANKS: Rank[] = ['2','3','4','5','6','7','8','9','T','J','Q','K','A'];
const ALL_SUITS: Suit[] = ['hearts','diamonds','clubs','spades'];
const FULL_DECK: Card[] = ALL_RANKS.flatMap(rank => ALL_SUITS.map(suit => ({ rank, suit })));

const RANK_VALUE: Record<Rank, number> = {
  '2':2,'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9,'T':10,'J':11,'Q':12,'K':13,'A':14,
};

const RANK_CHAR: Record<number, string> = {
  14:'A',13:'K',12:'Q',11:'J',10:'T',9:'9',8:'8',7:'7',6:'6',5:'5',4:'4',3:'3',2:'2',
};

// ── Static preflop hand tier matrix ──────────────────────────────────────────
// Sklansky-inspired tier assignments for all 169 canonical starting hands.
// Tiers are fixed by hand quality, never derived from raw equity percentages,
// so T6o is always 'Weak' and AA is always 'Premium' regardless of opponent count.

const PREFLOP_STATIC_TIER: Record<string, PreflopTier> = {
  // Pairs
  'AA': 'Premium', 'KK': 'Premium', 'QQ': 'Premium', 'JJ': 'Premium', 'TT': 'Premium',
  '99': 'Strong',  '88': 'Strong',
  '77': 'Playable', '66': 'Playable', '55': 'Playable',
  '44': 'Speculative', '33': 'Speculative', '22': 'Speculative',
  // Ace-high suited
  'AKs': 'Premium', 'AQs': 'Premium', 'AJs': 'Strong', 'ATs': 'Strong',
  'A9s': 'Playable', 'A8s': 'Playable', 'A7s': 'Playable', 'A6s': 'Playable',
  'A5s': 'Playable', 'A4s': 'Playable', 'A3s': 'Playable', 'A2s': 'Playable',
  // Ace-high offsuit
  'AKo': 'Premium', 'AQo': 'Strong', 'AJo': 'Strong', 'ATo': 'Playable',
  'A9o': 'Playable',
  'A8o': 'Speculative', 'A7o': 'Speculative', 'A6o': 'Speculative',
  'A5o': 'Speculative', 'A4o': 'Speculative', 'A3o': 'Speculative', 'A2o': 'Speculative',
  // King-high suited
  'KQs': 'Strong', 'KJs': 'Strong', 'KTs': 'Playable', 'K9s': 'Playable',
  'K8s': 'Speculative', 'K7s': 'Speculative', 'K6s': 'Speculative', 'K5s': 'Speculative',
  'K4s': 'Speculative', 'K3s': 'Speculative', 'K2s': 'Speculative',
  // King-high offsuit
  'KQo': 'Playable', 'KJo': 'Playable', 'KTo': 'Speculative', 'K9o': 'Speculative',
  'K8o': 'Weak', 'K7o': 'Weak', 'K6o': 'Weak', 'K5o': 'Weak',
  'K4o': 'Weak', 'K3o': 'Weak', 'K2o': 'Weak',
  // Queen-high suited
  'QJs': 'Strong', 'QTs': 'Playable', 'Q9s': 'Playable',
  'Q8s': 'Speculative', 'Q7s': 'Speculative', 'Q6s': 'Speculative', 'Q5s': 'Speculative',
  'Q4s': 'Weak', 'Q3s': 'Weak', 'Q2s': 'Weak',
  // Queen-high offsuit
  'QJo': 'Playable', 'QTo': 'Speculative', 'Q9o': 'Speculative',
  'Q8o': 'Weak', 'Q7o': 'Weak', 'Q6o': 'Weak', 'Q5o': 'Weak',
  'Q4o': 'Weak', 'Q3o': 'Weak', 'Q2o': 'Weak',
  // Jack-high suited
  'JTs': 'Strong', 'J9s': 'Playable', 'J8s': 'Playable',
  'J7s': 'Speculative', 'J6s': 'Speculative',
  'J5s': 'Weak', 'J4s': 'Weak', 'J3s': 'Weak', 'J2s': 'Weak',
  // Jack-high offsuit
  'JTo': 'Playable', 'J9o': 'Speculative', 'J8o': 'Speculative',
  'J7o': 'Weak', 'J6o': 'Weak', 'J5o': 'Weak', 'J4o': 'Weak', 'J3o': 'Weak', 'J2o': 'Weak',
  // Ten-high suited
  'T9s': 'Playable', 'T8s': 'Playable', 'T7s': 'Speculative', 'T6s': 'Speculative',
  'T5s': 'Weak', 'T4s': 'Weak', 'T3s': 'Weak', 'T2s': 'Weak',
  // Ten-high offsuit
  'T9o': 'Speculative', 'T8o': 'Speculative',
  'T7o': 'Weak', 'T6o': 'Weak', 'T5o': 'Weak', 'T4o': 'Weak', 'T3o': 'Weak', 'T2o': 'Weak',
  // Nine-high suited
  '98s': 'Playable', '97s': 'Speculative', '96s': 'Speculative',
  '95s': 'Weak', '94s': 'Weak', '93s': 'Weak', '92s': 'Weak',
  // Nine-high offsuit
  '98o': 'Speculative', '97o': 'Weak', '96o': 'Weak', '95o': 'Weak',
  '94o': 'Weak', '93o': 'Weak', '92o': 'Weak',
  // Eight-high suited
  '87s': 'Playable', '86s': 'Speculative', '85s': 'Speculative',
  '84s': 'Weak', '83s': 'Weak', '82s': 'Weak',
  // Eight-high offsuit
  '87o': 'Speculative', '86o': 'Weak', '85o': 'Weak', '84o': 'Weak', '83o': 'Weak', '82o': 'Weak',
  // Seven-high suited
  '76s': 'Playable', '75s': 'Speculative', '74s': 'Weak', '73s': 'Weak', '72s': 'Weak',
  // Seven-high offsuit
  '76o': 'Speculative', '75o': 'Weak', '74o': 'Weak', '73o': 'Weak', '72o': 'Weak',
  // Six-high suited
  '65s': 'Playable', '64s': 'Speculative', '63s': 'Weak', '62s': 'Weak',
  // Six-high offsuit
  '65o': 'Speculative', '64o': 'Weak', '63o': 'Weak', '62o': 'Weak',
  // Five-high suited
  '54s': 'Speculative', '53s': 'Weak', '52s': 'Weak',
  // Five-high offsuit
  '54o': 'Weak', '53o': 'Weak', '52o': 'Weak',
  // Four-high
  '43s': 'Weak', '42s': 'Weak', '43o': 'Weak', '42o': 'Weak',
  // Three-high
  '32s': 'Weak', '32o': 'Weak',
};

// ── Preflop strength ─────────────────────────────────────────────────────────

export type PreflopTier = 'Premium' | 'Strong' | 'Playable' | 'Speculative' | 'Weak';

// 'draw'      — pocket pairs (set mining) and suited connectors/one-gappers:
//               good implied odds, can profitably call with a moderate negative edge.
// 'dominated' — offsuit hands where pairing the high card gives a weak kicker
//               (e.g. K7o, Q6o, J5o): suffer from reverse implied odds; require
//               positive immediate EV to call.
// 'neutral'   — everything else: use a moderate threshold.
type ImpliedOddsProfile = 'draw' | 'dominated' | 'neutral';

export interface PreflopStrength {
  tier: PreflopTier;
  label: string;
  impliedOddsProfile: ImpliedOddsProfile;
}

function getPreflopStrength(cards: Card[]): PreflopStrength {
  if (cards.length < 2) return { tier: 'Weak', label: '—', impliedOddsProfile: 'neutral' };
  const [a, b] = cards;
  const v1 = RANK_VALUE[a.rank], v2 = RANK_VALUE[b.rank];
  const hi = Math.max(v1, v2), lo = Math.min(v1, v2);
  const suited = a.suit === b.suit;
  const isPair = hi === lo;
  const gap = hi - lo;
  const s = suited ? 's' : 'o';

  const label = isPair
    ? `Pocket ${RANK_CHAR[hi]}s`
    : `${RANK_CHAR[hi]}${RANK_CHAR[lo]}${s}`;

  const key = isPair ? `${RANK_CHAR[hi]}${RANK_CHAR[hi]}` : `${RANK_CHAR[hi]}${RANK_CHAR[lo]}${s}`;
  const tier: PreflopTier = PREFLOP_STATIC_TIER[key] ?? 'Weak';

  // Pocket pairs and suited connectors/one-gappers have good implied odds (set mining,
  // flush/straight draws that either hit big or fold cheaply).
  // Offsuit hands where pairing the high card gives a dominated kicker suffer from
  // reverse implied odds — they lose big pots to better kickers.
  let impliedOddsProfile: ImpliedOddsProfile;
  if (isPair || (suited && gap <= 2)) {
    impliedOddsProfile = 'draw';
  } else if (!suited && hi >= 11 && lo <= 8) {
    impliedOddsProfile = 'dominated';
  } else {
    impliedOddsProfile = 'neutral';
  }

  return { tier, label, impliedOddsProfile };
}


// ── Genuine out detection ─────────────────────────────────────────────────────

/**
 * Returns true only if newCard genuinely helps the player using their hole cards,
 * not just because it pairs a board card that any player could use.
 *
 * The direct board comparison (hero vs board-only) was previously used on the turn
 * but incorrectly counted board-pairing cards as outs: e.g. a second Ace gives the
 * hero a better kicker than the bare board, but opponents also play the board Ace
 * and may have better kickers. Heuristics avoid this by requiring a hole-card link.
 */
function isGenuineOut(holeCards: Card[], community: Card[], newCard: Card, currentRank: number): boolean {
  const improved = getBestHand([...holeCards, ...community, newCard]);
  if (improved.rank <= currentRank) return false;

  const holeRanks = new Set(holeCards.map(c => c.rank));
  const holeSuits = holeCards.map(c => c.suit);

  // New card pairs (or makes trips/quads with) one of the hole cards
  if (holeRanks.has(newCard.rank)) return true;

  // New card completes a straight and a hole card is inside that straight's range
  if (improved.rank >= HandRank.STRAIGHT) {
    const high = improved.tiebreaker[0];
    const low = high === 5 ? 1 : high - 4; // handle A-2-3-4-5
    for (const hc of holeCards) {
      const v = RANK_VALUE[hc.rank];
      if (v >= low && v <= high) return true;
    }
  }

  // New card completes a flush and shares suit with a hole card
  if (improved.rank === HandRank.FLUSH || improved.rank === HandRank.STRAIGHT_FLUSH) {
    if (holeSuits.includes(newCard.suit)) return true;
  }

  return false;
}

// ── Hand distribution ─────────────────────────────────────────────────────────

const HAND_RANK_NAME = [
  'High Card', 'Pair', 'Two Pair', 'Three of a Kind',
  'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush',
] as const;

type HandRankName = typeof HAND_RANK_NAME[number];

export interface HandDistribution {
  rank: HandRankName;
  pct: number;
}

export function getHandDistribution(myCards: Card[], community: Card[]): HandDistribution[] {
  const known = [...myCards, ...community];
  const knownSet = new Set(known.map(c => `${c.rank}${c.suit}`));
  const unseen = FULL_DECK.filter(c => !knownSet.has(`${c.rank}${c.suit}`));

  // The fast scorer puts the hand category above 16^5
  const rankOf = (cards: Card[]) => Math.floor(scoreHand(cards) / 16 ** 5);
  const tally = new Array<number>(9).fill(0);
  let total = 0;

  if (community.length === 4) {
    // Turn: one card to come
    for (const card of unseen) {
      tally[rankOf([...known, card])]++;
      total++;
    }
  } else if (community.length === 3) {
    // Flop: two cards to come — enumerate pairs
    for (let i = 0; i < unseen.length - 1; i++) {
      for (let j = i + 1; j < unseen.length; j++) {
        tally[rankOf([...known, unseen[i], unseen[j]])]++;
        total++;
      }
    }
  } else {
    // River: hand is final
    tally[rankOf(known)]++;
    total = 1;
  }

  return HAND_RANK_NAME.map((rank, i) => ({
    rank,
    pct: total > 0 ? Math.round((tally[i] / total) * 100) : 0,
  })).filter(d => d.pct > 0).sort((a, b) => b.pct - a.pct);
}

// ── Simulated equity ──────────────────────────────────────────────────────────

/** Deals per simulation: accurate to about 1 point, in a few milliseconds */
const ITERATIONS = 3000;

/** A repeatable random source for a spot, so its numbers don't flicker between renders */
function seededRandom(text: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < text.length; i++) a = Math.imul(a ^ text.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Win chance in percent (a split counts as your share) */
function simulate(myCards: Card[], board: Card[], ranges: Combo[][], iterations: number): number {
  if (ranges.length === 0) return 100;
  const seed = [...myCards, ...board].map(cardId).join('') + ranges.map(r => r.length).join();
  return estimateEquityVsCombos(myCards, board, ranges, iterations, seededRandom(seed)) * 100;
}

// ── Recommendation ────────────────────────────────────────────────────────────

export interface RaiseSuggestion {
  min: number;
  max: number;
  label: string;  // e.g. "2/3 to full pot", "2.5–3× big blind"
}

export interface Recommendation {
  action: 'FOLD' | 'CALL' | 'RAISE' | 'CHECK' | 'BET';
  reason: string;
  raiseSuggestion?: RaiseSuggestion;
  /** The proper name for this call, when it's just the big blind */
  callName?: 'LIMP' | 'COMPLETE';
  /** The ideas behind the advice, for "Why?" */
  why?: WhyPoint[];
}

/** Make a suggested size legal: at least the minimum raise, at most all-in */
function legalSizes(s: RaiseSuggestion, minRaise: number, allIn: number, jam: boolean): RaiseSuggestion {
  // Raising to more than half your stack commits you anyway
  if (jam || minRaise >= allIn || s.min >= allIn / 2) return { min: allIn, max: allIn, label: 'all-in' };
  const min = Math.max(minRaise, s.min);
  const max = Math.min(allIn, Math.max(min, s.max));
  if (max === minRaise) return { min, max, label: 'the minimum' };
  return { min, max, label: min > s.min ? `${s.label}, at least the minimum` : s.label };
}

function calcRaiseSuggestion(
  currentPot: number,
  callAmount: number,
  myBet: number,
  bigBlind: number,
  minRaise: number,
  myChips: number,
  isPreflop: boolean,
  currentBet: number,
  veryStrong: boolean,
  texture: BoardTexture | null,
  onRiver: boolean,
  numLimpers: number,
  raises: number,
): RaiseSuggestion {
  const cap = (n: number) => Math.min(Math.round(n), myBet + myChips);

  if (isPreflop) {
    if (currentBet <= bigBlind) {
      // Opening (nobody has raised yet): 2.5–3× big blind, plus 1 BB for each limper
      const extra = numLimpers * bigBlind;
      return {
        min: cap(2.5 * bigBlind + extra),
        max: cap(3 * bigBlind + extra),
        label: numLimpers > 0 ? '2.5–3× big blind, +1 BB per limper' : '2.5–3× big blind',
      };
    } else if (raises >= 2) {
      return { min: cap(2.2 * currentBet), max: cap(2.5 * currentBet), label: '2.2–2.5× the re-raise' };
    } else {
      // Facing a raise: 3-bet to ~3–4× the raise
      return { min: cap(3 * currentBet), max: cap(4 * currentBet), label: '3–4× the raise' };
    }
  }

  // Postflop: pot-sized raise formula
  // After calling, pot = currentPot + callAmount. Raise by that → total = myBet + currentPot + 2×callAmount
  const potSizedRaiseTo = cap(myBet + currentPot + 2 * callAmount);

  if (callAmount === 0) {
    // Bet into an unchecked pot
    const third    = cap(currentPot * 0.33);
    const halfPot  = cap(currentPot * 0.5);
    const twoThird = cap(currentPot * 0.67);
    const fullPot  = cap(currentPot);
    // Before the river the board decides: draws have to pay on a wet one, and there's little
    // to charge on a dry one. Very strong hands go a step bigger. On the river, only the
    // hand matters: thin value bets stay small so worse hands call.
    const step = (onRiver ? 0 : texture?.kind === 'wet' ? 2 : texture?.kind === 'medium' ? 1 : 0)
      + (veryStrong ? (onRiver ? 2 : 1) : 0);
    if (step >= 2) return { min: twoThird, max: fullPot, label: '2/3 to full pot' };
    if (step === 1) return { min: halfPot, max: twoThird, label: '1/2 to 2/3 pot' };
    return { min: third, max: halfPot, label: '1/3 to 1/2 pot' };
  }

  // Raising a bet: from minRaise floor up to pot-sized
  const raiseTo = Math.max(minRaise, cap(2.5 * currentBet));
  return { min: raiseTo, max: potSizedRaiseTo, label: '2.5× bet to pot-sized raise' };
}

/** What the recommendation needs to know about the seat and the action so far */
interface PositionContext {
  position: Position | null;
  headsUp: boolean;
  handKey: string;
  /** Players who called the big blind without raising */
  numLimpers: number;
  /** Facing one raise of at most 3 BB, with no callers yet */
  facingSingleSmallRaise: boolean;
  /** Raises so far before the flop */
  raises: number;
  iEntered: boolean;
  /** Raising is legal, and someone could call it */
  canRaise: boolean;
  /** Nothing more can be bet once you call, so the price is all that matters */
  callEndsBetting: boolean;
  /** Win chance against the hands that would call a bet or raise, after the flop */
  calledEquityPct: number;
  /** Bets and raises so far this street, after the flop */
  streetRaises: number;
  /** Four to a flush, or open-ended for a straight */
  strongDraw: boolean;
  /** One pair or less */
  onePair: boolean;
  spr: number | null;
  texture: BoardTexture | null;
  implied: ImpliedOdds | null;
  secondBest: string | null;
}

function getRecommendation(
  equityPct: number,
  potOddsPct: number,
  callAmount: number,
  handName: string | null,
  preflopTier: PreflopTier | null,
  preflopProfile: ImpliedOddsProfile | null,
  cardsToRiver: number,
  currentPot: number,
  myBet: number,
  bigBlind: number,
  minRaise: number,
  myChips: number,
  currentBet: number,
  numOpponents: number,
  betLevel: number,
  ctx: PositionContext,
): Recommendation {
  const facingBet = callAmount > 0;
  const edge = equityPct - potOddsPct;
  const isPreflop = cardsToRiver === 2 && !handName;
  const fairSharePct = 100 / (numOpponents + 1);
  const veryStrongLine = Math.min(85, fairSharePct * 1.5);

  function withRaise(action: 'RAISE' | 'BET', reason: string, jam = false): Recommendation {
    if (!ctx.canRaise) {
      return facingBet
        ? { action: 'CALL', reason: "Your hand is strong enough to raise, but you can't raise here (or nobody is left to call it). Call." }
        : { action: 'CHECK', reason: 'Nobody can call a bet, so just check.' };
    }
    return {
      action,
      reason,
      raiseSuggestion: legalSizes(calcRaiseSuggestion(
        currentPot, callAmount, myBet, bigBlind, minRaise, myChips, isPreflop, currentBet,
        ctx.calledEquityPct >= veryStrongLine, ctx.texture, cardsToRiver === 0, ctx.numLimpers, ctx.raises,
      ), minRaise, myBet + myChips, jam),
    };
  }

  const have = `${Math.round(equityPct)}%`;
  const need = `${Math.round(potOddsPct)}%`;

  if (isPreflop) {
    // ── All-in: no more decisions after this call, so go by the price alone ──
    if (facingBet && ctx.callEndsBetting) {
      return edge >= 0
        ? { action: 'CALL', reason: `There's no more betting after this, so only the price matters. ${ctx.handKey} wins about ${have} of the time against their likely hands, and you need ${need}.` }
        : { action: 'FOLD', reason: `There's no more betting after this, so only the price matters. ${ctx.handKey} wins only about ${have} of the time against their likely hands, and you need ${need}.` };
    }

    // ── Spots a reference chart covers (raise first in, big blind defence) ──
    if (ctx.position) {
      const advice = preflopPositionAdvice({
        position: ctx.position,
        headsUp: ctx.headsUp,
        handKey: ctx.handKey,
        facingBet,
        betLevel,
        numLimpers: ctx.numLimpers,
        facingSingleSmallRaise: ctx.facingSingleSmallRaise,
        isPremium: preflopTier === 'Premium',
        potOddsPct,
      });
      if (advice) {
        return advice.action === 'RAISE'
          ? withRaise('RAISE', advice.reason)
          : { action: advice.action, reason: advice.reason };
      }
    }

    if (!facingBet) {
      if (preflopTier === 'Premium' || preflopTier === 'Strong')
        return withRaise('RAISE', ctx.numLimpers > 0
          ? 'Strong starting hand, and the others only limped. Raise to build the pot and thin the field.'
          : 'Strong starting hand — build the pot.');
      if (preflopTier === 'Playable')
        return { action: 'CHECK', reason: 'Decent hand but not strong enough to build the pot preflop.' };
      return { action: 'CHECK', reason: 'Weak hand — see the flop cheaply if possible.' };
    }

    // ── A 3-bet or more, or one very big raise ──────────────────────────────
    if (betLevel >= 2 && preflopTier) {
      const advice = reraiseAdvice({
        handKey: ctx.handKey, tier: preflopTier, raises: ctx.raises, level: betLevel, iEntered: ctx.iEntered,
        headsUp: ctx.headsUp, equityPct, potOddsPct,
      });
      return advice.action === 'RAISE'
        ? withRaise('RAISE', advice.reason, advice.jam)
        : { action: advice.action, reason: advice.reason };
    }

    // ── Only limps so far: raise strong hands to isolate ────────────────────
    if (betLevel === 0 && ctx.numLimpers > 0 && (preflopTier === 'Premium' || preflopTier === 'Strong')) {
      const who = ctx.numLimpers === 1 ? 'The limper is' : 'The limpers are';
      return withRaise('RAISE', `${who} showing weakness, and ${ctx.handKey} is well ahead of the hands people limp. ` +
        'Raise to isolate: play a bigger pot against fewer players, with the initiative.');
    }

    // ── betLevel 0-1: open raise or no raise ────────────────────────────────
    // The big blind closes the action, so a hand with far more than the price can call a
    // raise too big for the defending chart
    if (betLevel === 1 && ctx.position === 'BB' && edge >= 12 && (preflopTier === 'Weak' || preflopTier === 'Speculative'))
      return { action: 'CALL', reason: `They raise with so many hands here that ${ctx.handKey} wins about ${have} of the time, and you only need ${need}. ` +
        "You also close the action, so nobody can raise behind you. Call, but don't pay off big bets with a weak pair." };

    // Weak/Speculative facing any raise: skip pot-odds math entirely.
    // These hands suffer from reverse implied odds — even when they hit they lose to
    // better kickers — so no equity-to-pot-odds comparison can justify a call.
    if (facingBet && (preflopTier === 'Weak' || preflopTier === 'Speculative'))
      return { action: 'FOLD', reason: betLevel >= 1
        ? 'Speculative/weak hand facing a raise — reverse implied odds make calling unprofitable even when the pot odds look good. Fold and wait for a stronger spot.'
        : 'Speculative/weak hand — poor post-flop playability and dominated kickers make limping unprofitable. Fold and wait for a stronger spot.' };

    if (preflopTier === 'Premium')
      return withRaise('RAISE', 'Premium hand — maximize value before the flop.');
    if (preflopTier === 'Strong')
      return { action: 'CALL', reason: 'Strong hand — worth calling most raises.' };
    if (preflopTier === 'Playable' || preflopTier === 'Speculative') {
      // draw (pairs/suited connectors): lenient — good implied odds justify a small negative edge.
      // Everything else needs a margin over the price, since you often have to give up after
      // the flop: a little when suited, more offsuit, most with a dominated kicker.
      const paysOff = ctx.implied !== null && ctx.implied.needMore <= ctx.implied.behind * 0.1;
      const foldEdge = preflopProfile === 'draw' ? (paysOff ? -5 : 2)
        : preflopProfile === 'dominated' ? 8 : ctx.handKey.endsWith('s') ? 2 : 6;
      if (edge < foldEdge && edge >= 0)
        return { action: 'FOLD', reason: `Your ${have} barely covers the ${need} you need, and ${ctx.handKey} often has to give up after the flop or makes second-best hands.` };
      if (edge < foldEdge)
        return { action: 'FOLD', reason: `You win about ${have} of the time against their likely hands, not enough for the ${need} you need.` };
      return { action: 'CALL', reason: edge < 0
        ? `Your ${have} is just short of the ${need} you need, but ${ctx.handKey} wins big pots when it hits, and there are enough chips behind to be worth it.`
        : 'Decent hand — calling is reasonable, but be cautious against large raises.' };
    }
    return { action: 'FOLD', reason: 'Weak hand — poor post-flop playability and reverse implied odds make this unprofitable even when pot odds appear close.' };
  }

  const called = `${Math.round(ctx.calledEquityPct)}%`;

  if (!facingBet) {
    // Bet for value when you're still ahead of the hands that call, not just of everything
    // they could hold: the worst hands fold and pay nothing.
    if (ctx.calledEquityPct >= fairSharePct * 1.1)
      return withRaise('BET', cardsToRiver === 0
        ? `Bet for value: you win about ${called} of the time even against the hands that would call.`
        : `Bet to build the pot${ctx.texture?.kind === 'dry' ? '' : ' and charge draws'}: you win about ${called} of the time even against the hands that would call.`);
    if (equityPct >= fairSharePct)
      return { action: 'CHECK', reason: `You're ahead often enough (${have}), but mostly worse hands would fold and better ones call. Check to keep the pot small.` };
    if (ctx.strongDraw)
      return { action: 'CHECK', reason: 'You have a strong draw but no made hand yet. Check and take a free card.' };
    if (equityPct >= fairSharePct * 0.7)
      return { action: 'CHECK', reason: `You're a little behind their likely hands (${have} to win). Betting would mostly get called by better, so check.` };
    return { action: 'CHECK', reason: cardsToRiver === 0
      ? 'Weak hand — check and hope to see a cheap showdown.'
      : 'Weak hand — check and reassess on the next card.' };
  }

  // Each re-raise on a street needs a stronger hand
  const depth = ctx.spr === null ? 'medium' : sprBand(ctx.spr);
  const raiseLine = Math.min(90, fairSharePct * (depth === 'low' ? 1.15 : 1.25) + 10 * Math.max(0, ctx.streetRaises - 1));
  const wantsRaise = ctx.canRaise && ctx.calledEquityPct >= raiseLine;
  // Deep stacks, one pair: a raise builds a pot that mostly better hands stay in
  if (wantsRaise && depth === 'high' && ctx.onePair && cardsToRiver > 0)
    return { action: 'CALL', reason: `You're ahead often enough to raise (${have}), but the stacks are deep for one pair. Call and keep the pot under control.` };
  if (wantsRaise)
    return withRaise('RAISE', `Raise for value: you win about ${called} of the time even against the hands that would call a raise.`);

  const final = cardsToRiver === 0 || ctx.callEndsBetting;
  // With betting still to come, a weak hand is often pushed off before showdown, so it needs
  // more than the bare price. A strong draw can take less, if it can realistically win
  // enough extra on later streets to make up the difference.
  const worthIt = final ? edge >= 0
    : ctx.strongDraw ? edge >= 0 || (ctx.implied?.realistic ?? false)
    : equityPct >= potOddsPct / 0.9;
  const more = ctx.implied ? Math.round(ctx.implied.needMore).toLocaleString() : '';
  const behind = ctx.implied ? Math.round(ctx.implied.behind).toLocaleString() : '';
  if (worthIt)
    return { action: 'CALL', reason: edge >= 0
      ? `You win about ${have} of the time against their likely hands and need ${need}, so calling makes money.`
      : `Your ${have} is short of the ${need} you need, but winning about ${more} more when you hit makes up for it, and there's ${behind} behind.` };
  if (ctx.strongDraw && !final)
    return { action: 'FOLD', reason: `Your draw has ${have} and needs ${need}. You'd have to win about ${more} more when you hit, which is too much to count on` +
      `${ctx.secondBest ? `, and ${ctx.secondBest}` : ` with ${behind} behind`}.` };
  return { action: 'FOLD', reason: edge >= 0
    ? `Your ${have} barely covers the ${need} you need, and with more betting to come you won't always get to showdown.`
    : `You win only about ${have} of the time against their likely hands, and you need ${need}. Folding is cheaper.` };
}

// ── Whole-spot analysis ───────────────────────────────────────────────────────

/** Everything the Odds Assistant knows about the current decision */
export interface SpotAnalysis {
  /** Chips it costs you to call: at most your stack */
  callAmount: number;
  currentPot: number;
  /** The part of the pot you'd be playing for, plus your call */
  potAfterCall: number;
  /** Chips in the pot you can't win, because you can't match them */
  outOfReach: number;
  /** Equity needed to call, in percent (0 when not facing a bet) */
  potOddsPct: number;
  /** What later streets must add for a call with a drawing hand to pay; null when it doesn't apply */
  implied: ImpliedOdds | null;
  /** Why your draw can hit and still lose, if it can */
  secondBest: string | null;
  /** Stack-to-pot ratio at the start of this street; null before the flop */
  spr: number | null;
  texture: BoardTexture | null;
  /** Raising is legal, and someone could call it */
  canRaise: boolean;
  strongDraw: boolean;
  /** Win chance against the hands that would call a bet or raise */
  calledEquityPct: number;
  cardsToRiver: number;
  isPreflop: boolean;
  onRiver: boolean;
  preflopStrength: PreflopStrength | null;
  /** How strong the betting is: 0 = blinds/limps, 1 = open raise, 2 = 3-bet, 3 = 4-bet, 4 = 5-bet+ */
  betLevel: number;
  /** "a 3-bet", "a very big raise", … */
  facing: string;
  headsUp: boolean;
  position: Position | null;
  /** Who acts first and last from here; null before the flop */
  postflopPosition: PostflopPosition | null;
  myHandKey: string;
  numLimpers: number;
  facingSingleSmallRaise: boolean;
  /** The opponents your equity is measured against, with their likely hands */
  opponents: OpponentRange[];
  /** Players still to act before the flop who are assumed to fold */
  toAct: number;
  postflopInfo: {
    handName: string;
    /** Clears up a card that isn't yours alone */
    handNote: string | null;
    outs: number;
    cleanOuts: number;
    currentRank: HandRank;
    isTopPair: boolean;
    isPlayingBoard: boolean;
    holeContributes: boolean;
  } | null;
  numOpponents: number;
  equityMultiplier: number;
  outs: number;
  cleanOuts: number;
  isMadeHand: boolean;
  /** Simulated chance of winning, in percent */
  equityPct: number;
  handName: string | null;
  recommendation: Recommendation;
  /** The reference chart that applies to this spot, if any */
  chartCheck: { label: string; range: ReferenceRange } | null;
  inChart: boolean;
}

/** Bets and raises so far on the current street */
function countStreetRaises(state: GameState): number {
  let level = 0;
  let raises = 0;
  for (const e of state.handLog) {
    if (e.street !== state.phase || !e.playerId || (e.amount ?? 0) <= level) continue;
    if (!['bets', 'raises to', 'goes all-in for'].includes(e.actionText)) continue;
    level = e.amount!;
    raises++;
  }
  return raises;
}

/** Analyse the decision facing `me`, who holds `myCards`, in `state` */
export function analyzeSpot(
  state: GameState, me: PlayerState, myCards: Card[], iterations = ITERATIONS,
): SpotAnalysis {
  const community = state.communityCards;
  const callAmount = Math.min(me.chips, Math.max(0, state.currentBet - me.bet));
  const currentPot = state.pots.reduce((s, p) => s + p.amount, 0);
  // You can only win from each player as much as you put in yourself, so a call that
  // doesn't cover the bet plays for a smaller pot
  const myTotal = me.totalBetThisHand + callAmount;
  const outOfReach = state.players.reduce((s, p) => s + Math.max(0, p.totalBetThisHand - myTotal), 0);
  const potAfterCall = currentPot - outOfReach + callAmount;
  const potOddsPct = potAfterCall > 0 && callAmount > 0 ? (callAmount / potAfterCall) * 100 : 0;
  const cardsToRiver = community.length === 5 ? 0 : community.length === 4 ? 1 : 2;
  const isPreflop = community.length === 0;
  const onRiver = cardsToRiver === 0;

  const preflopStrength = isPreflop ? getPreflopStrength(myCards) : null;

  // Raises are counted from the hand log; a very big raise counts for more
  const { raises, iEntered } = isPreflop
    ? readPreflopAction(state.handLog, state.bigBlindAmount, me.id)
    : { raises: 0, iEntered: false };
  const betLevel = isPreflop ? strengthLevel(raises, state.currentBet, state.bigBlindAmount) : 0;

  // ── Position and the action so far ──────────────────────────────────────
  const headsUp = state.players.length === 2;
  const position = me.position ?? null;
  const myHandKey = handKey(myCards);
  // Callers of the big blind (including a completing small blind) while nobody has raised
  const numLimpers = isPreflop && state.currentBet === state.bigBlindAmount
    ? state.players.filter(p =>
        p.id !== me.id && !p.isBigBlind && p.status !== 'folded' && p.bet >= state.bigBlindAmount,
      ).length
    : 0;
  const opponentsInForFullBet = state.players.filter(p =>
    p.id !== me.id && p.status !== 'folded' && p.bet > 0 && p.bet === state.currentBet,
  ).length;
  const facingSingleSmallRaise = raises === 1
    && state.currentBet <= 3 * state.bigBlindAmount
    && opponentsInForFullBet === 1;

  const others = state.players.filter(p => p.id !== me.id && (p.status === 'active' || p.status === 'all-in'));
  const someoneCanBet = others.some(p => p.status === 'active' && p.chips > 0);
  const canRaise = state.canRaise && me.chips > callAmount && someoneCanBet;
  // Being all-in for less than a raise before the flop doesn't count: others may still pile in
  const callEndsBetting = callAmount > 0 && (!someoneCanBet || (callAmount >= me.chips && (raises > 0 || !isPreflop)));

  // ── Equity against the hands opponents are likely to hold ───────────────
  const { inPot: opponents, toAct } = readOpponents(state, me, myCards, raises);
  const ranges = opponents.map(o => o.combos);
  const equityPct = simulate(myCards, community, ranges, iterations);
  const calledEquityPct = isPreflop ? equityPct
    : simulate(myCards, community, callingRanges(state, opponents, 0.66), iterations);
  const streetRaises = isPreflop ? raises : countStreetRaises(state);

  // ── Stack depth, the board, and later streets ───────────────────────────
  const spr = isPreflop ? null : stackToPot(me, state.players.filter(p => p.id !== me.id && p.status !== 'folded'), currentPot
    - state.players.reduce((s, p) => s + (p.status === 'folded' ? p.bet : 0), 0));
  const texture = boardTexture(community);
  const strongDraw = hasDraw(myCards, community);
  const secondBest = strongDraw ? secondBestRisk(myCards, community) : null;
  const behind = Math.min(me.chips - callAmount, Math.max(0, ...others.filter(p => p.status === 'active').map(p => p.chips)));
  const drawsPreflop = preflopStrength?.impliedOddsProfile === 'draw' && raises > 0;
  const implied = callAmount > 0 && !callEndsBetting && !onRiver && (strongDraw || drawsPreflop)
    ? impliedOdds(equityPct, callAmount, potAfterCall, behind, secondBest !== null)
    : null;

  const postflopInfo = (() => {
    if (community.length < 3) return null;
    const known = [...myCards, ...community];
    const current = getBestHand(known);
    const knownSet = new Set(known.map(c => `${c.rank}${c.suit}`));
    const unseen = FULL_DECK.filter(c => !knownSet.has(`${c.rank}${c.suit}`));
    const maxBoardRank = Math.max(...community.map(c => RANK_VALUE[c.rank]));

    // Determine whether the player's hole cards actively form the primary rank of the hand
    // (not just acting as kickers). Required for accurate made-hand vs drawing-hand routing:
    //   PAIR / THREE_OF_A_KIND / FULL_HOUSE (trips part) / FOUR_OF_A_KIND → check tiebreaker[0]
    //   TWO_PAIR / FULL_HOUSE (pair part considered too) → check EITHER rank in tiebreaker
    //   STRAIGHT+ on flop/turn always require hole cards; river case caught by isPlayingBoard.
    const holeRankSet = new Set(myCards.map(c => RANK_VALUE[c.rank]));
    const holeContributes = (() => {
      if (current.rank < HandRank.PAIR) return false;
      if (current.rank >= HandRank.STRAIGHT) return true;
      if (current.rank === HandRank.TWO_PAIR || current.rank === HandRank.FULL_HOUSE)
        return holeRankSet.has(current.tiebreaker[0]) || holeRankSet.has(current.tiebreaker[1]);
      return holeRankSet.has(current.tiebreaker[0]);  // PAIR, THREE_OF_A_KIND, FOUR_OF_A_KIND
    })();

    let outs = 0, cleanOuts = 0;
    if (cardsToRiver > 0) {
      for (const card of unseen) {
        if (!isGenuineOut(myCards, community, card, current.rank)) continue;
        outs++;
        const improved = getBestHand([...known, card]);
        // Clean = two pair or better, OR top pair (paired rank ≥ highest board card).
        // Dirty = middle/bottom pair on a board with overcards — improves rank but
        // almost never wins since any opponent with a higher card dominates.
        if (
          improved.rank >= HandRank.TWO_PAIR ||
          (improved.rank === HandRank.PAIR && improved.tiebreaker[0] >= maxBoardRank)
        ) cleanOuts++;
      }
    }

    // Top pair: player's hole card pairs the highest board card.
    // Must verify hole card contribution — board = 5-5-3 has maxBoardRank 5 and the
    // pair rank is also 5, so the old check (tiebreaker[0] >= maxBoardRank) incorrectly
    // flagged T-7 here as top pair when the 5-5 comes entirely from the board.
    const isTopPair = current.rank === HandRank.PAIR
      && current.tiebreaker[0] >= maxBoardRank
      && holeContributes;

    // Detect "playing the board": hole cards contribute nothing beyond what the 5-card
    // board already provides. Win probability is 0% — only a split is possible.
    const isPlayingBoard = community.length === 5 && compareHands(current, getBestHand(community)) === 0;

    const maxHoleRank = Math.max(...myCards.map(c => RANK_VALUE[c.rank]));
    const draws = current.rank < HandRank.FLUSH && !isPlayingBoard ? drawNames(myCards, community) : [];
    const noPair = current.rank === HandRank.HIGH_CARD && !isPlayingBoard ? noPairName(myCards, community) : null;
    const madeName = isPlayingBoard
      ? `${current.description} (playing the board)`
      : !holeContributes && current.rank >= HandRank.PAIR && current.rank < HandRank.STRAIGHT
        ? `${current.description} — board-made, ${RANK_CHAR[maxHoleRank]} kicker`
        : noPair?.name ?? current.description;
    // With no pair the draw is the hand, so it comes first
    const parts = noPair ? [...draws, madeName] : [madeName, ...draws];
    const joined = parts.join(noPair ? ', ' : ' + ');
    const handName = joined.charAt(0).toUpperCase() + joined.slice(1);

    return { handName, handNote: noPair?.note ?? null, outs, cleanOuts, currentRank: current.rank, isTopPair, isPlayingBoard, holeContributes };
  })();

  const numOpponents = opponents.length;

  // On the flop, Rule of 4 only applies when facing an all-in (guaranteed to see both
  // remaining cards). With chips behind, use Rule of 2 for the immediate street only.
  const isFacingAllIn = callAmount > 0 &&
    state.players.some(p => p.id !== state.myPlayerId && p.status === 'all-in');
  const equityMultiplier = cardsToRiver === 2 && isFacingAllIn ? 4 : 2;
  const outs = postflopInfo?.outs ?? 0;
  const cleanOuts = postflopInfo?.cleanOuts ?? 0;
  const currentHandRank = postflopInfo?.currentRank ?? null;
  const isTopPair = postflopInfo?.isTopPair ?? false;
  const isPlayingBoard = postflopInfo?.isPlayingBoard ?? false;
  const holeContributes = postflopInfo?.holeContributes ?? true;

  // Made hands (two pair or better, or top pair) already have strong absolute equity;
  // counting outs to improve only measures upside, not the hand's current win probability.
  // Require hole-card contribution: a board pair (e.g. 5-5-3 with T-7 hole) is not a
  // made hand — the player is just playing a kicker and should use the outs formula.
  // Exclude "playing the board" separately (equity = 0%, only splits possible).
  const isMadeHand = !isPreflop && !isPlayingBoard && currentHandRank != null && holeContributes && (
    currentHandRank >= HandRank.TWO_PAIR || isTopPair
  );

  const handName = postflopInfo?.handName ?? null;

  const recommendation = getRecommendation(
    equityPct, potOddsPct, callAmount, handName,
    preflopStrength?.tier ?? null, preflopStrength?.impliedOddsProfile ?? null, cardsToRiver,
    currentPot, me.bet, state.bigBlindAmount, state.minRaise, me.chips, state.currentBet,
    numOpponents,
    betLevel,
    {
      position, headsUp, handKey: myHandKey, numLimpers, facingSingleSmallRaise,
      raises, iEntered, canRaise, callEndsBetting, calledEquityPct, streetRaises,
      strongDraw, onePair: (currentHandRank ?? 0) <= HandRank.PAIR, spr, texture, implied, secondBest,
    },
  );

  // Which reference chart applies right now, if any
  let chartCheck: { label: string; range: ReferenceRange } | null = null;
  if (isPreflop && position) {
    const opening = openingRangeFor(position, headsUp);
    if (opening && callAmount > 0 && betLevel === 0 && numLimpers === 0) {
      chartCheck = { label: 'Open range', range: opening };
    } else if (position === 'BB' && facingSingleSmallRaise) {
      chartCheck = { label: 'Defend range', range: REFERENCE_RANGES.BB_DEFEND };
    }
  }
  const inChart = chartCheck?.range.hands.has(myHandKey) ?? false;

  const analysis = {
    callAmount, currentPot, potAfterCall, outOfReach, potOddsPct, implied, secondBest, spr, texture, canRaise, strongDraw,
    calledEquityPct, cardsToRiver, isPreflop,
    onRiver, preflopStrength, betLevel, facing: raiseName(raises, betLevel), headsUp, position,
    postflopPosition: isPreflop ? null : postflopPosition(state, me), myHandKey, numLimpers,
    facingSingleSmallRaise, opponents, toAct, postflopInfo, numOpponents, equityMultiplier,
    outs, cleanOuts, isMadeHand, equityPct, handName,
    chartCheck, inChart,
  };
  const limp = recommendation.action === 'CALL' ? limpToAct(state, me) : null;
  return {
    ...analysis,
    recommendation: {
      ...recommendation,
      ...(limp && { callName: limp === 'limp' ? 'LIMP' as const : 'COMPLETE' as const }),
      why: explainSpot(analysis, recommendation.action),
    },
  };
}
