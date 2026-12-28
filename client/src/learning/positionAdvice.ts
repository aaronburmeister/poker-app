import type { Position } from '@poker/shared';
import { openingRangeFor, REFERENCE_RANGES, rangeFraction } from '@poker/shared';

export interface PositionAdviceInput {
  position: Position;
  headsUp: boolean;
  /** "AKs", "97o", "TT" */
  handKey: string;
  facingBet: boolean;
  /** 0 = nobody has raised, 1 = one open raise, 2+ = re-raised */
  betLevel: number;
  /** Players who called the big blind without raising */
  numLimpers: number;
  /** Facing one raise of at most 3 BB from late position, with no callers yet */
  facingSingleSmallRaise: boolean;
  /** Premium hands are left to the general advice (they should re-raise, not just call) */
  isPremium: boolean;
  /** Equity needed to call, in percent */
  potOddsPct: number;
  /** You act last after the flop: the big blind against a small blind raise */
  actsLast?: boolean;
}

export interface PositionAdvice {
  action: 'RAISE' | 'CALL' | 'FOLD';
  reason: string;
  /** Which reference chart decided it */
  chart: 'open' | 'defend';
}

const EARLY: Position[] = ['UTG', 'UTG+1', 'UTG+2'];

/**
 * Preflop spots a reference chart covers: raising first in when everyone has folded to
 * you, and defending the big blind against one small raise. Returns null for every other
 * spot, which the general preflop advice handles.
 */
export function preflopPositionAdvice(input: PositionAdviceInput): PositionAdvice | null {
  const { position, headsUp, handKey, facingBet, betLevel, numLimpers } = input;

  // Folded to you: raise first in with the chart range, fold the rest
  if (facingBet && betLevel === 0 && numLimpers === 0) {
    const range = openingRangeFor(position, headsUp);
    if (!range) return null;
    const pctOfHands = Math.round(rangeFraction(range.hands) * 100);
    // The chart's own name reads naturally: "the early position opening range"
    const chartName = range.title.toLowerCase();
    if (range.hands.has(handKey)) {
      return {
        action: 'RAISE',
        chart: 'open',
        reason: `Everyone has folded to you, and ${handKey} is in the ${chartName} (about ${pctOfHands}% of hands). ` +
          'Raise rather than limp: you can win the blinds right away, or take the initiative into the flop.',
      };
    }
    const why = position === 'SB'
      ? 'From the small blind, play raise-or-fold: limping invites the big blind to raise you, and you will be out of position.'
      : EARLY.includes(position)
        ? 'Many players still act behind you, so someone is likely to hold a better hand.'
        : 'It makes too few good hands to be worth opening.';
    return {
      action: 'FOLD',
      chart: 'open',
      reason: `${handKey} is outside the ${chartName} (about ${pctOfHands}% of hands). ${why}`,
    };
  }

  // Big blind against one small raise: the discount justifies defending wide
  if (position === 'BB' && facingBet && betLevel === 1 && input.facingSingleSmallRaise && !input.isPremium) {
    if (REFERENCE_RANGES.BB_DEFEND.hands.has(handKey)) {
      return {
        action: 'CALL',
        chart: 'defend',
        reason: `You already have a big blind in, so you only need about ${Math.round(input.potOddsPct)}% equity to call. ` +
          `${handKey} is in the big blind defending range. Defend` +
          (input.actsLast ? ': you act last after the flop, which helps you.' : ', and use check-raises after the flop.'),
      };
    }
    return {
      action: 'FOLD',
      chart: 'defend',
      reason: `${handKey} is outside the big blind defending range. Even at this discount, it does too poorly ${
        input.actsLast ? 'after the flop' : 'out of position after the flop'}.`,
    };
  }

  return null;
}
