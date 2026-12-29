import type { Card, GameState } from '@poker/shared';
import { showdownOdds } from '@poker/shared';

/** The live hands while an all-in runs out, by player id, or null at any other time */
export function runoutHands(state: Pick<GameState, 'runout' | 'players'>): Record<string, Card[]> | null {
  if (!state.runout) return null;
  const live = state.players
    // You can see your own folded cards, but they aren't in the running
    .filter(p => p.status !== 'folded' && p.status !== 'sitting-out')
    .map(p => [p.id, p.cards.filter((c): c is Card => c !== null)] as const)
    .filter(([, cards]) => cards.length === 2);
  return live.length >= 2 ? Object.fromEntries(live) : null;
}

/** What each seat shows during a runout: "Win 82%", or "Split" once the board settles on a tie */
export function winLabels(hands: Record<string, Card[]>, board: Card[]): Record<string, string> {
  const odds = showdownOdds(hands, board);
  return Object.fromEntries(Object.entries(odds).map(([id, share]) => [id, winLabel(share, board.length === 5)]));
}

function winLabel(share: number, settled: boolean): string {
  if (settled && share > 0 && share < 1) return 'Split';
  // Only a certainty reads as 0% or 100%
  if (share > 0 && share < 0.01) return 'Win <1%';
  if (share < 1 && share > 0.99) return 'Win >99%';
  return `Win ${Math.round(share * 100)}%`;
}
