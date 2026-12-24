import { RANKS_HIGH_TO_LOW } from '../ranges';
import type { Card, GameState, Suit } from '../types';
import { cardId } from './equity';
import { scoreHand } from './fastEval';

/**
 * River luck: how a showdown turned out against the odds just before the last card.
 *
 * The odds are exact. With every live player's cards known, each possible river is tried in
 * turn. Folded cards are left out, since nobody at the table could count on them.
 */

export interface RiverLuck {
  /** Your share of the pot before the river, in percent (a split counts as your share) */
  equityPct: number;
  /** River cards that would have won you the pot outright */
  outs: number;
  /**
   * rescue: you won outright although someone else was more likely to.
   * badBeat: you were the favourite and won nothing.
   */
  outcome: 'rescue' | 'badBeat' | null;
  /** Chips won beyond (or short of) your share of each pot before the river */
  chips: number;
}

const SUITS: Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
const DECK: Card[] = RANKS_HIGH_TO_LOW.flatMap(rank => SUITS.map(suit => ({ rank, suit })));

type ShowdownState = Pick<GameState, 'communityCards' | 'pots' | 'showdownHands'>;

/** Each live player's river luck, or {} when the hand didn't reach a showdown on the river */
export function riverLuck({ communityCards: board, pots, showdownHands }: ShowdownState): Record<string, RiverLuck> {
  const live = Object.entries(showdownHands ?? {}).filter(([, h]) => !h.folded && h.cards.length === 2);
  if (board.length !== 5 || live.length < 2) return {};
  const ids = live.map(([id]) => id);

  const turn = board.slice(0, 4);
  const known = new Set([...turn, ...live.flatMap(([, h]) => h.cards)].map(cardId));
  const rivers = DECK.filter(c => !known.has(cardId(c)));
  const scoresOn = (river: Card) => new Map(live.map(([id, h]) => [id, scoreHand([...h.cards, ...turn, river])]));
  const winnersAmong = (scores: Map<string, number>, players: string[]) => {
    const best = Math.max(...players.map(id => scores.get(id)!));
    return players.filter(id => scores.get(id) === best);
  };

  const allScores = rivers.map(scoresOn);
  const actual = scoresOn(board[4]);

  /** Each player's average share of a pot, and how often they win it outright */
  const oddsAmong = (players: string[]) => {
    const share = new Map(players.map(id => [id, 0]));
    const outs = new Map(players.map(id => [id, 0]));
    for (const scores of allScores) {
      const winners = winnersAmong(scores, players);
      for (const id of winners) share.set(id, share.get(id)! + 1 / winners.length);
      if (winners.length === 1) outs.set(winners[0], outs.get(winners[0])! + 1);
    }
    for (const id of players) share.set(id, share.get(id)! / rivers.length);
    return { share, outs };
  };

  const main = oddsAmong(ids);
  const winners = winnersAmong(actual, ids);
  const result: Record<string, RiverLuck> = {};
  for (const id of ids) {
    const mine = main.share.get(id)!;
    const best = Math.max(...ids.filter(x => x !== id).map(x => main.share.get(x)!));
    const won = winners.includes(id);
    result[id] = {
      equityPct: mine * 100,
      outs: main.outs.get(id)!,
      // The margin only absorbs rounding, so exactly even odds count as neither
      outcome: won && winners.length === 1 && mine < best - 1e-9 ? 'rescue'
        : !won && mine > best + 1e-9 ? 'badBeat' : null,
      chips: 0,
    };
  }

  // Side pots have fewer players in them, so each has its own odds
  for (const pot of pots) {
    const players = ids.filter(id => pot.eligiblePlayerIds.includes(id));
    if (players.length < 2) continue;
    const { share } = players.length === ids.length ? main : oddsAmong(players);
    const potWinners = winnersAmong(actual, players);
    for (const id of players) {
      const got = potWinners.includes(id) ? pot.amount / potWinners.length : 0;
      result[id].chips += got - pot.amount * share.get(id)!;
    }
  }
  return result;
}
