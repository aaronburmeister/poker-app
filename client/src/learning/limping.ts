import type { GameState, HandLogEntry, PlayerState } from '@poker/shared';

/**
 * Calling just the big blind has its own names: a limp, or completing when the small blind
 * tops up. The server logs both as "calls"; these work out which word to show.
 */
export type LimpKind = 'limp' | 'complete';

/** What calling would be for you right now, or null when it's an ordinary call */
export function limpToAct(state: GameState, me: PlayerState): LimpKind | null {
  const owed = state.currentBet - me.bet;
  if (state.phase !== 'preflop' || state.currentBet !== state.bigBlindAmount) return null;
  if (owed <= 0 || owed >= me.chips) return null; // a check, or a call that's all-in
  return me.isSmallBlind ? 'complete' : 'limp';
}

/** What a logged call was, or null when it's an ordinary call (or not a call) */
export function limpOf(log: HandLogEntry[], entry: HandLogEntry): LimpKind | null {
  if (entry.street !== 'preflop' || entry.actionText !== 'calls') return null;
  let blind = 0;
  let isSmallBlind = false;
  for (const e of log) {
    if (e === entry) return isSmallBlind ? 'complete' : 'limp';
    if (e.actionText.startsWith('posts')) {
      blind = Math.max(blind, e.amount ?? 0);
      if (e.actionText === 'posts small blind' && e.playerId === entry.playerId) isSmallBlind = true;
    } else if (['bets', 'raises to', 'goes all-in for'].includes(e.actionText) && (e.amount ?? 0) > blind) {
      return null; // someone raised first
    }
  }
  return null;
}

/** "limps", "completes", or the logged words */
export function actionWords(log: HandLogEntry[], entry: HandLogEntry): string {
  const kind = limpOf(log, entry);
  return kind ? `${kind}s` : entry.actionText;
}

/** The same for a player's latest preflop call, for their seat */
export function seatLimp(log: HandLogEntry[], playerId: string): LimpKind | null {
  const last = log.filter(e => e.playerId === playerId).pop();
  return last ? limpOf(log, last) : null;
}
