import type { GameState, PlayerAction, PlayerState } from '@poker/shared';

/**
 * Go all-in instead of raising when a call would leave at most this share of the pot behind:
 * too little to fold later or to bet with. Otherwise a bot bets the size it meant to, so a
 * half-pot bet never turns into an overbet for the whole stack.
 */
export const COMMIT_BEHIND = 0.15;

export function allIn(me: PlayerState, state: GameState): PlayerAction {
  const total = me.bet + me.chips;
  if (total <= state.currentBet) return { type: 'CALL' };
  return { type: 'RAISE', amount: total };
}

/**
 * Bet or raise so this street's bet becomes about `target` (rounded to half a big blind),
 * but at least a legal raise; all-in when that would leave next to nothing behind.
 */
export function raiseTo(me: PlayerState, state: GameState, target: number): PlayerAction {
  const total = me.bet + me.chips;
  if (total <= state.currentBet) return { type: 'CALL' };
  const bb = state.bigBlindAmount;
  let amount = Math.max(state.minRaise, Math.round(target / bb * 2) * bb / 2);
  const pot = state.players.reduce((s, p) => s + p.totalBetThisHand, 0);
  // The pot once we raise and one player calls
  const potIfCalled = pot + (amount - me.bet) + (amount - state.currentBet);
  if (total - amount <= potIfCalled * COMMIT_BEHIND) amount = total;
  return { type: 'RAISE', amount: Math.min(amount, total) };
}
