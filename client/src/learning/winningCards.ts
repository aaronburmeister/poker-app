import type { Card, WinnerInfo } from '@poker/shared';

/** How a card is drawn when a hand ends: part of the winning five, or a card that didn't play */
export type CardGlow = 'win' | 'dim' | undefined;

function cardKey(card: Card): string {
  return `${card.rank}${card.suit}`;
}

/**
 * Every card in a winning five, across all pots and split pots. Null when the hand was
 * won without a showdown, so nothing is highlighted.
 */
export function winningCardKeys(winners: WinnerInfo[] | undefined): Set<string> | null {
  const keys = new Set<string>();
  for (const w of winners ?? []) for (const c of w.cards ?? []) keys.add(cardKey(c));
  return keys.size > 0 ? keys : null;
}

/**
 * The glow for one card. `inPlay` says whether its group competes for the highlight: the
 * board always does, hole cards only for a winner. A loser's hand stays as it is, so it can
 * still be read and compared.
 */
export function glowFor(card: Card | null, keys: Set<string> | null, inPlay: boolean): CardGlow {
  if (!keys || !card) return undefined;
  if (keys.has(cardKey(card))) return 'win';
  return inPlay ? 'dim' : undefined;
}

/** Players whose hole cards compete for the highlight: winners at a showdown */
export function showdownWinnerIds(winners: WinnerInfo[] | undefined): Set<string> {
  return new Set((winners ?? []).filter(w => w.cards?.length).map(w => w.playerId));
}
