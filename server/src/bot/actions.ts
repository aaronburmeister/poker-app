import type { GameState, PlayerAction, PlayerState } from '@poker/shared';

/** A raise that would put in at least this share of the stack goes all-in instead */
export const COMMIT_SHARE = 0.4;

export function allIn(me: PlayerState, state: GameState): PlayerAction {
  const total = me.bet + me.chips;
  if (total <= state.currentBet) return { type: 'CALL' };
  return { type: 'RAISE', amount: total };
}

/**
 * Bet or raise so this street's bet becomes about `target` (rounded to half a big blind),
 * but at least a legal raise; all-in when that would commit most of the stack anyway.
 */
export function raiseTo(me: PlayerState, state: GameState, target: number): PlayerAction {
  const total = me.bet + me.chips;
  if (total <= state.currentBet) return { type: 'CALL' };
  const bb = state.bigBlindAmount;
  let amount = Math.max(state.minRaise, Math.round(target / bb * 2) * bb / 2);
  if (amount >= total * COMMIT_SHARE) amount = total;
  return { type: 'RAISE', amount: Math.min(amount, total) };
}
