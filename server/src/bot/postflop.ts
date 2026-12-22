import type { Card, GameState, PlayerAction, PlayerState } from '@poker/shared';
import { raiseTo } from './actions';
import { hasDraw } from './draws';
import { estimateEquityVsCombos } from './equity';
import type { PostflopProfile } from './profiles';
import { opponentCombos, readHand } from './reads';

/**
 * Decisions after the flop. Strength is Monte Carlo equity against each opponent's likely
 * range (see reads.ts), so a pair on the board isn't mistaken for top pair, draws count,
 * and more opponents mean less equity. Every call is priced against the pot odds, bluffs
 * only ever bet or raise, and whether to bluff is decided once per hand.
 */

/** Decided once per hand, so a bluff on the flop is followed through */
export interface HandPlan {
  /** Bet with air on each street when checked to */
  bluff: boolean;
  /** Bluff even with two opponents (never with three or more) */
  bluffMultiway: boolean;
}

export function rollPlan(profile: PostflopProfile): HandPlan {
  return { bluff: Math.random() < profile.bluff, bluffMultiway: Math.random() < 0.35 };
}

export function decidePostflop(
  state: GameState, me: PlayerState, cards: Card[], profile: PostflopProfile, plan: HandPlan,
): PlayerAction {
  const board = state.communityCards;
  const opponents = state.players.filter(p => p.id !== me.id && (p.status === 'active' || p.status === 'all-in'));
  const toCall = Math.min(state.currentBet - me.bet, me.chips);
  if (opponents.length === 0) return toCall > 0 ? { type: 'CALL' } : { type: 'CHECK' };

  const read = readHand(state);
  const ranges = opponents.map(o => opponentCombos(state, o.id, read, cards));
  const equity = estimateEquityVsCombos(cards, board, ranges, 400);
  const n = opponents.length;
  const share = equity * (n + 1);

  const pot = state.players.reduce((s, p) => s + p.totalBetThisHand, 0);
  const river = board.length >= 5;
  const draw = hasDraw(cards, board);
  // Betting only makes sense if someone can still call it
  const someoneCanCall = opponents.some(o => o.status === 'active' && o.chips > 0);
  const mayRaise = state.canRaise && someoneCanCall && me.chips > toCall;
  const bet = () => raiseTo(me, state, pot * profile.betSize);

  // ── Checked to us ──────────────────────────────────────────────────────────
  if (toCall <= 0) {
    if (!mayRaise) return { type: 'CHECK' };
    const valueLine = profile.valueBet + 0.1 * (n - 1);
    if (share >= valueLine) {
      if (share >= valueLine + 0.3 && Math.random() < profile.slowplay) return { type: 'CHECK' };
      return bet();
    }
    const bluffable = n === 1 || (n === 2 && plan.bluffMultiway);
    if (bluffable && draw && Math.random() < profile.semiBluff) return bet();
    // Barrel the plan, but on the river check hands that might win a showdown
    if (bluffable && plan.bluff && (!river || share < 0.6)) return bet();
    return { type: 'CHECK' };
  }

  // ── Facing a bet ───────────────────────────────────────────────────────────
  const price = toCall / (pot + toCall);
  // Nothing more to come once we're all-in, on the river, or against all-in players only
  const finalCall = river || toCall >= me.chips || !someoneCanCall;
  const realized = finalCall ? equity : equity * profile.realization;
  const reraise = () => raiseTo(me, state, state.currentBet * (read.streetRaises >= 2 ? 2.5 : 3));

  // Each re-raise on a street needs a stronger hand, so raising wars stop
  const raiseLine = profile.valueRaise + 0.15 * Math.max(0, read.streetRaises - 1);
  if (mayRaise && share >= raiseLine) {
    if (!river && Math.random() < profile.slowplay) return { type: 'CALL' };
    return reraise();
  }
  // Semi-bluff raise: heads-up, a strong draw, against a single bet
  if (mayRaise && n === 1 && draw && plan.bluff && read.streetRaises === 1
      && Math.random() < profile.semiBluff * 0.5) {
    return reraise();
  }
  // Loose callers tighten toward the true price as a call risks more of their stack
  const commit = Math.min(1, toCall / Math.max(1, me.chips));
  const margin = profile.callMargin < 1
    ? profile.callMargin + (1 - profile.callMargin) * 0.6 * commit
    : profile.callMargin;
  return realized >= price * margin ? { type: 'CALL' } : { type: 'FOLD' };
}
