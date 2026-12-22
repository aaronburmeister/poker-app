import type { GameState, PlayerAction, PlayerState } from '@poker/shared';

/** Bots never act faster or slower than this (before a room's speed setting scales it) */
export const MIN_THINK_MS = 350;
export const MAX_THINK_MS = 4000;

/**
 * How long a bot takes over a decision, in milliseconds.
 *
 * Every bot thinks longer when more is at stake: routine folds and free checks are quick,
 * calls and raises that risk much of the stack take longest. That part reveals nothing,
 * since it depends only on the spot. With `tells` above 0, time also follows hand
 * strength, the way new players' timing gives them away: instant checks and folds with
 * weak hands, a long pause before betting a strong one.
 *
 * @param strength how good the bot thought its hand was, 0–1
 * @param tells 0 (no tell) to 1 (timing follows hand strength)
 */
export function thinkTime(
  state: GameState, me: PlayerState, action: PlayerAction, strength: number, tells: number,
): number {
  const bb = state.bigBlindAmount;
  const pot = state.players.reduce((s, p) => s + p.totalBetThisHand, 0);
  const toCall = Math.max(0, Math.min(state.currentBet - me.bet, me.chips));
  const risk = action.type === 'RAISE' ? action.amount - me.bet : action.type === 'CALL' ? toCall : 0;
  const stake = risk / Math.max(1, me.chips + me.bet);

  let spot: number;
  if (action.type === 'FOLD') spot = toCall <= bb ? 600 : 1000 + 1500 * Math.min(1, toCall / Math.max(1, me.chips));
  else if (action.type === 'CHECK') spot = 800;
  else spot = 1100 + 2400 * Math.min(1, stake / 0.5) + (pot >= 30 * bb ? 400 : 0);

  const tell = action.type === 'RAISE' ? 800 + 2700 * strength
    : action.type === 'CALL' ? 900 + 900 * strength
    : 450 + 500 * strength;

  const ms = (spot * (1 - tells) + tell * tells) * (0.85 + 0.3 * Math.random());
  return Math.round(Math.min(MAX_THINK_MS, Math.max(MIN_THINK_MS, ms)));
}
