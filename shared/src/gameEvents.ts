import type { Card } from './types';

/**
 * What happened at the table, in order. A GameState says how things are now; these say how
 * they got there (a bet moved from this seat, the pot went to that one), which is what
 * animations and replays need.
 *
 * Every GameState carries the current hand's events so far. `seq` counts up by one across
 * the whole life of a room, hands and rematches included, so a client remembers the last
 * number it has seen and only acts on later ones. On the first state after joining,
 * refreshing or reconnecting, it should take the latest number as seen and act on none.
 *
 * Everyone gets the same events, so they never contain hole cards. Those are in
 * GameState.players, filtered for each viewer.
 */
export type GameEvent = { seq: number } & GameEventBody;

export type GameEventBody =
  | { type: 'HAND_STARTED'; handNumber: number; dealerId: string }
  /** `amount` is what they had, if that's less than the blind */
  | { type: 'BLIND_POSTED'; playerId: string; blind: 'small' | 'big'; amount: number }
  /** Two cards each: one round in this order, then another */
  | { type: 'HOLE_CARDS_DEALT'; playerIds: string[] }
  | {
      type: 'PLAYER_ACTED';
      playerId: string;
      action: 'fold' | 'check' | 'call' | 'bet' | 'raise';
      /** Chips moved from their stack to their bet (0 for a fold or check) */
      amount: number;
      /** Their whole bet this street, `amount` included */
      bet: number;
      allIn: boolean;
    }
  /** Chips nobody matched go from a player's bet back to their stack */
  | { type: 'UNCALLED_BET_RETURNED'; playerId: string; amount: number }
  /** The betting round is over: every bet moves into the pot */
  | { type: 'BETS_COLLECTED'; bets: ChipAmount[] }
  | { type: 'STREET_DEALT'; street: 'flop' | 'turn' | 'river'; cards: Card[] }
  /** Live hands turn face up: at a showdown, or before the board runs out when everyone is all-in */
  | { type: 'HANDS_REVEALED'; playerIds: string[] }
  /** One per pot, the main pot first. More than one winner means a split. */
  | { type: 'POT_AWARDED'; amount: number; winners: ChipAmount[] };

/**
 * How long the opening deal takes on screen, in milliseconds. The server waits this long
 * before the first bot of a hand acts, so nobody folds cards that are still in the air.
 */
export const DEAL_MS = 850;

export interface ChipAmount {
  playerId: string;
  amount: number;
}
